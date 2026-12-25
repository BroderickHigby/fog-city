// waterfront/missions: the missions of the city, and the one way all of them start, run and end.
//
// (Owner, 2026-12-24: "it needs to be easy to understand how it works ... ways for people to start and do the different tasks ... maybe
// they're on the map, or ... one of the announcers say it, and then or it pops up and that's what you do".)
//
//   table.mjs    the missions, one row each      icons.mjs   their signs
//   starts.mjs   when one starts: the ring in the street, the radio call      offers.mjs   which one is offered, and which is next
//   run.mjs      one mission from its start card to its result                hud.js, rings.js   what the player sees of all this
//   chase/       cars that hunt the player, for any mission
//
// HOW ONE STARTS, one press each: drive slowly (or walk) into its glowing ring; "Start now" on the city map (its place there is one of the
// Playground's, playground/index.js addPlaces); "Play" (Y) on the offer that comes with a radio call; "Next" on the last one's result.
// And the ten-minute loop plays one right after its race: play(id, { from: 'loop' }) starts where the car is, whatever its speed, and
// shows no result card: the loop's card tells it.
//
// What holds the player ends first, as for every button of the city map (main.js letGo): no question, no penalty. Nothing of a mission
// needs the player to be near its ring, or to finish it: "Stop" ends it at once, and so do a race, the fly view and a jump on the map.
//
// globalThis.__fogMissions, for the rest of the game: see the end of this file. ?missions=off leaves the module out; ?missions=<id>
// has only that one.
import { attachRowSpots, bestOffer, createRecord, nearestSpot, nextAfter } from './offers.mjs';
import { streetHands } from '../street-events/env.js';
import { createChase } from './chase/index.js';
import { createHud } from './hud.js';
import { ICONS } from './icons.mjs';
import { createRings } from './rings.js';
import { createRun } from './run.mjs';
import { createStarts } from './starts.mjs';
import { MISSIONS } from './table.mjs';
import { CALL } from './sounds.mjs';

/** So near (m) a mission begins where the car stands; so near the car is simply put at the ring; further off a picture covers the way. */
const HERE_M = 14, NEAR_M = 260;
/** Which missions are open is asked again this often (s). */
const LOOK_S = 0.5;

export function attachMissions(ctx, { missions = MISSIONS } = {}) {
  const only = ctx.params?.get?.('missions');
  if (only === 'off' || !ctx.traffic?.wayAt || !ctx.knocks) return null;
  const rows = missions.some((r) => r.id === only) ? missions.filter((r) => r.id === only) : missions;
  const hands = streetHands(ctx), record = createRecord(ctx.storage), all = attachRowSpots(rows), listeners = new Set(), files = new Set();
  const pg = () => globalThis.__fogPlayground ?? null;
  const isOpen = (row) => { try { return row.when ? row.when() === true : true; } catch { return false; } };
  let open = all, look = 0, last = null, lastPlayed = null, calls = 0;
  const openRows = () => rows.filter(isOpen);
  const rowOf = (id) => rows.find((r) => r.id === id) ?? null;
  const placeOf = (row, spot) => all.find((p) => p.row === row && p.spot === spot) ?? null;

  // ---------------------------------------------------------------- the hands of one mission
  // (who a mission brings along: people for the street, drawn and avoided like everybody else in it, and somebody on the back seat)
  const cast = { owner: null, people: [], rider: null };
  const street = {
    env: (me) => ({ ...hands.of(me), place: (pose) => ctx.act.place(pose),
      cast: { people(list) { cast.owner = me; cast.people = list ?? []; }, rider(who) { cast.owner = me; cast.rider = who ?? null; } } }),
    along: hands.along,
    drop(me) { hands.drop(me); if (cast.owner === me) { cast.owner = null; cast.people = []; cast.rider = null; } },
    chase: (options, env) => createChase(env, options),
  };
  const hud = createHud({
    slot: ctx.hud ? (node) => ctx.hud.slot('left', node, { order: 6 }) : null,
    act: { stop: () => run.close('cancel'), close: () => run.close('close'), retry: () => again(), next: () => { const n = following(); if (n) begin(n, { from: 'next' }); }, take: () => { const o = starts.info().offer; if (o) { starts.away(); begin(o, { from: 'offer' }); } } },
  });
  const starts = createStarts({ called: record.count() });
  const rings = createRings(ctx.scene, hands.env.ground);
  const me = () => { const g = ctx.get(); return g.walking ?? g.car; };
  /** The place that "Next" on the result starts. */
  function following() {
    const id = run.live(), at = me(), n = id && at ? nextAfter(openRows(), record.of, id, at) : null;
    return n ? placeOf(n.row, n.spot) : null;
  }
  const run = createRun({
    hud, street,
    done(row, out, from) {
      const kept = record.add(row.id, out);
      if (out.cents) {
        hands.pay.add(out.cents);
        if (from === 'loop') hands.pay.settle(); else hands.pay.bank(); // (the loop's own card says what it paid)
      }
      ctx.emit?.('mission', { id: row.id, name: row.name, won: out.won, stars: out.stars, cents: out.cents, seconds: Math.round(out.seconds), first: kept.first });
      return { next: following()?.row ?? null, best: kept.best };
    },
    told(event) {
      if (event.type === 'start') lastPlayed = event.id;
      for (const fn of [...listeners]) { try { fn({ ...event }); } catch (error) { console.warn('[missions] listener', error); } }
    },
  });

  // ---------------------------------------------------------------- one begins
  const poseOf = (p) => ({ x: p.x, z: p.z, heading: p.heading });
  function start(place, { from, pose, stage = 0, retry = false }) {
    starts.used(place);
    last = null;
    return run.begin(place.row, place.spot, { pose, from, stage, retry });
  }
  /** Begin at a place of the table: where the car stands when it is there already (or for the loop), else the car is brought. */
  function begin(place, { from = 'map', here = false, pose = null, ...more } = {}) {
    const g = ctx.get(), at = pose ?? poseOf(place), atWheel = Boolean(g.car) && !g.walking && g.riding !== 'tram' && g.mode === 'driver';
    if (!place || !isOpen(place.row) || hands.online() || pg()?.hopping?.()) return false;
    const far = atWheel ? Math.hypot(g.car.x - at.x, g.car.z - at.z) : Infinity;
    if (atWheel && (here || (far < HERE_M && !more.retry))) { letGo(); return start(place, { from, ...more, pose: poseOf(g.car) }); }
    if (atWheel && far < NEAR_M) { letGo(); if (ctx.act.place(at)) return start(place, { from, ...more, pose: at }); }
    // (the picture's own letGo ends what is on)
    return Boolean(pg()?.travel?.(at, place.row.name, (went) => { if (went) start(place, { from, ...more, pose: at }); }));
  }
  /** What holds the player ends: a ride, a race, a challenge, the last mission's card. */
  function letGo() { if (run.live()) run.close('next'); if (pg()?.letGo) pg().letGo(); else ctx.act.letGo?.(); }
  function again(from = null) {
    const was = run.again(), row = was && rowOf(was.id), place = row && placeOf(row, was.spot);
    return place ? begin(place, { from: from ?? was.from, pose: poseOf(was.pose), stage: was.stage, retry: true }) : false;
  }

  // ---------------------------------------------------------------- each frame
  const ask = { dt: 0, free: false, foot: false, x: 0, z: 0, speed: 0, spots: open, pick: () => { const at = me(), o = bestOffer(openRows(), record.of, at, { not: lastPlayed ? [lastPlayed] : [], within: Infinity }); return o ? { ...placeOf(o.row, o.spot), meters: o.meters } : null; } };
  const view = { x: 0, y: 0, z: 0 };
  function frame(f) {
    const g = f.g, s = f.state, now = g.car;
    hands.frame(f);
    if (!now) { hands.flush(f); return; }
    if ((look -= f.dt) <= 0) { look = LOOK_S; const list = all.filter((p) => isOpen(p.row)); if (list.length !== open.length || list.some((p, i) => p !== open[i])) open = list; }
    // (put elsewhere at once: not driven through what stands between)
    if (!last || Math.hypot(now.x - last.x, now.z - last.z) > 25 + Math.abs(now.speed) * f.ticks * (1.5 / 60)) last = { ...now };
    // Something else has the car: the mission ends, without a word.
    if (run.live() && (hands.online() || s.racing || s.run || s.intro || (g.mode !== 'driver' && !s.menu) || pg()?.hopping?.())) run.close('race');
    if (run.live()) {
      run.step(f.ticks, last, now, g.walking ?? null, g);
      run.draw(f.dt, now);
    }
    const live = run.live(), at = g.walking ?? now;
    ask.dt = f.ticks / 60; ask.foot = Boolean(g.walking); ask.x = at.x; ask.z = at.z; ask.speed = g.walking ? 0 : now.speed; ask.spots = open;
    ask.free = !live && !hands.online() && !s.map && !s.card && !s.menu && !s.quiet && !pg()?.hopping?.() && (s.roam || (s.onFoot && g.mode === 'driver' && !s.racing && !s.run && !s.intro && g.riding !== 'tram' && !ctx.held?.()));
    const out = starts.step(ask);
    if (out.near && !files.has(out.near.id)) { files.add(out.near.id); Promise.resolve().then(out.near.row.load).catch(() => files.delete(out.near?.id)); }
    if (out.start) begin(out.start, { from: 'ring', here: !g.walking });
    if (out.call) call(out.call);
    hud.offer(out.offer && !live ? { row: out.offer.row, text: out.offer.row.goal } : null);
    // (the light columns stand back while a fare is on: its own column is the one that leads)
    const cam = ctx.camera, e = cam.matrixWorld.elements;
    view.x = cam.position.x; view.y = cam.position.y; view.z = cam.position.z;
    rings.frame(f.dt, open, view, Boolean(live) || s.racing || Boolean(s.run) || s.intro || s.quiet || hands.online() || s.fare === 'drop');
    if (live) hud.frame(at, Math.atan2(-e[8], e[10]));
    last = { x: now.x, y: now.y, z: now.z, heading: now.heading, speed: now.speed, lateral: now.lateral, grounded: now.grounded };
    hands.flush(f);
  }
  /** Bay FM calls one out: its voice when the line is recorded, a sound that makes one look up, and the offer. */
  function call(o) {
    calls++;
    hands.sound.play(CALL);
    if (o.row.call) ctx.audio?.()?.voiceLine?.('bay-fm', o.row.call);
  }

  // ---------------------------------------------------------------- keys and the gamepad
  addEventListener('keydown', (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName ?? '')) return;
    const key = event.key.toLowerCase(), up = hud.up();
    if (pg()?.mapOpen?.()) return;
    const what = up.result ? (key === 'enter' || key === 'y' ? 'main' : key === 'r' ? 'retry' : key === 'n' ? 'next' : key === 'x' || key === 'escape' ? 'close' : null) : null;
    if (what && hud.press(what)) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    if (key === 'y' && hud.offered() && ask.free) { event.stopImmediatePropagation(); hud.nodes.offer.click(); }
  }, true);

  // The missions among the places of the city map and the small map.
  const kindOf = (row) => ({ label: 'Mission', colour: row.color, glyph: '', icon: (g) => { g.save(); g.scale(1 / 12, 1 / 12); g.translate(-12, -12); g.fill(new Path2D(ICONS[row.icon] ?? ICONS.getaway), 'evenodd'); g.restore(); } });
  const places = () => open.map((p) => ({ id: p.id + ':' + p.spot, name: p.row.name, line: p.row.goal, place: p.place, start: { x: p.x, z: p.z, heading: p.heading }, kind: kindOf(p.row), stars: record.of(p.id)?.stars ?? 0 }));

  const api = Object.freeze({
    /** The best next mission for a player here: { id, name, goal, color, icon, x, z, meters } or null. One not done yet comes first; never the one just played. */
    offer(at = me()) {
      const o = at && bestOffer(openRows(), record.of, at, { not: lastPlayed ? [lastPlayed] : [] });
      return o ? { id: o.row.id, name: o.row.name, goal: o.row.goal, color: o.row.color, icon: o.row.icon, x: o.x, z: o.z, meters: o.meters } : null;
    },
    /** The purple line leads to its ring. */
    guide(id) { const row = rowOf(id), at = me(), n = row && isOpen(row) && at && nearestSpot(row, at); return n ? Boolean(pg()?.setWaypoint?.({ x: n.x, z: n.z, name: row.name })) : false; },
    /** Start it. from: 'loop' where the car is, at any speed, and no result card; else at its ring. retry: the same again from where it began. */
    play(id, { from = 'map', retry = false, spot = null } = {}) {
      const row = rowOf(id), at = me();
      if (!row || !at || !isOpen(row) || hands.online()) return false;
      if (retry && run.again()?.id === id) return again(from);
      const n = spot === null ? nearestSpot(row, at).spot : spot;
      return begin(placeOf(row, n), { from, here: from === 'loop' });
    },
    live: () => run.live(),
    /** Is the car held (the start card, the result)? main.js asks every tick. */
    holds: () => run.holds(),
    phase: () => run.phase(),
    /** The mission's people in the street and the one on the back seat (main.js draws them with everybody else). */
    people: () => cast.people,
    rider: () => cast.rider,
    /** Ends it, whatever it is at. */
    stop: () => run.close('cancel'),
    list: () => rows.map((r) => ({ id: r.id, name: r.name, open: isOpen(r), spots: r.spots, done: Boolean(record.of(r.id)?.done), stars: record.of(r.id)?.stars ?? 0, best: record.of(r.id)?.best ?? 0 })),
    /** Where they start: what else happens in the street keeps clear of these places (street-events/env.js). */
    spots: () => open,
    /** For the city map (playground/index.js). */
    places, startAt(key) { const p = all.find((o) => o.id + ':' + o.spot === key); return p ? begin(p, { from: 'map' }) : false; },
    /** main.js's menu pad: new presses of A and B. True when the result took them. */
    padCard: ({ a = false, b = false } = {}) => (a ? hud.press('main') : b ? hud.press('close') : false),
    /** fn({ type: 'start' | 'finish' | 'fail' | 'cancel', id, from, stars?, cash?, cents?, seconds? }); returns the way to stop listening. */
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    state: () => ({ ...run.state(), offer: starts.info(), rings: rings.info(), up: hud.up(), calls }),
  });
  globalThis.__fogMissions = api;
  return { frame, info: api.state, api };
}
