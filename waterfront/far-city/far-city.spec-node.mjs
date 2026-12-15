// The far city: LC_ALL=C node --test waterfront/far-city/far-city.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { farHullAttributes, hullBox, hullSeed, FAR_EDGE_NONE, FAR_SKIRT_M, KIND_WALL, KIND_ROOF } from './hulls.mjs';
import { MASK, encodeDistance, decodeDistance } from './mask-layout.mjs';
import { FAR_CITY_ANCHORS, patchFarCityFragment, patchFarCityVertex, installFarCityShader, litRoomsTexture } from './shader.js';
import { farCityOn } from './index.js';
import { KNEE_M, CLEAR_M, airAmount, fogDepthScale, lowHaze, farHaze, landHaze, sceneHaze, farAirUniforms, landAirPresent, farFogChunk, patchFarAirFragment } from './air.mjs';
import { PRESETS } from '../art/presets.js';
import { lookSettings } from '../look/settings.js';
import { installFarAir } from '../city-air/shaders.js';
import { FarLayer } from '../../src/render/far-layer.ts';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';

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
  assert.match(far.material.customProgramCacheKey(), /wf:far-city:v2(\+air)?$/);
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

test('the lit rooms pattern is fixed and about a third lit', () => {
  const a = litRoomsTexture(), b = litRoomsTexture();
  assert.deepEqual([...a.image.data], [...b.image.data]);
  assert.equal(a.image.width, 64);
  const lit = [...a.image.data].filter((v, i) => i % 2 === 0 && v > 100).length / 4096;
  assert.ok(lit > 0.2 && lit < 0.42, `lit share ${lit}`);
  assert.ok([...a.image.data].every((v, i) => i % 2 === 0 || v === 0 || v === a.image.data[i - 1]), 'a cool room is as bright as its red channel');
  a.dispose(); b.dispose();
});

test('a software renderer gets the far city only when the page asks, and ?farCity=0 always wins', () => {
  assert.equal(farCityOn(null, false), true);
  assert.equal(farCityOn('1', false), true);
  assert.equal(farCityOn('0', false), false);
  assert.equal(farCityOn(null, true), false, 'a software renderer keeps its light far layer');
  assert.equal(farCityOn('split', true), false);
  assert.equal(farCityOn('1', true), true, 'review captures ask for it');
  assert.equal(farCityOn('0', true), false);
});

// The far land's air of each weather as the game sets it (look/day.js lays the day table over the presets)
// and the scene fog density after the look's haze multiplier.
function weatherAir() {
  const look = lookSettings('high');
  return Object.keys(PRESETS).map((id) => {
    const land = { ...PRESETS[id].land, ...(look.day[id]?.land ?? {}) };
    return {
      id,
      land: [land.visibility, land.hazeHeight, land.lowBoost, land.fogScale],
      fog: PRESETS[id].fog.density * (look.weather[id]?.haze ?? 1),
      low: look.air[id]?.lowHaze ?? 1,
    };
  });
}

test('far hulls keep the near fog inside the knee, then pale with distance in the far land\'s air', () => {
  assert.ok(CLEAR_M < KNEE_M && KNEE_M >= 1400, 'the near tiles (500 m, within 700 m) reach about 1.4 km');
  for (const w of weatherAir()) {
    // The hand-over: a far hull and a near building at the same distance get the same fog.
    for (let d = 100; d <= KNEE_M; d += 50) {
      assert.equal(fogDepthScale(d, w.land[3]), 1);
      assert.equal(lowHaze(d, 0, w.land, w.low), 0);
      if (d <= CLEAR_M) assert.equal(farHaze(d, 20, w.land, w.fog, w.low), sceneHaze(d, w.fog), `${w.id} ${d} m`);
    }
    for (const h of [0, 30, 150, 300]) {
      let last = -1;
      for (let d = 300; d <= 14000; d += 50) {
        const v = farHaze(d, h, w.land, w.fog, w.low);
        assert.ok(v >= last - 1e-12 && v <= 1 && Number.isFinite(v), `${w.id}: haze grows with distance (${d} m, ${h} m up)`);
        last = v;
        // The same air as the hills: never clearer than the land at that distance, and closer to it than the scene fog alone was.
        const land = landHaze(d, h, w.land, w.fog, w.low), before = sceneHaze(d, w.fog);
        assert.ok(v >= land - 1e-9, `${w.id} ${d} m: a hull is not clearer than the land beside it`);
        if (d >= 5000 && w.id !== 'fog') assert.ok(Math.abs(v - land) <= Math.abs(before - land) + 0.005, `${w.id} ${d} m: nearer the land's air than before`);
      }
    }
    // Tower tops stand above the low sea haze.
    assert.ok(airAmount(6000, 200, w.land) <= airAmount(6000, 0, w.land));
  }
  // The morning: a hull 6 km off was milkier than the Marin headlands; now it sits beside them.
  const m = weatherAir().find((w) => w.id === 'morning');
  const [before, after, land] = [sceneHaze(6000, m.fog), farHaze(6000, 0, m.land, m.fog, m.low), landHaze(6000, 0, m.land, m.fog, m.low)];
  assert.ok(before > 0.8 && after < 0.72 && after - land < 0.12, `morning at 6 km: before ${before.toFixed(2)}, after ${after.toFixed(2)}, land ${land.toFixed(2)}`);
});

test('the air uniforms read the far land live, and are off without it', () => {
  let land = null;
  const source = () => land;
  const u = farAirUniforms(source);
  assert.equal(landAirPresent(source), false);
  assert.equal(u.fcFarAirB.value.w, 0, 'off: the shader keeps the scene fog alone');
  assert.equal(u.fcFarAirA.value.w, 1);
  land = {
    uLandAir: { value: new THREE.Vector4(42000, 160, 0.8, 0.5) },
    uHorizon: { value: new THREE.Vector3(0.6, 0.7, 0.8) }, uHorizonSun: { value: new THREE.Vector3(0.9, 0.8, 0.6) },
    uSunDir: { value: new THREE.Vector3(0, 0.3, -0.95) }, uSunTint: { value: new THREE.Vector3(1, 0.9, 0.7) },
    uSkyShape: { value: new THREE.Vector4(2.8, 0, 0, 0) }, uGlow: { value: new THREE.Vector4(0.19, 0, 0, 0) },
  };
  assert.equal(landAirPresent(source), true);
  assert.deepEqual(u.fcFarAirB.value.toArray(), [2.8, 0.19, 1, 1], 'no look on the land: its own low haze');
  land.uLookTown = { value: new THREE.Vector4(1, 0.7, 0, 0) };
  assert.equal(u.fcFarAirB.value.z, 0.7, 'look/air.js lowHaze');
  land.uLandAir.value.x = 30000;
  assert.deepEqual(u.fcFarAirA.value.toArray(), [30000, 160, 0.8, 0.5], 'a weather change is followed');
  assert.equal(u.fcFarAirHorizon.value, land.uHorizon.value, 'the sky\'s own vectors, no copy');
  assert.equal(u.fcFarAirSun.value, land.uSunDir.value);
  // (haze-seams) the sky's OkLab horizon stops and forward scatter, read live (zero without them)
  assert.deepEqual(u.fcFarAirQ0.value.toArray(), [0, 0, 0]);
  land.uSkyQ = { value: [new THREE.Vector3(0.7, 0.7, 0.7), new THREE.Vector3(0.8, 0.75, 0.7)] };
  land.uSkyMie = { value: new THREE.Vector4(1, 1, 1, 0.86) };
  assert.equal(u.fcFarAirQ0.value, land.uSkyQ.value[0]);
  assert.equal(u.fcFarAirQ1.value, land.uSkyQ.value[1]);
  assert.equal(u.fcFarAirMie.value.w, 0.86);
});

test('the air edit: before tone mapping, the scene fog at the land\'s share past the knee, and no edit without the far land', () => {
  const build = (airSource) => {
    const far = new FarLayer({ manifest: { tiles: [], far: [] }, base: '', load: async () => { throw new Error('unused'); } });
    installFarAir(far.material);
    const uniforms = { fcFarMask: { value: null }, fcFarMaskRect: { value: new THREE.Vector4() }, fcFarLit: { value: null } };
    installFarCityShader(far.material, uniforms, { airSource });
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    const key = far.material.customProgramCacheKey();
    far.material.onBeforeCompile(shader, null);
    far.dispose();
    return { key, shader };
  };
  const land = { uLandAir: { value: new THREE.Vector4(42000, 160, 0.8, 0.5) }, uHorizon: { value: new THREE.Vector3() } };
  const on = build(() => land), off = build(() => null);
  assert.match(on.key, /\|wf:far-city:v2\+air$/);
  assert.match(off.key, /\|wf:far-city:v2$/);
  const f = on.shader.fragmentShader;
  assert.ok(f.indexOf('fcFarAirColour( fcRel') < f.indexOf('#include <tonemapping_fragment>'), 'the air mixes in linear light, as the far land does');
  assert.ok(!f.includes('#include <fog_fragment>'));
  assert.ok(f.includes('( vFogDepth * fcFarFogK )') && f.indexOf('fcFarLowHaze - fcFog') > f.indexOf('( vFogDepth * fcFarFogK )'));
  assert.equal(f.split('uniform vec4 fcFarAirA;').length, 2);
  for (const name of ['fcFarAirA', 'fcFarAirB', 'fcFarAirHorizon', 'fcFarAirQ0', 'fcFarAirQ1', 'fcFarAirMie', 'fcFarAirSun', 'fcFarAirTint']) assert.ok(on.shader.uniforms[name], name);
  // (haze-seams) the air is the shared one (look/haze.js AIR_GLSL), along the haze layer where the look patched the fog
  assert.equal(f.split('float wfAirAmount(').length, 2, 'declared once');
  assert.ok(f.includes('wfAirAmount( fcDist, vFarWorld.y, fcLayer, fcFarAirA )'));
  assert.match(f, /#ifdef WF_HAZE\s+fcLayer = wfHazeMean\( cameraPosition\.y, vFarWorld\.y \);\s+#endif/);
  assert.match(f, /#ifdef WF_HAZE\s+vec3 fcLowColour = wfHazeColour\( vFarWorld - cameraPosition, fogColor \);/, 'the low haze takes the haze colour, as the land\'s does');
  assert.ok(f.includes('fcSkyRgb( mix( fcFarAirQ0, fcFarAirQ1,'), 'the sky\'s OkLab horizon blend');
  for (const [open, close] of ['()', '{}']) assert.equal(f.split(open).length, f.split(close).length, `balanced ${open}${close}`);
  // No NaN: every division and pow is guarded.
  for (const guard of ['/ max( fcFarAirA.y, 1.0 )', `${KNEE_M.toFixed(1)} / max( fcDist, 1.0 )`, '/ max( 0.5 * land.x, 1.0 )', '/ max( land.y, 1.0 )', '/ max( 1.0 - fcFog, 1e-3 )',
    'fcRel / max( fcDist, 1e-3 )', 'pow( max( side, 1e-5 ), max( fcFarAirB.x, 0.05 ) )', 'hl > 1e-4 ? d.xz / hl', 'sl > 1e-4 ? fcFarAirSun.xz / sl'])
    assert.ok(f.includes(guard), guard);
  // Low (no far land): no air uniform, no air code; the fragment is the far city's alone.
  assert.ok(!off.shader.fragmentShader.includes('fcFarAir') && off.shader.fragmentShader.includes('#include <fog_fragment>'));
  assert.equal(Object.keys(off.shader.uniforms).filter((k) => k.startsWith('fcFarAir')).length, 0);
  // A look that rewrote the fog chunk without vFogDepth: its whole effect is scaled instead.
  assert.match(farFogChunk('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, 0.5 );'), /fcFarPreFog[\s\S]*fcFarFogK/);
  assert.equal(patchFarAirFragment(THREE.ShaderLib.standard.fragmentShader), null, 'not the far material: untouched');
});
