// node --test waterfront/pop-in-fade/pop-in-fade.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  ign, keeps, bandShare, bandFades, bandFlipped, popFadeParam, popFadeOn, streetLifeFade, STREET_LIFE_CLASSES,
  crowdFade, patchPopFade, popFadeKey, POP_FADE_KEY,
} from './fade.mjs';
import { popFade, popFadeMaterial } from './index.js';
import { RANGES, streetLifeMaterial } from '../street-life/index.js';

const here = (p) => new URL(p, import.meta.url);
const STREET_LIFE_STEP = 10; // street-life/index.js REFRESH_M (checked against the source below)

/** Share of a w x h block of pixels a thing at `share` covers. */
function coverage(share, flipped = false, w = 128, h = 128) {
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (keeps(x + 0.5, y + 0.5, share, flipped)) n++;
  return n / (w * h);
}

test('the dither is even: a thing at share s covers s of the pixels, on either side of a cross-dissolve', () => {
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const n = ign(x + 0.5, y + 0.5); assert.ok(n >= 0 && n < 1); }
  for (const s of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
    assert.ok(Math.abs(coverage(s) - s) < 0.01, `share ${s}: ${coverage(s)}`);
    assert.ok(Math.abs(coverage(s, true) - s) < 0.01, `flipped share ${s}: ${coverage(s, true)}`);
  }
  // No visible tile: a 4 x 4 block at half share is never all on or all off.
  for (let by = 0; by < 32; by += 4) for (let bx = 0; bx < 32; bx += 4) {
    let on = 0;
    for (let y = by; y < by + 4; y++) for (let x = bx; x < bx + 4; x++) on += keeps(x + 0.5, y + 0.5, 0.5) ? 1 : 0;
    assert.ok(on > 2 && on < 14, `block ${bx},${by}: ${on} of 16`);
  }
});

test('a near form at share s and its far form at 1 - s draw every pixel once', () => {
  for (const s of [0.05, 0.3, 0.5, 0.77, 0.95]) {
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
      const near = keeps(x + 0.5, y + 0.5, s), far = keeps(x + 0.5, y + 0.5, 1 - s, true);
      assert.ok(near !== far, `pixel ${x},${y} at ${s}: near ${near}, far ${far}`);
    }
  }
});

test('a band rises, falls, or is off; the curve is linear and clamped', () => {
  const fall = [0, 0, 100, 120];
  assert.equal(bandShare(fall, 50), 1);
  assert.equal(bandShare(fall, 100), 1);
  assert.equal(bandShare(fall, 110), 0.5);
  assert.equal(bandShare(fall, 120), 0);
  assert.equal(bandShare(fall, 500), 0);
  const both = [100, 120, 300, 340];
  assert.equal(bandShare(both, 90), 0);
  assert.equal(bandShare(both, 105), 0.25);
  assert.equal(bandShare(both, 200), 1);
  assert.equal(bandShare(both, 330), 0.25);
  assert.equal(bandShare([0, 0, 0, 0], 1e5), 1);
  assert.equal(bandFades([0, 0, 0, 0]), false);
  assert.equal(bandFades(fall), true);
  assert.equal(bandFlipped(fall), false);
  assert.equal(bandFlipped(both), true);
});

test('?popFade: off, a frozen share, or live; never on Low', () => {
  assert.equal(popFadeParam(''), null);
  assert.equal(popFadeParam('?popFade=off'), 'off');
  assert.equal(popFadeParam('?popFade=0.5'), 0.5);
  assert.equal(popFadeParam('?popFade=0'), 0);
  assert.equal(popFadeParam('?popFade=2'), null);
  assert.equal(popFadeParam('?popFade=abc'), null);
  assert.equal(popFadeOn('', 'high'), true);
  assert.equal(popFadeOn('', 'medium'), true);
  assert.equal(popFadeOn('?popFade=0.5', 'medium'), true);
  assert.equal(popFadeOn('', 'low'), false);
  assert.equal(popFadeOn('?popFade=off', 'high'), false);
  // (Node has no page: High, live)
  assert.equal(popFade.on, true);
  assert.equal(popFade.freeze, null);
});

// street-life/index.js refresh(): which sets draw a piece the refresh found `d` metres from the camera (as classes).
function streetLifeSets(fade, kind, d) {
  const r = RANGES, C = STREET_LIFE_CLASSES;
  if (kind === 'car') {
    if (d < r.carNear) return d >= fade.farFrom.car ? [C.car, C.carFar] : [C.car];
    return d < r.carFar ? [C.carFar] : [];
  }
  const small = kind === 'small', nearR = small ? r.smallNear : r.facadeNear, far = kind === 'bay';
  if (d < nearR) return [small ? C.small : C.facade, ...(far && d >= fade.farFrom.facade ? [C.facadeFar] : [])];
  return far && d < r.facadeFar ? [C.facadeFar] : [];
}

test('street-life: each piece is fully drawn once near, dissolves out before the cut, and a far form takes over without a gap', () => {
  const fade = streetLifeFade(RANGES, STREET_LIFE_STEP);
  const { bands } = fade;
  assert.equal(bands.length, 6);
  assert.deepEqual(bands[0], [0, 0, 0, 0]);
  // The camera moves at most STREET_LIFE_STEP metres between refreshes: d is what the refresh saw, d + e now.
  const cut = { small: RANGES.smallNear, bay: RANGES.facadeFar, roof: RANGES.facadeNear, car: RANGES.carFar };
  for (const kind of ['small', 'bay', 'roof', 'car']) {
    for (let d = 0; d <= 460; d += 0.5) {
      const sets = streetLifeSets(fade, kind, d);
      for (const e of [-STREET_LIFE_STEP, -5, 0, 5, STREET_LIFE_STEP]) {
        const now = Math.max(0, d + e);
        const covered = sets.reduce((sum, c) => sum + bandShare(bands[c], now), 0);
        assert.ok(covered <= 1 + 1e-9, `${kind} at ${d} (now ${now}): drawn ${covered} times`);
        // Fully drawn wherever no fade is due: well inside the last band.
        const last = kind === 'small' ? bands[1] : kind === 'roof' ? bands[2] : kind === 'bay' ? bands[3] : bands[5];
        if (now <= last[2] && d < cut[kind]) assert.ok(Math.abs(covered - 1) < 1e-9, `${kind} at ${d} (now ${now}): only ${covered} drawn`);
        // Nothing past the layer's own cut: a thing the refresh left out is at share 0 whatever the camera did since.
        if (d >= cut[kind]) assert.equal(covered, 0);
      }
    }
  }
  // A far form rises exactly as its near form falls, and on the complementary pixels.
  for (const [nearC, farC] of [[2, 3], [4, 5]]) {
    assert.equal(bandFlipped(bands[farC]), true);
    assert.equal(bandFlipped(bands[nearC]), false);
    assert.deepEqual(bands[farC].slice(0, 2), bands[nearC].slice(2, 4));
  }
  // Each band ends one refresh step (and a metre) inside its cut.
  assert.equal(bands[1][3], RANGES.smallNear - STREET_LIFE_STEP - 1);
  assert.equal(bands[2][3], RANGES.facadeNear - STREET_LIFE_STEP - 1);
  assert.equal(bands[3][3], RANGES.facadeFar - STREET_LIFE_STEP - 1);
  assert.equal(bands[4][3], RANGES.carNear - STREET_LIFE_STEP - 1);
  assert.equal(bands[5][3], RANGES.carFar - STREET_LIFE_STEP - 1);
  // The extra far forms sit in a band of about 40 m inside the near cut.
  assert.ok(RANGES.facadeNear - fade.farFrom.facade <= 45 && RANGES.carNear - fade.farFrom.car <= 45);
});

test('the crowd: its mid and far people are whole within 149 m and gone 1 m inside FAR_M', () => {
  const src = fs.readFileSync(here('../promenade/view.js'), 'utf8');
  const farM = Number(/export const LOD0_M=\d+,FAR_M=(\d+);/.exec(src)?.[1]);
  assert.equal(farM, 175);
  assert.match(src, /popFadeMaterial\(v\.vat\.material,crowdFade\(FAR_M\)\)/);
  const { bands } = crowdFade(farM);
  assert.equal(bandShare(bands[1], 149), 1);
  assert.equal(bandShare(bands[1], 174), 0);
  assert.ok(bandShare(bands[1], 160) > 0.4 && bandShare(bands[1], 160) < 0.6);
});

const standard = () => ({
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms),
});

test('the shader patch: one flat varying, one discard, no derivatives or loops; idempotent; leaves unknown shaders alone', () => {
  const shader = standard();
  const vs0 = shader.vertexShader, fs0 = shader.fragmentShader;
  assert.equal(patchPopFade(shader, { classes: 6, metric: 'xyz', classOf: 'batch' }), true);
  assert.ok(shader.vertexShader.length > vs0.length && shader.fragmentShader.length > fs0.length);
  assert.match(shader.vertexShader, /uniform vec4 fcPopBands\[ 6 \];/);
  assert.match(shader.vertexShader, /flat varying vec2 vFcPop;/);
  assert.match(shader.fragmentShader, /flat varying vec2 vFcPop;/);
  assert.match(shader.vertexShader, /getBatchingColor\( getIndirectIndex\( gl_DrawID \) \)\.a/);
  assert.match(shader.vertexShader, /length\( fcPopO\.xyz - cameraPosition \)/);
  // The fade's code comes after the vertex is projected (batchingMatrix, instanceMatrix in scope) and first in the fragment.
  assert.ok(shader.vertexShader.indexOf('fcPopO') > shader.vertexShader.indexOf('#include <project_vertex>'));
  assert.ok(shader.fragmentShader.indexOf('vFcPop.x < 1.0') > shader.fragmentShader.indexOf('#include <clipping_planes_fragment>'));
  assert.ok(shader.fragmentShader.indexOf('vFcPop.x < 1.0') < shader.fragmentShader.indexOf('#include <map_fragment>'));
  const count = (src, re) => (src.match(re) ?? []).length;
  assert.equal(count(shader.fragmentShader, /discard/g) - count(fs0, /discard/g), 1);
  // No NaN or Inf source: its two divisions are by at least 0.01 (a GPU may evaluate both sides of ?:).
  assert.equal(count(shader.vertexShader, / \/ /g) - count(vs0, / \/ /g), 2);
  assert.equal(count(shader.vertexShader, / \/ max\( fcPopB\.(y - fcPopB\.x|w - fcPopB\.z), 0\.01 \)/g), 2);
  assert.equal(count(shader.fragmentShader, / \/ /g), count(fs0, / \/ /g));
  for (const re of [/dFdx|dFdy|fwidth/g, /\bfor\s*\(|\bwhile\b/g]) {
    assert.equal(count(shader.vertexShader, re), count(vs0, re), 'no derivatives or loops added');
    assert.equal(count(shader.fragmentShader, re), count(fs0, re), 'no derivatives or loops added');
  }
  const once = shader.vertexShader;
  assert.equal(patchPopFade(shader, { classes: 6, metric: 'xyz', classOf: 'batch' }), true);
  assert.equal(shader.vertexShader, once, 'a second patch changes nothing');
  const plain = standard();
  patchPopFade(plain, { classes: 2, metric: 'xz', classOf: 1 });
  assert.match(plain.vertexShader, /int fcPopC = 1;/);
  assert.match(plain.vertexShader, /length\( fcPopO\.xz - cameraPosition\.xz \)/);
  const odd = { vertexShader: 'void main() { gl_Position = vec4(0.0); }', fragmentShader: 'void main() {}' };
  assert.equal(patchPopFade(odd, {}), false);
  assert.equal(odd.vertexShader, 'void main() { gl_Position = vec4(0.0); }');
});

test('a faded material keeps its own hook and one constant program key (street-life: one program as before)', () => {
  const material = streetLifeMaterial();
  const before = material.customProgramCacheKey();
  const { bands } = streetLifeFade(RANGES, STREET_LIFE_STEP);
  const uniform = popFadeMaterial(material, { bands, metric: 'xyz', classOf: 'batch' });
  assert.ok(uniform && uniform.value.length === 6 && uniform.value[3].isVector4);
  assert.equal(popFadeMaterial(material, { bands, metric: 'xyz', classOf: 'batch' }), uniform, 'patched once');
  assert.equal(material.customProgramCacheKey(), `${before}|${POP_FADE_KEY}:6:xyz:batch`);
  assert.equal(material.customProgramCacheKey(), popFadeKey(before, { classes: 6, metric: 'xyz', classOf: 'batch' }));
  // Two street-life materials (as two layers would make) still share one key.
  const other = streetLifeMaterial();
  popFadeMaterial(other, { bands, metric: 'xyz', classOf: 'batch' });
  assert.equal(other.customProgramCacheKey(), material.customProgramCacheKey());
  const shader = standard();
  material.onBeforeCompile(shader, null);
  assert.match(shader.vertexShader, /attribute float fcPaint;/, 'street-life\'s own patch ran');
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= vSlGlow/);
  assert.match(shader.vertexShader, /fcPopBands/);
  assert.equal(shader.uniforms.fcPopBands, uniform);
  assert.equal(shader.uniforms.fcPopFreeze.value, -1);
  assert.ok(shader.uniforms.fcNight, 'street-life\'s own uniform');
});

test('street-life and the crowd use the fade as described (source invariants)', () => {
  const life = fs.readFileSync(here('../street-life/index.js'), 'utf8');
  assert.match(life, /const REFRESH_M = 10;/);
  assert.match(life, /streetLifeFade\(RANGES, REFRESH_M\)/);
  assert.match(life, /popFadeMaterial\(material, \{ bands: fade\.bands, metric: 'xyz', classOf: 'batch' \}\)/);
  assert.match(life, /setColorAt\(i, col\.set\(p\.color\[0\], p\.color\[1\], p\.color\[2\], fadeClass\)\)/);
  // The extra far forms only when the fade is on (Low draws exactly what it drew).
  assert.match(life, /if \(p\.far && fade && d >= fade\.farFrom\.facade\) blend\.push\(p\)/);
  assert.match(life, /if \(fade && d >= fade\.farFrom\.car\) blend\.push\(c\)/);
  // ...placed after every regular form (a full far set drops a blend form, never a regular one), and a car keeps
  // its near slot for a shove.
  const blendAt = life.indexOf('for (const p of blend)');
  assert.ok(blendAt > life.indexOf('for (const [, c] of close)') && blendAt < life.indexOf('finish(near, beforeNear)'));
  assert.match(life, /for \(const p of blend\) \{ const slot = p\.slot; put\(far, p\.far, p, p\.half \? FADE\.carFar : FADE\.facadeFar\); count\(far, p\.far\); if \(p\.half\) p\.slot = slot; \}/);
  const view = fs.readFileSync(here('../promenade/view.js'), 'utf8');
  assert.match(view, /if\(popFade\.on\)for\(const v of vats\)popFadeMaterial/);
});
