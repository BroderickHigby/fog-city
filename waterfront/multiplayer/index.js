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
import { createFillers, withFillers } from './fillers.mjs';
import { createIdentity } from './identity.mjs';
import { createLink } from './link.mjs';
import { startOnline } from './online.mjs';
import { driversOnline, onOnlineChange, onlineCount } from './online-store.mjs';
import { HZ, createLiveRace, liveStandings, seenName } from './live-race.mjs';
import { createArrival, mayTake, meetPoint, metres } from './meet.mjs';
import { createNearRace, nearestCourse, wantsIn } from './near-race.mjs';
import { FLAG, MP, MP_KEYS, SAY, SAY_EVERY_MS, cleanCar, cleanPose, cleanRoomCode, isOpenRoom, isSay, makeRoomCode, packPose, unpackPose } from './protocol.mjs';
import { inviteUrl } from './setup.mjs';
import { SMOOTH, createTrack } from './smooth.mjs';
import { playing, tagCue } from './tag-cue.mjs';
import { createUi } from './ui.js';
import { nameKeeper } from '../menu-clean/name.mjs';
import { onlineName } from '../sticky/board.mjs';
import { deleteOnlineData, deleteSummary, inApp, registerOnlineService } from '../online-safety/accounts.mjs';
import { hideDriver, isHidden, onHiddenChange, shownName } from '../online-safety/hidden.mjs';
import { agreeToRules, needsRules, onRulesAgreed } from '../online-safety/rules.mjs';

const SEND_EVERY = HZ / MP.poseHz, LOBBY_SEND_EVERY = HZ / MP.lobbyPoseHz, NEAR_SEND_EVERY = HZ / MP.nearPoseHz;
/** A lobby car is drawn this far in the past (ms): two of its slower messages and a little more. */
const LOBBY_DELAY_MS = 380;
/** A car with another driver this near (m) sends at MP.nearPoseHz, and is drawn as near the present as that allows. */
const NEAR_SEND_M = 250;
/** The lobby is asked for again this long after a try that did not get in (ms). */
const LOBBY_RETRY_MS = 30_000;
const TICK_MS = 1000 / HZ;
/** Another car is met within this far of a point (m), and not for this long after this car was put somewhere (ticks). */
const REACH = 14, GRACE_TICKS = 90;
const WHY = Object.freeze({ fare: 'Finish your fare first.', foot: 'Get back in a car first.', mode: 'Take the wheel first.', busy: 'Finish what you are doing first.', race: 'Finish your race with Dax first.' });
/** Set by "Delete my online data": this device makes no new account and joins no lobby until the player joins again. */
const OFF_KEY = 'fogcity.mp.off.v1';
const THANKS = 'Thanks. We aim to review every report within one day. You will not see this driver again; Hidden drivers below shows them again.';
/** The answer to Join and Make a room when the player chose "Not now" on the rules for online play. */
const NOT_AGREED = Object.freeze({ message: 'Online play stays off until you agree to the rules.' });
/** The hint, inside the apps before the rules, once the player has driven this long with nothing else to do (ticks). */
const HINT_AFTER = 20 * HZ;

/**
 * setup: { base, room } (setup.mjs). scene, $ (getElementById), ground(x, z), springs(car) (a resting
 * suspension), createView(model) (a drawn car), takeover (seated drivers), roads and northRoute (the
 * courses are built on them), courses ([{ id, name, km, laps }]), traffic, place(pose, route) (put the
 * player's car there, true when done), travel(point) (put it on the clear street nearest a point, true when done), release() (back to the street's own route), blocked() (why no
 * race can start now, or null), engaged() (a mission, a challenge or Robot night has the player: the room starts nothing by itself), cityReady() (the streets round the car are built), vehicle() (the
 * model id of the car the player drives).
 */
export function attachMultiplayer({ setup, scene, $, ground, springs, createView, takeover = null, roads, northRoute, courses = [], traffic = null,
  place, release, travel = () => false, blocked = () => null, engaged = () => false, cityReady = () => true, vehicle = () => 'taxi' }) {
  let storage = null;
  try { storage = localStorage; } catch { /* private mode: the account lasts this page only */ }
  const identity = createIdentity({ base: setup.base, storage });
  const app = inApp();
  let off = false;
  try { off = storage?.getItem(OFF_KEY) === '1'; } catch { /* private mode */ }
  function setOff(value) {
    off = value;
    try { if (value) storage?.setItem(OFF_KEY, '1'); else storage?.removeItem(OFF_KEY); } catch { /* private mode */ }
  }
  const views = createCarViews({ scene, createView, takeover, springs });
  const tab = Math.random().toString(36).slice(2, 12);
  const solid = !/[?&]mpSolid=0\b/.test(location.search);
  let link = null, room = null, linkStatus = 'closed', wanted = setup.room, wantedAt = 0, wantedTries = 0, entering = false, serverConfig = null;
  let ticks = 0, nearSomeone = false, sentCar = null, hornWas = false, graceUntil = 0, frames = 0, goShownUntil = 0;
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
  // Inside the apps the player agrees to the rules for online play before the game makes an account or joins
  // the lobby (online-safety/rules.mjs): until then this page is offline, as after "Delete my online data".
  let rules = needsRules(), hinted = false, calm = 0;
  // The lobby (protocol.mjs: the open rooms): everyone joins it once they are driving, unless they left it
  // (or deleted their online data on this device: then nothing starts until they join again).
  let lobby = !off && !rules, lobbyAt = 0, started = false;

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
    if (traffic?.putBack) traffic.putBack(hidden);
    else for (const [v, c] of hidden) if (!v.taken) v.state = c;
    hidden.clear();
  }

  // Computer drivers fill the grid of a race with few people in it (fillers.mjs): { raceId, list, ms: since the green light }.
  let fill = { raceId: null, list: [], ms: -1 };
  function clearFill() { for (const f of fill.list) views.remove(f.slot); fill = { raceId: null, list: [], ms: -1 }; }
  function startFill(course) {
    clearFill();
    // (the room's first word on this grid, the same for everyone on it, so every browser gets the same cars)
    const { id, grid } = race.view;
    fill = { raceId: id, list: createFillers({ raceId: id, course, taken: Object.values(grid ?? {}) }), ms: -1 };
    for (const f of fill.list) views.set(f.slot, { name: f.name, car: f.car });
  }
  /** Where the computer drivers are now: rows for views.frame. */
  function fillFrame(dt) {
    if (!fill.raceId) return [];
    const view = race.view, info = race.info().mine;
    // (they stay for the result, and go when this player leaves the race or the room is on to the next one)
    if (view.id !== fill.raceId || (!info && view.phase !== 'result')) { clearFill(); return []; }
    if (view.goAt) fill.goAt = view.goAt;
    const want = fill.goAt ? (link?.serverNow() ?? Date.now()) - fill.goAt : -1;
    // (the room's clock is a guess that shifts a little: the cars follow it without a jerk)
    fill.ms += dt * 1000;
    if (want <= 0 || Math.abs(want - fill.ms) > 500) fill.ms = want; else fill.ms += (want - fill.ms) * Math.min(1, dt * 2);
    const out = [];
    for (const f of fill.list) { f.pose = f.poseAt(fill.ms, ground); if (f.pose) out.push({ slot: f.slot, pose: f.pose, braking: f.braking(fill.ms), empty: false, away: false }); }
    return out;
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
      startFill(course);
      graceUntil = ticks + GRACE_TICKS;
      count('mp_race_start', { course: course.id, field: race.view.entrants?.length ?? 1 });
      return true;
    },
    release() { restoreTraffic(); release(); },
  });

  // -------------------------------------------------------------------------------------- the room
  const others = () => [...room.players].filter(([slot]) => slot !== room.me);
  /** A driver in the room as the player sees them: a driver the player hid has no name (online-safety/hidden.mjs). */
  const nameOf = (slot) => { const p = room?.players.get(slot); return p ? shownName(p) : '?'; };
  const hiddenSlot = (slot) => { const p = room?.players.get(slot); return Boolean(p && slot !== room.me && isHidden(p)); };
  function showView(slot) {
    const p = room.players.get(slot);
    if (p && slot !== room.me) views.set(slot, { name: shownName(p), car: viewModel(p.car), tag: !isHidden(p) });
  }
  function addPlayer(p) {
    room.players.set(p.i, { name: p.name, pid: typeof p.pid === 'string' && p.pid ? p.pid : null, car: cleanCar(p.car), member: Boolean(p.member), track: createTrack({ delayMs: room.open ? LOBBY_DELAY_MS : SMOOTH.delayMs, minDelayMs: SMOOTH.nearDelayMs }), pose: null, metre: null });
    showView(p.i);
  }
  /** The drawn car for a model id another player drives (a model this game cannot draw is a taxi). */
  function viewModel(id) { return cleanCar(id); }
  function refresh() { ui.setRoom(room, linkStatus); refreshRace(); }
  function refreshRace() {
    const why = blocked();
    ui.setRace(race.view, { me: room?.me ?? -1, players: room?.players ?? new Map(), courseName, blocked: why ? WHY[why] ?? WHY.busy : null, now: link?.serverNow() ?? Date.now(), nameOf });
  }
  function setUrl(code) {
    try {
      const url = new URL(location.href);
      if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
      history.replaceState(history.state, '', url);
    } catch { /* an embedded page without history */ }
  }
  // (inside the apps the page's own address opens nowhere else: the link goes to the game's site)
  const inviteLink = (code = room.code) => inviteUrl(location.href, code, { local: setup.local, app });

  function onWelcome(m) {
    views.hideAll();
    room = { code: m.code, open: Boolean(m.open), me: m.you, players: new Map() };
    for (const p of m.players) addPlayer(p);
    arrival.welcome(room.open && others().length > LOBBY_MEET_MOST ? 0 : others().length, Date.now());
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
      case 'join': addPlayer(m.p); if (!room.open && !hiddenSlot(m.p.i)) ui.toast(m.p.name + ' joined the room'); refresh(); return;
      case 'leave': {
        const p = room.players.get(m.i);
        if (!p) return;
        const quiet = hiddenSlot(m.i);
        room.players.delete(m.i); views.remove(m.i);
        if (!room.open && !quiet) ui.toast(p.name + ' left the room');
        refresh();
        return;
      }
      case 'me': {
        const p = room.players.get(m.i);
        if (p) { p.car = cleanCar(m.car); showView(m.i); }
        return;
      }
      // (a name other drivers reported went back to a friendly one: everyone sees the new one, the driver too)
      case 'name': {
        const p = room.players.get(m.i);
        if (!p || typeof m.name !== 'string') return;
        p.name = m.name;
        showView(m.i);
        if (m.i === room.me) { ui.toast('Other drivers reported your name. You are now ' + m.name + '.'); void identity.refresh().then(showAccount); }
        refresh();
        return;
      }
      case 'reported': return;
      case 'honk': { const p = room.players.get(m.i); if (p && !hiddenSlot(m.i)) ui.toast(p.name + ' honked', { passing: true }); return; }
      case 'tag': onTag(m); return;
      case 'say': {
        const p = room.players.get(m.i);
        if (!p || !isSay(m.k) || hiddenSlot(m.i)) return;
        views.say(m.i, SAY[m.k]);
        ui.toast(p.name + ': ' + SAY[m.k], { passing: true });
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
        joinNearRace(m);
        // (a race with the drivers next to this one began: they are not matched again until they part, near-race.mjs)
        if (m.phase === 'grid' && before.phase !== 'grid' && m.entrants?.includes(room.me)) nearRace.done(m.entrants.filter((s) => s !== room.me), Date.now());
        refreshRace();
        return;
      }
      // (the game inside an app cannot reload into a newer game: the App Store brings it)
      case 'err': ui.say(m.code === 'version' && app ? 'Update Fog City to play online.' : m.message ?? 'The room refused that.', true); return;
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
        if (detail.code === 4005) lobby = false; // (an account closed for abuse: the lobby is not asked for again until the player presses Join)
        if (detail.code !== 1000) ui.say(detail.code === 4004 && app ? 'Update Fog City to play online.' : detail.error?.message ?? (detail.code === 4003 ? 'That room is full.' : detail.code === 4005 ? 'This account can no longer play online.' : 'The room closed the connection.'), true);
        setUrl(null);
      }
    }
    refresh();
  }

  let wantedCode = null;
  /** beside: the player follows an invite, so they are put beside the friend who is there. */
  // (the first time this page joins the lobby by itself, a small lobby's driver is met: owner, 2026-12-29 "when the game starts,
  // make it start so like the two of us show up next to each other". A crowded lobby moves nobody)
  let lobbyMet = false;
  const LOBBY_MEET_MOST = 4;
  async function enter(raw, { beside = false, meet = false } = {}) {
    const code = cleanRoomCode(raw);
    if (!code) return { ok: false, message: 'A room code is 4 to 8 letters or digits.' };
    if (entering) return { ok: false, message: 'Joining…' };
    entering = true;
    try {
      // (joining after "Delete my online data" is the player's choice to play online again)
      if (off) { setOff(false); online ??= startOnline({ base: setup.base, session: () => identity.token, where: () => whereNow }); }
      const s = await identity.start();
      // (429: too many new players at this address in the hour, such as a school. They still get in, as a visitor without an account.)
      if (!s.ok && s.status !== 429) return { ok: false, offline: Boolean(s.offline), banned: s.error === 'banned', message: s.offline ? 'The multiplayer server is not answering. Try again in a moment.' : s.message };
      showAccount();
      leave(false);
      if ((beside && !isOpenRoom(code)) || meet) arrival.begin();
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
    const meet = auto && !lobbyMet;
    lobbyMet = true;
    const e = await enter(r.data.code, { meet });
    // (an account closed for abuse is told once, here when nobody pressed Join; the lobby is not asked for again until they do)
    if (e.banned) { lobby = false; if (auto) ui.say(e.message, true); }
    return e;
  }
  function leave(clearUrl = true) {
    race.quit(); clearFill();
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
  /** Nothing has the player, so the room may put them beside another driver or into a race without a question (2026-12-29: a player
   *  who had just begun the Alcatraz heist was put a mile away beside another driver, and then into a race with them). */
  function leftAlone() { return mayTake({ stuck: stuck(), tag: playing(tag, room?.me), engaged: engaged() }); }
  /** Puts the player's car on the street behind another driver. */
  function goTo(slot) {
    const p = room?.players.get(slot);
    if (!p || slot === room.me) return { ok: false, message: 'That driver has left.' };
    const name = shownName(p);
    if (!p.pose) return { ok: false, message: 'Still finding ' + name + '. Try again in a moment.' };
    const why = stuck();
    if (why) return { ok: false, message: why };
    if (playing(tag, room.me)) return { ok: false, message: 'Leave the game of tag first.' };
    if (inRace(slot)) return { ok: false, message: name + ' is in a race. Try again after it.' };
    if (!travel(meetPoint(p.pose))) return { ok: false, message: 'There is no clear street beside ' + name + '. Try again in a moment.' };
    arrival.gone();
    graceUntil = ticks + GRACE_TICKS;
    count('mp_meet', { open: room.open });
    ui.toast('You are beside ' + name);
    return { ok: true };
  }
  function arrive() {
    if (!arrival.on || !room || !whereNow) return;
    const targets = others().filter(([slot, p]) => p.pose && !isHidden(p) && !inRace(slot)).map(([slot, p]) => ({ slot, name: p.name, metres: metres(p.pose, whereNow) }));
    const next = arrival.step({ now: Date.now(), targets, blocked: !leftAlone() });
    if (next?.late) ui.toast('To join ' + next.late + ', open Multiplayer and press Go to');
    else if (next) goTo(next.go);
  }
  // ------------------------------------------------------------------------------------ racing the driver next to you
  // (owner, 2026-12-29: "if we're next to each other, it should start us in a race together"; near-race.mjs)
  const nearRace = createNearRace();
  function nearStep() {
    if (!room || !whereNow) { nearRace.step({ now: Date.now(), me: null }); return; }
    const free = race.view.phase === 'idle' && leftAlone();
    const list = others().filter(([slot, p]) => p.pose && !isHidden(p) && !inRace(slot) && !((p.pose.f | 0) & (FLAG.foot | FLAG.away)))
      .map(([slot, p]) => ({ slot, name: shownName(p), x: p.pose.x, z: p.pose.z }));
    const next = nearRace.step({ now: Date.now(), me: whereNow, mySlot: room.me, others: list, free });
    if (next?.warn) ui.toast('Next to ' + next.warn.join(' and ') + ': a race starts in a moment. Drive off to skip it.');
    if (!next?.propose) return;
    const course = nearestCourse(courses.map((c) => courseOf(c.id)).filter(Boolean), whereNow);
    nearRace.done(next.propose, Date.now());
    if (!course || !link?.send({ t: 'race', a: 'propose', course, near: next.propose })) return;
    count('mp_near_race', { field: next.propose.length + 1 });
    ui.toast('Racing ' + next.propose.map(nameOf).join(' and ') + ' at ' + (courseName(course) ?? 'the nearest course') + '!');
  }
  /** The room's race was asked for by a driver next to this one, naming this player: say "in" without a key. */
  function joinNearRace(m) {
    const by = room?.players.get(m.by)?.pose ?? null;
    if (!wantsIn(m, room.me, by, whereNow) || !leftAlone()) return;
    if (!link?.send({ t: 'race', a: 'in' })) return;
    nearRace.done([m.by], Date.now());
    ui.toast('Racing ' + nameOf(m.by) + ' at ' + (courseName(m.course) ?? m.course) + '!');
  }
  // ------------------------------------------------------------------------------------ tag
  const drawn = () => others().filter(([, p]) => p.pose).map(([slot, p]) => ({ slot, name: shownName(p), x: p.pose.x, z: p.pose.z }));
  function onTag(m) {
    const before = tag;
    tag = m;
    views.markIt(m.phase === 'on' ? m.it : null);
    if (m.phase === 'on' && playing(m, room.me) && before.phase === 'on' && before.id === m.id && before.it !== m.it) {
      const name = (slot) => { const p = room.players.get(slot); return p ? shownName(p) : 'A driver'; };
      ui.toast(m.it === room.me ? name(before.it) + ' tagged you' : before.it === room.me ? 'You tagged ' + name(m.it) : name(m.it) + ' is it');
    }
    if (m.phase === 'result' && before.phase === 'on' && playing(before, room.me)) count('mp_tag_finish', { position: m.rows.find((r) => r.i === room.me)?.place ?? 0, field: m.rows.length });
    refreshTag();
  }
  function refreshTag() {
    const me = room?.me ?? -1, seen = (slot, name, pid) => seenName(room.players, slot, name, pid);
    // (a driver this player hid stays hidden in the offer and the result too)
    const view = !room ? { phase: 'idle' } : { ...tag, ...(tag.byName ? { byName: seen(tag.by, tag.byName, tag.byPid) } : {}), ...(tag.rows ? { rows: tag.rows.map((r) => ({ ...r, name: seen(r.i, r.name, r.pid) })) } : {}) };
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
    // (who heard it: everyone else in the room. Owner, 2026-12-29: "if I say follow me or if I say hi, will it send it to her?")
    const heard = others().filter(([, p]) => !isHidden(p)).map(([, p]) => p.name);
    ui.toast('You to ' + (heard.length ? (heard.length <= 2 ? heard.join(' and ') : 'everyone in the room') : 'nobody yet') + ': ' + SAY[k], { passing: true });
    return { ok: true };
  }
  function propose(courseId) {
    const why = blocked();
    if (why) return { ok: false, message: WHY[why] ?? WHY.busy };
    return link?.send({ t: 'race', a: 'propose', course: courseId }) ? { ok: true } : { ok: false, message: 'Not connected to the room.' };
  }

  /** After a new name or a sign-in: the room learns it when this page comes in again. */
  function rejoin() { const code = room?.code; if (code) { leave(false); void enter(code); } }
  // (the apps show no "Sign in with Google": an app that offers it must offer Sign in with Apple too, App Store Review Guideline 4.8)
  function showAccount() { ui.setAccount(off || rules ? null : identity.account, { googleClientId: app ? null : serverConfig?.googleClientId ?? null, off, rules, app }); }
  /** The rules for online play, asked in the panel while online play waits for them: true once the player agreed. */
  async function rulesOk() {
    if (!rules) return true;
    if (!(await ui.askRules())) return false;
    agreeToRules();
    return true;
  }

  /** "Delete my online data", this service's part: the account on the server and everything kept here. */
  async function removeAccount() {
    const had = Boolean(identity.token);
    const r = had ? await identity.remove() : { ok: true };
    if (!r.ok) return r;
    setOff(true);
    lobby = false; wanted = null;
    leave();
    online?.stop(); online = null;
    showAccount();
    return { ok: true };
  }
  registerOnlineService('multiplayer', { label: 'your multiplayer account (driver name, races, reports about you)', remove: removeAccount });
  /** Report the driver in `slot` (why: protocol.mjs REPORT_WHY). The room keeps it; the player stops seeing them. */
  function report(slot, why) {
    const p = room?.players.get(slot);
    if (!p || slot === room.me) return { ok: false, message: 'That driver has left.' };
    if (!link?.send({ t: 'report', i: slot, why })) return { ok: false, message: 'Not connected to the room. Try again in a moment.' };
    hideDriver(p);
    return { ok: true, message: THANKS };
  }
  /** Report a driver online outside the room (the panel's Drivers online list): the server keeps it; the player stops seeing them. */
  async function reportOnline({ pid, name }, why) {
    const r = await identity.report({ pid, name, why });
    if (!r.ok) return { ok: false, message: r.offline ? 'The multiplayer server is not answering. Try again in a moment.' : r.message };
    hideDriver({ pid, name });
    return { ok: true, message: THANKS };
  }
  // (a driver hidden or shown again, here or in another panel: their tag, the lists and the cards follow)
  onHiddenChange(() => { if (!room) return; for (const [slot] of others()) showView(slot); refresh(); });

  const ui = createUi({ $, courses, slotColour, app, on: {
    async quick() { if (!(await rulesOk())) return NOT_AGREED; full.clear(); lobby = true; return quick(); },
    // (the code is made here, so its link can be copied or shared in the same press: browsers refuse that after a wait.
    // asks: the rules come first, so the link is handed over after them)
    newRoom: () => { const code = makeRoomCode(); return { link: inviteLink(code), asks: rules, enter: async () => ((await rulesOk()) ? enter(code) : NOT_AGREED) }; },
    join: async (code) => ((await rulesOk()) ? enter(code, { beside: true }) : NOT_AGREED),
    goTo, say,
    tag: { start: () => tagGo('start'), join: () => tagGo('join'), leave: () => tagGo('leave'), skip() { tagSkipped = tag.id; refreshTag(); } },
    // (leaving the lobby keeps this page out of it until the player joins again; leaving a private room goes back to the lobby)
    leave: () => { if (room?.open) lobby = false; else { lobby = true; lobbyAt = Date.now() + 1500; } leave(); },
    invite: () => inviteLink(),
    async rename(name) {
      const r = await identity.rename(onlineName(name) ?? name);
      if (!r.ok) return { ok: false, message: r.offline ? 'The multiplayer server is not answering.' : r.message };
      showAccount(); rejoin(); online?.renew();
      // (one name for the whole game: the start screen and the boards take it too)
      if (keeper && onlineName(keeper.get()) !== r.account.name) void keeper.set(r.account.name);
      return { ok: true, message: 'You are now ' + r.account.name + '.' };
    },
    async google(credential) {
      const r = await identity.google(credential);
      if (!r.ok) return { ok: false, message: r.offline ? 'The multiplayer server is not answering.' : r.message };
      showAccount(); rejoin(); online?.renew();
      return { ok: true, message: 'Signed in as ' + r.account.name + '.' };
    },
    async signOut() { identity.signOut(); leave(); await identity.start(); showAccount(); online?.renew(); return { ok: true, message: 'Signed out on this device.' }; },
    report: (slot, why) => report(slot, why),
    hide(slot) { const p = room?.players.get(slot); if (p) hideDriver(p); },
    reportOnline: (d, why) => reportOnline(d, why),
    hideOnline(d) { hideDriver({ pid: d.pid, name: d.name }); },
    async deleteAll() { const r = await deleteOnlineData(); return { ok: r.ok, message: deleteSummary(r) }; },
    propose,
    answer(a) { if (a === 'in' && blocked()) return; link?.send({ t: 'race', a }); },
    cancel() { link?.send({ t: 'race', a: 'cancel' }); },
    quit: () => hooks.quitRace(),
  } });
  ui.setRoom(null);
  refreshRace();
  // (the panel's Drivers online list: nobody after "Delete my online data")
  onOnlineChange(() => ui.setOnline(off ? [] : driversOnline()));
  // (who this device is, and whether Google sign-in is on: asked in the background, the drive does not wait;
  // after "Delete my online data", or before the rules inside the apps, nothing is asked until the player joins)
  function goOnline() {
    void identity.config().then((c) => { serverConfig = c; return off || rules ? null : identity.start(); }).then((s) => {
      started = true;
      if (off || rules) return;
      online ??= startOnline({ base: setup.base, session: () => identity.token, where: () => whereNow });
      if (s?.ok) { showAccount(); void syncName(); } else ui.setAccount(identity.account, { offline: true, app });
    });
  }
  if (off || rules) { started = true; showAccount(); } else goOnline();
  // The name the player typed for the game (the start screen, the pause menu, a result card: menu-clean/name.mjs) is
  // their driver name online too, over their car and on the map (owner, 2026-12-29: "we should allow them to put their names in").
  let keeper = null;
  try { keeper = nameKeeper(); } catch { /* no name keeper: the online name stays the server's */ }
  async function syncName() {
    // (one name everywhere: the game's driver name, typed or the one it made up, is the online one too. Owner, 2026-12-29:
    // "my mission mover shouldn't be my ... should just follow my other driver tag")
    const own = keeper?.get() ?? null, a = identity.account, name = own && (onlineName(own) ?? own); // (in the server's letters)
    if (!name || !a || a.nameLocked || a.name === name || off || rules) return;
    const r = await identity.rename(name);
    if (!r.ok) { if (!r.offline) ui.toast('Online name: ' + r.message); return; }
    showAccount(); rejoin(); online?.renew();
  }
  keeper?.on(() => { void syncName(); });
  // (the player agreed to the rules, in this panel or in the Leaderboard panel: online play starts, and the lobby
  // is joined once they drive; Join, pressed in this panel, goes on at once, so the lobby waits a moment for it)
  onRulesAgreed(() => {
    if (!rules) return;
    rules = false;
    showAccount();
    if (off) return;
    lobby = true; lobbyAt = Date.now() + 5000; started = false;
    goOnline();
  });

  addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    const k = event.key.toLowerCase();
    if (k === MP_KEYS.panel && !$('hud')?.hidden) ui.toggle();
    else if (k === MP_KEYS.say && room && !$('hud')?.hidden) ui.toggleSay();
    else if (ui.sayKey(k)) return;
    else if (room && race.view.phase === 'idle' && (tag.phase === 'wait' || tag.phase === 'on') && !playing(tag, room.me) && tagSkipped !== tag.id && (k === 'y' || k === 'n')) {
      event.preventDefault(); // (N here declines: it does not also turn the night on, main.js)
      if (k === 'y') tagGo('join'); else { tagSkipped = tag.id; refreshTag(); }
    }
    else if (room && race.view.phase === 'gather' && !race.view.in.includes(room.me) && !race.view.out.includes(room.me)) {
      if (k === 'y' && !blocked()) link?.send({ t: 'race', a: 'in' });
      else if (k === 'n') { event.preventDefault(); link?.send({ t: 'race', a: 'out' }); }
    }
  });

  const hooks = {
    /** Once per sim tick. car: the player's car; braking; foot (the player is out of the car); away (no car to show, such as on a streetcar); horn. */
    tick({ car, braking = false, foot = false, away = false, horn = false }) {
      ticks++;
      whereNow = away || !car ? null : { x: car.x, z: car.z, heading: car.heading };
      simClock += TICK_MS;
      if (wanted && !rules && !room && !link && !entering && Date.now() >= wantedAt) {
        // (the room a link named: a server that does not answer at once, as while the city is still loading, is asked again a few times)
        const code = wanted; wanted = null;
        void enter(code, { beside: true }).then((r) => { if (r.ok) return; if (r.offline && ++wantedTries < 5) { wanted = code; wantedAt = Date.now() + 4000; } else { if (r.banned) lobby = false; ui.say(r.message, true); } });
      }
      if (lobby && started && !wanted && !room && !link && !entering && Date.now() >= lobbyAt) {
        lobbyAt = Date.now() + LOBBY_RETRY_MS;
        void quick(true);
        // (a server that did not answer at the start: its settings, such as Google sign-in, are asked for again)
        if (!serverConfig?.version) void identity.config().then((c) => { if (c?.version) { serverConfig = c; showAccount(); } });
      }
      // (inside the apps, before the rules: one hint per page, once the player has driven a while with nothing else to do)
      if (rules && !hinted && !off && car && !away && !foot) {
        if (blocked()) calm = 0;
        else if (++calm > HINT_AFTER) { hinted = true; ui.toast('Race other drivers online: choose Multiplayer.'); }
      }
      if (!room || linkStatus !== 'open') { hornWas = horn; return; }
      race.tick(car);
      if (ticks % 30 === 0) { arrive(); nearStep(); nearSomeone = Boolean(whereNow) && others().some(([, p]) => p.pose && Math.hypot(p.pose.x - whereNow.x, p.pose.z - whereNow.z) < NEAR_SEND_M); }
      if (ticks % (nearSomeone ? NEAR_SEND_EVERY : room.open ? LOBBY_SEND_EVERY : SEND_EVERY) === 0) {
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
      views.frame(dt, [...list, ...fillFrame(dt)], viewer);

      // the race over the drive
      const view = race.view, info = race.info().mine;
      if (info && !info.started) {
        const left = race.countdown();
        ui.count(view.phase === 'grid' ? 'Waiting for the other drivers…' : left === null ? null : left > 3 ? 'Get ready' : Math.max(1, Math.ceil(left)));
        goShownUntil = nowMs + 1100;
      } else ui.count(info && info.finishedMs === null && nowMs < goShownUntil ? 'GO' : null);
      if (info?.started && (view.phase === 'racing' || view.phase === 'countdown')) {
        const cars = view.entrants.map((slot) => ({ i: slot, name: nameOf(slot), metre: slot === room.me ? info.best : room.players.get(slot)?.metre }));
        const past = fill.list.filter((f) => f.finishMs <= fill.ms);
        for (const f of fill.list) if (!past.includes(f)) cars.push({ i: f.slot, name: f.name, metre: f.metreAt(fill.ms) });
        const rows = withFillers(liveStandings(cars, view.done ?? [], room.players), past);
        const lead = rows.find((r) => r.ms === null)?.metre ?? 0;
        for (const r of rows) { r.me = r.i === room.me; r.gapM = r.ms === null ? lead - r.metre : 0; }
        const own = rows.find((r) => r.me);
        ui.status({ place: own?.place ?? rows.length, of: rows.length, seconds: race.clock(), finished: info.finishedMs !== null });
        ui.standings(rows.length > 1 ? rows : null);
      } else { ui.status(null); ui.standings(null); }
      ui.result(view.phase === 'result' ? { id: view.id, courseName: courseName(view.course) ?? view.course, rows: withFillers(view.rows.map((r) => ({ ...r, name: seenName(room.players, r.i, r.name, r.pid) })), fill.raceId === view.id ? fill.list : []), me: room.me, course: view.course } : null);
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
    /** Out of the race, still in the room (the city map takes the player somewhere else). */
    quitRace() { race.quit(); refreshRace(); },
    /** The room's clock (ms) as this page has it, or null offline: two test pages on two machines line their drives up by it. */
    serverNow: () => link?.serverNow() ?? null,
    /** R: where a race puts the car back (see live-race.mjs), or undefined when no race has a say. */
    reset() { const p = race.reset(); if (p) graceUntil = ticks + GRACE_TICKS; return p; },
    /** The other drivers for the map: [{ slot, name, colour, x, z, heading }]. */
    players: () => (room ? others().filter(([, p]) => p.pose).map(([slot, p]) => ({ slot, name: isHidden(p) ? '' : p.name, colour: slotColour(slot), x: p.pose.x, z: p.pose.z, heading: p.pose.heading }))
      .concat(fill.list.filter((f) => f.pose).map((f) => ({ slot: f.slot, name: f.name, colour: slotColour(f.slot), x: f.pose.x, z: f.pose.z, heading: f.pose.heading }))) : []),
    // (test hooks and the console)
    join: (code) => enter(code),
    quick, leave, goTo, say, tag: tagGo,
    propose: (courseId) => link?.send({ t: 'race', a: 'propose', course: courseId }) ?? false,
    answer: (a) => link?.send({ t: 'race', a }) ?? false,
    report: (slot, why) => report(slot, why),
    info: () => ({ on: true, off, rules, app, base: setup.base, online: { open: Boolean(online?.open), count: onlineCount() }, account: identity.account, link: linkStatus, rtt: link?.rtt ?? null, solid,
      room: room && { code: room.code, open: room.open, me: room.me, players: [...room.players].map(([slot, p]) => ({ slot, name: p.name, pid: p.pid, hidden: hiddenSlot(slot), car: p.car, member: p.member, metre: p.metre,
        x: p.pose?.x ?? null, z: p.pose?.z ?? null, heading: p.pose?.heading ?? null, speed: p.pose?.speed ?? null, stale: p.pose?.stale ?? null, heard: p.track.count, delayMs: Math.round(p.track.delayMs), heardMsAgo: Math.round(performance.now() - p.track.heardAt) })), sendHz: nearSomeone ? MP.nearPoseHz : room.open ? MP.lobbyPoseHz : MP.poseHz },
      race: race.info(), near: nearRace.info(), fill: fill.list.map((f) => ({ slot: f.slot, name: f.name, finishMs: f.finishMs, metre: Math.round(f.metreAt(fill.ms)) })), tag, cars: views.info(), ui: ui.info(), hiddenTraffic: hidden.size }),
  };
  globalThis.__fogMultiplayer = hooks;
  return hooks;
}
