// node --test waterfront/look/shadow-fit.spec-node.mjs
// The sun shadow's fit and filter (sun-shadows, 2026-12-15): the box size holds still while the chase camera's
// field of view swings with speed (no crawling texel grid), and the tent filter that replaces three's noisy
// turned taps on Medium and High is a smooth, centred, normalised tent with no new uniform.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { fitShadow, steadyRadius, RADIUS_STEP, tentTaps, tentShadowChunk, installTentShadow, TENT_SHADOW } from './shadow-fit.js';
import { softShadowChunk } from './trailer-light.js';
import { filterDepthComparisons } from './depth-filter.js';
import { lookSettings } from './settings.js';

const SUN = new T.Vector3(-0.39, 0.87, 0.3).normalize(); // 15:00 on the clear day: compass 245, 61 degrees up

function chaseCamera(fov, at = [0, 3.4, 0], aspect = 16 / 9) {
  const c = new T.PerspectiveCamera(fov, aspect, 0.15, 14000);
  c.position.set(...at); c.lookAt(at[0], at[1] - 0.8, at[2] - 10); c.updateMatrixWorld();
  return c;
}

function cornersInside(light, cam, reach) {
  light.shadow.updateMatrices(light);
  const ty = Math.tan((cam.fov * Math.PI) / 360), tx = ty * cam.aspect;
  for (const d of [cam.near, reach]) for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const p = new T.Vector3(sx * tx * d, sy * ty * d, -d).applyMatrix4(cam.matrixWorld).applyMatrix4(light.shadow.matrix);
    if (![p.x, p.y, p.z].every((v) => v >= 0 && v <= 1)) return false;
  }
  return true;
}

test('steadyRadius: always covers, steps on an 8 % ladder, holds one step of slack', () => {
  for (const need of [0.5, 30, 88.2, 119.4, 450, 1000]) {
    const { index, radius } = steadyRadius(need);
    assert.ok(radius >= need, `${need} covered by ${radius}`);
    assert.ok(radius < need * RADIUS_STEP * (1 + 1e-9), 'the smallest step that covers');
    assert.ok(Math.abs(radius - RADIUS_STEP ** index) < 1e-9 * radius);
  }
  const a = steadyRadius(100);
  // a little less need keeps the step (and one whole step less too); more need steps up at once
  assert.equal(steadyRadius(100 / RADIUS_STEP ** 0.5, a.index).index, a.index);
  assert.equal(steadyRadius(100 / RADIUS_STEP, a.index).index, a.index);
  assert.equal(steadyRadius(100 / RADIUS_STEP ** 2.2, a.index).index, a.index - 1, 'down to one step of slack');
  const far = 100 / RADIUS_STEP ** 9.5;
  assert.equal(steadyRadius(far, a.index).index, steadyRadius(far).index + 1, 'a cut from the air comes down at once');
  assert.equal(steadyRadius(RADIUS_STEP ** a.index * 1.01, a.index).index, a.index + 1);
  assert.equal(steadyRadius(NaN).radius > 0, true);
});

test('a race start: the field of view swings from 56 to 67 degrees and back, the texel grid changes only a few times', () => {
  const light = new T.DirectionalLight();
  const reach = 88, map = 3072;
  const texels = [];
  const fovs = [];
  for (let f = 56; f <= 67; f += 0.05) fovs.push(f);
  for (let i = 0; i < 200; i++) fovs.push(67 + 0.4 * Math.sin(i * 0.7)); // speed wobble at the top
  for (let f = 67; f >= 56; f -= 0.05) fovs.push(f);
  for (const [i, fov] of fovs.entries()) {
    const cam = chaseCamera(fov, [0, 3.4, -i * 0.9]);
    const fit = fitShadow(light, cam, SUN, reach, { mapSize: map });
    assert.ok(cornersInside(light, cam, reach), `fov ${fov.toFixed(2)}: the whole slice is in the map`);
    texels.push(fit.texel);
  }
  let changes = 0;
  for (let i = 1; i < texels.length; i++) {
    if (texels[i] === texels[i - 1]) continue;
    changes++;
    const ratio = Math.max(texels[i], texels[i - 1]) / Math.min(texels[i], texels[i - 1]);
    assert.ok(Math.abs(ratio - RADIUS_STEP) < 1e-9, 'one ladder step at a time');
  }
  // before: a new texel size on every one of the ~650 frames; now about 3 steps up and 3 down
  assert.ok(changes > 0 && changes <= 8, `${changes} texel changes`);
  const wobble = texels.slice(221, 421);
  assert.equal(new Set(wobble).size, 1, 'a speed wobble at the top keeps the grid');
});

test('driving straight at one field of view: one texel size, the box moves by whole texels across the light', () => {
  const light = new T.DirectionalLight();
  const r = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), SUN).normalize(), u = new T.Vector3().crossVectors(SUN, r);
  let first = null;
  for (let i = 0; i < 60; i++) {
    const fit = fitShadow(light, chaseCamera(61.3, [i * 0.37, 3.4, -i * 0.61]), SUN, 88, { mapSize: 3072 });
    first ??= fit.texel;
    assert.equal(fit.texel, first);
    for (const axis of [r, u]) {
      const k = light.target.position.dot(axis) / fit.texel;
      assert.ok(Math.abs(k - Math.round(k)) < 1e-4, 'whole texels: ' + k);
    }
  }
});

test('steady: false gives the exact fit (the old behaviour)', () => {
  const cam = chaseCamera(60);
  const a = fitShadow(new T.DirectionalLight(), cam, SUN, 88, { mapSize: 3072, steady: false });
  const b = fitShadow(new T.DirectionalLight(), cam, SUN, 88, { mapSize: 3072 });
  assert.ok(b.radius >= a.radius && b.radius < a.radius * RADIUS_STEP * (1 + 1e-9));
});

// 1D weight of texel k (centre k + 0.5) for a pixel at x (texel units): the two taps of tentTaps, each a
// hardware linear filter between two texel centres, as the GLSL does it
function weight(x, k) {
  const t = x + 0.5, cell = Math.floor(t), f = t - cell;
  const { w, o } = tentTaps(f);
  let sum = 0;
  for (let j = 0; j < 2; j++) {
    const q = cell - 0.5 + o[j] - 0.5, i0 = Math.floor(q), a = q - i0;
    if (i0 === k) sum += w[j] * (1 - a);
    if (i0 + 1 === k) sum += w[j] * a;
  }
  return sum / 4;
}

test('tent taps: weights sum to one, the kernel is a centred tent 2 texels each way', () => {
  for (let f = 0; f < 1; f += 0.0625) {
    const { w, o } = tentTaps(f);
    assert.ok(Math.abs(w[0] + w[1] - 4) < 1e-12);
    assert.ok(w[0] >= 1 && w[1] >= 1, 'no division by a small weight');
    assert.ok(o.every(Number.isFinite));
  }
  for (let x = 7.3; x < 13; x += 0.137) {
    let total = 0;
    for (let k = 0; k < 24; k++) total += weight(x, k);
    assert.ok(Math.abs(total - 1) < 1e-12, 'partition of unity at ' + x);
  }
  for (let d = -2.4; d <= 2.4; d += 0.01) {
    const expect = Math.max(0, 2 - Math.abs(d)) / 4;
    assert.ok(Math.abs(weight(10.5 + d, 10) - expect) < 1e-9, `tent at ${d.toFixed(2)}`);
  }
});

test('tent: a shadow edge is a smooth ramp with no steps or jumps across texel cells', () => {
  const lit = (k) => (k >= 10 ? 1 : 0); // edge on the boundary between texels 9 and 10 (x = 10)
  const value = (x) => { let v = 0; for (let k = 0; k < 24; k++) v += weight(x, k) * lit(k); return v; };
  assert.ok(Math.abs(value(10) - 0.5) < 1e-12, 'half lit on the edge');
  let last = value(7);
  for (let x = 7.001; x < 13; x += 0.001) {
    const v = value(x);
    assert.ok(v >= last - 1e-12, 'monotone');
    assert.ok(v - last < 0.0006, 'continuous: ' + (v - last));
    last = v;
  }
  assert.equal(value(7.9), 0); assert.equal(value(12.1), 1);
});

test('tent chunk: replaces three r186\'s turned taps in getShadow only, adds no uniform, keeps the fade anchor', () => {
  const src = T.ShaderChunk.shadowmap_pars_fragment;
  const out = tentShadowChunk(src);
  assert.notEqual(out, src);
  assert.equal(out.split('vogelDiskSample( 0, 5, phi )').length, src.split('vogelDiskSample( 0, 5, phi )').length - 1, 'getShadow\'s 5 taps went');
  assert.ok(out.includes('vogelDiskSample( 0, 5, phi );'), 'the point-light shadow keeps its own taps');
  assert.equal((out.match(/interleavedGradientNoise\( gl_FragCoord\.xy \)/g) ?? []).length, 1, 'only the point light turns per pixel');
  assert.equal((out.match(/\buniform\b/g) ?? []).length, (src.match(/\buniform\b/g) ?? []).length);
  assert.equal((TENT_SHADOW.match(/texture\( shadowMap,/g) ?? []).length, 4, '4 taps (three had 5)');
  assert.ok(out.includes('return mix( 1.0, shadow, shadowIntensity );'), 'the border fade (look/index.js) still finds its place');
  assert.ok(!/\bdFdx|\bdFdy|fwidth|discard|\bfor\s*\(/.test(TENT_SHADOW), 'no derivatives, discard or loops');
  assert.equal(tentShadowChunk(out), out, 'once only');
  // after the trailer's own taps (look/trailer-light.js) it leaves the chunk alone
  const trailer = softShadowChunk(src, 16);
  assert.equal(tentShadowChunk(trailer), trailer);
  // the GPUs without depth compare keep their own filter (look/depth-filter.js patches the basic path)
  assert.notEqual(filterDepthComparisons(out), out);
});

test('installTentShadow patches a chunk table once', () => {
  const chunks = { shadowmap_pars_fragment: T.ShaderChunk.shadowmap_pars_fragment };
  assert.equal(installTentShadow(chunks), true);
  assert.ok(chunks.shadowmap_pars_fragment.includes('lookW0'));
  const once = chunks.shadowmap_pars_fragment;
  assert.equal(installTentShadow(chunks), true);
  assert.equal(chunks.shadowmap_pars_fragment, once);
});

test('settings: Medium and High take the tent (reach 2 texels); Ultra and Cinematic keep three\'s filter', () => {
  for (const id of ['medium', 'high']) {
    const sh = lookSettings(id).shadow;
    assert.equal(sh.filter, 'tent', id);
    assert.equal(sh.radius, 2, id);
    assert.equal(sh.mapSize, 3072, id + ': same map');
  }
  for (const id of ['ultra', 'cinema']) assert.equal(lookSettings(id).shadow.filter, 'vogel', id);
});
