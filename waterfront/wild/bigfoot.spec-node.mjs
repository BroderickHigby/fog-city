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
test('he never stands in a wall, wherever it is, and a mission sends him away in the middle of the road', () => {
  const hut = (x, z) => Math.abs(z) > 6 && Math.floor(x / 9) % 3 === 0;
  const it = createBigfoot(line);
  let inside = 0;
  for (let i = 0, x = 60; i < 60 * 60; i++) { x += 14 * DT; const p = { x, z: 0, y: 0, heading: Math.PI / 2, speed: 14, car: true, free: true }; it.step(DT, p, { blocked: hut }); if (it.state.mode !== 'away' && hut(it.state.x, it.state.z)) inside++; }
  assert.equal(inside, 0);
  const b = createBigfoot(line), p = { x: 100, z: 0, y: 0, heading: Math.PI / 2, speed: 14, car: true, free: true };
  for (let i = 0; i < 60 * 30 && b.state.mode !== 'cross'; i++) { p.x += 14 * DT; b.step(DT, p); }
  assert.equal(b.state.mode, 'cross');
  p.free = false; b.step(DT, p);
  assert.equal(b.state.mode, 'vanish');
});
test('he does not stand in front of a wall for ever: after seven seconds he goes back into the trees', () => {
  const b = createBigfoot(lineOf([[0, 0], [0, -900]]), { seed: 3 }); let crossed = 0;
  for (let t = 0; t < 40; t += 1 / 30) { b.step(1 / 30, { x: 0, z: -100, heading: 0, speed: 0, car: true, free: true }, { blocked: () => b.state.mode === 'cross' }); if (b.state.mode === 'cross') crossed += 1 / 30; if (crossed && b.state.mode !== 'cross') break; }
  assert.ok(crossed > 0 && crossed < 7.5, 'crossing for ' + crossed);
  assert.equal(b.state.mode, 'vanish');
});

test('his call is low and warm, never a high wail (the old howl scared people)', async () => {
  const { VOICES, samplesOf } = await import('./sounds.mjs');
  assert.equal(VOICES['big-howl'], undefined);
  const a = samplesOf('big-hoot', 22050);
  // the share of its sound above about 560 Hz: the old sliding howl had 0.245 of it
  let low = 0, high = 0, all = 0;
  for (const v of a) { low += (v - low) * 0.16; high += (v - low) ** 2; all += v * v; }
  assert.ok(high / all < 0.1, 'high share ' + (high / all).toFixed(3));
  const src = (await import('node:fs')).readFileSync(new URL('./bigfoot.js', import.meta.url), 'utf8');
  for (const [, rate] of src.matchAll(/'big-hoot',[^)]*rate: ([\d.]+)/g)) assert.ok(Number(rate) <= 1.1, 'played sped up at ' + rate);
});
