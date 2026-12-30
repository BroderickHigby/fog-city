// The green bike lanes the app draws are the game's own (waterfront/street-repairs): the very quads
// main.js's addStreetRepairs makes, each with its patch of an atlas that holds wear.mjs
// greenLaneMaterial's shader at that stripe's place: paler wheel lines with the asphalt through in
// spots, a darker kerb side, a mottled film, chipped edges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { addStreetRepairs } from '../../waterfront/street-repairs/index.js';
import { northboundBikeLane, plazaBikeLane, donCheePocket, pier35Crosswalk, pier35StopLine } from '../../waterfront/street-repairs/paint.mjs';
import { LANE_GREEN } from '../../waterfront/street-repairs/wear.mjs';
import { bakeGreenLane, greenTexel, GREEN_MESH, GREEN_MATERIAL, GREEN_LOOK } from '../tools/green-lane.mjs';
import { Color } from 'three';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const fromByte = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
let made;
const game = () => {
  if (made) return made;
  const core = createDriveCore(slice);
  const repairs = addStreetRepairs({ add() {} }, { world: core.world, roads: slice.roads, routeCurbs: core.curbs, camera: null });
  const mesh = repairs.group.children.find((m) => GREEN_MESH.test(m.name) && m.material?.name === GREEN_MATERIAL);
  return (made = { core, mesh, green: bakeGreenLane(mesh.geometry) });
};

test("the green lanes are the game's own mesh: every green stripe paint.mjs lays, at index.js's corners, in LANE_GREEN, wound to face up", () => {
  const { core, green } = game();
  // (index.js addStreetRepairs: the bike lane, since Dec 24 the plaza's bike lane, the Don Chee pocket, the Pier 35 crosswalk
  // and stop line; the green of them)
  const crosswalk = pier35Crosswalk(slice.roads);
  const laid = [...northboundBikeLane(core.curbs?.segments ?? [], { skip: crosswalk.band }).stripes, ...plazaBikeLane(slice.roads).stripes, ...donCheePocket(slice.roads).stripes, ...crosswalk.stripes, ...pier35StopLine(slice.roads)]
    .filter((q) => q.color === 'green' && Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) >= 1e-3);
  assert.equal(green.stripes, laid.length);
  // (794 along the northbound lane and the pocket, 140 more along the plaza's lane)
  assert.equal(green.stripes, 934);
  const want = new Color(LANE_GREEN);
  for (const q of green.quads) {
    const s = q.stripe, l = laid.find((p) => Math.hypot((p.a[0] + p.b[0]) / 2 - s.centre[0], (p.a[1] + p.b[1]) / 2 - s.centre[1]) < 1e-3);
    assert.ok(l, 'a stripe paint.mjs laid');
    assert.ok(Math.abs(s.half[0] - l.width / 2) < 1e-6 && Math.abs(2 * s.half[1] - Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1])) < 1e-4);
    assert.deepEqual(s.colour.map((c) => Math.fround(c)), [want.r, want.g, want.b].map((c) => Math.fround(c)));
    // (each triangle wound counter-clockwise seen from above, as paintGeometry winds it)
    const P = s.corners;
    for (let k = 0; k < 6; k += 3) {
      const [a, b, c] = [q.indices[k], q.indices[k + 1], q.indices[k + 2]].map((i) => P[i]);
      assert.ok((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]) < 0, 'faces up');
    }
    // (the world is the stripe's: +u runs toward the kerb, its metres the stripe's)
    const [x0, z0] = s.at(-s.half[0], -s.half[1]), [x1, z1] = s.at(s.half[0], s.half[1]);
    // (the corners are floats: a millimetre's slack a kilometre out)
    assert.ok(Math.hypot(x0 - P[0][0], z0 - P[0][2]) < 1e-3 && Math.hypot(x1 - P[2][0], z1 - P[2][2]) < 1e-3);
  }
});

test("each stripe's patch holds the shader at its own texels, in its own place, and none overlaps another", () => {
  const { green } = game();
  const G = GREEN_LOOK.gutter, W = green.width, H = green.height;
  assert.equal(W, GREEN_LOOK.atlasWidth);
  const taken = new Uint8Array(W * H);
  for (const q of green.quads) {
    const { x, y, w, h } = q.rect, s = q.stripe;
    assert.ok(x >= G && y >= G && x + w + G <= W && y + h + G <= H);
    for (let j = -G; j < h + G; j++) for (let i = -G; i < w + G; i++) {
      const p = (y + j) * W + x + i;
      assert.equal(taken[p], 0, 'patches apart');
      taken[p] = 1;
      if (i < 0 || j < 0 || i >= w || j >= h) assert.equal(green.opacity[p], 0, 'the gutter is clear');
    }
    assert.equal(w, Math.max(2, Math.ceil((2 * s.half[0]) / GREEN_LOOK.texelM)));
    for (let k = 0; k < 4; k++) {
      const [u, v] = q.uvs.slice(k * 2, k * 2 + 2), [gu, gv] = s.uv[k];
      assert.ok(Math.abs(u * W - (x + (gu > 0 ? w : 0))) < 1e-6 && Math.abs((1 - v) * H - (y + (gv > 0 ? h : 0))) < 1e-6);
    }
  }
  // texels here and there are the shader's, at the stripe's own world place
  for (const q of green.quads.filter((_, k) => k % 97 === 0)) {
    const s = q.stripe, { x, y, w, h } = q.rect, du = (2 * s.half[0]) / w, dv = (2 * s.half[1]) / h;
    for (const [fi, fj] of [[0.5, 0.5], [0.13, 0.7], [0.97, 0.2]]) {
      const i = Math.floor(w * fi), j = Math.floor(h * fj), p = (y + j) * W + x + i;
      const t = greenTexel(s, -s.half[0] + (i + 0.5) * du, -s.half[1] + (j + 0.5) * dv, du);
      assert.equal(green.opacity[p], Math.round(Math.min(1, t.a) * 255));
      for (let c = 0; c < 3; c++) assert.ok(Math.abs(fromByte(green.colour[p * 3 + c]) - t.rgb[c]) < 0.003 + t.rgb[c] * 0.02, 'colour');
    }
  }
  // the world's noise: two stripes never wear alike
  const rows = green.quads.slice(0, 2).map((q) => Array.from({ length: q.rect.h }, (_, j) => green.colour[((q.rect.y + j) * W + q.rect.x + (q.rect.w >> 2)) * 3 + 1]));
  assert.notDeepEqual(rows[0], rows[1]);
});

test("the lanes read as the game's: green, paler and bare along two wheel lines, darker toward the kerb, chipped at the sides", () => {
  const { green } = game();
  const W = green.width, green0 = new Color(LANE_GREEN);
  // across each stripe, by twentieths: mean colour (linear) and opacity
  const bins = Array.from({ length: 20 }, () => ({ r: 0, g: 0, b: 0, a: 0, n: 0, bare: 0 }));
  for (const q of green.quads) {
    const { x, y, w, h } = q.rect;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const p = (y + j) * W + x + i, bin = bins[Math.min(19, Math.floor(((i + 0.5) / w) * 20))];
      const r = fromByte(green.colour[p * 3]), g = fromByte(green.colour[p * 3 + 1]), b = fromByte(green.colour[p * 3 + 2]);
      bin.r += r; bin.g += g; bin.b += b; bin.a += green.opacity[p] / 255; bin.n++;
      // (asphalt through: the green at least two thirds of the way to the grey, darker than any whole green)
      if (g < 0.25) bin.bare++;
    }
  }
  const mean = bins.map((b) => ({ r: b.r / b.n, g: b.g / b.n, b: b.b / b.n, a: b.a / b.n, bare: b.bare / b.n }));
  // mid-lane: the game's green, nearly whole, no asphalt through
  const mid = mean[10];
  assert.ok(mid.g > green0.g * 0.85 && mid.g < green0.g * 1.15 && mid.g > mid.r * 2.5, `mid ${JSON.stringify(mid)}`);
  assert.ok(mid.a > 0.93 && mid.bare < 0.02, `mid ${mid.a} ${mid.bare}`);
  // the wheel lines (.42 of the half width out each side, twentieths 5 and 14): asphalt through in spots
  for (const k of [5, 14]) assert.ok(mean[k].bare > 0.08 && mean[k].bare > mid.bare * 5, `wheel line ${k}: ${mean[k].bare}`);
  // and paler between the spots (the scuffed film: more red and blue in it)
  for (const k of [4, 15]) assert.ok(mean[k].r > mid.r * 1.08 && mean[k].b > mid.b * 1.08, `wheel line ${k}: ${JSON.stringify(mean[k])}`);
  // the kerb side (+u, the last twentieths) darker than the far side
  assert.ok(mean[18].g < mean[1].g * 0.9, `kerb ${mean[18].g} far ${mean[1].g}`);
  // the sides chipped: the outer twentieths partly gone, the very edge mostly
  for (const k of [0, 19]) assert.ok(mean[k].a < 0.75 && mean[k].a > 0.1, `edge ${k}: ${mean[k].a}`);
});

test('the city draws the green see-through over one colour and one opacity picture, beside the street repairs\' worn lines, as the scene records', (t) => {
  const cityFile = new URL('city.fcm', SCENE_DIR('embarcadero')), sceneFile = new URL('scene.json', SCENE_DIR('embarcadero'));
  if (!existsSync(cityFile) || !existsSync(sceneFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes), record = scene.city.bikeLane;
  assert.equal(record.stripes, 934);
  assert.deepEqual(record.look, GREEN_LOOK);
  const i = city.header.materials.findIndex((m) => m.name === 'bike-lane-green'), m = city.header.materials[i];
  assert.deepEqual([m.alpha, m.wrap, m.roughness, m.metallic, m.base], ['blend', 'clamp', 0.78, 0, [1, 1, 1, 1]]);
  const colour = city.image(m.baseTex), opacity = city.image(m.opacityTex);
  assert.deepEqual([colour[25], opacity[25]], [2, 0]);
  assert.deepEqual([sha(colour), sha(opacity)], [record.pictures.colour, record.pictures.opacity]);
  assert.deepEqual([colour.readUInt32BE(16), colour.readUInt32BE(20)], record.atlas);
  const lines = new Set(city.header.materials.map((x, k) => (x.paint === 'repairs' ? k : -1)).filter((k) => k >= 0));
  assert.deepEqual([...lines].map((k) => city.header.materials[k].name).sort(), ['repair-paint-red', 'repair-paint-white']);
  let triangles = 0, lineTriangles = 0;
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (p.material !== i && !lines.has(p.material)) continue;
    assert.match(node.name, /^bike_-?\d+_-?\d+$/);
    if (p.material === i) triangles += p.indexCount / 3; else lineTriangles += p.indexCount / 3;
    const { normals } = city.part(p);
    for (let k = 1; k < normals.length; k += 3) assert.equal(normals[k], 1);
  }
  assert.equal(triangles, 2 * record.stripes);
  assert.ok(lineTriangles > record.lineTriangles.white + record.lineTriangles.red, 'the lines cut into the film\'s metres');
});
