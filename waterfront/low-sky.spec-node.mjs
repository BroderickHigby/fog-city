// node --test waterfront/low-sky.spec-node.mjs
// The Low level's sky and light (low-sky.js) against the full atmosphere Medium and High draw: the same
// sky colours away from the clouds, the same sun and sky light after the look, the fog colour across
// the view, and the shader's cost (no texture fetches, a fixed count of transcendental calls, no new draws).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLowSky, lowSkyState, lowSkyRadiance, lowFogColour } from './low-sky.js';
import { PRESETS, WEATHER_IDS } from './art/presets.js';
import { acesFilmic, hexToSrgb, srgbToLinear, linearToSrgb } from './art/tonemap.js';
import { horizonRadiance, skyRadiance, SKY_OKLAB } from './art/sky.js';
import { STARLIGHT } from './art/starlight.js';
import { resolvePreset } from './atmosphere.js';
import { lookSettings, weatherLook } from './look/settings.js';

const RAD = Math.PI / 180;
const dir = (azDeg, elDeg) => [Math.sin(azDeg * RAD) * Math.cos(elDeg * RAD), Math.sin(elDeg * RAD), -Math.cos(azDeg * RAD) * Math.cos(elDeg * RAD)];
const close = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol * Math.max(1, Math.abs(b[i])), `${msg}: ${a} vs ${b}`));

// The reference is art/sky.js skyRadiance, fcSkyBase's own CPU mirror (art/sky.spec-node.mjs holds it to the
// GLSL); lowSkyRadiance mirrors the Low dome's own GLSL, which moves per-sky work to the CPU and takes the glow
// lobes in another form, so this checks that rewrite against the full sky.
test('the Low dome is the full atmosphere sky (without clouds) in every direction and weather', () => {
  for (const id of WEATHER_IDS) {
    const st = lowSkyState(PRESETS[id]), full = resolvePreset(PRESETS[id]);
    for (let az = 0; az < 360; az += 7.5) {
      for (const el of [-5, 0, 0.3, 1, 2.4, 4.9, 5.1, 12, 23.9, 24.1, 40, 65, 89.99, 90]) {
        close(lowSkyRadiance(st, dir(az, el)), skyRadiance(full, dir(az, el)), 1e-6, `${id} az ${az} el ${el}`);
      }
      // and on the horizon, the colour the atmosphere's fog follows (no fog bank on Low)
      close(lowSkyRadiance(st, dir(az, 0)), horizonRadiance({ ...full, bankAmount: 0 }, az * RAD), 1e-6, `${id} horizon ${az}`);
    }
  }
});

test('the stops show the preset display colours; the gradient has no jumps and no NaN', () => {
  for (const id of WEATHER_IDS) {
    const p = PRESETS[id], st = lowSkyState(p);
    const shows = (rad) => acesFilmic(rad);
    const want = (hex) => hexToSrgb(hex).map(srgbToLinear);
    // away from the sun the glow is nil: the horizon, haze and mid stops; straight up the zenith
    const away = p.sun.azimuth + 180;
    close(shows(lowSkyRadiance(st, dir(away, 0))), want(p.sky.horizon), 0.015, `${id} horizon`);
    close(shows(lowSkyRadiance(st, dir(away, p.sky.stops[0]))), want(p.sky.haze), 0.015, `${id} haze`);
    if (p.sun.elevation < 30) close(shows(lowSkyRadiance(st, dir(away, p.sky.stops[1]))), want(p.sky.mid), 0.015, `${id} mid`);
    if (p.sun.elevation < 50) close(shows(lowSkyRadiance(st, [0, 1, 0])), want(p.sky.zenith), 0.015, `${id} zenith`);
    // continuous across each stop (t = sqrt(sin(elevation)))
    for (const t of [st.knots[0], st.knots[1]]) {
      for (const az of [p.sun.azimuth, p.sun.azimuth + 90, away]) {
        const at = (tt) => lowSkyRadiance(st, dir(az, Math.asin(tt * tt) / RAD));
        close(at(t - 1e-6), at(t + 1e-6), 1e-4, `${id} stop ${t}`);
      }
    }
    // the corner cases of the shader: straight up and down, at and opposite the sun
    for (const d of [[0, 1, 0], [0, -1, 0], st.sunDir, st.sunDir.map((v) => -v), [1e-9, 1, 0]]) {
      assert.ok(lowSkyRadiance(st, d).every(Number.isFinite), `${id} ${d}`);
    }
  }
});

test('dusk is warm under the sun and cool across the sky from it, as on Medium', () => {
  const st = lowSkyState(PRESETS.dusk);
  // (right at the sun the glow runs to white, as on Medium; 30 degrees along the horizon it is peach)
  const sunward = acesFilmic(lowSkyRadiance(st, dir(PRESETS.dusk.sun.azimuth + 30, 2)));
  const away = acesFilmic(lowSkyRadiance(st, dir(PRESETS.dusk.sun.azimuth + 180, 3)));
  assert.ok(sunward[0] - sunward[2] > 0.3, 'peach and gold toward the sun');
  assert.ok(away[2] >= away[0] - 0.05, 'mauve-blue away from it (the old Low sky was gold all round)');
});

function fakeRenderer(calls = []) {
  return {
    capabilities: { getMaxAnisotropy: () => 16 }, shadowMap: { enabled: false, type: 0 },
    info: { render: { calls: 0, triangles: 0, points: 0, lines: 0 } },
    toneMapping: T.ACESFilmicToneMapping, toneMappingExposure: 1,
    getRenderTarget: () => null, setRenderTarget() {}, getDrawingBufferSize: (v) => v.set(4, 4),
    render: (scene, cam) => calls.push([scene, cam]),
  };
}

function cameraLooking(azDeg, fov = 50, aspect = 16 / 9) {
  const cam = new T.PerspectiveCamera(fov, aspect, 0.15, 14000);
  cam.position.set(0, 10, 0);
  cam.lookAt(...dir(azDeg, 5).map((v) => v * 100));
  cam.updateMatrixWorld();
  return cam;
}

// (env-balance 2026-12-15: Low keeps the light balance the presets were tuned with; Medium and up count the sky once
// with the sky light map, look/sky-fill.spec-node.mjs, so their sun and map multipliers differ on clear and dusk)
test('after the look, the Low sun and sky light equal the full presets at Low\'s balance', async () => {
  globalThis.window ??= undefined;
  const { createLook } = await import('./look/index.js');
  const renderer = fakeRenderer();
  const look = createLook(renderer, { level: 'low' });
  const scene = new T.Scene();
  const sky = createLowSky(scene, renderer);
  look.attach(scene, sky);
  const cam = cameraLooking(80);
  for (const id of ['clear', 'morning', 'dusk', 'night']) {
    sky.setWeather(id);
    sky.update(0.016, cam, 1);
    look.render(scene, cam);
    const w = weatherLook(lookSettings('low'), id), full = resolvePreset(PRESETS[id]);
    const sun = scene.getObjectByName('atmosphere-sun'), hemi = scene.getObjectByName('atmosphere-hemisphere');
    assert.equal(sky.weather, id);
    assert.equal(sun.intensity, w.sun, `${id}: the look found the Low sun`);
    assert.equal(hemi.intensity, w.hemi);
    const lin = (c, k) => [c.r * k, c.g * k, c.b * k];
    close(lin(sun.color, sun.intensity), full.sunLight.map((v) => v * w.sun), 1e-6, `${id} sun`);
    close(lin(hemi.color, hemi.intensity), full.hemiSky.map((v) => v * w.hemi), 1e-6, `${id} sky light`);
    close(lin(hemi.groundColor, hemi.intensity), full.hemiGround.map((v) => v * w.hemi), 1e-6, `${id} ground bounce`);
    close(sun.position.clone().normalize().toArray(), full.sunDir, 1e-9, `${id} sun direction`);
    assert.ok(Math.abs(scene.fog.density - PRESETS[id].fog.density * w.haze) < 1e-12, `${id}: Medium's haze`);
  }
  assert.equal(renderer.toneMappingExposure, 1, 'one exposure for every level');
});

test('the fog colour is the horizon across the view, and the Bay fades to the same colour', () => {
  const scene = new T.Scene(), renderer = fakeRenderer();
  const sky = createLowSky(scene, renderer);
  sky.setWeather('dusk');
  const st = lowSkyState(PRESETS.dusk), az = PRESETS.dusk.sun.azimuth;
  const fogAt = (a) => {
    const cam = cameraLooking(a);
    sky.update(0.016, cam, 2);
    return scene.fog.color.clone().convertLinearToSRGB().toArray();
  };
  const toward = fogAt(az), away = fogAt(az + 180);
  const hfov = 2 * Math.atan(Math.tan(25 * RAD) * 16 / 9);
  close(toward, lowFogColour(st, az * RAD, hfov), 1e-4, 'fog toward the sunset');
  assert.ok(toward[0] - toward[2] > away[0] - away[2] + 0.15, 'warmer toward the sun, cooler away');
  assert.equal(scene.background, scene.fog.color, 'the clear colour is the fog colour');
  // the sea's horizon radiance shows as the fog colour (Bay and sky meet with no seam)
  const sea = scene.getObjectByName('low-sky-water').material;
  const h = sea.uniforms.horizon.value;
  close(acesFilmic([h.r, h.g, h.b]).map(linearToSrgb), away, 0.01, 'sea horizon');
  assert.equal(sea.fog, true, 'the sea reads the scene fog density, haze multiplier included');
});

test('the dome shades only uncovered sky: far plane, after the city, no fetches, a fixed op budget', () => {
  const scene = new T.Scene();
  createLowSky(scene, fakeRenderer());
  const meshes = [], lights = [];
  scene.traverse((o) => { if (o.isMesh) meshes.push(o); if (o.isLight) lights.push(o); });
  assert.deepEqual(meshes.map((m) => m.name).sort(), ['low-sky', 'low-sky-water'], 'still two draws');
  assert.equal(lights.length, 2, 'still one sun and one sky light');
  const sky = scene.getObjectByName('low-sky'), m = sky.material;
  assert.equal(sky.renderOrder, 1002);
  assert.equal(m.depthWrite, false);
  assert.equal(m.depthFunc, T.LessEqualDepth);
  assert.equal(m.side, T.BackSide);
  assert.equal(m.transparent, false);
  assert.match(m.vertexShader, /p\.z = p\.w;/);
  const body = m.fragmentShader.replace(STARLIGHT, '').replace(/\/\/.*$/gm, '');
  assert.ok(!/texture|discard|dFd|fwidth|gl_FragDepth/.test(body), 'no fetches, no discard, no new derivatives');
  const count = (src, re) => (src.match(re) ?? []).length;
  const main = body.slice(body.indexOf('void main()')), at = body.indexOf('float fcLowLobe(');
  const lobe = body.slice(at, body.indexOf('\n', at));
  // transcendental calls a sky pixel makes (stars only at night, as before): pin them so the cost cannot creep.
  // The piecewise-linear dome before the full sky's OkLab rewrite made 9 (log2 2, exp2 5, sqrt 1, inversesqrt 1);
  // the OkLab cubic with its knots worked out per weather, and the three lobes at one inversesqrt each, make 9 too.
  const calls = (re) => count(main, re) + count(main, /\bfcLowLobe\(/g) * count(lobe, re);
  assert.deepEqual({ log2: calls(/\blog2\(/g), exp2: calls(/\bexp2\(/g), sqrt: calls(/\bsqrt\(/g), inversesqrt: calls(/\binversesqrt\(/g), pow: calls(/\bpow\(/g) },
    { log2: 1, exp2: 3, sqrt: 1, inversesqrt: 4, pow: 0 });
  // the gradient's colour helpers are art/sky.js's own GLSL (not a copy), and they make no transcendental calls
  assert.ok(m.fragmentShader.includes(SKY_OKLAB), 'the Low dome runs art/sky.js SKY_OKLAB');
  assert.ok(!/\b(log2|exp2|exp|log|pow|sqrt|inversesqrt|length|normalize)\(/.test(SKY_OKLAB.replace(/\/\/.*$/gm, '')));
  assert.equal(count(main, /\bfcLowLobe\(/g), 3, 'the broad, aureole and core lobes');
  // every uniform the dome declares has a value (uSkyQ: the six OkLab stops setSkyGradient uploads)
  for (const [, , names] of m.fragmentShader.matchAll(/uniform\s+(\w+)\s+([^;]+);/g)) {
    for (const n of names.split(',').map((x) => x.trim().replace(/\[.*$/, ''))) assert.ok(n in m.uniforms, `${n} has a value`);
  }
  assert.equal(m.uniforms.uSkyQ.value.length, 6);
  assert.match(body, /#include <tonemapping_fragment>/);
  const sea = scene.getObjectByName('low-sky-water').material.fragmentShader;
  assert.equal((sea.match(/texture2D\(/g) ?? []).length, 2, 'the sea keeps its two slope fetches');
});

test('an unknown weather falls back to the default, and sky.update works before a camera exists', () => {
  const scene = new T.Scene(), sky = createLowSky(scene, {});
  sky.setWeather('not-a-weather');
  assert.equal(sky.weather, 'dusk');
  sky.update(0.016, null, 3);
  assert.ok([scene.fog.color.r, scene.fog.color.g, scene.fog.color.b].every(Number.isFinite));
});
