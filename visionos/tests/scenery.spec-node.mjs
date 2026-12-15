// The street scenery captured from the running web game (visionos/tools/capture-scenery.mjs):
// the committed record names the game files it came from, the baking keeps the game's geometry
// (winding, texture orientation, colours), and the pack itself (when captured on this machine)
// holds the street things the drive passes and nothing that moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bake, corridorKey, corridorOf, inputTrees, SCENERY_DIR, SCENERY_FORMAT } from '../tools/capture-scenery.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { createDriveCore } from '../core/drive-core.mjs';

const dir = SCENERY_DIR('embarcadero');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', dir), 'utf8'));
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);

test('the committed scenery record is a whole-route capture from the current game files', () => {
  assert.equal(manifest.format, SCENERY_FORMAT);
  assert.equal(manifest.slice.id, slice.sliceId);
  assert.equal(manifest.slice.corridor, corridorKey(slice), 'captured along the route the slice drives');
  assert.ok(manifest.capture.complete, 'every station of the route');
  assert.deepEqual(manifest.capturedFrom, inputTrees(), 'stale: run node visionos/tools/capture-scenery.mjs');
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('../tools/capture-scenery.mjs', import.meta.url)), '--check'], { encoding: 'utf8' });
  assert.match(out, /scenery up to date/);
});

// One textured triangle, drawn twice: once plainly, once through a mirroring instance matrix.
const b64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');
function tinyCapture() {
  const position = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, -1]);
  const uv = new Float32Array([0, 0, 1, 0, 0, 0.25]);
  const color = new Float32Array([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 20, 1];
  const mirror = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 30, 0, 20, 1];
  return {
    geometries: { g: { position: b64(position), normal: null, uv: b64(uv), uv1: null, color: b64(color), index: null, count: 3, groups: [], drawRange: [0, null] } },
    materials: { m: { name: 'paint', type: 'MeshStandardMaterial', color: [0.5, 0.5, 0.5], opacity: 1, roughness: 0.7, metalness: 0, emissive: [0, 0, 0], map: 't', normalMap: null, normalScale: 1, roughnessMap: null, metalnessMap: null, emissiveMap: null, alphaTest: 0, transparent: false, side: 0, vertexColors: true, clearcoat: 0, basic: false } },
    textures: { t: { w: 1, h: 1, alpha: false, bytes: b64(new Uint8Array([1, 2, 3])), mime: 'image/jpeg', flipY: false, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], wrapS: 1000, wrapT: 1000 } },
    objects: [{ path: 'test/thing', name: 'tri', instanced: true, radius: 1, center: null, geometry: 'g', materials: ['m'], instances: [{ m: ident, c: null }, { m: mirror, c: [0.5, 1, 1] }] }],
  };
}

test('baking keeps the game\'s winding, texture orientation and colours', () => {
  const baked = bake([tinyCapture()], { chunk: 150 });
  assert.equal(baked.stats.triangles, 2);
  assert.equal(baked.nodes.length, 1);
  assert.equal(baked.nodes[0].name, 'scenery:0_0');
  const parts = baked.nodes[0].parts;
  // two colours (red, and red at half through the second instance's colour) make two materials
  assert.equal(parts.length, 2);
  const bases = parts.map((p) => baked.materials[p.material].base.slice(0, 3)).sort((a, b) => b[0] - a[0]);
  assert.deepEqual(bases, [[0.5, 0, 0], [0.25, 0, 0]]);
  for (const p of parts) {
    const P = p.positions, [a, b, c] = p.indices;
    const ux = P[b * 3] - P[a * 3], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vz = P[c * 3 + 2] - P[a * 3 + 2];
    // seen from above, counter-clockwise like the source triangle: its normal (+y) still faces out
    assert.ok(uz * vx - ux * vz > 0, 'front face kept through the mirror');
    // a glTF texture (flipY false) has its v measured from the top: the pack's origin is the bottom
    assert.deepEqual([...p.uvs].map((v) => +v.toFixed(3)).filter((_, i) => i % 2).sort(), [0.75, 1, 1]);
  }
  assert.equal(baked.materials[0].baseTex, 0);
  assert.equal(baked.images[0].mime, 'image/jpeg');
});

test('untextured materials share one palette image: a part per surface look, a texel per triangle colour', () => {
  const cap = tinyCapture();
  const plain = (name, color, roughness) => ({ ...cap.materials.m, name, color, roughness, map: null });
  cap.materials = { a: plain('bark', [0.5, 0.5, 0.5], 0.9), b: plain('kerb', [1, 1, 1], 0.92), c: plain('steel', [0.2, 0.2, 0.2], 0.3) };
  cap.textures = {};
  cap.objects = ['a', 'b', 'c'].map((mid) => ({ ...cap.objects[0], name: mid, materials: [mid] }));
  const baked = bake([cap], { chunk: 150 });
  // bark and kerb (roughness 0.9) share a part; steel (0.3) has its own; six triangles in all
  const parts = baked.nodes[0].parts;
  assert.equal(parts.length, 2);
  assert.equal(parts.reduce((n, p) => n + p.indices.length / 3, 0), 6);
  const rough = parts.map((p) => baked.materials[p.material]).find((m) => m.roughness === 0.9);
  assert.equal(rough.name, 'palette: bark, kerb');
  assert.equal(rough.filter, 'nearest');
  assert.deepEqual(rough.base, [1, 1, 1, 1]);
  const png = baked.images[rough.baseTex];
  assert.equal(png.mime, 'image/png');
  assert.deepEqual([...png.bytes.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  // every triangle's three uvs sit on one texel centre
  for (const p of parts) for (let t = 0; t < p.indices.length; t += 3) {
    const uv = [0, 1, 2].map((k) => [p.uvs[p.indices[t + k] * 2], p.uvs[p.indices[t + k] * 2 + 1]]);
    assert.deepEqual(uv[1], uv[0]); assert.deepEqual(uv[2], uv[0]);
    assert.equal(((uv[0][0] * 256) % 1).toFixed(3), '0.500');
  }
});

test('aggregate meshes are cut to the road corridor and chunked where their triangles are', () => {
  const core = createDriveCore(sliceText);
  const corridor = corridorOf(core, slice);
  const start = core.route.at(slice.drive.start, 0);
  assert.ok(corridor(start.x, start.z));
  assert.ok(!corridor(start.x + 400, start.z), '400 m east of the grid is out in the bay');
  const cap = tinyCapture();
  // one big mesh (an aggregate) with a triangle on the route and one far from it
  cap.geometries.g.position = b64(new Float32Array([start.x, 0, start.z, start.x + 1, 0, start.z, start.x, 0, start.z - 1, start.x + 900, 0, start.z, start.x + 901, 0, start.z, start.x + 900, 0, start.z - 1]));
  cap.geometries.g.uv = null; cap.geometries.g.color = null; cap.geometries.g.count = 6;
  cap.objects = [{ path: 'waterfront-city/building-character-details', name: 'relief', instanced: false, radius: 600, center: [start.x + 450, 0, start.z], geometry: 'g', materials: ['m'], instances: [{ m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], c: null }] }];
  const baked = bake([cap], { chunk: 150, corridor });
  assert.equal(baked.stats.triangles, 1);
  assert.equal(baked.nodes[0].name, `scenery:${Math.floor(start.x / 150)}_${Math.floor(start.z / 150)}`);
});

const packFile = new URL(manifest.file, dir);
test('the captured pack holds the street scenery along the route and nothing that moves', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header;
  assert.equal(h.nodes.length, manifest.chunks);
  assert.equal(h.materials.length, manifest.materials);
  let triangles = 0;
  const byMaterial = new Map();
  for (const n of h.nodes) for (const p of n.parts) {
    triangles += p.indexCount / 3;
    const name = h.materials[p.material].name;
    byMaterial.set(name, (byMaterial.get(name) ?? 0) + p.indexCount / 3);
  }
  assert.equal(triangles, manifest.triangles);
  // a cut-out (leaves, fronds) without its picture would draw solid cards
  for (const m of h.materials) if (m.alpha === 'mask') assert.ok(m.baseTex != null, `${m.name}: cut-out with its picture`);
  // the Embarcadero's palms, street trees, signals and lamps as the game draws them
  for (const want of [/palm-fronds/, /palm-trunk/, /sf-tree-leaves/, /signal_kit/]) assert.ok([...byMaterial.keys()].some((k) => want.test(k)), `has ${want}`);
  // nobody walking, no cars
  for (const k of byMaterial.keys()) assert.ok(!/humanoid|vat_|body_glass|body_paint|tyre|wheel_/.test(k), `nothing that moves: ${k}`);
  // everything near the drive's road
  const core = createDriveCore(sliceText);
  const near = corridorOf(core, slice, manifest.capture.reachM + manifest.capture.chunkM);
  for (const n of h.nodes) {
    const [i, j] = n.name.slice('scenery:'.length).split('_').map(Number);
    assert.ok(near((i + 0.5) * manifest.capture.chunkM, (j + 0.5) * manifest.capture.chunkM), `${n.name} is by the route`);
  }
  // a frame's worth: what the app draws at once (chunks whose square is within drawM of the cab, as
  // SceneryCulling does) stays a headset-sized load; the frame time itself needs the headset
  const c = manifest.capture.chunkM;
  let worst = 0, parts = 0, where = 0;
  for (let s = 0; s <= slice.drive.to; s += 25) {
    const p = core.route.at(s, 0);
    let t = 0, k = 0;
    for (const n of h.nodes) {
      const [i, j] = n.name.slice('scenery:'.length).split('_').map(Number);
      const dx = Math.max(Math.abs(p.x - (i + 0.5) * c) - c / 2, 0), dz = Math.max(Math.abs(p.z - (j + 0.5) * c) - c / 2, 0);
      if (Math.hypot(dx, dz) < manifest.drawM) { k += n.parts.length; for (const q of n.parts) t += q.indexCount / 3; }
    }
    if (t > worst) { worst = t; where = s; }
    parts = Math.max(parts, k);
  }
  console.log(`scenery drawn at once: most ${worst} triangles (at route metre ${where}), most ${parts} parts`);
  // (the most is by the Marina's grocery, whose car park the game fills with whole car models:
  // 1.41 M on Dec 15 2026. Up to the wharf it is under 0.9 M.)
  assert.ok(worst < 1.5e6, `at most 1.5 M scenery triangles drawn at once (worst ${worst}, at route metre ${where})`);
  assert.ok(parts < 900, `at most 900 scenery draw parts at once (worst ${parts})`);
});
