// The road wear the app draws is the game's own (waterfront/street-repairs): the very quads main.js's
// addStreetRepairs makes, each with its patch of an atlas that holds wear.mjs decalMaterial's shader
// at that decal's place: its edge, its pattern, how see-through, the metal of manholes and drains.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { addStreetRepairs } from '../../waterfront/street-repairs/index.js';
import { roadWear } from '../../waterfront/street-repairs/paint.mjs';
import { bakeRoadWear, wearDecals, wearTexel, srNoise, WEAR_MESH, WEAR_MATERIAL, WEAR_TEXEL, WEAR_LOOK, WEAR_SHAPES, WEAR_LIFT } from '../tools/road-wear.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
let made;
const game = () => {
  if (made) return made;
  const core = createDriveCore(slice);
  const repairs = addStreetRepairs({ add() {} }, { world: core.world, roads: slice.roads, routeCurbs: core.curbs, camera: null });
  const mesh = repairs.group.children.find((m) => WEAR_MESH.test(m.name) && m.material?.name === WEAR_MATERIAL);
  return (made = { core, mesh, wear: bakeRoadWear(mesh.geometry) });
};

test("the wear is the game's own mesh: every decal paint.mjs lays, at index.js's corners and lifts, wound to face up", () => {
  const { core, mesh, wear } = game();
  const laid = roadWear(slice.roads);
  assert.equal(wear.decals, laid.length);
  assert.equal(wear.decals, 829);
  assert.deepEqual(wear.counts, { patch: 208, manhole: 54, drain: 13, oil: 538, faded: 16 });
  const pos = mesh.geometry.getAttribute('position');
  const quads = Object.values(wear.parts).flat();
  for (const q of quads) {
    const d = q.decal, v0 = laid.findIndex((l) => Math.hypot(l.c[0] - d.centre[0], l.c[1] - d.centre[1]) < 1e-3 && l.shape === d.shape) ;
    assert.ok(v0 >= 0, 'a decal paint.mjs laid');
    const l = laid[v0];
    assert.deepEqual(d.half.map((h) => Math.fround(h)), l.half.map((h) => Math.fround(h)));
    // (index.js decalMesh: on roadGround, at the mesh's lift and the shape's own)
    for (let k = 0; k < 4; k++) {
      const [x, y, z] = q.positions.slice(k * 3, k * 3 + 3);
      const lift = l.shape === 1 || l.shape === 2 ? 0.0012 : l.shape === 4 ? 0.0008 : 0;
      assert.ok(Math.abs(y - (roadGround(core.world, x, z) + WEAR_LIFT + lift)) < 1e-4, `corner height ${y}`);
    }
    for (let t = 0; t < 6; t += 3) {
      const [a, b, c] = q.indices.slice(t, t + 3).map((i) => q.positions.slice(i * 3, i * 3 + 3));
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      assert.ok(up > 0, 'faces up');
    }
  }
  // the corners are the game's own, float for float
  const all = new Set();
  for (let i = 0; i < pos.count; i++) all.add([pos.getX(i), pos.getY(i), pos.getZ(i)].join());
  for (const q of quads) for (let k = 0; k < 4; k++) assert.ok(all.has(q.positions.slice(k * 3, k * 3 + 3).join()));
});

test("each decal's patch holds the shader at its own texels, in its own place, and none overlaps another", () => {
  const { wear } = game();
  const quads = Object.values(wear.parts).flat();
  const G = WEAR_LOOK.gutter, W = wear.width, H = wear.height;
  assert.equal(W, WEAR_LOOK.atlasWidth);
  const taken = new Uint8Array(W * H);
  for (const q of quads) {
    const { x, y, w, h } = q.rect;
    assert.ok(x >= G && y >= G && x + w + G <= W && y + h + G <= H);
    for (let j = -G; j < h + G; j++) for (let i = -G; i < w + G; i++) {
      const p = (y + j) * W + x + i;
      assert.equal(taken[p], 0, 'patches apart');
      taken[p] = 1;
      if (i < 0 || j < 0 || i >= w || j >= h) assert.equal(wear.opacity[p], 0, 'the gutter is clear');
    }
    // the decal's own texel size, and its corners' uvs on its patch's edges
    const s = WEAR_TEXEL[q.decal.shape];
    assert.equal(w, Math.max(2, Math.ceil((2 * q.decal.half[0]) / s)));
    for (let k = 0; k < 4; k++) {
      const [u, v] = q.uvs.slice(k * 2, k * 2 + 2), [gu, gv] = q.decal.uv[k];
      assert.ok(Math.abs(u * W - (x + (gu > 0 ? w : 0))) < 1e-6 && Math.abs((1 - v) * H - (y + (gv > 0 ? h : 0))) < 1e-6);
    }
  }
  // a texel of each shape is the shader's there, at the decal's own world place
  const fromByte = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  for (const shape of [0, 1, 2, 3, 4]) {
    const q = quads.find((p) => p.decal.shape === shape), d = q.decal, { x, y, w, h } = q.rect;
    const i = Math.floor(w * 0.37), j = Math.floor(h * 0.61);
    const u = -d.half[0] + (i + 0.5) * (2 * d.half[0]) / w, v = -d.half[1] + (j + 0.5) * (2 * d.half[1]) / h;
    const t = wearTexel(d, u, v, WEAR_TEXEL[shape]), p = (y + j) * W + x + i;
    assert.equal(wear.opacity[p], Math.round(Math.min(1, d.alpha * t.a) * 255), `${WEAR_SHAPES[shape]} opacity`);
    assert.ok(Math.abs(fromByte(wear.colour[p * 3]) - Math.min(1, d.colour[0] * t.k)) < 0.004 + d.colour[0] * t.k * 0.02, `${WEAR_SHAPES[shape]} colour`);
  }
  // the world's noise: two oil lines never wear alike
  const oils = quads.filter((q) => q.decal.shape === 3).slice(0, 2).map((q) => Array.from({ length: q.rect.h }, (_, j) => wear.opacity[(q.rect.y + j) * W + q.rect.x + (q.rect.w >> 1)]));
  assert.notDeepEqual(oils[0], oils[1]);
});

test("the shapes read as the game's: ragged patches, round studded manholes with a bright rim, slotted drains, soft oil lines, faded bars", () => {
  for (let k = 0; k < 200; k++) { const n = srNoise(k * 1.37 - 40, 900 - k * 2.11); assert.ok(n >= 0 && n <= 1); }
  const { wear } = game();
  const W = wear.width, quads = Object.values(wear.parts).flat();
  const at = (q, fx, fy) => { const { x, y, w, h } = q.rect; const p = (y + Math.min(h - 1, Math.floor(h * fy))) * W + x + Math.min(w - 1, Math.floor(w * fx)); return { a: wear.opacity[p] / 255, c: wear.colour[p * 3] }; };
  const mean = (q) => { const { x, y, w, h } = q.rect; let s = 0; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) s += wear.opacity[(y + j) * W + x + i]; return s / (w * h * 255); };
  const of = (shape) => quads.filter((q) => q.decal.shape === shape);
  // manholes: whole inside the circle, nothing at the patch's corner, the rim brighter than the lid
  for (const q of of(1)) {
    assert.equal(at(q, 0.5, 0.5).a, 1);
    assert.equal(at(q, 0, 0).a, 0);
    assert.ok(at(q, 0.5, 0.035).c > at(q, 0.5, 0.25).c * 0.9);
  }
  // drains: the frame bright, a slot dark
  for (const q of of(2)) { assert.ok(at(q, 0.5, 0.03).c > at(q, 0.5, 0.5).c || at(q, 0.47, 0.5).c !== at(q, 0.53, 0.5).c); assert.ok(mean(q) > 0.85); }
  // oil lines: soft across, never solid (the black bars a capture made of them)
  for (const q of of(3)) { assert.ok(at(q, 0.5, 0.5).a >= at(q, 0.02, 0.5).a); assert.ok(mean(q) < 0.45); }
  const oilMean = of(3).reduce((s, q) => s + mean(q), 0) / of(3).length;
  assert.ok(oilMean > 0.15 && oilMean < 0.35, `oil ${oilMean}`);
  // patches: a ragged edge, clear at the patch's border, the decal's alpha within
  for (const q of of(0)) { assert.equal(at(q, 0, 0.5).a, 0); assert.ok(at(q, 0.5, 0.5).a <= q.decal.alpha + 1e-9); }
  const filled = of(0).filter((q) => Math.abs(at(q, 0.5, 0.5).a - q.decal.alpha) < 0.01).length;
  assert.ok(filled > of(0).length * 0.8, `${filled} of ${of(0).length} patches whole in the middle`);
  // the faded bars: mostly worn away
  for (const q of of(4)) assert.ok(mean(q) < 0.42 * 0.8);
});

test('the city draws the wear see-through: three looks over one colour and one opacity picture, as the scene records', (t) => {
  const cityFile = new URL('city.fcm', SCENE_DIR('embarcadero')), sceneFile = new URL('scene.json', SCENE_DIR('embarcadero'));
  if (!existsSync(cityFile) || !existsSync(sceneFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes), record = scene.city.roadWear;
  assert.deepEqual(record.decals, { patch: 208, manhole: 54, drain: 13, oil: 538, faded: 16 });
  assert.equal(record.lift, WEAR_LIFT);
  const looks = city.header.materials.map((m, i) => ({ m, i })).filter(({ m }) => m.name.startsWith('road-wear-'));
  assert.deepEqual(looks.map(({ m }) => m.name), ['road-wear-plain', 'road-wear-manhole', 'road-wear-drain']);
  assert.deepEqual(looks.map(({ m }) => m.metallic), [0, 0.55, 0.45]);
  for (const { m } of looks) {
    assert.deepEqual([m.alpha, m.wrap, m.roughness, m.base], ['blend', 'clamp', 0.86, [1, 1, 1, 1]]);
    assert.equal(m.baseTex, looks[0].m.baseTex);
    assert.equal(m.opacityTex, looks[0].m.opacityTex);
  }
  // (the colour picture RGB with no alpha, the opacity grey: PNG colour types 2 and 0)
  const colour = city.image(looks[0].m.baseTex), opacity = city.image(looks[0].m.opacityTex);
  assert.deepEqual([colour[25], opacity[25]], [2, 0]);
  assert.deepEqual([sha(colour), sha(opacity)], [record.pictures.colour, record.pictures.opacity]);
  assert.deepEqual([colour.readUInt32BE(16), colour.readUInt32BE(20)], record.atlas);
  let triangles = 0;
  const ids = new Set(looks.map(({ i }) => i));
  for (const node of city.header.nodes) for (const p of node.parts) if (ids.has(p.material)) {
    assert.match(node.name, /^wear_-?\d+_-?\d+$/);
    triangles += p.indexCount / 3;
    const { normals } = city.part(p);
    for (let k = 1; k < normals.length; k += 3) assert.equal(normals[k], 1);
  }
  assert.equal(triangles, 2 * 829);
});
