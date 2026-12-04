import test from 'node:test';
import assert from 'node:assert/strict';
import { GAIT, gaitRate, clipGroundSpeed, followGround } from './gait.mjs';

test('the run clip plays at the figure speed over its own ground speed', () => {
  assert.ok(Math.abs(gaitRate(4.3, 2.82) - 4.3 / 2.82) < 1e-9);
  assert.equal(gaitRate(0, 2.82), GAIT.minRate);
  assert.equal(gaitRate(20, 2.82), GAIT.maxRate);
  // (no measure: the crowd run's own speed)
  assert.ok(Math.abs(gaitRate(2.8, undefined) - 1) < 1e-9);
});

test('the ground speed comes from the planted toe, not the swinging one', () => {
  // a 1 s cycle at 3 m/s: the planted (lower) toe moves back (+z) at 3 m/s, the other forward fast
  const toes = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, half = t < 0.5, u = half ? t : t - 0.5;
    const planted = [0.01, -0.75 + 3 * u], swing = [0.15, 0.75 - 3 * u];
    toes.push(half ? [planted, swing] : [swing, planted]);
  }
  assert.ok(Math.abs(clipGroundSpeed(toes, 1) - 3) < 1e-6);
  assert.equal(clipGroundSpeed([], 1), GAIT.runMps);
});

test('the body root climbs a 23 cm curb over a moment and drops off it with gravity', () => {
  const dt = 1 / 60;
  // up: never in one frame, there within 0.2 s
  let s = { y: 0, vy: 0 }, frames = 0;
  while (s.y < 0.23 - 1e-9 && frames < 60) { const n = followGround(s.y, s.vy, 0.23, dt); assert.ok(n.y - s.y <= 0.23 * 0.4 + 1e-9); s = n; frames++; }
  assert.ok(frames > 1 && frames <= 12, `climb took ${frames} frames`);
  // down: a fall, never below the ground, never a jump
  s = { y: 0.23, vy: 0 }; frames = 0;
  while (s.y > 0 && frames < 60) { const n = followGround(s.y, s.vy, 0, dt); assert.ok(n.y >= 0 && n.y <= s.y); s = n; frames++; }
  assert.ok(frames > 3 && frames < 20, `fall took ${frames} frames`);
  // a wall-high step is not climbed over frames: the figure is put on it (it never stands inside it)
  assert.equal(followGround(0, 0, 1, dt).y, 1);
});
