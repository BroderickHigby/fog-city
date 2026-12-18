// The asphalt's saw-cut repair patches the web game's road shader darkens in near the eye
// (waterfront/city/asphalt-wear.mjs): road-patches.mjs draws each as see-through black, a fill and a
// ring round its edge, cut from the road's own triangles, fading out with the pixel's footprint by
// the ring picture's own mip levels. (drift-guard.spec-node.mjs pins the shader's lines to PATCH.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import {
  PATCH, PATCH_LOOK, PATCH_CHUNK_M, PATCH_FILE, fcRand, fcN, patchOf, edgeAt, patchTriangles, darkening, darkSteps, darkStep, ringPictures,
  roadCells, cutPatches, cellsNear, wearsColour,
} from '../tools/road-patches.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const area2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

test("GRAIN_PARS' hash and noise in floats: the GPU's numbers for known cells", () => {
  // (Chromium's GPU, SwiftShader, gave these for the shader's own lines, Dec 18 2026: every one of
  // 16,384 cells' seeds bit for bit; a few kept here)
  assert.equal(fcRand(-783, 167), Math.fround(fcRand(-783, 167)));
  for (let i = 0; i < 200; i++) {
    const r = fcRand(i * 7 - 700, 300 - i * 3);
    assert.ok(r >= 0 && r < 1, 'fract');
    assert.equal(r, Math.fround(r), 'a float');
  }
  const n = fcN(12.3, -4.56);
  assert.ok(n >= 0 && n <= 1);
  assert.equal(fcN(5, 9), fcRand(5, 9), 'on a whole cell the noise is the hash there');
});

test("the shader's patch: in about three cells of four, inside its own cell, its sizes in the shader's ranges", () => {
  let cells = 0, seeded = 0;
  for (let i = -820; i < -720; i += 3) for (let j = 150; j < 350; j += 3) {
    cells++;
    const p = patchOf(i, j);
    if (!p) { assert.ok(!(fcRand(i + 17, j + 17) > PATCH.seedFrom)); continue; }
    seeded++;
    assert.ok(p.half[0] >= 0.34 && p.half[0] <= 1.6 && p.half[1] >= 0.85 && p.half[1] <= 3.55, `${i},${j} half ${p.half}`);
    assert.ok(p.dark >= 0.13 - 1e-9 && p.dark <= 0.35 + 1e-9);
    // (with its wobble and the ring round its edge, the patch stays in its cell: the shader reads each cell's own patch only)
    const shape = patchTriangles(p);
    for (const t of shape.tris) for (const [x, z] of t.xz) {
      assert.ok(x > i * 10 && x < i * 10 + 10 && z > j * 10 && z < j * 10 + 10, `${i},${j}: ${x}, ${z} outside the cell`);
    }
  }
  const share = seeded / cells;
  assert.ok(share > 0.7 && share < 0.82, `a patch in ${share.toFixed(3)} of the cells (the shader: fcRand > .24)`);
});

test("the ring: the edge reads what the ring's u says, from -ringM inside to +ringM out; the fill reads the picture's inside end", () => {
  const W = PATCH_LOOK.ringM;
  let ring = 0, fill = 0, thin = 0;
  for (const [i, j] of [[-755, 262], [-756, 262], [-757, 263], [-740, 320], [-700, 250], [-107, -125]]) {
    const p = patchOf(i, j); if (!p) continue;
    for (const t of patchTriangles(p).tris) {
      t.xz.forEach(([x, z], k) => {
        const u = t.uv[k][0];
        if (u >= 0) {
          ring++;
          assert.ok(Math.abs(edgeAt(p, x, z) - (u * 2 * W - W)) < 2e-3, `${i},${j}: edge ${edgeAt(p, x, z)} at u ${u}`);
          if (u > 1e-6 && u < 1 - 1e-6) thin++;
        } else {
          fill++;
          assert.ok(edgeAt(p, x, z) <= -W + 2e-3, 'the fill is inside the ring');
        }
      });
    }
  }
  assert.ok(ring > 500 && fill > 200);
  // (the thinnest patch is 0.68 m across, less its wobble: every ring's inside reaches -ringM, none its deepest point)
  assert.equal(thin, 0);
});

test("the darkening across the edge: the fill's inside, none outside, the seal on the line; gone from a 16 cm pixel", () => {
  for (const dark of darkSteps()) {
    assert.ok(Math.abs(darkening(-0.15, 0.02, dark) - dark) < 1e-12, 'inside: the fill');
    assert.equal(darkening(0.15, 0.02, dark), 0, 'outside: nothing');
    assert.ok(darkening(0, 0.02, dark) > dark, 'on the edge the seal darkens more than the fill');
    assert.ok(Math.abs(darkening(-0.15, 0.08, dark) - dark * (1 - smoothstep(0.055, 0.16, 0.08))) < 1e-12, 'fading with the footprint');
    for (const px of [0.16, 0.2, 0.32]) for (const e of [-0.15, 0, 0.05]) assert.equal(darkening(e, px, dark), 0);
  }
  // (the fill's steps: five bands over the shader's .13 to .35)
  assert.deepEqual(darkSteps().map((d) => +d.toFixed(3)), [0.152, 0.196, 0.24, 0.284, 0.328]);
  assert.equal(darkStep(0.13), 0); assert.equal(darkStep(0.35), 4); assert.equal(darkStep(0.24), 2);
});

test("the ring's picture: 16 texels across 32 cm, each level the shader at its own footprint, every row alike", () => {
  const dark = darkSteps()[3], levels = ringPictures(dark);
  assert.deepEqual(levels.map((l) => [l.width, l.height]), [[16, 16], [8, 8], [4, 4], [2, 2], [1, 1]]);
  assert.equal(PATCH_LOOK.size * PATCH_LOOK.texelM, 2 * PATCH_LOOK.ringM);
  levels.forEach((l, L) => {
    assert.equal(l.px, PATCH_LOOK.texelM * 2 ** L);
    for (let r = 1; r < l.height; r++) assert.deepEqual(l.grey.slice(r * l.width, (r + 1) * l.width), l.grey.slice(0, l.width));
    for (let k = 0; k < l.width; k++) {
      const e = -PATCH_LOOK.ringM + ((k + 0.5) * 2 * PATCH_LOOK.ringM) / l.width;
      assert.equal(l.grey[k], Math.round(darkening(e, l.px, dark) * 255));
    }
  });
  assert.equal(levels[0].grey[0], Math.round(dark * 255), "the inside end: the fill's darkening");
  assert.equal(levels[0].grey[15], 0, 'the outside end: none');
  assert.ok(levels[3].grey.every((v) => v === 0) && levels[4].grey.every((v) => v === 0), 'from 16 cm a texel, nothing');
});

// a flat square of road over cells (x0..x1, z0..z1) at height y, of colour rgb
const square = (x0, z0, x1, z1, y, rgb = [0.05, 0.055, 0.059]) => ({
  pos: [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1], nrm: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 2, 1, 0, 3, 2], colour: () => rgb,
});
const cutArea = (parts) => {
  let a = 0;
  for (const p of parts) for (let t = 0; t < p.indices.length; t += 3) {
    const v = [0, 1, 2].map((k) => [p.positions[p.indices[t + k] * 3], p.positions[p.indices[t + k] * 3 + 2]]);
    a += Math.abs(area2(...v)) / 2;
  }
  return a;
};
const shapeArea = (p) => patchTriangles(p).tris.reduce((s, t) => s + Math.abs(area2(...t.xz)) / 2, 0);
const keys = new Set(['-755,262', '-756,262']);
const both = [patchOf(-755, 262), patchOf(-756, 262)];

test('cut from a flat road: the whole patch, every face up, at the road plus the lift', () => {
  const road = roadCells([square(-7570, 2610, -7540, 2640, 5)], keys);
  const cut = cutPatches(road, keys);
  assert.equal(cut.stats.patches, 2); assert.equal(cut.stats.drawn, 2);
  assert.ok(Math.abs(cutArea(cut.parts) - shapeArea(both[0]) - shapeArea(both[1])) < 1e-6);
  for (const p of cut.parts) {
    for (let v = 1; v < p.positions.length; v += 3) assert.ok(Math.abs(p.positions[v] - 5 - PATCH_LOOK.liftM) < 1e-9);
    for (let t = 0; t < p.indices.length; t += 3) {
      const v = [0, 1, 2].map((k) => [p.positions[p.indices[t + k] * 3], p.positions[p.indices[t + k] * 3 + 2]]);
      // (anticlockwise seen from above in x, z: the face's normal up)
      assert.ok(area2(...v) <= 1e-9, 'faces up');
    }
  }
  assert.deepEqual(cut.parts.map((p) => p.dark).sort(), [...new Set(both.map((p) => darkSteps()[darkStep(p.dark)]))].sort());
});

test("where two roads overlap a patch is cut once, on the top one; under a bridge, on both; not on warm or steep asphalt", () => {
  const one = cutArea(cutPatches(roadCells([square(-7570, 2610, -7540, 2640, 5)], keys), keys).parts);
  // (the same road twice, and a second road 2 cm over part of it: still one patch's worth)
  const twice = cutPatches(roadCells([square(-7570, 2610, -7540, 2640, 5), square(-7570, 2610, -7540, 2640, 5)], keys), keys);
  assert.ok(Math.abs(cutArea(twice.parts) - one) < 1e-6);
  const over = cutPatches(roadCells([square(-7570, 2610, -7540, 2640, 5), square(-7560, 2615, -7545, 2635, 5.02)], keys), keys);
  assert.ok(Math.abs(cutArea(over.parts) - one) < 1e-6);
  for (const p of over.parts) for (let v = 0; v < p.positions.length; v += 3) {
    const x = p.positions[v], z = p.positions[v + 2], inside = x > -7560 + 1e-6 && x < -7545 - 1e-6 && z > 2615 + 1e-6 && z < 2635 - 1e-6;
    if (inside) assert.ok(Math.abs(p.positions[v + 1] - 5.02 - PATCH_LOOK.liftM) < 1e-9, 'on the top road');
  }
  // (a road 6 m up is a bridge: the patch is on both)
  const bridge = cutPatches(roadCells([square(-7570, 2610, -7540, 2640, 5), square(-7570, 2610, -7540, 2640, 11)], keys), keys);
  assert.ok(Math.abs(cutArea(bridge.parts) - 2 * one) < 1e-6);
  // the warmer mixed-use asphalt (its brightest channel .094) and a 40-degree face are not worn
  assert.equal(wearsColour([0.0941, 0.0902, 0.0784]), false);
  assert.equal(wearsColour([0.051, 0.0549, 0.0588]), true);
  assert.equal(cutPatches(roadCells([square(-7570, 2610, -7540, 2640, 5, [0.0941, 0.0902, 0.0784])], keys), keys).parts.length, 0);
  const steep = { pos: [-7570, 0, 2610, -7540, 0, 2610, -7540, 25.2, 2640, -7570, 25.2, 2640], nrm: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 2, 1, 0, 3, 2], colour: () => [0.05, 0.055, 0.059] };
  assert.equal(cutPatches(roadCells([steep], keys), keys).parts.length, 0);
});

test('the cells near the course: every 10 m cell within reach of a point of the line', () => {
  const near = cellsNear([[5, 5]]);
  const r = PATCH_LOOK.reachM;
  assert.ok(near.has('0,0') && near.has(`${Math.floor((5 + r - 1) / 10)},0`) && !near.has(`${Math.floor((5 + r + 10) / 10)},0`));
  assert.ok(!near.has(`${Math.floor((5 + r) / 10)},${Math.floor((5 + r) / 10)}`), 'a corner past reach');
});

test("the scene's patches: their record, their file, their squares", { skip: !existsSync(new URL('scene.json', SCENE_DIR('embarcadero'))) }, () => {
  const dir = SCENE_DIR('embarcadero'), scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
  const view = scene.roadPatches;
  assert.equal(view.file, PATCH_FILE);
  assert.equal(view.chunkM, PATCH_CHUNK_M);
  assert.deepEqual(view.look, PATCH_LOOK);
  assert.ok(view.patches > 2000 && view.drawn > 2000, 'patches along the course and the park ride');
  assert.ok(view.triangles < 1.2e6, `${view.triangles} triangles in all`);
  const url = new URL(view.file, dir);
  if (!existsSync(url)) return;
  const bytes = readFileSync(url);
  assert.equal(sha(bytes), scene.files[view.file]);
  const F = readFCMesh(bytes), H = F.header;
  assert.deepEqual(H.materials.map((m) => m.name), darkSteps().map((_, k) => `road-patch-${k}`));
  for (const m of H.materials) {
    assert.deepEqual([m.alpha, m.wrap, m.base], ['blend', 'clamp', [0, 0, 0, 1]]);
    assert.equal(m.opacityMips.length, 4);
    assert.equal(sha(F.image(m.opacityTex)), view.pictures[`${m.name}-0`]);
  }
  let triangles = 0, most = 0;
  for (const n of H.nodes) {
    const [, i, j] = /^patches:(-?\d+)_(-?\d+)$/.exec(n.name).map(Number);
    let inSquare = 0;
    for (const q of n.parts) {
      const p = F.part(q);
      for (let t = 0; t < p.indices.length; t += 3) {
        const c = [0, 2].map((k) => (p.positions[p.indices[t] * 3 + k] + p.positions[p.indices[t + 1] * 3 + k] + p.positions[p.indices[t + 2] * 3 + k]) / 3);
        if (Math.floor(c[0] / PATCH_CHUNK_M) === i && Math.floor(c[1] / PATCH_CHUNK_M) === j) inSquare++;
      }
      triangles += q.indexCount / 3;
    }
    assert.equal(inSquare, n.parts.reduce((s, q) => s + q.indexCount / 3, 0), `${n.name}: every triangle's middle in its square`);
    most = Math.max(most, inSquare);
  }
  assert.equal(triangles, view.triangles);
  assert.ok(most < 40000, `at most ${most} triangles in a square`);
});
