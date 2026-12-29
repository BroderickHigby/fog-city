import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhale, WHALE, PAY } from './whale-brain.mjs';

const DT = 1 / 60;
function drive({ seconds, v = 0, at = 250, free = true, car = true, people }) {
  const it = createWhale(), all = [], p = { car, free, up: false };
  for (let t = 0, a = at; t < seconds; t += DT) {
    const sp = typeof v === 'function' ? v(t, it.state) : v; a = Math.min(it.line.length - 5, a + sp * DT);
    const q = it.line.at(a), o = it.out(a, -18); Object.assign(p, { x: o.x, z: o.z, heading: Math.atan2(q.dx, -q.dz), speed: a < it.line.length - 5 ? sp : 0 });
    for (const e of it.step(DT, p, people)) all.push({ ...e, t, d: Math.hypot(p.x - it.state.x, p.z - it.state.z) });
    assert.ok([it.state.x, it.state.z, it.state.y, it.state.pitch].every(Number.isFinite));
    // never on land: beyond the wall by its own width
    const n = it.line.nearest(it.state.x, it.state.z), w = it.line.at(n.s), side = -(it.state.x - w.x) * w.dz + (it.state.z - w.z) * w.dx;
    if (n.s > 1 && n.s < it.line.length - 1) assert.ok(side > 14, 'in the water: ' + side.toFixed(1) + ' ' + it.state.mode);
  }
  return { it, all, kinds: all.map((e) => e.type) };
}
test('it jumps under the bridge for anybody, and wets nobody then', () => {
  const { all, kinds } = drive({ seconds: 60, free: false });
  assert.ok(all.filter((e) => e.type === 'leap').length >= 3 && all[0].t < 5);
  assert.ok(!kinds.includes('kick') && !kinds.includes('rise'));
});
test('a car on the seawall gets its jumps, each with a warning, and the wave lifts it', () => {
  const { all, kinds } = drive({ seconds: 90 }), rises = all.filter((e) => e.type === 'rise'), surf = all.filter((e) => e.type === 'surf');
  assert.equal(rises.length, WHALE.rounds);
  assert.equal(surf.length, WHALE.rounds, kinds.join());
  assert.ok(surf.every((e, i) => e.t - rises[i].t > 3), 'time to see it coming');
  assert.ok(kinds.includes('bye') && surf.every((e) => e.dollars === PAY.ride));
});
test('floor it when the shape shows and the wave comes too late: that pays too', () => {
  const { kinds } = drive({ seconds: 40, at: 60, v: (t, s) => (s.mode === 'rise' || s.mode === 'leap' || s.wave ? 32 : 2) });
  assert.ok(kinds.includes('dry'), kinds.join());
});
test('where somebody stands on the wall no wave comes over it', () => {
  const { kinds } = drive({ seconds: 60, people: () => true });
  assert.ok(kinds.includes('rise') && !kinds.includes('kick'));
});
