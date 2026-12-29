import test from 'node:test';
import assert from 'node:assert/strict';
import { createHillFeel, HILL_M } from './hill-feel.mjs';

// a car driving north (heading 0: −Z) at `v` m/s for `s` seconds at 60 frames a second, pitch from `pitchAt(metres)`
function ride(feel, { from = 0, metres, v = 8, pitchAt, heading = 0, back = false }) {
  const dt = 1 / 60, out = [];
  for (let d = from; d <= from + metres; d += v * dt) {
    const sgn = back ? -1 : 1;
    out.push({ d, g: feel.step({ x: Math.sin(heading) * d * sgn, z: -Math.cos(heading) * d * sgn, heading, pitch: Math.atan(pitchAt(d)) }) });
  }
  return out;
}

test('a steady 10 % climb is felt as 10 %', () => {
  const f = createHillFeel();
  const r = ride(f, { metres: 120, pitchAt: () => 0.1 });
  assert.ok(Math.abs(r.at(-1).g - 0.1) < 1e-3);
});

test('kerb and seam spikes of a frame or two hardly move the felt grade', () => {
  const f = createHillFeel();
  ride(f, { metres: 100, pitchAt: () => 0.12 });
  // every 7 m a 0.3 m bump: the pitch flips to +40 % then −40 % (clamped to ±30 %)
  const r = ride(f, { from: 100, metres: 100, pitchAt: (d) => (d % 7 < 0.3 ? 0.4 : d % 7 < 0.6 ? -0.4 : 0.12) });
  for (const { g } of r) assert.ok(Math.abs(g - 0.12) < 0.02, `felt ${g}`);
});

test('a level junction on a steep block dips the feel only partly, and it climbs back', () => {
  const f = createHillFeel();
  ride(f, { metres: 100, pitchAt: () => 0.15 });
  const r = ride(f, { from: 100, metres: 120, pitchAt: (d) => (d > 100 && d < 115 ? 0 : 0.15) });
  const low = Math.min(...r.map((x) => x.g));
  assert.ok(low > 0.06, `lowest ${low}`);
  assert.ok(r.at(-1).g > 0.145);
});

test('stopped on a hill, the hill stays', () => {
  const f = createHillFeel();
  ride(f, { metres: 80, pitchAt: () => 0.1 });
  for (let i = 0; i < 600; i++) f.step({ x: 0, z: -80, heading: 0, pitch: Math.atan(0.02) }); // (braking dive)
  assert.ok(Math.abs(f.grade - 0.1) < 0.01);
});

test('rolling backwards down the climb is a descent', () => {
  const f = createHillFeel();
  const r = ride(f, { metres: 80, pitchAt: () => 0.08, back: true });
  assert.ok(r.at(-1).g < -0.07);
});

test('a jump (respawn) starts afresh', () => {
  const f = createHillFeel();
  ride(f, { metres: 80, pitchAt: () => 0.15 });
  assert.ok(Math.abs(f.step({ x: 500, z: 500, heading: 0, pitch: 0 })) < 1e-9);
});

test('it catches up over the road ridden, not the time', () => {
  const slow = createHillFeel(), fast = createHillFeel();
  ride(slow, { metres: 1, pitchAt: () => 0 }); ride(fast, { metres: 1, pitchAt: () => 0 });
  const a = ride(slow, { from: 1, metres: HILL_M, v: 2, pitchAt: () => 0.1 }).at(-1).g;
  const b = ride(fast, { from: 1, metres: HILL_M, v: 12, pitchAt: () => 0.1 }).at(-1).g;
  assert.ok(Math.abs(a - b) < 0.003 && a > 0.06 && a < 0.07, `${a} ${b}`);
});
