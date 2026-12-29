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
import { yellowPictures, yellowStrip, yellowCover, yellowFadeOfLevel, ribbonWidth, AIR_YELLOW, YELLOW_TEX, YELLOW_LIFT, AIR_DARK, ROAD_ANISOTROPY, darkOfLevel, darkPictures, asphaltShare, readPNG } from '../tools/road-air.mjs';
import { readSurfaceScans } from '../tools/capture-surface-scans.mjs';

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
  for (const w of [8, 12.6, 13.8, 14.7, 15.5, 16, 30]) assert.equal(yellowStrip(...Object.values(ribbon(w, 30))).triangles, 0, `${w} m: no yellow`);
  // (only a two-way collector's or an arterial's ribbon, by its gray's red and its alpha: center-line.mjs)
  const r11 = ribbon(11.4, 30), red = (r) => (v) => [r / 255, 1];
  assert.ok(yellowStrip(r11.pos, r11.uv, r11.indices, { colour: red(12) }).triangles > 0, 'a collector');
  assert.equal(yellowStrip(r11.pos, r11.uv, r11.indices, { colour: red(13) }).triangles, 0, 'a residential street');
  assert.equal(yellowStrip(r11.pos, r11.uv, r11.indices, { colour: () => [12 / 255, 0] }).triangles, 0, 'a one-way collector');
  assert.ok(yellowStrip(...Object.values(ribbon(8.5, 30))).triangles > 0);
  assert.equal(yellowStrip(...Object.values(ribbon(12, 9))).triangles, 0, 'nothing in the first 9 m');
});

/** A ribbon `w` wide of `n` quads `step` m long along +z, its corners at `y(z)` high. */
const longRibbon = (w, n, step, y = () => 2) => {
  const pos = [], uv = [], indices = [];
  for (let k = 0; k <= n; k++) { const z = k * step; pos.push(0, y(z), z, w, y(z), z); uv.push(0, z, 1, z); }
  for (let k = 0; k < n; k++) { const a = k * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  return { pos, uv, indices };
};
const areaOf = (s) => {
  let area = 0;
  for (let i = 0; i < s.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => s.indices[i + k] * 3).map((j) => s.positions.slice(j, j + 3));
    const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k]);
    area += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return area;
};

test('pieces of a band meet edge to edge and are joined where the road under them is flat: a long even run takes one quad a line', () => {
  const flat = longRibbon(12, 20, 3), s = yellowStrip(flat.pos, flat.uv, flat.indices);
  assert.ok(s.pieces >= 2 * 2 * 17, `${s.pieces} pieces`);
  // (51 m from 9 m along: 60 m at most a joined piece, so one or two a line)
  assert.ok(s.triangles <= 2 * 2 * 2, `${s.triangles} triangles`);
  assert.ok(Math.abs(areaOf(s) - 2 * 0.11 * 51) < 1e-6, `${areaOf(s)} m2`);
  const unjoined = yellowStrip(flat.pos, flat.uv, flat.indices, { mergeM: 0 });
  assert.ok(unjoined.triangles > 4 * s.triangles);
  // a crest of 5 cm at 30 m along: the pieces either side stay apart, and every corner stays 2 cm over its road
  const crest = longRibbon(12, 20, 3, (z) => 2 + 0.05 * Math.max(0, 1 - Math.abs(z - 30) / 3)), c = yellowStrip(crest.pos, crest.uv, crest.indices);
  assert.ok(c.triangles > s.triangles);
  for (let v = 0; v < c.positions.length / 3; v++) {
    const [, y, z] = c.positions.slice(v * 3, v * 3 + 3), road = 2 + 0.05 * Math.max(0, 1 - Math.abs(z - 30) / 3);
    assert.ok(Math.abs(y - road - YELLOW_LIFT) < 0.003 + 1e-9, `${z}: ${(y - road).toFixed(4)} m over the road`);
  }
  // a gentle bend: still joined, its corners within 3 mm of the cut ones
  const bend = longRibbon(12, 20, 3);
  for (let k = 0; k < bend.pos.length; k += 3) bend.pos[k] += 0.0004 * bend.pos[k + 2] ** 2;
  const b = yellowStrip(bend.pos, bend.uv, bend.indices);
  assert.ok(b.triangles < unjoined.triangles && Math.abs(areaOf(b) - 2 * 0.11 * 51) < 0.05, `${b.triangles} triangles, ${areaOf(b)} m2`);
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

test("the road picture's darker levels: each the plain level, averaged in linear light, times the game's far darkening where it is read", () => {
  // (level L is read where a far pixel's long side is texel 2^L times the anisotropy)
  const texelM = 3 / 1024;
  assert.equal(darkOfLevel(0, texelM), 0);
  assert.equal(darkOfLevel(1, texelM), 0, '4.7 cm: none');
  const at = (px) => AIR_DARK.strength * (((t) => t * t * (3 - 2 * t))(Math.max(0, Math.min(1, (px - 0.05) / 0.4))));
  for (let L = 0; L < 11; L++) assert.ok(Math.abs(darkOfLevel(L, texelM) - at(texelM * 2 ** L * ROAD_ANISOTROPY)) < 1e-12, `level ${L}`);
  assert.equal(darkOfLevel(5, texelM), 0.24, '75 cm and on: the whole 24 %');
  assert.equal(asphaltShare([0.1, 0.1, 0.09]), 1);
  assert.ok(asphaltShare([0.3, 0.28, 0.25]) < 0.75 && asphaltShare([0.5, 0.5, 0.5]) === 0);
  // a picture of two greys in stripes: level 1 their average in linear light, then each level that times its darkening
  const W = 8, rgb = new Uint8Array(W * W * 3);
  for (let i = 0; i < W * W; i++) rgb.fill(i % 2 ? 200 : 40, i * 3, i * 3 + 3);
  const lin = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4, srgb = (v) => Math.round((1.055 * v ** (1 / 2.4) - 0.055) * 255);
  const mean = (lin(200) + lin(40 / 255 * 255) * 0 + (40 / 255 <= 0.04045 ? 40 / 255 / 12.92 : lin(40))) / 2;
  const levels = darkPictures(rgb, W, W, 0.1);
  assert.deepEqual(levels.map((l) => [l.level, l.width, l.height]), [[1, 4, 4], [2, 2, 2], [3, 1, 1]]);
  for (const l of levels) {
    assert.ok(Math.abs(l.dark - darkOfLevel(l.level, 0.1)) < 1e-12);
    for (const v of l.rgb) assert.ok(Math.abs(v - srgb(mean * (1 - l.dark))) <= 1, `level ${l.level}: ${v}`);
  }
  // a PNG read back is the picture
  assert.deepEqual([...readPNG(encodePNG(W, W, 3, rgb)).px], [...rgb]);
});

test("the city's uv ribbons wear the scan with its darker levels; the junctions, the freeways and the roads without uvs keep the plain picture", (t) => {
  const sceneFile = new URL('scene.json', SCENE_DIR('embarcadero')), cityFile = new URL('city.fcm', SCENE_DIR('embarcadero'));
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8')), rec = scene.city.roadAir.dark;
  assert.deepEqual(rec.look, JSON.parse(JSON.stringify(AIR_DARK)));
  assert.equal(rec.anisotropy, ROAD_ANISOTROPY);
  const { record, files } = readSurfaceScans();
  const picture = readPNG(files.get('asphalt/colour'));
  assert.ok(Math.abs(rec.texelM - record.scans.asphalt.sizeM / picture.width) < 1e-6);
  const levels = darkPictures(picture.px, picture.width, picture.height, record.scans.asphalt.sizeM / picture.width);
  assert.deepEqual(rec.pictures, levels.map((l) => sha(encodePNG(l.width, l.height, 3, l.rgb))));
  assert.deepEqual(rec.levels.map((l) => l[2]), levels.map((l) => Math.round(l.dark * 1e4) / 1e4));
  assert.ok(rec.materials.length >= 4);
  if (!existsSync(cityFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes), H = city.header;
  const air = new Set();
  H.materials.forEach((m, i) => {
    if (!m.baseMips) return;
    air.add(i);
    assert.match(m.name, /^road-\d+-air$/);
    assert.ok(rec.materials.includes(m.name));
    assert.equal(sha(city.image(m.baseTex)), sha(files.get('asphalt/colour')), `${m.name}: the scan's own picture at level 0`);
    assert.deepEqual(m.baseMips.map((k) => sha(city.image(k))), rec.pictures, `${m.name}: the darker levels`);
    // (the same road colour as the plain material's, where the rest of the road has that colour too)
    const plain = H.materials.find((p) => p.name === m.name.replace(/-air$/, ''));
    if (plain) { assert.ok(!plain.baseMips); assert.deepEqual(m.base, plain.base); }
  });
  assert.equal(air.size, rec.materials.length);
  let ribbons = 0;
  for (const node of H.nodes) for (const p of node.parts) {
    if (!air.has(p.material)) continue;
    assert.match(node.name, /^chunk_/, 'the tiles\' own roads, not the junctions\' layer');
    ribbons += city.part(p).indices.length / 3;
  }
  assert.ok(ribbons > 50000, `${ribbons} ribbon triangles`);
});
