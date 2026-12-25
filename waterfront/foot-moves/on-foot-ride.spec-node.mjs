// LC_ALL=C node --test waterfront/foot-moves/on-foot-ride.spec-node.mjs
// The walker (waterfront/on-foot.js) on a moving vehicle: carried while it is slow, thrown off when fast.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { PACE, createOnFoot } from '../on-foot.js';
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

test('on foot forward runs at once with no key and Shift is a full sprint; he stands again in a step or two', (t) => {
  const go = (input, ticks, pace) => { const { walking, taxi } = setup(t);
    walking.begin({ x: 40, y: 0, z: 0, heading: 0, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
    for (let i = 0; i < ticks; i++) walking.step({ steer: 0, actions: 0, brake: 0, ...input }, taxi, pace);
    return { walking, taxi, mps: walking.player.speed }; };
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < .05, `${what}: ${a} m/s`);
  near(go({ throttle: 1 }, 24).mps, PACE.run, 'a run after 0.4 s');
  near(go({ throttle: 1 }, 90).mps, PACE.run, 'and it stays a run');
  near(go({ throttle: 1, brake: 1 }, 30).mps, PACE.sprint, 'Shift, the full sprint in half a second');
  assert.ok(PACE.sprint >= PACE.run * 1.5);
  near(go({ throttle: .4 }, 90).mps, PACE.run * .4, 'a stick pushed part of the way walks');
  near(go({ throttle: -1 }, 90).mps, -PACE.back, 'backward');
  near(go({ throttle: .65 }, 90, 1).mps, 2.275, 'the walk to the door keeps its own pace');
  const s = go({ throttle: 1 }, 90), z = s.walking.player.z;
  for (let i = 0; i < 30; i++) s.walking.step({ steer: 0, actions: 0, brake: 0, throttle: 0 }, s.taxi);
  assert.equal(s.walking.player.speed, 0); assert.ok(z - s.walking.player.z < 2.6, `${z - s.walking.player.z} m to stop`);
});

test('what is drawn on foot moves by the same amount on every screen: between two ticks, never on the last one', (t) => {
  const { walking, taxi } = setup(t);
  walking.begin({ x: 40, y: 0, z: 0, heading: 0, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
  const tick = () => { walking.tick(); walking.step({ steer: 0, actions: 0, brake: 1, throttle: 1 }, taxi); };
  for (let i = 0; i < 90; i++) tick();
  // A 144 Hz screen: some frames have a tick, some have none.
  let left = 0, before = null; const moved = [];
  for (let f = 0; f < 144; f++) { left += 60 / 144; if (left >= 1) { left -= 1; tick(); } const { z } = walking.drawn(left); if (before !== null) moved.push(before - z); before = z; }
  const even = PACE.sprint / 144;
  for (const m of moved) assert.ok(Math.abs(m - even) < even * .02, `${m} m in a frame, not ${even}`);
});

test('a sprint goes up and down stairs at full speed, on the ground, and the drawn body does not jerk', (t) => {
  // Sutro Baths' own steps (17.5 cm in 32.5 cm, sixteen a flight, 1.6 m landings), a front porch and a steep stair street.
  for (const [tread, riser, count, landing] of [[.325, .175, 16, 1.6], [.38, .163, 10, 9], [.29, .18, 24, 1.2]]) {
    const run = tread * count + landing, height = (d) => { if (d < 0) return 0; const f = Math.min(4, Math.floor(d / run)), at = d - f * run; return (f * count + (f === 4 ? 0 : Math.min(count, Math.floor(at / tread) + 1))) * riser; };
    for (const way of [1, -1]) {
      t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {}, begin() {}, end() {}, add() {} }));
      const total = run * 4, floor = (x, z) => height(way > 0 ? -z - 14 : total + z + 14), walking = createOnFoot(new T.Scene(), buildWorld([]), false, () => [], { prepare() {} }, floor);
      const taxi = makeCar(60, 60, 0, 0); walking.begin({ x: 40, y: floor(40, 0), z: 0, heading: 0, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
      const ys = [], what = `${tread} by ${riser} m, ${way > 0 ? 'up' : 'down'}`; let slow = 0, ticks = 0, air = 0;
      for (let i = 0; i < 900 && -walking.player.z < 14 + total; i++) {
        walking.tick(); walking.step({ steer: 0, actions: 0, brake: 1, throttle: 1 }, taxi);
        if (-walking.player.z > 13) { ticks++; if (walking.player.speed < PACE.sprint * .9) slow++; if (!walking.player.grounded) air++; ys.push(walking.drawn(1).y); }
      }
      assert.ok(-walking.player.z >= 14 + total, `${what}: stopped after ${-walking.player.z - 14} m`);
      assert.equal(slow, 0, `${what}: slow for ${slow} of ${ticks} ticks`); assert.equal(air, 0, `${what}: ${air} ticks in the air`);
      const jerk = Math.max(...ys.slice(2).map((y, i) => Math.abs(y - 2 * ys[i + 1] + ys[i])));
      assert.ok(jerk < .02, `${what}: ${jerk} m of jerk in a tick`);
    }
  }
});

// The owner, 2026-12-25, with a controller: "I got stuck" (hanging on a parked car with both arms up: only the jump button let go).
test('a run into a parked car or van takes no hold of it, and every push of the stick frees hands that hold one', (t) => {
  for (const [kind, height, hl] of [['sedan', 1.48, 2.15], ['van', 2.1, 2.6]]) {
    const { walking, taxi } = setup(t, kind, height, hl), push = { throttle: 1, steer: 0, brake: 0, actions: 0 };
    walking.begin({ x: -6, y: 0, z: .4, heading: Math.PI / 2, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
    for (let i = 0; i < 240; i++) { walking.step({ ...push, brake: i % 2 }, taxi); assert.notEqual(walking.move.phase, 'hold', `${kind}: he hangs on it at tick ${i}`); }
    for (const [way, input] of Object.entries({ back: { throttle: -1 }, ahead: { throttle: 1 }, left: { steer: -1 }, right: { steer: 1 } })) {
      walking.begin({ x: -1.4, y: 0, z: .4, heading: Math.PI / 2, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });
      walking.step(idle, taxi); walking.grab();
      for (let i = 0; i < 40; i++) walking.step(idle, taxi);
      assert.equal(walking.move.phase, 'hold', `${kind}: the grab button takes hold`);
      let n = 0; for (; n < 60 && walking.move.phase === 'hold'; n++) walking.step({ ...idle, ...input }, taxi);
      assert.ok(n < 12, `${kind}: ${way} does not free him`);
      for (let i = 0; i < 90; i++) walking.step({ ...idle, throttle: -1 }, taxi);
      assert.ok(walking.move.phase === 'ground' && Math.hypot(walking.player.x + 1.4, walking.player.z - .4) > 1, `${kind}: he walks away after ${way}`);
    }
  }
});
