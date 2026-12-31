// The far city: LC_ALL=C node --test waterfront/far-city/far-city.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { farHullAttributes, hullBox, hullSeed, FAR_EDGE_NONE, FAR_SKIRT_M, KIND_WALL, KIND_ROOF } from './hulls.mjs';
import { MASK, encodeDistance, decodeDistance } from './mask-layout.mjs';
import { SPECKS_M, FAR_CITY_ANCHORS, patchFarCityFragment, patchFarCityVertex, installFarCityShader, litRoomsTexture } from './shader.js';
import { installFarAir } from '../city-air/shaders.js';
import { FarLayer } from '../../src/render/far-layer.ts';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { createFarCity } from './index.js';

const TILES = new URL('../../public/tiles/sf/', import.meta.url);

/** A far cell as pipeline/lib/far.ts writes it: lattice vertices, then each hull's wall quads and roof ring. */
function cell(hulls, lattice = 4) {
  const pos = [];
  for (let i = 0; i < lattice; i++) pos.push(i * 100, 5, 0);
  for (const { ring, bottom, tops } of hulls) {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const a = ring[i], c = ring[(i + 1) % n];
      pos.push(a[0], bottom, a[1], c[0], bottom, c[1], c[0], tops[(i + 1) % n], c[1], a[0], tops[i], a[1]);
    }
    ring.forEach(([x, z], i) => pos.push(x, tops[i], z));
  }
  return new THREE.BufferAttribute(new Float32Array(pos), 3);
}
const IDENTITY = new THREE.Matrix4().elements;
const at = (arr, v) => [arr[v * 4], arr[v * 4 + 1], arr[v * 4 + 2], arr[v * 4 + 3]];

test('the hull box lies along the long side, whichever edge comes first', () => {
  const box = hullBox([[0, 0], [40, 0], [40, 10], [0, 10]]);
  assert.ok(Math.abs(box.halfA - 20) < 1e-9 && Math.abs(box.halfB - 5) < 1e-9);
  assert.ok(Math.abs(Math.abs(box.ux) - 1) < 1e-9 && Math.abs(box.cx - 20) < 1e-9 && Math.abs(box.cz - 5) < 1e-9);
  const turned = hullBox([[40, 10], [0, 10], [0, 0], [40, 0]]);
  assert.deepEqual([turned.ux, turned.uz].map((v) => +v.toFixed(6)), [box.ux, box.uz].map((v) => +v.toFixed(6)));
  // A block set at 45 degrees keeps its 60 x 20 m box.
  const s = Math.SQRT1_2, r = (a, b) => [a * s - b * s, a * s + b * s];
  const slant = hullBox([r(0, 0), r(60, 0), r(60, 20), r(0, 20)]);
  assert.ok(Math.abs(slant.halfA - 30) < 1e-6 && Math.abs(slant.halfB - 10) < 1e-6);
});

test('walls carry metres along the wall and depth below the roof line; roofs carry exact edge distances', () => {
  // A 30 x 12 m row of houses, 9 m over ground at y 10 (walls start 3 m lower), after 4 lattice vertices.
  const ring = [[100, 200], [130, 200], [130, 212], [100, 212]];
  const r = farHullAttributes(cell([{ ring, bottom: 10 - FAR_SKIRT_M, tops: [19, 19, 19, 19] }]), IDENTITY);
  assert.deepEqual([r.hulls, r.walls, r.towers, r.vertices], [1, 4, 0, 20]);
  for (let v = 0; v < 4; v++) assert.deepEqual(at(r.b, v), [0, 0, 0, 0], 'lattice vertices stay kind 0');
  // First wall (30 m): b0, b1, t1, t0.
  const first = 4;
  assert.deepEqual([0, 1, 2, 3].map((j) => r.a[(first + j) * 4 + 2]), [-150, 150, 150, -150]);
  assert.deepEqual([0, 1, 2, 3].map((j) => r.a[(first + j) * 4 + 3]), [120, 120, 0, 0], 'depth below the roof line, decimetres');
  assert.equal(r.c[first * 4], 300, 'wall length');
  assert.deepEqual([r.c[first * 4 + 1], r.c[first * 4 + 2]], [0, -16384], 'the wall along z = 200 faces north (outward)');
  const [halfA, halfB, height, code] = at(r.b, first);
  assert.deepEqual([halfA, halfB, height], [150, 60, 90]);
  assert.equal(code >> 12, KIND_WALL);
  assert.equal(code & 4095, hullSeed(115, 206));
  // Roof ring: each corner lies on two edges; the two unused edge slots say so.
  const roof = 4 + 16;
  for (let k = 0; k < 4; k++) {
    const edges = [...at(r.c, roof + k), r.a[(roof + k) * 4 + 2], r.a[(roof + k) * 4 + 3]];
    assert.equal(edges.filter((d) => d === 0).length, 2, `corner ${k} on two edges: ${edges}`);
    assert.deepEqual(edges.slice(4), [FAR_EDGE_NONE, FAR_EDGE_NONE]);
    assert.ok(edges.slice(0, 4).every((d) => d >= 0 && d <= 300));
    assert.equal(r.b[(roof + k) * 4 + 3] >> 12, KIND_ROOF);
  }
  // The frame: corners at (+-15, +-6) metres.
  assert.deepEqual([0, 1, 2, 3].map((k) => [Math.abs(r.a[(roof + k) * 4]), Math.abs(r.a[(roof + k) * 4 + 1])]), Array(4).fill([150, 60]));
});

test('a roof that follows a slope, a tower beside it and a broken run are told apart', () => {
  const row = { ring: [[0, 0], [20, 0], [20, 10], [0, 10]], bottom: 2, tops: [14, 16, 16, 14] };
  const tower = { ring: [[50, 0], [80, 0], [90, 20], [80, 40], [50, 40], [40, 20]], bottom: 1, tops: Array(6).fill(124) };
  const pos = cell([row, tower]);
  const r = farHullAttributes(pos, IDENTITY);
  assert.deepEqual([r.hulls, r.towers, r.walls, r.piers], [2, 1, 10, 0]);
  assert.equal(r.b[4 * 4 + 2], 90, 'the row is 9 m over its lowest ground');
  const towerRoof = 4 + 20 + 24;
  assert.equal(r.b[towerRoof * 4 + 2], 1200);
  assert.ok([0, 1, 2, 3, 4, 5].every((k) => r.a[(towerRoof + k) * 4 + 2] !== FAR_EDGE_NONE), 'a six-sided roof uses all six edge slots');
  // A pier: the pipeline stands a hull over water on ground 0, so its walls start at -3 m. Its box depth is stored negative.
  const pier = farHullAttributes(cell([{ ring: [[0, 0], [200, 0], [200, 50], [0, 50]], bottom: -FAR_SKIRT_M, tops: [9, 9, 9, 9] }]), IDENTITY);
  assert.equal(pier.piers, 1);
  assert.deepEqual([pier.b[4 * 4], pier.b[4 * 4 + 1], pier.b[4 * 4 + 2]], [1000, -250, 90]);
  // Two lone wall quads with no roof behind them are left alone.
  const stray = farHullAttributes(new THREE.BufferAttribute(new Float32Array([0, 0, 0, 5, 0, 0, 5, 9, 0, 0, 9, 0, 5, 0, 0, 5, 0, 7, 5, 9, 7, 5, 9, 0]), 3), IDENTITY);
  assert.equal(stray.hulls, 0);
  assert.ok(stray.b.every((v) => v === 0));
});

test('a real far cell: every hull the pipeline wrote is found', async () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', TILES), 'utf8'));
  const entry = manifest.far.find((c) => c.id === 'f3_2');
  const bytes = readFileSync(new URL(entry.glb, TILES));
  const gltf = await new Promise((resolve, reject) => createGltfLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', resolve, reject));
  gltf.scene.updateMatrixWorld(true);
  let hulls = 0, towers = 0;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const r = farHullAttributes(o.geometry.getAttribute('position'), o.matrixWorld.elements);
    hulls += r.hulls; towers += r.towers;
    assert.equal(r.a.length, o.geometry.getAttribute('position').count * 4);
  });
  assert.equal(hulls, entry.stats.hulls);
  assert.ok(towers > 50, `downtown has towers: ${towers}`);
});

test('the mask layout covers every far cell, and a distance survives its byte', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', TILES), 'utf8'));
  for (const c of manifest.far) {
    assert.ok(c.bbox[0] >= MASK.x0 && c.bbox[2] <= MASK.x0 + MASK.spanM, c.id);
    assert.ok(c.bbox[1] >= MASK.z0 && c.bbox[3] <= MASK.z0 + MASK.spanM, c.id);
  }
  for (const d of [-31.75, -6, -0.25, 0, 3.5, 31.75]) assert.equal(decodeDistance(encodeDistance(d)), d);
  assert.equal(encodeDistance(500), 255);
  assert.equal(encodeDistance(-500), 0);
  // The baked file: a lossless WebP of the layout's size with an alpha channel.
  const webp = readFileSync(new URL(`../../public/${MASK.file}`, import.meta.url));
  assert.equal(webp.toString('latin1', 0, 4), 'RIFF');
  assert.equal(webp.toString('latin1', 8, 16), 'WEBPVP8L');
  const bits = webp.readUInt32LE(21);
  assert.deepEqual([(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1, (bits >> 28) & 1], [MASK.size, MASK.size, 1]);
});

test('the shader edits apply to the real far material, and a missing anchor leaves it alone', () => {
  const far = new FarLayer({ manifest: { tiles: [], far: [] }, base: '', load: async () => { throw new Error('unused'); } });
  assert.equal(installFarAir(far.material), true);
  const uniforms = { fcFarMask: { value: null }, fcFarMaskRect: { value: new THREE.Vector4() }, fcFarLit: { value: null } };
  assert.equal(installFarCityShader(far.material, uniforms), true);
  assert.match(far.material.customProgramCacheKey(), /wf:far-city:v1$/);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  far.material.onBeforeCompile(shader, null);
  assert.equal(shader.uniforms.fcFarMask, uniforms.fcFarMask);
  assert.match(shader.vertexShader, /attribute vec4 fcFarB;/);
  const f = shader.fragmentShader;
  assert.ok(f.indexOf('float fcFarKind') > f.indexOf(FAR_CITY_ANCHORS.farNormal), 'the hull code runs after the far facade code');
  assert.ok(f.indexOf('float fcFarKind') < f.indexOf('#include <roughnessmap_fragment>'));
  assert.ok(f.indexOf('roughnessFactor = fcFarRough') > f.indexOf('metalnessFactor = farGlass'), 'the hull finish wins over the far glass term');
  assert.match(f, /directLight\.color \*= fcFarSunVis;/);
  assert.ok(!f.includes('#include <lights_fragment_begin>'));
  for (const [open, close] of ['()', '{}']) assert.equal(f.split(open).length, f.split(close).length, `balanced ${open}${close}`);
  // GLSL ES 3.0 reserved words must not name a variable.
  for (const word of ['flat', 'half', 'common', 'filter', 'input', 'output', 'active', 'sample', 'fixed', 'partition'])
    assert.doesNotMatch(f.slice(f.indexOf('uniform sampler2D fcFarMask;')), new RegExp(`\\b(float|vec[234]|int|bool) ${word}\\b`), word);
  // Pure edits.
  assert.equal(patchFarCityFragment('void main() {}'), null);
  assert.equal(patchFarCityVertex('void main() {}'), null);
  const bare = THREE.ShaderLib.standard.fragmentShader;
  assert.equal(patchFarCityFragment(bare, THREE.ShaderChunk.lights_fragment_begin), null, 'not the far material: untouched');
  far.dispose();
});

// (one program draws the whole skyline, and a slow computer needs 8 to 20 s for it: asked for after those of the first picture, air-perf.spec-node.mjs 'the view warm-up')
test('the skyline\'s program can be asked for before its first part is in: the stand-in has the layout of every part', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', TILES), 'utf8')), far = new FarLayer({ manifest, base: '', load: async () => { throw new Error('unused'); } });
  const standIn = far.standIn(), layout = (list) => list.map(([name, size]) => `${name} ${size}`).sort().join();
  assert.equal(standIn.material, far.material);
  assert.ok(!standIn.castShadow && !standIn.receiveShadow, 'as the parts');
  assert.equal(far.group.children.length, 0, 'no picture draws it');
  // (three makes another program for a shape with normals, or for a colour without its alpha)
  const sizes = { VEC2: 2, VEC3: 3, VEC4: 4 }, names = { POSITION: 'position', COLOR_0: 'color' };
  const asked = layout(Object.entries(standIn.geometry.attributes).map(([name, a]) => [name, a.itemSize]));
  assert.ok(manifest.far.length > 20);
  for (const { id, glb } of manifest.far) {
    const bytes = readFileSync(new URL(glb, TILES)), json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    for (const { attributes } of json.meshes.flatMap((m) => m.primitives)) assert.equal(layout(Object.entries(attributes).map(([name, i]) => [names[name] ?? name, sizes[json.accessors[i].type]])), asked, id);
  }
  far.dispose();
});

test('the mask (3 MB) is fetched when the skyline begins to come in, not when its paint is made', (t) => {
  const asked = [], had = globalThis.createImageBitmap, far = new FarLayer({ manifest: { tiles: [], far: [] }, base: '', load: async () => { throw new Error('unused'); } });
  t.after(() => { globalThis.createImageBitmap = had; far.dispose(); });
  globalThis.createImageBitmap = async () => null; t.mock.method(THREE.ImageBitmapLoader.prototype, 'load', (url) => { asked.push(url); });
  for (const software of [true, false]) { // (a software renderer gets none)
    const city = createFarCity({ assetRoot: '/', software });
    assert.equal(city.install(far.material), !software);
    assert.deepEqual(asked, []);
    city.load(); city.load();
    assert.deepEqual(asked, software ? [] : [`/${MASK.file}`]);
  }
});

test('the start asks for it with its first programs, and the skyline comes in when it did before', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8'), city = read('../city.js');
  assert.match(city, /new FarLayer\([\s\S]*const startFar = \(\) => \{\s*far = farLayer;\s*farCity\.load\(\);[^}]*root\.add\(far\.group\);[^}]*far\.start\(\);\s*\};/);
  assert.match(read('../main.js'), /airPhase\.inTurn\(scene, camera, inView\(scene, camera, \[city\.skylineStandIn\(\)\]\)\);/);
});

test('the lit rooms pattern is fixed and about a third lit', () => {
  const a = litRoomsTexture(), b = litRoomsTexture();
  assert.deepEqual([...a.image.data], [...b.image.data]);
  assert.equal(a.image.width, 64);
  const lit = [...a.image.data].filter((v, i) => i % 2 === 0 && v > 100).length / 4096;
  assert.ok(lit > 0.2 && lit < 0.42, `lit share ${lit}`);
  assert.ok([...a.image.data].every((v, i) => i % 2 === 0 || v === 0 || v === a.image.data[i - 1]), 'a cool room is as bright as its red channel');
  a.dispose(); b.dispose();
});

test('the painted cars at the kerb are gone from close by: nobody stands on squares of paint while the near streets load', () => {
  assert.ok(SPECKS_M[0] >= 100 && SPECKS_M[1] > SPECKS_M[0], 'plain asphalt round the driver');
  const source = readFileSync(new URL('./shader.js', import.meta.url), 'utf8');
  const mixes = source.match(/mix\( asphalt, parked, [^\n]*/g);
  assert.equal(mixes?.length, 1, 'one place paints them');
  assert.match(mixes[0], /kerb \* 0\.8 \* smoothstep\( \$\{SPECKS_M\[0\][^}]*\}, \$\{SPECKS_M\[1\][^}]*\}, away \)/);
  assert.match(source, /float fcAway = distance\( cameraPosition, vFarWorld \);/);
});
