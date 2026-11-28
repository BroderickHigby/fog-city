import test from 'node:test';
import assert from 'node:assert/strict';
import { planFurniture, sidewalkRuns, FURNITURE_RULES as R, FURNITURE_KINDS } from './street-furniture-plan.mjs';

// Strips shaped like curbs.mjs curbSample/curbSegment output, on a straight street.
function strips(edge, from, to, { half = 6, side = 1, width = 2.35, s0 = 8, s1, step = 2.5, skip = () => false, y = 3 } = {}) {
  const dx = to[0] - from[0], dz = to[1] - from[1], len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
  const nx = -uz * side, nz = ux * side, end = s1 ?? len - 8, out = [];
  const point = (s) => ({ x: from[0] + ux * s + nx * half, z: from[1] + uz * s + nz * half, nx, nz, width, s, y, outerY: y + 0.02 });
  for (let s = s0; s < end; s += step) {
    if (skip(s)) continue;
    const a = point(s), b = point(Math.min(s + step, end));
    const sx = b.x - a.x, sz = b.z - a.z;
    out.push({ a, b, dx: sx, dz: sz, len: Math.hypot(sx, sz), width, edge, side });
  }
  return out;
}
// A grid of streets every `block` metres, both sides of each street.
function cityGrid(n, block = 100) {
  const segs = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j < n; j++) {
    for (const side of [-1, 1]) {
      segs.push(...strips(`x${i}_${j}`, [j * block, i * block], [(j + 1) * block, i * block], { side }));
      segs.push(...strips(`z${i}_${j}`, [i * block, j * block], [i * block, (j + 1) * block], { side }));
    }
  }
  return segs;
}
const kinds = (items, kind) => items.filter((i) => i.kind === kind);
const dist = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

test('the Warming Hut overlook keeps its landward bin at Marine Drive station 561.9', () => {
  const segments = [-1, 1].flatMap(side =>
    strips('c19507000', [0, 0], [650, 0], { side, s0: 558.28, s1: 620 }));
  const { items } = planFurniture(segments);
  const stationBins = kinds(items, 'litter-bin').filter(item => Math.abs(item.s - 561.88) < 0.01);
  assert.deepEqual(stationBins.map(item => item.key), ['litter-bin:c19507000|1:5619']);
});

test('same strips give the same furniture in any order', () => {
  const segs = cityGrid(4);
  const a = planFurniture(segs).items, b = planFurniture([...segs].reverse()).items;
  const key = (list) => list.map((i) => `${i.kind}@${i.x.toFixed(3)},${i.z.toFixed(3)},${i.yaw.toFixed(4)}`).sort().join('\n');
  assert.ok(a.length > 20, 'grid gets furniture');
  assert.equal(key(a), key(b));
});

test('hydrants stand 90 m or more apart, near corners, about one per block', () => {
  const segs = cityGrid(6), { items, corners } = planFurniture(segs);
  const h = kinds(items, 'hydrant');
  for (let i = 0; i < h.length; i++) for (let j = i + 1; j < h.length; j++) assert.ok(dist(h[i], h[j]) >= R.hydrantMinM - 1e-6, 'hydrant spacing');
  // A 600 m square grid with 100 m blocks: coverage must leave no hydrant-free 150 m gap at a junction.
  for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) {
    const near = h.some((p) => Math.hypot(p.x - j * 100, p.z - i * 100) < 150);
    assert.ok(near, `junction ${i},${j} has a hydrant within 150 m`);
  }
  // Corner hydrants sit hydrantInsetM in from the run end.
  const runs = sidewalkRuns(segs);
  assert.ok(corners > runs.length, 'both ends of most runs are corners');
  for (const p of h) assert.ok(Math.abs(((p.s - 8) % 100 + 100) % 100 - R.hydrantInsetM) < 1e-6 || Math.abs(((92 - p.s) % 100 + 100) % 100 - R.hydrantInsetM) < 1e-6, 'hydrant at a corner inset');
});

test('a bin near each corner, nothing in the curb ramp or crossing', () => {
  // One street with a crossing gap at 100..118 m (two corners), both sides.
  const segs = [-1, 1].flatMap((side) => strips('e1', [0, 0], [240, 0], { side, skip: (s) => s > 98 && s < 118 }));
  const { items } = planFurniture(segs);
  const bins = kinds(items, 'litter-bin');
  const runs = sidewalkRuns(segs);
  assert.equal(runs.length, 4);
  for (const run of runs) for (const s of [run.s0, run.s1]) {
    const has = bins.some((b) => b.edge === run.edge && Math.abs(b.s - s) <= R.binInsetM + 0.01);
    assert.ok(has, `bin at the corner ${run.key} ${s}`);
  }
  for (const item of items) for (const run of runs) {
    if (item.edge !== run.edge) continue;
    if (item.s >= run.s0 && item.s <= run.s1) assert.ok(item.s - run.s0 >= R.endClearM - 1e-6 && run.s1 - item.s >= R.endClearM - 1e-6, 'end clearance');
  }
});

test('a street record split mid-block is not a corner', () => {
  const segs = [...strips('a', [0, 0], [60, 0], { s0: 8, s1: 60 }), ...strips('b', [60, 0], [160, 0], { s0: 0, s1: 92 })];
  const bins = kinds(planFurniture(segs).items, 'litter-bin');
  assert.ok(bins.every((b) => Math.abs(b.x - 60) > 8), 'no bin at the 60 m join');
  assert.equal(bins.length, 2, 'bins only at the two real corners');
});

test('benches only on wide sidewalks and on the Embarcadero and Marina Blvd', () => {
  const narrow = strips('n', [0, 0], [200, 0]);
  const wide = strips('w', [0, 50], [200, 50], { width: 6.25 });
  const emb = strips('emb', [0, 100], [200, 100]);
  const street = (id) => ({ n: { name: 'Bay St', kind: 'residential' }, w: { name: 'Some St', kind: 'residential' }, emb: { name: 'The Embarcadero', kind: 'arterial' } })[id];
  const { items } = planFurniture([...narrow, ...wide, ...emb], { street });
  const benches = kinds(items, 'bench');
  assert.equal(benches.filter((b) => b.edge === 'n').length, 0);
  assert.ok(benches.filter((b) => b.edge === 'w').length >= 4);
  assert.ok(benches.filter((b) => b.edge === 'emb').length >= 4);
  // Back to the road: the bench front (-Z after yaw) points away from the kerb (+normal, here +z).
  for (const b of benches) assert.ok(-Math.cos(b.yaw) > 0.99, 'bench faces away from the road');
  // Wide walk: bench near the back edge, inside the stone.
  for (const b of benches.filter((b) => b.edge === 'w')) assert.ok(b.z - (50 + 6) > 5 && b.z - (50 + 6) < 6.25);
  // News racks only on arterial and collector streets.
  assert.ok(kinds(items, 'news-rack').every((r) => r.edge === 'emb'));
  assert.ok(kinds(items, 'news-rack').length >= 1);
});

test('a median (two strips back to back) gets no furniture', () => {
  // Two carriageways 30 m apart; their inner strips face each other across a 10 m platform.
  const north = strips('m1', [0, 0], [200, 0], { side: 1, half: 6 });        // strip z 6 .. 8.35, back faces +z
  const south = strips('m2', [0, 22.7], [200, 22.7], { side: -1, half: 6 }); // strip z 16.7 .. 14.35, back faces -z
  const outer = strips('m1', [0, 0], [200, 0], { side: -1, half: 6 });       // ordinary sidewalk on the far side
  const street = () => ({ name: 'The Embarcadero', kind: 'arterial' });
  const { items, medians } = planFurniture([...north, ...south, ...outer], { street });
  assert.equal(medians, 2);
  assert.ok(items.length > 0 && items.every((i) => i.z < 0), 'only the outer sidewalk gets furniture');
});

test('doors keep clear; bike racks stand beside shop doors', () => {
  const segs = strips('shop', [0, 0], [200, 0]);
  const doors = [{ x: 50, z: 6 + 2.35 + 1.5 }, { x: 120, z: 6 + 2.35 + 0.5 }, { x: 4, z: 40 }];
  const { items } = planFurniture(segs, { doors });
  const racks = kinds(items, 'bike-rack');
  assert.equal(racks.length, 2, 'one rack per door (far door ignored)');
  for (const r of racks) assert.ok([50, 120].some((d) => Math.abs(Math.abs(r.x - d) - R.rackOffsetM) < 1e-6));
  for (const item of items.filter((i) => i.kind !== 'bike-rack')) for (const d of doors.slice(0, 2)) assert.ok(Math.abs(item.x - d.x) >= R.doorClearM - 1e-6, item.kind + ' blocks a door');
});

test('items stand on the stone top inside the strip, and never overlap', () => {
  const segs = cityGrid(3), { items } = planFurniture(segs);
  for (const i of items) assert.ok(Math.abs(i.y - (3 + 0.16 + 0.02 * (i.kind === 'bench' ? 1.25 : R.kerbM + (i.kind === 'bike-rack' ? 0.15 : 0)) / 2.35)) < 1e-3, 'y on stone');
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) assert.ok(dist(items[a], items[b]) >= R.clearM - 1e-6, 'overlap');
  for (const k of Object.keys(FURNITURE_KINDS)) assert.ok(FURNITURE_KINDS[k].size.every((v) => v > 0));
});

test('plans a full streamed set (about 9,000 strips) quickly', () => {
  const segs = cityGrid(8); // 8 x 8 blocks, about the stream's 9,000-strip cap
  const t0 = performance.now(), { items, counts } = planFurniture(segs), ms = performance.now() - t0;
  console.log(`strips ${segs.length}, items ${items.length}, ${JSON.stringify(counts)}, ${ms.toFixed(1)} ms`);
  assert.ok(segs.length > 8000);
  assert.ok(ms < 250, 'plan time ' + ms);
});
