// The photographed ground lies on the city's ground, also where a street is cut into it (issue 488, test 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { roadGround } from '../crossings/streets.mjs';
import { buildGradeModel, harborSurfaces } from '../harbor-grade/grade.mjs';
import { pierCut } from '../harbor-grade/scott-pier.mjs';
import { prepareWorld } from '../world.mjs';
import { PATCH_LIFT, patchLattice, patchSteps, patchTop } from './patch.mjs';

const mesh = (bounds, height, masks = () => [0, 0]) => { const steps = patchSteps(bounds, height, masks); let r; do r = steps.next(); while (!r.done); return r.value; };
/** The height of the mesh's triangle over a point. */
const over = ({ xyz, indices }, x, z) => {
  for (let i = 0; i < indices.length; i += 3) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2].flatMap((k) => { const v = indices[i + k] * 3; return [xyz[v], xyz[v + 1], xyz[v + 2]]; });
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u >= -1e-9 && v >= -1e-9 && u + v <= 1 + 1e-9) return ay * u + by * v + cy * (1 - u - v);
  }
  return null;
};
/** A lawn that rises to the south, with a street cut 0.6 m into it from x 14 to 26. */
const cut = (x, z) => 0.02 * z - (x > 14 && x < 26 ? 0.6 : 0);

test('where the ground is flat a cell stays one straight piece, and beside a street it is laid in parts', () => {
  const flat = mesh([0, 0, 60, 60], (x, z) => 0.01 * x + 0.02 * z);
  assert.equal(flat.indices.length / 3, 2 * 6 * 6);
  assert.equal(flat.xyz.length / 3, 7 * 7);
  const lattice = patchLattice([0, 0, 60, 60], cut);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((ix) => lattice.inParts(ix, 2)), [false, true, true, false, false, false]);
  const beside = mesh([0, 0, 60, 60], cut);
  assert.equal(beside.indices.length / 3, 2 * 6 * (4 + 2 * 16));
});

test('the mesh and the height that the bike path asks for are the same', () => {
  const bounds = [3, 2, 47, 41], g = mesh(bounds, cut), top = patchTop([{ bounds }], cut);
  for (let x = 3.3; x < 47; x += 2.7) for (let z = 2.2; z < 41; z += 2.3) assert.ok(Math.abs(over(g, x, z) - top(x, z)) < 1e-4, `${x}, ${z}`);
  assert.equal(top(2, 10), -Infinity);
  assert.equal(top(20, 42), -Infinity);
});

test('no slit opens between a flat cell and one in parts: both draw the same line on the side that they share', () => {
  // (small waves that a flat cell may leave out: up to 2.5 cm)
  const wavy = (x, z) => cut(x, z) + 0.025 * Math.sin(x * 1.3) * Math.sin(z * 1.1), bounds = [0, 0, 60, 60], { top, inParts } = patchLattice(bounds, wavy), g = mesh(bounds, wavy);
  let both = 0;
  for (let side = 10; side < 60; side += 10) for (let w = 0.4; w < 60; w += 0.7) for (const [x, z, dx, dz] of [[side, w, 1e-6, 0], [w, side, 0, 1e-6]]) {
    assert.ok(Math.abs(top(x - dx, z - dz) - top(x + dx, z + dz)) < 1e-4, `${(Math.abs(top(x - dx, z - dz) - top(x + dx, z + dz)) * 100).toFixed(1)} cm at ${x}, ${z.toFixed(1)}`);
    const cell = (a, b) => inParts(Math.floor(a / 10), Math.floor(b / 10));
    if (cell(x - dx, z - dz) !== cell(x + dx, z + dz)) both++;
  }
  assert.ok(both > 50, `${both} points between a flat cell and one in parts`);
  for (let x = 0.3; x < 60; x += 1.7) for (let z = 0.2; z < 60; z += 1.9) assert.ok(Math.abs(over(g, x, z) - top(x, z)) < 1e-4, `the mesh at ${x}, ${z}`);
});

test('the look of the grass and the sand runs over a cell as before, in parts or not', () => {
  const g = mesh([0, 0, 60, 60], cut, (x) => [x < 15 ? 1 : 0, x >= 15 ? 1 : 0]);
  for (let i = 0; i < g.turf.length; i++) {
    const x = g.xyz[i * 3], turf = x <= 10 ? 1 : x >= 20 ? 0 : 1 - (x - 10) / 10;
    assert.ok(Math.abs(g.turf[i] - turf) < 1e-9 && Math.abs(g.sand[i] - (1 - turf)) < 1e-9, `at x ${x}: ${g.turf[i]}, ${g.sand[i]}`);
    assert.ok(Math.abs(g.uv[i * 2] - x / 60) < 1e-9);
  }
});

test('on Crissy Field and Marina Green it lies on the real ground: never under it, never more than a hand over it', () => {
  const data = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
  const { roads, world } = prepareWorld(data('world.colliders.bin'), JSON.parse(data('roads.json')), JSON.parse(data('boundary.json')));
  const bare = (x, z) => meshGroundHeight(world, x, z), model = world.harborGrade?.model ?? buildGradeModel({ roads, ground: bare }), harbor = harborSurfaces(model, world, bare);
  const height = (x, z) => pierCut(x, z) || model.bankAt(x, z) ? harbor.drawnGround(x, z) : roadGround(world, x, z); // (as main.js gives it)
  const wrong = [], inside = ([x0, z0, x1, z1], f) => { for (let z = z0 + 0.6; z < z1; z += 2.3) for (let x = x0 + 0.6; x < x1; x += 2.3) f(x, z); };
  let n = 0;
  for (const site of JSON.parse(readFileSync(new URL('./surfaces.json', import.meta.url)))) {
    const top = patchTop([site], height);
    inside(site.bounds, (x, z) => {
      // (the harbor's walls stand upright: a slope over one cannot follow them)
      if ([[-2.5, 0], [2.5, 0], [0, -2.5], [0, 2.5], [-2.5, -2.5], [2.5, 2.5], [-2.5, 2.5], [2.5, -2.5]].some(([a, b]) => Math.abs(height(x + a, z + b) - height(x, z)) > 1)) return;
      n++;
      const lift = top(x, z) - height(x, z);
      if (lift < 0 || lift > PATCH_LIFT + 0.1) wrong.push([Math.round(x), Math.round(z), +lift.toFixed(2)]);
    });
  }
  assert.ok(n > 150000, `${n} points`);
  assert.ok(wrong.length < n / 2000, `${wrong.length} of ${n} points, for example ${JSON.stringify(wrong.slice(0, 6))}`);
});
