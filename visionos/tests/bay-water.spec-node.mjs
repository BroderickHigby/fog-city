// The bay's water as the app draws it, from the web game's own water shader (tools/bay-water.mjs):
// its waves from the game's slope picture, the water's own body by the game's distance from the
// shore laid in levels round the course, the far mirror's cap folded into the sky it reflects, and
// the export's bay.fcm that carries them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  bayStale, readBay, missingGameLines, gameSlopes, tileSlope, bodyLevels, bayBody, bayLook, bayPack, levelPart,
  mirrorShare, fresnel, baySkyPixels, shoreField,
  WAVES, WAVE_LIGHT_MAX, BODY_LEVELS, BAY_CELL_M, BAY_REGION, BAY_Y, BAY_PACK_FILE, BAY_SPECULAR, BAY_FORMAT, BAY_FORMAT_VERSION, BAY_SKY_PICTURE, BAY_SKY_SCALE,
} from '../tools/bay-water.mjs';
import { acesFilmic, acesFilmicInverse } from '../../waterfront/art/tonemap.js';
import { readPNG } from '../tools/road-air.mjs';

const root = new URL('../../', import.meta.url);
const sceneDir = new URL('visionos/FogCityVision/Resources/Scene/embarcadero/', root);
const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

test("the bay's pictures are the game's water as it stands now, drifting with the look's wind", async () => {
  assert.deepEqual(missingGameLines(), [], "the game's water has changed: read it again");
  assert.equal(bayStale(), null, 'run node visionos/tools/bay-water.mjs');
  const { record, normal, light } = readBay();
  assert.equal(record.format, BAY_FORMAT);
  assert.equal(record.formatVersion, BAY_FORMAT_VERSION);
  assert.equal(record.weather, 'clear');
  assert.equal(record.sky.file, BAY_SKY_PICTURE);
  for (const [bytes, channels] of [[normal, 3], [light, 1]]) {
    const pic = readPNG(bytes);
    assert.deepEqual([pic.width, pic.height, pic.channels], [WAVES.px, WAVES.px, channels]);
  }
  // (atmosphere.js: the swell's phase steps against the low wind's direction times 0.9 k a metre a second, k = min(1.4, 0.35 + 0.12 |wind|))
  const { PRESETS } = await import('../../waterfront/art/presets.js');
  const wind = PRESETS.clear.clouds.wind.low, wl = Math.hypot(...wind), k = Math.min(1.4, 0.35 + wl * 0.12);
  assert.deepEqual(record.wind, wind);
  record.waves.driftMps.forEach((v, i) => assert.ok(Math.abs(v - wind[i] / wl * 0.9 * k) < 1e-4, `drift ${record.waves.driftMps}`));
  // (the look's water after the day: the clear preset's deep colour, near roughness and the far mirror's cap)
  const look = await bayLook();
  assert.equal(record.water.deep, look.water.deep);
  assert.equal(record.water.roughNear, 0.06);
  assert.equal(record.air.fresnelFar, 0.32);
});

test("the waves are the game's own slopes, a tile that repeats without a seam, with the wave faces' light", async () => {
  const { record, normal, light } = readBay();
  const slopes = await gameSlopes(), waves = record.water.waves, { tileM, px } = WAVES;
  // (every layer is a whole fraction of the tile: the slope at one edge is the slope at the other)
  for (const t of [0, 31.7, 120.25, 250]) {
    const a = tileSlope(slopes, 0, t, waves), b = tileSlope(slopes, tileM, t, waves);
    const c = tileSlope(slopes, t, 0, waves), d = tileSlope(slopes, t, tileM, waves);
    a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6 && Math.abs(c[i] - d[i]) < 1e-6, `seam at ${t}`));
  }
  const n = readPNG(normal), l = readPNG(light), wind = [0.71 / Math.hypot(0.71, -0.42), -0.42 / Math.hypot(0.71, -0.42)];
  let checked = 0;
  for (let j = 3; j < px; j += 173) for (let i = 5; i < px; i += 151) {
    const x = (i + 0.5) / px * tileM, z = (j + 0.5) / px * tileM, s = tileSlope(slopes, x, z, waves);
    // (water.js: N = normalize(-slope.x, 1, -slope.y); in the picture's frame, u along +x and v north, -z)
    const want = [-s[0], s[1], 1], len = Math.hypot(...want);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(n.px[(j * px + i) * 3 + k] / 255 - (want[k] / len * 0.5 + 0.5)) <= 0.6 / 255, `normal at ${i},${j}`);
    const dw = Math.min(0.26, Math.max(-0.26, (s[0] * wind[0] + s[1] * wind[1]) * 4));
    assert.ok(Math.abs(l.px[j * px + i] / 255 - srgb((1.12 + dw) / 1.12 / WAVE_LIGHT_MAX)) <= 0.6 / 255, `light at ${i},${j}`);
    checked++;
  }
  assert.ok(checked >= 30);
  // (the waves lean as the game's do: a few degrees on the whole, never past twenty)
  assert.ok(record.waves.meanTiltDeg > 1 && record.waves.meanTiltDeg < 5, `mean tilt ${record.waves.meanTiltDeg}`);
  assert.ok(record.waves.mostTiltDeg < 20);
});

test("the body is the game's body by its distance from the shore, laid in levels from the shore out that cover the field once", async () => {
  const look = await bayLook(), { record } = readBay();
  const levels = await bodyLevels({ deep: look.deep, body: look.air.body });
  assert.equal(levels.colour.length, BODY_LEVELS);
  levels.colour.forEach((c, j) => c.forEach((v, k) => assert.ok(Math.abs(v - record.body.colours[j][k]) < 1e-5, `level ${j}`)));
  // every square of the field in exactly one rectangle of its own level
  const [x0, z0, x1, z1] = BAY_REGION, C = BAY_CELL_M;
  let area = 0;
  const seen = new Uint8Array(levels.nx * levels.nz);
  levels.rects.forEach((rects, L) => rects.forEach(([a, b, c, d]) => {
    area += (c - a) * (d - b);
    for (let z = b; z < d; z += C) for (let x = a; x < c; x += C) {
      const cell = ((z - z0) / C) * levels.nx + (x - x0) / C;
      assert.equal(seen[cell], 0, 'a square in two rectangles'); seen[cell] = 1;
      assert.equal(levels.level[cell], L);
    }
  }));
  assert.equal(area, (x1 - x0) * (z1 - z0));
  // (green-grey by the shore, blue-grey offshore: the first level greener than blue, the far body bluer)
  const first = levels.colour[0], far = levels.far;
  assert.ok(first[1] > first[2], `near shore ${first}`);
  assert.ok(far[2] > far[1], `far ${far}`);
  // a level's colour is near each of its squares' own (in sRGB levels of 255, as the eye sees a step)
  assert.ok(levels.stats.meanMiss < 1, `mean miss ${levels.stats.meanMiss}`);
  assert.ok(levels.stats.mostMiss < 8, `most miss ${levels.stats.mostMiss}`);
  // (the field's distance off the Ferry Building is about a hundred metres; mid-bay toward Alcatraz, past the field's reach)
  const { at } = await shoreField();
  assert.ok(at(200, 0) > 60 && at(200, 0) < 200, `off the Ferry Building: ${at(200, 0)}`);
  assert.equal(at(-2000, -2500), 1e4);
  const body = bayBody({ shore: 1e4, x: 0, z: -3000, deep: look.deep });
  body.forEach((v, k) => assert.ok(Math.abs(v - far[k]) < 1e-9));
});

test("the bay's sky is the sky in the game's scene light, lowered where the game caps its far mirror, mirrored below the horizon", () => {
  // (the water that reflects the sky 1.2 degrees up lies 240 m off: the game's whole mirror)
  assert.equal(mirrorShare(Math.atan(5 / 240), 0.32), 1);
  assert.equal(mirrorShare(0.8, 0.32), 1);
  // (at 4.5 km and past it, the game caps its mirror at 0.32 of the light)
  const el = Math.atan(5 / 5000), F = fresnel(Math.sin(el));
  assert.ok(Math.abs(mirrorShare(el, 0.32) - 0.32 / F) < 1e-9);
  // the picture: the scene's light under the tone curve, less the body, times that share above the
  // horizon and BAY_SKY_SCALE; below it, the row as far above mirrored
  const W = 2, H = 8, px = new Uint8Array(W * H * 4), body = [0.03, 0.05, 0.06];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set([150 + y * 10, 170 + y * 6, 200 + y * 4, 255], (y * W + x) * 4);
  const out = baySkyPixels(px, W, H, { body, fresnelFar: 0.32 });
  const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  for (let y = 0; y < H / 2; y++) {
    const e = (0.5 - (y + 0.5) / H) * Math.PI, i = y * W * 4, j = (H - 1 - y) * W * 4;
    const scene = acesFilmicInverse([0, 1, 2].map((k) => lin(px[i + k])));
    // (through the game's tone curve, the scene's light is the picture's again)
    acesFilmic(scene).forEach((v, k) => assert.ok(Math.abs(v - lin(px[i + k])) < 2e-3, `row ${y} round trip`));
    for (let k = 0; k < 3; k++) {
      const want = Math.max(0, scene[k] - body[k]) * mirrorShare(e, 0.32) * BAY_SKY_SCALE;
      assert.equal(out[i + k], Math.round(srgb(Math.min(1, want)) * 255), `row ${y}`);
      assert.equal(out[j + k], out[i + k], `row ${H - 1 - y} mirrors row ${y}`);
    }
  }
  const { record } = readBay();
  assert.equal(record.sky.scale, BAY_SKY_SCALE);
});

test("the export carries the bay's squares in bay.fcm, each level's material black and glowing with its body times the wave light", async () => {
  const scene = JSON.parse(readFileSync(new URL('scene.json', sceneDir), 'utf8'));
  assert.ok(scene.bay, 'scene.json has no bay: run node visionos/tools/export-scene.mjs');
  const { view } = await bayPack();
  assert.deepEqual(scene.bay, view, 'the scene is not the bay as it stands: run node visionos/tools/export-scene.mjs');
  assert.equal(view.file, BAY_PACK_FILE);
  assert.equal(view.y, BAY_Y);
  assert.ok(view.farY < view.y);
  const file = new URL(view.file, sceneDir);
  if (!existsSync(file)) return; // (bay.fcm is not committed: the export makes it)
  const bytes = readFileSync(file), len = bytes.readUInt32LE(4), head = JSON.parse(bytes.subarray(8, 8 + len).toString('utf8'));
  const { record } = readBay();
  assert.deepEqual(head.materials.map((m) => m.name), view.materials);
  head.materials.forEach((m, j) => {
    const colour = j < BODY_LEVELS ? record.body.colours[j] : record.body.far;
    assert.deepEqual(m.base, [0, 0, 0, 1]);
    m.emissive.forEach((v, k) => assert.ok(Math.abs(v - colour[k] * WAVE_LIGHT_MAX) < 1e-5, m.name));
    assert.equal(m.specular, BAY_SPECULAR);
    assert.equal(m.roughness, record.water.roughNear);
    assert.equal(head.images[m.normalTex].name, record.waves.normal);
    assert.equal(head.images[m.emissiveTex].name, record.waves.light);
  });
  const node = head.nodes.find((n) => n.name === view.node);
  assert.equal(node.parts.length, BODY_LEVELS);
  assert.equal(node.parts.reduce((a, p) => a + p.indexCount / 3, 0), view.triangles);
  // (each square faces up: wound counterclockwise seen from above, its uv the world's over the tile)
  const part = levelPart([[100, 200, 120, 260]], 0);
  const p = (i) => [part.positions[i * 3], part.positions[i * 3 + 2]];
  const [a, b, c] = [0, 1, 2].map((k) => p(part.indices[k]));
  assert.ok((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0, 'facing up');
  assert.deepEqual([...part.uvs.slice(0, 2)], [Math.fround(100 / WAVES.tileM), Math.fround(-200 / WAVES.tileM)]);
});
