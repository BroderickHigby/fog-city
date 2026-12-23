// Live multiplayer for the waterfront game: other people's cars in your street, and races against
// them. Each browser drives its own car and tells a room server (server/multiplayer) where it is;
// the room passes that on and runs the race's clock. This file wires the parts to the game.
//
// Hook (waterfront/main.js, through setup.mjs startMultiplayer): once per sim tick
// multiplayer.tick({ car, braking, foot, away, horn }); once per drawn frame multiplayer.frame(dt, viewer);
// the car's obstacles take multiplayer.obstacles(point); the brakes ask multiplayer.held(); R asks
// multiplayer.reset(). With no room joined every one of these does nothing.
import { CAR, carCircles } from '../../src/sim/car.ts';
import { track as count } from '../analytics.mjs';
import { buildCourses } from '../race/courses.mjs';
import { leavesForRace } from '../race/race-traffic.mjs';
import { createCarViews, slotColour } from './cars.js';
import { createIdentity } from './identity.mjs';
import { createLink } from './link.mjs';
import { startOnline } from './online.mjs';
import { onlineCount } from './online-store.mjs';
import { HZ, createLiveRace, liveStandings } from './live-race.mjs';
import { createArrival, meetPoint, metres } from './meet.mjs';
import { FLAG, MP, MP_KEYS, SAY, SAY_EVERY_MS, cleanCar, cleanPose, cleanRoomCode, isOpenRoom, isSay, makeRoomCode, packPose, unpackPose } from './protocol.mjs';
import { SMOOTH, createTrack } from './smooth.mjs';
import { playing, tagCue } from './tag-cue.mjs';
import { createUi } from './ui.js';

const SEND_EVERY = HZ / MP.poseHz, LOBBY_SEND_EVERY = HZ / MP.lobbyPoseHz;
/** A lobby car is drawn this far in the past (ms): two of its slower messages and a little more. */
const LOBBY_DELAY_MS = 380;
/** The lobby is asked for again this long after a try that did not get in (ms). */
const LOBBY_RETRY_MS = 30_000;
const TICK_MS = 1000 / HZ;
/** Another car is met within this far of a point (m), and not for this long after this car was put somewhere (ticks). */
const REACH = 14, GRACE_TICKS = 90;
const WHY = Object.freeze({ fare: 'Finish your fare first.', foot: 'Get back in a car first.', mode: 'Take the wheel first.', busy: 'Finish what you are doing first.', race: 'Finish your race with Dax first.' });

/**
 * setup: { base, room } (setup.mjs). scene, $ (getElementById), ground(x, z), springs(car) (a resting
 * suspension), createView(model) (a drawn car), takeover (seated drivers), roads and northRoute (the
 * courses are built on them), courses ([{ id, name, km, laps }]), traffic, place(pose, route) (put the
 * player's car there, true when done), travel(point) (put it on the clear street nearest a point, true when done), release() (back to the street's own route), blocked() (why no
 * race can start now, or null), cityReady() (the streets round the car are built), vehicle() (the
 * model id of the car the player drives).
 */
export function attachMultiplayer({ setup, scene, $, ground, springs, createView, takeover = null, roads, northRoute, courses = [], traffic = null,
  place, release, travel = () => false, blocked = () => null, cityReady = () => true, vehicle = () => 'taxi' }) {
  let storage = null;
  try { storage = localStorage; } catch { /* private mode: the account lasts this page only */ }
  const identity = createIdentity({ base: setup.base, storage });
  const views = createCarViews({ scene, createView, takeover, springs });
  const tab = Math.random().toString(36).slice(2, 12);
  const solid = !/[?&]mpSolid=0\b/.test(location.search);
  let link = null, room = null, linkStatus = 'closed', wanted = setup.room, wantedAt = 0, wantedTries = 0, entering = false, serverConfig = null;
  let ticks = 0, sentCar = null, hornWas = false, graceUntil = 0, frames = 0, goShownUntil = 0;
  // The clock stamped on each place sent: the sim's own (one tick is 1/60 s), set again from the wall clock after a pause.
  let simClock = performance.now();
  const full = new Set();
  // A friend's invite brings the player to that friend's street (meet.mjs).
  const arrival = createArrival();
  let saidAt = 0;
  // The room's game of tag as last heard, and the game this player said no to.
  let tag = { phase: 'idle' }, tagSkipped = null;
  // Who is online (online.mjs): everyone with the game open, on the maps; where this player is, for it.
  let whereNow = null, online = null;
  // The lobby (protocol.mjs: the open rooms): everyone joins it once they are driving, unless they left it.
  let lobby = true, lobbyAt = 0, started = false;

  // ----------------------------------------------------------------------------------- the courses
  let built = null;
  const courseOf = (id) => (built ??= buildCourses(roads, northRoute)).find((c) => c.id === id) ?? null;
  const courseName = (id) => courses.find((c) => c.id === id)?.name ?? null;

  // (the street's cars leave the grid and the first stretch for the race, and come back after: race/race-traffic.mjs)
  const hidden = new Map();
  function clearGrid(course, pose) {
    for (const v of traffic?.vehicles ?? []) {
      if (v.taken || hidden.has(v)) continue;
      const c = v.state;
      if (Math.hypot(c.x - pose.x, c.z - pose.z) > 320) continue;
      const near = course.route.nearest(c.x, c.z);
      if (!leavesForRace(v, near, { start: course.start, finish: course.finish, north: course.north })) continue;
      hidden.set(v, c);
      v.state = { ...c, x: c.x + 1e5, z: c.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };
      v.active = false;
    }
  }
  function restoreTraffic() {
    for (const [v, c] of hidden) if (!v.taken) v.state = c;
    hidden.clear();
  }

  const race = createLiveRace({
    courseOf, ground,
    send: (m) => Boolean(link?.send(m)),
    serverNow: () => link?.serverNow() ?? Date.now(),
    ready: cityReady,
    place(pose, course) {
      if (blocked()) return false;
      if (!place(pose, course.route)) return false;
      clearGrid(course, pose);
      graceUntil = ticks + GRACE_TICKS;
      count('mp_race_start', { course: course.id, field: race.view.entrants?.length ?? 1 });
      return true;
    },
    release() { restoreTraffic(); release(); },
  });

  // -------------------------------------------------------------------------------------- the room
  const others = () => [...room.players].filter(([slot]) => slot !== room.me);
  function addPlayer(p) {
    room.players.set(p.i, { name: p.name, car: cleanCar(p.car), member: Boolean(p.member), track: createTrack({ delayMs: room.open ? LOBBY_DELAY_MS : SMOOTH.delayMs }), pose: null, metre: null });
    if (p.i !== room.me) views.set(p.i, { name: p.name, car: viewModel(p.car) });
  }
  /** The drawn car for a model id another player drives (a model this game cannot draw is a taxi). */
  function viewModel(id) { return cleanCar(id); }
  function refresh() { ui.setRoom(room, linkStatus); refreshRace(); }
  function refreshRace() {
    const why = blocked();
    ui.setRace(race.view, { me: room?.me ?? -1, players: room?.players ?? new Map(), courseName, blocked: why ? WHY[why] ?? WHY.busy : null, now: link?.serverNow() ?? Date.now() });
  }
  function setUrl(code) {
    try {
      const url = new URL(location.href);
      if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
      history.replaceState(history.state, '', url);
    } catch { /* an embedded page without history */ }
  }
  function inviteLink(code = room.code) {
    const url = new URL(location.href);
    url.search = '';
    if (setup.local) url.searchParams.set('mp', '1');
    url.searchParams.set('room', code);
    return url.href;
  }

  function onWelcome(m) {
    views.hideAll();
    room = { code: m.code, open: Boolean(m.open), me: m.you, players: new Map() };
    for (const p of m.players) addPlayer(p);
    arrival.welcome(others().length, Date.now());
    onTag({ phase: 'idle' });
    race.setMe(m.you);
    race.onRace(m.race);
    sentCar = null;
    setUrl(m.code);
    ui.say('');
    refresh();
  }
  function onMessage(m) {
    if (!room) return;
    switch (m.t) {
      case 'p': {
        const p = room.players.get(m.i), pose = cleanPose(m.s);
        if (!p || !pose) return;
        p.track.push(m.c, unpackPose(pose), m.f | 0, performance.now());
        if (Number.isFinite(m.m)) p.metre = m.m;
        return;
      }
      case 'join': addPlayer(m.p); if (!room.open) ui.toast(m.p.name + ' joined the room'); refresh(); return;
      case 'leave': {
        const p = room.players.get(m.i);
        if (!p) return;
        room.players.delete(m.i); views.remove(m.i);
        if (!room.open) ui.toast(p.name + ' left the room');
        refresh();
        return;
      }
      case 'me': {
        const p = room.players.get(m.i);
        if (p) { p.car = cleanCar(m.car); views.set(m.i, { name: p.name, car: viewModel(p.car) }); }
        return;
      }
      case 'honk': { const p = room.players.get(m.i); if (p) ui.toast(p.name + ' honked'); return; }
      case 'tag': onTag(m); return;
      case 'say': {
        const p = room.players.get(m.i);
        if (!p || !isSay(m.k)) return;
        views.say(m.i, SAY[m.k]);
        ui.toast(p.name + ': ' + SAY[m.k]);
        return;
      }
      case 'race': {
        const before = race.view;
        race.onRace(m);
        if (m.phase === 'racing' && before.phase !== 'racing') for (const [, p] of room.players) p.metre = null;
        if (m.phase === 'result' && before.phase !== 'result') {
          const own = m.rows.find((r) => r.i === room.me);
          if (own) { count('mp_race_finish', { course: m.course, position: own.place, field: m.rows.length, finished: own.ms !== null }); void identity.refresh().then(showAccount); }
        }
        if (m.phase === 'idle' && (before.phase === 'gather' || before.phase === 'grid')) ui.toast('The race was called off');
        refreshRace();
        return;
      }
      case 'err': ui.say(m.message ?? 'The room refused that.', true); return;
      default:
    }
  }
  function onStatus(status, detail) {
    linkStatus = status;
    if (status === 'closed') {
      race.drop();
      if (detail?.final) {
        const code = room?.code ?? wantedCode;
        views.hideAll();
        room = null; link = null;
        if (detail.code === 4003 && code && isOpenRoom(code) && full.size < 4) { full.add(code); void quick(); return; }
        if (detail.code !== 1000) ui.say(detail.error?.message ?? (detail.code === 4003 ? 'That room is full.' : 'The room closed the connection.'), true);
        setUrl(null);
      }
    }
    refresh();
  }

  let wantedCode = null;
  /** beside: the player follows an invite, so they are put beside the friend who is there. */
  async function enter(raw, { beside = false } = {}) {
    const code = cleanRoomCode(raw);
    if (!code) return { ok: false, message: 'A room code is 4 to 8 letters or digits.' };
    if (entering) return { ok: false, message: 'Joining…' };
    entering = true;
    try {
      const s = await identity.start();
      // (429: too many new players at this address in the hour, such as a school. They still get in, as a visitor without an account.)
      if (!s.ok && s.status !== 429) return { ok: false, offline: Boolean(s.offline), message: s.offline ? 'The multiplayer server is not answering. Try again in a moment.' : s.message };
      showAccount();
      leave(false);
      if (beside && !isOpenRoom(code)) arrival.begin();
      wantedCode = code;
      link = createLink({ url: setup.base.replace(/^http/, 'ws') + '/mp/room/' + code, hello: () => ({ session: identity.token, car: vehicle(), tab }),
        on: { welcome: onWelcome, message: onMessage, status: onStatus } });
      count('mp_join', { open: isOpenRoom(code) });
      return { ok: true, message: 'Joining ' + code + '…' };
    } finally { entering = false; }
  }
  /** auto: the lobby asked for by tick(); its answer is dropped if the player chose a room meanwhile. */
  async function quick(auto = false) {
    const r = await identity.quick([...full]);
    if (auto && (!lobby || room || link || entering || wanted)) return { ok: false, message: '' };
    if (!r.ok) return { ok: false, message: 'The multiplayer server is not answering. Try again in a moment.' };
    return enter(r.data.code);
  }
  function leave(clearUrl = true) {
    race.quit();
    arrival.gone();
    link?.close();
    link = null; room = null; linkStatus = 'closed';
    views.hideAll();
    if (clearUrl) { setUrl(null); wanted = null; }
    refresh();
  }
  // ------------------------------------------------------------------------------------ meeting up
  const inRace = (slot) => ['grid', 'countdown', 'racing'].includes(race.view.phase) && Boolean(race.view.entrants?.includes(slot));
  /** Why this player cannot be put somewhere else now, or null. */
  function stuck() { const why = blocked(); return why ? WHY[why] ?? WHY.busy : inRace(room?.me) ? 'Finish this race first.' : null; }
  /** Puts the player's car on the street behind another driver. */
  function goTo(slot) {
    const p = room?.players.get(slot);
    if (!p || slot === room.me) return { ok: false, message: 'That driver has left.' };
    if (!p.pose) return { ok: false, message: 'Still finding ' + p.name + '. Try again in a moment.' };
    const why = stuck();
    if (why) return { ok: false, message: why };
    if (playing(tag, room.me)) return { ok: false, message: 'Leave the game of tag first.' };
    if (inRace(slot)) return { ok: false, message: p.name + ' is in a race. Try again after it.' };
    if (!travel(meetPoint(p.pose))) return { ok: false, message: 'There is no clear street beside ' + p.name + '. Try again in a moment.' };
    arrival.gone();
    graceUntil = ticks + GRACE_TICKS;
    count('mp_meet', { open: room.open });
    ui.toast('You are beside ' + p.name);
    return { ok: true };
  }
  function arrive() {
    if (!arrival.on || !room || !whereNow) return;
    const targets = others().filter(([slot, p]) => p.pose && !inRace(slot)).map(([slot, p]) => ({ slot, name: p.name, metres: metres(p.pose, whereNow) }));
    const next = arrival.step({ now: Date.now(), targets, blocked: Boolean(stuck()) || playing(tag, room.me) });
    if (next?.late) ui.toast('To join ' + next.late + ', open Multiplayer and press Go to');
    else if (next) goTo(next.go);
  }
  // ------------------------------------------------------------------------------------ tag
  const drawn = () => others().filter(([, p]) => p.pose).map(([slot, p]) => ({ slot, name: p.name, x: p.pose.x, z: p.pose.z }));
  function onTag(m) {
    const before = tag;
    tag = m;
    views.markIt(m.phase === 'on' ? m.it : null);
    if (m.phase === 'on' && playing(m, room.me) && before.phase === 'on' && before.id === m.id && before.it !== m.it) {
      const name = (slot) => room.players.get(slot)?.name ?? 'A driver';
      ui.toast(m.it === room.me ? name(before.it) + ' tagged you' : before.it === room.me ? 'You tagged ' + name(m.it) : name(m.it) + ' is it');
    }
    if (m.phase === 'result' && before.phase === 'on' && playing(before, room.me)) count('mp_tag_finish', { position: m.rows.find((r) => r.i === room.me)?.place ?? 0, field: m.rows.length });
    refreshTag();
  }
  function refreshTag() {
    const me = room?.me ?? -1, view = room ? tag : { phase: 'idle' };
    ui.tag.set({ view, me, inIt: playing(view, me), skipped: tagSkipped === view.id, blocked: stuck(), now: link?.serverNow() ?? Date.now(), busy: race.view.phase !== 'idle' });
  }
  function tagGo(a) {
    if (!room) return { ok: false, message: 'Join a room first.' };
    const why = a === 'leave' ? null : stuck();
    if (why) return { ok: false, message: why };
    if (a === 'join') {
      // (into the thick of it: beside a driver who is free, or the one who is waiting)
      const near = drawn().filter((p) => playing(tag, p.slot)), free = near.filter((p) => p.slot !== tag.it);
      if (whereNow && near.length && !near.some((p) => metres(p, whereNow) < 250)) goTo((free[0] ?? near[0]).slot);
    } else if (a === 'leave') tagSkipped = tag.id;
    return link?.send({ t: 'tag', a }) ? { ok: true } : { ok: false, message: 'Not connected to the room.' };
  }
  function say(k) {
    if (!room || !isSay(k)) return { ok: false, message: 'Join a room first.' };
    // (the room drops a line sent too soon: this page does not show it as said)
    if (Date.now() - saidAt < SAY_EVERY_MS) return { ok: false, message: 'One moment.' };
    if (!link?.send({ t: 'say', k })) return { ok: false, message: 'Not connected to the room.' };
    saidAt = Date.now();
    ui.toast('You: ' + SAY[k]);
    return { ok: true };
  }
  function propose(courseId) {
    const why = blocked();
    if (why) return { ok: false, message: WHY[why] ?? WHY.busy };
    return link?.send({ t: 'race', a: 'propose', course: courseId }) ? { ok: true } : { ok: false, message: 'Not connected to the room.' };
  }

  /** After a new name or a sign-in: the room learns it when this page comes in again. */
  function rejoin() { const code = room?.code; if (code) { leave(false); void enter(code); } }
  function showAccount() { ui.setAccount(identity.account, { googleClientId: serverConfig?.googleClientId ?? null }); }

  const ui = createUi({ $, courses, slotColour, on: {
    quick: () => { full.clear(); lobby = true; return quick(); },
    // (the code is made here, so its link can be copied or shared in the same press: browsers refuse that after a wait)
    newRoom: () => { const code = makeRoomCode(); return { link: inviteLink(code), enter: () => enter(code) }; },
    join: (code) => enter(code, { beside: true }),
    goTo, say,
    tag: { start: () => tagGo('start'), join: () => tagGo('join'), leave: () => tagGo('leave'), skip() { tagSkipped = tag.id; refreshTag(); } },
    // (leaving the lobby keeps this page out of it until the player joins again; leaving a private room goes back to the lobby)
    leave: () => { if (room?.open) lobby = false; else { lobby = true; lobbyAt = Date.now() + 1500; } leave(); },
    invite: () => inviteLink(),
    async rename(name) {
      const r = await identity.rename(name);
      if (!r.ok) return { ok: false, message: r.offline ? 'The multiplayer server is not answering.' : r.message };
      showAccount(); rejoin(); online?.renew();
      return { ok: true, message: 'You are now ' + r.account.name + '.' };
    },
    async google(credential) {
      const r = await identity.google(credential);
      if (!r.ok) return { ok: false, message: r.offline ? 'The multiplayer server is not answering.' : r.message };
      showAccount(); rejoin(); online?.renew();
      return { ok: true, message: 'Signed in as ' + r.account.name + '.' };
    },
    async signOut() { identity.signOut(); leave(); await identity.start(); showAccount(); online?.renew(); return { ok: true, message: 'Signed out on this device.' }; },
    propose,
    answer(a) { if (a === 'in' && blocked()) return; link?.send({ t: 'race', a }); },
    cancel() { link?.send({ t: 'race', a: 'cancel' }); },
    quit() { race.quit(); refreshRace(); },
  } });
  ui.setRoom(null);
  refreshRace();
  // (who this device is, and whether Google sign-in is on: asked in the background, the drive does not wait)
  void identity.config().then((c) => { serverConfig = c; return identity.start(); }).then((s) => {
    started = true;
    online ??= startOnline({ base: setup.base, session: () => identity.token, where: () => whereNow });
    if (s?.ok) showAccount(); else ui.setAccount(identity.account, { offline: true });
  });

  addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    const k = event.key.toLowerCase();
    if (k === MP_KEYS.panel && !$('hud')?.hidden) ui.toggle();
    else if (k === MP_KEYS.say && room && !$('hud')?.hidden) ui.toggleSay();
    else if (ui.sayKey(k)) return;
    else if (room && race.view.phase === 'idle' && (tag.phase === 'wait' || tag.phase === 'on') && !playing(tag, room.me) && tagSkipped !== tag.id && (k === 'y' || k === 'n')) {
      if (k === 'y') tagGo('join'); else { tagSkipped = tag.id; refreshTag(); }
    }
    else if (room && race.view.phase === 'gather' && !race.view.in.includes(room.me) && !race.view.out.includes(room.me)) {
      if (k === 'y' && !blocked()) link?.send({ t: 'race', a: 'in' });
      else if (k === 'n') link?.send({ t: 'race', a: 'out' });
    }
  });

  const hooks = {
    /** Once per sim tick. car: the player's car; braking; foot (the player is out of the car); away (no car to show, such as on a streetcar); horn. */
    tick({ car, braking = false, foot = false, away = false, horn = false }) {
      ticks++;
      whereNow = away || !car ? null : { x: car.x, z: car.z, heading: car.heading };
      simClock += TICK_MS;
      if (wanted && !room && !link && !entering && Date.now() >= wantedAt) {
        // (the room a link named: a server that does not answer at once, as while the city is still loading, is asked again a few times)
        const code = wanted; wanted = null;
        void enter(code, { beside: true }).then((r) => { if (r.ok) return; if (r.offline && ++wantedTries < 5) { wanted = code; wantedAt = Date.now() + 4000; } else ui.say(r.message, true); });
      }
      if (lobby && started && !wanted && !room && !link && !entering && Date.now() >= lobbyAt) {
        lobbyAt = Date.now() + LOBBY_RETRY_MS;
        void quick(true);
        // (a server that did not answer at the start: its settings, such as Google sign-in, are asked for again)
        if (!serverConfig?.version) void identity.config().then((c) => { if (c?.version) { serverConfig = c; showAccount(); } });
      }
      if (!room || linkStatus !== 'open') { hornWas = horn; return; }
      race.tick(car);
      if (ticks % 30 === 0) arrive();
      if (ticks % (room.open ? LOBBY_SEND_EVERY : SEND_EVERY) === 0) {
        const wall = performance.now();
        if (Math.abs(wall - simClock) > 250) simClock = wall;
        const m = { t: 'p', c: Math.round(simClock), s: packPose(car, car.steer ?? 0), f: (braking ? FLAG.brake : 0) | (foot ? FLAG.foot : 0) | (car.grounded === false ? FLAG.air : 0) | (away ? FLAG.away : 0) };
        const metre = race.metre();
        if (metre !== null) m.m = metre;
        link.send(m);
        const model = cleanCar(vehicle());
        if (model !== sentCar) { if (sentCar !== null) link.send({ t: 'me', car: model }); sentCar = model; }
      }
      if (horn && !hornWas) link.send({ t: 'honk' });
      hornWas = horn;
    },

    /** Once per drawn frame. viewer: the camera's ground point. */
    frame(dt, viewer) {
      frames++;
      if (!room) { ui.tag.cue(null); return; }
      const nowMs = performance.now(), list = [];
      for (const [slot, p] of others()) {
        p.pose = p.track.sample(nowMs, p.pose ?? {});
        if (!p.pose) continue;
        const f = p.pose.f | 0;
        p.pose.grounded = !(f & FLAG.air);
        list.push({ slot, pose: p.pose, braking: f & FLAG.brake, empty: f & FLAG.foot, away: f & FLAG.away });
      }
      views.frame(dt, list, viewer);

      // the race over the drive
      const view = race.view, info = race.info().mine;
      if (info && !info.started) {
        const left = race.countdown();
        ui.count(view.phase === 'grid' ? 'Waiting for the other drivers…' : left === null ? null : left > 3 ? 'Get ready' : Math.max(1, Math.ceil(left)));
        goShownUntil = nowMs + 1100;
      } else ui.count(info && info.finishedMs === null && nowMs < goShownUntil ? 'GO' : null);
      if (info?.started && (view.phase === 'racing' || view.phase === 'countdown')) {
        const cars = view.entrants.map((slot) => ({ i: slot, name: room.players.get(slot)?.name ?? '?', metre: slot === room.me ? info.best : room.players.get(slot)?.metre }));
        const rows = liveStandings(cars, view.done ?? []);
        const lead = rows.find((r) => r.ms === null)?.metre ?? 0;
        for (const r of rows) { r.me = r.i === room.me; r.gapM = r.ms === null ? lead - r.metre : 0; }
        const own = rows.find((r) => r.me);
        ui.status({ place: own?.place ?? rows.length, of: rows.length, seconds: race.clock(), finished: info.finishedMs !== null });
        ui.standings(rows.length > 1 ? rows : null);
      } else { ui.status(null); ui.standings(null); }
      ui.result(view.phase === 'result' ? { id: view.id, courseName: courseName(view.course) ?? view.course, rows: view.rows, me: room.me, course: view.course } : null);
      ui.tag.cue(tagCue({ view: tag, me: room.me, car: whereNow, others: drawn(), now: link?.serverNow() ?? Date.now() }));
      if (frames % 20 === 0) { refreshRace(); refreshTag(); }
    },

    /** The other drivers' cars near `point` as the player's car meets them: contact circles, each carrying its body. */
    obstacles(point) {
      if (!room || !solid || ticks < graceUntil) return [];
      const out = [];
      for (const [slot, p] of others()) {
        const c = p.pose;
        if (!c || (c.f & FLAG.away) || Math.abs(c.x - point.x) > REACH || Math.abs(c.z - point.z) > REACH) continue;
        const s = Math.sin(c.heading), co = Math.cos(c.heading);
        const body = { key: 'mp:' + slot, mass: CAR.mass, x: c.x, z: c.z, y: c.y, vx: s * c.speed + co * c.lateral, vz: -co * c.speed + s * c.lateral,
          box: { heading: c.heading, hl: CAR.halfLength, hw: CAR.halfWidth }, kind: 'sports', height: 1.4 };
        for (const circle of carCircles(c)) out.push({ ...circle, body, multiplayer: true });
      }
      return out;
    },
    /** The brakes are held: on a race's grid until the green light. */
    held: () => race.held(),
    /** In a room's race, from the grid to the line. */
    racing: () => race.racing(),
    /** R: where a race puts the car back (see live-race.mjs), or undefined when no race has a say. */
    reset() { const p = race.reset(); if (p) graceUntil = ticks + GRACE_TICKS; return p; },
    /** The other drivers for the map: [{ slot, name, colour, x, z, heading }]. */
    players: () => (room ? others().filter(([, p]) => p.pose).map(([slot, p]) => ({ slot, name: p.name, colour: slotColour(slot), x: p.pose.x, z: p.pose.z, heading: p.pose.heading })) : []),
    // (test hooks and the console)
    join: (code) => enter(code),
    quick, leave, goTo, say, tag: tagGo,
    propose: (courseId) => link?.send({ t: 'race', a: 'propose', course: courseId }) ?? false,
    answer: (a) => link?.send({ t: 'race', a }) ?? false,
    info: () => ({ on: true, base: setup.base, online: { open: Boolean(online?.open), count: onlineCount() }, account: identity.account, link: linkStatus, rtt: link?.rtt ?? null, solid,
      room: room && { code: room.code, open: room.open, me: room.me, players: [...room.players].map(([slot, p]) => ({ slot, name: p.name, car: p.car, member: p.member, metre: p.metre,
        x: p.pose?.x ?? null, z: p.pose?.z ?? null, heading: p.pose?.heading ?? null, speed: p.pose?.speed ?? null, stale: p.pose?.stale ?? null, heard: p.track.count })) },
      race: race.info(), tag, cars: views.info(), ui: ui.info(), hiddenTraffic: hidden.size }),
  };
  globalThis.__fogMultiplayer = hooks;
  return hooks;
}
