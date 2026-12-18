// Street repair row 16: no grass draws in a road ribbon or on the raised sidewalk on The Embarcadero
// (Pier 39 West Park island, c12562101), and the island keeps its grass inside its kerb.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { clipBeds, bedOverRibbon, ribbonQuads, pointInRing, ringArea, WALK_M } from './beds.mjs';
import { createGroundCover } from '../city/ground-cover.js';
import { correctEmbarcaderoRoads } from '../embarcadero/junctions.mjs';
import { correctPresidioRoads } from '../presidio/mason.mjs';
import { correctHillstoneKerb } from '../street-fixes/hillstone-kerb.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
// The road graph the game draws (world.mjs prepareWorld order).
const roads = correctHillstoneKerb(correctEmbarcaderoRoads(correctPresidioRoads(read('../../public/tiles/sf/roads.json'))));
const grounds = read('./grounds.json'), beds = read('./beds.json');
const embarcadero = { edges: roads.edges.filter((e) => e.name === 'The Embarcadero') };
const inRibbon = (quads, x, z) => quads.some(({ ring }) => ring.every((a, i) => {
  const b = ring[(i + 1) % ring.length];
  return (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) >= -1e-9;
}));

test('the traced beds reach the eastbound lane: the check bites', () => {
  assert.ok(bedOverRibbon(grounds.grass, embarcadero) > 100, 'surveyed island over c12562101');
});

test('no Pier 39 bed draws in an Embarcadero (or any) road ribbon', () => {
  assert.ok(bedOverRibbon(beds.grass, embarcadero) < 0.01);
  assert.ok(bedOverRibbon(beds.grass, roads) < 0.01);
  // The survey car at 240 m on c12562101 and the lane across to its right edge.
  for (const [x, z] of [[-1424.33, -1407.33], [-1424.33, -1405.5], [-1424.33, -1403.6], [-1490, -1415]]) {
    assert.ok(!beds.grass.some((r) => pointInRing(x, z, r)), `grass at ${x}, ${z}`);
  }
});

test('beds.json is clipBeds(grounds.json, roads.json): rerun it when either changes', () => {
  const fresh = clipBeds(grounds.grass, roads), why = 'beds.json is out of step with grounds.json or the roads: run node waterfront/pier39/make-beds.mjs';
  assert.deepEqual(fresh.beds, beds.grass, why);
  assert.deepEqual(fresh.kerbs, beds.kerbs, why);
});

test('no bed lies on the raised south sidewalk of c12562101 (the stone band beside the ribbon)', () => {
  // CURB_WIDTH from curbs.mjs (it imports .ts, so read the number from its source).
  const curbWidth = Number(/CURB_WIDTH\s*=\s*([0-9.]+)/.exec(readFileSync(new URL('../curbs.mjs', import.meta.url), 'utf8'))[1]);
  assert.equal(WALK_M.c12562101, curbWidth, 'WALK_M.c12562101 equals CURB_WIDTH');
  const e = roads.edges.find((r) => r.id === 'c12562101'), half = e.widthM / 2;
  const off = ({ points }, x, z) => {
    let best = Infinity;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return best;
  };
  let inBand = 0, sampled = 0;
  for (const r of beds.grass) {
    const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.25) for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.25) {
      if (!pointInRing(x, z, r)) continue;
      sampled++;
      const d = off(e, x, z);
      if (d > half - 0.05 && d < half + curbWidth - 0.15) inBand++;
    }
  }
  assert.ok(sampled > 1000);
  assert.equal(inBand, 0, `bed samples on the c12562101 sidewalk band: ${inBand}`);
});

test('the planted island keeps its grass, inside a kerb on the lane side', () => {
  const area = (rs) => rs.reduce((s, r) => s + Math.abs(ringArea(r)), 0);
  const lost = area(grounds.grass) - area(beds.grass), over = bedOverRibbon(grounds.grass, roads);
  assert.ok(Math.abs(lost - over) < 3, `only the lane part goes (lost ${lost.toFixed(1)} m2, over the ribbon ${over.toFixed(1)} m2)`);
  assert.ok(beds.grass.some((r) => pointInRing(-1460, -1405, r)), 'island grass between the lane and the south kerb');
  const kerb = beds.kerbs.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  assert.ok(kerb > 50, `kerb along the cut, ${kerb.toFixed(1)} m`);
  // The island west of the footbridge: about 300 m2 between x -1506 and -1454 after the lane and sidewalk go.
  const island = beds.grass.filter((r) => r.every(([x, z]) => x > -1510 && x < -1410 && z > -1420 && z < -1398));
  assert.ok(area(island) > 270 && area(island) < 330, `island ${area(island).toFixed(1)} m2`);
  const quads = ribbonQuads(embarcadero);
  for (const [a, b] of beds.kerbs) {
    // Kerb runs lie on a ribbon edge; the bed side (right of a->b) is outside every lane.
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
    assert.ok(!inRibbon(ribbonQuads(roads), m[0] + tz * 0.3, m[1] - tx * 0.3), 'kerb face toward the bed is off the road');
    assert.ok(inRibbon(quads, m[0] - tz * 0.3, m[1] + tx * 0.3) || inRibbon(ribbonQuads(roads), m[0] - tz * 0.3, m[1] + tx * 0.3), 'kerb face toward the lane meets the sidewalk or the asphalt');
  }
});

test('the city ground cover leaves the Embarcadero ribbons grey round the island', () => {
  // A 10 m ground lattice over the island and both carriageways, grey, 3.5 m up.
  const n = 14, step = 10, x0 = -1540, z0 = -1460;
  const g = new THREE.PlaneGeometry(n * step, n * step, n, n).rotateX(-Math.PI / 2).translate(x0 + n * step / 2, 3.5, z0 + n * step / 2);
  const col = new Float32Array(g.attributes.position.count * 3).fill(0.25);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const cover = createGroundCover({ roads, cells: null });
  assert.ok(cover.tintNear(g, new THREE.Matrix4()) > 0, 'open ground nearby still turns green');
  const quads = ribbonQuads(embarcadero, { margin: 0 });
  const pos = g.attributes.position, c = g.attributes.color, idx = g.index;
  const green = (i) => (c.getY(i) > c.getX(i) * 1.12 ? 1 : 0);
  let checked = 0;
  for (let t = 0; t < idx.count; t += 3) {
    const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)], w = v.map(green);
    if (!w.some(Boolean)) continue;
    // Any point of a triangle whose green weight passes 0.4 (where the shader's cover ramp starts).
    for (let u = 0; u <= 1; u += 0.1) for (let s = 0; s <= 1 - u; s += 0.1) {
      const r = 1 - u - s, weight = u * w[0] + s * w[1] + r * w[2];
      if (weight < 0.4) continue;
      const x = u * pos.getX(v[0]) + s * pos.getX(v[1]) + r * pos.getX(v[2]), z = u * pos.getZ(v[0]) + s * pos.getZ(v[1]) + r * pos.getZ(v[2]);
      checked++;
      assert.ok(!inRibbon(quads, x, z), `ground-cover grass in an Embarcadero ribbon at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
  assert.ok(checked > 0);
});
