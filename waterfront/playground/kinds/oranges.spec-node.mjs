// Hill spill (kinds/oranges.mjs): the rules on a made-up block with made-up cars; the three blocks on the real
// city; and the game's own car (race/feel.mjs) driven down each of them by a simple chaser, which must win a
// medal there (so the medals stay in reach of the car the game has).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { makeCar } from '../../../src/sim/car.ts';
import { prepareWorld } from '../../world.mjs';
import { roadGround } from '../../crossings/streets.mjs';
import { createRig } from '../../race/feel.mjs';
import { createStuntCourse } from '../../stunts/course.mjs';
import { ALL_CHALLENGES, ALL_DISTRICTS } from '../challenges.mjs';
import { clock, forward } from './shared.mjs';
import { createRun, resolveChallenge } from './index.mjs';
import { oranges, CARGO, LINES, PIECE, SPILL_CHALLENGES, makeCargo, spillScore, stepCargo } from './oranges.mjs';

const car = (o = {}) => ({ x: 0, z: 0, y: 0, heading: 0, speed: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, roll: 0, pitch: 0, personBumps: 0, hits: 0, ...o });
const view = { x: 0, z: 0, fx: 0, fz: -1 };

// ------------------------------------------------------------ a made-up block
// Test St runs south from (0, 0) to Bottom St at z = 120: flat for 20 m, then 25 % down for 100 m.
const ROADS = Object.freeze({
  nodes: [{ id: 'top', y: 50 }, { id: 'foot', y: 25 }, { id: 'east', y: 25 }],
  edges: [
    { id: 'test', name: 'Test St', a: 'top', b: 'foot', widthM: 8, points: [[0, 0], [0, 120]] },
    { id: 'bottom', name: 'Bottom St', a: 'foot', b: 'east', widthM: 11, points: [[0, 120], [60, 120]] },
  ],
});
const hill = (x, z) => 50 - 0.25 * Math.max(0, Math.min(100, z - 20));
const TEST = Object.freeze({ id: 'spill-test', kind: 'oranges', district: 'russian', name: 'Oranges down Test St', street: 'Test St',
  line: 'Catch the oranges before they reach Bottom St.', edge: 'test', bottom: 'Bottom St', cargo: 'orange',
  crateAt: 25, startAt: 8, bursts: [[0, 5], [1, 5]], medals: [3, 6, 9], par: 10 });
const ch = oranges.resolve(TEST, { roads: ROADS, ground: hill });

/** Step a run at `fps` with a car from `drive(t)` (default: standing at the start) until it ends. */
function play(c, { fps = 30, drive = () => car({ x: c.start.x, z: c.start.z, heading: c.start.heading, y: 50 }), extra = {}, seconds = 60, each = null } = {}) {
  const run = createRun(c, extra), events = [];
  let t = 0, out = null;
  for (let i = 0; i < seconds * fps && !out; i++) {
    t += 1 / fps;
    const step = run.step({ t, dt: 1 / fps, car: drive(t), onFoot: null, view });
    events.push(...step.events);
    each?.(step, run.state, t);
    if (step.status !== 'running') out = step;
  }
  return { out, events, state: run.state };
}

test('resolve: the block from the road graph, top first, with its start, crate, curbs and lost line', () => {
  assert.ok(ch);
  assert.deepEqual([ch.start.x, ch.start.z], [0, 8]);
  assert.ok(Math.abs(ch.start.heading - Math.PI) < 1e-9); // (down the hill: south)
  // the crate stands at the right-hand curb (right of the way down is west here)
  assert.deepEqual([ch.crate.s, ch.crate.u, ch.crate.x, ch.crate.z], [25, 3.3, -3.3, 25]);
  assert.equal(ch.halfWidth, 4);
  assert.equal(ch.lostAt, 120);
  assert.equal(ch.lipAt, 120 - 5.5); // (Bottom St's half width)
  assert.equal(ch.total, 10);
  assert.equal(ch.profile.height(0), 50);
  assert.ok(Math.abs(ch.profile.grade(70) + 0.25) < 1e-9);
  // drawn the other way round, the block is turned so the top comes first
  const drawnUp = { ...ROADS, edges: [{ ...ROADS.edges[0], a: 'foot', b: 'top', points: [[0, 120], [0, 0]] }, ROADS.edges[1]] };
  for (const env of [{ roads: drawnUp, ground: hill }, { roads: drawnUp }]) {
    const up = oranges.resolve(TEST, env);
    assert.deepEqual([up.start.x, up.start.z, up.lostAt, up.lipAt], [0, 8, 120, 114.5]);
  }
  // no road graph, or no such street: it cannot be placed
  assert.equal(oranges.resolve(TEST, {}), null);
  assert.equal(oranges.resolve({ ...TEST, edge: 'nowhere' }, { roads: ROADS, ground: hill }), null);
});

test('a car that stands still: the crate spills in its bursts and every orange rolls to Bottom St, on the roadway', () => {
  let widest = 0, sawCrate = false, sawOrange = false, firstHud = null;
  const { out, events, state } = play(ch, {
    each: (step, st) => {
      firstHud ??= step.hud;
      const c = st.cargo;
      for (let i = 0; i < c.n; i++) if (c.state[i] !== PIECE.WAIT && c.s[i] > 0 && c.s[i] < ch.lipAt) widest = Math.max(widest, Math.abs(c.u[i]));
      if (step.status === 'running') {
        sawCrate ||= / more in the crate$/.test(step.hud.lines[1]);
        sawOrange ||= step.hud.target?.label === 'Orange';
      }
    },
  });
  assert.equal(out.status, 'done');
  assert.deepEqual([out.result.caught, out.result.total, out.result.score, out.result.medal], [0, 10, 0, null]);
  assert.equal(out.result.detail, '0 of 10 oranges · 10 got away');
  assert.ok(out.result.seconds > 5 && out.result.seconds < 20, String(out.result.seconds));
  // the robot's lines as the bursts spill, the first one away, and the last
  const said = events.filter((e) => e.type === 'say').map((e) => e.text);
  assert.deepEqual(events.filter((e) => e.type === 'burst').map((e) => e.n), [0, 1]);
  assert.equal(said[0], LINES.orange.bursts[0]);
  assert.ok(said.includes(LINES.orange.bursts[1]));
  assert.ok(said.includes('One got away. Bottom St has it now.'));
  assert.equal(said.at(-1), LINES.orange.lastLost);
  assert.equal(events.filter((e) => e.type === 'lost').length, 10);
  // every orange down at the bottom (none stopped on the block), never past the curbs
  for (let i = 0; i < 10; i++) assert.ok(state.cargo.state[i] === PIECE.LOST && state.cargo.s[i] >= ch.lostAt, `piece ${i} at ${state.cargo.s[i]}`);
  assert.ok(widest <= ch.halfWidth - CARGO.orange.radius + 1e-9, String(widest));
  // the run box
  assert.match(firstHud.lines[0], /^Caught 0 · \d+ still rolling$/);
  assert.equal(firstHud.meter.label, 'On the street');
  assert.equal(firstHud.meter.tone, CARGO.orange.colour); // (the gauge in the cargo's own colour)
  assert.ok(sawCrate && sawOrange);
});

test('the arrow points at the nearest orange, but not at one already at the bumper, and at the crate before the spill', () => {
  const run = createRun(ch);
  const at = (s, u = 0) => car({ x: -u, z: s, heading: Math.PI, y: hill(-u, s) });
  const step = (t, dt, c) => run.step({ t, dt, car: c, onFoot: null, view });
  let now = step(0, 0, at(8)); // (GO: nothing has spilled yet)
  assert.equal(now.hud.target.label, 'Crate');
  assert.deepEqual([now.hud.target.x, now.hud.target.z], [ch.crate.x, ch.crate.z]);
  // the car down the middle past the crate before the first oranges reach the middle, then waiting below
  for (let t = 0.15; t < 0.65; t += 0.15) now = step(t, 0.15, at(45));
  assert.equal(now.hud.target.label, 'Orange');
  assert.ok(Math.hypot(now.hud.target.x - ch.crate.x, now.hud.target.z - ch.crate.z) < 4);
  now = step(0.75, 0.1, at(31.5, 1)); // (back up the hill to just below them)
  assert.equal(now.hud.target, null);
  assert.equal(run.state.caught, 0);
});

/** One orange set rolling down the middle of the made-up block (its wobble off), for the catch tests. */
function oneOrange({ s = 60, u = 0, y = CARGO.orange.radius, vs = 5, air = false } = {}) {
  const one = { ...ch, bursts: [[0, 1]] }, c = makeCargo(one);
  Object.assign(c, { random: () => 0.99 }); // (no lip hops)
  c.s[0] = s; c.u[0] = u; c.y[0] = y; c.vs[0] = vs; c.vu[0] = 0; c.vy[0] = 0; c.wob[0] = 0; c.wobAt[0] = 1e9;
  c.state[0] = air ? PIECE.AIR : PIECE.ROLL;
  return { one, c };
}
const across = (s, u) => ({ x: -u, z: s }); // (the made-up block: s is z, right of the way down is -x)
/** Step one orange against a car pose (or a pose function of t) for `seconds` in frames of `dt`; the frame it was caught or lost. */
function roll(o, pose, { seconds = 10, dt = 1 / 60 } = {}) {
  const out = { caught: [], lost: [] }, at = typeof pose === 'function' ? pose : () => pose;
  for (let t = 0; t < seconds; t += dt) {
    stepCargo(o.c, o.one, t, dt, at(t), at(t + dt), out);
    if (out.caught.length) return { caught: true, t, how: o.c.how[0] };
    if (out.lost.length) return { caught: false, t };
  }
  return null;
}

test('caught: an orange rolling into the car, or dropping onto it, at its height; not under it in the air, nor over its roof', () => {
  const parked = { ...across(70, 0), heading: 0, lift: 0 }; // (nose uphill in the middle of the street)
  const rolled = roll(oneOrange(), parked);
  assert.deepEqual([rolled.caught, rolled.how], [true, 0]);
  // the same car 2 m up (in the air over the street): the orange rolls on under it, to the bottom
  assert.equal(roll(oneOrange(), { ...parked, lift: 2 }).caught, false);
  // an orange in the air at the car's door height is caught out of the air
  const hop = roll(oneOrange({ s: 70, y: 0.9, air: true }), parked, { seconds: 0.05 });
  assert.deepEqual([hop.caught, hop.how], [true, 1]);
  // one 3 m over the road where the car is: it is not caught as it passes over (it comes down beyond the car)
  const high = oneOrange({ s: 69, y: 3.2, vs: 12, air: true });
  stepCargo(high.c, high.one, 0, 1 / 30, parked, parked, { caught: [], lost: [] });
  assert.notEqual(high.c.state[0], PIECE.CAUGHT);
  // beside the car (a lane over): it rolls past
  assert.equal(roll(oneOrange({ u: 3.4 }), { ...across(70, -1.2), heading: 0, lift: 0 }).caught, false);
});

test('a fast car between two slow frames still catches the orange it passes over (the car is moved through the frame)', () => {
  // 40 m/s at 6 frames a second: 6.4 m a frame, more than the car is long
  const fast = (t) => ({ ...across(30 + 40 * t, 0), heading: Math.PI, lift: 0 });
  const r = roll(oneOrange({ s: 60, vs: 3 }), fast, { dt: 0.16, seconds: 3 });
  assert.equal(r?.caught, true);
});

test('the same block spills the same way every try; another seed spills another way', () => {
  const a = play(ch).state.cargo, b = play(ch).state.cargo, c = play(ch, { extra: { seed: 'another' } }).state.cargo;
  assert.deepEqual([...a.since], [...b.since]);
  assert.deepEqual([...a.u], [...b.u]);
  assert.notDeepEqual([...a.u], [...c.u]);
});

test('frames of any length up to the cap roll the cargo the same way', () => {
  const at = (fps) => play(ch, { fps }).state.cargo;
  const a = at(60), b = at(12), c = at(7.5);
  for (const other of [b, c]) for (let i = 0; i < 10; i++) {
    assert.ok(Math.abs(a.since[i] - other.since[i]) < 0.2, `piece ${i}: ${a.since[i]} and ${other.since[i]}`);
  }
});

test('a false start, a touch of a person (the shared guard), an orange that stops, and the clock', () => {
  const run = createRun(ch);
  const jumped = run.step({ t: 0, dt: 0, car: car({ x: 0, z: 17, heading: Math.PI }), onFoot: null, view });
  assert.deepEqual([jumped.status, jumped.reason], ['failed', 'False start: wait for GO.']);
  const run2 = createRun(ch), here = car({ x: 0, z: 8, heading: Math.PI, y: 50 });
  assert.equal(run2.step({ t: 0, dt: 1 / 30, car: here, onFoot: null, view }).status, 'running');
  const bumped = run2.step({ t: 1 / 30, dt: 1 / 30, car: { ...here, personBumps: 1 }, onFoot: null, view });
  assert.equal(bumped.status, 'failed');
  assert.match(bumped.reason, /^People first/);
  // on a flat street the oranges roll to a stop, lie still 4 s and count as lost
  const flat = oranges.resolve(TEST, { roads: ROADS, ground: () => 40 });
  const still = play(flat, { drive: () => car({ x: 0, z: 8, heading: Math.PI, y: 40 }) });
  assert.equal(still.out.status, 'done');
  assert.ok(still.out.result.seconds < oranges.rules.seconds, String(still.out.result.seconds));
  assert.ok([...still.state.cargo.s].every((s) => s < flat.lipAt));
  // the clock: what is still on the street at 40 s is lost
  const late = play({ ...ch, bursts: [[0, 2], [39.9, 2]], total: 4 });
  assert.equal(late.out.status, 'done');
  assert.ok(Math.abs(late.out.result.seconds - 40) < 0.05);
  assert.equal(late.out.result.caught + late.state.lost, 4);
});

test('score: 100 an orange; a clean sweep adds 300 and 20 a second under par; medals by the count', () => {
  const filbert = SPILL_CHALLENGES[0];
  assert.deepEqual(spillScore(24, 24, 15, filbert), { score: 2400 + 300 + 60, medal: 'gold', detail: `24 of 24 oranges · all in ${clock(15)}` });
  assert.deepEqual(spillScore(24, 24, 30, filbert).score, 2700);
  assert.deepEqual(spillScore(16, 24, 20, filbert), { score: 1600, medal: 'silver', detail: '16 of 24 oranges · 8 got away' });
  assert.equal(spillScore(10, 24, 20, filbert).medal, 'bronze');
  assert.equal(spillScore(9, 24, 20, filbert).medal, null);
  assert.equal(spillScore(1, 1, 5, { ...filbert, par: 1 }).detail, `1 of 1 orange · all in ${clock(5)}`);
  assert.equal(spillScore(3, 18, 9, SPILL_CHALLENGES[1]).detail, '3 of 18 tomatoes · 15 got away');
});

test('the kind: its card, its lines and its toasts', () => {
  assert.equal(oranges.goal(ch), '10 oranges · gold 9');
  assert.deepEqual(oranges.notify({ type: 'say', text: 'Nice grab!', seconds: 1.6 }, ch), { toast: 'Nice grab!', seconds: 1.6 });
  assert.equal(oranges.notify({ type: 'catch', i: 0, air: false }, ch), null);
  for (const c of SPILL_CHALLENGES) {
    assert.ok(c.name.length <= 40 && c.line.length <= 100 && ALL_DISTRICTS.some((d) => d.id === c.district), c.id);
    assert.ok(CARGO[c.cargo] && LINES[c.cargo], c.id);
    assert.ok(c.medals[0] < c.medals[1] && c.medals[1] < c.medals[2] && c.medals[2] <= c.bursts.reduce((a, [, n]) => a + n, 0), c.id);
  }
  // (a toast is one line on a phone)
  for (const set of Object.values(LINES)) for (const text of [...set.bursts, set.lastLost]) assert.ok(text.length <= 80, text);
});

// ------------------------------------------------------------ the real city, built once
const source = (name) => readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const ground = (x, z) => roadGround(world, x, z); // (the game's: main.js hands the Playground this one)
const trucks = createStuntCourse(ground).trucks;
const everyone = ALL_CHALLENGES.map((c) => resolveChallenge(c, { trucks, roads, world, ground })).filter(Boolean);
const spills = SPILL_CHALLENGES.map((c) => resolveChallenge(c, { roads, world, ground }));

for (const c of spills) test(`${c.name}: a steep block of ${c.street} from its marker to ${c.bottom}, apart from the other markers`, () => {
  const edge = roads.edges.find((e) => e.id === c.edge);
  assert.equal(edge.name, c.street);
  const foot = roads.edges.filter((e) => e.name === c.bottom).some((e) => [e.a, e.b].includes(edge.a) || [e.a, e.b].includes(edge.b));
  assert.ok(foot, `${c.street} meets ${c.bottom}`);
  // the marker stands on the street, facing down it
  const p = c.path.at(c.startAt, { x: 0, z: 0, fx: 0, fz: 0 });
  assert.ok(Math.hypot(c.start.x - p.x, c.start.z - p.z) < c.halfWidth - 1, 'on the street');
  const end = c.path.at(c.lostAt, { x: 0, z: 0, fx: 0, fz: 0 }), { fx, fz } = forward(c.start.heading);
  const d = Math.hypot(end.x - c.start.x, end.z - c.start.z);
  assert.ok(((end.x - c.start.x) * fx + (end.z - c.start.z) * fz) > 0.98 * d, 'heading down the block');
  // and it is steep: at least 15 m down from the crate to the bottom, a quarter or more at its steepest
  assert.ok(ground(c.crate.x, c.crate.z) - ground(end.x, end.z) > 15);
  let steepest = 0;
  for (let s = c.crateAt; s < c.lipAt; s += 1) steepest = Math.min(steepest, c.profile.grade(s));
  assert.ok(steepest < -0.24, String(steepest));
  for (const o of everyone) if (o.id !== c.id) assert.ok(Math.hypot(o.start.x - c.start.x, o.start.z - c.start.z) > 25, o.id);
});

for (const c of spills) test(`${c.name}: with the car at its marker, every piece rolls down to ${c.bottom} on the roadway`, () => {
  let widest = 0;
  const y = ground(c.start.x, c.start.z);
  const { out, state } = play(c, {
    extra: { ground }, drive: () => car({ x: c.start.x, z: c.start.z, heading: c.start.heading, y }),
    each: (step, st) => { const k = st.cargo; for (let i = 0; i < k.n; i++) if (k.state[i] !== PIECE.WAIT && k.s[i] > 0 && k.s[i] < c.lipAt) widest = Math.max(widest, Math.abs(k.u[i])); },
  });
  assert.equal(out.result.caught, 0);
  assert.ok(out.result.seconds < 25, String(out.result.seconds));
  for (let i = 0; i < state.cargo.n; i++) assert.ok(state.cargo.s[i] >= c.lostAt, `piece ${i} stopped at ${state.cargo.s[i].toFixed(1)} m`);
  assert.ok(widest <= c.halfWidth - CARGO[c.cargo].radius + 1e-9);
});

// ------------------------------------------------------------ the game's own car
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** A plain chaser: picks the piece ahead it can reach, steers onto its line and closes on it a little faster than it rolls. */
function chaser(c, k, carNow, vMax = 14) {
  const f = c.path.frameOf(carNow.x, carNow.z), p = c.path.at(f.s, { x: 0, z: 0, fx: 0, fz: 0 });
  let best = -1, bd = Infinity;
  for (let i = 0; i < k.n; i++) {
    if (k.state[i] !== PIECE.ROLL && k.state[i] !== PIECE.AIR) continue;
    const ds = k.s[i] - f.s;
    if (ds < 0.5 || ds > 40) continue;
    const score = ds * 0.6 + 3 * Math.abs(k.u[i] - f.u) - (c.lostAt - k.s[i]) * 0.05;
    if (score < bd) { bd = score; best = i; }
  }
  const uWant = best < 0 ? 0 : Math.max(-3.2, Math.min(3.2, k.u[best]));
  const vWant = best < 0 ? (f.s < c.crateAt ? vMax : 4) : Math.min(vMax, Math.hypot(k.vs[best], k.vu[best]) + 0.6 * (k.s[best] - f.s) + 1);
  const he = wrap(carNow.heading - Math.atan2(p.fx, -p.fz)), look = Math.max(6, carNow.speed * 0.9);
  const steer = Math.max(-1, Math.min(1, (Math.atan2(uWant - f.u, look) - he) * 2.2)), dv = vWant - carNow.speed;
  return { throttle: dv > 0.3 ? Math.min(1, dv * 0.5) : 0, brake: dv < -0.3 ? Math.min(1, -dv * 0.4) : 0, steer };
}

for (const c of spills) test(`${c.name}: the game's car, driven down by a plain chaser, wins a medal without touching a curb`, () => {
  const rig = createRig({ world, car: makeCar(c.start.x, c.start.z, c.start.heading, ground(c.start.x, c.start.z)) });
  const run = createRun(c, { roads, world, ground });
  const hits = rig.car.hits;
  let out = null;
  for (let tick = 0; tick < 60 * 45 && !out; tick++) {
    rig.step(chaser(c, run.state.cargo, rig.car));
    const step = run.step({ t: (tick + 1) / 60, dt: 1 / 60, car: rig.car, onFoot: null, view });
    if (step.status !== 'running') out = step;
  }
  assert.equal(out?.status, 'done');
  assert.ok(out.result.medal, `${out.result.caught} of ${out.result.total}`);
  assert.ok(out.result.caught < out.result.total, 'not a sweep for a plain bot');
  assert.equal(rig.car.hits, hits);
});
