// The riders waiting in the Hyde and Beach turnaround's queue on the drive (core/turnaround-crowd.mjs) against the
// web game's own: turnaround.js's queueRiders and the spots it hands near-crowd.js standingCrowd, made in Node as the
// page makes them (tools/game-turnaround-crowd.mjs): the same riders in the same places and poses, part by part as
// figures.js writes them, at every time; live within 110 m of the queue and held as they stand when the eye goes;
// those far posed less often on the headset; and the drive core lists them as one more park group on the slice's
// ground, the persons within 70 m among the crowd's others, the bundle the app runs alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
// (before anything loads near-crowd.js: its hook widens standingCrowd)
import { gameTurnaroundCrowd } from '../tools/game-turnaround-crowd.mjs';
import { createTurnaroundCrowd, queueRiders, TURNAROUND_CROWD } from '../core/turnaround-crowd.mjs';
import { NEAR_CROWD } from '../core/near-crowd.mjs';
import { PARK_SHAPES } from '../core/park-life.mjs';
import { createBridge } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const TIMES = [0, 3.7, 61.25, 400.5, 1234.567, 3600.01];
const [CX, CZ] = TURNAROUND_CROWD.centre;
const QUEUE = { x: CX, y: 5, z: CZ };
// (a slope, so that each rider's height is their own)
const slope = (x, z) => 2 + 0.01 * (x - CX) - 0.02 * (z - CZ);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test('the queue\'s riders are turnaround.js\'s and standingCrowd\'s: the same riders, places and poses, part by part as figures.js writes them, at every time', async () => {
  const game = await gameTurnaroundCrowd(PARK_SHAPES, slope);
  assert.deepEqual(queueRiders(), game.queueRiders(), 'the queue\'s places');
  const mine = createTurnaroundCrowd({ ground: slope, lazy: false });
  assert.equal(mine.cast.length, game.spots.length);
  assert.equal(mine.cast.length, 29, 'from 10.5 m to the head of the queue, every 1.2 m');
  let compared = 0;
  for (const t of TIMES) {
    const want = game.parts(t);
    mine.step(t, QUEUE);
    const got = mine.parts();
    assert.equal(got.length, want.length);
    for (let i = 0; i < want.length; i++) {
      assert.equal(got[i].length, want[i].length, `${t} s, rider ${i}: the parts`);
      for (let k = 0; k < want[i].length; k++) { assert.deepEqual(got[i][k], want[i][k], `${t} s, rider ${i}, part ${k}`); compared++; }
    }
  }
  assert.ok(compared > 2000, `${compared} parts compared`);
  // (each stands on the turnaround's raised floor, 0.38 m over the ground, in the cast's order)
  mine.cast.forEach((e, i) => assert.equal(e.wy, slope(e.wx, e.wz) + .38, `rider ${i}'s floor`));
  // (the app's list: every one of them in the queue's order, each one's shapes and colours as drawn)
  const group = mine.group();
  assert.equal(group.id, TURNAROUND_CROWD.group);
  assert.equal(group.members.length, 29);
  mine.parts().forEach((p, i) => assert.deepEqual(p.map(([shape, , , , , c]) => [shape, ...c]), group.members[i], `member ${i}'s layout`));
});

test('standing from the start, live within 110 m of the queue, held as they stand when the eye goes, and drawn within the headset\'s reach', () => {
  const mine = createTurnaroundCrowd({ ground: slope, lazy: false });
  const start = mine.parts();
  const at = (d) => ({ x: CX + d, y: 5, z: CZ });
  mine.step(50, at(TURNAROUND_CROWD.drawM + 20));
  assert.equal(mine.group(), null, 'beyond the headset\'s reach: not drawn');
  mine.step(60, at(200));
  assert.ok(mine.group() && !mine.live(), 'drawn; the eye still beyond 110 m');
  assert.ok(same(mine.parts(), start), 'standing as made');
  mine.step(70, at(60));
  assert.ok(mine.live());
  const live = mine.parts();
  assert.ok(!same(live, start), 'live: shifting their weight');
  assert.ok(mine.folks().length > 0, 'those within 70 m are persons the car can reach');
  mine.step(80, at(130));
  assert.ok(!mine.live());
  const left = mine.parts();
  assert.ok(!same(left, live), 'drawn once more as the eye leaves');
  mine.step(500, at(150));
  assert.ok(same(mine.parts(), left), 'then held as they stand');
  assert.deepEqual(mine.folks(), [], 'and nobody the car can knock over');
  // (an eye high over the queue counts its height over 150 m: livingCrowd)
  mine.step(510, { x: CX, y: 270, z: CZ });
  assert.ok(!mine.live(), '120 m over 150 m up: not live');
});

test('on the headset those beyond 70 m are posed every third frame and beyond 110 m every fifth, standing as last posed between; those nearer every frame', () => {
  const exact = createTurnaroundCrowd({ ground: slope, lazy: false }), lazy = createTurnaroundCrowd({ ground: slope });
  const history = [];
  let near = 0, held = 0;
  for (let f = 0; f < 40; f++) {
    // (the eye coming along Beach Street from the east, the queue's head within 70 m and its tail beyond)
    const eye = { x: CX + 105 - f * 1.5, y: 5, z: CZ + 30 }, t = 100 + f / 60;
    exact.step(t, eye); lazy.step(t, eye);
    history.push(exact.parts().map((p) => JSON.stringify(p)));
    const a = exact.parts(), b = lazy.parts();
    for (let i = 0; i < a.length; i++) {
      const [x, , z] = a[i][0][4], d = Math.hypot(x - eye.x, z - eye.z);
      if (d < NEAR_CROWD.folksM - 2) { assert.deepEqual(b[i], a[i], `frame ${f}, ${i} at ${d.toFixed(1)} m`); near++; continue; }
      const back = history.slice(-5).findIndex((h) => h[i] === JSON.stringify(b[i]));
      assert.ok(back >= 0, `frame ${f}, ${i} at ${d.toFixed(1)} m: as posed within the last five frames`);
      if (!same(b[i], a[i])) held++;
    }
  }
  assert.ok(near > 50 && held > 50, `${near} near poses, ${held} held`);
});

test('the drive core lists the queue as a park group on the slice\'s ground, its persons among the crowd\'s others, and the bundle the app runs tells them alike', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const app = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createBridge(sliceText);
  const crowd = module.core.turnaroundCrowd;
  assert.ok(crowd, 'the drive has the queue');
  // (on the turnaround's own ground: the slice's meshGroundHeight)
  crowd.cast.forEach((e, i) => assert.equal(e.wy, meshGroundHeight(module.core.world, e.wx, e.wz) + .38, `rider ${i} on the slice's ground`));
  // (the cab on Beach Street by the turnaround, heading west, stopped)
  const x = CX + 10, z = CZ + 32;
  for (const b of [app, module]) b.core.placeCar({ x, y: b.core.ground(x, z), z, heading: -Math.PI / 2, speed: 0 });
  for (let t = 0; t < 30; t++) {
    app.tick(3, 0, 0, 1, 0, 1, 0); module.tick(3, 0, 0, 1, 0, 1, 0);
    app.events(); module.events();
    assert.equal(app.parkLifeVersion(), module.parkLifeVersion());
    assert.equal(app.parkLife(), module.parkLife(), `tick ${t}: the groups`);
    assert.deepEqual(Array.from(app.parkLifePoses()), Array.from(module.parkLifePoses()), `tick ${t}: the poses`);
  }
  assert.ok(crowd.live(), 'live with the cab by the queue');
  const groups = JSON.parse(module.parkLife()).groups;
  const mine = groups.find((g) => g.id === TURNAROUND_CROWD.group);
  assert.ok(mine && mine.members.length === 29, 'the queue among the park groups');
  // (the persons within 70 m, whom the crowd's tumble may throw: the drift guard pins their place among its others)
  const folks = crowd.folks();
  assert.ok(folks.length > 10, `${folks.length} riders within reach`);
  assert.ok(folks.every((w) => w.id >= NEAR_CROWD.firstId && w.knockable), 'persons the crowd numbers');
});
