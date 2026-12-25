import test from 'node:test';
import assert from 'node:assert/strict';
import { lineOf } from './runaway-brain.mjs';
import { createBigfoot, BIG, PAY } from './bigfoot-brain.mjs';

const DT = 1 / 60, line = lineOf([[0, 0], [900, 0], [1800, 300], [2600, 300]]);
function drive({ seconds, v = 14, free = true, car = true, blocked, near }) {
  const it = createBigfoot(line), all = [], p = { car, free, speed: v, heading: Math.PI / 2, x: 40, z: 2 };
  let at = 40;
  for (let t = 0; t < seconds; t += DT) {
    if (at < line.length - 5) at += p.speed * DT; else p.speed = 0;
    const q = line.at(at); p.x = q.x - q.dz * 2; p.z = q.z + q.dx * 2; p.heading = Math.atan2(q.dx, -q.dz);
    for (const e of it.step(DT, p, { blocked, near })) all.push({ ...e, t, d: Math.hypot(p.x - it.state.x, p.z - it.state.z) });
    assert.ok([it.state.x, it.state.z, it.state.off].every(Number.isFinite));
  }
  return { it, all, kinds: all.map((e) => e.type) };
}
test('he shows himself to a car that may be played with, and to nobody else', () => {
  assert.deepEqual(drive({ seconds: 40, free: false }).kinds, []);
  assert.deepEqual(drive({ seconds: 40, car: false }).kinds, []);
  assert.equal(drive({ seconds: 10 }).kinds[0], 'peek');
});
test('he is first seen well ahead of the car, then crosses the road and runs beside it', () => {
  const { all } = drive({ seconds: 30 }), peek = all.find((e) => e.type === 'peek');
  assert.ok(peek.d > 55 && peek.d < 95, String(peek.d));
  assert.ok(all.some((e) => e.type === 'cross'));
});
test('a car that keeps up gets its picture, and it pays once for each sighting', () => {
  const { all } = drive({ seconds: 110 }), n = all.filter((e) => e.type === 'photo').length;
  assert.ok(n >= 2 && n <= BIG.rounds, 'pictures: ' + n);
  assert.ok(all.filter((e) => e.type === 'photo').every((e) => e.dollars === PAY.photo));
});
test('the last time he rides on the car, for a few seconds', () => {
  const { all } = drive({ seconds: 110 }), on = all.find((e) => e.type === 'ride'), off = all.find((e) => e.type === 'off');
  assert.ok(on && off && Math.abs(off.t - on.t - BIG.ride) < 0.1, all.map((e) => e.type).join());
});
test('where there is no room he keeps to the road, and he jumps over whoever stands in his way', () => {
  const wall = (x, z) => Math.abs(z) > 10 && x < 900;
  const { it } = drive({ seconds: 25, blocked: wall });
  assert.ok(!wall(it.state.x, it.state.z) || it.state.mode === 'away');
  const { kinds } = drive({ seconds: 40, near: (x, z) => [{ x: 160, z: -8.5, r: 0.4 }, { x: 160, z: 8.5, r: 0.4 }, { x: 175, z: -8.5, r: 0.4 }, { x: 175, z: 8.5, r: 0.4 }] });
  assert.ok(kinds.includes('hop'));
});
