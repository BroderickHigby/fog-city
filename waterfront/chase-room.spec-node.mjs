import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { createChase } from './chase.js';
import { boomRoom, carsAmong, insideCar } from './chase-room.mjs';
import { meshGroundHeight } from '../src/sim/world.ts';
import { flatWorld, profileWorld } from './physics-eval/rig.mjs';

// The player's car stands at the origin and faces north (-z); a car `gap` m behind its rear bumper faces the same way.
const HALF = 2.3;
const behind = (kind, gap, over = {}) => {
  const [hl, hw, height] = { sedan: [2.3, .92, 1.48], suv: [2.4, .98, 1.77], truck: [3.6, 1.2, 2.9] }[kind];
  return { key: kind, x: 0, y: 0, z: HALF + gap + hl, height, box: { heading: 0, hl, hw }, ...over };
};
const FOSCHIA = { boom: .9, rise: .7, aim: 1 }, TAXI = { boom: 1, rise: 1, aim: 1.43 };
const player = (over = {}) => ({ x: 0, y: 0, z: 0, heading: 0, speed: 0, ...over });

/** The camera behind the player's car after `seconds`, with these cars round it. Keeps the camera for a next look. */
function look(rig, cars, seconds = 1.5, shot = null) {
  const camera = shot?.camera ?? new T.PerspectiveCamera(56, 16 / 9, .1, 400), chase = shot?.chase ?? createChase(camera, flatWorld);
  Object.assign(chase.rig, rig);
  chase.cars = cars;
  for (let i = 0; i < seconds * 60; i++) chase(player(), 1 / 60, !shot && i === 0);
  return { camera, chase, x: camera.position.x, y: camera.position.y, z: camera.position.z };
}

test('a car close behind never hides the view: the camera stands in front of it or over its hood', () => {
  for (const [name, rig] of [['the Foschia', FOSCHIA], ['the taxi', TAXI]]) for (const kind of ['sedan', 'suv', 'truck']) for (const gap of [.8, 1.5, 2.5, 4]) {
    const car = behind(kind, gap), at = look(rig, [car]), what = `${name}, a ${kind} ${gap} m behind`;
    assert.ok(!insideCar([car], at.x, at.y, at.z + .02), `${what}: the camera is in it (${at.z.toFixed(2)} m back, ${at.y.toFixed(2)} m up)`);
    // (and nothing of it lies between the camera and the player's car)
    for (let k = 0; k < 1; k += .05) assert.ok(!insideCar([car], 0, at.y, HALF + (at.z - HALF) * k), `${what}: it stands between the camera and the player's car`);
    assert.ok(at.z > 2, `${what}: the camera is ${at.z.toFixed(2)} m back`);
  }
});

test('a rival on the bumper does not push the camera into the rockets on the rear deck', () => {
  for (const kind of ['sedan', 'suv', 'truck']) for (const gap of [0, .15, .3, .5]) {
    const at = look(FOSCHIA, [behind(kind, gap)]), what = `a ${kind} ${gap} m behind: the camera is ${at.z.toFixed(2)} m back and ${at.y.toFixed(2)} m up`;
    // (the rocket pod, waterfront/race/rockets/view.js: 1 to 2 m back, its top at 1.25 m)
    assert.ok(at.z > 2.5 || at.y > 1.75, what);
    assert.ok(at.y < 2.6, what);
  }
});

test('a rival on the bumper does not hide the view at speed either: the camera does not trail behind that car', () => {
  for (const mps of [12, 22, 27, 40]) for (const gap of [.6, 1.5, 3]) for (const kind of ['sedan', 'suv']) {
    const camera = new T.PerspectiveCamera(56, 16 / 9, .1, 400), chase = createChase(camera, flatWorld), what = `${mps} m/s, a ${kind} ${gap} m behind`;
    Object.assign(chase.rig, FOSCHIA);
    let worst = Infinity;
    for (let i = 0; i < 240; i++) {
      // (both drive north; the rival comes up in the first second and stays there)
      const z = -mps * i / 60, now = Math.max(gap, 9 - i * .15), car = behind(kind, now, { z: z + HALF + now + 2.3 });
      chase.cars = [car];
      chase(player({ z, speed: mps }), 1 / 60, i === 0);
      if (i < 90) continue;
      const back = camera.position.z - z;
      for (let k = 0; k < 1; k += .05) if (insideCar([car], 0, camera.position.y, z + HALF + (back - HALF) * k)) assert.fail(`${what}: it stands between the camera (${back.toFixed(1)} m back) and the player's car`);
      worst = Math.min(worst, back);
    }
    assert.ok(worst > 2, `${what}: the camera is ${worst.toFixed(2)} m back`);
  }
});

test('in a chase the camera stands high behind: over the cars on the bumper, with the roof of the player\'s car in view, from a stop to 60 mph', () => {
  for (const mps of [0, 12, 22, 27]) for (const kind of ['sedan', 'suv']) for (const gap of [0, .5, 1.5, 4]) for (const aspect of [16 / 9, 844 / 390, 390 / 844]) {
    const camera = new T.PerspectiveCamera(56, aspect, .1, 400), chase = createChase(camera, flatWorld), what = `${mps} m/s, a ${kind} ${gap} m behind, ${aspect.toFixed(2)}`;
    Object.assign(chase.rig, FOSCHIA);
    chase.high = 1;
    for (let i = 0; i < 240; i++) {
      const z = -mps * i / 60, car = behind(kind, gap, { z: z + HALF + gap + 2.3 });
      chase.cars = [car];
      chase(player({ z, speed: mps }), 1 / 60, i === 0);
      if (i < 90) continue;
      const { x, y } = camera.position, back = camera.position.z - z;
      assert.ok(back > 7.8 && y > 2.9, `${what}: ${back.toFixed(1)} m back, ${y.toFixed(1)} m up`);
      assert.ok(!insideCar([car], x, y, z + back), what + ': it stands in that car');
      for (let k = .05; k < 1; k += .05) assert.ok(!insideCar([{ ...car, height: car.height - .25 }], 0, 1.2 + (y - 1.2) * k, z + back * k), what + ': that car hides the roof');
    }
  }
});

test('in a chase a truck on the bumper, or a car that flies past, still brings the camera in', () => {
  const high = (cars) => {
    const camera = new T.PerspectiveCamera(56, 16 / 9, .1, 400), chase = createChase(camera, flatWorld);
    Object.assign(chase.rig, FOSCHIA); chase.high = 1; chase.cars = cars;
    for (let i = 0; i < 120; i++) chase(player(), 1 / 60, i === 0);
    return camera.position;
  };
  const free = high([]).z;
  assert.ok(Math.abs(free - 10) < .1, `${free.toFixed(2)} m`);
  for (const [what, car] of [['a truck', behind('truck', .5)], ['a car in the air', behind('sedan', 2.6, { y: 1.9 })]]) {
    const at = high([car]);
    assert.ok(at.z < 5 && !insideCar([car], at.x, at.y, at.z), `${what}: ${at.z.toFixed(2)} m back, ${at.y.toFixed(2)} m up`);
  }
  assert.ok(Math.abs(high([behind('suv', .5)]).z - free) < .1, 'a car on the road does not');
});

test('in a chase down a steep street the camera stays over the cars that come down behind', () => {
  // (one in seven, the player goes down it: the road behind is 1.1 m higher where the camera stands)
  const slope = profileWorld((z) => z / 7, { from: -200, to: 200 }), camera = new T.PerspectiveCamera(56, 16 / 9, .1, 400), chase = createChase(camera, slope);
  Object.assign(chase.rig, FOSCHIA); chase.high = 1;
  const z = 0, y = meshGroundHeight(slope, 0, z);
  for (const gap of [.5, 2, 4]) {
    const car = behind('suv', gap); car.y = meshGroundHeight(slope, 0, car.z);
    chase.cars = [car];
    for (let i = 0; i < 180; i++) chase(player({ y }), 1 / 60, i === 0);
    const at = camera.position;
    assert.ok(at.z > 7.8 && at.y - meshGroundHeight(slope, 0, at.z) > 2.8, `${gap} m: ${at.z.toFixed(1)} m back, ${(at.y - meshGroundHeight(slope, 0, at.z)).toFixed(2)} m over the road`);
    assert.ok(!insideCar([car], at.x, at.y, at.z), 'not in it');
  }
});

test('the camera goes back when the car behind has gone, and does not move for a car that is not in its way', () => {
  const free = look(FOSCHIA, []);
  for (const car of [behind('truck', 4.5), behind('truck', .5, { x: 3.4 }), { ...behind('truck', .5), y: -6 }]) {
    const at = look(FOSCHIA, [car]);
    assert.ok(Math.abs(at.z - free.z) < 1e-6 && Math.abs(at.y - free.y) < 1e-6, `moved for ${JSON.stringify(car)}`);
  }
  const near = look(FOSCHIA, [behind('truck', 1)]);
  assert.ok(near.z < free.z - 1, `${near.z.toFixed(2)} of ${free.z.toFixed(2)} m`);
  const soon = look(FOSCHIA, [], .25, near).z;
  assert.ok(soon > near.z + .2 && soon < free.z - .5, `out at an even speed: ${soon.toFixed(2)} m after a quarter of a second`);
  assert.ok(Math.abs(look(FOSCHIA, [], 2, near).z - free.z) < .02);
});

test('a car that drives up behind and stops pushes the camera in without a jump', () => {
  let shot = look(FOSCHIA, []), last = shot.z, most = 0;
  for (let i = 0; i <= 180; i++) {
    const t = Math.min(1, i / 120), gap = 12 - 11 * (2 * t - t * t); // (from 11 m/s to a stop 1 m behind)
    shot = look(FOSCHIA, [behind('truck', gap)], 1 / 60, shot);
    most = Math.max(most, Math.abs(shot.z - last));
    last = shot.z;
  }
  assert.ok(most < .12, `${most.toFixed(3)} m in one frame`);
  assert.ok(!insideCar([behind('truck', 1)], shot.x, shot.y, shot.z + .02));
});

test('only what is a car, a van, a truck or a streetcar with a place and a height counts, each once', () => {
  const van = behind('truck', 2), bin = { key: 'bin', x: 0, z: 4, breakSpeed: 3 }, low = { ...behind('sedan', 2), key: 'cart', height: .8 };
  const circles = [{ x: 0, z: 5, r: 1, body: van }, { x: 0, z: 6, r: 1, body: van }, { x: 0, z: 4, r: .3, body: bin }, { x: 0, z: 4, r: .3, person: true }, { x: 0, z: 5, r: .5, body: low }];
  assert.deepEqual(carsAmong(circles), [van]);
  assert.equal(boomRoom([], () => assert.fail('no car, no look'), 5), Infinity);
});

test('the view from the side on a rider who gets out is not taken beside a parked car, and not until that rider is done', () => {
  const hint = { yaw: -1.15, pitch: .095, subject: [.83, .9, .78] }; // (boarding/index.js VAULT_CAMERA: the camera stands right of the car, a little behind)
  const curb = behind('suv', -3, { x: 2.3 });
  const { chase } = look(FOSCHIA, []);
  assert.equal(chase.beside(player(), null), null);
  assert.equal(chase.beside(player(), hint), hint, 'nothing in the way');
  chase.cars = [curb];
  assert.equal(chase.beside(player(), hint), null, 'an SUV at the curb');
  chase.cars = [];
  assert.equal(chase.beside(player(), hint), null, 'the view does not jump to the side half way');
  chase.beside(player(), null);
  assert.equal(chase.beside(player(), hint), hint, 'the next rider');
});

test('a player who looks round from beside a parked car looks over the roofs, not from inside a door', () => {
  const camera = new T.PerspectiveCamera(56, 16 / 9, .1, 400), chase = createChase(camera, flatWorld);
  Object.assign(chase.rig, FOSCHIA);
  chase.cars = [behind('sedan', -4.6, { x: 2.1 })];
  for (let i = 0; i < 120; i++) chase(player(), 1 / 60, i === 0, 0, { yaw: -1.5, pitch: 0 });
  const { x, y, z } = camera.position;
  assert.ok(x > .5 && x < 1.4, `it comes in to ${x.toFixed(2)} m`);
  assert.ok(y > 1.6, `over the Foschia's roof (1.2 m): ${y.toFixed(2)} m`);
  assert.ok(!insideCar(chase.cars, x - .02, y, z));
});
