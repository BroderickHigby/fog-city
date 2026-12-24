import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { MeshoptDecoder } from 'meshoptimizer';
import { CARS, GRID_M, openGlb, readyCars, widthOf } from './phone-cars.mjs';

const TOP = path.resolve(import.meta.dirname, '../..'), copies = readyCars(); // (throws when an original is newer than its copy)
await MeshoptDecoder.ready;

/** Every part of a car: its name and material, the box it fills, how much of it there is, and where a sample of its corners points. */
function parts(file) {
  const { doc, values } = openGlb(fs.readFileSync(file));
  return doc.meshes.map((mesh) => mesh.primitives.map((it) => {
    const { values: p, count } = values(it.attributes.POSITION), index = it.indices === undefined ? Array.from({ length: count }, (_, i) => i) : [...values(it.indices).values], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    let area = 0; const turned = [0, 0, 0], n = values(it.attributes.NORMAL).values, wide = [0, 0], uv = it.attributes.TEXCOORD_0 === undefined ? null : values(it.attributes.TEXCOORD_0).values;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = index.slice(i, i + 3), e = [0, 1, 2].map((d) => p[b * 3 + d] - p[a * 3 + d]), f = [0, 1, 2].map((d) => p[c * 3 + d] - p[a * 3 + d]), size = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
      area += size;
      for (const v of [a, b, c]) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], p[v * 3 + d]); hi[d] = Math.max(hi[d], p[v * 3 + d]); turned[d] += n[v * 3 + d] * size / 3; if (uv && d < 2) wide[d] += uv[v * 2 + d] * size / 3; }
    }
    return { name: mesh.name, material: doc.materials?.[it.material]?.name, lo, hi, area, turned, wide, corners: count };
  })).flat();
}
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} and ${b}`);

for (const [from, how] of Object.entries(CARS)) test(`the small copy of ${path.basename(from)} is the same car`, () => {
  const [before, after] = [path.join(TOP, from), copies[from]].map((file) => ({ ...openGlb(fs.readFileSync(file)), size: fs.statSync(file).size, parts: parts(file) }));
  assert.ok(after.size < before.size * .8, `${after.size} of ${before.size} bytes`);
  assert.deepEqual(after.doc.nodes, before.doc.nodes); assert.deepEqual(after.parts.map(({ name, material }) => [name, material]), before.parts.map(({ name, material }) => [name, material]));
  before.parts.forEach((old, i) => {
    const now = after.parts[i];
    for (let d = 0; d < 3; d++) { near(now.lo[d], old.lo[d], GRID_M, `${old.name}, its box`); near(now.hi[d], old.hi[d], GRID_M, `${old.name}, its box`); near(now.turned[d], old.turned[d], .01 * old.area + 1e-6, `${old.name}, where it faces`); }
    for (let d = 0; d < 2; d++) near(now.wide[d], old.wide[d], .004 * Math.max(1, old.area) + .01 * Math.abs(old.wide[d]), `${old.name}, its picture`);
    near(now.area, old.area, .008 * old.area + 2e-5, `${old.name}, its surface`);
    assert.ok(now.corners <= old.corners);
  });
  for (const image of after.doc.images ?? []) if (how.px) assert.ok(widthOf(after.picture(image)) <= how.px);
  if (how.colorOnly) for (const m of after.doc.materials) { assert.equal(m.normalTexture, undefined); assert.equal(m.pbrMetallicRoughness.metallicRoughnessTexture, undefined); }
});
