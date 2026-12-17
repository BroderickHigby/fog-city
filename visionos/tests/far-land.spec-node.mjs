// The land round the bay past the city: capture-landforms.mjs draws the web game's own landform
// masses (waterfront/art/landforms.js) in its own land material, light, air and fog included, at four
// eyes along the course; far-land.mjs packs the game's geometry with those pictures (far-land.fcm),
// and the app places each vertex for the eye as the game's vertex shader does (FarLandFit, placeLand).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import {
  readLandforms, landformsStale, landGeometry, stationEyes, LANDFORMS_FORMAT, LANDFORMS_FORMAT_VERSION,
  TEXEL_M, PALETTE_MASSES, PALETTE_BLOCK, BAKE_EYE_Y, STATIONS, LOOK_LEVEL,
} from '../tools/capture-landforms.mjs';
import { FAR_LAND_FILE, LAND_FIT, landFit, placeLand } from '../tools/far-land.mjs';
import { LANDMASSES, compressDistance, EARTH_EFFECTIVE_RADIUS } from '../../waterfront/art/landforms.js';
import { applyDay } from '../../waterfront/look/day.js';
import { PRESETS } from '../../waterfront/art/presets.js';
import { lookSettings, weatherLook } from '../../waterfront/look/settings.js';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));

/** A JPEG's width and height, from its frame header. */
function jpegSize(bytes) {
  assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8], 'a JPEG');
  for (let at = 2; at < bytes.length;) {
    assert.equal(bytes[at], 0xff);
    const marker = bytes[at + 1], length = bytes.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7), channels: bytes[at + 9] };
    at += 2 + length;
  }
  throw new Error('no JPEG frame header');
}
/** A PNG's width, height and colour type. */
const pngSize = (bytes) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), depth: bytes[24], type: bytes[25] });

test("the land's pictures are the game's land material as it stands now, drawn at the course's eyes in the look's own day", () => {
  assert.equal(landformsStale(), null, 'run node visionos/tools/capture-landforms.mjs');
  const { record } = readLandforms();
  assert.equal(record.format, LANDFORMS_FORMAT);
  assert.equal(record.formatVersion, LANDFORMS_FORMAT_VERSION);
  assert.equal(record.weather, 'clear');
  assert.equal(record.lookLevel, LOOK_LEVEL);
  // (every one of the game's masses, in its order; Alcatraz's small buildings as a colour a triangle)
  assert.deepEqual(record.masses.map((m) => m.id), LANDMASSES.map((m) => m.id));
  for (const m of record.masses) assert.equal(m.kind, PALETTE_MASSES.includes(m.id) ? 'palette' : 'top', m.id);
  // the eyes: evenly along the course, first at the start and last at the finish, BAKE_EYE_Y up
  const eyes = stationEyes(slice);
  assert.deepEqual(record.eyes, eyes);
  assert.equal(eyes.length, STATIONS);
  const pts = slice.itinerary.edges.flatMap((e) => e.points);
  const first = pts[0], last = pts[pts.length - 1];
  assert.ok(Math.hypot(eyes[0][0] - first[0], eyes[0][2] - first[1]) < 0.1, 'the first eye at the start');
  assert.ok(Math.hypot(eyes[STATIONS - 1][0] - last[0], eyes[STATIONS - 1][2] - last[1]) < 0.1, 'the last eye at the finish');
  for (const e of eyes) assert.equal(e[1], BAKE_EYE_Y);
  for (let k = 1; k < STATIONS; k++) assert.ok(Math.hypot(eyes[k][0] - eyes[k - 1][0], eyes[k][2] - eyes[k - 1][2]) > 1000, 'eyes a kilometre and more apart');
  // the look's day as look/index.js lays it over the presets before the atmosphere is made
  const look = lookSettings(LOOK_LEVEL);
  const presets = structuredClone(PRESETS);
  const day = applyDay(presets, look.day, {});
  assert.deepEqual(record.day, day.clear);
  assert.equal(record.day.time, '16:30');
  // (the far land's air as atmosphere.js hands it to the land's uLandAir: the look's, clearer than the preset's)
  const air = presets.clear.land;
  assert.deepEqual(record.landAir, [air.visibility, air.hazeHeight, air.lowBoost, air.fogScale]);
  assert.ok(air.visibility > PRESETS.clear.land.visibility);
  assert.ok(Math.abs(record.fogDensity - presets.clear.fog.density * weatherLook(look, 'clear').haze) < 1e-12, "the fog's density with the weather's haze");
});

test("each mass is the game's own geometry, and its pictures cover it", async () => {
  const { record, files } = readLandforms();
  for (const m of record.masses) {
    const geo = await landGeometry(m.id);
    assert.equal(m.geometry, geo.hash, `${m.id}: the game's geometry`);
    assert.equal(m.triangles, geo.triangles);
    assert.equal(m.vertices, geo.vertices);
    assert.equal(m.stations.length, STATIONS);
    for (const st of m.stations) {
      const bytes = files.get(st.file);
      assert.equal(sha(bytes), st.sha256);
      assert.equal(st.fog.length, 3);
      if (m.kind === 'palette') {
        // one block of PALETTE_BLOCK pixels a triangle, read back as one colour each
        const size = pngSize(bytes);
        assert.deepEqual([size.width, size.height, size.depth, size.type], [m.width, m.height, 8, 2], `${st.file}: RGB PNG`);
        assert.ok(m.width * m.height >= geo.triangles, `${m.id}: a texel for every triangle`);
        assert.equal(record.paletteBlock, PALETTE_BLOCK);
      } else {
        const size = jpegSize(bytes);
        assert.deepEqual([size.width, size.height, size.channels], [m.width, m.height, 3], `${st.file}: an RGB JPEG of the record's size`);
        assert.equal(m.texelM, TEXEL_M[m.id]);
        // (the picture from above holds every vertex: x0, z0 its north-west corner, texelM a texel)
        for (let i = 0; i < geo.vertices; i++) {
          const x = geo.positions[i * 3], z = geo.positions[i * 3 + 2];
          assert.ok(x >= m.x0 && x <= m.x0 + m.width * m.texelM && z >= m.z0 && z <= m.z0 + m.height * m.texelM, `${m.id}: vertex ${i} inside its picture`);
        }
        assert.ok(m.landShare > 0.3 && m.landShare <= 1, `${m.id}: the picture mostly land`);
      }
    }
  }
});

test("the app places the land as the game's vertex shader does, inside its sky's dome", () => {
  const fit = landFit(9000);
  assert.equal(fit.waterRadius, 9000 * LAND_FIT.skyShare);
  assert.ok(Math.abs(fit.far - 9045.685279) < 1e-5 && Math.abs(fit.maxR - 8638.629442) < 1e-5 && Math.abs(fit.knee - 5442.336548) < 1e-5);
  assert.equal(fit.earthRadius, EARTH_EFFECTIVE_RADIUS);
  assert.ok(fit.maxR < fit.waterRadius && fit.waterRadius < 9000, 'the land on the water, the water inside the dome');
  const eye = [105.8, 3, 192.2];
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = 0; n < 200; n++) {
    const p = [(rnd() - 0.5) * 140000, rnd() * 1200, (rnd() - 0.5) * 140000];
    const q = placeLand(p, eye, fit);
    const rel = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], dh = Math.hypot(rel[0], rel[2]);
    rel[1] -= dh * dh / (2 * EARTH_EFFECTIVE_RADIUS);
    const placed = [q[0] - eye[0], q[1] - eye[1], q[2] - eye[2]];
    // (the game's own compression of the distance across the ground, along the same ray, curvature taken first)
    assert.ok(Math.abs(Math.hypot(placed[0], placed[2]) - compressDistance(dh, fit.knee, fit.maxR)) < 1e-6 * Math.max(1, dh));
    const k = Math.hypot(placed[0], placed[2]) / Math.max(dh, 1e-3);
    for (const c of [0, 1, 2]) assert.ok(Math.abs(placed[c] - rel[c] * k) < 1e-6 * Math.max(1, dh));
    assert.ok(Math.hypot(placed[0], placed[2]) <= fit.maxR + 1e-6);
  }
  // literals the Swift FarLandFit test holds too (FarLandTests)
  const near = placeLand([-3000, 60, -2600], eye, fit), far = placeLand([-6800, 400, -5000], eye, fit);
  assert.deepEqual(near.map((v) => +v.toFixed(3)), [-3000, 58.809, -2600]);
  assert.deepEqual(far.map((v) => +v.toFixed(3)), [-5859.484, 341.527, -4292.863]);
});

test('far-land.fcm carries every mass in its pictures at every eye, as the scene records it', async () => {
  const url = new URL(FAR_LAND_FILE, SCENE_DIR('embarcadero'));
  assert.ok(existsSync(url), 'run node visionos/tools/export-scene.mjs');
  const { record, files } = readLandforms();
  const file = readFCMesh(readFileSync(url));
  const view = scene.farLand;
  assert.ok(view, 'scene.json has the far land');
  assert.equal(view.file, FAR_LAND_FILE);
  assert.deepEqual(view.fit, { ...LAND_FIT });
  assert.deepEqual(view.stations, record.eyes);
  assert.equal(view.weather, record.weather);
  assert.deepEqual(view.masses.map((m) => m.id), record.masses.map((m) => m.id));
  const { header } = file;
  for (const m of record.masses) {
    const v = view.masses.find((x) => x.id === m.id);
    const node = header.nodes.find((n) => n.name === v.node);
    assert.ok(node, `${m.id}: a node`);
    assert.equal(node.parts.length, 1);
    assert.ok(!node.transform || node.transform.every((x, i) => x === [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1][i]), 'in true metres');
    // one unlit picture a mass and eye, clamped at its edges, a palette read unfiltered
    assert.deepEqual(v.materials, m.stations.map((_, k) => `land-${m.id}-${k}`));
    for (const [k, name] of v.materials.entries()) {
      const mat = header.materials.find((x) => x.name === name);
      assert.equal(mat.unlit, true);
      assert.equal(mat.wrap, 'clamp');
      assert.equal(mat.filter, m.kind === 'palette' ? 'nearest' : undefined);
      assert.deepEqual(mat.base, [1, 1, 1, 1]);
      const image = header.images[mat.baseTex];
      assert.equal(image.mime, m.kind === 'palette' ? 'image/png' : 'image/jpeg');
      assert.ok(file.image(mat.baseTex).equals(files.get(m.stations[k].file)), `${name}: the captured picture`);
    }
    assert.equal(header.materials[node.parts[0].material].name, v.materials[0]);
    const part = file.part(node.parts[0]);
    const geo = await landGeometry(m.id);
    assert.equal(v.triangles, geo.triangles);
    if (m.kind === 'top') {
      // the game's vertices and triangles as they are, uv from the picture from above (v north)
      assert.deepEqual(Array.from(part.positions), Array.from(geo.positions));
      assert.deepEqual(Array.from(part.indices), Array.from(geo.index));
      const w = m.width * m.texelM, h = m.height * m.texelM;
      for (let i = 0; i < geo.vertices; i += 97) {
        assert.ok(Math.abs(part.uvs[i * 2] - (geo.positions[i * 3] - m.x0) / w) < 1e-6);
        assert.ok(Math.abs(part.uvs[i * 2 + 1] - (1 - (geo.positions[i * 3 + 2] - m.z0) / h)) < 1e-6);
      }
    } else {
      // each triangle on three vertices of its own, all three on its own texel's centre
      assert.equal(v.vertices, geo.triangles * 3);
      for (let t = 0; t < geo.triangles; t += 31) {
        const u = ((t % m.width) + 0.5) / m.width, vv = 1 - (Math.floor(t / m.width) + 0.5) / m.height;
        for (let c = 0; c < 3; c++) {
          const i = t * 3 + c, src = geo.index[t * 3 + c];
          assert.ok(Math.abs(part.uvs[i * 2] - u) < 1e-6 && Math.abs(part.uvs[i * 2 + 1] - vv) < 1e-6);
          for (const a of [0, 1, 2]) assert.equal(part.positions[i * 3 + a], geo.positions[src * 3 + a]);
          assert.equal(part.indices[i], i);
        }
      }
    }
    // (how near and far the mass comes to the eyes, which the app's refresh distance comes from)
    let lo = Infinity, hi = 0;
    for (const e of record.eyes) for (let i = 0; i < geo.vertices; i++) {
      const d = Math.hypot(geo.positions[i * 3] - e[0], geo.positions[i * 3 + 2] - e[2]);
      lo = Math.min(lo, d); hi = Math.max(hi, d);
    }
    assert.equal(v.nearM, Math.round(lo));
    assert.equal(v.farM, Math.round(hi));
  }
});
