// Issue 570: buildings side by side on the race streets must not share both the wall color and the window pattern.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { parcelFinish } from '../../src/render/facade-finish.ts';
import { BOUNCE } from './wall-light.mjs';

const read = (n) => readFileSync(new URL(`../../public/tiles/sf/${n}`, import.meta.url));
const buildings = decodeColliderPack(new Uint8Array(read('world.colliders.bin'))).tiles.flatMap((t) => t.buildings).filter((b) => !b.id.endsWith('-tower') && b.topY - b.baseY > 5)
  .map((b) => ({ id: b.id, H: b.topY - b.baseY, x: b.footprint.reduce((s, p) => s + p[0], 0) / b.footprint.length, z: b.footprint.reduce((s, p) => s + p[1], 0) / b.footprint.length }));
const edges = JSON.parse(read('roads.json')).edges;
const family = (H) => (H > 65 ? 4 : H > 32 ? 1 : H > 20 ? 0 : 3);
const look = (b) => { const f = parcelFinish(b.id, family(b.H), [0.5, 0.5, 0.5]); return `${f.wall.map((v) => v.toFixed(3))}|${f.sash}`; };

/** The fronts on both sides of a street, in the order a driver passes them. */
function rows(name) {
  const line = edges.filter((e) => e.name === name).flatMap((e) => e.points.slice(1).map((b, i) => [e.points[i], b]));
  const mid = line[0][0], far = line.map((l) => l[1]).sort((a, b) => Math.hypot(b[0] - mid[0], b[1] - mid[1]) - Math.hypot(a[0] - mid[0], a[1] - mid[1]))[0];
  const L = Math.hypot(far[0] - mid[0], far[1] - mid[1]), u = [(far[0] - mid[0]) / L, (far[1] - mid[1]) / L], sides = [[], []];
  for (const b of buildings) {
    let best = 40, side = 0;
    for (const [p, q] of line) {
      const dx = q[0] - p[0], dz = q[1] - p[1], t = Math.max(0, Math.min(1, ((b.x - p[0]) * dx + (b.z - p[1]) * dz) / (dx * dx + dz * dz || 1)));
      const ox = b.x - p[0] - dx * t, oz = b.z - p[1] - dz * t, d = Math.hypot(ox, oz);
      if (d < best) { best = d; side = u[0] * oz - u[1] * ox > 0 ? 1 : 0; }
    }
    if (best < 40) sides[side].push({ ...b, at: b.x * u[0] + b.z * u[1] });
  }
  return sides.map((s) => s.sort((a, b) => a.at - b.at));
}

for (const street of ['Market St', 'California St', 'Lombard St', 'Bay St']) test(`${street}: no more than two fronts in a row look the same`, () => {
  let fronts = 0;
  for (const row of rows(street)) {
    fronts += row.length;
    for (let i = 2; i < row.length; i++) assert.ok(new Set(row.slice(i - 2, i + 1).map(look)).size > 1, `${row[i - 2].id} ${row[i - 1].id} ${row[i].id}`);
  }
  assert.ok(fronts > 60, String(fronts));
});

test('a building keeps its look, and at least half of the downtown finishes are clearly warm', () => {
  const all = buildings.filter((b) => b.H > 20 && b.H < 65);
  assert.ok(all.length > 100);
  for (const b of all) assert.equal(look(b), look(b));
  const warm = all.filter((b) => { const [r, , blue] = parcelFinish(b.id, family(b.H), [0.5, 0.5, 0.5]).wall; return r > blue * 1.35; });
  assert.ok(warm.length > all.length / 2, `${warm.length} of ${all.length}`);
});

test('the street\'s light on a wall in shade is warm and no brighter than the sky\'s', () => {
  const [r, g, b] = BOUNCE, light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  assert.ok(r > g && g > b && Math.abs(light - 1) < 0.06, light.toFixed(3));
});
