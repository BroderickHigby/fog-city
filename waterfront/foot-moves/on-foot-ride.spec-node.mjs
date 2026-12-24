// LC_ALL=C node --test waterfront/foot-moves/on-foot-ride.spec-node.mjs
// The walker (waterfront/on-foot.js) on a moving vehicle: carried while it is slow, thrown off when fast.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createOnFoot } from '../on-foot.js';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { makeCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { RIDE } from './moves.mjs';

function setup(t, kind = 'sedan', height = 1.48, hl = 2.15) {
  t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {}, begin() {}, end() {}, add() {} }));
  const v = { x: 0, y: 0, z: 0, heading: 0 };
  const body = () => ({ key: 'v1', kind, height, x: v.x, y: v.y, z: v.z, box: { heading: v.heading, hl, hw: 0.9 } });
  const walking = createOnFoot(new T.Scene(), buildWorld([]), false, () => [], { prepare() {} }, () => 0, () => [{ x: v.x, z: v.z, r: 0.9, body: body() }]);
  // The taxi parked well away.
  const taxi = makeCar(60, 60, 0, 0);
  return { v, walking, taxi };
}
const idle = { throttle: 0, steer: 0, brake: 0, actions: 0 };

test('a walker on a roof is carried by the car, then loses its footing above the slide speed and tumbles to a stop', (t) => {
  const { v, walking, taxi } = setup(t);
  walking.begin({ x: 0, y: 1.48, z: 0.3, heading: 0, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
  for (let i = 0; i < 5; i++) walking.step(idle, taxi);
  assert.equal(walking.move.mount, 'v1');
  assert.ok(walking.aboard);
  // The car pulls away north (heading 0 is -z) at 2 m/s^2.
  let speed = 0, thrownAt = null;
  for (let i = 0; i < 400 && thrownAt === null; i++) {
    speed += 2 * DT;
    v.z -= speed * DT;
    walking.step(idle, taxi);
    if (!walking.move.mount) thrownAt = speed;
    else assert.ok(Math.abs(walking.player.z - (v.z + 0.3)) < 1e-6, 'carried at the same place on the roof');
  }
  assert.ok(thrownAt !== null && thrownAt > RIDE.slideSpeed && thrownAt < RIDE.slideSpeed + 0.1, 'thrown at ' + thrownAt);
  assert.ok(['tumble', 'air'].includes(walking.move.phase));
  // It lands, rolls, gets up and stands, unhurt, on the ground behind the car.
  for (let i = 0; i < 400; i++) { v.z -= speed * DT; walking.step(idle, taxi); }
  assert.equal(walking.move.phase, 'ground');
  assert.equal(walking.player.grounded, true);
  assert.ok(Math.abs(walking.player.y) < 1e-6);
  assert.equal(walking.player.speed, 0);
});

test('a walker on the ground beside a car is blocked by it; a running jump lands on the bonnet', (t) => {
  const { walking, taxi } = setup(t);
  // The car faces north (-z): its front is at z = -2.15. Start 6 m ahead of it, facing it; jump 3.4 m out.
  walking.begin({ x: 0, y: 0, z: -2.15 - 6, heading: Math.PI, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
  const sprint = { throttle: 1, steer: 0, brake: 1, actions: 0 };
  let jumped = false;
  // (a run is 9 m/s: a player who keeps running is over the car and off it a moment later)
  for (let i = 0; i < 160 && walking.move.mount !== 'v1'; i++) {
    const p = walking.player;
    if (!jumped && p.z > -2.15 - 3.4) { walking.jump(); jumped = true; }
    walking.step(jumped && i > 120 ? idle : sprint, taxi);
  }
  assert.equal(walking.move.mount, 'v1');
  assert.ok(walking.player.y > 0.8 && walking.player.y < 1.49, 'on the bonnet or the windscreen at ' + walking.player.y);
});

// (drive notes 2026-11-29, item 9: was "a standing jump does not reach a sedan bonnet"; now Space
// beside a car jumps on in one move, with no grab step: foot-moves/vault.spec-node.mjs)
test('standing beside a sedan bonnet, Space jumps on in one move: no grab step', (t) => {
  const { walking, taxi } = setup(t);
  walking.begin({ x: 0, y: 0, z: -2.15 - 0.4, heading: Math.PI, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
  walking.step({ throttle: 0, steer: 0, brake: 0, actions: 0 }, taxi);
  walking.jump();
  const phases = new Set();
  for (let i = 0; i < 80; i++) { walking.step({ throttle: 0, steer: 0, brake: 0, actions: 0 }, taxi); phases.add(walking.move.phase); }
  assert.ok(phases.has('vault') && !phases.has('hold'), [...phases].join(' '));
  assert.equal(walking.move.mount, 'v1');
  assert.ok(walking.player.y > 0.6 && walking.player.y < 0.9, 'on the bonnet at ' + walking.player.y);
});

test('on foot the player is quick: 9 mph, 20 mph with Shift, and the door walk keeps its own pace', (t) => {
  for (const [input, pace, mps] of [[{ throttle: 1, brake: 0 }, undefined, 4], [{ throttle: 1, brake: 1 }, undefined, 9], [{ throttle: -1, brake: 0 }, undefined, -2.2], [{ throttle: .65, brake: 0 }, 1, 2.275]]) {
    const { walking, taxi } = setup(t);
    walking.begin({ x: 40, y: 0, z: 0, heading: 0, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
    for (let i = 0; i < 90; i++) walking.step({ steer: 0, actions: 0, ...input }, taxi, pace);
    assert.ok(Math.abs(walking.player.speed - mps) < .05, `${JSON.stringify(input)}: ${walking.player.speed} m/s`);
  }
});
