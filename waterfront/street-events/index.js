// waterfront/street-events: things that happen in the street right ahead of you. No card, no arrow, no countdown: you see it,
// you drive into it, it reacts, it pays, it is over, and a little later there is another one.
//
// (Owner, 2026-12-24: "Right now it's kind of a little bit boring because it's such a big city ... there needs to be more
// stimulation." The happenings (waterfront/happenings) send the player somewhere for minutes; these come to the player.)
//
//   director.mjs   when the next one comes, which one, how far ahead: a surprise every 30 to 60 seconds, one at a time
//   places.mjs     the road ahead and a spot on it; a side street that the player cannot see into
//   meeting.mjs    how the player meets one: took part, went by, turned off, never saw it
//   actors/        the moving things (instanced, one draw a shape); sounds.mjs, sound.js; pay.js: money that flies to the cash
//   kinds/         the events themselves, one file each (kinds/index.mjs lists them)
//
// A KIND (kinds/<id>.mjs) is { id, size, family, weight, along, needs, start(env, at) } (director.mjs, places.mjs spot()).
// start() returns a RUN, or null when it cannot be done here after all:
//   step(dt, car)   every tick of the sim (1/60 s) with the player's car { x, y, z, heading, speed, lateral }: null while it
//                   goes on, or how it ended ('joined', 'passed', 'left', 'lost': meeting.mjs). After that it is stepped and
//                   drawn on for `tail` seconds (default 3): falling confetti, robots that get up again
//   draw(dt, car)   every frame: puts the actors where things are now
//   end()           takes everything away, at any moment, also twice
// A REACTION answers something the player did (a jump, a near miss), at once and whatever the director is at:
//   { id, cool, watch(env), start(env, what) }   watch() returns { step(dt, car) }: every tick, null or `what` happened;
//   start() a run as above, that says itself when it is over; not again for `cool` seconds. `sample`: a `what` for tests.
// ENV is what a kind may use (made below): rand, ground(x, z), blocked(x, z, r), people(point), places, actors, sound, pay,
// knocks (things the car throws about), traffic (lend, giveBack, scene, vehicles), crowd (the people who watch), time().
//
// Nothing starts, and what is there goes, in a race, a challenge, a fare with a rider, the ten-minute loop, a menu, on foot
// (director.mjs gate). Another module of the loops that has the player at something says so with a claim (loops/index.js): 'street'
// (a delivery against the clock: nothing happens) or 'street-big' (on the way to a happening: small things only).
// ?events=off leaves the module out (tests that need a quiet street); ?events=<id> plays only that kind.
import { circleBlocked, segmentBlocked } from '../../src/sim/world.ts';
import { DT } from '../journey.mjs';
import { RULES, createDirector, gate } from './director.mjs';
import { createPlaces } from './places.mjs';
import { createActors } from './actors/index.js';
import { createSound } from './sound.js';
import { createPay } from './pay.js';
import { KINDS, REACTIONS } from './kinds/index.mjs';

const KEY = 'fogcity.streetEvents.v1';
/** A thing that has ended goes on this long (s) by default, and the record of what the player has met is written this often at most. */
const TAIL_S = 3, WRITE_S = 20;
/** More ticks than this in one frame (a hidden tab, a test that jumps ahead) are not played one by one. */
const TICKS_MOST = 120;
const lerpAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export function attachStreetEvents(ctx, { kinds = KINDS, reactions = REACTIONS } = {}) {
  const only = ctx.params?.get?.('events');
  if (only === 'off' || !ctx.traffic?.wayAt || !ctx.knocks) return null;
  const one = only && [...kinds, ...reactions].some((k) => k.id === only) ? only : null, wanted = (k) => !one || k.id === one;
  const list = kinds.filter(wanted);
  const { world, traffic, knocks } = ctx, ground = ctx.floor ?? ctx.ground, rand = Math.random;
  const pg = () => globalThis.__fogPlayground ?? null;
  // (what an event keeps away from: where a challenge starts, the player's waypoint)
  let starts = null;
  function markers() {
    try { starts ??= pg()?.list?.().map((c) => c.start).filter(Boolean) ?? null; } catch { starts = []; }
    let way = null;
    try { way = pg()?.waypoint?.() ?? null; } catch { /* no map */ }
    return Number.isFinite(way?.x) ? [...(starts ?? []), way] : starts ?? [];
  }
  // (where a cable car runs, nothing stands: its line has a point each metre)
  const line = ctx.cablecars?.route?.()?.path ?? null;
  const rails = (x, z) => { if (line) for (let i = 0; i < line.xs.length; i += 3) if (Math.abs(line.xs[i] - x) < 4.5 && Math.abs(line.zs[i] - z) < 4.5) return true; return false; };
  const places = createPlaces({ streets: traffic.streets, wayAt: traffic.wayAt, ground, hides: (ax, az, bx, bz) => segmentBlocked(world, ax, az, bx, bz), markers, standing: (p) => ctx.standing?.(p) ?? [], rails, cars: () => traffic.vehicles });
  let car = null, clock = 0;
  const actors = createActors({ scene: ctx.scene, shadows: ctx.renderer?.shadowMap?.enabled === true, rand });
  const sound = createSound(ctx, { car: () => car });
  const pay = createPay(ctx, { sound });
  ctx.meter?.watch?.((line) => { if (!blind) pay.saw(line); });
  // The people near a point. (The game goes through everything in the street for each such question, and ten robots that roll off ask it
  // all at once: who asks about the same 6 m square within 0.4 s gets the same answer. It reaches 11 m from the middle of the square.)
  const asked = new Map(); let askedAt = 0;
  function people({ x, z }) {
    if (clock - askedAt > 0.4) { asked.clear(); askedAt = clock; }
    const i = Math.round(x / 6), j = Math.round(z / 6), key = (i + 2e4) * 4e4 + j + 2e4;
    let list = asked.get(key);
    if (!list) asked.set(key, list = ctx.people?.({ x: i * 6, z: j * 6 }) ?? []);
    return list;
  }
  const env = {
    rand, ground, places, actors, sound, pay, knocks, traffic, scene: ctx.scene, camera: ctx.camera,
    blocked: (x, z, r) => circleBlocked(world, x, z, r),
    people,
    time: () => clock, car: () => car,
    // The people who watch and cheer (street-life/): `gather` a small audience on the sidewalk, `cheer` it, `loud`: all heads turn.
    crowd: {
      gather: (group) => { const p = globalThis.__parkLife; if (!p?.cheer) return null; try { return p.addGroup({ activity: 'audience', ...group }) ?? null; } catch { return null; } },
      cheer: (id) => { if (id != null) globalThis.__parkLife?.cheer?.(id); },
      leave: (id) => { if (id != null) globalThis.__parkLife?.removeGroup?.(id); },
      loud: (x, z, radius = 45) => { globalThis.__parkLife?.loud?.(x, z, { radius }); },
    },
  };

  const store = ctx.storage ?? null;
  let record = {};
  try { record = JSON.parse(store?.getItem(KEY) ?? '{}') ?? {}; } catch { record = {}; }
  const director = createDirector({ kinds: list, rand, record });
  let writeIn = WRITE_S, dirty = false;
  function write() { dirty = false; writeIn = WRITE_S; try { store?.setItem(KEY, JSON.stringify(director.save())); } catch { /* a private window: this session only */ } }

  // ---------------------------------------------------------------- what is on: one that runs, and one that is going
  let live = null, going = null, aside = null, blind = true, last = null, serial = 0;
  const past = [], broken = new Set(); // (a kind that threw does not come again in this session)
  const guard = (what, on, fn) => { try { return fn(); } catch (error) { broken.add(on.kind.id); console.warn('[street-events] ' + on.kind.id + ' ' + what, error); return 'broken'; } };
  const watching = reactions.filter(wanted).map((r) => ({ r, eye: guard('watch', { kind: r }, () => r.watch(env)), wait: 0 })).filter((w) => w.eye !== 'broken');
  // (every event has its own stop in the traffic: one that ends while the next is on must not lift the other's)
  const scenes = new Map(), stops = () => traffic.scene([...scenes.values()].flat());
  const envOf = (on) => ({ ...env, traffic: { ...traffic, scene(points) { if (points.length) scenes.set(on, points.map(({ x, z }) => ({ x, z }))); else if (!scenes.delete(on)) return; stops(); } } });
  function finish(on) { if (!on) return; guard('end', on, () => on.run.end()); if (scenes.delete(on)) stops(); }
  function begin(kind, at) {
    const on = { kind, at, run: null, serial: ++serial, t: 0, how: null };
    on.run = guard('start', on, () => kind.start(envOf(on), at));
    if (!on.run || on.run === 'broken') { director.over('lost'); return false; }
    live = on;
    return true;
  }
  function over(how) {
    const on = live;
    live = null; dirty = true;
    on.how = how;
    past.push({ id: on.kind.id, how, s: +on.t.toFixed(1), cents: pay.total() }); if (past.length > 20) past.shift();
    if (how === 'broken') { pay.settle(); finish(on); director.over('passed'); return; }
    pay.bank();
    director.over(how);
    finish(going);
    going = { ...on, left: on.run.tail ?? TAIL_S };
  }
  function clear() {
    finish(live); finish(going); finish(aside);
    live = going = aside = null;
    actors.confetti.clear(); // (the ten-minute loop runs no frame of this module: what is in the air would hang there)
    pay.settle();
  }
  function react(r, what) {
    const on = { kind: r, run: null, t: 0 };
    on.run = guard('start', on, () => r.start(envOf(on), what));
    if (!on.run || on.run === 'broken') return false;
    aside = on;
    return true;
  }
  /** Did the player just do something worth an answer? Asked every tick, along the way the car went in this frame. */
  function watch(ticks, from, to) {
    for (const w of watching) {
      if (w.wait > 0) w.wait -= ticks * DT;
      let what = null;
      if (w.eye === null) continue;
      for (let i = 1; i <= ticks; i++) what = guard('watch', { kind: w.r }, () => w.eye.step(DT, along(from, to, i / ticks))) ?? what;
      if (what === 'broken') w.eye = null; // (it said so once: not again at every tick)
      else if (what && !aside && w.wait <= 0 && react(w.r, what)) w.wait = w.r.cool ?? 30;
    }
  }

  /** The loops' state with what another module of theirs claims: { ..., busy: null | 'small' | 'stop' } (one object, filled again). */
  const seen = {};
  function stateNow(state) {
    Object.assign(seen, state);
    seen.busy = ctx.claimed?.('street') ? 'stop' : ctx.claimed?.('street-big') ? 'small' : null;
    return seen;
  }
  // (what the director is asked each frame, one object: nothing is made anew sixty times a second)
  const ask = { dt: 0, state: null, x: 0, z: 0, speed: 0, fog: false, place: (kind, lead, free) => places.spot(kind.needs, lead, free), fit: (kind) => (broken.has(kind.id) ? 0 : kind.fit?.(places) ?? 1) };
  let weather = null;
  const at = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0, grounded: true };
  /** The car `k` of the way from its last place to this one. */
  function along(from, to, k) {
    at.x = from.x + (to.x - from.x) * k; at.z = from.z + (to.z - from.z) * k; at.y = from.y + (to.y - from.y) * k;
    at.heading = lerpAngle(from.heading, to.heading, k); at.speed = to.speed; at.lateral = to.lateral ?? 0; at.grounded = to.grounded !== false;
    return at;
  }
  function play(on, ticks, from, to, dt) {
    let how = null;
    for (let i = 1; i <= ticks && !how; i++) {
      on.t += DT;
      how = guard('step', on, () => on.run.step(DT, along(from, to, i / ticks))) ?? null;
    }
    if (how !== 'broken' && guard('draw', on, () => on.run.draw(dt, to)) === 'broken') how = 'broken';
    return how;
  }

  function frame(f) {
    const g = f.g, now = g.car;
    clock += f.ticks * DT;
    // (an online race keeps the car for itself and the loops' state does not say so)
    let online = false;
    try { online = Boolean(globalThis.__fogMultiplayer?.racing?.()); } catch { /* none */ }
    const state = online ? null : stateNow(f.state), may = gate(state);
    // (the ten-minute loop, a race and the menu show no flying money; a fare paid in free roam does)
    blind = online || f.state.quiet || f.state.racing || f.state.hold;
    if (now) {
      // (put elsewhere at once, a jump on the map, a rescue: not driven through what stands between)
      if (!last || Math.hypot(now.x - last.x, now.z - last.z) > 25 + Math.abs(now.speed) * f.ticks * DT * 1.5) last = { ...now };
      car = now;
      places.look(now);
      if (g.weather !== weather) { weather = g.weather; ask.fog = /fog|karl/i.test(String(weather ?? '')); }
      ask.dt = f.ticks * DT; ask.state = state; ask.x = now.x; ask.z = now.z; ask.speed = Math.abs(now.speed);
      const cue = director.step(ask);
      if (cue?.type === 'clear') clear();
      else if (cue?.type === 'begin') begin(cue.kind, cue.at);
      const ticks = Math.min(TICKS_MOST, f.ticks);
      if (may !== 'stop') watch(ticks, last, now);
      if (live) { const how = play(live, ticks, last, now, f.dt); if (how) over(how); }
      if (aside && play(aside, ticks, last, now, f.dt)) { finish(aside); aside = null; if (!live) pay.bank(); }
      if (going) {
        const how = play(going, ticks, last, now, f.dt);
        if ((going.left -= f.ticks * DT) <= 0 || how === 'broken') { finish(going); going = null; if (!live) pay.bank(); } // (what it paid in its last moments)
      }
      last = { x: now.x, y: now.y, z: now.z, heading: now.heading, speed: now.speed, lateral: now.lateral };
    }
    if (may === 'stop' && (live || going || aside)) clear();
    actors.frame(f.dt);
    pay.frame(f.dt);
    if (dirty && (writeIn -= f.dt) <= 0) write();
  }

  return {
    frame,
    info: () => ({ ...director.info(), live: live ? { id: live.kind.id, s: +live.t.toFixed(1), ...(live.run.info?.() ?? {}) } : null, going: going?.kind.id ?? null, aside: aside ? { id: aside.kind.id, s: +aside.t.toFixed(1), ...(aside.run.info?.() ?? {}) } : null, past: past.slice(-8), pay: pay.info(), sound: sound.info(), actors: actors.info(), kinds: list.map((k) => k.id) }),
    /** Tests and pictures: this kind now, `lead` metres ahead (or as far as the director would put it). True when it began. */
    startNow(id, lead = null) {
      const kind = kinds.find((k) => k.id === id), now = ctx.get?.().car, answer = reactions.find((r) => r.id === id);
      car ??= now; // (asked for before the first frame)
      if (answer) { finish(aside); aside = null; return react(answer, answer.sample); }
      if (!kind || !now) return false;
      clear();
      places.look(now);
      const from = lead ?? Math.max(RULES.leadMin, Math.abs(now.speed) * RULES.leadS), spot = kind.along ? null : places.spot(kind.needs, from) ?? places.spot(kind.needs, from, undefined, false);
      if (!kind.along && !spot) return false;
      director.force(kind, spot);
      return begin(kind, spot);
    },
    env, places, director,
  };
}
