// The double yellow the web game paints down the middle of its middling road ribbons from about ten
// metres off (waterfront/city-air/shaders.js ROAD_AIR): road-air.mjs lays the two lines as see-through
// bands down each such ribbon's middle, whose picture's mip levels hold the fade-in.
// (drift-guard.spec-node.mjs pins the shader's numbers to AIR_YELLOW's.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SCENE_DIR, CITY_LAYERS } from '../tools/export-scene.mjs';
import { readFCMesh, encodePNG } from '../tools/fcmesh.mjs';
import { yellowPictures, yellowStrip, yellowCover, yellowFadeOfLevel, ribbonWidth, AIR_YELLOW, YELLOW_TEX, YELLOW_LIFT } from '../tools/road-air.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');

test("the bands' picture: nothing at the levels a near pixel reads, .85 from 25 cm a pixel", () => {
  const levels = yellowPictures();
  const W = YELLOW_TEX.width, H = YELLOW_TEX.alongM * YELLOW_TEX.ppm;
  assert.deepEqual([levels[0].width, levels[0].height], [W, H]);
  assert.equal(levels.length, Math.log2(Math.max(W, H)) + 1, 'every level down to one texel');
  levels.forEach((l, L) => assert.deepEqual([l.level, l.width, l.height], [L, Math.max(1, W >> L), Math.max(1, H >> L)]));
  // (a texel footprint of 2^L / ppm metres: 3 and 6 cm show nothing, as the game's smoothstep(.1, .22, px))
  for (const L of [0, 1]) assert.ok(levels[L].grey.every((v) => v === 0), `level ${L}`);
  assert.ok(levels[2].fade > 0 && levels[2].fade < 0.2);
  for (const l of levels.slice(3)) assert.equal(l.fade, AIR_YELLOW.strength);
  // the fade alone, all over each level (the lines' edges are the bands' own)
  for (const l of levels) assert.ok(l.grey.every((v) => v === Math.round(l.fade * 255)), `level ${l.level}`);
});

test("the lines' coverage is the game's filtered coverage: whole inside a line, none in the 8 cm gap or past 15 cm", () => {
  assert.ok(Math.abs(yellowCover(0.1, 0.02) - 1) < 1e-12);
  assert.ok(Math.abs(yellowCover(-0.1, 0.02) - 1) < 1e-12);
  assert.equal(yellowCover(0, 0.02), 0);
  assert.equal(yellowCover(0.2, 0.02), 0);
  assert.ok(Math.abs(yellowCover(0.15, 0.02) - 0.5) < 1e-12, 'half a pixel over the edge');
  assert.ok(Math.abs(yellowCover(0, 0.5) - 0.44) < 1e-12, 'a half-metre pixel: both lines, 22 cm of 50');
  assert.equal(yellowFadeOfLevel(0), 0);
  assert.equal(yellowFadeOfLevel(5), 0.85);
});

/** A flat ribbon `w` wide and `len` long along +z, u 0 at x = 0 to 1 at x = w, v metres along, as two triangles. */
const ribbon = (w, len, y = 2) => ({
  pos: [0, y, 0, w, y, 0, w, y, len, 0, y, len],
  uv: [0, 0, 1, 0, 1, len, 0, len],
  indices: [0, 2, 1, 0, 3, 2],
});

test('two bands, the lines, down the middle of a ribbon 8.5 to 15.5 m wide, from 9 m along, in its plane and lifted', () => {
  const r = ribbon(10, 30), s = yellowStrip(r.pos, r.uv, r.indices);
  assert.ok(Math.abs(ribbonWidth([[0, 0, 0], [10, 0, 0], [10, 0, 30]], [[0, 0], [1, 0], [1, 30]]) - 10) < 1e-9);
  let area = 0;
  for (let i = 0; i < s.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => s.indices[i + k] * 3).map((j) => [s.positions[j], s.positions[j + 2]]);
    area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    // (each triangle in one band, wholly inside the game's lines)
    const mid = (a[0] + b[0] + c[0]) / 3 - 5;
    assert.ok(Math.abs(yellowCover(mid, 1e-6) - 1) < 1e-9, `${mid} m from the middle`);
  }
  assert.ok(Math.abs(area - 2 * 0.11 * 21) < 1e-9, `${area} m2`);
  const uPerM = YELLOW_TEX.ppm / YELLOW_TEX.width;
  for (let v = 0; v < s.positions.length / 3; v++) {
    const [x, y, z] = s.positions.slice(v * 3, v * 3 + 3), [su, sv] = s.uvs.slice(v * 2, v * 2 + 2);
    const a = x - 5, line = AIR_YELLOW.lines.find(([lo, hi]) => a >= lo - 1e-9 && a <= hi + 1e-9);
    assert.ok(line && z >= 9 - 1e-9, `${x}, ${z}`);
    assert.ok(Math.abs(y - (2 + YELLOW_LIFT)) < 1e-12);
    assert.ok(Math.abs(su - (a - line[0]) * uPerM) < 1e-9 && Math.abs(sv - z / YELLOW_TEX.alongM) < 1e-9, "across and along at the picture's texel rate");
    assert.deepEqual(s.normals.slice(v * 3, v * 3 + 3), [0, 1, 0]);
  }
  // the winding of the ribbon's own triangles
  const turn = ([a, b, c]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
  const own = turn([0, 2, 1].map((v) => [r.pos[v * 3], r.pos[v * 3 + 2]]));
  for (let i = 0; i < s.indices.length; i += 3) assert.equal(turn([0, 1, 2].map((k) => s.indices[i + k] * 3).map((j) => [s.positions[j], s.positions[j + 2]])), own);
  for (const w of [8, 15.5, 16, 30]) assert.equal(yellowStrip(...Object.values(ribbon(w, 30))).triangles, 0, `${w} m: no yellow`);
  assert.ok(yellowStrip(...Object.values(ribbon(8.5, 30))).triangles > 0);
  assert.equal(yellowStrip(...Object.values(ribbon(12, 9))).triangles, 0, 'nothing in the first 9 m');
});

test("the city lays the bands over the slice's ribbons in the air layer, with the picture and its levels", (t) => {
  assert.ok(CITY_LAYERS.includes('air'));
  const sceneFile = new URL('scene.json', SCENE_DIR('embarcadero')), cityFile = new URL('city.fcm', SCENE_DIR('embarcadero'));
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8')), rec = scene.city.roadAir;
  assert.equal(rec.source, 'waterfront/city-air/shaders.js');
  assert.deepEqual(rec.look, JSON.parse(JSON.stringify(AIR_YELLOW)));
  const levels = yellowPictures();
  assert.deepEqual(rec.pictures, levels.map((l) => sha(encodePNG(l.width, l.height, 1, l.grey))));
  assert.ok(rec.triangles > 2000, `${rec.triangles} triangles`);
  if (!existsSync(cityFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes), H = city.header;
  const id = H.materials.findIndex((m) => m.name === 'road-air-yellow'), m = H.materials[id];
  assert.ok(id >= 0);
  assert.equal(m.alpha, 'blend');
  assert.deepEqual(m.base, [...AIR_YELLOW.colour, 1]);
  assert.equal(sha(city.image(m.opacityTex)), rec.pictures[0]);
  assert.deepEqual(m.opacityMips.map((i) => sha(city.image(i))), rec.pictures.slice(1));
  let triangles = 0;
  for (const node of H.nodes) for (const p of node.parts) {
    if (p.material !== id) continue;
    assert.match(node.name, /^air_-?\d+_-?\d+$/);
    triangles += city.part(p).indices.length / 3;
  }
  assert.equal(triangles, rec.triangles);
});
