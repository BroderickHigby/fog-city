// node --test waterfront/low-sky.spec-node.mjs
// The Low level's sky and light (low-sky.js) against the full atmosphere Medium and High draw: the same
// sky colours away from the clouds, the same sun and sky light after the look, the fog colour across
// the view, and the shader's cost (one fetch from its sky table, a fixed count of transcendental calls, no new draws).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createLowSky, lowSkyState, lowSkyRadiance, lowFogColour, LOW_SKY_TABLE } from './low-sky.js';
import { PRESETS, WEATHER_IDS } from './art/presets.js';
import { acesFilmic, hexToSrgb, srgbToLinear, linearToSrgb } from './art/tonemap.js';
import { horizonRadiance, skyRadiance } from './art/sky.js';
import { STARLIGHT } from './art/starlight.js';
import { resolvePreset } from './atmosphere.js';
import { lookSettings, weatherLook } from './look/settings.js';

const RAD = Math.PI / 180;
const dir = (azDeg, elDeg) => [Math.sin(azDeg * RAD) * Math.cos(elDeg * RAD), Math.sin(elDeg * RAD), -Math.cos(azDeg * RAD) * Math.cos(elDeg * RAD)];
const close = (a, b, tol, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol * Math.max(1, Math.abs(b[i])), `${msg}: ${a} vs ${b}`));

// The reference is art/sky.js skyRadiance, fcSkyBase's own CPU mirror (art/sky.spec-node.mjs holds it to the
// GLSL); lowSkyRadiance mirrors the Low dome's own GLSL: the sky table, filtered as the GPU filters it, plus the
// aureole and core worked out per pixel. Between texels the table is a bilinear blend, so the match is checked
// where it shows: after tone mapping, to within 0.45 of an 8-bit step (less than the dome's own half-step
// dither; a 0.5 x 0.1 degree grid in every weather finds at most 0.37), and in radiance to 1%.
const shown = (rad) => acesFilmic(rad).map((v) => linearToSrgb(v) * 255);
const looksSame = (a, b, msg) => {
  const sa = shown(a), sb = shown(b);
  sa.forEach((v, i) => assert.ok(Math.abs(v - sb[i]) <= 0.45, `${msg}: shows ${sa} vs ${sb} (of 255)`));
  close(a, b, 0.01, msg);
};
test('the Low dome is the full atmosphere sky (without clouds) in every direction and weather', () => {
  for (const id of WEATHER_IDS) {
    const st = lowSkyState(PRESETS[id]), full = resolvePreset(PRESETS[id]);
    for (let az = 0; az < 360; az += 2.5) {
      for (let el = 0; el <= 90; el += 0.7) looksSame(lowSkyRadiance(st, dir(az, el)), skyRadiance(full, dir(az, el)), `${id} az ${az} el ${el}`);
      for (const el of [0.3, 1, 2.4, 4.9, 5.1, 12, 23.9, 24.1, 40, 65, 89.99, 90]) {
        looksSame(lowSkyRadiance(st, dir(az, el)), skyRadiance(full, dir(az, el)), `${id} az ${az} el ${el}`);
      }
      // and on the horizon, the colour the atmosphere's fog follows (no fog bank on Low)
      looksSame(lowSkyRadiance(st, dir(az, 0)), horizonRadiance({ ...full, bankAmount: 0 }, az * RAD), `${id} horizon ${az}`);
    }
    // below the horizon the dome reads the horizon's row; there the fog band shows only the fog colour, on Low as on Medium
    assert.ok(PRESETS[id].sky.band[0] >= 0 && st.band[0] >= 0, `${id}: the fog band covers the sky below the horizon`);
  }
});

test('the sky table is art/sky.js skyRadiance at every texel, less the aureole and core', () => {
  const { width, height } = LOW_SKY_TABLE;
  assert.deepEqual([width, height], [48, 64], 'the bake cost: 3072 skyRadiance calls a weather');
  for (const id of WEATHER_IDS) {
    const p = PRESETS[id], st = lowSkyState(p), full = resolvePreset(p);
    assert.equal(st.table.length, width * height * 4);
    for (let j = 0; j < height; j += 3) {
      const el = Math.asin((j / (height - 1)) ** 2) / RAD;
      for (let i = 0; i < width; i++) {
        // x = |sin(half the azimuth from the sun)|, on either side of it
        const daz = 2 * Math.asin(i / (width - 1)) / RAD;
        for (const az of [p.sun.azimuth + daz, p.sun.azimuth - daz]) close(lowSkyRadiance(st, dir(az, el)), skyRadiance(full, dir(az, el)), 2e-3, `${id} texel ${i},${j}`);
      }
    }
  }
  // baked once per preset: the same preset again is the same table, a changed one is baked anew
  assert.equal(lowSkyState(PRESETS.dusk), lowSkyState(PRESETS.dusk));
  const warmer = structuredClone(PRESETS.dusk);
  warmer.sky.horizonSun = '#ff8a3d';
  const a = lowSkyState(PRESETS.dusk), b = lowSkyState(warmer), d = dir(PRESETS.dusk.sun.azimuth + 20, 1);
  assert.notEqual(b, a);
  close(lowSkyRadiance(b, d), skyRadiance(resolvePreset(warmer), d), 0.01, 'a preset change reaches the table');
  assert.ok(lowSkyRadiance(b, d)[2] < lowSkyRadiance(a, d)[2] - 0.01, 'and shows');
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
    for (const t of p.sky.stops.map((e) => Math.sqrt(Math.sin(e * RAD)))) {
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

test('the dome shades only uncovered sky: far plane, after the city, one table fetch, a fixed op budget', () => {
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
  const count = (src, re) => (src.match(re) ?? []).length;
  const main = body.slice(body.indexOf('void main()')), at = body.indexOf('float fcLowLobe(');
  const lobe = body.slice(at, body.indexOf('\n', at));
  assert.ok(!/discard|dFd|fwidth|gl_FragDepth|\bfor\b|\bwhile\b/.test(body), 'no discard, no derivatives, no loops');
  assert.deepEqual(main.match(/\bif\b.*$/gm), ['if (uSunFlat.z > 0.0) col += fcStars(d) * uSunFlat.z;'], 'one branch: the stars, at night only');
  assert.equal(count(body, /\btexture(2D)?\(/g), 1, 'one fetch: the sky table');
  // transcendental calls a sky pixel makes: pin them so the cost cannot creep. The piecewise-linear dome before the
  // full sky's OkLab rewrite made 9 (log2 2, exp2 5, sqrt 1, inversesqrt 1), the OkLab cubic 9; the table makes 5:
  // its two coordinates (inversesqrt and sqrt for the azimuth, sqrt for the elevation) and the two sharp lobes.
  // Scalar ops with tone mapping, fog band and dither (glslang + spirv-opt, as the report counts): 327 -> 145.
  const calls = (re) => count(main, re) + count(main, /\bfcLowLobe\(/g) * count(lobe, re);
  assert.deepEqual({ log2: calls(/\blog2\(/g), exp2: calls(/\bexp2\(/g), sqrt: calls(/\bsqrt\(/g), inversesqrt: calls(/\binversesqrt\(/g), pow: calls(/\bpow\(/g) },
    { log2: 0, exp2: 0, sqrt: 2, inversesqrt: 3, pow: 0 });
  assert.equal(count(main, /\bfcLowLobe\(/g), 2, 'the aureole and core lobes');
  assert.ok(!/fcSkyRgb|fcSkySlope|uSkyQ/.test(body), 'no per-pixel OkLab cubic');
  // every uniform the dome declares has a value
  for (const [, , names] of m.fragmentShader.matchAll(/uniform\s+(\w+)\s+([^;]+);/g)) {
    for (const n of names.split(',').map((x) => x.trim().replace(/\[.*$/, ''))) assert.ok(n in m.uniforms, `${n} has a value`);
  }
  // the table: 24 KB of half floats, filtered, no mipmaps, clamped at the edges, holding the weather's bake
  const table = m.uniforms.uSkyTable.value;
  assert.ok(table.isDataTexture);
  assert.deepEqual([table.image.width, table.image.height, table.format, table.type], [48, 64, T.RGBAFormat, T.HalfFloatType]);
  assert.deepEqual([table.minFilter, table.magFilter, table.wrapS, table.wrapT, table.generateMipmaps],
    [T.LinearFilter, T.LinearFilter, T.ClampToEdgeWrapping, T.ClampToEdgeWrapping, false]);
  assert.equal(table.image.data.byteLength, 24576);
  assert.deepEqual(table.image.data, lowSkyState(PRESETS.dusk).table, 'the default weather\'s table');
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
