// node --test waterfront/look/grade.spec-node.mjs
// The display finish (look/grade.mjs) without a GPU: the tone curve (monotonic, black, white and the mid-grey
// anchor where three's ACES puts them), hue kept, the sky presets' colours kept, the roll-off, the dither, the
// ring-free sharpening, the GLSL's safety and constants, the settings table, and the composite pass wired
// once onto three's single tone mapping (post.js, with a stub renderer).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {
  PIVOT, PIVOT_DISPLAY, PIVOT_SCENE, GAMMA, LUMA, ROLLOFF_FROM, SHARPEN_OVERSHOOT, SHARPEN_LOBE_LIMIT, TOE_SHARE, FILM_WHITE,
  film, filmInverse, gradeTone, gradeColor, ditherAt, sharpenChannel, toLin, toDisp, GRADE_GLSL,
} from './grade.mjs';
import { acesFilmic, linearToSrgb, hexToSrgb } from '../art/tonemap.js';
import { PRESETS } from '../art/presets.js';
import { LOOK_LEVELS, lookSettings } from './settings.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} vs ${b}`);
const luma = (l) => l[0] * LUMA[0] + l[1] * LUMA[1] + l[2] * LUMA[2];
const GRADES = [0.8, 1, 1.12, 1.2, 1.35, 1.5];
const SHIPPED = lookSettings('high').grade;

// HSV hue (degrees) and saturation of a display colour
function hsv([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-9) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx > 0 ? d / mx : 0 };
}
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
// hue in linear light: unchanged when a colour is scaled, or moved toward the grey of its own luminance
const hueLin = (c) => hsv(c.map(toLin)).h;
// the grade this file replaced (post.js before 2026-12-15): an S-curve on each display channel, then saturation
function oldGrade(c, k = 1.12, sat = 1.05) {
  const s = c.map((x) => (x < 0.5 ? 0.5 * (2 * x) ** k : 1 - 0.5 * (2 - 2 * x) ** k));
  const l = luma(s);
  return s.map((x) => Math.min(Math.max(l + (x - l) * sat, 0), 1));
}

test('the anchor is where three ACES puts the 18 % grey card, and the film curve is three\'s on the grey axis', () => {
  const grey = linearToSrgb(acesFilmic([0.18, 0.18, 0.18])[0]);
  near(grey, PIVOT_DISPLAY, 0.003, '18 % grey on screen');
  near(PIVOT, PIVOT_DISPLAY ** GAMMA, 1e-12);
  for (const s of [0.01, 0.05, 0.18, 0.5, 1, 3, 10]) near(film(s / 0.6), acesFilmic([s, s, s])[1], 2e-4, 'grey ' + s);
  for (let y = 0.001; y < 0.999; y += 0.0137) near(film(filmInverse(y)), y, 1e-9, 'round trip ' + y);
  near(film(PIVOT_SCENE), PIVOT, 1e-9);
});

test('tone curve: monotonic, black and white stay, mid grey stays, no kink at the pivot', () => {
  for (const k of GRADES) {
    let prev = -1;
    for (let i = 0; i <= 4000; i++) {
      const y = gradeTone(i / 4000, k);
      assert.ok(Number.isFinite(y) && y >= 0 && y <= 1, `range ${k} ${i}`);
      assert.ok(y >= prev - 1e-12, `monotonic at ${i / 4000} (k ${k})`);
      if (i > 0 && i < 4000) assert.ok(y > prev, `strictly rising at ${i / 4000} (k ${k})`);
      prev = y;
    }
    near(gradeTone(0, k), 0, 1e-4, 'black ' + k);
    near(gradeTone(1, k), 1, 2e-3, 'white ' + k);
    near(gradeTone(PIVOT, k), PIVOT, 1e-9, 'mid grey ' + k);
    // the same slope on both sides of the pivot, about the contrast (in log terms): the curve has no corner
    const h = 1e-6, lg = (a, b) => (Math.log(gradeTone(b, k)) - Math.log(gradeTone(a, k))) / (Math.log(b) - Math.log(a));
    const below = lg(PIVOT - h, PIVOT), above = lg(PIVOT, PIVOT + h);
    near(below, above, 1e-3, 'no corner at ' + k);
    near(above, k, 0.15 * Math.abs(k - 1) + 1e-6, 'slope at the pivot ' + k);
    // far down, the toe's own contrast
    near(lg(1e-4, 2e-4), 1 + (k - 1) * TOE_SHARE, 0.01, 'toe ' + k);
  }
  for (let i = 0; i <= 100; i++) near(gradeTone(i / 100, 1), i / 100, 2e-6, 'contrast 1 changes nothing');
  // the shipped contrast: shade about as deep as the old grade made it, sunlit surfaces brighter, white
  // reached only at white (rolled off, not clipped)
  const k = SHIPPED.contrast, oldTone = (y) => PIVOT * (y / PIVOT) ** 1.12;
  assert.ok(k > 1 && k <= 1.3);
  for (const y of [0.002, 0.01, 0.05, 0.1]) assert.ok(Math.abs(Math.log2(gradeTone(y, k) / oldTone(y))) < 0.15, 'shade like before at ' + y);
  assert.ok(gradeTone(0.6, k) > 0.6 && gradeTone(0.97, k) < 0.995, 'shoulder rolls off, does not clip');
  near(film(FILM_WHITE), 1, 1e-9);
});

test('neutral settings give the picture back; black, white and greys stay put', () => {
  for (let i = 0; i < 400; i++) {
    const c = [(i * 0.6180339) % 1, (i * 0.4142135) % 1, (i * 0.7320508) % 1];
    gradeColor(c, { contrast: 1, saturation: 1, rolloff: 0 }).forEach((x, j) => near(x, c[j], 1e-9, 'identity'));
  }
  for (const g of [SHIPPED, { contrast: 1.5, saturation: 0.7, rolloff: 1 }]) {
    gradeColor([0, 0, 0], g).forEach((x) => near(x, 0, 2e-3, 'black'));
    gradeColor([1, 1, 1], g).forEach((x) => near(x, 1, 2e-3, 'white'));
    const mid = gradeColor([0.5, 0.5, 0.5], g);
    mid.forEach((x) => near(x, 0.5, 1e-9, 'mid grey'));
    for (const v of [0.1, 0.3, 0.7, 0.9]) { const o = gradeColor([v, v, v], g); near(o[0], o[1], 1e-12); near(o[1], o[2], 1e-12); }
  }
});

test('the contrast keeps hue and saturation (the old per-channel grade raised the saturation)', () => {
  const g = { contrast: SHIPPED.contrast, saturation: 1, rolloff: 0 };
  let oldWorst = 0;
  for (let i = 0; i < 600; i++) {
    const c = [0.05 + 0.9 * ((i * 0.6180339) % 1), 0.05 + 0.9 * ((i * 0.4142135) % 1), 0.05 + 0.9 * ((i * 0.7320508) % 1)];
    const lin = c.map(toLin), out = gradeColor(c, g).map(toLin);
    if (Math.max(...out) >= 0.999) continue;   // the gamut fit took over (tested below)
    // linear light scaled as a whole: the same chromaticity
    for (let j = 0; j < 3; j++) near(out[j] * lin[1], lin[j] * out[1], 1e-6, 'ratio ' + c);
    oldWorst = Math.max(oldWorst, hsv(oldGrade(c)).s - hsv(c).s);
  }
  assert.ok(oldWorst > 0.05, 'the old per-channel S-curve raised saturation by up to ' + oldWorst.toFixed(3));
});

test('the photo-tuned sky and water colours keep their hue, their saturation and the old grade\'s brightness', () => {
  for (const [id, p] of Object.entries(PRESETS)) {
    const hexes = [p.sky?.zenith, p.sky?.mid, p.sky?.horizon, p.sky?.haze, p.water?.deep].filter(Boolean);
    for (const hex of hexes) {
      const c = hexToSrgb(hex), out = gradeColor(c, SHIPPED), a = hsv(c), b = hsv(out);
      if (a.s > 0.05) assert.ok(hueGap(hueLin(c), hueLin(out)) < 1, `${id} ${hex} hue ${hueLin(c).toFixed(1)} -> ${hueLin(out).toFixed(1)}`);
      assert.ok(b.s < a.s + 0.03 && b.s > a.s - 0.06, `${id} ${hex} saturation ${a.s.toFixed(3)} -> ${b.s.toFixed(3)}`);
      const was = luma(oldGrade(c).map(toLin)), now = luma(out.map(toLin));
      assert.ok(Math.abs(Math.log2(now / was)) < 0.15, `${id} ${hex} brightness ${Math.log2(now / was).toFixed(3)} stops from the old grade's`);
    }
  }
  // the clear sky's mid blue: the old grade made it more saturated than the preset asks for, the new one keeps it
  const mid = hexToSrgb(PRESETS.clear.sky.mid);
  assert.ok(hsv(oldGrade(mid)).s > hsv(mid).s + 0.02);
  near(hsv(gradeColor(mid, SHIPPED)).s, hsv(mid).s, 0.01);
});

test('roll-off: bright pale colours go toward white, strong colours keep their colour, nothing clips off hue', () => {
  const r = { contrast: 1, saturation: 1, rolloff: SHIPPED.rolloff };
  // a sunlit warm wall and a cloud lose some tint, a mid-tone or a race marker does not
  const wall = [0.95, 0.9, 0.82], cloud = [0.9, 0.93, 0.97];
  for (const c of [wall, cloud]) assert.ok(hsv(gradeColor(c, r)).s < hsv(c).s * 0.95, 'pale highlight ' + c);
  for (const c of [[0.95, 0.55, 0.05], [0.5, 0.42, 0.3], [0.1, 0.6, 0.95]]) near(hsv(gradeColor(c, r)).s, hsv(c).s, 1e-9, 'kept ' + c);
  // weakest channel below the start (display 0.66): untouched
  near(hsv(gradeColor([0.95, 0.9, 0.64], r)).s, hsv([0.95, 0.9, 0.64]).s, 1e-9);
  assert.equal(toDisp(ROLLOFF_FROM).toFixed(2), '0.66');
  // pushed past the display's range: back toward grey of the same brightness, hue kept
  const g = { contrast: 1.5, saturation: 1.2, rolloff: 0 };
  for (const c of [[1, 0.6, 0.1], [0.2, 0.95, 0.4], [0.9, 0.9, 0.2], [1, 0.1, 0.8]]) {
    const o = gradeColor(c, g);
    o.forEach((x) => assert.ok(x >= 0 && x <= 1));
    assert.ok(hueGap(hueLin(o), hueLin(c)) < 1, `hue ${c} -> ${o}`);
  }
});

test('any colour and any sane setting stays finite and in range', () => {
  const settings = [SHIPPED, { contrast: 0.7, saturation: 0, rolloff: 1 }, { contrast: 1.6, saturation: 1.4, rolloff: 0.8 }];
  const values = [0, 1e-7, 0.001, 0.02, 0.2, 0.5, 0.8, 0.999, 1];
  for (const g of settings) for (const r of values) for (const gg of values) for (const b of values) {
    gradeColor([r, gg, b], g).forEach((x) => assert.ok(Number.isFinite(x) && x >= 0 && x <= 1, `${r},${gg},${b} ${JSON.stringify(g)}`));
  }
});

test('dither: within one code, triangular, about zero on average, none at black or white', () => {
  let sum = 0, n = 0, max = 0, edges = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const d = ditherAt(x + 0.5, y + 0.5, 0.5, 1) * 255;
    sum += d; n++; max = Math.max(max, Math.abs(d));
    if (Math.abs(d) > 0.75) edges++;
  }
  assert.ok(max <= 1 + 1e-9, 'at most one code');
  assert.ok(Math.abs(sum / n) < 0.02, 'mean ' + sum / n);
  assert.ok(edges / n < 0.12, 'triangular: few values near the ends ' + edges / n);
  for (const v of [0, 1]) assert.equal(ditherAt(10.5, 3.5, v, 1), 0);
  assert.equal(ditherAt(10.5, 3.5, 0.5, 0), 0);
  assert.equal(SHIPPED.dither, 1);
});

test('sharpening: textures still sharpen, edges grow no rim, any amount is safe', () => {
  const a = lookSettings('high').sharpen;
  // a palm frond or a wire (dark) against the sky: the sky beside it and the wire stay inside their range
  const sky = 0.62, wire = 0.12;
  const besideWire = sharpenChannel(sky, sky, sky, wire, sky, a);
  const onWire = sharpenChannel(wire, wire, wire, sky, sky, a);
  assert.ok(besideWire <= sky + SHARPEN_OVERSHOOT + 1e-12 && onWire >= wire - SHARPEN_OVERSHOOT - 1e-12);
  // the old formula put a brighter rim than that on the sky (the reason for the cap)
  const amp = Math.sqrt(Math.min(wire, 1 - sky) / sky), k = -amp * (0.125 + 0.075 * a) * a * 1.6;
  assert.ok((sky + k * (3 * sky + wire)) / (1 + 4 * k) - sky > SHARPEN_OVERSHOOT, 'old rim');
  // low-contrast texture (stone, asphalt) still gets crisper
  const t = sharpenChannel(0.52, 0.48, 0.49, 0.47, 0.5, a);
  assert.ok(t - 0.52 > 0.004, 'texture sharpened by ' + (t - 0.52));
  assert.equal(sharpenChannel(0.4, 0.4, 0.4, 0.4, 0.4, a), 0.4);
  assert.equal(sharpenChannel(0.52, 0.48, 0.49, 0.47, 0.5, 0), 0.52);
  for (let am = 0; am <= 1.0001; am += 0.05) {
    for (const [c, n, s, e, w] of [[0.5, 0.49, 0.51, 0.5, 0.5], [0.9, 0.85, 0.88, 0.86, 0.87], [0.02, 0.9, 0.9, 0.9, 0.9], [1, 0, 1, 0, 1]]) {
      const r = sharpenChannel(c, n, s, e, w, am);
      const mn = Math.min(c, n, s, e, w), mx = Math.max(c, n, s, e, w);
      assert.ok(Number.isFinite(r) && r >= Math.max(mn - SHARPEN_OVERSHOOT, 0) - 1e-12 && r <= Math.min(mx + SHARPEN_OVERSHOOT, 1) + 1e-12, `amount ${am}`);
    }
  }
  assert.ok(1 - 4 * SHARPEN_LOBE_LIMIT >= 0.25);
});

test('the GLSL: same numbers as here, and nothing unsafe for WebKit', () => {
  for (const fn of ['vec3 lookSharpen(', 'float lookTone(', 'vec3 lookGrade(', 'vec3 lookDither(']) assert.ok(GRADE_GLSL.includes(fn), fn);
  for (const bad of ['dFdx', 'dFdy', 'fwidth', 'for (', 'while', 'discard', 'texture', 'uniform', '#extension', 'inversesqrt(0']) assert.ok(!GRADE_GLSL.includes(bad), bad);
  const num = (x) => String(+x.toPrecision(9));
  for (const x of [PIVOT, PIVOT_SCENE, ROLLOFF_FROM, SHARPEN_OVERSHOOT, SHARPEN_LOBE_LIMIT, 1 / GAMMA, 0.0245786, 0.983729, 0.238081]) {
    assert.ok(GRADE_GLSL.includes(num(x)), 'constant ' + x);
  }
  // every pow has a base kept above zero (max, a positive constant, r = max(y, 1e-6) / pivot, v > 0)
  for (const m of GRADE_GLSL.matchAll(/pow\(([^,]+),/g)) assert.match(m[1], /^max\(|^v \/ |^r$|^\d+\.\d+$/, 'pow base ' + m[1]);
});

test('settings: Medium, High and Ultra share the finish, Low is untouched, the cinema passes get no dither', () => {
  for (const id of LOOK_LEVELS) {
    const g = lookSettings(id).grade;
    assert.deepEqual(Object.keys(g).sort(), ['contrast', 'dither', 'rolloff', 'saturation'], id);
  }
  const low = lookSettings('low');
  assert.equal(low.post, false);
  assert.deepEqual(low.grade, { contrast: 1, saturation: 1, rolloff: 0, dither: 0 });
  for (const id of ['medium', 'ultra']) assert.deepEqual(lookSettings(id).grade, SHIPPED, id);
  assert.equal(lookSettings('cinema').grade.dither, 0);
  // copies: changing one level's grade leaves the table alone
  lookSettings('high').grade.contrast = 9;
  assert.equal(lookSettings('medium').grade.contrast, SHIPPED.contrast);
});

test('the composite pass: tone mapping happens once (in the materials), the finish once, same uniforms', async () => {
  const { createPost } = await import('./post.js');
  const draws = [];
  let target = null;
  const renderer = { setRenderTarget(t) { target = t; }, render(scene) { draws.push({ material: scene.children[0].material, target }); } };
  let s = lookSettings('medium');
  const post = createPost(renderer, () => s);
  post.resize(64, 32);
  // the scene renders into the picture as into the canvas: three tone maps and sRGB-encodes there, once
  const pic = post.picture;
  assert.equal(pic.isXRRenderTarget, true);
  assert.equal(pic.texture.colorSpace, T.SRGBColorSpace);
  assert.equal(pic.texture.internalFormat, 'RGBA8', 'stored as display values, not decoded again');
  const camera = new T.PerspectiveCamera(50, 2, 0.15, 14000);
  post.finish(camera, 0.0001);
  const last = draws.at(-1);
  assert.equal(last.target, null, 'to the screen');
  const m = last.material;
  assert.equal(m.toneMapped, false);
  assert.ok(m.fragmentShader.includes(GRADE_GLSL));
  for (const chunk of ['tonemapping_fragment', 'colorspace_fragment', 'toneMapping(', 'linearToOutputTexel']) assert.ok(!m.fragmentShader.includes(chunk), chunk);
  assert.deepEqual(Object.keys(m.uniforms).sort(), ['tAo', 'tColor', 'tDepth', 'uAoSize', 'uBounce', 'uClip', 'uDebug', 'uFinish', 'uGrade', 'uHazeView', 'uTan', 'uTexel', 'wfHaze'], 'no uniforms beyond the occlusion resolve (ue/ambient-occlusion) and its haze fade (haze-seams)');
  assert.deepEqual(m.uniforms.uGrade.value.toArray(), [SHIPPED.contrast, SHIPPED.saturation, SHIPPED.rolloff, SHIPPED.dither]);
  near(m.uniforms.uFinish.value.z, s.sharpen, 0);
  // into the cinema passes: the same grade, no dither
  const out = new T.WebGLRenderTarget(4, 4);
  post.finish(camera, 0.0001, out);
  assert.equal(draws.at(-1).target, out);
  assert.equal(draws.at(-1).material.uniforms.uGrade.value.w, 0);
  // settings without the new keys (an older saved table): no roll-off, no dither
  s = { ...s, grade: { contrast: 1.1, saturation: 1 } };
  post.finish(camera, 0);
  assert.deepEqual(draws.at(-1).material.uniforms.uGrade.value.toArray(), [1.1, 1, 0, 0]);
  post.dispose();
});
