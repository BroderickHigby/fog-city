// Curb your wheels: the rules on made-up cars, the five spaces on the real city (a free curb on a steep
// block, the start in the lane behind it), and the game's own car parking one of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meshGroundHeight, groundWater, circleBlocked } from '../../../src/sim/world.ts';
import { DT } from '../../../src/sim/contract.ts';
import { makeCar } from '../../../src/sim/car.ts';
import { prepareWorld, prepareStreetDetail } from '../../world.mjs';
import { createNeighborhoodCurbs } from '../../neighborhood-curbs.mjs';
import { curbRoads } from '../../presidio-frontages/site.mjs';
import { planKerb, pointGrid } from '../../street-life/plan.mjs';
import { createRig } from '../../race/feel.mjs';
import { ALL_DISTRICTS, ALL_CHALLENGES } from '../challenges.mjs';
import { createRun, resolveChallenge } from './index.mjs';
import { curb, curbScore, measure, wheelsFor, wheelsWanted, inches } from './curb.mjs';
import { forward, wrap } from './shared.mjs';

const R = curb.rules;

// ---------------------------------------------------------------- the rules on made-up cars
// A made-up space: the kerb line runs north through (0, 0), the curb on the right (east), downhill.
const space = (o = {}) => curb.resolve({ id: 'curb-test', kind: 'curb', district: 'noe-valley', name: 'Test curb', line: '-', kerb: { x: 0, z: 0 }, heading: 0, side: 'right', grade: -20, runUp: 40, ...o });
const car = (o = {}) => ({ x: -1.1, z: 0, y: 0, heading: 0, speed: 0, steer: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, roll: 0, pitch: 0, personBumps: 0, hits: 0, sinceContact: 600, ...o });
const view = { x: 0, z: 10, fx: 0, fz: -1 };
/** Step a run at 30 frames a second for `seconds`, the car from `pose(t)`; stops at the first finished step. */
function play(run, seconds, pose, t0 = 0) {
  const steps = [];
  for (let i = 1; i <= Math.round(seconds * 30); i++) {
    const t = t0 + i / 30, out = run.step({ t, dt: 1 / 30, car: pose(t), onFoot: null, view });
    steps.push(out);
    if (out.status !== 'running') break;
  }
  return steps;
}

test('resolve: the box against the curb, the start in the lane behind it, the wheels the hill wants', () => {
  const c = space();
  assert.deepEqual(c.toCurb, { x: 1, z: 0 });
  assert.ok(Math.abs(c.box.x + R.boxDepth / 2) < 1e-9 && Math.abs(c.box.z) < 1e-9);
  assert.ok(Math.abs(c.start.x + R.startOut) < 1e-9 && Math.abs(c.start.z - 40) < 1e-9 && c.start.heading === 0);
  assert.equal(c.want, 1); // downhill, curb on the right: to the right
  assert.equal(wheelsWanted(false, 'right'), -1);
  assert.equal(wheelsWanted(true, 'left'), -1);
  assert.equal(wheelsWanted(false, 'left'), 1);
  assert.equal(space({ grade: 20, side: 'left' }).want, 1);
});

test('measure: in the box, the gap from the curb-side tyres, the angle, a wheel up on the curb', () => {
  const c = space();
  let m = measure(c, car());
  assert.ok(m.inside);
  assert.ok(Math.abs(m.gap - (1.1 - R.track - R.tyreHalf)) < 1e-9, String(m.gap));
  assert.equal(inches(m.gap), 7);
  assert.equal(m.angle, 0);
  assert.equal(m.mounted, false);
  m = measure(c, car({ x: -0.84 }));
  assert.ok(m.mounted && m.gap === 0);
  assert.equal(measure(c, car({ heading: 0.5 })).inside, false, 'crooked');
  assert.equal(measure(c, car({ z: 1.2 })).inside, false, 'past the end of the box');
  assert.equal(measure(c, car({ x: -2 })).inside, false, 'out in the lane');
  assert.equal(measure(c, car({ heading: Math.PI })).inside, false, 'facing the traffic');
  // nose in: the front wheel nearer the curb than the rear one, the worse one counts
  m = measure(c, car({ heading: 0.05, x: -1.2 }));
  assert.ok(m.inside && m.rear > m.front && Math.abs(m.gap - (m.rear - R.tyreHalf)) < 1e-9);
  // a curb on the left (a one-way street): the left wheels
  const l = space({ side: 'left' });
  m = measure(l, car({ x: 1.1 }));
  assert.ok(m.inside && Math.abs(m.gap - (1.1 - R.track - R.tyreHalf)) < 1e-9);
});

test('wheels and score: the rule, the tickets, the caps, 1000 at best', () => {
  const down = space(), up = space({ grade: 20 });
  assert.equal(wheelsFor(down, 0.5), 'curbed');
  assert.equal(wheelsFor(down, -0.5), 'wrong');
  assert.equal(wheelsFor(down, 0.1), 'straight');
  assert.equal(wheelsFor(up, -0.5), 'curbed');
  const best = { inside: true, gap: 0.08, angle: 0.5, mounted: false };
  let r = curbScore(down, best, { wheels: 'curbed', time: 12 });
  assert.equal(r.score, 1000);
  assert.equal(r.medal, 'gold');
  assert.match(r.detail, /^Gap 3 in · 1° off · wheels to the curb · 0:12\.0\. Officer Bollard/);
  assert.equal(curbScore(up, best, { wheels: 'curbed', time: 12 }).detail.includes('wheels away from the curb'), true);
  r = curbScore(down, best, { wheels: 'wrong', time: 12 });
  assert.equal(r.medal, null);
  assert.equal(r.ticket, 'wrong');
  assert.equal(r.score, 280);
  assert.equal(curbScore(down, best, { wheels: 'straight', time: 12 }).ticket, 'straight');
  assert.equal(curbScore(down, { ...best, gap: 0.5 }, { wheels: 'curbed', time: 12 }).ticket, 'far');
  r = curbScore(down, best, { wheels: 'curbed', time: 12, touched: true });
  assert.equal(r.medal, 'bronze');
  assert.match(r.detail, /bumped/);
  assert.equal(r.score, 608);
  r = curbScore(down, { ...best, gap: 0, mounted: true }, { wheels: 'curbed', time: 12 });
  assert.equal(r.medal, 'bronze');
  assert.equal(r.score, 416);
  // a fair park: 8 in, 4 degrees, 30 s
  r = curbScore(down, { inside: true, gap: 0.2, angle: 4, mounted: false }, { wheels: 'curbed', time: 30 });
  assert.equal(r.medal, 'silver');
  assert.ok(r.score > 800 && r.score < 850, String(r.score));
  // the medal thresholds
  assert.equal(curbScore(down, { inside: true, gap: 0.35, angle: 9, mounted: false }, { wheels: 'curbed', time: 55 }).medal, 'bronze');
});

test('a run: parked, the wheels held to the curb, Officer Bollard checks, gold', () => {
  const c = space(), run = createRun(c);
  let steer = 0;
  const steps = play(run, 1, () => car({ steer }));
  const parked = steps.findIndex((s) => s.events.some((e) => e.type === 'parked'));
  assert.ok(parked >= 0 && parked <= 16, 'parked after half a second, at frame ' + parked);
  assert.equal(run.state.phase, 'wheels');
  assert.deepEqual(steps.at(-1).hud.lines, ['Parked. Wheels to the curb, hold.']);
  assert.match(steps.at(-1).hud.meter.label, /^Wheels straight$/);
  steer = 0.55;
  const more = play(run, 6, () => car({ steer }), 1);
  const inspect = more.findIndex((s) => s.events.some((e) => e.type === 'inspect'));
  assert.ok(inspect >= 17 && inspect <= 20, 'set after 0.6 s held, at frame ' + inspect);
  assert.equal(more[inspect - 1].hud.meter.label, 'Wheels right');
  assert.deepEqual(curb.notify(more[inspect].events[0]), { toast: 'Officer Bollard rolls up to check.', seconds: 2 });
  steer = 0; // (let go: the wheels were judged when set)
  const done = more.at(-1);
  assert.equal(done.status, 'done');
  assert.ok(more.length - 1 - inspect >= 90 && more.length - 1 - inspect <= 91, 'inspection 3 s');
  assert.equal(done.result.medal, 'gold');
  assert.equal(done.result.wheels, 'curbed');
  assert.equal(done.result.gapIn, 7);
  assert.equal(done.result.touched, false);
});

test('a run: wheels never turned, Officer Bollard comes after 6 s and writes a ticket', () => {
  const run = createRun(space());
  const steps = play(run, 12, () => car());
  const done = steps.at(-1);
  assert.equal(done.status, 'done');
  assert.equal(done.result.ticket, 'straight');
  assert.equal(done.result.medal, null);
  assert.match(done.result.detail, /wheels straight.*Ticket: straight wheels on a hill\./);
});

test('a run: the box first (arrow, gap gauge), moving off during the check, touching, out of time, people first', () => {
  const c = space();
  // far: the arrow to the space (its label has the distance), and which curb
  let run = createRun(c);
  let out = run.step({ t: 0.1, dt: 0.1, car: car({ x: -4, z: 40, speed: 5 }), onFoot: null, view });
  assert.deepEqual(out.hud.target, { x: c.box.x, z: c.box.z, label: 'Parking spot' });
  assert.deepEqual(out.hud.lines, ['20% downhill · curb on the right']);
  assert.equal(out.hud.meter, undefined);
  // near: no arrow, the gap gauge (red past 18 inches)
  out = run.step({ t: 0.2, dt: 0.1, car: car({ x: -2.5, z: 4, speed: 2 }), onFoot: null, view });
  assert.equal(out.hud.target, null);
  assert.deepEqual(out.hud.lines, ['Fit the car inside the box']);
  assert.ok(out.hud.meter.value >= out.hud.meter.warn, 'red gauge out in the lane');
  out = run.step({ t: 0.3, dt: 0.1, car: car({ speed: 1 }), onFoot: null, view });
  assert.deepEqual(out.hud.lines, ['Stop inside the box']);
  assert.ok(out.hud.meter.value < out.hud.meter.warn);
  // parked, set, then the car moves off: back to the box, a toast
  run = createRun(c);
  let x = -1.1;
  play(run, 1.4, () => car({ x, steer: 0.5 }));
  assert.equal(run.state.phase, 'inspect');
  x = -1.6;
  const off = play(run, 0.2, () => car({ x, speed: 1 }), 1.4);
  assert.ok(off.some((s) => s.events.some((e) => e.type === 'off')));
  assert.equal(run.state.phase, 'approach');
  assert.equal(curb.notify({ type: 'off' }).toast, 'You moved. Officer Bollard rolls back.');
  // a touch on the way (sinceContact drops) costs the medal above bronze
  run = createRun(c);
  let since = 600;
  play(run, 0.2, () => car({ x: -3, z: 6, speed: 1, sinceContact: since }));
  since = 2;
  play(run, 0.2, () => car({ x: -3, z: 5, speed: 1, sinceContact: since }), 0.2);
  assert.equal(run.state.touched, true);
  since = 600;
  const touched = play(run, 5, () => car({ steer: 0.5, sinceContact: since }), 0.4);
  assert.equal(touched.at(-1).status, 'done');
  assert.equal(touched.at(-1).result.medal, 'bronze');
  // out of time
  run = createRun(c);
  out = play(run, 61, () => car({ x: -4, z: 30 })).at(-1);
  assert.equal(out.status, 'failed');
  assert.match(out.reason, /^Out of time/);
  // people first (index.mjs puts the guard in front of every kind)
  run = createRun(c);
  run.step({ t: 0.1, dt: 0.1, car: car({ x: -4, z: 30 }), onFoot: null, view });
  out = run.step({ t: 0.2, dt: 0.1, car: car({ x: -4, z: 29, personBumps: 1 }), onFoot: null, view });
  assert.equal(out.status, 'failed');
  assert.match(out.reason, /^People first/);
});

test('the kind: its look, its five challenges, their districts', () => {
  assert.equal(curb.label.length <= 16, true);
  assert.match(curb.colour, /^#[0-9a-f]{6}$/);
  assert.equal(curb.glyph, 'W');
  const mine = ALL_CHALLENGES.filter((c) => c.kind === 'curb');
  assert.equal(mine.length, 5);
  for (const c of mine) {
    assert.ok(ALL_DISTRICTS.some((d) => d.id === c.district), c.district);
    assert.ok(c.name.length <= 40 && c.line.length <= 100, c.id);
    assert.equal(curb.goal(curb.resolve(c), 'card').endsWith('· gold 850'), true);
  }
  const sides = new Set(mine.map((c) => c.side)), hills = new Set(mine.map((c) => c.grade < 0));
  assert.deepEqual([...sides].sort(), ['left', 'right']);
  assert.deepEqual([...hills].sort(), [false, true]);
});

// ---------------------------------------------------------------- the five spaces on the real city
const source = (name) => readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(source(name));
const { world, roads, route } = prepareWorld(source('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const ground = (x, z) => meshGroundHeight(world, x, z);
const signs = json('street-signs.json');
const { markings } = prepareStreetDetail({ markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs });
const curbs = createNeighborhoodCurbs(curbRoads(roads), world, { route, markings });
const spaces = ALL_CHALLENGES.filter((c) => c.kind === 'curb').map((c) => resolveChallenge(c, { roads, world, ground }));

/** The nearest stretch of a street to a point: the edge, the distance from its centre line, its direction there. */
function nearest(x, z, name = null) {
  let best = null;
  for (const e of roads.edges) {
    if (name && e.name !== name) continue;
    const p = e.points;
    for (let i = 1; i < p.length; i++) {
      const ax = p[i - 1][0], az = p[i - 1][1], dx = p[i][0] - ax, dz = p[i][1] - az, l2 = dx * dx + dz * dz;
      if (!l2) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), d = Math.hypot(ax + dx * t - x, az + dz * t - z);
      if (!best || d < best.d) best = { e, d, tx: dx / Math.sqrt(l2), tz: dz / Math.sqrt(l2), across: (-(x - ax) * dz + (z - az) * dx) / Math.sqrt(l2) };
    }
  }
  return best;
}

test('each space: on the kerb line of its street, along it, the way one-way traffic goes', () => {
  assert.equal(spaces.length, 5);
  for (const c of spaces) {
    assert.ok(c, 'resolves');
    const n = nearest(c.kerb.x, c.kerb.z, c.street);
    assert.ok(n, c.street);
    assert.ok(Math.abs(n.d - n.e.widthM / 2) < 0.3, `${c.id}: ${n.d.toFixed(2)} m from the centre line, half width ${n.e.widthM / 2}`);
    const { fx, fz } = forward(c.heading), dot = fx * n.tx + fz * n.tz;
    assert.ok(Math.abs(dot) > 0.98, `${c.id}: along the street (${dot.toFixed(3)})`);
    if (n.e.oneway) assert.ok(dot > 0, `${c.id}: the way the one-way street goes`);
    // the curb on the named side: the kerb point is to the right (or left) of the travel line
    const right = (n.across > 0) === (dot > 0); // across > 0: right of the edge's own direction
    assert.equal(right ? 'right' : 'left', c.side, c.id);
    // and no other street nearer the box than its own
    assert.equal(nearest(c.box.x, c.box.z).e.name, c.street, c.id);
  }
});

test('each space: a curb all along the box, a steep grade of the stated sign, no hydrant or no-parking sign', () => {
  const hydrants = json('hydrants.json').hydrants, noPark = signs.curb.filter((s) => s.kind === 'noParking' || s.kind === 'tow');
  for (const c of spaces) {
    const { fx, fz } = forward(c.heading);
    for (let a = -R.boxLength / 2 - 0.5; a <= R.boxLength / 2 + 0.5; a += 0.5) {
      const x = c.kerb.x + fx * a + c.toCurb.x * 0.4, z = c.kerb.z + fz * a + c.toCurb.z * 0.4;
      assert.ok(curbs.plannedContact(x, z) >= 0.12, `${c.id}: curb at ${a} m`);
      const xi = c.kerb.x + fx * a - c.toCurb.x * 0.4, zi = c.kerb.z + fz * a - c.toCurb.z * 0.4;
      assert.ok(curbs.plannedContact(xi, zi) < 0.02, `${c.id}: road inside the kerb line at ${a} m`);
    }
    const inX = c.kerb.x - c.toCurb.x * 1.2, inZ = c.kerb.z - c.toCurb.z * 1.2;
    const grade = 100 * (ground(inX + fx * 3.2, inZ + fz * 3.2) - ground(inX - fx * 3.2, inZ - fz * 3.2)) / 6.4;
    assert.ok(Math.abs(grade - c.grade) < 3, `${c.id}: grade ${grade.toFixed(1)} % against ${c.grade}`);
    assert.ok(Math.abs(c.grade) >= 10, c.id);
    for (const h of hydrants) assert.ok(Math.hypot(h.x - c.kerb.x, h.z - c.kerb.z) > R.boxLength / 2 + 3, `${c.id}: hydrant`);
    for (const s of noPark) assert.ok(Math.hypot(s.x - c.kerb.x, s.z - c.kerb.z) > R.boxLength / 2 + 5, `${c.id}: no-parking sign`);
  }
});

test('each space: street life plans no kerb car into the box or its way in', () => {
  const rules = new Map();
  for (const r of json('parking.json').rules) { const k = r.edge + '/' + r.side; if (!rules.has(k)) rules.set(k, new Set()); rules.get(k).add(r.kind); }
  const degree = new Map();
  for (const e of roads.edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const hydrants = pointGrid(json('hydrants.json').hydrants.map((h) => [h.x, h.z]));
  const noPark = pointGrid(signs.curb.filter((s) => s.kind === 'noParking' || s.kind === 'tow').map((s) => [s.x, s.z]));
  for (const c of spaces) {
    const box = [c.kerb.x - 40, c.kerb.z - 40, c.kerb.x + 40, c.kerb.z + 40];
    // (Node's plan has no garages, buildings or taken spots: those only take cars away in the game)
    const { cars } = planKerb(box, { roads, rules, degree, ground, hydrants, noPark, garages: pointGrid([]), trees: null, occupied: null, district: null, buildings: [], water: (x, z) => groundWater(world, x, z) });
    const { fx, fz } = forward(c.heading);
    let kerbCars = 0;
    for (const k of cars) {
      const dx = k.x - c.kerb.x, dz = k.z - c.kerb.z, along = dx * fx + dz * fz, out = -(dx * c.toCurb.x + dz * c.toCurb.z);
      if (out < 0 || out > 3) continue; // the other side of the street, or the lane
      kerbCars++;
      assert.ok(Math.abs(along) > R.boxLength / 2 + k.half + 0.8, `${c.id}: a kerb car ${along.toFixed(1)} m along`);
    }
    assert.ok(kerbCars >= 1, `${c.id}: the row of cars the space is in`);
  }
});

test('each start: in the travel lane of its street, on the ground, 39 to 55 m behind the box', () => {
  for (const c of spaces) {
    const n = nearest(c.start.x, c.start.z);
    assert.equal(n.e.name, c.street, c.id);
    assert.ok(n.d < n.e.widthM / 2 - 1.5, `${c.id}: ${n.d.toFixed(1)} m from the centre line`);
    assert.ok(Number.isFinite(ground(c.start.x, c.start.z)));
    assert.ok(c.runUp >= 39 && c.runUp <= 55, c.id);
    const d = Math.hypot(c.start.x - c.box.x, c.start.z - c.box.z);
    assert.ok(Math.abs(d - Math.hypot(c.runUp, R.startOut - R.boxDepth / 2)) < 0.01);
    // the way in stays on the same street
    for (let s = 0; s <= 1; s += 0.1) assert.equal(nearest(c.start.x + (c.box.x - c.start.x) * s, c.start.z + (c.box.z - c.start.z) * s).e.name, c.street, `${c.id} at ${s}`);
    // a marker of its own, apart from every other challenge's start
    for (const o of spaces) if (o !== c) assert.ok(Math.hypot(o.start.x - c.start.x, o.start.z - c.start.z) > 500, `${c.id} and ${o.id}`);
  }
});

test('each space: Officer Bollard\'s sidewalk is clear of buildings and street trees where it waits and rolls', () => {
  const trees = json('street-trees.json').trees; // [class, x, z, ...]
  const { ahead, out, beside } = R.robot, end = R.boxLength / 2;
  for (const c of spaces) {
    const { fx, fz } = forward(c.heading);
    const at = (a, o) => [c.kerb.x + fx * a - c.toCurb.x * o, c.kerb.z + fz * a - c.toCurb.z * o];
    for (let i = 0; i <= 10; i++) {
      const f = i / 10, [x, z] = at(-R.axle + (end + ahead + R.axle) * f, beside + (out - beside) * f);
      assert.ok(!circleBlocked(world, x, z, 0.35), `${c.id}: a building at ${i}`);
      for (const t of trees) assert.ok(Math.hypot(t[1] - x, t[2] - z) > 1, `${c.id}: a street tree at ${i}`);
    }
  }
});

// ---------------------------------------------------------------- the game's car parks one
/**
 * Drive the game's car (race/feel.mjs rig, the real slope, the real curb) from the start into the box: slow
 * down, ease over to the curb line, stop in the box, turn the wheels `wheels` (+1 right) and hold them,
 * feeding the run every tick. Returns the finished step and the car.
 */
function park(c, { wheels, line = 1.12, stopAt = 0 }) {
  const rig = createRig({ world, car: makeCar(c.start.x, c.start.z, c.heading, ground(c.start.x, c.start.z)), tireHeight: (x, z) => curbs.plannedContact(x, z) });
  const run = createRun(c), { fx, fz } = forward(c.heading);
  let out = null, t = 0;
  for (let i = 0; i < 40 / DT && (!out || out.status === 'running'); i++) {
    const k = rig.car, dx = k.x - c.kerb.x, dz = k.z - c.kerb.z;
    const along = dx * fx + dz * fz, off = -(dx * c.toCurb.x + dz * c.toCurb.z);
    const toGo = stopAt - along, phase = run.state.phase;
    let throttle = 0, brake = 0, steer = 0;
    if (phase === 'approach') {
      // ease onto the curb line over the next few metres, slower the nearer the stop
      const look = Math.max(4, Math.min(12, toGo * 0.6));
      const aim = c.heading + c.sign * Math.atan2(off - line, look);
      steer = Math.max(-1, Math.min(1, wrap(aim - k.heading) * 3));
      const want = Math.max(0, Math.min(6, toGo * 0.5));
      const v = k.speed;
      if (toGo < 0.15 || v > want + 0.4) brake = Math.min(1, (v - want) * 0.8 + (toGo < 0.15 ? 1 : 0));
      else throttle = Math.max(0, Math.min(1, (want - v) * 0.6 + (c.downhill ? 0 : 0.35)));
    } else {
      steer = phase === 'wheels' ? wheels : 0;
    }
    rig.step({ throttle, steer, brake });
    t += DT;
    out = run.step({ t, dt: DT, car: rig.car, onFoot: null, view: { x: rig.car.x, z: rig.car.z, fx, fz } });
  }
  return { out, car: rig.car };
}

test('the game\'s car parks on the steepest space and on an uphill one; the wheels decide the medal', (t) => {
  for (const id of ['curb-ripley', 'curb-elizabeth']) {
    const c = spaces.find((s) => s.id === id);
    const good = park(c, { wheels: c.want });
    assert.equal(good.out.status, 'done', `${id}: ${good.out.reason ?? ''}`);
    t.diagnostic(`${id}: ${good.out.result.score} ${good.out.result.medal}: ${good.out.result.detail}`);
    assert.ok(good.out.result.medal === 'gold' || good.out.result.medal === 'silver', `${id}: ${good.out.result.detail}`);
    assert.equal(good.out.result.touched, false, id);
    assert.equal(good.out.result.mounted, false, id);
    const wrong = park(c, { wheels: -c.want });
    assert.equal(wrong.out.status, 'done', id);
    assert.equal(wrong.out.result.ticket, 'wrong', id);
    assert.equal(wrong.out.result.medal, null, id);
  }
});
