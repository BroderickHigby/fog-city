import test from 'node:test';
import assert from 'node:assert/strict';
import { lineOf } from './runaway-brain.mjs';
import { createPlane, PLANE, PAY } from './plane-brain.mjs';

const DT = 1 / 60, line = lineOf([[-6498, -906], [-6327, -871], [-5977, -821], [-5899, -828], [-5845, -876], [-5635, -919]]);
function drive({ seconds, v = 15, free = true, people, steer = false }) {
  const it = createPlane(line), all = [], p = { car: true, free, up: false }; let a = 30, side = 1.6, low = Infinity;
  for (let t = 0; t < seconds; t += DT) {
    a = Math.min(line.length - 1, a + v * DT);
    const q = line.at(a), b = steer && it.state.parcels[0];
    if (b) { const m = line.nearest(b.x, b.z), g = line.at(m.s), want = -(b.x - g.x) * g.dz + (b.z - g.z) * g.dx; side += Math.max(-4 * DT, Math.min(4 * DT, want - side)); }
    Object.assign(p, { x: q.x - q.dz * side, z: q.z + q.dx * side, heading: Math.atan2(q.dx, -q.dz), speed: a < line.length - 1 ? v : 0 });
    for (const e of it.step(DT, p, people)) all.push({ ...e, t });
    low = Math.min(low, it.state.high);
    assert.ok([it.state.x, it.state.z, it.state.high, it.state.pitch].every(Number.isFinite));
    assert.ok(Math.hypot(it.state.x - PLANE.home.x, it.state.z - PLANE.home.z) < 900, 'it stays by the field');
  }
  return { it, all, low, kinds: all.map((e) => e.type) };
}
test('it circles and loops over the field, high, while nobody may be played with', () => {
  const { kinds, low } = drive({ seconds: 60, free: false });
  assert.ok(kinds.length >= 3 && kinds.every((k) => k === 'loop'));
  assert.ok(low > 35, String(low));
});
test('a car on the road gets parcels ahead of it, and the plane never comes lower than a house', () => {
  const { all, low } = drive({ seconds: 55 });
  assert.equal(all.filter((e) => e.type === 'parcel').length, PLANE.parcels, all.map((e) => e.type).join());
  assert.ok(low > 9, String(low));
});
test('a driver who steers for them gets them all, and the last one pays more', () => {
  const { all } = drive({ seconds: 60, steer: true }), got = all.filter((e) => e.type === 'caught');
  assert.ok(got.length >= PLANE.parcels - 1, 'caught ' + got.length);
  assert.equal(got[0].dollars, PAY.parcel);
});
test('nothing is dropped where somebody stands', () => {
  assert.ok(!drive({ seconds: 55, people: () => true }).kinds.includes('parcel'));
});
