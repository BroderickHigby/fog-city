// LC_ALL=C node --test waterfront/foot-moves/vault.spec-node.mjs
// Jump on (drive notes 2026-11-29, item 9): on foot beside a car or a streetcar, Space plays one
// vault onto its top (bonnet, roof or boot, the nearest) from any side; the prompt says
// "Space · Jump on" and names no grab key; Space again, or walking off, comes down; a moving
// vehicle is taken by its nearest edge (a hold), and riding on a moving car keeps working.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createOnFoot } from '../on-foot.js';
import { PlayerBodies } from '../../src/render/player-body.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { CAR, makeCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { VAULT, movePrompt, topSpots, vaultTarget, vaultTime, vehicleTop, profileAt, poseFor } from './moves.mjs';

const KINDS = {
  sedan: { kind: 'sedan', height: 1.48, hl: 2.4, hw: 0.9 },
  // (the taxi is the player's own car: createOnFoot adds it as 'taxi' with the sim's box)
  taxi: { kind: 'taxi', height: CAR.bodyHeight, hl: CAR.halfLength, hw: CAR.halfWidth },
  streetcar: { kind: 'streetcar', height: 3.07, hl: 7.685, hw: 1.37 },
  sports: { kind: 'sports', height: 1.235, hl: 2.26, hw: 0.97 },
};

/** A walker and one vehicle at the origin facing north (-z); `speed` m/s north if moving. */
function setup(t, name) {
  t.mock.method(PlayerBodies, 'load', async () => ({ group: new T.Group(), setSupportHeight() {}, begin() {}, end() {}, add() {} }));
  const k = KINDS[name];
  const v = { x: 0, y: 0, z: 0, heading: 0 };
  const body = () => ({ key: 'v1', kind: k.kind, height: k.height, x: v.x, y: v.y, z: v.z, box: { heading: v.heading, hl: k.hl, hw: k.hw } });
  const vehicles = name === 'taxi' ? () => [] : () => [{ x: v.x, z: v.z, r: k.hw, body: body() }];
  const walking = createOnFoot(new T.Scene(), buildWorld([]), false, () => [], { prepare() {} }, () => 0, vehicles);
  const taxi = name === 'taxi' ? makeCar(0, 0, 0, 0) : makeCar(60, 60, 0, 0);
  const key = name === 'taxi' ? 'taxi' : 'v1';
  return { v, k, walking, taxi, key };
}
const idle = { throttle: 0, steer: 0, brake: 0, actions: 0 };
/** The walker 0.45 m outside the vehicle's side `side` (front, rear, left, right), facing it. */
function besideAt(k, side) {
  const out = 0.45 + 0.35;
  if (side === 'front') return { x: 0.2, z: -k.hl - out, heading: Math.PI };
  if (side === 'rear') return { x: -0.2, z: k.hl + out, heading: 0 };
  if (side === 'left') return { x: -k.hw - out, z: 0.1, heading: Math.PI / 2 };
  return { x: k.hw + out, z: -0.1, heading: -Math.PI / 2 };
}
const foot = (p) => ({ ...p, y: 0, speed: 0, sprint: false, vy: 0, grounded: true, dodge: null });

for (const name of ['sedan', 'taxi', 'streetcar']) {
  for (const side of ['front', 'rear', 'left', 'right']) {
    test(`${name}, from the ${side}: "Space · Jump on", one vault, standing on its top`, (t) => {
      const { k, walking, taxi, key } = setup(t, name);
      walking.begin(foot(besideAt(k, side)));
      walking.step(idle, taxi);
      const prompt = walking.prompt();
      assert.equal(prompt.jump, 'Space · Jump on');
      assert.equal(prompt.grab, '', 'no grab key in the prompt');
      walking.jump();
      const top = vehicleTop(k.kind, k.hl, k.hw, k.height);
      let phases = new Set(), ticks = 0, maxY = 0;
      for (; ticks < 120 && !(walking.move.phase === 'ground' && walking.move.mount); ticks++) {
        walking.step(idle, taxi);
        phases.add(walking.move.phase);
        maxY = Math.max(maxY, walking.player.y);
      }
      assert.ok(phases.has('vault'), 'a vault: ' + [...phases]);
      assert.equal(walking.move.mount, key, 'standing on the vehicle');
      const p = walking.player, h = profileAt(top, top.hl - (-p.z));
      assert.ok(Math.abs(p.y - h) < 0.02 && p.y >= VAULT.low, `on its top at ${p.y.toFixed(2)} m (top ${h.toFixed(2)})`);
      // (in one move: the vault and its landing take at most 1.4 s)
      assert.ok(ticks * DT < 1.4, 'took ' + (ticks * DT).toFixed(2) + ' s');
      // the feet never went through the top's edge: the hips clear it
      assert.ok(maxY >= h - .01);
      const part = walking.move.part;
      if (name === 'sedan') assert.equal(part, side === 'front' ? 'bonnet' : side === 'rear' ? 'boot' : 'roof');
      if (name === 'taxi') assert.ok(['bonnet', 'boot'].includes(part), 'the open taxi: bonnet or boot, ' + part);
      if (name === 'streetcar') assert.equal(part, 'roof');
      assert.equal(walking.prompt().jump, 'Space · Jump down');
    });
  }
}

test('Space on top jumps down; walking off the edge comes down too', (t) => {
  const { k, walking, taxi } = setup(t, 'sedan');
  walking.begin(foot(besideAt(k, 'left')));
  walking.step(idle, taxi); walking.jump();
  for (let i = 0; i < 90; i++) walking.step(idle, taxi);
  assert.equal(walking.move.mount, 'v1');
  walking.jump();
  for (let i = 0; i < 160; i++) walking.step({ throttle: i < 40 ? 1 : 0, steer: 0, brake: 0, actions: 0 }, taxi);
  assert.equal(walking.move.mount, null);
  assert.ok(walking.player.y < 0.01, 'down at ' + walking.player.y);
  // up again from the left, then walk on across the roof and off its far side
  walking.begin(foot(besideAt(k, 'left')));
  walking.step(idle, taxi); walking.jump();
  for (let i = 0; i < 90; i++) walking.step(idle, taxi);
  assert.equal(walking.move.mount, 'v1');
  for (let i = 0; i < 200; i++) walking.step({ throttle: 1, steer: 0, brake: 0, actions: 0 }, taxi);
  assert.ok(walking.player.y < 0.01 && walking.move.mount === null, 'walked off');
});

test('riding on a moving car keeps working after a vault: carried, then thrown off above the slide speed', (t) => {
  const { v, k, walking, taxi } = setup(t, 'sedan');
  walking.begin(foot(besideAt(k, 'right')));
  walking.step(idle, taxi); walking.jump();
  for (let i = 0; i < 90; i++) walking.step(idle, taxi);
  assert.equal(walking.move.mount, 'v1');
  let speed = 0, off = null;
  for (let i = 0; i < 400 && off === null; i++) { speed += 2 * DT; v.z -= speed * DT; walking.step(idle, taxi); if (!walking.move.mount) off = speed; }
  assert.ok(off > 6 && off < 7, 'thrown at ' + off);
});

test('a moving vehicle is taken by its nearest edge (a hold rides with it); Space lets go or climbs', (t) => {
  const { v, walking, taxi } = setup(t, 'streetcar');
  // (the car moving north at 4 m/s; the walker at its rear end, its grab bar in reach)
  walking.begin(foot({ x: 0.3, z: 7.685 + 3, heading: 0 }));
  for (let i = 0; i < 6; i++) { v.z -= 4 * DT; walking.step(idle, taxi); }
  walking.begin(foot({ x: 0.3, z: v.z + 7.685 + 0.6, heading: 0 }));
  v.z -= 4 * DT; walking.step(idle, taxi);
  walking.jump();
  for (let i = 0; i < 3; i++) { v.z -= 4 * DT; walking.step(idle, taxi); }
  assert.equal(walking.move.phase, 'hold');
  assert.equal(walking.move.hold.label, 'grab bar');
  assert.deepEqual(walking.prompt(), { jump: 'Space · Let go', grab: '' });
  const z0 = walking.player.z;
  for (let i = 0; i < 60; i++) { v.z -= 4 * DT; walking.step(idle, taxi); }
  assert.ok(z0 - walking.player.z > 3.5, 'rides with it');
  walking.jump();
  for (let i = 0; i < 90; i++) { v.z -= 4 * DT; walking.step(idle, taxi); }
  assert.equal(walking.move.hold, null, 'let go');
});

test('the prompt names no grab key; a hold says what Space does', () => {
  assert.deepEqual(movePrompt({ phase: 'ground', vault: { key: 'v1' } }), { jump: 'Space · Jump on', grab: '' });
  assert.deepEqual(movePrompt({ phase: 'hold', canClimb: true }), { jump: 'Space · Climb up', grab: '' });
  assert.deepEqual(movePrompt({ phase: 'hold', canClimb: false }), { jump: 'Space · Let go', grab: '' });
  assert.deepEqual(movePrompt({ phase: 'vault' }), { jump: '', grab: '' });
  assert.ok(poseFor({ phase: 'vault', t: 0.3, dur: 0.6 }, {}).freeze);
});

test('tops: a sedan offers bonnet, roof and boot; the open taxi and Spider bonnet and boot; a streetcar its roof', () => {
  const parts = (k) => topSpots(vehicleTop(k.kind, k.hl, k.hw, k.height)).map((z) => z.part);
  assert.deepEqual([...new Set(parts(KINDS.sedan))], ['bonnet', 'roof', 'boot']);
  assert.deepEqual([...new Set(parts(KINDS.taxi))], ['bonnet', 'boot']);
  assert.deepEqual([...new Set(parts(KINDS.sports))], ['bonnet', 'boot']);
  assert.deepEqual([...new Set(parts(KINDS.streetcar))], ['roof']);
  // out of reach: nothing; a vault onto a streetcar roof takes longer than onto a bonnet
  const sedan = { key: 'v1', top: vehicleTop('sedan', 2.4, .9, 1.48), pose: { x: 0, y: 0, z: 0, heading: 0 }, speed: 0 };
  assert.equal(vaultTarget([sedan], 3, 0, 0), null);
  assert.ok(vaultTime(3.07) > vaultTime(0.86));
});
