import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { Group, Vector3 } from 'three';
import { makeCar, sampleGround } from '../src/sim/car.ts';
import { roadGround } from './crossings/streets.mjs';
import { CURB_BASE_LIFT } from './curbs.mjs';
import { createBodyFilter, drivingPose, wheelTravel } from './driving-pose.mjs';
import { advanceCab, DT } from './journey.mjs';
import { streetXZ } from './soma-streets/grade.mjs';
import { pointInPolygon } from './south-waterfront/plan.mjs';
import { FERRY } from './south-waterfront/sites.mjs';
import { boardingPose, parkedCarState, restingSuspension, stepCurb, SUPPORT_SPAN, wheelSupports } from './suspension.mjs';
import { fleetDrawLift, placeVehicle, vehiclePose } from './vehicle-ground.mjs';
import { prepareWorld } from './world.mjs';

function ferrySurface() {
  const read = f => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
  const { world } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
  const basin = FERRY.decks.find(d => d.id === 'ferry-south-basin');
  const deckAt = (x, z) => pointInPolygon(x, z, basin.polygon) ? 3.28 : null;
  const ground = (x, z) => roadGround(world, x, z);
  const surface = { deckAt, ground, plane: c => sampleGround(world, c.x, c.z, c.heading, c.y) };
  const contact = (x, z) => Math.max(0, deckAt(x, z) - ground(x, z) - CURB_BASE_LIFT);
  return { world, surface, contact };
}

test('the south plaza supports a level car and boarding even across the wheel support limit', () => {
  const { surface, contact } = ferrySurface();
  const x = 87.5, z = 116.5, car = makeCar(x, z, Math.PI / 2, surface.ground(x, z));
  const s = restingSuspension(wheelSupports(car, contact));
  assert.ok(Math.abs(Math.max(...s.wheels) - Math.min(...s.wheels) - SUPPORT_SPAN) < 1e-8);
  const frame = drivingPose(car, car, s, s, 1, surface);
  const pose = vehiclePose(frame.car, frame.suspension, surface, .205);
  assert.equal(pose.y, 3.28);
  assert.deepEqual(pose.springs.wheels, [0, 0, 0, 0]);
  assert.equal(boardingPose(car, s, surface.ground, surface.deckAt).y, 3.28);
  s.wheels[0] += .02;
  assert.ok(Math.abs(vehiclePose(car, s, surface).springs.wheels[0] - .02) < 1e-8);
});

test('Ferry south plaza: the taxi and fleet stand on the concrete before and after the first tick', () => {
  const { world, surface, contact } = ferrySurface();
  const { ground } = surface;
  const x = 73.96707752394687, z = 111.33158455268058;
  let c = makeCar(x, z, .95, ground(x, z)), s = restingSuspension(wheelSupports(c, contact));
  assert.ok(c.y < 2.6 && s.offset > .5);
  assert.equal(vehiclePose(c, null, surface).y, 3.28, 'unsprung street car');
  const filter = createBodyFilter(), chassis = new Group(), body = new Group();
  chassis.add(body);
  for (let tick = 0; tick <= 120; ++tick) {
    const frame = drivingPose(c, c, s, s, 1, surface);
    const filtered = filter.apply(frame.car, frame.suspension, DT);
    for (const lift of [.205, fleetDrawLift(c.x, c.z)]) {
      const pose = placeVehicle(chassis, body, frame.car, filtered, surface, lift);
      chassis.updateMatrixWorld();
      // Wheel hubs in cab-cross-open.glb and the same travel limits as vehicle.js.
      for (let i = 0; i < 4; ++i) {
        const hub = new Vector3(i % 2 ? .8 : -.8, .34, i < 2 ? -1.35 : 1.35);
        const arch = hub.clone().applyMatrix4(body.matrix).y;
        hub.y += wheelTravel(hub.y + pose.wheels[i], arch, body.matrix.elements[5]);
        hub.applyMatrix4(body.matrixWorld);
        assert.ok(Math.abs(hub.y - .34 - 3.28) < .01, 'tire ' + i + ' at tick ' + tick);
      }
    }
    const before = c;
    c = advanceCab(world, c, { throttle: 0, brake: .78, steer: 0, actions: 0 });
    ({ car: c, suspension: s } = stepCurb(c, s, contact, DT, before));
  }
});

test('street vehicles use the local grade immediately and the lowered Third Street crossing', () => {
  const c = makeCar(10, 10, 0, 2);
  const surface = { deckAt: () => null, plane: () => ({ h: 2, slopeF: .12, slopeR: -.05 }) };
  const root = new Group();
  placeVehicle(root, null, c, null, surface);
  assert.equal(root.position.y, 2.155);
  assert.equal(root.rotation.x, Math.atan(.12));
  assert.equal(root.rotation.z, Math.atan(-.05));
  assert.ok(Math.abs(fleetDrawLift(...streetXZ(0, 0)) - .025) < 1e-8);
  assert.equal(c.pitch, 0, 'simulation state stays untouched');
});

test('a parked car already on a pier stays at its height, a sprung car keeps its live motion', () => {
  const top = 3, surface = { deckAt: () => top, ground: () => 2 };
  assert.equal(vehiclePose(makeCar(2, 3, .5, top), null, surface).y, top);
  const s = restingSuspension(Array(4).fill(1 - CURB_BASE_LIFT));
  s.roll = .08; s.pitch = -.02; s.offset += .03;
  const pose = vehiclePose(makeCar(2, 3, .5, 2), s, surface);
  assert.equal(pose.y, top);
  assert.ok(Math.abs(pose.springs.offset - .03) < 1e-8);
  assert.equal(pose.springs.roll, .08);
  assert.equal(pose.springs.pitch, -.02);
  assert.equal(s.wheels[0], 1 - CURB_BASE_LIFT);
});

test('leaving a car on Pier 3 keeps a confirmed high deck and rejects the same deck overhead', () => {
  const car = makeCar(-129.43375, -273.70677, .94, 0), top = 3.46;
  const surface = { deckAt: () => top, ground: () => 0, plane: () => ({ h: 0, slopeF: 0, slopeR: 0 }) };
  const springs = restingSuspension(wheelSupports(car, () => top - CURB_BASE_LIFT));
  const left = parkedCarState(car, springs, surface.ground, surface.deckAt);
  assert.equal(left.y, top);
  assert.equal(vehiclePose(left, null, surface).y, top);
  assert.equal(parkedCarState(car, restingSuspension(), surface.ground, surface.deckAt).y, 0);
  assert.equal(parkedCarState(car, springs, surface.ground, x => x < car.x ? top : null).y, 0);
});

test('the flat plaza cancels signed forecourt travel under the deck only', () => {
  const c = { ...makeCar(0, 0, 0, 3.16), pitch: .004 };
  const apron = (x, z) => z < 0 ? -.205 : null;
  const surface = { deckAt: () => 3.28, ground: () => 3.16, apron };
  const s = restingSuspension(wheelSupports(c, (x, z) => apron(x, z) ?? 0));
  assert.deepEqual(s.wheels, [-.205, -.205, 0, 0]);
  const pose = vehiclePose(c, s, surface);
  assert.equal(pose.y, 3.28);
  assert.deepEqual(pose.springs.wheels, [0, 0, 0, 0]);
  assert.equal(pose.springs.pitch, 0);
  for (const deckAt of [() => null, x => x < 0 ? null : 3.28, x => 3.28 + .02 * x]) {
    const crossing = vehiclePose(c, s, { ...surface, deckAt });
    assert.equal(crossing.springs, s);
  }
});

test('a partial deck, ramp or overhead does not reset the suspension, airborne and tumbling cars skip probes', () => {
  const c = { ...makeCar(0, 0, 0, 2), pitch: .04, roll: .02 }, s = restingSuspension();
  const base = vehiclePose(c, s);
  for (const deckAt of [(x) => x > .5 ? null : 2.2, x => 2.2 + x * .05, () => 6])
    assert.deepEqual(vehiclePose(c, s, { deckAt, ground: () => 2 }), base);
  assert.equal(vehiclePose(c, null, { deckAt: () => 6 }).y, base.y, 'traffic beneath an overpass');
  const absent = { deckAt: () => assert.fail('unexpected deck probe') };
  assert.deepEqual(vehiclePose({ ...c, grounded: false }, s, absent), base);
  assert.equal(vehiclePose(c, { ...s, tumble: true }, absent).y, base.y);
});
