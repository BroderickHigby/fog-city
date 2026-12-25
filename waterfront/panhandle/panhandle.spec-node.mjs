// Placement rules of the Panhandle: node --test waterfront/panhandle/panhandle.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA, plantTrees, inPark, curbClearance, pathClearance, stripUV, benches, lamps, bins, COURTS, PLAYGROUND, MONUMENT, TOILETS, SPECIES, pathRibbons, bounds } from './site.mjs';
import { eucalyptus } from './eucalyptus.mjs';

const toLocal = (lat, lon) => [(lon + 122.3937) * 88075.7734, -(lat - 37.7955) * 110992.5853];
const trees = plantTrees();

test('the park runs from Baker Street to Stanyan Street between Fell and Oak, about 1.2 km by 75 to 90 m', () => {
  const us = DATA.outline.map(([x, z]) => stripUV(x, z)[0]);
  const length = Math.max(...us) - Math.min(...us);
  assert.ok(length > 1100 && length < 1250, `length ${length.toFixed(0)} m`);
  const baker = toLocal(37.7733, -122.441), stanyan = toLocal(37.7714, -122.4532);
  assert.ok(inPark(baker[0] - 20, baker[1] + 30, 0) || inPark(baker[0] - 30, baker[1] + 35, 0), 'the east end is at Baker Street');
  const west = DATA.outline.reduce((m, p) => (p[0] < m[0] ? p : m), [0, 0]);
  const stanyanSt = DATA.roads.filter((r) => r.name === 'Stanyan St');
  assert.ok(stanyanSt.some((r) => r.points.some(([x, z]) => Math.hypot(x - west[0], z - west[1]) < 40)), 'the west end is at Stanyan Street');
  void stanyan;
  // width between the backs of the Fell and Oak sidewalks, at mid park
  let w = 0;
  const [mx, mz] = [-4730, 2470];
  for (let k = 0; k < 160; k += 0.5) if (inPark(mx + 0.1559 * k, mz + 0.9878 * k, 0)) w += 0.5;
  assert.ok(w > 70 && w < 95, `width ${w} m`);
});

test('a dense double band of tall trees, eucalyptus most of all, with open lawn in the middle', () => {
  assert.ok(trees.length > 550, `${trees.length} trees`);
  const edge = (t) => Math.min(...['Fell St', 'Oak St'].map((name) => {
    let best = Infinity; for (const r of DATA.roads) if (r.name === name) for (let i = 1; i < r.points.length; i++) { const [ax, az] = r.points[i - 1], [bx, bz] = r.points[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, s = Math.max(0, Math.min(1, ((t[0] - ax) * dx + (t[1] - az) * dz) / l2)); best = Math.min(best, Math.hypot(t[0] - ax - dx * s, t[1] - az - dz * s) - r.half - r.walk); }
    return best;
  }));
  const band = trees.filter((t) => edge(t) < 23).length, middle = trees.length - band;
  assert.ok(band > middle * 1.8, `band ${band}, middle ${middle}`);
  const count = SPECIES.map((_, s) => trees.filter((t) => t[2] === s).length);
  assert.ok(count[0] / trees.length > 0.25, 'eucalyptus');
  assert.ok(count[1] > 50 && count[2] > 20, 'Monterey cypress and pine');
  const tall = trees.filter((t) => t[3] > 25).length;
  assert.ok(tall > trees.length * 0.3, 'tall old trees');
});

test('trees stand on the lawn: off the roads and sidewalks, off the paths, clear of courts, playground, toilets and the memorial', () => {
  for (const t of trees) {
    assert.ok(inPark(t[0], t[1], 2), `tree at ${t[0]},${t[1]} on a road`);
    assert.ok(pathClearance(t[0], t[1]) >= 2.5, 'tree on a path');
    assert.ok(Math.hypot(t[0] - MONUMENT.x, t[1] - MONUMENT.z) > MONUMENT.plaza, 'tree on the memorial plaza');
    assert.ok(Math.hypot(t[0] - TOILETS.x, t[1] - TOILETS.z) > 6, 'tree on the toilets');
  }
  for (let a = 0; a < trees.length; a++) for (let b = a + 1; b < trees.length; b++) assert.ok(Math.hypot(trees[a][0] - trees[b][0], trees[a][1] - trees[b][1]) > 5, 'trunks too close');
});

test('placement is deterministic', () => {
  assert.deepEqual(plantTrees(), trees);
});

test('the winding shared path on the Fell side and the footpath on the Oak side are in the park', () => {
  const ribbons = pathRibbons(2);
  const cycle = ribbons.filter((r) => r.kind === 'cycleway'), foot = ribbons.filter((r) => r.kind === 'footway');
  const length = (rs) => rs.reduce((s, r) => s + r.points.slice(1).reduce((q, p, i) => q + Math.hypot(p[0] - r.points[i][0], p[1] - r.points[i][1]), 0), 0);
  assert.ok(length(cycle) > 1000, `shared path ${length(cycle).toFixed(0)} m`);
  assert.ok(length(foot) > 1200, `footpaths ${length(foot).toFixed(0)} m`);
  const mean = (rs) => { let s = 0, n = 0; for (const r of rs) for (const p of r.points) { s += stripUV(...p)[1]; n++; } return s / n; };
  assert.ok(mean(cycle) < mean(foot.filter((r) => r.points.length > 40)), 'the shared path is on the Fell (north) side');
});

test('courts, playground, benches, lamps, bins and the McKinley Memorial at the Baker Street end', () => {
  assert.equal(COURTS.length, 3);
  const full = COURTS.find((c) => c.full);
  assert.ok(full && full.length > 24 && full.length < 30 && full.width > 14 && full.width < 17, 'a full basketball court');
  assert.ok(inPark(PLAYGROUND.x, PLAYGROUND.z, 0));
  const b = benches(), l = lamps(trees);
  assert.ok(b.length >= 25 && l.length >= 50 && bins(b).length >= 8);
  for (const p of [...b, ...l]) assert.ok(inPark(p.x, p.z, 0), 'furniture in the park');
  const baker = toLocal(37.7731, -122.44147);
  assert.ok(Math.hypot(MONUMENT.x - baker[0], MONUMENT.z - baker[1]) < 5, 'the memorial at the Baker Street end');
  assert.ok(stripUV(MONUMENT.x, MONUMENT.z)[0] < 80);
  const [x0, z0, x1, z1] = bounds();
  assert.ok((x1 - x0) * 1.7 <= 2048, 'the lawn image fits in 2048 px');
});

test('the eucalyptus: tall, a clear trunk, foliage high up, and cheap at distance', () => {
  for (const v of [0, 1, 2]) {
    const hero = eucalyptus(v, 'hero', 36), near = eucalyptus(v, 'near', 36);
    let top = 0, lowLeaf = Infinity;
    for (let i = 1; i < hero.leaves.position.length; i += 3) { top = Math.max(top, hero.leaves.position[i]); lowLeaf = Math.min(lowLeaf, hero.leaves.position[i]); }
    assert.ok(top > 30 && top < 46, `top ${top.toFixed(1)}`);
    assert.ok(lowLeaf > 36 * 0.3, `foliage down to ${lowLeaf.toFixed(1)} m`);
    const tris = (m) => (m.bark.index.length + m.leaves.index.length) / 3;
    assert.ok(tris(hero) < 9000 && tris(near) < 3500, `${tris(hero)} / ${tris(near)} triangles`);
    assert.deepEqual(eucalyptus(v, 'near', 36).leaves.position, near.leaves.position, 'deterministic');
  }
});

test('the eucalyptus bark faces out, the bole is closed at the fork and every limb leaves from inside it', () => {
  for (const v of [0, 1, 2]) for (const level of ['hero', 'near', 'far']) {
    const { position: p, normal: n, index, color } = eucalyptus(v, level, 36).bark;
    let inward = 0;
    const edges = new Map(), key = (i) => [0, 1, 2].map((k) => Math.round(p[i * 3 + k] * 200)).join();
    for (let i = 0; i < index.length; i += 3) {
      const t = [index[i], index[i + 1], index[i + 2]], [a, b, c] = t.map((q) => [p[q * 3], p[q * 3 + 1], p[q * 3 + 2]]);
      if (color[t[0] * 3] !== color[t[0] * 3 + 1]) continue;   // the shed strips in the litter show both sides
      const u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]);
      const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      if (t.reduce((sum, q) => sum + f[0] * n[q * 3] + f[1] * n[q * 3 + 1] + f[2] * n[q * 3 + 2], 0) < -1e-9) inward++;
      for (const [q, r] of [[0, 1], [1, 2], [2, 0]]) { const e = [key(t[q]), key(t[r])].sort().join('|'); edges.set(e, (edges.get(e) ?? 0) + 1); }
    }
    assert.equal(inward, 0, `tree ${v} ${level}: ${inward} triangles face in`);
    // an open ring round the bole between 1 m and the crown would show the inside of the trunk
    const trunkR = 36 * 0.03, open = [...edges].filter(([e, k]) => k === 1 && e.split('|').every((q) => { const [x, y, z] = q.split(',').map((c) => c / 200); return y > 1 && y < 36 * 0.5 && Math.hypot(x, z) > trunkR * 0.75 && Math.hypot(x, z) < trunkR * 1.6; }));
    assert.ok(open.length === 0, `tree ${v} ${level}: ${open.length} open edges at the bole`);
  }
});
