// node --test waterfront/look/look.spec-node.mjs
// What can be checked without a GPU: the settings table, level scaling, the URL level, the shadow fit
// (covers the view, snaps to texels, steady under a turn on the spot), and the look's light and haze
// multipliers against a stub renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { LOOK_LEVELS, DEFAULT_LOOK_LEVEL, lookSettings, scaleLook, weatherLook, lookLevelFromParams } from './settings.js';
import { fitShadow, frustumSphere, shadowReach } from './shadow-fit.js';
import { WEATHER_IDS } from '../art/presets.js';

test('every level has the same keys, and cost rises with the level', () => {
  const keys = (o) => Object.keys(o).sort().join(',');
  const base = lookSettings('high');
  for (const id of LOOK_LEVELS) {
    const s = lookSettings(id);
    assert.equal(s.level, id);
    assert.equal(keys(s), keys(base));
    assert.equal(keys(s.ao), keys(base.ao));
    assert.equal(keys(s.shadow), keys(base.shadow));
  }
  const [low, medium, high, ultra] = LOOK_LEVELS.map((id) => lookSettings(id));
  assert.equal(low.post, false, 'low draws straight to the screen');
  assert.ok(medium.ao.samples <= high.ao.samples && high.ao.samples <= ultra.ao.samples);
  assert.ok(medium.shadow.mapSize <= high.shadow.mapSize && high.shadow.mapSize <= ultra.shadow.mapSize);
  assert.equal(lookSettings('nonsense').level, DEFAULT_LOOK_LEVEL);
});

test('the page behind the canvas adds nothing to the picture of the game', () => {
  // (Low draws straight to the canvas. A leaf that covers half a pixel writes .5 there, and the browser adds half of what is behind.)
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  const behind = [...css.matchAll(/#world canvas\s*\{([^}]*)\}/g)].flatMap(([, rule]) => [...rule.matchAll(/background[^:]*:\s*([^;]+);/g)].map(([, value]) => value));
  assert.deepEqual(behind, ['#000']);
});

test('every weather has light multipliers', () => {
  const s = lookSettings();
  for (const id of WEATHER_IDS) {
    const w = weatherLook(s, id);
    for (const k of ['sun', 'hemi', 'env', 'haze']) assert.ok(Number.isFinite(w[k]) && w[k] > 0, `${id}.${k}`);
  }
});

test('overrides merge deeply and copies are independent', () => {
  const a = lookSettings('high', { ao: { intensity: 0.5 } });
  assert.equal(a.ao.intensity, 0.5);
  assert.equal(a.ao.samples, lookSettings('high').ao.samples);
  a.shadow.mapSize = 1;
  assert.notEqual(lookSettings('high').shadow.mapSize, 1);
});

test('scaleLook halves the cost-bearing numbers and keeps power-of-two maps', () => {
  const s = lookSettings('ultra'), h = scaleLook(s, 0.5);
  assert.ok(h.ao.samples < s.ao.samples && h.ao.samples >= 4);
  assert.ok(h.shadow.mapSize < s.shadow.mapSize);
  assert.equal(Math.log2(h.shadow.mapSize) % 1, 0);
  assert.ok(h.shadow.maxDistance >= h.shadow.distance);
});

test('the URL picks the level: ?look first, ?quality=low next', () => {
  assert.equal(lookLevelFromParams(new URLSearchParams('look=medium&quality=low')), 'medium');
  assert.equal(lookLevelFromParams(new URLSearchParams('quality=low')), 'low');
  assert.equal(lookLevelFromParams(new URLSearchParams('')), DEFAULT_LOOK_LEVEL);
});

test('shadow reach grows with height in 10 % steps and stays within its limits', () => {
  const sh = lookSettings('high').shadow;
  assert.equal(shadowReach(sh, 0), sh.distance);
  assert.equal(shadowReach(sh, 1e5), sh.maxDistance);
  const a = shadowReach(sh, 100), b = shadowReach(sh, 101);
  assert.ok(a > sh.distance && a <= sh.maxDistance);
  assert.ok(Math.abs(Math.log(b / a) / Math.log(1.1) - Math.round(Math.log(b / a) / Math.log(1.1))) < 1e-9);
});

function camera(pos, target) {
  const c = new T.PerspectiveCamera(56, 16 / 9, 0.15, 14000);
  c.position.set(...pos); c.lookAt(...target); c.updateMatrixWorld();
  return c;
}

test('the fitted shadow box holds the whole frustum slice and snaps to texels', () => {
  const cam = camera([-1450, 125, -480], [-1070, 95, -769]);
  const light = new T.DirectionalLight();
  const sun = new T.Vector3(-0.64, 0.59, 0.5).normalize();
  const reach = 500, map = 2048;
  const fit = fitShadow(light, cam, sun, reach, { mapSize: map });
  light.shadow.updateMatrices(light);
  // every slice corner projects inside the shadow map
  const ty = Math.tan((cam.fov * Math.PI) / 360), tx = ty * cam.aspect;
  for (const d of [cam.near, reach]) for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const p = new T.Vector3(sx * tx * d, sy * ty * d, -d).applyMatrix4(cam.matrixWorld).applyMatrix4(light.shadow.matrix);
    for (const v of [p.x, p.y, p.z]) assert.ok(v >= 0 && v <= 1, `corner at ${d} m inside the map (${v})`);
  }
  assert.ok(Math.abs(fit.texel - (2 * fit.radius) / map) < 1e-9);
  // the centre sits on whole texels across the light
  const r = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), sun).normalize();
  const k = light.target.position.dot(r) / fit.texel;
  assert.ok(Math.abs(k - Math.round(k)) < 1e-6);
});

test('turning on the spot keeps the box size; moving a little keeps the grid', () => {
  const sun = new T.Vector3(-0.64, 0.59, 0.5).normalize();
  const a = frustumSphere(camera([0, 2, 0], [10, 2, 0]), 150), b = frustumSphere(camera([0, 2, 0], [0, 2, -10]), 150);
  assert.ok(Math.abs(a.radius - b.radius) < 1e-6);
  const light = new T.DirectionalLight();
  const f1 = fitShadow(light, camera([0, 2, 0], [10, 2, 0]), sun, 150).texel;
  const t1 = light.target.position.clone();
  fitShadow(light, camera([0.01, 2, 0], [10.01, 2, 0]), sun, 150);
  // across the light the centre moves by whole texels only (along the light it may slide freely)
  const r = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), sun).normalize(), u = new T.Vector3().crossVectors(sun, r);
  const d = light.target.position.clone().sub(t1);
  for (const axis of [r, u]) { const k = d.dot(axis) / f1; assert.ok(Math.abs(k - Math.round(k)) < 1e-3, 'whole texels: ' + k); }
});

test('createLook scales the sun, sky light and haze on top of the atmosphere', async () => {
  globalThis.window ??= undefined;
  const { createLook } = await import('./index.js');
  const calls = [];
  const renderer = {
    capabilities: { getMaxAnisotropy: () => 16 }, shadowMap: { enabled: true, type: 0 },
    info: { render: { calls: 0, triangles: 0, points: 0, lines: 0 } },
    getRenderTarget: () => null, setRenderTarget() {}, getDrawingBufferSize: (v) => v.set(4, 4),
    render: (scene, cam) => calls.push([scene, cam]),
  };
  const look = createLook(renderer, { level: 'low' });
  assert.equal(renderer.shadowMap.type, T.PCFShadowMap);
  const scene = new T.Scene();
  const sun = new T.DirectionalLight(); sun.name = 'atmosphere-sun';
  const hemi = new T.HemisphereLight(); hemi.name = 'atmosphere-hemisphere';
  scene.add(sun, hemi);
  scene.fog = new T.FogExp2(0xffffff, 0.0001);
  scene.environmentIntensity = 0.4;
  look.attach(scene, { weather: 'clear', sunDirection: new T.Vector3(0, 1, 0) });
  const cam = camera([0, 2, 0], [10, 2, 0]);
  look.render(scene, cam);
  look.render(scene, cam);
  const w = weatherLook(look.settings, 'clear');
  assert.equal(calls.length, 2);
  assert.equal(sun.intensity, w.sun);
  assert.equal(hemi.intensity, w.hemi);
  assert.ok(Math.abs(scene.fog.density - 0.0001 * w.haze) < 1e-12, 'haze applied once, not compounded');
  assert.equal(scene.environmentIntensity, 0.4, 'the reflection scale is put back after the render');
  assert.equal(T.Texture.DEFAULT_ANISOTROPY, Math.min(16, look.settings.anisotropy));
});

test('where the sky has no mesh of its own, no picture searches the whole scene for it again', async () => {
  // (the light sky of phones and of computers without a graphics chip: the search took 6 percent of each frame's script time there)
  globalThis.window ??= undefined;
  const { createLook } = await import('./index.js');
  const look = createLook({
    capabilities: {}, info: { render: {} }, getRenderTarget: () => null, setRenderTarget() {}, getDrawingBufferSize: (v) => v.set(4, 4), render() {},
  }, { level: 'low' });
  const scene = new T.Scene(), cam = camera([0, 2, 0], [10, 2, 0]), search = scene.getObjectByName;
  let searches = 0;
  scene.getObjectByName = function (name) { if (name === 'atmosphere-sky') searches++; return search.call(this, name); };
  look.attach(scene, { weather: 'clear', sunDirection: new T.Vector3(0, 1, 0) });
  const pictures = (n) => { for (let i = 0; i < n; i++) look.render(scene, cam); return searches; };
  assert.equal(pictures(5), 1);
  const sky = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial());
  sky.name = 'atmosphere-sky';
  scene.add(sky);
  assert.equal(pictures(5), 2, 'one that comes later is found, and kept');
  scene.remove(sky);
  assert.equal(pictures(5), 3, 'and looked for once more when it has gone');
});

test('daylight keeps street shade readable without flattening the sunlit side', () => {
  for (const level of LOOK_LEVELS) {
    for (const weather of ['clear', 'morning']) {
      const { sun, hemi, env } = weatherLook(lookSettings(level), weather);
      assert.ok(hemi / sun >= 0.75 && hemi < sun, weather);
      assert.ok(env >= 0.8 && env <= 1, weather);
    }
  }
});
