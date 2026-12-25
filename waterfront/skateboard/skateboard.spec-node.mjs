// The hill runs: the ride, the hills, the fall, the score and the mission, all without a browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HILLS, KICKER, hillOf, makeCourse } from './hills.mjs';
import { SPOT_HILLS, start } from './mission.js';
import { stance } from './poses.mjs';
import { BODY, J, JOINTS } from '../bail/points.mjs';
import { middleOf, startFall, stepFall } from './ragdoll.mjs';
import { gapTo } from '../bail/things.mjs';
import { RIDE, makeRide, stepRide } from './ride.mjs';
import { createRun } from './run.mjs';
import { SCORE, cashOf, finishScore, makeScore, scoreEvent, scoreSpeed, starsOf } from './score.mjs';

const DT = 1 / 60;
// A straight street down to the north: `grade` of a drop for each metre, flat across, curbs at 5 m.
const HILL = { id: 'test', name: 'Test Street', half: 5, points: [[0, 0], [0, -400]], kickers: [{ s: 120, d: 2.2 }] };
const slope = (grade, cross = []) => (x, z) => {
  let y = 100, at = 0;
  for (const [from, to] of cross) { if (-z <= from) break; y -= (from - at) * grade; at = Math.min(-z, to); if (-z <= to) return y; }
  y -= (-z - at) * grade;
  return y + (Math.abs(x) > 5 ? 0.15 : 0);
};
const space = (height, things = [], wall = () => false) => ({ height, wall, things: (p) => things.filter((t) => Math.abs(t.x - p.x) < 14 && Math.abs(t.z - p.z) < 14) });
const car = (x, z, o = {}) => ({ key: 'car' + x + ',' + z, x, z, y: 100 + z * 0.2, top: 100 + z * 0.2 + 1.45, vx: 0, vz: 0, box: { heading: 0, hl: 2.2, hw: 0.9 }, ...o });
const ride = (run, input = {}, most = 9000) => { const events = []; for (let i = 0; i < most && run.phase !== 'done'; i++) events.push(...run.step(typeof input === 'function' ? input(run) : { steer: 0, tuck: 0, ...input }, DT)); return events; };
const env = (height, things = []) => { const c = makeCourse(HILL); return { height, along: c.along, wall: () => false, things }; };

test('the hill does the work: steeper is faster, a tuck is faster, and nothing goes over the top speed', () => {
  const top = (grade, tuck) => { let r = makeRide(0, 100, 0, 0, 3); const e = env(slope(grade)); let v = 0; for (let i = 0; i < 1500; i++) { r = stepRide(r, { steer: 0, tuck }, e, DT).ride; v = Math.max(v, r.speed); } return v; };
  assert.ok(top(0.1, 0) < top(0.2, 0) && top(0.2, 0) < top(0.2, 1));
  assert.ok(top(0.2, 0) * 2.237 > 30, 'a steep block is over 30 mph standing up');
  assert.ok(top(0.6, 1) <= RIDE.top);
});
test('no key held: the board keeps to the street, and a turn never points it back up the hill', () => {
  const e = env(slope(0.15));
  let r = makeRide(0, 100, 0, 0.7, 10);
  for (let i = 0; i < 240; i++) r = stepRide(r, { steer: 0 }, e, DT).ride;
  assert.ok(Math.abs(r.heading) < 0.05, 'it comes back to the way the street goes');
  let most = 0;
  r = makeRide(0, 100, 0, 0, 5);
  for (let i = 0; i < 90; i++) { r = stepRide(r, { steer: 1 }, e, DT).ride; most = Math.max(most, r.heading); }
  assert.ok(most > 0.3 && most <= RIDE.away + 0.01);
});
test('a jump lands again, and a cross street throws the board into the air by itself', () => {
  const e = env(slope(0.1));
  let r = makeRide(0, 100, 0, 0, 10, -0.1), events = [];
  for (let i = 0; i < 120; i++) { const o = stepRide(r, { steer: 0, jump: i === 5 }, e, DT); r = o.ride; events.push(...o.events); }
  assert.deepEqual(events.map((x) => x.type), ['hop', 'land']);
  assert.ok(events[1].air > 0.5 && events[1].air < 1.2 && events[1].high > 0.4);
  const run = createRun({ ...HILL, kickers: [] }, space(slope(0.22, [[150, 168]])));
  const flights = ride(run).filter((x) => x.type === 'land' && x.air > SCORE.airFrom);
  assert.equal(flights.length, 1);
  assert.equal(run.falls, 0);
});
test('a kicker ramp gives air, and folds flat under a car', () => {
  const run = createRun(HILL, space(slope(0.15)));
  // (steer to the ramp's side of the street)
  const events = ride(run, (r) => ({ steer: r.ride.x < 1.6 && r.s < 118 ? 0.25 : 0, tuck: 1 }));
  assert.ok(events.some((e) => e.type === 'land' && e.air > 0.5), 'the ramp was jumped');
  const c = makeCourse(HILL), k = c.kickers[0];
  const lip = [k.x, k.z - KICKER.length + 0.01];
  assert.ok(Math.abs(c.kicker(...lip) - KICKER.lip) < 0.02);
  k.up = 0;
  assert.equal(c.kicker(...lip), 0);
  assert.equal(c.kicker(k.x, k.z + 1), 0);
});
test('a paving edge in the roadway is no curb and no ramp; the curb at the side is one', () => {
  const step = (x, z) => slope(0.1)(x, z) + (-z > 60 && -z < 75 ? 0.08 : 0) + (-z > 90 ? 0.2 : 0);
  const run = createRun({ ...HILL, kickers: [] }, space(step));
  const events = ride(run);
  assert.equal(run.falls, 0);
  assert.ok(!events.some((e) => e.type === 'land' && e.air > SCORE.airFrom), 'no false flight');
  let r = makeRide(3.6, slope(0.1)(3.6, 0), 0, 0.9, 12), why = null;
  for (let i = 0; i < 120 && !why; i++) { const o = stepRide(r, { steer: 0.6 }, env(slope(0.1)), DT); r = o.ride; why = o.events.find((x) => x.type === 'bail')?.why ?? null; }
  assert.equal(why, 'curb');
});
test('a car taken head on throws the rider, who gets up on a clear spot and rides to the bottom', () => {
  const things = [car(1.6, -90), car(-1, -200)];
  const run = createRun({ ...HILL, kickers: [] }, space(slope(0.2), things));
  let worst = 0, phases = new Set();
  const events = ride(run, (r) => {
    phases.add(r.phase);
    const d = r.drawn(0.5);
    assert.ok(d.joints.length === JOINTS && d.joints.flat().every(Number.isFinite) && [d.at.x, d.at.y, d.at.z, d.board.y].every(Number.isFinite));
    if (r.phase === 'fall') worst = Math.max(worst, middleOf(d.joints)[1] - slope(0.2)(d.at.x, d.at.z));
    return { steer: 0, tuck: 1 };
  });
  assert.ok(events.some((e) => e.type === 'bail') && events.some((e) => e.type === 'up'));
  assert.deepEqual([...phases], ['ride', 'fall', 'rise', 'out']);
  assert.ok(worst < 4, 'thrown, not shot into the sky: ' + worst);
  assert.equal(run.phase, 'done');
  assert.ok(run.score.falls >= 1 && run.score.clean === 0);
});
test('the fall keeps the bones their length and comes to rest', () => {
  for (const hit of [{ why: 'curb', nx: 0, nz: 1 }, { why: 'thing', nx: 0.6, nz: 0.8, low: true }, { why: 'wall', nx: 0, nz: 1 }]) for (const v of [6, 14, 22]) {
    const h = slope(0.18), P = stance({ x: 0, y: h(0, 0), z: 0, heading: 0, pitch: -0.18 }, { lean: 0, crouch: 0.2, tuck: 0, air: 0, push: 0, t: 0 });
    const long = (p, a, b) => Math.hypot(...[0, 1, 2].map((i) => p[J[a]][i] - p[J[b]][i])), was = long(P, 'hipL', 'knL');
    const fall = startFall(P, { ...hit, vx: 0, vy: -0.18 * v, vz: -v }, 0.4), e = { height: h, wall: () => false, things: [] };
    let t = 0;
    while (!fall.done && t < 8) { stepFall(fall, e); t += DT; assert.ok(Math.abs(long(fall.p, 'hipL', 'knL') - was) < 0.09); }
    assert.ok(fall.done && t < 5, 'at rest after ' + t.toFixed(1) + ' s');
    for (const p of fall.p) assert.ok(p[1] > h(p[0], p[2]) - 0.12, 'nothing lies under the street');
  }
});
test('a fall at any speed is over, and the rider rides again, within four seconds, with no joint under the street', () => {
  for (const grade of [0.08, 0.2, 0.28]) {
    const h = slope(grade), run = createRun({ ...HILL, kickers: [] }, space(h, [70, 180, 300].map((d) => car(1.6, -d, { y: h(1.6, -d), top: h(1.6, -d) + 1.45 }))));
    let down = 0, longest = 0;
    ride(run, (r) => {
      down = r.phase === 'fall' || r.phase === 'rise' ? down + DT : 0;
      longest = Math.max(longest, down);
      if (r.phase === 'fall') for (const q of r.drawn(1).joints) assert.ok(q[1] > h(q[0], q[2]) - 0.01);
      return { steer: 0, tuck: 1 };
    });
    assert.ok(run.falls > 0 && longest <= 4, 'grade ' + grade + ': ' + longest.toFixed(2) + ' s, falls ' + run.falls);
  }
});
test('F gets the rider off for good at any moment: a step when slow, a tumble when fast, on foot within four seconds', () => {
  for (const after of [0, 0.5, 1.5, 8, 20]) {
    const run = createRun({ ...HILL, kickers: [] }, space(slope(0.2)));
    while (run.clock < after) run.step({ steer: 0, tuck: 1 }, DT);
    const fast = run.ride.speed > 4.5;
    assert.equal(run.leave(), true);
    assert.equal(run.leave(), false, 'once');
    let n = 0;
    while (run.phase !== 'left' && n < 600) { run.step({ steer: 0, tuck: 1 }, DT); run.drawn(1); n++; }
    assert.ok(n * DT <= 4 && (n > 60) === fast, after + ' s: ' + (n * DT).toFixed(2));
    const w = run.walker();
    assert.ok(Math.abs(w.y - slope(0.2)(w.x, w.z)) < 0.2, 'on the street');
  }
});
test('nobody on foot is touched, and a close pass of them pays nothing', () => {
  const person = { key: 'p', x: 1.6, z: -80, r: 0.32, person: true, y: undefined, top: 200, vx: 0, vz: 0 };
  const run = createRun({ ...HILL, kickers: [] }, space(slope(0.2), [person]));
  let near = Infinity;
  const events = ride(run, (r) => { for (const p of r.drawn(1).joints) near = Math.min(near, gapTo(person, p[0], p[2])); return { steer: 0 }; });
  assert.ok(near > 0, 'the closest the body came: ' + near.toFixed(2) + ' m');
  assert.ok(!events.some((e) => e.type === 'near'));
});
test('off the street: the rider is put back on the hill', () => {
  const run = createRun({ ...HILL, kickers: [] }, space((x, z) => 100 + z * 0.15));
  const events = ride(run, (r) => ({ steer: r.s < 150 ? 1 : 0 }));
  assert.ok(events.some((e) => e.type === 'back'));
  assert.equal(run.phase, 'done');
});
test('the score: air, close passes, speed, falls and a clean run', () => {
  const s = makeScore();
  assert.deepEqual(scoreEvent(s, { type: 'land', air: 0.8 }), { points: 160, text: 'Air' });
  assert.equal(scoreEvent(s, { type: 'land', air: 0.2 }), null);
  assert.equal(scoreEvent(s, { type: 'near' }).points, SCORE.near);
  assert.equal(scoreEvent(s, { type: 'near', moving: true }).points, SCORE.moving);
  assert.equal(scoreEvent(s, { type: 'near', over: true }).points, SCORE.over);
  const before = s.points;
  scoreSpeed(s, 5, 1); assert.equal(s.points, before);
  scoreSpeed(s, 18, 1); assert.ok(s.points > before);
  assert.equal(scoreEvent(s, { type: 'bail' }).points, -SCORE.fall);
  assert.equal(finishScore(s).clean, 0);
  assert.equal(scoreEvent(makeScore(), { type: 'bail' }).points, 0, 'never below zero');
  assert.equal(finishScore(makeScore()).points, SCORE.clean);
  assert.deepEqual([0, ...SCORE.stars].map(starsOf), [0, 1, 2, 3]);
  assert.ok(cashOf(0) === 20 && cashOf(99999) === 170);
});
test('the hills are real streets that go down to the water, with their ramps on the roadway', () => {
  assert.deepEqual(HILLS.map((h) => h.id), ['hyde', 'taylor']);
  for (const h of HILLS) {
    const c = makeCourse(h);
    assert.ok(c.length > 450 && c.length < 900);
    for (const k of h.kickers) assert.ok(k.s > 60 && k.s < c.length - 40 && Math.abs(k.d) + KICKER.width / 2 < h.half - 1);
    for (const s of [0, 100, c.length - 1]) { const p = c.at(s, 2), back = c.along(p.x, p.z); assert.ok(Math.abs(back.s - s) < 0.5 && Math.abs(back.d - 2) < 0.2); }
  }
  for (const id of SPOT_HILLS) assert.ok(hillOf(id));
});

/** A stand-in for the shared mission start and for the board. */
function stand({ starts = true } = {}) {
  const calls = [], m = Object.fromEntries(['goal', 'live', 'flash', 'finish', 'cancel'].map((k) => [k, (...a) => calls.push([k, ...a])]));
  let options = null;
  const skate = { on: false, start: async (o) => { options = o; skate.on = starts; return starts; }, go: () => calls.push(['go']), stop: () => { skate.on = false; }, drive: () => { skate.on = false; calls.push(['drive']); }, info: () => ({ score: { points: 1234 }, speed: 15 }) };
  return { m, skate, calls, get options() { return options; }, names: () => calls.map((c) => c[0]) };
}
const settled = () => new Promise((r) => setImmediate(r));
test('the mission: held while the card shows, off at GO, paid at the bottom, and the car is back at the end', async () => {
  const s = stand(), run = start(s.m, { spot: 1 }, s.skate);
  await settled();
  assert.equal(s.options.hill, 'taylor');
  run.step(DT, { t: -1 }); assert.ok(!s.names().includes('go'));
  run.step(DT, { t: 0.1 }); run.step(DT, { t: 0.2 });
  assert.equal(s.names().filter((n) => n === 'go').length, 1);
  run.draw(DT, {}); assert.deepEqual(s.calls.at(-1), ['live', '1,230 · 34 mph']);
  s.options.onPay({ text: 'Air', points: 160 }); assert.equal(s.calls.at(-1)[1], 'Air +160');
  s.options.onDone({ cash: 90, stars: 3, clean: true, lines: ['a'] });
  assert.deepEqual(s.calls.at(-1), ['finish', { cash: 90, stars: 3, title: 'Clean run!', lines: ['a'] }]);
  run.end('done'); run.end('done');
  assert.equal(s.names().filter((n) => n === 'drive').length, 1);
});
test('the mission gives up cleanly: no way onto the board, off the board by another way, stopped while it loads', async () => {
  const no = stand({ starts: false }), a = start(no.m, { spot: 0 }, no.skate);
  await settled(); assert.deepEqual(no.names(), ['cancel']); a.end('cancel');
  const off = stand(), b = start(off.m, { spot: 0 }, off.skate);
  await settled(); off.skate.on = false; b.step(DT, { t: 1 }); assert.deepEqual(off.names(), ['cancel']);
  const early = stand(), c = start(early.m, { spot: 0 }, early.skate);
  c.end('cancel'); await settled(); assert.equal(early.skate.on, false); assert.deepEqual(early.names(), []);
});
