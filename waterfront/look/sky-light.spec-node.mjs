// node --test waterfront/look/sky-light.spec-node.mjs
// What can be checked without a GPU: the brightness measure (its weights, and the street HDR's value
// it is held to), three's PMREM internals and layout the sky light paints through, the shader's
// portability rules, the weather numbers, and the paint itself against a recording renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import {
  SKY_LIGHT_SIZE, SKY_LIGHT_NAME, DIFFUSE_TARGET, WINDOW_LIGHT, RING_EDGES, RING_ELEV, ringWeights,
  skyLightParams, skylineHaze, skyLightSupported, skyLightTarget, createSkyLight,
} from './sky-light.js';
import { createSkyUniforms } from '../art/sky.js';
import { PRESETS, WEATHER_IDS } from '../art/presets.js';
import { createAtmosphere, resolvePreset } from '../atmosphere.js';
import { WEATHER_LOOKS } from '../city/surface.js';

const R = Math.PI / 180;
const kernel = (e) => 0.6 * Math.max(Math.sin(e), 0) / Math.PI + 0.4 * Math.cos(e) / Math.PI ** 2;

test('the brightness measure: ring weights are the kernel over each band and sum to 1', () => {
  const w = ringWeights();
  assert.equal(w.length, RING_ELEV.length);
  assert.equal(RING_EDGES.length, RING_ELEV.length + 1);
  assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  RING_ELEV.forEach((e, i) => assert.ok(e > RING_EDGES[i] && e < RING_EDGES[i + 1], `ring ${i} samples inside its band`));
  for (let i = 0; i < w.length; i++) {
    const a = RING_EDGES[i] * R, b = RING_EDGES[i + 1] * R, n = 4000;
    let s = 0;
    for (let k = 0; k < n; k++) { const e = a + (k + 0.5) * (b - a) / n; s += kernel(e) * Math.cos(e) * (b - a) / n; }
    assert.ok(Math.abs(2 * Math.PI * s - w[i]) < 1e-6, `ring ${i}: ${w[i]} vs ${2 * Math.PI * s}`);
  }
});

test('the diffuse target is the street HDR\'s own (so every tuned intensity keeps its meaning)', () => {
  const buf = readFileSync(new URL('../assets/urban_street_01_512.hdr', import.meta.url));
  const hdr = new HDRLoader().setDataType(T.FloatType).parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const { width: W, height: H, data } = hdr;
  assert.equal(W / 4, SKY_LIGHT_SIZE, 'the HDR\'s PMREM size');
  let m = 0;
  for (let j = 0; j < H; j++) {
    let row = 0;
    for (let i = 0; i < W; i++) { const o = (j * W + i) * 4; row += 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]; }
    const e = (0.5 - (j + 0.5) / H) * Math.PI; // the first row is the top of the sky
    m += (row / W) * kernel(e) * Math.cos(e) * (Math.PI / H) * 2 * Math.PI;
  }
  assert.ok(Math.abs(m / DIFFUSE_TARGET - 1) < 0.02, `HDR measures ${m.toFixed(4)}, target ${DIFFUSE_TARGET}`);
});

test('three\'s PMREM internals are there, and the target has the HDR PMREM\'s layout (same material programs)', () => {
  assert.ok(skyLightSupported(), 'three upgrade: PMREMGenerator internals moved; main.js falls back to the street HDR');
  const gen = new T.PMREMGenerator(null);
  gen._setSize(512 / 4); // what fromEquirectangular picks for the 512 x 256 HDR
  const theirs = gen._allocateTargets();
  const ours = skyLightTarget();
  for (const k of ['width', 'height']) assert.equal(ours[k], theirs[k], k);
  for (const k of ['mapping', 'type', 'format', 'colorSpace', 'magFilter', 'minFilter', 'generateMipmaps']) assert.equal(ours.texture[k], theirs.texture[k], k);
  assert.equal(ours.depthBuffer, false);
  assert.equal(ours.texture.image.height, theirs.texture.image.height, 'CUBEUV defines come from this height');
  assert.equal(ours.texture.name, SKY_LIGHT_NAME);
  assert.equal(gen._lodMeshes[0].geometry.attributes.position.count, 36);
  assert.ok(gen._lodMeshes[0].geometry.attributes.outputDirection);
  theirs.dispose(); ours.dispose(); gen.dispose();
});

test('weather numbers: windows match the city\'s, haze and parameters stay finite and in range', () => {
  assert.deepEqual(Object.keys(WINDOW_LIGHT).sort(), [...WEATHER_IDS].sort());
  for (const id of WEATHER_IDS) {
    assert.equal(WINDOW_LIGHT[id], WEATHER_LOOKS[id].night, `${id} window light`);
    const p = skyLightParams(resolvePreset(PRESETS[id]), id);
    assert.equal(p.length, 4);
    p.forEach((v) => assert.ok(Number.isFinite(v), `${id}: ${p}`));
    assert.ok(p[1] >= 0.2 && p[1] <= 0.95, `${id} haze ${p[1]}`);
  }
  assert.ok(skylineHaze(PRESETS.fog.fog.density) > 0.8, 'the marine layer hides the skyline');
  assert.ok(skylineHaze(PRESETS.clear.fog.density) < 0.3);
  assert.ok(Number.isFinite(skylineHaze(undefined)));
});

function recordingRenderer() {
  let target = null;
  const r = {
    calls: [], compiled: [], autoClear: true, xr: { enabled: true }, domElement: new EventTarget(),
    capabilities: { getMaxAnisotropy: () => 1, reversedDepthBuffer: false },
    toneMapping: T.ACESFilmicToneMapping, toneMappingExposure: 1,
    getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget(t) { target = t; },
    render(object, camera) {
      r.calls.push({ object, material: object.material, target, viewport: target?.viewport.clone(), scissor: target?.scissorTest, autoClear: r.autoClear, xr: r.xr.enabled, camera,
        ground: object.material?.uniforms?.uEnvGround?.value.toArray() });
    },
    compileAsync(object) { r.compiled.push({ material: object.material, target }); return Promise.resolve(); },
  };
  return r;
}

test('the shader: no sun disc, constant loops, no derivatives or discard, explicit base level in the vertex stage', () => {
  const renderer = recordingRenderer();
  const light = createSkyLight(renderer, createSkyUniforms(null), skyLightTarget());
  const { vertexShader: vs, fragmentShader: fs } = light.material;
  for (const src of [vs, fs]) {
    assert.ok(!/uGlow\.w|fcStars/.test(src), 'no sun disc or stars: the sun lamp lights the scene');
    assert.ok(!/\bdiscard\b|dFdx|dFdy|fwidth/.test(src));
    for (const loop of src.match(/for\s*\([^)]*\)/g) ?? []) assert.match(loop, /^for \(int \w+ = 0; \w+ < \d+; \w+\+\+\)$/, loop);
    assert.match(src, /pow\(mu, 720\.0\)/, 'the tight halo is taken out');
  }
  assert.match(vs, /#define texture2D\(s, uv\) textureLod\(s, uv, 0\.0\)/);
  assert.match(vs, /vGain = clamp\(uEnvLight\.w \/ max\(m, 1e-4\)/);
  assert.equal(light.material.toneMapped, false);
  assert.equal(light.material.blending, T.NoBlending);
  light.dispose();
});

test('a paint: one sky draw into the target, three\'s prefilter, the renderer left as it was', () => {
  const renderer = recordingRenderer();
  const U = createSkyUniforms(null);
  const target = skyLightTarget();
  assert.equal(createSkyLight(renderer, U, new T.WebGLRenderTarget(384, 512)), null, 'only paints its own kind of target');
  const light = createSkyLight(renderer, U, target);
  // the two programs were compiled for the target during loading
  assert.deepEqual(renderer.compiled.map((c) => c.target === target), [true, true]);
  assert.deepEqual(renderer.compiled.map((c) => c.material.name), [SKY_LIGHT_NAME, 'PMREMGGXConvolution']);
  assert.equal(renderer.getRenderTarget(), null);

  const screen = new T.WebGLRenderTarget(8, 8);
  renderer.setRenderTarget(screen);
  const clear = resolvePreset(PRESETS.clear);
  assert.equal(light.needs('clear'), true);
  light.bake(clear, 'clear');
  assert.equal(light.needs('clear'), false);
  assert.equal(light.needs('dusk'), true);
  const [sky, ...filter] = renderer.calls;
  assert.equal(sky.material, light.material);
  assert.equal(sky.target, target);
  assert.deepEqual(sky.viewport.toArray(), [0, 0, 3 * SKY_LIGHT_SIZE, 2 * SKY_LIGHT_SIZE]);
  assert.equal(sky.scissor, true);
  assert.equal(filter.length, 18, 'nine GGX levels, each filtered and copied back');
  assert.ok(filter.every((c) => c.material.name === 'PMREMGGXConvolution'));
  assert.ok(renderer.calls.every((c) => c.autoClear === false && c.xr === false));
  assert.deepEqual(light.uniforms.uEnvLight.value.toArray(), skyLightParams(clear, 'clear'));
  // restored
  assert.equal(renderer.getRenderTarget(), screen);
  assert.equal(renderer.autoClear, true);
  assert.equal(renderer.xr.enabled, true);
  assert.equal(target.scissorTest, false);
  assert.deepEqual(target.viewport.toArray(), [0, 0, target.width, target.height]);

  // the scratch target goes back after each paint and comes again for the next
  const scratch = filter[0].target;
  assert.notEqual(scratch, target);
  let freed = 0;
  scratch.addEventListener('dispose', () => freed++);
  renderer.calls.length = 0;
  light.bake(resolvePreset(PRESETS.dusk), 'dusk');
  assert.equal(renderer.calls.length, 19);
  assert.equal(renderer.calls[1].target, scratch, 'same scratch object, no new target');
  assert.equal(freed, 1);

  // a lost and restored context: paint again
  assert.equal(light.needs('dusk'), false);
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(light.needs('dusk'), true);
  light.dispose();
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
});

test('the atmosphere paints once per weather: at once when instant, halfway through a blend, never per frame', () => {
  const renderer = recordingRenderer();
  const scene = new T.Scene();
  scene.environmentIntensity = 0.34;
  const target = skyLightTarget();
  const paints = () => renderer.calls.filter((c) => c.material?.name === SKY_LIGHT_NAME);
  const plain = createAtmosphere(scene, renderer, { environment: false, landforms: false });
  plain.setWeather('clear', { instant: true });
  plain.update(1 / 60, null, 0);
  plain.dispose();
  assert.equal(renderer.calls.length, 0, 'no skyLight option: no paint');

  const atmosphere = createAtmosphere(scene, renderer, { environment: false, landforms: false, skyLight: target });
  assert.equal(paints().length, 0, 'nothing painted while loading');
  atmosphere.setWeather('clear', { instant: true });
  atmosphere.setWeather('clear', { instant: true });
  assert.equal(paints().length, 1);
  assert.deepEqual(paints()[0].ground, resolvePreset(PRESETS.clear).envGround);
  assert.equal(scene.environmentIntensity, 0.34, 'the route keeps its own intensity');
  assert.equal(scene.environment, null, 'the route sets scene.environment (the same target, repainted)');
  for (let i = 0; i < 30; i++) atmosphere.update(1 / 60, null, i / 60);
  assert.equal(paints().length, 1, 'no repaint while the weather holds');

  atmosphere.setWeather('dusk');
  let frame = -1, after = null;
  for (let i = 0; i < 200; i++) {
    atmosphere.update(1 / 60, null, 1 + i / 60);
    if (frame < 0 && paints().length === 2) { frame = i; after = paints()[1].material.uniforms.uEnvGround.value.toArray(); }
  }
  assert.equal(paints().length, 2, 'one paint for the blend');
  assert.ok(frame >= 70 && frame <= 80, `painted halfway through the 2.5 s blend (frame ${frame})`);
  const dusk = resolvePreset(PRESETS.dusk).envGround;
  assert.deepEqual(paints()[1].ground, dusk, 'painted with the new weather\'s numbers, not the blend\'s');
  const clear = resolvePreset(PRESETS.clear).envGround;
  assert.ok(after.every((v, i) => v !== dusk[i] && (v - clear[i]) * (v - dusk[i]) < 0), 'the sky goes back to the blend after the paint');
  const shared = paints()[1].material.uniforms.uEnvGround.value.toArray();
  shared.forEach((v, i) => assert.ok(Math.abs(v - dusk[i]) < 1e-9, 'blend finished: the sky holds dusk'));

  // a context restored mid-game repaints on the next frame
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
  atmosphere.update(1 / 60, null, 5);
  assert.equal(paints().length, 3);
  const material = paints()[0].material;
  let disposed = 0;
  material.addEventListener('dispose', () => disposed++);
  atmosphere.dispose();
  assert.equal(disposed, 1);
});

test('the route wires it above Low only: the sky light for Medium and up, the street HDR on Low and as fallback', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /low \? addReflection\(renderer\) : Promise\.resolve\(skyLightTarget\(\) \?\? addReflection\(renderer\)\)/);
  assert.match(main, /createLowSky\)\(scene, renderer, \{[^}]*skyLight: env/);
  assert.match(main, /scene\.environment = env\.texture/, 'the route still owns scene.environment');
});
