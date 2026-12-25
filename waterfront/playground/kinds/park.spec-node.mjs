// Search & park: the curb rules and the bay test on made-up cars, the four blocks against the city's own
// data (the bays are the kerb cars' gaps, the rules are parking.json's and street-cleaning.json's), and the
// game's own car stopping in a legal bay and in an illegal one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meshGroundHeight, groundWater, circleBlocked } from '../../../src/sim/world.ts';
import { DT } from '../../../src/sim/contract.ts';
import { makeCar } from '../../../src/sim/car.ts';
import { prepareWorld } from '../../world.mjs';
import { createParked } from '../../parked.mjs';
import { createRig } from '../../race/feel.mjs';
import { ALL_CHALLENGES, ALL_DISTRICTS } from '../challenges.mjs';
import { createRun, resolveChallenge, KINDS } from './index.mjs';
import { park, sideVerdict, bayVerdict, measureBay, parkScore, hourText, whenText } from './park.mjs';
import { deriveContext, deriveBays, deriveStart, blockRules } from './park.derive.mjs';
import { forward, wrap } from './shared.mjs';

const R = park.rules;

// ---------------------------------------------------------------- the rules on made-up cars
// A made-up block: 100 m due north from (0, 0), 11 m wide, two-way. R is the east curb (northbound), L the west.
const limit2 = { kind: 'time-limited', days: [1, 2, 3, 4, 5], from: 480, to: 1080, hourLimit: 2 };
const block = (o = {}) => park.resolve({
  id: 'park-test', kind: 'park', district: 'marina', name: 'Test block', street: 'Test St', line: '-',
  clock: { day: 1, minute: 620, week: 1 }, start: { x: 2.2, z: 60, heading: 0 },
  edge: { id: 'e', a: [0, 0], b: [0, -100], width: 11, oneway: false },
  bays: [{ side: 'R', s: 30 }, { side: 'L', s: 50 }, { side: 'R', s: 70, why: 'hydrant' }],
  rules: { L: [limit2], R: [limit2] },
  cleaning: { L: [{ day: 4, fromHour: 10, toHour: 12, weeks: [1, 3] }], R: [{ day: 1, fromHour: 10, toHour: 12, weeks: [1, 3] }] }, ...o });
const car = (o = {}) => ({ x: 0, z: 0, y: 0, heading: 0, speed: 0, steer: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, roll: 0, pitch: 0, personBumps: 0, hits: 0, sinceContact: 600, ...o });
const view = { x: 0, z: 10, fx: 0, fz: -1 };
const inBay = (b, o = {}) => car({ x: b.x, z: b.z, heading: b.heading, ...o });
function play(run, seconds, pose, t0 = 0) {
  const steps = [];
  for (let i = 1; i <= Math.round(seconds * 30); i++) {
    const t = t0 + i / 30, out = run.step({ t, dt: 1 / 30, car: pose(t), onFoot: null, view });
    steps.push(out);
    if (out.status !== 'running') break;
  }
  return steps;
}

test('the clock: hours and the challenge moment read the way the signs do', () => {
  assert.deepEqual([hourText(0), hourText(540), hourText(620), hourText(720), hourText(855)], ['12 am', '9 am', '10:20 am', '12 pm', '2:15 pm']);
  assert.equal(whenText(block()), '1st Monday, 10:20 am');
});

test('a curb side: tow-away, street cleaning now or within the hour, a short limit, no rule; else legal', () => {
  const mon = (minute, week = 1) => ({ day: 1, minute, week });
  const sweep = [{ day: 1, fromHour: 10, toHour: 12, weeks: [1, 3] }];
  assert.equal(sideVerdict([limit2], sweep, mon(620)).code, 'sweeping');
  assert.equal(sideVerdict([limit2], sweep, mon(560)).code, 'sweeping', 'it starts before the hour is up');
  assert.equal(sideVerdict([limit2], sweep, mon(530)), null, 'it starts after the hour');
  assert.equal(sideVerdict([limit2], sweep, mon(725)), null, 'it is over');
  assert.equal(sideVerdict([limit2], sweep, mon(620, 2)), null, 'not this week of the month');
  assert.equal(sideVerdict([limit2], sweep, { day: 2, minute: 620, week: 1 }), null, 'not today');
  assert.equal(sideVerdict([{ kind: 'no-parking-any-time', days: [], from: null, to: null, hourLimit: null }, limit2], [], mon(620)).code, 'tow');
  assert.equal(sideVerdict([{ ...limit2, hourLimit: 0.5 }], [], mon(620)).code, 'limit');
  assert.equal(sideVerdict([{ ...limit2, hourLimit: 0.5 }], [], mon(1100)), null, 'outside the limit\'s hours');
  assert.equal(sideVerdict([], [], mon(620)).code, 'unknown', 'no posted rule is never legal');
  assert.match(sideVerdict([limit2], sweep, mon(620)).text, /street cleaning Monday 10 am–12 pm/);
});

test('resolve: bays on each curb, facing their side\'s traffic, their verdicts', () => {
  const c = block(), [r, l, h] = c.bays;
  assert.ok(Math.abs(r.x - 4.25) < 1e-9 && Math.abs(r.z + 30) < 1e-9 && Math.abs(r.heading) < 1e-9, 'east curb, northbound');
  assert.ok(Math.abs(l.x + 4.25) < 1e-9 && Math.abs(Math.abs(l.heading) - Math.PI) < 1e-9, 'west curb, southbound');
  assert.deepEqual([r.sideName, l.sideName], ['east', 'west']);
  assert.equal(r.verdict.code, 'sweeping');
  assert.equal(l.verdict, null);
  assert.equal(h.verdict.code, 'hydrant');
  assert.equal(c.legal, 1);
  const one = block({ edge: { id: 'e', a: [0, 0], b: [0, -100], width: 11, oneway: true } });
  assert.ok(Math.abs(one.bays[1].heading) < 1e-9, 'one-way: both curbs face the way it goes');
  assert.equal(bayVerdict(c, { side: 'L' }), null);
});

test('the bay test: inside, lined up either way round; a corner over the paint or a skew is not parked', () => {
  const [, l] = block().bays;
  assert.equal(measureBay(l, inBay(l)).inside, true);
  assert.equal(measureBay(l, inBay(l, { heading: l.heading + Math.PI })).reversed, true);
  assert.equal(measureBay(l, inBay(l, { heading: l.heading + Math.PI })).inside, true);
  assert.equal(measureBay(l, inBay(l, { x: l.x - 0.5 })).inside, false, 'half a metre into the lane');
  assert.equal(measureBay(l, inBay(l, { z: l.z + 1 })).inside, false, 'a metre past the end');
  assert.equal(measureBay(l, inBay(l, { heading: l.heading + 0.3 })).inside, false, '17 degrees off');
  assert.equal(measureBay(l, inBay(l, { z: l.z + 0.6 })).inside, true);
});

test('the score: quick, centered and square is gold; slow and crooked is less', () => {
  assert.equal(parkScore({ along: 0, angle: 0 }, { time: 20 }).score, 1000);
  assert.equal(parkScore({ along: 0, angle: 0 }, { time: 20 }).medal, 'gold');
  const slow = parkScore({ along: 0.7, angle: 9 }, { time: 100, touched: true });
  assert.ok(slow.score < R.medals[0], `${slow.score}`);
  assert.match(slow.detail, /bumped/);
});

test('the run: drive to the block, stand 1.5 s in a legal bay and it is done; in an illegal bay a ticket', () => {
  const c = block(), [r, l, h] = c.bays;
  // on the way: the arrow points at the block
  let run = createRun(c);
  let out = run.step({ t: 0.1, dt: 0.1, car: car({ x: 2.2, z: 200 }), onFoot: null, view });
  assert.equal(out.status, 'running');
  assert.equal(out.hud.target.label, 'Test St');
  // on the block: the signs, and an event once
  out = run.step({ t: 0.2, dt: 0.1, car: car({ x: 2.2, z: 10, speed: 8 }), onFoot: null, view });
  assert.equal(out.hud.target, null);
  assert.deepEqual(out.events, [{ type: 'block', street: 'Test St' }]);
  // legal: the west curb, facing south
  let steps = play(run, 3, () => inBay(l), 10);
  let last = steps.at(-1);
  assert.equal(last.status, 'done');
  assert.ok(steps.length >= R.settle * 30 - 1 && steps.length <= R.settle * 30 + 1, `${steps.length} frames`);
  assert.equal(last.result.medal, 'gold');
  assert.equal(last.result.side, 'west');
  // the sweeping side
  run = createRun(c);
  last = play(run, 3, () => inBay(r)).at(-1);
  assert.deepEqual([last.status, last.reason.startsWith('Ticket: street cleaning Monday 10 am–12 pm.')], ['failed', true]);
  // the hydrant
  last = play(createRun(c), 3, () => inBay(h)).at(-1);
  assert.match(last.reason, /^Ticket: within 15 feet of a hydrant/);
  // the right bay, facing the wrong way
  last = play(createRun(c), 3, () => inBay(l, { heading: l.heading + Math.PI })).at(-1);
  assert.match(last.reason, /^Ticket: parked facing against traffic/);
});

test('the run: rolling through a bay is not parking; time runs out; a touch costs the clean points', () => {
  const c = block(), [, l] = block().bays;
  let steps = play(createRun(c), 4, () => inBay(l, { speed: 1 }));
  assert.equal(steps.at(-1).status, 'running');
  assert.equal(steps.at(-1).hud.meter.value, 0);
  const late = play(createRun(c), 1, () => car({ x: 2.2, z: 200 }), R.seconds);
  assert.match(late.at(-1).reason, /^Out of time/);
  let n = 0;
  const bumped = play(createRun(c), 3, () => inBay(l, { sinceContact: n++ === 5 ? 0 : 600 })).at(-1);
  assert.equal(bumped.status, 'done');
  assert.equal(bumped.result.touched, true);
  assert.equal(bumped.result.score, 900);
});

// ---------------------------------------------------------------- the four blocks on the real city
const source = (name) => readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(source(name));
const { world, roads, route } = prepareWorld(source('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const ground = (x, z) => meshGroundHeight(world, x, z);
const ctx = deriveContext({ roads, ground, water: (x, z) => groundWater(world, x, z), parking: json('parking.json'), cleaning: json('street-cleaning.json'), hydrants: json('hydrants.json'), signs: json('street-signs.json') });
const mine = ALL_CHALLENGES.filter((c) => c.kind === 'park');
const blocks = mine.map((c) => resolveChallenge(c, { roads, world, ground }));

test('the challenges: four blocks in four districts, registered, each with legal and illegal bays', () => {
  assert.equal(KINDS.park, park);
  assert.equal(mine.length, 4);
  assert.equal(new Set(mine.map((c) => c.district)).size, 4);
  const codes = new Set();
  for (const c of blocks) {
    assert.ok(ALL_DISTRICTS.some((d) => d.id === c.district), c.district);
    assert.ok(c.legal >= 1, `${c.id}: a legal bay`);
    assert.ok(c.bays.length - c.legal >= 1, `${c.id}: an illegal bay`);
    for (const b of c.bays) if (b.verdict) codes.add(b.verdict.code);
    assert.match(park.goal(c, 'card'), /^\d(st|nd|rd|th) \w+day, .* · \d+ bays · gold 880$/);
  }
  assert.deepEqual([...codes].sort(), ['hydrant', 'sweeping', 'tow'], 'street cleaning, a red tow-away curb and a hydrant, somewhere');
});

test('each block: its committed edge, bays, rules and start are what the city\'s data gives today', () => {
  for (const c of mine) {
    const d = deriveBays(ctx, c.edge.id), r = blockRules(ctx, c.edge.id);
    assert.equal(d.name, c.street, c.id);
    assert.deepEqual(d.edge, c.edge, `${c.id}: the block`);
    assert.deepEqual(d.bays, c.bays, `${c.id}: the bays (the kerb cars' gaps)`);
    assert.deepEqual(r.rules, c.rules, `${c.id}: parking.json`);
    assert.deepEqual(r.cleaning, c.cleaning, `${c.id}: street-cleaning.json`);
    const s = ['a', 'b'].map((end) => { try { return deriveStart(ctx, c.edge.id, 60, end); } catch { return null; } });
    assert.ok(s.some((p) => p && p.x === c.start.x && p.z === c.start.z && p.heading === c.start.heading), `${c.id}: the start`);
  }
});

test('each bay: on the road, clear of buildings and water, no parked car of the north route in it', () => {
  const parked = createParked(world, roads, route, json('parking.json'));
  for (const c of blocks) {
    for (const b of c.bays) {
      for (const [a, o] of [[0, 0], [2.6, 0.6], [-2.6, 0.6], [2.6, -0.6], [-2.6, -0.6]]) {
        const x = b.x + b.along.x * a + b.out.x * o, z = b.z + b.along.z * a + b.out.z * o;
        assert.ok(!groundWater(world, x, z), `${c.id} bay ${b.i}: water`);
        assert.ok(!circleBlocked(world, x, z, 0.5), `${c.id} bay ${b.i}: blocked at ${a}, ${o}`);
      }
      for (const v of parked.cars) assert.ok(Math.hypot(v.state.x - b.x, v.state.z - b.z) > 4, `${c.id} bay ${b.i}: ${v.id}`);
    }
    // the start: on the road, nothing in the way, the block ahead
    assert.ok(!circleBlocked(world, c.start.x, c.start.z, 1.2), `${c.id}: start`);
    const { fx, fz } = forward(c.start.heading), dx = c.mid.x - c.start.x, dz = c.mid.z - c.start.z;
    assert.ok((dx * fx + dz * fz) / Math.hypot(dx, dz) > 0.95, `${c.id}: the block ahead of the start`);
  }
});

// ---------------------------------------------------------------- the game's own car
/** Drive the game's car up a bay's lane line from `back` m behind it and stop in the middle. */
function parkIn(c, b, back = 22) {
  const { fx, fz } = forward(b.heading), x0 = b.x - fx * back, z0 = b.z - fz * back;
  const rig = createRig({ world, car: makeCar(x0, z0, b.heading, ground(x0, z0)) });
  const run = createRun(c);
  let out = null, t = 0;
  for (let i = 0; i < 30 / DT && (!out || out.status === 'running'); i++) {
    const k = rig.car, dx = k.x - b.x, dz = k.z - b.z, toGo = -(dx * fx + dz * fz), off = -dx * fz + dz * fx;
    const steer = Math.max(-1, Math.min(1, wrap(b.heading - Math.atan2(off, 8) - k.heading) * 3));
    const want = Math.max(0, Math.min(6, toGo * 0.5)), v = k.speed;
    let throttle = 0, brake = 0;
    if (toGo < 0.1 || v > want + 0.4) brake = Math.min(1, Math.max(0, (v - want) * 0.8) + (toGo < 0.1 ? 1 : 0));
    else throttle = Math.max(0, Math.min(1, (want - v) * 0.6 + 0.3));
    rig.step({ throttle, steer, brake });
    t += DT;
    out = run.step({ t, dt: DT, car: rig.car, onFoot: null, view: { x: rig.car.x, z: rig.car.z, fx, fz } });
  }
  return { out, car: rig.car };
}

test('the game\'s car parks in a legal bay of every block and scores; in an illegal one it is ticketed', () => {
  for (const c of blocks) {
    const legal = c.bays.find((b) => !b.verdict), { out, car: k } = parkIn(c, legal);
    assert.equal(out.status, 'done', `${c.id}: ${out.reason ?? ''} at ${k.x.toFixed(1)}, ${k.z.toFixed(1)}`);
    assert.ok(out.result.medal, `${c.id}: ${out.result.detail}`);
    const bad = c.bays.find((b) => b.verdict), wrong = parkIn(c, bad).out;
    assert.equal(wrong.status, 'failed', c.id);
    assert.match(wrong.reason, /^Ticket: /, c.id);
  }
});
