// LC_ALL=C node --test waterfront/look/haze.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import * as T from 'three';
import {
  patchFogChunks, installHaze, horizonDisplay, fitHorizon, cubic, viewAverage, writeHaze, hazeMean, hazeColour,
  patchSkyHaze, patchWaterHaze, patchLandHaze, installHazeAir, HAZE_GLSL, horizonLinear,
} from './haze.js';
import { hazeLook, lookSettings, weatherLook } from './settings.js';
import { lowFogGlsl } from './sunrise.js';
import { bridgeFog } from '../marine-drive/render.js';
import { PRESETS, WEATHER_IDS } from '../art/presets.js';
import { resolvePreset } from '../atmosphere.js';
import { skyGradient, skyRadiance, skyLobe, SKY_GLOW } from '../art/sky.js';

// three's own chunks, before any test patches the global ones
const THREE_FOG = Object.freeze(Object.fromEntries(['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment'].map((k) => [k, T.ShaderChunk[k]])));
const fogChunks = () => ({ ...THREE_FOG });
const skyOf = (id) => {
  const p = resolvePreset(PRESETS[id]);
  return { horizon: p.horizon, horizonSun: p.horizonSun, sunTint: p.sunTint, sunDir: p.sunDir, warmPow: p.warmPow, glowWide: p.glowWide, mie: skyGradient(p).mie[3] };
};
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('createLook leaves three\'s fog alone on Low and patches it once on Medium and up', async () => {
  const before = T.ShaderChunk.fog_fragment;
  const { createLook } = await import('./index.js');
  createLook({ shadowMap: { enabled: true } }, { level: 'low' });
  assert.equal(T.ShaderChunk.fog_fragment, before, 'Low: no new uniform, no new varying, the same fog');
  assert.equal(T.ShaderLib.standard.uniforms.wfHaze, undefined);
  createLook({ shadowMap: { enabled: true } }, { level: 'medium' });
  const once = T.ShaderChunk.fog_fragment;
  assert.ok(once.includes('wfHazeColour') && T.ShaderChunk.fog_vertex.includes('vWfHazeRel'));
  createLook({ shadowMap: { enabled: true } }, { level: 'high' });
  assert.equal(T.ShaderChunk.fog_fragment, once, 'patched once');
  assert.equal(T.ShaderChunk.fog_fragment.split('wfHazeRay =').length, 2);
});

test('the fog chunks keep three\'s names, so other patches still find them', () => {
  const next = patchFogChunks(fogChunks());
  assert.ok(next);
  for (const k of ['fog_pars_vertex', 'fog_pars_fragment']) assert.ok(next[k].includes('varying vec3 vWfHazeRel;'), k);
  assert.ok(next.fog_vertex.includes('vFogDepth = - mvPosition.z;'), 'three\'s depth is still written');
  assert.ok(next.fog_fragment.includes('fogColor') && next.fog_fragment.includes('vFogDepth'));
  assert.equal(next.fog_fragment.match(/\bfogFactor =/g).length, 2, 'one factor per fog kind');
  // The bridge scales the distance by replacing vFogDepth in its copy of the chunk (marine-drive/render.js).
  const bridge = bridgeFog('a\n#include <fog_fragment>\nb', next.fog_fragment);
  assert.ok(bridge.includes('fogDensity * ( vFogDepth * ggAir.z ) * wfHazeRay * wfHazeLayer'));
  // The trailer's low fog appends to the chunks; the haze still finds three's lines after it.
  const low = lowFogGlsl({ top: 90, soft: 35, density: 0.002 });
  const withLow = fogChunks();
  withLow.fog_fragment += low.fragment; withLow.fog_vertex += low.vertex;
  assert.ok(patchFogChunks(withLow).fog_fragment.includes('lowFogAmount( vLowFogRel, cameraPosition.y )'));
  assert.equal(patchFogChunks({ ...fogChunks(), fog_fragment: '#ifdef USE_FOG\n#endif' }), null, 'unknown chunks: left alone');
});

test('the haze uniform is shared by every material with fog', () => {
  const chunks = fogChunks();
  const lib = { standard: { uniforms: { fogColor: {}, a: {} } }, depth: { uniforms: { a: {} } } };
  const uniformsLib = { fog: { fogColor: { value: new T.Color() } } };
  const u = { value: new Float32Array(20) };
  assert.equal(installHaze({ chunks, shaderLib: lib, uniformsLib, uniform: u }), u);
  assert.equal(lib.standard.uniforms.wfHaze, u);
  assert.equal(lib.depth.uniforms.wfHaze, undefined, 'no fog, no haze');
  // three clones a material's uniforms at compile: a typed array value stays the same object
  assert.equal(T.UniformsUtils.clone(lib.standard.uniforms).wfHaze.value, u.value);
  assert.equal(T.UniformsUtils.merge([uniformsLib.fog, {}]).wfHaze.value, u.value);
  const again = chunks.fog_fragment;
  installHaze({ chunks, shaderLib: lib, uniformsLib, uniform: u });
  assert.equal(chunks.fog_fragment, again, 'idempotent');
});

test('every shader that reads the fog varying also writes it', () => {
  // built-in materials
  for (const [id, sh] of Object.entries(T.ShaderLib)) {
    if (!sh.fragmentShader?.includes('<fog_fragment>')) continue;
    assert.ok(sh.vertexShader.includes('<fog_pars_vertex>') && sh.vertexShader.includes('<fog_vertex>'), id);
  }
  // this repo's own shaders: a file that includes the fragment fog chunks writes the vertex one too
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const p = `${dir}/${name}`;
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(m?js|ts)$/.test(name) && !name.includes('.spec')) files.push(p);
    }
  };
  walk(new URL('..', import.meta.url).pathname);
  walk(new URL('../../src', import.meta.url).pathname);
  let seen = 0;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    if (!src.includes('#include <fog_pars_fragment>')) continue;
    seen++;
    assert.ok(src.includes('#include <fog_vertex>') && src.includes('#include <fog_pars_vertex>'), f);
    assert.ok(!/RawShaderMaterial/.test(src), `${f}: a raw shader has no viewMatrix in its vertex stage`);
  }
  assert.ok(seen >= 3, 'the custom fog shaders were found');
});

test('the haze layer: the fog\'s own density below the floor, thinner above, the mean along the ray', () => {
  const L = { share: 1, height: 300, floor: 25 };
  assert.equal(hazeMean(5, 20, L), 1, 'a street view keeps its haze');
  assert.equal(hazeMean(5, 400, { ...L, share: 0 }), 1, 'share 0: the plain fog');
  assert.equal(hazeMean(5, 400, { ...L, height: 0 }), 1);
  near(hazeMean(325, 325, L), Math.exp(-1), 1e-9, 'one scale height up');
  // against a numeric integral of the density along the ray
  const rho = (y) => Math.exp(-Math.max(y - L.floor, 0) / L.height);
  for (const [a, b] of [[2, 155], [155, 10], [800, 0], [150, 326], [30, 31.5]]) {
    let s = 0; const n = 20000;
    for (let i = 0; i < n; i++) s += rho(a + (b - a) * (i + 0.5) / n);
    near(hazeMean(a, b, L), s / n, 2e-4, `${a} -> ${b}`);
    near(hazeMean(a, b, L), hazeMean(b, a, L), 1e-12, 'either way along the ray');
  }
  near(hazeMean(100, 100.99, L), hazeMean(100, 101.01, L), 1e-4, 'no step where the closed form takes over');
  near(hazeMean(800, 0, { ...L, share: 0.5 }), 1 + (hazeMean(800, 0, L) - 1) * 0.5, 1e-12, 'share mixes toward the plain fog');
  // every weather's layer keeps street views and thins the air above
  for (const id of WEATHER_IDS) {
    const h = hazeLook(id);
    assert.equal(hazeMean(3, 12, h), 1, id);
    assert.ok(hazeMean(155, 10, h) <= 1 && hazeMean(155, 10, h) > 0.5, id);
  }
  assert.equal(hazeLook('fog').share, 0, 'the marine fog keeps its tuned wall');
  assert.equal(hazeLook('nope').share, 0);
  assert.equal(hazeLook('nope').follow, 0);
});

test('the horizon colour: a close cubic in the angle from the sun, warm toward the sun', () => {
  for (const id of WEATHER_IDS) {
    const sky = skyOf(id), a = fitHorizon(sky);
    let err = 0;
    for (let k = 0; k <= 200; k++) {
      const c = -1 + k / 100, want = horizonDisplay(sky, c), got = cubic(a, c);
      for (let i = 0; i < 3; i++) err = Math.max(err, Math.abs(want[i] - got[i]));
    }
    assert.ok(err * 255 < 5, `${id}: within 5/255 of the sky (${(err * 255).toFixed(2)})`);
  }
  for (const id of ['morning', 'dusk']) {
    const sky = skyOf(id), toward = horizonDisplay(sky, 1), away = horizonDisplay(sky, -1);
    assert.ok(toward[0] - toward[2] > away[0] - away[2] + 0.1, `${id}: warm toward the sun, cool away`);
  }
});

test('the haze colour is the sky\'s own horizon: its OkLab blend and forward scatter, without the sun\'s halo', () => {
  // (haze-seams) the sky blends its stops in OkLab and lights the sun's side by forward scatter (art/sky.js): a
  // fog colour fitted to a plain blend stood up to 13/255 off the sky above the band at dusk and 11/255 in the morning
  for (const id of WEATHER_IDS) {
    const p = resolvePreset(PRESETS[id]), sky = skyOf(id), sl = Math.hypot(p.sunDir[0], p.sunDir[2]);
    if (sl < 1e-4) continue;
    const az0 = Math.atan2(p.sunDir[0], -p.sunDir[2]);
    for (const off of [0, 0.4, 1.3, 2.2, Math.PI]) {
      const b = az0 + off, d = [Math.sin(b), 0, -Math.cos(b)];
      const om = Math.max(1 - (d[0] * p.sunDir[0] + d[2] * p.sunDir[2]), 0);
      const halo = p.glowMid * skyLobe(SKY_GLOW.aureole, om) + p.glowTight * skyLobe(SKY_GLOW.core, om);
      const want = skyRadiance(p, d).map((v, i) => v - p.sunTint[i] * halo);
      const got = horizonLinear(sky, Math.cos(off));
      for (let i = 0; i < 3; i++) near(got[i], want[i], 1e-9 * Math.max(1, want[i]), `${id} ${off.toFixed(1)} rgb[${i}]`);
    }
  }
  // the morning's forward scatter: toward the sun the horizon is a third brighter than the plain blend
  const m = skyOf('morning');
  assert.ok(horizonLinear(m, 1)[1] > 1.3 * horizonLinear({ ...m, mie: 0 }, 1)[1]);
});

test('the colour change averages to nothing across the view and is zero when off', () => {
  const sky = skyOf('morning');
  const u = writeHaze(new Float32Array(20), { layer: hazeLook('morning'), follow: 1, sky, view: { az: 2.6, hfov: 1.3 } });
  assert.ok(u.every(Number.isFinite));
  near(Math.hypot(u[7], u[11]), 1, 1e-6, 'the sun\'s compass direction is a unit vector');
  // the atmosphere's seven taps: the weighted mean of the change is zero, so the view keeps the tuned tint
  const base = [0.5, 0.5, 0.5], sum = [0, 0, 0];
  let ws = 0;
  for (let i = -3; i <= 3; i++) {
    const t = i / 3, w = 1 - 0.55 * Math.abs(t), b = 2.6 + t * 0.65;
    const c = hazeColour(u, [Math.sin(b), 0, -Math.cos(b)], base);
    for (let k = 0; k < 3; k++) sum[k] += (c[k] - base[k]) * w;
    ws += w;
  }
  for (let k = 0; k < 3; k++) near(sum[k] / ws, 0, 1e-6, 'mean change');
  // toward the sun the haze is warmer than away from it
  const s = [u[7], 0, u[11]], warm = hazeColour(u, s, base), cool = hazeColour(u, [-s[0], 0, -s[2]], base);
  assert.ok(warm[0] - warm[2] > cool[0] - cool[2] + 0.1);
  // straight down: no direction, no NaN
  assert.ok(hazeColour(u, [0, -1, 0], base).every(Number.isFinite));
  // off: the plain fog colour
  const off = writeHaze(new Float32Array(20).fill(7), { layer: hazeLook('fog'), follow: 0, sky, view: { az: 0, hfov: 1 } });
  assert.deepEqual([...off], new Array(20).fill(0));
  assert.deepEqual(hazeColour(off, [1, 0, 0], base), base);
  // a sun straight overhead has no compass direction: no colour change
  const up = writeHaze(new Float32Array(20), { follow: 1, sky: { ...sky, sunDir: [0, 1, 0] }, view: { az: 0, hfov: 1 } });
  assert.ok(up.every((v) => v === 0));
  // a colour with no change across the compass averages to itself
  near(viewAverage([[0.3, 0.4, 0.5], [0, 0, 0], [0, 0, 0], [0, 0, 0]], [1, 0], 1.2, 1.4)[1], 0.4, 1e-12, 'flat');
});

test('the sky band, the bay\'s far fog and the far land\'s fog take the haze', () => {
  const sky = readFileSync(new URL('../art/sky.js', import.meta.url), 'utf8');
  const water = readFileSync(new URL('../art/water.js', import.meta.url), 'utf8');
  const land = readFileSync(new URL('../art/landforms.js', import.meta.url), 'utf8');
  // the shaders are template strings in those files: the anchors must be in the source text
  assert.ok(patchSkyHaze(sky)?.includes('wfHazeColour(d, fogColor)'), 'sky band');
  assert.ok(patchWaterHaze(water)?.includes('wfHazeColour(vWorld - cameraPosition, fogColor)'), 'bay');
  assert.ok(patchLandHaze(land)?.includes('wfHazeMean(cameraPosition.y, cameraPosition.y + vRel.y)'), 'land');
  assert.equal(patchSkyHaze('void main(){}'), null, 'a missing anchor leaves the shader alone');
  // the functions are declared once, after the fog colour they read
  const p = patchWaterHaze(water);
  assert.equal(p.split('vec3 wfHazeColour(').length, 2);
  assert.ok(p.indexOf('uniform vec3 fogColor;') < p.indexOf('vec3 wfHazeColour('));
  assert.ok(HAZE_GLSL.includes('uniform vec4 wfHaze[ 5 ];'));
});

test('installHazeAir patches the atmosphere meshes and fills the uniform each frame', () => {
  const scene = new T.Scene();
  const U = {
    uHorizon: { value: new T.Vector3(...skyOf('morning').horizon) }, uHorizonSun: { value: new T.Vector3(...skyOf('morning').horizonSun) },
    uSunTint: { value: new T.Vector3(...skyOf('morning').sunTint) }, uSunDir: { value: new T.Vector3(...skyOf('morning').sunDir) },
    uSkyShape: { value: new T.Vector4(skyOf('morning').warmPow, 0, 0, 0) }, uGlow: { value: new T.Vector4(skyOf('morning').glowWide, 0, 0, 0) },
  };
  const skySrc = readFileSync(new URL('../art/sky.js', import.meta.url), 'utf8');
  const m = new T.ShaderMaterial({ uniforms: { ...U }, fragmentShader: skySrc });
  const mesh = new T.Mesh(new T.BufferGeometry(), m); mesh.name = 'atmosphere-sky';
  scene.add(mesh);
  const u = { value: new Float32Array(20) };
  const air = installHazeAir(scene, u, { toneMappingExposure: 1, toneMapping: T.ACESFilmicToneMapping });
  assert.equal(m.uniforms.wfHaze, u);
  assert.equal(air.info().sky, true);
  const cam = new T.PerspectiveCamera(50, 1.7, 1, 1000);
  cam.lookAt(1, 0, 0); cam.updateMatrixWorld();
  air.frame(cam, 'morning', 0);
  near(u.value[0], hazeLook('morning').share, 1e-6, 'share');
  near(u.value[1], 1 / hazeLook('morning').height, 1e-6, '1 / height');
  assert.ok(Math.abs(u.value[8]) > 0.01, 'a colour change');
  // a weather change eases in over about a second, as the sky blends
  air.frame(cam, 'fog', 100);
  assert.ok(u.value[0] > 0 && u.value[0] < hazeLook('morning').share);
  for (let t = 200; t < 6000; t += 100) air.frame(cam, 'fog', t);
  near(u.value[0], 0, 1e-6, 'the fog has no layer');
  // no haze uniform (Low): nothing patched, nothing written
  const none = installHazeAir(scene, null);
  none.frame(cam, 'clear');
  assert.equal(none.info().on, false);
});

test('the tuned visibility holds at street level: clear air to 4 km', () => {
  const s = lookSettings('high');
  const dens = resolvePreset(PRESETS.clear).fogDensity * weatherLook(s, 'clear').haze;
  const fog = (d, y1, y2) => 1 - Math.exp(-((dens * d * hazeMean(y1, y2, hazeLook('clear'))) ** 2));
  assert.ok(fog(4000, 5, 10) < 0.1, 'street view across 4 km');
  near(fog(4000, 5, 10), 1 - Math.exp(-((dens * 4000) ** 2)), 1e-12, 'the same as three\'s fog along the ray');
  assert.ok(fog(4000, 800, 5) < fog(4000, 5, 5), 'from the air the ground is clearer');
});
