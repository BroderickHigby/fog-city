// node --test waterfront/art/sky-clouds.spec-node.mjs
// The cloud layers without a GPU: the shape constants against the noise texture they read, each
// weather's cover against the field it replaced, and the shader source's cost and safety (texture
// fetches, no loops or derivatives, no new uniforms, guarded pow, sqrt and division), and the low banks'
// light: optical depth drives the darkening, so thin parts stay white and thick cores take the shade;
// darkening needs real thickness (thin-clouds 2026-12-15: on screen the margins stay white with the sun
// high behind them, as at Marina Green on the clear afternoon).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudNoiseTexture } from './noise.js';
import { PRESETS } from './presets.js';
import { SKY_PARS, SKY_FUNCS, LOW_CLOUD, HIGH_CLOUD, LOW_LIGHT, lowCloudDepth, lowCloudColor, lowCloudDiffusion, skyRadiance, createSkyMaterial, createSkyUniforms } from './sky.js';
import { acesFilmic, linearToSrgb } from './tonemap.js';
import { resolvePreset } from '../atmosphere.js';
import { lookSettings } from '../look/settings.js';
import { applyDay } from '../look/day.js';
import { canCompile, compile } from '../landscape/shader-compile.mjs';

const S = 256;
const D = cloudNoiseTexture(1, S).image.data;
const wrap = (i) => ((i % S) + S) % S;
/** Bilinear, repeating fetch like the GPU's: RGBA 0..1 at texture coordinate (u, v). */
function fetch(u, v) {
  const x = u * S - 0.5, y = v * S - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const o = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const t = (i, j) => D[(wrap(j) * S + wrap(i)) * 4 + c];
    const a = t(x0, y0), b = t(x0 + 1, y0), e = t(x0, y0 + 1), f = t(x0 + 1, y0 + 1);
    o[c] = (a + (b - a) * fx + (e - a) * fy + (a - b - e + f) * fx * fy) / 255;
  }
  return o;
}
const smoothstep = (a, b, x) => { const q = Math.min(1, Math.max(0, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
const mean = [0, 1, 2, 3].map((c) => { let s = 0; for (let p = 0; p < S * S; p++) s += D[p * 4 + c]; return s / (S * S) / 255; });
const max = [0, 1, 2, 3].map((c) => { let m = 0; for (let p = 0; p < S * S; p++) m = Math.max(m, D[p * 4 + c]); return m / 255; });

/** One GLSL function's source, from its signature to its closing brace. */
function body(name) {
  const start = SKY_FUNCS.indexOf(`vec4 ${name}(`);
  assert.ok(start >= 0, `${name} is in SKY_FUNCS`);
  return SKY_FUNCS.slice(start, SKY_FUNCS.indexOf('\n}\n', start) + 2);
}
/** The cloud functions' code, comments removed. */
const cloudSource = () => (['fcLowBank', 'fcLowErode'].map((n) => {
  const start = SKY_FUNCS.indexOf(`float ${n}(`);
  assert.ok(start >= 0, `${n} is in SKY_FUNCS`);
  return SKY_FUNCS.slice(start, SKY_FUNCS.indexOf('\n}\n', start) + 2);
}).join('') + body('fcLowClouds') + body('fcHighClouds')).replace(/\/\/.*$/gm, '');

test('the shape constants are the noise channel means, so every added term is zero-mean', () => {
  const near = (got, want, what) => assert.ok(Math.abs(got - want) < 0.004, `${what}: constant ${want}, texture ${got.toFixed(4)}`);
  near(mean[2] * 0.6 + mean[3] * 0.4, LOW_CLOUD.midMean, 'bank-tile billows and wisps');
  near(mean[2] * 0.55 + mean[1] * 0.3 + mean[3] * 0.15, LOW_CLOUD.puffMean, 'erosion mix');
  near(mean[2], LOW_CLOUD.billowMean, 'fine billows');
  near(mean[3], HIGH_CLOUD.wispMean, 'high fibres');
});

test('the early out never drops a cloud: maxAdd bounds what erosion and fine wear can add', () => {
  const C = LOW_CLOUD;
  const puffMax = max[2] * 0.55 + max[1] * 0.3 + max[3] * 0.15 - C.puffMean;
  const most = C.erode * C.add * puffMax + C.fine * (max[2] - C.billowMean);
  assert.ok(C.maxAdd >= most, `maxAdd ${C.maxAdd} < ${most}`);
  const bound = C.erode * C.add * (1 - C.puffMean) + C.fine * (1 - C.billowMean);
  assert.ok(C.maxAdd >= bound - 0.001 && C.maxAdd <= bound + 0.01, `maxAdd ${C.maxAdd} vs analytic bound ${bound}`);
  // the GLSL early out uses this same constant
  assert.ok(SKY_FUNCS.includes(`bank + ${C.maxAdd} * k <= 0.0`), 'fcLowClouds skips its detail with LOW_CLOUD.maxAdd');
});

test('each weather keeps the share of sky its low banks covered before', () => {
  const N = 200;
  const zero = [0, 0, 0, 0];
  for (const [id, preset] of Object.entries(PRESETS)) {
    const { cover, softness } = preset.clouds.low;
    if (cover <= 0.001) continue;
    let before = 0, after = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N, v = (j + 0.5) / N;
      const a = fetch(u, v), b = fetch(u * 5, v * 5); // the 32 km bank tile and the 6.4 km detail tile
      const old = 0.5 + (a[0] * 0.6 + a[1] * 0.4 - 0.5) * 3 + (b[1] * 0.42 + b[2] * 0.38 + b[3] * 0.2 - 0.5) * 1.1;
      if (smoothstep(1 - cover, 1 - cover + softness, old) > 0.5) before++;
      if (1 - Math.exp(-LOW_CLOUD.opacity * lowCloudDepth(a, b, zero, cover, softness, 0)) > 0.5) after++;
    }
    before /= N * N; after /= N * N;
    // fog's wide margin (softness .55) reads about an eighth more as covered: an overcast ceiling either way
    assert.ok(Math.abs(after - before) <= Math.max(0.015, before * 0.15),
      `${id}: ${(before * 100).toFixed(1)}% of sky covered before, ${(after * 100).toFixed(1)}% now`);
  }
});

test('the high streaks keep their mean opacity', () => {
  const N = 160;
  for (const [id, preset] of Object.entries(PRESETS)) {
    const { cover, softness } = preset.clouds.high;
    if (cover <= 0.001) continue;
    let before = 0, after = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N, v = (j + 0.5) / N;
      const a = fetch(u, v), b = fetch(u * 3 + 0.37, v * 3 + 0.11);
      const dens = 0.5 + (a[0] * 0.42 + a[1] * 0.38 + b[1] * 0.2 - 0.5) * 2.6;
      before += smoothstep(1 - cover, 1 - cover + softness, dens);
      const depth = Math.max(dens + (b[3] - HIGH_CLOUD.wispMean) * HIGH_CLOUD.fibre - (1 - cover), 0) / softness;
      after += 1 - Math.exp(-HIGH_CLOUD.opacity * depth);
    }
    before /= N * N; after /= N * N;
    assert.ok(Math.abs(after - before) <= Math.max(0.01, before * 0.15), `${id}: mean opacity ${before.toFixed(3)} before, ${after.toFixed(3)} now`);
  }
});

test('cloud depth grows with cover and fades to nothing at the margin', () => {
  const a = fetch(0.31, 0.62), b = fetch(0.4, 0.9), c = fetch(0.7, 0.2);
  let last = -1;
  for (const cover of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const d = lowCloudDepth(a, b, c, cover, 0.24);
    assert.ok(Number.isFinite(d) && d >= 0 && d >= last, `cover ${cover}: depth ${d}`);
    last = d;
  }
  assert.ok(Number.isFinite(lowCloudDepth(a, b, c, 0.5, 0)), 'zero softness stays finite');
});

test('cost: no more texture fetches than before, no loops, derivatives or discards', () => {
  const low = body('fcLowClouds'), high = body('fcHighClouds');
  const fetches = (src) => (src.match(/texture2D\(/g) ?? []).length;
  assert.equal(fetches(low), 4, 'low: bank, erosion, fine overhead, one toward the sun (as before)');
  assert.equal(fetches(high), 2, 'high: shape and detail (as before)');
  // the detail fetches sit behind the early out, which comes right after the first fetch
  assert.ok(low.indexOf('return vec4(0.0);', low.indexOf('texture2D(')) < low.indexOf('texture2D(', low.indexOf('texture2D(') + 1));
  const src = cloudSource();
  for (const bad of [/\bfor\s*\(/, /\bwhile\s*\(/, /\bdiscard\b/, /\bdFd[xy]\b/, /\bfwidth\b/, /\bif\s*\(\s*\w+\s*==/]) {
    assert.ok(!bad.test(src), `cloud shader has ${bad}`);
  }
});

test('safe on every GPU: no new uniforms, float literals only, guarded pow, sqrt and division', () => {
  const src = cloudSource();
  assert.ok(!/\buniform\b/.test(SKY_FUNCS), 'no uniforms declared in SKY_FUNCS');
  const used = new Set(src.match(/\bu[A-Z]\w*/g));
  const before = ['uLow', 'uHigh', 'uWindLow', 'uWindHigh', 'uHighDir', 'uSunDir', 'uSunTint', 'uGlow', 'uLowLit', 'uLowShade', 'uHighLit', 'uHighShade'];
  for (const u of used) {
    assert.ok(before.includes(u), `${u}: the clouds read only the uniforms they read before`);
    assert.match(SKY_PARS, new RegExp(`uniform \\w+ ${u};`), `${u} is declared in SKY_PARS`);
  }
  assert.ok(!/undefined|NaN|Infinity|\+ -|- -/.test(src), 'constants interpolate to plain GLSL numbers');
  // GLSL ES 3.00 has no implicit int-to-float: every number is a float literal
  const ints = src.replace(/\b[A-Za-z_]\w*/g, '').match(/(?<![\d.])\d+(?![\d.])/g);
  assert.equal(ints, null, `integer literals: ${ints}`);
  // pow only of non-negative bases, sqrt only of non-negative values
  const allowedPow = new Set(['mu', 'side', 'clamp(light, 0.0001, 1.0)']);
  for (const [, base] of src.matchAll(/pow\(((?:[^(),]|\([^()]*\))+),/g)) assert.ok(allowedPow.has(base.trim()), `pow base ${base}`);
  const allowedSqrt = new Set(['max(1.0 - sunEl * sunEl, 0.0)', 'light']);
  for (const [, arg] of src.matchAll(/sqrt\(((?:[^()]|\([^()]*\))+)\)/g)) assert.ok(allowedSqrt.has(arg.trim()), `sqrt of ${arg}`);
  assert.ok(!/\/\s*u(Low|High)\.z\b/.test(src), 'softness is never divided by unguarded');
  assert.match(src, /\/ sunEl/);
  assert.match(src, /float sunEl = max\(uSunDir\.y, 0\.03\);/);
});

// ---- the low banks' light (lowCloudColor mirrors fcLowClouds after its taps) ----
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const RAD = Math.PI / 180;
const dir = (elev, az) => [Math.sin(az * RAD) * Math.cos(elev * RAD), Math.sin(elev * RAD), -Math.cos(az * RAD) * Math.cos(elev * RAD)];
/** View directions above the banks' horizon, more than 25 degrees from the sun (its halo is the silver lining's). */
function* views(s) {
  for (let e = 6; e <= 70; e += 4) for (let az = 0; az < 360; az += 10) {
    const d = dir(e, az);
    if (d[0] * s.sunDir[0] + d[1] * s.sunDir[1] + d[2] * s.sunDir[2] <= Math.cos(25 * RAD)) yield d;
  }
}

test('daylight: thin cloud is at least as bright as the sky behind it, whatever lies toward the sun', () => {
  for (const id of ['clear', 'morning']) {
    const s = resolvePreset(PRESETS[id]);
    for (const d of views(s)) for (const depth of [0.1, 0.3, 0.6]) for (const toSun of [0, 1, 4]) {
      const k = lum(lowCloudColor(s, d, depth, toSun)) / lum(skyRadiance(s, d));
      assert.ok(k >= 1, `${id} depth ${depth} toSun ${toSun} at ${d.map((v) => v.toFixed(2))}: cloud/sky ${k.toFixed(2)}`);
    }
  }
});

test('optical depth drives the darkening: wisps stay sunlit, thick cores take the preset shade', () => {
  for (const id of Object.keys(PRESETS)) {
    const s = resolvePreset(PRESETS[id]);
    if (s.low[0] <= 0.001) continue;
    const lit = lum(s.lowLit), shade = lum(s.lowShade);
    for (const d of [dir(30, 0), dir(12, 90), dir(50, 200)]) {
      // a thick bank toward the sun: only the part's own depth counts
      const curve = [0.05, 0.1, 0.3, 0.6, 1, 2, 4, 8].map((depth) => lum(lowCloudColor(s, d, depth, 4)));
      curve.slice(1).forEach((v, i) => assert.ok(v <= curve[i] + 1e-9, `${id}: brightness rises with depth ${curve.map((x) => x.toFixed(3))}`));
      assert.ok(curve[1] >= 0.85 * lit, `${id}: a wisp in a bank's shadow keeps the sunlit colour (${curve[1].toFixed(3)} vs lit ${lit.toFixed(3)})`);
      assert.ok(curve[7] <= shade + 0.15 * (lit - shade), `${id}: a thick core reaches the shade (${curve[7].toFixed(3)} vs shade ${shade.toFixed(3)})`);
    }
    // a thick part is darker where more cloud lies toward the sun; a wisp barely notices
    const d = dir(30, 0), thick = (t) => lum(lowCloudColor(s, d, 4, t)), wisp = (t) => lum(lowCloudColor(s, d, 0.1, t));
    assert.ok(thick(4) < thick(0) * 0.8 || s.sunDir[1] < 0, `${id}: thick part shadowed ${thick(0).toFixed(3)} -> ${thick(4).toFixed(3)}`);
    assert.ok(wisp(4) > wisp(0) * 0.9, `${id}: wisp ${wisp(0).toFixed(3)} -> ${wisp(4).toFixed(3)}`);
  }
});

test('morning and dusk clouds stay warm from the wisps to the shaded middles', () => {
  for (const id of ['morning', 'dusk']) {
    const s = resolvePreset(PRESETS[id]);
    for (const d of views(s)) for (const depth of [0.1, 0.5, 1.5]) for (const toSun of [0, 1]) {
      const c = lowCloudColor(s, d, depth, toSun);
      assert.ok(c[0] > 1.2 * c[2], `${id} depth ${depth} toSun ${toSun} at ${d.map((v) => v.toFixed(2))}: rgb ${c.map((v) => v.toFixed(3))}`);
    }
  }
});

test('the GLSL and its CPU mirror share the light constants', () => {
  const low = body('fcLowClouds');
  const L = LOW_LIGHT, o = L.octave;
  assert.ok(low.includes(`float thick = 1.0 - exp(-${L.thickness} * depth * depth);`));
  assert.ok(low.includes(`float shadow = min(toSun, depth * ${L.shadowCap}) * thick;`));
  assert.ok(low.includes(`float od = ${L.sun.toFixed(1)} * shadow + ${L.column.toFixed(1)} * depth * thick * max(uSunDir.y, 0.0);`));
  assert.ok(low.includes(`float light = (1.0 / (1.0 + od) + ${o} / (1.0 + ${o} * od) + ${o * o} / (1.0 + ${o * o} * od)) / ${1 + o + o * o};`));
  assert.ok(low.includes('float sides = (1.0 - smoothstep(0.06, 0.4, d.y)) * thick;'), 'only a thick part shows a shaded side');
  assert.ok(low.includes(`air, ${L.airSat});`) && low.includes('mix(mix(amb, uLowShade, thick), uLowLit,'));
  // the air is the one sky evaluation the distance fade already made: still one fcSkyBase call
  assert.equal((low.match(/fcSkyBase\(/g) ?? []).length, 1);
  assert.ok(low.includes('col = mix(col, air, '));
});

// ---- darkening needs real thickness (thin-clouds) ----
/** The presets with the look's clock applied (look/day.js), at the page's ?time= (null: the table's own). */
function dayPresets(time) {
  const P = structuredClone(PRESETS);
  applyDay(P, lookSettings('high').day, { time });
  return P;
}
/** 8-bit display luminance of a scene colour, as three tone maps it (ACES Filmic, exposure 1, sRGB). */
const code = (c) => 255 * lum(acesFilmic(c).map(linearToSrgb));

test('multiple scattering: the diffusion is 1 with nothing in the way, falls with depth, and never below one order', () => {
  assert.equal(lowCloudDiffusion(0), 1);
  let last = 1;
  for (const od of [0.1, 0.5, 1, 2, 4, 8, 16, 64, 1e4]) {
    const v = lowCloudDiffusion(od);
    assert.ok(v < last && v > 0, `od ${od}: ${v}`);
    assert.ok(v >= 1 / (1 + od), `od ${od}: more light than one order of diffusion (${v} vs ${1 / (1 + od)})`);
    last = v;
  }
  assert.ok(lowCloudDiffusion(1e4) < 0.002, 'a deep enough core still goes to the shade');
});

test('darkening needs real thickness: margins and wisps keep the sunlit colour, whatever lies toward the sun', () => {
  for (const time of [null, '15:00']) {
    const P = dayPresets(time);
    for (const id of Object.keys(P)) {
      const s = resolvePreset(P[id]);
      if (s.low[0] <= 0.001) continue;
      const lit = lum(s.lowLit);
      // depth 0.3 is half opaque, 0.6 three quarters (Beer at LOW_CLOUD.opacity); toSun 4: a thick bank
      for (const d of views(s)) for (const [depth, keep] of [[0.3, 0.95], [0.6, 0.8]]) for (const toSun of [0, depth, 4]) {
        const k = lum(lowCloudColor(s, d, depth, toSun)) / lit;
        assert.ok(k >= keep, `${id} ${time ?? ''} depth ${depth} toSun ${toSun} at ${d.map((v) => v.toFixed(2))}: ${k.toFixed(2)} of the sunlit colour`);
      }
    }
  }
});

test('Marina Green on the clear afternoon (15:00, the sun 61 degrees up behind the clouds): white margins, grey only in cores', () => {
  const s = resolvePreset(dayPresets('15:00').clear);
  assert.ok(s.sunDir[1] > 0.85, 'the sun is high');
  const lit = code(s.lowLit), shade = code(s.lowShade);
  const sunAz = Math.atan2(s.sunDir[0], -s.sunDir[2]) / RAD;
  // looking west from the Green: toward the sun's side of the sky, low, where we see the banks' shaded sides
  for (const [e, az] of [[6, 0], [10, 15], [14, -15], [20, 30], [26, 0]]) {
    const d = dir(e, sunAz + az);
    for (const toSun of [1.5, 4]) {
      const at = (depth) => code(lowCloudColor(s, d, depth, toSun === 4 ? 4 : depth * toSun));
      // the margins (up to three quarters opaque) within 4 codes of the sunlit white, a just-opaque part within 12
      for (const depth of [0.1, 0.3, 0.6]) assert.ok(at(depth) >= lit - 4, `e${e} az${az} depth ${depth}: ${at(depth).toFixed(1)} vs lit ${lit.toFixed(1)}`);
      assert.ok(at(1) >= lit - 12, `e${e} az${az} depth 1: ${at(1).toFixed(1)} vs lit ${lit.toFixed(1)}`);
      // and a core still goes grey: the shading is kept where the cloud is thick
      assert.ok(at(4) <= lit - 40 && at(6) <= shade + 0.3 * (lit - shade), `e${e} az${az}: core ${at(4).toFixed(1)}, ${at(6).toFixed(1)} (lit ${lit.toFixed(1)}, shade ${shade.toFixed(1)})`);
    }
  }
});

test('the dome compiles as GLSL ES 3.00 (three\'s WebGL 2 prefix), with and without the environment define', { skip: !canCompile && 'glslangValidator is not installed' }, () => {
  for (const env of [false, true]) {
    const m = createSkyMaterial(createSkyUniforms(null), { env });
    assert.equal(compile({ vertexShader: m.vertexShader, fragmentShader: m.fragmentShader }, { shadows: false, color: false, doubleSided: false, defines: m.defines }), '', `env ${env}`);
  }
});
