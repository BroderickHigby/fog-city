// The road the app draws carries the web game's asphalt scan as the game's shader lays it: the
// pictures capture-surface-scans.mjs made are the game's scans read by its shader's numbers, and the
// exported city lays them on the road colours the game lays them on, at the game's metres.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { surfaceScansStale, readSurfaceScans, scanPictures, surfaceScanSpecs, asphaltWeight, COLOUR_SCALE } from '../tools/capture-surface-scans.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');

test("the road's scan pictures are what the game's scans and shader make now", () => {
  assert.equal(surfaceScansStale(), null, 'run node visionos/tools/capture-surface-scans.mjs');
  const { record } = readSurfaceScans();
  const spec = surfaceScanSpecs().asphalt;
  assert.deepEqual([record.scans.asphalt.sizeM, record.scans.asphalt.mean, record.scans.asphalt.strength], [spec.sizeM, spec.mean, spec.strength]);
  assert.equal(record.scans.asphalt.sizeM, 3, "the game's asphalt repeats every 3 m");
  // (the clamp at 2 is reached: the factor's top, 1 + .85, is held in the picture over COLOUR_SCALE)
  assert.equal(record.scans.asphalt.stats.maxFactor, 1.85);
  assert.ok(record.scans.asphalt.stats.meanFactor > 0.8 && record.scans.asphalt.stats.meanFactor < 1.05);
});

test("the pictures hold the shader's numbers: the albedo over its mean, the slope at its strength, the occlusion, roughness and metal held", () => {
  const spec = { sizeM: 3, mean: [0.1, 0.2, 0.4], strength: 0.55 };
  // four texels: the albedo at the mean, white, black and mid grey; the normals flat, tipped to +x, tipped to +y, down
  const albedo = Uint8Array.from([
    0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255,
  ]);
  const toByte = (lin) => Math.round(255 * (lin <= 0.0031308 ? lin * 12.92 : 1.055 * lin ** (1 / 2.4) - 0.055));
  const fromByte = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  // (texel 0: a colour whose linear value is the mean in each channel, as near as a byte comes)
  const atMean = spec.mean.map((m) => toByte(m));
  albedo.set(atMean, 0);
  const normal = Uint8Array.from([128, 128, 255, 255, 255, 128, 128, 255, 128, 255, 128, 255, 128, 128, 0, 255]);
  const orm = Uint8Array.from([255, 128, 0, 255, 0, 0, 255, 255, 255, 255, 13, 255, 102, 200, 6, 255]);
  const got = scanPictures({ albedo, normal, orm, width: 4, height: 1 }, spec);
  const factor = (b, k) => 1 + (Math.min(2, Math.max(0.25, fromByte(b) / spec.mean[k])) - 1) * 0.85;
  for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++)
    assert.equal(got.colour[i * 3 + k], toByte(factor(albedo[i * 4 + k], k) / COLOUR_SCALE), `colour ${i}.${k}`);
  // at the mean the factor is 1 (half, in the picture); white is held at 2 (1.85); black at .25 (.3625)
  assert.deepEqual([...got.colour.slice(0, 3)].map((b) => Math.abs(fromByte(b) * COLOUR_SCALE - 1) < 0.03), [true, true, true]);
  assert.deepEqual([...got.colour.slice(3, 6)], [toByte(0.925), toByte(0.925), toByte(0.925)]);
  assert.deepEqual([...got.colour.slice(6, 9)], [toByte(0.18125), toByte(0.18125), toByte(0.18125)]);
  // the normals: flat stays up; a full tip to +x is .55 of a slope over a height held at .2; +y in
  // the game's frame (world +z) is -y in the app's (its v runs to -z); one pointing down is held up
  const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
  const enc = (v) => v.map((c) => Math.round(255 * (c + 1) / 2));
  const s = (b) => (b / 255) * 2 - 1;
  assert.deepEqual([...got.normal.slice(0, 3)], enc(unit([s(128) * 0.55, -s(128) * 0.55, 1])));
  assert.deepEqual([...got.normal.slice(3, 6)], enc(unit([0.55, -s(128) * 0.55, 0.2])));
  assert.deepEqual([...got.normal.slice(6, 9)], enc(unit([s(128) * 0.55, -0.55, 0.2])));
  assert.deepEqual([...got.normal.slice(9, 12)], enc(unit([s(128) * 0.55, -s(128) * 0.55, 0.2])));
  assert.ok(got.normal[7] < 128, 'the game\'s +y turned to the app\'s -y');
  // occlusion mix(1, r, .4), roughness clamp(g, .54, .98), metal min(b, .05)
  const byte = (v) => Math.round(v * 255);
  assert.deepEqual([...got.orm.slice(0, 3)], [255, byte(0.54), 0]);
  assert.deepEqual([...got.orm.slice(3, 6)], [byte(0.6), byte(0.54), byte(0.05)]);
  assert.deepEqual([...got.orm.slice(6, 9)], [255, byte(0.98), 13]);
  assert.deepEqual([...got.orm.slice(9, 12)], [byte(1 - 0.4 * (1 - 102 / 255)), byte(200 / 255), 6]);
});

const cityFile = new URL('city.fcm', SCENE_DIR('embarcadero'));
const sceneFile = new URL('scene.json', SCENE_DIR('embarcadero'));

test('the city lays the scan on the road colours the game lays it on, in the game\'s metres, with tangents along +x', (t) => {
  if (!existsSync(cityFile) || !existsSync(sceneFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes);
  const { record, files } = readSurfaceScans();
  const sizeM = record.scans.asphalt.sizeM;
  const roads = city.header.materials.map((m, i) => ({ m, i })).filter(({ m }) => /^road-\d+$/.test(m.name));
  assert.ok(roads.length >= 5);
  const scanned = new Set();
  for (const { m, i } of roads) {
    if (m.scan === 'asphalt') {
      // the road's own colour is the tint, doubled for the picture's half; the game lays all of the scan on it
      const colour = m.base.slice(0, 3).map((v) => v / COLOUR_SCALE);
      assert.ok(asphaltWeight(colour) >= 0.999, `${m.name}: the game lays the scan in full`);
      assert.equal(sha(city.image(m.baseTex)), sha(files.get('asphalt/colour')), `${m.name} colour picture`);
      assert.equal(sha(city.image(m.normalTex)), sha(files.get('asphalt/normal')), `${m.name} normal picture`);
      assert.equal(sha(city.image(m.mrTex)), sha(files.get('asphalt/orm')), `${m.name} roughness and metal picture`);
      assert.equal(m.occlusionTex, m.mrTex, `${m.name}: the occlusion is the same picture's red`);
      assert.deepEqual([m.roughness, m.metallic], [1, 1], `${m.name}: the pictures' own roughness and metal`);
      scanned.add(i);
    } else {
      assert.ok(asphaltWeight(m.base.slice(0, 3)) <= 0.001, `${m.name}: a colour the game lays the scan on has it`);
      assert.equal(m.normalTex ?? null, null);
    }
  }
  assert.ok(scanned.size >= 5, 'most road colours carry the scan');
  assert.deepEqual([...scanned].map((i) => city.header.materials[i].name).sort(), [...scene.city.asphalt.roads].sort());
  let vertices = 0, level = 0, off = 0;
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (!scanned.has(p.material)) continue;
    const { positions: P, normals: N, uvs: U, tangents: T } = city.part(p);
    assert.ok(U && T, `${node.name}: uvs and tangents`);
    for (let v = 0; v < P.length / 3; v++) {
      vertices++;
      assert.ok(Math.abs(U[v * 2] - P[v * 3] / sizeM) < 1e-4 * Math.max(1, Math.abs(P[v * 3] / sizeM)), `${node.name}: u is x over ${sizeM} m`);
      assert.ok(Math.abs(U[v * 2 + 1] + P[v * 3 + 2] / sizeM) < 1e-4 * Math.max(1, Math.abs(P[v * 3 + 2] / sizeM)), `${node.name}: v is -z over ${sizeM} m`);
      const t3 = [T[v * 3], T[v * 3 + 1], T[v * 3 + 2]], n3 = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
      assert.ok(Math.abs(Math.hypot(...t3) - 1) < 1e-3, 'a unit tangent');
      assert.ok(Math.abs(t3[0] * n3[0] + t3[1] * n3[1] + t3[2] * n3[2]) < 1e-3, 'across the normal');
      // (on level road the tangent is +x, the game's red; a few slivers of millimetres, where the
      // uvs' rounding is the size of the triangle, lean a little)
      if (n3[1] > 0.99) { level++; if (t3[0] <= 0.98) off++; assert.ok(t3[0] > 0.85, `${node.name}: on level road the tangent is +x`); }
    }
  }
  assert.ok(vertices > 10000 && level > vertices * 0.5, `${vertices} vertices, ${level} level`);
  assert.ok(off <= level * 1e-4, `${off} of ${level} level vertices lean off +x`);
});
