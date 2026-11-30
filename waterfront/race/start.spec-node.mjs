// LC_ALL=C node --test waterfront/race/start.spec-node.mjs
// The "Start race" button (owner, 2026-11-29, item 11): when it shows and what it says, the one-press
// start (no offer card, no second honk), where the race starts, and Dax's arrival on the left.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { COURSE, finishMetre } from './course.mjs';
import { START, startButton, startWhere, arrivalPlan, arrivalAt, carCirclesAt } from './start.mjs';
import { createRaceState, stepRace, startNow, HZ } from './state.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { makeCar } from '../../src/sim/car.ts';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, route } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const finish = finishMetre(route);

test('the button shows whenever the player sits in a car and no race runs, and says what it will do', () => {
  const b = startButton({ inCar: true, driving: true, phase: 'idle', where: 'here' });
  assert.deepEqual([b.shown, b.enabled], [true, true]);
  assert.equal(b.label, 'Start race · T · $1,000');
  assert.equal(startButton({ inCar: true, driving: true, phase: 'idle', where: 'ferry' }).label, 'Start race at the Ferry Building · T');
  // (also while an honked offer is open; not on foot, not in a race, not in the fly-around)
  assert.equal(startButton({ inCar: true, driving: true, phase: 'offered' }).shown, true);
  for (const ctx of [{ inCar: false, driving: true }, { inCar: true, driving: false }, ...['grid', 'countdown', 'racing', 'banner', 'result'].map((phase) => ({ inCar: true, driving: true, phase }))])
    assert.equal(startButton({ phase: 'idle', ...ctx }).shown, false, JSON.stringify(ctx));
  const fare = startButton({ inCar: true, driving: true, phase: 'idle', blocked: 'fare' });
  assert.deepEqual([fare.shown, fare.enabled, fare.label], [true, false, 'Start race · finish your fare first']);
});

test('one press starts the race: straight to the grid, no offer card, no second honk', () => {
  let s = createRaceState();
  const r = startNow(s, null);
  assert.equal(r.state.phase, 'grid');
  assert.ok(r.events.some((e) => e.type === 'accept' && e.by === 'button'));
  assert.ok(!r.events.some((e) => e.type === 'offer'));
  // (blocked: nothing happens)
  assert.equal(startNow(s, 'fare').state.phase, 'idle');
  // the grid waits for Dax's arrival, then the three-honk countdown and Go
  s = r.state;
  for (let i = 0; i < 3 * HZ; i++) s = stepRace(s, { gridReady: false }).state;
  assert.equal(s.phase, 'grid');
  for (let i = 0; i < 2 && s.phase === 'grid'; i++) s = stepRace(s, { gridReady: true }).state;
  assert.equal(s.phase, 'countdown');
});

test('on or near the course the race starts where the player is; far from it, at the Ferry Building', () => {
  const p = route.at(1500, route.lane(1500));
  assert.deepEqual(startWhere(route, makeCar(p.x, p.z, p.heading, 0), finish).where, 'here');
  assert.ok(Math.abs(startWhere(route, makeCar(p.x, p.z, p.heading, 0), finish).s - 1500) < 1);
  // facing the wrong way, too near the finish, far off the course: the Ferry Building
  assert.equal(startWhere(route, makeCar(p.x, p.z, p.heading + Math.PI, 0), finish).where, 'ferry');
  const q = route.at(finish - 100);
  assert.equal(startWhere(route, makeCar(q.x, q.z, q.heading, 0), finish).where, 'ferry');
  assert.equal(startWhere(route, makeCar(p.x + 400, p.z, p.heading, 0), finish).where, 'ferry');
  assert.equal(startWhere(route, makeCar(p.x + 400, p.z, p.heading, 0), finish).s, COURSE.start);
});

const overlap = (a, b) => carCirclesAt(a).some((c) => carCirclesAt(b).some((d) => Math.hypot(c.x - d.x, c.z - d.z) < c.r + d.r));

test('Dax pulls up on the left, level, facing the same way, never through the player, a wall or a car', () => {
  const clear = (x, z, r) => !circleBlocked(world, x, z, r);
  for (const s of [24, 800, 1500, 2700, 3200, 5000]) {
    const p = route.at(s, route.lane(s) + (route.street(s).oneway ? COURSE.slot : 0));
    const player = { x: p.x, z: p.z, heading: p.heading };
    const plan = arrivalPlan(player, clear);
    assert.ok(plan, 'a way in at ' + s);
    const fx = Math.sin(p.heading), fz = -Math.cos(p.heading), rx = -fz, rz = fx;
    const along = (plan.target.x - p.x) * fx + (plan.target.z - p.z) * fz, across = (plan.target.x - p.x) * rx + (plan.target.z - p.z) * rz;
    if (plan.side === 'left') { assert.ok(Math.abs(along) < 1e-9 && Math.abs(across + START.slot) < 1e-9, 'level on the left'); }
    assert.equal(plan.target.heading, p.heading);
    // the whole way in: no overlap with the player's car, nothing solid
    for (let t = 0; t <= plan.seconds + 1e-9; t += 0.05) {
      const q = arrivalAt(plan, t);
      assert.ok(!overlap(q, player), `through the player at ${s}, t ${t.toFixed(2)}`);
      assert.ok(carCirclesAt(q).every((c) => clear(c.x, c.z, c.r)), `through a wall at ${s}`);
    }
    const end = arrivalAt(plan, plan.seconds);
    assert.ok(end.done && end.speed < 1e-9, 'stopped beside the player');
    assert.ok(plan.seconds >= 2 && plan.seconds <= 3);
  }
});

test('with the left blocked he takes the nearest free side: the right, then behind', () => {
  const player = { x: 0, z: 0, heading: 0 };
  // (a wall along x < -1.2: the left of a car facing north (-z) is -x)
  const wallLeft = (x, z, r) => x - r > -1.2;
  const plan = arrivalPlan(player, wallLeft);
  assert.equal(plan.side, 'right');
  assert.ok(plan.target.x > 2 && Math.abs(plan.target.z) < 1e-9);
  // a person standing on the right slot too: behind
  const both = (x, z, r) => wallLeft(x, z, r) && Math.hypot(x - START.slot, z) > r + 0.4;
  assert.equal(arrivalPlan(player, both).side, 'behind');
  assert.equal(arrivalPlan(player, () => false), null);
});
