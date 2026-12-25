// The walker (waterfront/on-foot.js) who runs into a wall at an angle goes on along it: a wall is not sticky.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { PACE, createOnFoot } from '../on-foot.js';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { makeCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';

// A long wall, its face at x = 5; the walker comes from the west.
const wall = { id: 'wall', baseY: -1, topY: 8, footprint: [[5, -200], [9, -200], [9, 200], [5, 200]] };
const taxi = makeCar(-60, 60, 0, 0);
function walkerAt(t, x, degrees) {
  t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {}, begin() {}, end() {}, add() {} }));
  const walking = createOnFoot(new T.Scene(), buildWorld([{ buildings: [wall] }]), false, () => [], { prepare() {} }, () => 0);
  walking.begin({ x, y: 0, z: 100, heading: degrees * Math.PI / 180, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
  return walking;
}
const run = { throttle: 1, steer: 0, brake: 0, actions: 0 };

for (const [name, input, pace] of [['run', run, PACE.run], ['sprint', { ...run, brake: 1 }, PACE.sprint]]) test(`a player at a ${name} slides along a wall by the angle he meets it at`, (t) => {
  for (const degrees of [20, 45, 60, 75]) { // (0 is along the wall, 90 straight at it)
    const walking = walkerAt(t, 3, degrees);
    for (let k = 0; k < 120; k++) walking.step(input, taxi);
    const z = walking.player.z, want = pace * Math.cos(degrees * Math.PI / 180);
    for (let k = 0; k < 60; k++) walking.step(input, taxi);
    const got = (z - walking.player.z) / (60 * DT);
    assert.ok(walking.player.x < 5, 'in front of the wall');
    assert.ok(got > want * .85 && got < want * 1.05, `${degrees} degrees: ${got.toFixed(2)} m/s, not ${want.toFixed(2)}`);
    assert.ok(Math.abs(walking.player.speed - got) < .5, 'the legs go at the speed he makes');
  }
});

test('straight at a wall he stands, and off it he is not thrown', (t) => {
  const walking = walkerAt(t, 3, 90);
  for (let k = 0; k < 120; k++) walking.step(run, taxi);
  assert.ok(walking.player.speed < .5, String(walking.player.speed));
  walking.player.heading = -Math.PI / 2;
  let most = 0, before = walking.player.speed;
  for (let k = 0; k < 30; k++) { walking.step(run, taxi); most = Math.max(most, walking.player.speed - before); before = walking.player.speed; }
  assert.ok(most < (PACE.push + 11) * DT, `a jerk of ${most}`);
  walking.step({ ...run, throttle: 0 }, taxi);
  for (let k = 0; k < 60; k++) walking.step({ ...run, throttle: 0 }, taxi);
  assert.ok(walking.player.speed === 0);
});
