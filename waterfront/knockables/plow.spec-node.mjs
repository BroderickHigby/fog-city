// What a hit costs the player's car and does to what it hit (issue 592): everything on the street gives way by its
// weight, nothing but a building stops the car dead. LC_ALL=C node --test waterfront/knockables/plow.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, makeCar, stepCar } from '../../src/sim/car.ts';
import { DT, SIM_VERSION } from '../../src/sim/contract.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { createRig, mph, speedOf, startAt } from '../physics-eval/rig.mjs';
import { wallHit } from '../physics-eval/hits.mjs';
import { THROW, kickRock, lying, receiveVehicleImpulse, rockLift, stepRock, streetVehicles, vehicleBody, vehicleCircles } from '../street-vehicles.mjs';
import { createKnocks } from './knocks.mjs';
import { WEIGHTS, weightOf } from './weights.mjs';

const flat = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);
const BRAKED = { throttle: 0, brake: .7, steer: 0, actions: 0 };

/** The player's car at `at` mph into street cars [{ id, x, z, heading, speed }] for `seconds`. */
function into(cars, at, seconds = 4) {
  const rig = createRig({ car: startAt(mph(at)) });
  const others = cars.map(({ id = 'sedan', x = .2, z = -14, heading = 0, speed = 0 }, i) => {
    const model = streetVehicles.find((m) => m.id === id);
    return { id: 'other' + i, model, state: { ...makeCar(x, z, heading, 0), speed: mph(speed) }, from: { x, z }, high: 0, hit: false };
  });
  let least = 1, tumbled = false, before = null;
  for (let t = 0; t < seconds * 60; t++) {
    for (const o of others) o.body = vehicleBody(o);
    const contacts = [], was = speedOf(rig.car);
    rig.step({}, { obstacles: others.flatMap((o) => vehicleCircles(o).map((c) => ({ ...c, body: o.body }))), contacts });
    tumbled ||= Boolean(rig.suspension.tumble);
    for (const o of others) {
      for (const k of contacts) if (k.key === o.id) {
        if (!o.hit) { o.hit = true; before ??= { v: was, t }; }
        const c = receiveVehicleImpulse(o, k);
        o.rock = kickRock(o.rock, o.state, c, o.model.dimensions);
        o.state = c;
      }
      o.rock = stepRock(o.rock, DT);
      if (o.hit || o.state.speed) o.state = stepCar(flat, o.state, o.hit ? BRAKED : { throttle: .1, brake: 0, steer: 0, actions: 0 }, [], 1, [], o.model.dimensions, SIM_VERSION);
      o.high = Math.max(o.high, rockLift(o.rock));
    }
    if (before && t - before.t < 30) least = Math.min(least, speedOf(rig.car) / before.v);
  }
  return { lost: 1 - least, tumbled, others: others.map((o) => ({ ...o, moved: Math.hypot(o.state.x - o.from.x, o.state.z - o.from.z), turned: Math.abs(o.state.heading - 0), roof: lying(o.rock) })) };
}

test('a car that is hit gives way: at 40 mph the player keeps two thirds of the speed or more, from any side, and never turns over', () => {
  for (const { id } of streetVehicles) for (const heading of [0, Math.PI / 2, Math.PI]) for (const x of [-.7, .1, .9]) {
    const r = into([{ id, heading, x }], 40), what = `${id} turned ${heading.toFixed(1)}, ${x} m off: `;
    assert.ok(r.others[0].hit, what + 'missed');
    assert.ok(r.lost <= .35 + 1e-9, what + `lost ${(r.lost * 100).toFixed(0)}%`);
    assert.ok(!r.tumbled, what + 'the player turned over');
    assert.ok(r.others[0].moved > 3, what + `it moved ${r.others[0].moved.toFixed(1)} m`);
  }
});

test('the harder the hit, the more it does: pushed at 20 mph, off its wheels at 40, over at 75', () => {
  const at = (v) => into([{ id: 'sedan' }], v).others[0];
  const slow = at(20), mid = at(40), fast = at(75);
  assert.ok(slow.moved > 2 && slow.high === 0 && !slow.rock?.air, 'at 20 mph it stays on the ground');
  assert.ok(mid.high > .1 && mid.high < 1.2 && !mid.roof, `at 40 mph it hops ${mid.high.toFixed(2)} m and lands on its wheels`);
  assert.ok(fast.high > 1.2, `at 75 mph it goes over, ${fast.high.toFixed(2)} m`);
  assert.ok(slow.moved < mid.moved && mid.moved < fast.moved);
});

test('a thrown car ends still, on its wheels or on its roof, and lies on the road, not in it', () => {
  for (const dv of [12, 18, 20, 26, 29, 45]) for (const side of [-1, 1]) {
    const before = { heading: 0, speed: 0, lateral: 0 };
    let rock = kickRock(null, before, { heading: 0, speed: dv * .8, lateral: side * dv * .6 }, { halfWidth: .9, bodyHeight: 1.5 }), last = null, n = 0;
    while (rock && !rock.air?.still && n++ < 900) {
      const s = Math.sin(rock.roll), c = Math.cos(rock.roll), y = rockLift(rock);
      const lowest = Math.min(...[[-.9, 0], [.9, 0], [-.9, 1.5], [.9, 1.5]].map(([a, b]) => y + a * s + b * c));
      assert.ok(lowest > -1e-9, `${dv} m/s: a corner ${lowest} m in the road`);
      last = rock; rock = stepRock(rock, DT);
    }
    assert.ok(n < 600, `${dv} m/s: still after ${n / 60} s`);
    const over = dv > THROW.half && dv <= THROW.whole;
    assert.equal(lying(rock), over, `${dv} m/s`);
    if (over) assert.ok(Math.abs(rockLift(rock) - 1.5) < .02, 'the roof is on the road');
    else assert.ok(!rock && Math.abs(Math.cos(last.roll) - 1) < .001);
  }
});

test('three cars at once and a row of them: the player still goes on', () => {
  const three = into([{ x: -1.1, z: -14 }, { x: 1.1, z: -14 }, { x: 0, z: -19.5 }], 60);
  assert.ok(three.others.every((o) => o.hit) && !three.tumbled);
  assert.ok(three.lost < .75, `lost ${(three.lost * 100).toFixed(0)}%`);
});

/** The player's car at `at` mph into one street object. */
function knock(kind, at) {
  const knocks = createKnocks(), [w, , d] = weightOf(kind).size;
  knocks.add({ near: () => [{ key: 'it', kind, x: .3, y: 0, z: -14, yaw: w > d ? 0 : Math.PI / 2 }] });
  const rig = createRig({ car: startAt(mph(at)), knocks });
  let least = 1, before = null, tumbled = false, climbed = 0;
  for (let t = 0; t < 240; t++) {
    const was = speedOf(rig.car); rig.step({});
    if (before === null && knocks.knocked('it')) before = { v: was, t };
    if (before && t - before.t < 20) least = Math.min(least, speedOf(rig.car) / before.v);
    tumbled ||= Boolean(rig.suspension.tumble); climbed = Math.max(climbed, rig.car.y);
  }
  const p = knocks.pose('it');
  return { lost: 1 - least, tumbled, climbed, moved: p ? Math.hypot(p.x - .3, p.z + 14) : 0 };
}

test('street things: a light one costs a tenth at most, none stops the car, throws it up or turns it over', () => {
  for (const [kind, { kg }] of Object.entries(WEIGHTS)) {
    if (kind.startsWith('spill-') || kind === 'coffee-truck') continue;
    const slow = knock(kind, 20), r = knock(kind, 40), what = `${kind} (${kg} kg): `;
    assert.ok(slow.moved > .4, what + `moved ${slow.moved.toFixed(1)} m at 20 mph`);
    assert.ok(r.lost <= (kg <= 100 ? .1 : kg <= 450 ? .35 : .5), what + `lost ${(r.lost * 100).toFixed(0)}%`);
    for (const x of [slow, r]) assert.ok(!x.tumbled && x.climbed < .05, what + 'the car is not thrown up');
  }
});

test('a building still stops the car', () => {
  for (const v of [30, 70]) assert.ok(wallHit('street', v).kept < .3);
  assert.ok(CAR.mass > 0);
});
