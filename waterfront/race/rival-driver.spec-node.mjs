// LC_ALL=C node --test waterfront/race/rival-driver.spec-node.mjs
// Race Dax M4 (drive notes 2026-11-29, item 8): Dax is a car on the real course. He finishes leg 1
// at a fair pace with his drifts, bursts and seeded mistakes; a hit from the player's car pushes
// him, turns him and can spin him, and he gathers it up and drives on; he stops for a person on
// foot and behind a car that blocks his lane, and then stands still (his car can be taken).
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { COURSE, finishMetre, gridPoses } from './course.mjs';
import { createDax, stepDax, receiveHit, daxCircles, DAX_DRIVE, SPIN_TUNE, seedOf, movedSpeed, narrowsAhead, filesIn, freePlace, pastStanding, rollLane, rollCap, daxDrive } from './rival-driver.mjs';
import { carView, parkingPlace, PARKING } from './field.mjs';
import { carLimits, stepCarBody } from './car-step.mjs';
import { RACE_TUNES } from './tune.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { makeCar, carCircles, RACE_CONTACT, CAR } from '../../src/sim/car.ts';
import { restingSuspension, wheelSupports } from '../suspension.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, route } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const finish = finishMetre(route), grid = gridPoses(route);
const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? COURSE.slot : 2.4);
const ground = (x, z) => roadGround(world, x, z);
const dt = 1 / 60;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const base = { route, world, dt, racing: true, pace: 1, finish, leadS: 0, player: null, people: [], targetOffset, aim: null, obstacles: [], ground };

/** Dax on his own from the grid; returns { dax, t, events }. */
function alone(seed, until = finish, limit = 300) {
  let d = createDax(route, { s: COURSE.start, offset: grid.lane - COURSE.slot, seed, ground });
  const events = {};
  let t = 0;
  for (; t < limit && d.progress.best < until; t += dt) {
    const r = stepDax(d, base);
    d = r.dax;
    for (const e of r.events) events[e.type] = (events[e.type] ?? 0) + 1;
  }
  return { dax: d, t, events };
}

/** Dax already driving at metre s and speed v in his lane. */
function rolling(s, v, seed = 3) {
  const d = createDax(route, { s, offset: targetOffset(s), seed, ground });
  return { ...d, car: { ...d.car, speed: v }, prev: { ...d.car, speed: v }, nextMistake: Infinity };
}

test('alone he runs leg 1 at a fair pace: about the rail pace, drifting the tight corners, with no reset', () => {
  const r = alone(seedOf('race-1'));
  assert.ok(r.dax.progress.best >= finish, 'finished: ' + r.dax.progress.best.toFixed(0));
  // (since the quick launch of 2026-12-24 about 2:35; before, alone, with one burst: about 2:54; the race test driver on the race taxi runs about 2:45 to
  // 2:55 since the Embarcadero's median jogs were joined, and the band gives him up to 5% when behind)
  assert.ok(r.t > 140 && r.t < 190, 'leg 1 in ' + r.t.toFixed(1) + ' s');
  assert.ok(r.dax.rc.drift.count >= 3, 'drifts: ' + r.dax.rc.drift.count);
  assert.equal(r.dax.resets, 0);
  assert.ok(r.dax.mistakes.length >= 3, 'seeded mistakes: ' + r.dax.mistakes.length);
  // none in the last 600 m
  assert.ok(r.dax.mistakes.every((m) => m.s < finish - DAX_DRIVE.mistakes.quiet + 40), JSON.stringify(r.dax.mistakes));
});

test('his mistakes come from the race seed: the same seed, the same race; another seed, another', () => {
  const a = alone(seedOf('s:1'), 2400), b = alone(seedOf('s:1'), 2400), c = alone(seedOf('s:2'), 2400);
  assert.deepEqual(a.dax.mistakes, b.dax.mistakes);
  assert.equal(a.dax.car.x, b.dax.car.x);
  assert.notDeepEqual(a.dax.mistakes.map((m) => m.kind + m.t), c.dax.mistakes.map((m) => m.kind + m.t));
});

/**
 * The player's race taxi drives at Dax for `ticks`: from `back` m behind him and `side` m to his
 * right, at `v` m/s, steering at a point `aim` m beside his rear axle. Both cars step as the game
 * steps them (Dax first, then the player's car, which meets his body; its contacts on him are his).
 */
function ram({ s = 600, held = true, daxV = 24, v = 33, back = 9, side = 2.2, aim = 0, ticks = 60 * 8 }) {
  let d = rolling(s, daxV);
  const p0 = route.at(s - back, targetOffset(s) + side);
  let car = { ...makeCar(p0.x, p0.z, p0.heading, ground(p0.x, p0.z)), speed: v };
  let susp = restingSuspension(wheelSupports(car, () => 0));
  const wheels = ['pavement', 'pavement', 'pavement', 'pavement'], road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels };
  const trace = [];
  let hit = null, spun = false, contactTicks = 0;
  for (let i = 0; i < ticks; i++) {
    // (held near daxV until the hit: at full pace the quick car drives away from the ram)
    const r = stepDax(d, hit || !held ? base : { ...base, pace: daxV / DAX_DRIVE.top });
    d = r.dax;
    // the player's car: full gas at a point beside Dax's rear axle until the first contact, then straight on and brake
    const fx = Math.sin(d.car.heading), fz = -Math.cos(d.car.heading), rx = -fz, rz = fx;
    const tx = d.car.x - fx * 1.4 + rx * aim, tz = d.car.z - fz * 1.4 + rz * aim;
    const want = Math.atan2(tx - car.x, -(tz - car.z)), err = wrap(want - car.heading);
    const input = hit ? { throttle: 0, steer: 0, brake: 1, actions: 0 } : { throttle: 1, steer: Math.max(-1, Math.min(1, err * 3)), brake: 0, actions: 0 };
    const contacts = [];
    ({ car, suspension: susp } = stepCarBody({ world, car, input, obstacles: daxCircles(d, 'race:dax'), contacts, suspension: susp,
      limits: carLimits(car, susp, wheels, 0, { manual: true, tune: RACE_TUNES.taxi }), roadFeel: road, tireHeight: () => 0, dt }));
    for (const k of contacts) if (k.key === 'race:dax') {
      const before = { speed: d.car.speed, lateral: d.car.lateral, heading: d.car.heading, x: d.car.x, z: d.car.z };
      const got = receiveHit(d, k);
      d = got.dax;
      contactTicks++;
      if (!hit) hit = { tick: i, k, before, after: { speed: d.car.speed, lateral: d.car.lateral, yaw: d.car.yawRate } };
      spun ||= got.spun;
    }
    const near = route.nearest(d.car.x, d.car.z);
    trace.push({ i, s: d.progress.best, v: Math.hypot(d.car.speed, d.car.lateral), off: wrap(route.at(near.s).heading - d.car.heading), dist: near.dist, loose: Boolean(d.loose) });
  }
  return { dax: d, hit, spun, trace, contactTicks, car };
}

test('a hit on his rear quarter pushes him, turns him and spins him out; he gathers it up and drives on', () => {
  const r = ram({ s: 600, daxV: 24, v: 36, back: 8, side: 2.4, aim: .6 });
  assert.ok(r.hit, 'the cars met');
  assert.ok(r.hit.k.speed >= DAX_DRIVE.spin.closing, 'closing at ' + r.hit.k.speed.toFixed(1) + ' m/s');
  // pushed: his velocity changed by the hit, and turned (a yaw kick inside the race rule)
  const dv = Math.hypot(r.hit.after.speed - r.hit.before.speed, r.hit.after.lateral - r.hit.before.lateral);
  assert.ok(dv > 1, 'pushed by ' + dv.toFixed(2) + ' m/s');
  assert.ok(Math.abs(r.dax.lastHit.kick) <= RACE_CONTACT.bodyKick + 1e-9);
  assert.ok(r.spun && r.dax.spins >= 1, 'spun out');
  // the nose went round: at least 95 degrees off the course at some tick (100 on the soft springs before 2026-12-24)
  const worst = Math.max(...r.trace.map((p) => Math.abs(p.off)));
  assert.ok(worst > 1.66, 'nose off the course by ' + (worst * 180 / Math.PI).toFixed(0) + ' degrees');
  // and he recovers: back facing the course, on it, driving at speed, within 8 s, with no reset
  const end = r.trace.at(-1);
  assert.ok(Math.abs(end.off) < .5 && end.dist < 9 && end.v > 10, 'recovered: ' + JSON.stringify(end));
  assert.equal(r.dax.resets, 0);
});

test('a tap from behind pushes him on and does not spin him; a side swipe turns him and he drives on', () => {
  const tap = ram({ s: 700, daxV: 22, v: 30, back: 9, side: 0, aim: 0, ticks: 60 * 4 });
  assert.ok(tap.hit && !tap.spun, 'no spin from a rear tap');
  assert.ok(tap.hit.after.speed > tap.hit.before.speed, 'pushed on: ' + tap.hit.before.speed.toFixed(2) + ' to ' + tap.hit.after.speed.toFixed(2));
  const swipe = ram({ s: 800, held: false, daxV: 24, v: 30, back: 4, side: 2.4, aim: 3, ticks: 60 * 5 });
  assert.ok(swipe.hit, 'the swipe met him');
  assert.ok(Math.abs(swipe.hit.after.lateral - swipe.hit.before.lateral) > .3, 'turned aside');
  const end = swipe.trace.at(-1);
  assert.ok(end.v > 15 && end.dist < 9, 'drives on: ' + JSON.stringify(end));
});

test('he never drives at a person: he stops short of one standing in his lane and holds still beside one', () => {
  let d = rolling(500, 30);
  const p = route.at(560, targetOffset(560));
  let least = Infinity;
  for (let i = 0; i < 60 * 8; i++) {
    d = stepDax(d, { ...base, people: [{ x: p.x, z: p.z }] }).dax;
    least = Math.min(least, Math.hypot(d.car.x - p.x, d.car.z - p.z));
  }
  // (his centre to the person: half his length and at least 2.5 m of road)
  assert.ok(least > 2.2 + 2.5, 'nearest ' + least.toFixed(2) + ' m');
  assert.ok(Math.hypot(d.car.speed, d.car.lateral) < .5, 'stopped');
  // beside a person he holds still (a person at his door: the player walking up to take the car)
  const side = route.at(d.progress.s, targetOffset(d.progress.s) + 2.2);
  for (let i = 0; i < 60 * 2; i++) d = stepDax(d, { ...base, people: [{ x: side.x, z: side.z }] }).dax;
  assert.equal(d.held, 'person');
  assert.ok(Math.hypot(d.car.speed, d.car.lateral) < .5, 'holds still');
  assert.equal(d.resets, 0, 'the watchdog waits while he is held');
});

test('a person on the sidewalk does not hold him: he starts beside one, and drives past one', () => {
  // (24 cars at the start: a walker 1.5 m past the curb held the outer car of the front row, and the field stood behind it)
  const s0 = 560, half = route.street(s0).width / 2, lane = half - DAX_DRIVE.edge;
  const beside = (s) => { const p = route.at(s, route.street(s).width / 2 + 1.4); return { x: p.x, z: p.z }; };
  const at = route.at(s0, lane);
  let d = rolling(s0, 0);
  d = { ...d, car: { ...d.car, x: at.x, z: at.z, heading: at.heading, speed: 0 }, laneNow: lane };
  const walkers = [beside(s0 + 1), beside(s0 + 25), beside(s0 + 60)];
  assert.ok(Math.hypot(walkers[0].x - d.car.x, walkers[0].z - d.car.z) < DAX_DRIVE.person.hold + 2.2, 'the first one stands beside his car');
  let slowest = Infinity;
  for (let i = 0; i < 60 * 6; i++) {
    d = stepDax(d, { ...base, targetOffset: () => lane, people: walkers }).dax;
    assert.notEqual(d.held, 'person');
    if (i > 60 * 2) slowest = Math.min(slowest, d.car.speed);
  }
  assert.ok(d.progress.s > s0 + 60 && slowest > 10, 'at metre ' + d.progress.s.toFixed(0) + ', slowest ' + slowest.toFixed(1) + ' m/s after two seconds');
  // (pushed onto the sidewalk, half of his car or all of it, with walkers at his door and behind him: he drives off, and back onto the road)
  const walker = (s, d) => { const p = route.at(s, d); return { x: p.x, z: p.z }; };
  for (const past of [.6, 2.2]) {
    const off = half + past, w = route.at(s0, off);
    let f = { ...rolling(s0, 0), laneNow: lane }, back = null;
    f.car = { ...f.car, x: w.x, z: w.z, heading: w.heading, speed: 0 };
    const people = [walker(s0 + .8, off + 1.25), walker(s0 - 3.4, off + .2)];
    for (let i = 0; i < 60 * 5; i++) { f = stepDax(f, { ...base, targetOffset: () => lane, people }).dax; assert.notEqual(f.held, 'person'); if (back === null && Math.abs(f.progress.d ?? route.nearest(f.car.x, f.car.z, s0).d) < half - 1) back = i / 60; }
    assert.ok(back !== null && f.progress.s > s0 + 25, `${past} m past the curb: back on the road after ${back} s, at metre ${f.progress.s.toFixed(0)}`);
  }
  // (a walker ahead of his bumper does hold him there)
  const w = route.at(s0, half + .6);
  let g = { ...rolling(s0, 0), laneNow: lane };
  g.car = { ...g.car, x: w.x, z: w.z, heading: w.heading, speed: 0 };
  for (let i = 0; i < 60 * 2; i++) g = stepDax(g, { ...base, targetOffset: () => lane, people: [walker(s0 + 3.2, half + .9)] }).dax;
  assert.equal(g.held, 'person');
  assert.ok(g.car.speed < .5);
  // (the same person one step onto the road does hold a car that stands there)
  const c = route.at(700, lane), p = route.at(701, half - .3);
  let e = rolling(700, 0);
  e = { ...e, car: { ...e.car, x: c.x, z: c.z, heading: c.heading, speed: 0 }, laneNow: lane };
  for (let i = 0; i < 60 * 2; i++) e = stepDax(e, { ...base, targetOffset: () => lane, people: [{ x: p.x, z: p.z }] }).dax;
  assert.equal(e.held, 'person');
  assert.ok(e.car.speed < .5);
});

/** The player's car standing at route metre s, offset d (heading along the route, or turned by `turn`): its state for Dax's ctx and its circles. */
function standing(s, d, turn = 0) {
  const p = route.at(s, d), heading = p.heading + turn;
  const car = { ...makeCar(p.x, p.z, heading, ground(p.x, p.z)) };
  const player = { s, d, speed: 0, lateral: 0, heading, x: p.x, z: p.z };
  return { player, circles: carCircles(car).map((c) => ({ ...c, person: false })) };
}
const speedOf = (d) => Math.hypot(d.car.speed, d.car.lateral ?? 0);

test('a rival earns one draft even while defending against a nearer car behind', () => {
  const s = 1200, d = rolling(s, 30), lane = targetOffset(s);
  const other = (gap) => ({ ...standing(s + gap, lane).player, speed: 30 });
  const run = (...cars) => stepDax(d, { ...base, player: undefined, cars }).dax.rc.boost;
  assert.equal(run(other(-6)).units, 0);
  const one = run(other(16));
  assert.ok(one.units > 0);
  assert.equal(run(other(-6), other(16), other(23)).units, one.units);
});

test('a blocked rival at the Ferry Building keeps the passing line clear of the F line median', () => {
  const s = 95, d = createDax(route, { s, offset: -5, seed: 3, ground, avoidRailMedian: true });
  d.car.speed = d.prev.speed = 22;
  const { player, circles } = standing(s + 13, -4);
  const { dax } = stepDax(d, { ...base, player, obstacles: circles });
  const leftEdge = -route.street(s).width / 2 + DAX_DRIVE.edge;
  assert.ok(dax.lane >= leftEdge, 'passing line ' + dax.lane + ' m, limit ' + leftEdge + ' m');
});

test('the player\'s car stopped in his lane: he goes round it at speed and never waits behind it', () => {
  const s0 = 1200, { player, circles } = standing(s0, targetOffset(s0));
  let d = rolling(s0 - 120, 30), slowest = Infinity, contact = 0, passedAt = null;
  for (let i = 0; i < 60 * 8 && passedAt === null; i++) {
    d = stepDax(d, { ...base, player, obstacles: circles }).dax;
    if (d.progress.s > s0 - 40) slowest = Math.min(slowest, speedOf(d));
    if (d.car.sinceContact === 0) contact++;
    if (d.progress.best > s0 + 6) passedAt = i / 60;
  }
  assert.ok(passedAt !== null && passedAt < 6, 'past it in ' + passedAt + ' s');
  assert.equal(contact, 0, 'no contact');
  assert.ok(slowest > 15, 'never waits: slowest ' + slowest.toFixed(1) + ' m/s');
  assert.ok(d.tactics.round >= 1);
});

test('a car stopped across the one-lane pinch: he goes round it (onto the kerb where he must), never waits', () => {
  const s0 = 2050, { player, circles } = standing(s0, route.lane(s0), Math.PI / 2);
  let d = rolling(s0 - 60, 20), stopped = 0, contact = 0, walls = 0, passedAt = null;
  for (let i = 0; i < 60 * 12 && passedAt === null; i++) {
    const r = stepDax(d, { ...base, player, obstacles: circles });
    d = r.dax;
    if (speedOf(d) < 1) stopped += dt;
    if (d.car.sinceContact === 0) contact++;
    walls += r.events.filter((e) => e.type === 'wall').length;
    if (d.progress.best > s0 + 6) passedAt = i / 60;
  }
  assert.ok(passedAt !== null && passedAt < 9, 'past it in ' + passedAt + ' s');
  assert.ok(stopped < 1, 'stood still ' + stopped.toFixed(2) + ' s');
  assert.ok(contact < 10, 'barely touched it: ' + contact + ' ticks');
  assert.equal(walls, 0);
  assert.equal(d.resets, 0, 'no reset');
});

test('boxed in (nose to the back of a stopped car, a parked car beside him): he backs up a few metres and goes round', () => {
  const s0 = 1200, lane = targetOffset(s0), { player, circles } = standing(s0, lane);
  // (a parked car beside him on his right: the way round is to his left, and too tight from where he stands)
  const parked = standing(s0 - 5.2, lane + 2.35).circles;
  const start = route.at(s0 - 5.4, lane);
  let d = createDax(route, { s: s0 - 5.4, offset: lane, seed: 3, ground });
  d = { ...d, nextMistake: Infinity };
  let backed = 0, reversed = null, contact = 0, passedAt = null, low = d.progress.s;
  for (let i = 0; i < 60 * 12 && passedAt === null; i++) {
    const r = stepDax(d, { ...base, player, obstacles: [...circles, ...parked] });
    d = r.dax;
    reversed ??= r.events.find((e) => e.type === 'reverse' && e.why === 'boxed') ?? null;
    low = Math.min(low, route.nearest(d.car.x, d.car.z).s);
    if (d.car.sinceContact === 0) contact++;
    if (d.progress.best > s0 + 6) passedAt = i / 60;
  }
  backed = s0 - 5.4 - low;
  assert.ok(reversed, 'he backed up');
  assert.ok(backed > .8 && backed < 6, 'backed up ' + backed.toFixed(2) + ' m');
  assert.ok(passedAt !== null && passedAt < 10, 'round it in ' + passedAt + ' s');
  assert.ok(contact < 6, 'contact ' + contact + ' ticks');
  void start;
});

test('the player close behind and to one side on a straight: he covers that side once, a small move inside his room', () => {
  const s0 = 700, lane = targetOffset(s0), room = route.street(s0).width / 2 - DAX_DRIVE.edge;
  let d = rolling(s0, 34);
  const v = 36, side = lane > 0 ? -2.6 : 2.6;
  let ps = s0 - 9;
  const trace = [];
  for (let i = 0; i < 60 * 4; i++) {
    const near = route.nearest(d.car.x, d.car.z);
    // (the player: a car 9 m behind, 2.6 m to one side, 2 m/s faster at first, then level)
    ps += (i < 60 ? v : speedOf(d)) * dt;
    const p = route.at(ps, lane + side);
    const player = { s: ps, d: lane + side, speed: v, lateral: 0, heading: p.heading, x: p.x, z: p.z };
    d = stepDax(d, { ...base, player }).dax;
    trace.push({ d: near.d, rel: ps - near.s });
  }
  const toward = Math.sign(side), moved = Math.max(...trace.map((t) => (t.d - lane) * toward));
  assert.equal(d.tactics.defend, 1, 'covered once');
  assert.ok(moved > .5 && moved < DAX_DRIVE.race.defend.move + .4, 'moved ' + moved.toFixed(2) + ' m toward the player');
  assert.ok(trace.every((t) => Math.abs(t.d) <= room + .5), 'inside his room');
  // (and never toward a car already alongside: the cover is dropped once the nose is level)
  assert.ok(trace.filter((t) => t.rel > -(2 * 2.2 - .3)).every((t, i, a) => i === 0 || (t.d - a[i - 1].d) * toward < .2), 'no move into a car beside him');
});

/** A car wedged in a corner (PR 194, the first race's first corner): it stands at metre s in his lane and
 * reads `stale` m/s forward, in its body (what his car meets) and in the view the drivers get. */
function wedged(s, stale) {
  const lane = targetOffset(s), p = route.at(s, lane), car = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)), speed: stale };
  const fx = Math.sin(p.heading), fz = -Math.cos(p.heading);
  const body = { key: 'race:juno', mass: CAR.mass, x: p.x, z: p.z, y: car.y, vx: fx * stale, vz: fz * stale, box: { heading: p.heading, hl: CAR.halfLength, hw: CAR.halfWidth }, kind: 'sports', height: 1.25 };
  return { lane, car, circles: carCircles(car).map((c) => ({ ...c, body, dax: true })), view: { key: 'race:juno', s, d: lane, speed: stale, lateral: 0, heading: p.heading, x: p.x, z: p.z } };
}

test('wedged nose to tail with a car that reads 10 m/s but stands still (PR 194): he knows he is stuck from where he is, and backs out within a second', () => {
  // (a car only stops closing on a body: pressed on one that reads 10 m/s, his own speed reads about 9 m/s
  // while neither moves. The stuck rule read that speed, so he sat there until the watchdog put him back, 8 s.)
  const s0 = 1200, w = wedged(s0, 10);
  let d = createDax(route, { s: s0 - 4.6, offset: w.lane, seed: 3, ground });
  d = { ...d, car: { ...d.car, speed: 6 }, prev: { ...d.car }, nextMistake: Infinity };
  let backedAt = null, reset = null, still = 0, longest = 0, readFast = 0;
  for (let i = 0; i < 60 * 4; i++) {
    const r = stepDax(d, { ...base, cars: [w.view], obstacles: w.circles });
    d = r.dax;
    if (backedAt === null && r.events.some((e) => e.type === 'reverse')) backedAt = i / 60;
    reset ??= r.events.find((e) => e.type === 'reset') ?? null;
    const reads = speedOf(d), moved = Math.hypot(d.car.x - d.prev.x, d.car.z - d.prev.z) * 60;
    if (reads > 1 && moved < .3) { still += dt; readFast++; longest = Math.max(longest, still); } else still = 0;
  }
  assert.ok(readFast > 0, 'the wedge happens: his speed reads high while he stands');
  assert.ok(backedAt !== null && backedAt < 1, 'backed out at ' + backedAt + ' s');
  assert.ok(longest < 1.5, 'stood reading speed ' + longest.toFixed(2) + ' s at a time');
  assert.equal(reset, null, 'no put-back');
});

test('a wedged rival is seen standing, not driving on: movedSpeed and carView read where it went, not its speed', () => {
  const w = wedged(1200, 10);
  const d = { car: w.car, prev: { ...w.car } };
  assert.equal(movedSpeed(d, dt), 0);
  const near = route.nearest(w.car.x, w.car.z);
  assert.equal(carView('race:juno', w.car, near, movedSpeed(d, dt)).speed, 0);
  // (a car that moves reads its speed: 10 m/s is 1/6 m a tick)
  const fx = Math.sin(w.car.heading), fz = -Math.cos(w.car.heading);
  const on = { car: w.car, prev: { ...w.car, x: w.car.x - fx * 10 * dt, z: w.car.z - fz * 10 * dt } };
  assert.ok(Math.abs(movedSpeed(on, dt) - 10) < 1e-6);
  assert.ok(Math.abs(carView('race:juno', w.car, near, movedSpeed(on, dt)).speed - 10) < 1e-6);
  // (no last tick yet, as on the grid: his speed)
  assert.equal(movedSpeed({ car: w.car, prev: w.car }, dt), 10);
});

test('the watchdog: driving but getting nowhere (a circle after a spin), he is put back on the course: after watch.onRoad s on the carriageway', () => {
  // (he drives, but his counted metre is 600 m ahead of him, as after a circle in a side street: no progress
  // counts; 300 m he would make up by himself inside the 10 s the carriageway gives him)
  let d = rolling(1100, 12);
  d = { ...d, progress: { ...d.progress, best: 1700 } };
  let reset = null, t = 0;
  for (; t < 14 && !reset; t += dt) {
    const r = stepDax(d, base);
    d = r.dax;
    reset = r.events.find((e) => e.type === 'reset') ?? null;
  }
  assert.ok(reset && reset.why === 'no progress', 'reset by the watchdog');
  // (on the carriageway a car tangled with others gets longer than one lost off the road: watch.onRoad s)
  assert.ok(t > DAX_DRIVE.watch.onRoad - .1 && t < DAX_DRIVE.watch.onRoad + 1, 'after ' + t.toFixed(1) + ' s');
  const near = route.nearest(d.car.x, d.car.z);
  assert.ok(Math.abs(near.s - (1700 + DAX_DRIVE.watch.past)) < 2 && near.dist < 9, 'back on the course just past his counted metre, clear of what held him');
  assert.ok(Math.abs(wrap(route.at(near.s).heading - d.car.heading)) < .2, 'facing the course');
  // held for a person, or stopped behind a car across his lane, the watchdog waits (those tests: no reset)
});

test('the watchdog beside the player (owner, 2026-12-03: the rivals stayed stuck and the race was won by default): he waits watch.holds looks, then is put back in sight', () => {
  let d = rolling(1100, 12);
  // (1,500 m ahead of him: the quick car makes up 600 m by itself while he waits)
  d = { ...d, progress: { ...d.progress, best: 2600 } };
  let reset = null, t = 0;
  const W = DAX_DRIVE.watch;
  for (; t < 40 && !reset; t += dt) {
    // (the player beside him the whole time: within watch.view m)
    const r = stepDax(d, { ...base, viewer: { x: d.car.x + 12, z: d.car.z } });
    d = r.dax;
    reset = r.events.find((e) => e.type === 'reset') ?? null;
  }
  assert.ok(reset && reset.why === 'no progress', 'put back although the player sees it');
  assert.ok(t > W.seconds * (W.holds + 1) - .2 && t < W.onRoad * (W.holds + 1) + 1.5, 'after ' + t.toFixed(1) + ' s: one look held, the next puts him back');
  assert.ok(W.view <= 60, 'only a rival close to the player waits at all');
});

test('the spin tune lets the tyres go and leaves the yaw to the driver model; no race tune is changed', () => {
  assert.equal(SPIN_TUNE.yaw, 0);
  assert.equal(SPIN_TUNE.yawAccel, 0);
  assert.ok(SPIN_TUNE.lateral < RACE_TUNES.riptide.lateral);
  assert.equal(RACE_TUNES.riptide.lateral, 19);
});

test('a big T-bone flips him by the player\'s rule, and after 2 s at rest on his side or roof he is put back on the course (physics pass)', () => {
  let d = rolling(900, 8);
  const fx = Math.sin(d.car.heading), fz = -Math.cos(d.car.heading), rx = -fz, rz = fx;
  // the player's car 9 m to his right, nose at his door, 26 m/s
  let car = { ...makeCar(d.car.x + rx * 9 + fx * 1, d.car.z + rz * 9 + fz * 1, Math.atan2(-rx, rz), ground(d.car.x, d.car.z)), speed: 26 };
  let susp = restingSuspension(wheelSupports(car, () => 0));
  const wheels = ['pavement', 'pavement', 'pavement', 'pavement'], road = { grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels };
  let flipped = false, reset = null, hitAt = -1, closing = 0;
  for (let i = 0; i < 60 * 12 && !reset; i++) {
    const r = stepDax(d, base);
    d = r.dax;
    flipped ||= Boolean(d.susp.tumble);
    reset = r.events.find((e) => e.type === 'reset') ?? null;
    if (hitAt >= 0) continue;
    const contacts = [];
    ({ car, suspension: susp } = stepCarBody({ world, car, input: { throttle: 1, steer: 0, brake: 0, actions: 0 }, obstacles: daxCircles(d, 'race:dax'), contacts, suspension: susp,
      limits: carLimits(car, susp, wheels, 0, { manual: true, tune: RACE_TUNES.taxi }), roadFeel: road, tireHeight: () => 0, dt }));
    for (const k of contacts) if (k.key === 'race:dax') { d = receiveHit(d, k).dax; hitAt = i; closing = Math.max(closing, k.speed); car = { ...car, x: car.x - rx * 30, z: car.z - rz * 30, speed: 0 }; }
  }
  assert.ok(hitAt >= 0 && closing >= 13, 'a hit closing at ' + closing.toFixed(1));
  assert.ok(flipped, 'the hit tumbles him');
  assert.ok(reset, 'put back after the flip');
  assert.equal(reset.why, 'flip');
  assert.ok(!d.susp.tumble && d.resets === 1, 'back on his wheels, on the course');
  assert.ok(Math.hypot(d.car.speed, d.car.lateral) >= 7, 'rolling');
});

test('where the street narrows a car at its side moves in before the walls do, on the brakes when it is late', async () => {
  const { loadRaceCity } = await import('./field-table.mjs');
  const coit = (await loadRaceCity()).courses.find((c) => c.id === 'coit').route; // (Grant Ave: 11 m wide to s 211, then 7.8 m between houses)
  const far = narrowsAhead({ world, route: coit }, { s: 140, d: -6 }, 40), late = narrowsAhead({ world, route: coit }, { s: 200, d: -8 }, 40), mid = narrowsAhead({ world, route: coit }, { s: 195, d: 0 }, 40);
  assert.ok(far.left > -6 && far.right > 0, JSON.stringify(far));
  assert.ok(late.cap < 25 && late.cap < far.cap, JSON.stringify(late));
  assert.equal(mid.cap, Infinity);
});

test('two files into a sharp corner: the third car abreast lets two go first, on a straight nobody does', async () => {
  const { loadRaceCity } = await import('./field-table.mjs');
  const lombard = (await loadRaceCity()).courses.find((c) => c.id === 'lombard').route; // (Bay St turns into Hyde St at s 295)
  const cars = [{ s: 273, d: 3, speed: 15 }, { s: 272, d: 0, speed: 14 }], ctx = { route: lombard, pack: true, cars };
  assert.equal(filesIn(ctx, { s: 270, d: -3 }), 12);
  assert.equal(filesIn({ ...ctx, cars: cars.slice(1) }, { s: 270, d: -3 }), Infinity);
  assert.equal(filesIn({ ...ctx, cars: cars.map((q) => ({ ...q, s: q.s - 150 })) }, { s: 120, d: -3 }), Infinity);
  assert.equal(filesIn({ ...ctx, pack: false }, { s: 270, d: -3 }), Infinity);
});

test('past the line the cars of a big field park two by two, the first furthest, and leave the line free', () => {
  const places = Array.from({ length: 23 }, (_, n) => parkingPlace({ length: 3000 }, 2700, n));
  assert.equal(places[0].s, 2700 + PARKING.most);
  assert.ok(places.every((p, n) => p.s >= 2700 + PARKING.least && (n < 2 || p.s < places[n - 2].s)));
});

test('seven cars put back at one spot stand clear of each other, on the road', async () => {
  const { loadRaceCity } = await import('./field-table.mjs');
  const route = (await loadRaceCity()).courses.find((c) => c.id === 'coit').route, cars = [];
  for (let i = 0; i < 7; i++) { const p = freePlace(route, 1163, () => 0, cars); cars.push({ s: p.s, d: p.off }); }
  assert.deepEqual(cars[0], { s: 1163, d: 0 });
  for (const [i, a] of cars.entries()) {
    assert.ok(Math.abs(a.d) + .95 < route.street(a.s).width / 2, JSON.stringify(a));
    for (const b of cars.slice(i + 1)) assert.ok(Math.abs(a.s - b.s) > 4.6 || Math.abs(a.d - b.d) > 2, JSON.stringify([a, b]));
  }
});

test('past the line a rival goes by the standing player on the side it is on, not across behind his car', () => {
  const me = { s: 100, d: 2.5 }, you = (s, d, speed = 0) => [{ key: 'player', s, d, speed }];
  assert.equal(pastStanding(me, you(125, .4), -3.2, 3.7), 3.7);
  assert.equal(pastStanding({ s: 100, d: -1 }, you(125, .4), 3.2, 3.7), -3.7);
  assert.equal(pastStanding(me, you(125, 2.6), 3.2, 3.7), -3.7, 'no room on this side');
  for (const free of [you(90, 0), you(180, 0), you(125, 0, 20), []]) assert.equal(pastStanding(me, free, -3.2, 3.7), -3.2);
});

test('a wall ahead and a car against his tail: he stops pushing back on it and tries the way ahead (he stood 6 s in the hill race, 2026-12-25)', () => {
  const s0 = 1200, lane = targetOffset(s0), ahead = standing(s0, lane), beside = standing(s0 - 5.2, lane + 2.35), behind = standing(s0 - 10.4, lane);
  let d = { ...createDax(route, { s: s0 - 5.4, offset: lane, seed: 3, ground }), nextMistake: Infinity };
  let pushing = 0, longest = 0;
  for (let i = 0; i < 60 * 6; i++) {
    d = stepDax(d, { ...base, obstacles: [...ahead.circles, ...beside.circles, ...behind.circles] }).dax;
    pushing = d.back && Math.abs(d.car.speed) < .3 && d.car.sinceContact < .1 ? pushing + dt : 0;
    longest = Math.max(longest, pushing);
  }
  assert.ok(longest < DAX_DRIVE.path.reverseMin + .5, 'pushed back on a standing car for ' + longest.toFixed(2) + ' s');
});

test('spun round beside the road, he turns across it and not away from it (Dax was lost behind the houses, 2026-12-25)', () => {
  for (const side of [-1, 1]) {
    // (nose back down the course, turned a little so that the short way round leads off the road)
    const s0 = 1200, half = route.street(s0).width / 2, d0 = createDax(route, { s: s0, offset: side * (half - 1), seed: 3, ground });
    const heading = wrap(d0.car.heading + Math.PI - side * .3);
    let d = { ...d0, car: { ...d0.car, heading }, prev: { ...d0.car, heading }, nextMistake: Infinity, rejoin: 0 }, far = 0, back = null;
    for (let i = 0; i < 60 * 8 && back === null; i++) {
      d = stepDax(d, base).dax;
      const near = route.nearest(d.car.x, d.car.z);
      far = Math.max(far, near.d * side - half);
      if (Math.abs(wrap(d.car.heading - route.at(near.s).heading)) < .4 && near.dist < half) back = i / 60;
    }
    assert.ok(back !== null, `side ${side}: faces the course again`);
    assert.ok(far < 3, `side ${side}: ${far.toFixed(1)} m past the curb`);
  }
});

test('a rival of a big field keeps his boost with a slower car close ahead, and until his nose is round the corner (2026-12-25)', () => {
  const s0 = 1200, lane = targetOffset(s0);
  const fires = (turn, ahead) => {
    const d0 = createDax(route, { s: s0, offset: lane, seed: 3, ground });
    const car = { ...d0.car, speed: 30, heading: d0.car.heading + turn };
    const d = { ...d0, car, prev: car, nextMistake: Infinity, push: Infinity, clock: 10, rc: { ...d0.rc, boost: { ...d0.rc.boost, units: 100 } } };
    const q = ahead && { key: 'race:x', s: s0 + ahead, d: lane, speed: 28, lateral: 0, heading: d0.car.heading, x: 0, z: 0 };
    return stepDax(d, { ...base, pack: true, cars: q ? [q] : [] }).events.some((e) => e.type === 'burst');
  };
  assert.equal(fires(0, 0), true, 'a free street');
  assert.equal(fires(0, 20), false, 'into the back of the next car');
  assert.equal(fires(0, 60), true, 'far enough ahead');
  assert.equal(fires(.6, 0), false, 'still across the street');
});

test('past the line a rival rolls round the cars that stand in his way, with room to turn out', () => {
  const car = (s, d, speed = 0) => ({ key: 'race:a', s, d, speed }), park = { s: 200, lane: 3.2 }, me = { s: 100, d: 3 };
  assert.equal(rollLane(me, [], park, 5), 3.2, 'nobody there: his own place');
  assert.equal(rollLane(me, [car(208, 3.2)], park, 5), 3.2, 'the one parked before him is not in his way');
  const round = rollLane(me, [car(115, 3)], park, 5);
  assert.ok(Math.abs(round - 3) >= 2.35 && Math.abs(round) <= 5, 'round it: ' + round);
  const between = rollLane(me, [car(115, 3), car(118, -4.5)], park, 5);
  assert.ok(Math.abs(between - 3) >= 2.35 && Math.abs(between + 4.5) >= 2.35, 'between the two: ' + between);
  // (he stops far enough behind it to turn out, and goes on round it at a crawl; never into its back)
  assert.equal(rollCap(me, [car(108, 3)], 3), 0, 'no way round: he waits behind it');
  assert.ok(rollCap(me, [car(108, 3)], .5) > 2 && rollCap(me, [car(108, 3)], .5) < 5, 'round it at a crawl');
  assert.equal(rollCap(me, [car(105, 3)], .5), 0, 'nose to tail');
  assert.equal(rollCap(me, [car(108, 0)], 3), Infinity, 'beside his way');
});
test('nose to tail with a standing car past the line a rival backs up, not into the one behind him', () => {
  const route = { at: (s, d = 0) => ({ x: -d, z: s, heading: Math.PI }), nearest: (x, z) => ({ s: z, d: -x, dist: Math.abs(x) }), street: () => ({ width: 11 }), length: 1000 };
  const drive = (behind) => {
    let dax = { ...createDax(route, { s: 100, offset: 0, seed: 3 }), park: { s: 180, lane: 3.2 }, clock: 0 }, back = false;
    for (let i = 0; i < 90; i++) {
      const r = daxDrive(dax, { route, dt: 1 / 60, racing: false, pack: true, finish: 60, cars: [{ key: 'player', s: 104.9, d: 0, speed: 0, lateral: 0, heading: Math.PI }, ...behind], targetOffset: () => 0 });
      dax = r.dax; back ||= r.input.throttle < 0;
    }
    return back;
  };
  assert.equal(drive([]), true);
  assert.equal(drive([{ key: 'race:b', s: 95, d: 0, speed: 0, lateral: 0, heading: Math.PI }]), false);
});
