// LC_ALL=C node --test waterfront/race/missed-turn.spec-node.mjs
// Race Dax M4 (rest): a rival who runs on past a corner reverses back to it and takes the turn,
// on the real course and the real city, instead of being put back on the course by a reset.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { COURSE, finishMetre } from './course.mjs';
import { FIELD } from './field.mjs';
import { buildCourse } from './courses.mjs';
import { OPENING_COURSE } from '../sticky/opening-course.mjs';
import { createDax, stepDax } from './rival-driver.mjs';
import { missedCorner, stepMissedTurn, MISSED_TURN } from './missed-turn.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { circleBlocked } from '../../src/sim/world.ts';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const finish = finishMetre(route);
const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? COURSE.slot : 2.4);
const ground = (x, z) => roadGround(world, x, z);
const dt = 1 / 60;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const base = { route, world, dt, racing: true, pace: 1, finish, leadS: 0, player: null, people: [], targetOffset, aim: null, obstacles: [], ground };

/** The sharpest corner of the course near metre `s`: { s, turn }. */
function corner(s0) {
  let best = { s: s0, turn: 0 };
  for (let s = s0 - 60; s <= s0 + 60; s += 2) {
    const turn = Math.abs(wrap(route.at(s + 12).heading - route.at(s - 12).heading));
    if (turn > best.turn) best = { s, turn };
  }
  return best;
}
/** Dax run on `over` m straight past the corner at `c.s`, along the street he came by, at `v` m/s. */
function overshot(c, over = 30, v = 9) {
  const before = route.at(c.s - 30, targetOffset(c.s - 30)), h = before.heading;
  const p = route.at(c.s - 6, targetOffset(c.s - 6));
  const x = p.x + Math.sin(h) * over, z = p.z - Math.cos(h) * over;
  const d = createDax(route, { s: c.s - 6, offset: targetOffset(c.s - 6), seed: 9, ground });
  const car = { ...makeCar(x, z, h, ground(x, z)), speed: v };
  return { ...d, car, prev: car, nextMistake: Infinity, progress: { ...d.progress, s: c.s, best: c.s } };
}
function drive(d, seconds, ctx = base) {
  const ev = [], trace = [];
  let minSpeed = Infinity;
  for (let t = 0; t < seconds; t += dt) {
    const r = stepDax(d, ctx);
    d = r.dax;
    for (const e of r.events) ev.push({ ...e, t: +t.toFixed(2) });
    minSpeed = Math.min(minSpeed, d.car.speed);
    if (Math.round(t * 60) % 30 === 0) trace.push({ t: +t.toFixed(1), x: +d.car.x.toFixed(1), z: +d.car.z.toFixed(1), v: +d.car.speed.toFixed(1), s: Math.round(d.progress.best), miss: d.miss?.phase ?? null });
  }
  return { d, ev, types: ev.map((e) => e.type), minSpeed, trace };
}

/** Is the street open straight on past the corner (the way a car runs on when it misses the turn)? */
function openPast(c, over = 30) {
  const h = route.at(c.s - 30).heading, p = route.at(c.s - 6, targetOffset(c.s - 6));
  for (let k = 0; k <= over; k += 2) if (circleBlocked(world, p.x + Math.sin(h) * k, p.z - Math.cos(h) * k, 1.4)) return false;
  return true;
}
// The tight corners of leg 1 (race plan 2.3: 2,638, 2,848, 4,460, 4,678, 4,830) where the street goes
// on straight past the corner (a car can run on there).
const CORNERS = [2638, 2848, 4460, 4678, 4830].map(corner).filter((c) => c.turn > 1.1 && openPast(c));
test('at least two corners of leg 1 have a street straight on past them', () => assert.ok(CORNERS.length >= 2, JSON.stringify(CORNERS)));
for (const c0 of CORNERS) {
  const at = Math.round(c0.s);
  test('a missed turn at metre ' + at + ': he brakes, reverses back to the corner and takes it; no reset', () => {
    const c = c0;
    const d0 = overshot(c);
    assert.ok(!circleBlocked(world, d0.car.x, d0.car.z, 1.2), 'the overshoot stands on open ground');
    const r = drive(d0, 22);
    assert.ok(r.types.includes('missed-turn'), r.types.join() + ' ' + JSON.stringify(r.trace.slice(0, 6)));
    assert.ok(!r.types.includes('reset'), 'no reset: ' + JSON.stringify(r.ev.filter((e) => e.type === 'reset')));
    assert.ok(r.minSpeed < -1, 'he reversed: ' + r.minSpeed.toFixed(2));
    assert.ok(r.types.includes('turned'));
    assert.ok(r.d.progress.best > c.s + 60, 'on past the corner: ' + r.d.progress.best.toFixed(0) + ' ' + JSON.stringify(r.trace.slice(-6)));
  });
}

test('no missed turn on a clean lap of leg 1 (no false alarm)', () => {
  let d = createDax(route, { s: COURSE.start, offset: targetOffset(COURSE.start), seed: 21, ground });
  let missed = 0, t = 0;
  for (; t < 240 && d.progress.best < finish; t += dt) {
    const r = stepDax(d, base);
    d = r.dax;
    missed += r.events.filter((e) => e.type === 'missed-turn').length;
  }
  assert.ok(d.progress.best >= finish, 'finished ' + d.progress.best.toFixed(0));
  assert.equal(missed, 0);
  assert.equal(d.resets, 0);
});

test('the pure rule: on the road or turned into the corner is not a missed turn', () => {
  const c = corner(2638);
  const p = route.at(c.s - 20, 0);
  const on = { ...makeCar(p.x, p.z, p.heading, 0), speed: 8 };
  const half = route.street(c.s).width / 2;
  assert.equal(missedCorner({ route, near: route.nearest(on.x, on.z), car: on, v: 8, halfRoad: half }), null);
  // (a manoeuvre ends once he is back inside the kerb at the corner)
  const q = route.at(c.s - 2, 0);
  const back = { ...makeCar(q.x, q.z, p.heading, 0), speed: -2 };
  const r = stepMissedTurn({ phase: 'reverse', t: 1, s: c.s, leftAt: 9 }, { route, near: route.nearest(q.x, q.z), car: back, v: 2, dt, halfRoad: half });
  assert.equal(r.event, 'turned');
  assert.ok(MISSED_TURN.backSpeed <= 5);
});

test('a rival cutting inside Laguna onto Marina keeps going instead of reversing into the field', () => {
  // Opening race trace at 169.4 s. The trace gives position and speed.
  // Bracket the heading inferred from the two neighbouring samples.
  const course = buildCourse(roads, OPENING_COURSE);
  const { tune, drive: style } = FIELD.find(f => f.id === 'tobias');
  const x = -3387.4, z = -1067.9;
  const near = course.route.nearest(x, z, 4672);
  assert.ok(near.d < -8.7);
  const ctx = { ...base, route: course.route, finish: course.finish, gates: course.gates, pace: course.pace,
    targetOffset: s => course.route.lane(s) - (course.route.street(s).oneway ? COURSE.slot : 2.4) };
  for (const heading of [-.83, -.8, -.74]) {
    const car = { ...makeCar(x, z, heading, ground(x, z)), speed: 12.9 };
    const d = createDax(course.route, { s: near.s, offset: near.d, car, tune, style, ground, seed: 9 });
    const r = drive({ ...d, nextMistake: Infinity }, 4, ctx);
    assert.ok(!r.types.includes('missed-turn'), 'false recovery at ' + heading);
    assert.ok(!r.types.includes('reset'));
    assert.ok(r.minSpeed > 0, 'backed into following traffic at ' + heading);
    assert.ok(r.d.progress.best > 4710, 'failed to clear the turn at ' + heading);
  }
});

test('inside cuts and real overshoots stay distinct for both turn directions across the heading wrap', () => {
  for (const sign of [-1, 1]) {
    const before = sign * (Math.PI - .2), after = -sign * (Math.PI - 1.3);
    // The car is 10 m to one side of the incoming straight, angled
    // away from its centre. Its nearest point is 14 m before the bend.
    const route = { at: s => ({ heading: s < 64 ? before : after,
      x: (Math.min(s, 64) - 50) * Math.sin(before) + Math.max(0, s - 64) * Math.sin(after),
      z: -(Math.min(s, 64) - 50) * Math.cos(before) - Math.max(0, s - 64) * Math.cos(after) }) };
    const check = d => {
      const car = { x: d * Math.cos(before), z: d * Math.sin(before), heading: before + Math.sign(d) * .5, speed: 9 };
      return missedCorner({ route, car, near: { s: 50, dist: Math.abs(d), d }, v: 9, halfRoad: 5.7 });
    };
    assert.equal(check(sign * 10), null);
    assert.equal(check(-sign * 10), 50);
  }
});
