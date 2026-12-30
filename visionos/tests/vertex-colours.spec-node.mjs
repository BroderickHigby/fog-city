// The fleet's own vertex colours as the app carries them (export-scene.mjs VERTEX_COLOURS): the cars'
// black bumpers, grille and trim on the white `fascia`, their wheels' shading on the `alloy`, and the
// dark cladding and sills painted into the body's `paint`, which three multiplies into each
// material's colour. RealityKit draws no vertex colours: an untextured material reads them from a
// palette picture, and the mapped paint is cut into levels by each triangle's mean shade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Color, MeshPhysicalMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SCENE_DIR, VERTEX_COLOURS } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { refineFamily } from '../../waterfront/taxi-lighting/fleet.js';
import { fleetPaint } from '../../waterfront/taxi-lighting/fleet-materials.js';
import { parkedFinish } from '../../waterfront/parked-detail.mjs';
import { streetModel } from '../../waterfront/street-vehicles.mjs';

const root = new URL('../../', import.meta.url);
const dir = SCENE_DIR('embarcadero');
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

/** A PNG's pixels, as fcmesh.mjs encodePNG writes them (8 bits, every row unfiltered). */
function decodePNG(bytes) {
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), channels = { 0: 1, 4: 2, 2: 3, 6: 4 }[bytes[25]];
  const chunks = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at), name = bytes.toString('ascii', at + 4, at + 8);
    if (name === 'IDAT') chunks.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks)), stride = width * channels, pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) pixels.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), y * stride);
  return { width, height, channels, pixels };
}

/** A linear colour as the sRGB bytes a palette texel holds. */
const seen = (r, g, b) => { const c = new Color(r, g, b).convertLinearToSRGB(); return [c.r, c.g, c.b].map((v) => Math.round(v * 255)).join(','); };

/**
 * The source model's coloured triangles by material name: for an untextured material, how many of
 * each colour (every corner of each of them the same colour); for the paint, how many at each
 * level and the sum of their mean colours.
 */
async function sourceColours(path) {
  const doc = await io.read(new URL(path, root).pathname);
  const out = {}, meshes = [];
  // (each placing of a mesh: one mesh can stand at several nodes, a wheel at four)
  (doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]).traverse((node) => { if (node.getMesh()) meshes.push(node.getMesh()); });
  for (const mesh of meshes) for (const prim of mesh.listPrimitives()) {
    const col = prim.getAttribute('COLOR_0'), m = prim.getMaterial();
    if (!col || !m || prim.getMode() !== 4) continue;
    const mapped = [m.getBaseColorTexture(), m.getMetallicRoughnessTexture(), m.getNormalTexture(), m.getOcclusionTexture(), m.getEmissiveTexture()].some(Boolean);
    const name = m.getName(), idx = prim.getIndices(), e = [];
    const n = idx ? idx.getCount() : prim.getAttribute('POSITION').getCount();
    const rec = (out[name] ??= { mapped, counts: {}, levels: {} });
    for (let t = 0; t < n; t += 3) {
      const corners = [0, 1, 2].map((j) => { col.getElement(idx ? idx.getScalar(t + j) : t + j, e); return e.slice(0, 3); });
      if (!mapped) {
        const keys = corners.map((c) => seen(...c));
        assert.ok(keys.every((k) => k === keys[0]), `${path} ${name}: a triangle of one colour`);
        rec.counts[keys[0]] = (rec.counts[keys[0]] ?? 0) + 1;
      } else {
        const mean = [0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3);
        const level = Math.min(VERTEX_COLOURS.shadeSteps, Math.round(((mean[0] + mean[1] + mean[2]) / 3) * VERTEX_COLOURS.shadeSteps));
        const l = (rec.levels[level] ??= { tris: 0, sum: [0, 0, 0] });
        l.tris++; for (let k = 0; k < 3; k++) l.sum[k] += mean[k];
      }
    }
  }
  return out;
}

/** The scene file's parts by material, with the palette's colour at each corner where its material reads the palette. */
function fileColours(name) {
  const file = readFCMesh(readFileSync(new URL(name, dir))), { header } = file;
  const pictures = new Map();
  const out = { palettes: new Set(), byMaterial: new Map() };
  for (const node of header.nodes) for (const p of node.parts) {
    const m = header.materials[p.material], part = file.part(p);
    const rec = out.byMaterial.get(p.material) ?? { material: m, tris: 0, counts: {} };
    rec.tris += part.indices.length / 3;
    const image = m.baseTex != null ? header.images[m.baseTex] : null;
    if (image?.name.endsWith('-vertex-colours')) {
      out.palettes.add(image.name);
      if (!pictures.has(m.baseTex)) pictures.set(m.baseTex, decodePNG(file.image(m.baseTex)));
      const { width, height, channels, pixels } = pictures.get(m.baseTex);
      const texel = (v) => {
        const x = Math.floor(part.uvs[v * 2] * width), y = Math.floor((1 - part.uvs[v * 2 + 1]) * height);
        return Array.from(pixels.subarray((y * width + x) * channels, (y * width + x) * channels + 3)).join(',');
      };
      for (let t = 0; t < part.indices.length; t += 3) {
        const keys = [0, 1, 2].map((j) => texel(part.indices[t + j]));
        assert.ok(keys.every((k) => k === keys[0]), `${name}: each triangle at one texel`);
        rec.counts[keys[0]] = (rec.counts[keys[0]] ?? 0) + 1;
      }
    }
    out.byMaterial.set(p.material, rec);
  }
  return out;
}

/** Every car file of the scene with the game model it is made from, and how its paint is coloured. */
function carFiles() {
  const out = new Map();
  for (const model of Object.values(scene.traffic.models)) for (const tier of ['near', 'mid', 'far']) if (model[tier]) out.set(model[tier].file, { source: model[tier].source, paint: 'white' });
  for (const model of Object.values(scene.parked.models)) for (const tier of ['near', 'mid', 'far']) if (model[tier]) out.set(model[tier].file, { source: model[tier].source, paint: 'white' });
  for (const model of Object.values(scene.kerb.models)) out.set(model.file, { source: model.source, paint: 'white' });
  for (const r of scene.race.rivals) if (r.source.startsWith('public/models/waterfront-fleet/')) out.set(r.file, { source: r.source, paint: r.paint });
  return out;
}

test('three draws the fleet\'s vertex colours: the loader turns them on, and the game\'s finishes keep them', async () => {
  for (const id of ['sedan', 'compact-hatch']) {
    const doc = await io.read(new URL(`public/models/waterfront-fleet/${id}.glb`, root).pathname);
    for (const t of doc.getRoot().listTextures()) t.dispose();
    const bytes = await io.writeBinary(doc);
    const gltf = await new Promise((ok, no) => new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', ok, no));
    const family = gltf.scene.getObjectByName(id) ?? gltf.scene;
    refineFamily(family, streetModel(id));
    const coloured = new Map();
    family.traverse((o) => { if (o.isMesh && o.geometry.attributes.color) coloured.set(o.material.name, o.material); });
    assert.ok(coloured.has('fascia') && coloured.has('alloy'), `${id}: the fascia and the alloy are vertex-coloured`);
    for (const [name, m] of coloured) assert.equal(m.vertexColors, true, `${id} ${name}: three multiplies the corners' colours in`);
    if (coloured.has('paint')) {
      assert.equal(fleetPaint(coloured.get('paint')).vertexColors, true, `${id}: the traffic's paint finish keeps them`);
      assert.equal(parkedFinish(coloured.get('paint')).vertexColors, true, `${id}: the parked finish keeps them`);
    }
  }
  assert.equal(parkedFinish(new MeshPhysicalMaterial({ name: 'paint', vertexColors: true })).color.r, 1, 'the parked finish leaves the paint white under the car\'s colour');
});

test('every car of the drive draws its fascia and alloy in the model\'s own colours, triangle for triangle', async () => {
  const sources = new Map();
  let checked = 0;
  for (const [name, { source }] of carFiles()) {
    if (!sources.has(source)) sources.set(source, await sourceColours(source));
    const want = sources.get(source), got = fileColours(name);
    for (const [material, colours] of Object.entries(want)) {
      if (colours.mapped) continue;
      const parts = [...got.byMaterial.values()].filter((r) => r.material.name === material);
      assert.equal(parts.length, 1, `${name}: one ${material} material, over the palette`);
      assert.deepEqual(parts[0].counts, colours.counts, `${name} ${material}: each colour on as many triangles as the game's model has`);
      checked++;
    }
    assert.ok(got.palettes.size <= 1, `${name}: one palette picture`);
    if (Object.values(want).some((c) => !c.mapped)) assert.equal(got.palettes.size, 1, `${name}: a palette picture`);
  }
  assert.ok(checked >= 40, `${checked} coloured materials checked`);
});

test('the paint is cut by shade: the white level under the car\'s colour, each darker level over its triangles\' mean colour', async () => {
  const sources = new Map(), steps = VERTEX_COLOURS.shadeSteps;
  let shaded = 0;
  for (const [name, { source, paint }] of carFiles()) {
    if (!sources.has(source)) sources.set(source, await sourceColours(source));
    const levels = sources.get(source).paint?.levels;
    const parts = [...fileColours(name).byMaterial.values()].filter((r) => r.material.name === 'paint');
    if (!levels) { assert.ok(parts.length >= 1, `${name}: its paint`); continue; }
    const tint = paint === 'white' ? [1, 1, 1] : (({ r, g, b }) => [r, g, b])(new Color().set(paint));
    for (const [level, l] of Object.entries(levels)) {
      const shade = Number(level) === steps ? [1, 1, 1] : l.sum.map((s) => s / l.tris);
      const part = parts.find((r) => r.material.base.slice(0, 3).every((v, k) => Math.abs(v - tint[k] * shade[k]) < 2e-4));
      assert.ok(part, `${name}: level ${level} in colour ${shade.map((v) => v.toFixed(4))}`);
      if (!part) continue;
      // (the white level also holds the paint's triangles without vertex colours, where a model has them)
      if (Number(level) === steps) assert.ok(part.tris >= l.tris, `${name}: level ${level}`);
      else { assert.equal(part.tris, l.tris, `${name}: level ${level}'s triangles`); shaded++; }
      if (Number(level) < steps) assert.ok(shade[0] < (Number(level) + 0.5) / steps && shade[0] >= (Number(level) - 0.5) / steps, `${name}: level ${level} is its band's shade`);
    }
  }
  // (28 today: the traffic's, the kerb cars' and the race's fleet models; the game parks no cars now, PARKED_LEVEL 0,
  // so the scene carries none of the parked models' 29 files)
  assert.ok(shaded >= 25, `${shaded} darker levels checked`);
  // (the moving traffic names each darker level's own colour, which the app puts the car's colour over)
  for (const [id, model] of Object.entries(scene.traffic.models)) for (const tier of ['near', 'mid', 'far']) {
    if (!model[tier]) continue;
    const file = readFCMesh(readFileSync(new URL(model[tier].file, dir))).header;
    for (const spot of model[tier].paint) {
      const node = file.nodes.find((n) => n.name === spot.node), base = file.materials[node.parts[spot.part].material].base.slice(0, 3);
      assert.deepEqual(spot.shade ?? [1, 1, 1], base, `${id} ${tier} ${spot.node} ${spot.part}`);
    }
  }
});
