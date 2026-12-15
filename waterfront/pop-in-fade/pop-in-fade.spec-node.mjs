// node --test waterfront/pop-in-fade/pop-in-fade.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
  ign, keeps, bandShare, bandFades, bandFlipped, popFadeParam, popFadeOn, streetLifeFade, STREET_LIFE_CLASSES,
  crowdFade, patchPopFade, popFadeKey, POP_FADE_KEY, trafficFade, parkedFade, keepBoxes, inKeepBox, FLEET_KEEP_BOXES,
} from './fade.mjs';
import { popFade, popFadeMaterial, popFadeUniforms, popFadeShare, fleetFarFade, fleetFadeUniforms, FLEET_FAR_FADE } from './index.js';
import { fleetPaint } from '../taxi-lighting/fleet-materials.js';
import { parkedFinish } from '../parked-detail.mjs';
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

// ------------------------------------------------------------------------------------------- the street fleet (pop-in-cars)

const source = (p) => fs.readFileSync(here(p), 'utf8');
const constant = (src, name) => Number(new RegExp(`export const ${name} = (\\d+);`).exec(src)?.[1]);

test('moving traffic: whole within 269 m, gone 1 m inside its 310 m cut (checked every frame with the same eye)', () => {
  const view = source('../traffic-view.js');
  const cut = constant(view, 'TRAFFIC_DRAW_M');
  assert.equal(cut, 310);
  const [band] = trafficFade(cut).bands;
  assert.deepEqual(band, [0, 0, 269, 309]);
  assert.equal(bandFlipped(band), false);
  for (let d = 0; d <= 269; d += 0.5) assert.equal(bandShare(band, d), 1);
  for (let d = 309; d <= 400; d += 0.5) assert.equal(bandShare(band, d), 0, `drawn at ${d}`);
  for (let d = 269; d < 309; d += 0.5) assert.ok(bandShare(band, d + 0.5) <= bandShare(band, d), 'never brighter farther out');
  assert.ok(Math.abs(bandShare(band, 289) - 0.5) < 1e-9);
  // The view cuts at that constant, measures from the same point it gives the shader, and dims the lamp glow alike.
  assert.match(view, /root\.visible = distance < TRAFFIC_DRAW_M && !v\.taken;/);
  assert.match(view, /const distance = Math\.hypot\(player\.x - c\.x, player\.z - c\.z\);/);
  assert.match(view, /fadeShared\.eye\.value\.set\(player\.x, 0, player\.z\)/);
  assert.match(view, /trafficFade\(TRAFFIC_DRAW_M\)/);
  assert.match(view, /const m = fleetPaint\(o\.material\);\n\s+if \(fadeShared\) popFadeShare\(m, fadeShared\);/);
  assert.match(view, /if \(fade\) lamps\.fade = bandShare\(fade\.bands\[0\], distance\);/);
  const fleet = source('../taxi-lighting/fleet.js');
  assert.match(fleet, /const fade = car\.fade \?\? 1;\n\s+if \(!car\.root\.visible \|\| !\(fade > 0\)\) continue;/);
  assert.match(fleet, /const lvl = \(a\.role === 'tail' \? stop : 0\.55 \* headLevel\) \* fade;/);
});

test('parked cars: a refresh never adds or drops a car that shows; whole within 126 m of a 175 m cut', () => {
  const view = source('../parked-view.js');
  const cut = constant(view, 'PARKED_DRAW_M'), step = constant(view, 'PARKED_REFRESH_M');
  assert.equal(cut, 175);
  assert.equal(step, 8);
  const [band] = parkedFade(cut, step).bands;
  assert.deepEqual(band, [0, 0, 126, 166]);
  // A refresh draws a car `was` metres from where the viewer stood; the next one comes once the viewer has moved
  // `step` (plus one frame) metres, so the car is then `now` metres away. Its share may only jump where it is 0.
  const drawn = (d) => d <= cut;
  for (let was = 0; was <= 360; was += 0.25) {
    for (let move = -(step + 1); move <= step + 1; move += 0.25) {
      const now = Math.max(0, was + move);
      const before = drawn(was) ? bandShare(band, now) : 0, after = drawn(now) ? bandShare(band, now) : 0;
      assert.equal(before, after, `car ${was} m -> ${now} m: share ${before} -> ${after}`);
    }
  }
  for (let d = 0; d <= 126; d += 0.5) assert.equal(bandShare(band, d), 1);
  // The view: its cut, its refresh step, and the eye set every frame before the refresh test.
  assert.match(view, /if \(d2 > \(v\.drawRange \?\? PARKED_DRAW_M\) \*\* 2\) \{/);
  assert.match(view, /Math\.hypot\(car\.x - seenX, car\.z - seenZ\) < PARKED_REFRESH_M/);
  assert.ok(view.indexOf('fadeShared.eye.value.set(car.x, 0, car.z)') < view.indexOf('< PARKED_REFRESH_M'));
  assert.match(view, /parkedFade\(PARKED_DRAW_M, PARKED_REFRESH_M\)/);
  assert.match(view, /keepBoxes\(parked\.cars, \{ range: PARKED_DRAW_M \}\)/);
  assert.match(view, /const mat = parkedFinish\(o\.material\);\n\s+if \(fadeShared\) popFadeShare\(mat, fadeShared\);/);
});

test('keep boxes: the lots drawn farther than the usual cut keep it (no fade there), one box per drawRange', () => {
  const car = (x, z, drawRange) => ({ state: { x, z }, ...(drawRange ? { drawRange } : {}) });
  const cars = [car(10, -20, 330), car(60, -5, 330), car(30, -12, 330), car(-1872, -1461, 320), car(-1860, -1455, 320),
    car(500, 500), car(20, -10), car(0, 0, 175)];
  const boxes = keepBoxes(cars, { range: 175 });
  assert.equal(boxes.length, FLEET_KEEP_BOXES);
  assert.deepEqual(boxes[0], [-1875, -1464, -1857, -1452]); // 320 first, padded 3 m
  assert.deepEqual(boxes[1], [7, -23, 63, -2]);
  for (const v of cars.filter((v) => v.drawRange && v.drawRange !== 175)) assert.ok(inKeepBox(boxes, v.state.x, v.state.z));
  assert.equal(inKeepBox(boxes, 500, 500), false);
  // (a usual car standing in a lot's box keeps its cut too: it pops there as before, never vanishes)
  assert.equal(inKeepBox(boxes, 20, -10), true);
  // More lots than boxes: the extra ones join the last box; none: empty boxes that hold nothing.
  const three = keepBoxes([...cars, car(900, 900, 400)], { range: 175 });
  assert.equal(three.length, FLEET_KEEP_BOXES);
  assert.ok(inKeepBox(three, 900, 900) && inKeepBox(three, 30, -12) && inKeepBox(three, -1860, -1455));
  assert.deepEqual(keepBoxes([car(1, 1)]), [[0, 0, 0, 0], [0, 0, 0, 0]]);
  assert.equal(inKeepBox(keepBoxes([]), 0, 0), false, 'the test is strict: an empty box holds not even its own point');
});

test('the shader patch with an eye and keep boxes: own uniforms, unrolled boxes, no loop, one discard; the defaults are unchanged', () => {
  const opts = { classes: 1, ...FLEET_FAR_FADE };
  const shader = standard(), vs0 = shader.vertexShader, fs0 = shader.fragmentShader;
  assert.equal(patchPopFade(shader, opts), true);
  assert.match(shader.vertexShader, /uniform vec4 fcPopBands\[ 1 \];\nuniform float fcPopFreeze;\nflat varying vec2 vFcPop;\nuniform vec3 fcPopEye;\nuniform vec4 fcPopKeep\[ 2 \];/);
  assert.match(shader.vertexShader, /float fcPopD = length\( fcPopO\.xz - fcPopEye\.xz \);/);
  assert.doesNotMatch(shader.vertexShader, /cameraPosition\.xz \)/);
  assert.match(shader.vertexShader, /int fcPopC = 0;/);
  const count = (src, re) => (src.match(re) ?? []).length;
  assert.equal(count(shader.vertexShader, /lessThan\( fcPopO\.xz, fcPopKeep\[ [01] \]\.zw \)/g), 2);
  // The boxes come after the band is read and before the share is worked out (inside one: no rise, no fall).
  const v = shader.vertexShader;
  assert.ok(v.indexOf('fcPopKeep[ 0 ]') > v.indexOf('bool fcPopRise') && v.indexOf('fcPopKeep[ 1 ]') < v.indexOf('float fcPopS'));
  for (const re of [/dFdx|dFdy|fwidth/g, /\bfor\s*\(|\bwhile\b/g]) assert.equal(count(v, re), count(vs0, re));
  assert.equal(count(v, / \/ /g) - count(vs0, / \/ /g), 2, 'the same two guarded divisions');
  assert.equal(count(shader.fragmentShader, /discard/g) - count(fs0, /discard/g), 1);
  assert.equal(popFadeKey('k', opts), `k|${POP_FADE_KEY}:1:xz:0:eye:keep2`);
  // Street-life's and the crowd's code and keys are exactly those of before.
  for (const old of [{ classes: 6, metric: 'xyz', classOf: 'batch' }, { classes: 2, metric: 'xz', classOf: 1 }]) {
    const s = standard();
    patchPopFade(s, old);
    assert.doesNotMatch(s.vertexShader, /fcPopEye|fcPopKeep/);
    assert.match(s.vertexShader, /cameraPosition/);
    assert.equal(popFadeKey('k', old), `k|${POP_FADE_KEY}:${old.classes}:${old.metric}:${old.classOf}`);
  }
});

test('the fleet\'s far paint: every copy carries the same code (one program); a layer\'s copies fade on its band and eye', () => {
  const far = () => Object.assign(new THREE.MeshStandardMaterial({ name: 'paint' }), { userData: { fcFleetFar: true } });
  const base = new THREE.MeshStandardMaterial().customProgramCacheKey();
  // A paint that is not the far file's is left alone (the near and middle files, the grid starters).
  const mid = fleetPaint(new THREE.MeshStandardMaterial({ name: 'paint' }));
  assert.equal(popFadeUniforms(mid), null);
  assert.equal(mid.customProgramCacheKey(), base);
  assert.equal(fleetFarFade(new THREE.MeshStandardMaterial()), null);
  // Traffic's and the race field's copies (fleetPaint), the parked cars' (parkedFinish), the Marina lot's (a clone).
  const source = far();
  const traffic = fleetPaint(source), race = fleetPaint(source), parked = parkedFinish(source);
  const marina = source.clone();
  assert.equal(marina.userData.fcFleetFar, true, 'a clone keeps the mark');
  assert.ok(fleetFarFade(marina));
  for (const m of [traffic, race, parked, marina]) {
    assert.ok(popFadeUniforms(m), 'patched');
    assert.ok(m.customProgramCacheKey().endsWith(`|${POP_FADE_KEY}:1:xz:0:eye:keep2`));
  }
  assert.equal(new Set([traffic, race, parked, marina].map((m) => m.customProgramCacheKey())).size, 1, 'one program key');
  assert.notEqual(popFadeUniforms(traffic), popFadeUniforms(race));
  assert.deepEqual(popFadeUniforms(race).bands.value[0].toArray(), [0, 0, 0, 0], 'no band: drawn as before');
  // A layer points its copies at its own band, eye and keep boxes (before their first draw).
  const shared = fleetFadeUniforms(trafficFade().bands[0], [[1, 2, 3, 4]]);
  assert.equal(popFadeShare(traffic, shared), true);
  assert.equal(popFadeShare(mid, shared), false);
  const shader = standard();
  traffic.onBeforeCompile(shader, null);
  assert.equal(shader.uniforms.fcPopBands, shared.bands);
  assert.equal(shader.uniforms.fcPopEye, shared.eye);
  assert.equal(shader.uniforms.fcPopKeep, shared.keep);
  assert.deepEqual(shared.keep.value.map((v) => v.toArray()), [[1, 2, 3, 4], [0, 0, 0, 0]]);
  assert.match(shader.vertexShader, /fcPopEye/);
  const own = standard();
  race.onBeforeCompile(own, null);
  assert.equal(own.uniforms.fcPopBands, popFadeUniforms(race).bands);
  assert.notEqual(own.uniforms.fcPopEye, shared.eye);
  // fleetPaint's finish is unchanged.
  assert.equal(traffic.roughness, 0.22);
});

test('every copy of the far file\'s paint goes through the fade (or its program would split in two)', () => {
  const marks = source('../family-models.js');
  assert.match(marks, /if \(tier === 2\) root\.traverse\(\(o\) => \{ if \(o\.isMesh && o\.material\) o\.material\.userData\.fcFleetFar = true; \}\);/);
  assert.match(source('../taxi-lighting/fleet-materials.js'), /fleetFarFade\(paint\);\n\s+return paint;/);
  assert.match(source('../marina-landmarks/cars.js'), /material\.name = 'marina:car-far';\n\s+fleetFarFade\(material\);/);
  // Each file that loads the fleet's tiers either copies the paint through fleetPaint / parkedFinish / fleetFarFade or
  // never draws the far file. A new one: check it, then list it here.
  const never = new Set(['street-life/real-cars.js', 'progress/garage-view.js', 'ghost/view.js', 'any-car/index.js']);
  const root = new URL('../', import.meta.url);
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(new URL(dir, root), { withFileTypes: true })) {
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(dir + e.name + '/'); continue; }
      if (/\.(m?js)$/.test(e.name) && !/spec-node/.test(e.name)) files.push(dir + e.name);
    }
  };
  walk('');
  const loaders = files.filter((f) => f !== 'family-models.js' && /\b(vehicleFamilyTiers|vehicleFamilyFar|loadedFamily)\b/.test(fs.readFileSync(new URL(f, root), 'utf8')));
  assert.ok(loaders.length >= 6);
  for (const f of loaders) {
    const src = fs.readFileSync(new URL(f, root), 'utf8');
    assert.ok(never.has(f) || /\b(fleetPaint|parkedFinish|fleetFarFade)\(/.test(src), `${f} loads the fleet's tiers: does it copy the far paint through the fade?`);
  }
});
