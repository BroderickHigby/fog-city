// LC_ALL=C node --test waterfront/look/sky-fill.spec-node.mjs
// The light budget of Medium and up (env-balance 2026-12-15) and the shader change behind it (look/sky-fill.js).
//
// The model: a white Lambert surface's radiance from each light, as three.js r186 computes it,
//  - the sun: sun colour x intensity x max(n.l, 0) / pi;
//  - the hemisphere: mix(ground, kept x (1 - skyCut), 0.5 + 0.5 n.y) / pi (skyCut only where the map is); `kept` is the
//    sky's colour on a roof and, where a cut is set, the city's (the ground colour at the sky's luminance) on a wall,
//    eased by 1 - n.y^2 (brick-tint);
//  - the environment map: three takes the map's roughness-1 level (about its cosine-weighted mean radiance around
//    the normal) x environmentIntensity, which main.js sets to 0.34 by day and the look multiplies by `env`.
// The map is the sky light (look/sky-light.js) painted from the weather's own sky, then scaled by its gain so its
// brightness measure is the street HDR's (DIFFUSE_TARGET). This file mirrors that paint on the CPU: the sky gradient
// and glow (art/sky.js skyRadiance), the low and high clouds and the marine bank from the same noise texture, the
// skyline and the street, and the gain from the same 96 directions. "One sky" below is the sky as the dome shows it
// (the map without its gain).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { installSkyFill, patchSkyFillChunk, setSkyFill, SKY_FILL_GLSL, CITY_SHARE } from './sky-fill.js';
import { lookSettings, weatherLook, weatherTable, LOOK_LEVELS } from './settings.js';
import { applyDay } from './day.js';
import { ringWeights, RING_ELEV, RING_AZIMUTHS, skyLightParams, LOW_SKY_BLUE } from './sky-light.js';
import { PRESETS, WEATHER_IDS } from '../art/presets.js';
import { resolvePreset } from '../atmosphere.js';
import { skyRadiance, skyGradient, fromSkyQ, skyLobe, SKY_GLOW, LOW_CLOUD, HIGH_CLOUD, lowCloudColor } from '../art/sky.js';
import { cloudNoiseTexture } from '../art/noise.js';
import { canCompile, compile } from '../landscape/shader-compile.mjs';
import { getDFGLUT } from 'three/src/renderers/shaders/DFGLUTData.js';
import { SIDING_LAYER, kitRoughness } from '../city-facades/siding-finish.js';

const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const add = (a, b) => a.map((v, i) => v + b[i]);
const sc = (a, k) => a.map((v) => v * k);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const sm = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const flat = (x, z) => { const l = Math.hypot(x, z); return l > 1e-4 ? [x / l, z / l] : [0, -1]; };
const unit = (v) => sc(v, 1 / Math.hypot(...v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const stops = (a, b) => Math.log2(a / b);
const count = (str, x) => str.split(x).length - 1;
/** Correlated colour temperature (kelvin) of a linear sRGB colour (McCamy 1992). */
function cct([r, g, b]) {
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const s = X + Y + Z, n = (X / s - 0.3320) / (0.1858 - Y / s);
  return 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
}

// ------------------------------------------------------------------ the sky light, on the CPU
const tex = cloudNoiseTexture(1, 256), N = tex.image.width, D = tex.image.data;
/** texture2D(tCloud, uv): bilinear, repeating. */
function cloud(u, v) {
  const x = u * N - 0.5, y = v * N - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const at = (i, j) => { const p = (((j % N) + N) % N) * N + (((i % N) + N) % N); return [0, 1, 2, 3].map((c) => D[p * 4 + c] / 255); };
  const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
  return a.map((_, k) => (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + d[k] * fx) * fy);
}
const fract = (x) => x - Math.floor(x);
const hash = (p) => { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); };
const lowBank = (a) => (a[0] * 0.6 + a[1] * 0.4 - 0.5) * 3 + (a[2] * 0.6 + a[3] * 0.4 - LOW_CLOUD.midMean) * LOW_CLOUD.mid + LOW_CLOUD.bias;
const lowErode = (b) => { const x = b[2] * 0.55 + b[1] * 0.3 + b[3] * 0.15 - LOW_CLOUD.puffMean; return LOW_CLOUD.erode * (x < 0 ? x : x * LOW_CLOUD.add); };

function lowClouds(s, d, detail) {
  const [cover, alt, softness, opacity] = s.low;
  if (cover <= 0.001 || d[1] < 0.008) return null;
  const dist = alt / d[1], p = [d[0] * dist, d[2] * dist], k = Math.max(detail, 0);
  const bank = 0.5 + lowBank(cloud(p[0] / 32000, p[1] / 32000)) - (1 - cover);
  if (bank + LOW_CLOUD.maxAdd * k <= 0) return null;
  let wear = 0;
  if (detail > 0) {
    wear = lowErode(cloud(p[0] / 6400, p[1] / 6400)) * k;
    const over = sm(0.15, 0.45, d[1]) * k;
    if (over > 0) wear += (cloud(p[0] / 1600, p[1] / 1600)[2] - LOW_CLOUD.billowMean) * LOW_CLOUD.fine * over;
  }
  const soft = Math.max(softness, 0.02), depth = Math.max(bank + wear, 0) / soft;
  const alpha = (1 - Math.exp(-LOW_CLOUD.opacity * depth)) * opacity * (1 - sm(24000, 72000, dist));
  if (alpha <= 0.002) return null;
  const sf = flat(s.sunDir[0], s.sunDir[2]), el = Math.max(s.sunDir[1], 0.03);
  let toSun = depth * 0.5;
  if (detail >= 0) {
    const reach = Math.min(1500, Math.max(150, 400 * Math.sqrt(Math.max(1 - el * el, 0)) / el));
    toSun = Math.max(0.5 + lowBank(cloud((p[0] + sf[0] * reach) / 32000, (p[1] + sf[1] * reach) / 32000)) - (1 - cover) + wear * 0.5, 0) / soft;
  }
  // the light and colour: art/sky.js's own mirror of fcLowClouds (one source for the dome and this map)
  return [lowCloudColor(s, d, depth, toSun, dist), alpha];
}

function highClouds(s, d) {
  const [cover, alt, softness, opacity] = s.high;
  if (cover <= 0.001 || d[1] < 0.02) return null;
  const dist = alt / d[1], p = [d[0] * dist, d[2] * dist];
  const hw = Math.hypot(...s.windHigh) || 1, h = [s.windHigh[0] / hw, s.windHigh[1] / hw];
  const q = [(p[0] * h[0] + p[1] * h[1]) / 52000, (-p[0] * h[1] + p[1] * h[0]) * 2.2 / 52000];
  const a = cloud(q[0], q[1]), b = cloud(q[0] * 3 + 0.37, q[1] * 3 + 0.11);
  const dens = 0.5 + (a[0] * 0.42 + a[1] * 0.38 + b[1] * 0.2 - 0.5) * 2.6 + (b[3] - HIGH_CLOUD.wispMean) * HIGH_CLOUD.fibre;
  const depth = Math.max(dens - (1 - cover), 0) / Math.max(softness, 0.02);
  const alpha = (1 - Math.exp(-HIGH_CLOUD.opacity * depth)) * opacity * (1 - sm(50000, 170000, dist));
  if (alpha <= 0.002) return null;
  const fd = flat(d[0], d[2]), sf = flat(s.sunDir[0], s.sunDir[2]), side = clamp01(0.5 + 0.5 * (fd[0] * sf[0] + fd[1] * sf[1]));
  let col = mix(s.highShade, s.highLit, side ** 1.6 * (1 - 0.4 * clamp01(depth * 0.5)));
  col = add(col, sc(s.sunTint, s.glowMid * 0.25 * Math.max(dot(d, s.sunDir), 0) ** 6 * Math.exp(-0.7 * depth)));
  return [mix(col, skyRadiance(s, unit([d[0], 0.03, d[2]])), sm(22000, 130000, dist) * 0.7), alpha];
}

function marineBank(s, d, windHighZ = 0) {
  if (s.bankAmount <= 0.001) return null;
  const az = Math.atan2(d[0], -d[2]), dAz = Math.abs(((az - s.bankAz + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
  const sector = 1 - sm(s.bankHalfWidth * 0.45, s.bankHalfWidth, dAz);
  if (sector <= 0) return null;
  const u = az / (2 * Math.PI);
  const top = s.bankHeight * sector * (0.35 + 0.9 * cloud(u * 4 + windHighZ, 0.29)[0] + 0.22 * (cloud(u * 13 - windHighZ * 2, 0.71)[1] - 0.5));
  if (top <= 0.0005) return null;
  const h = d[1] / top, alpha = (1 - sm(0.35, 1, h)) * s.bankAmount;
  const n3 = cloud(u * 29 + windHighZ * 3, clamp01(h) * 0.18 + 0.4)[2];
  const mu = Math.max(dot(d, s.sunDir), 0);
  const col = add(sc(s.bankColor, 0.88 + 0.16 * n3 + 0.12 * clamp01(h)), sc(s.sunTint, s.bankRim * (s.glowWide * 0.7 * mu ** 6 + s.glowMid * 0.3 * mu ** 30) * sm(0.3, 1, h)));
  return [col, alpha];
}

/** fcAir: the horizon blend in direction d and the broad forward-scatter glow. */
function air(s, d) {
  const { q, mie } = skyGradient(s);
  const fd = flat(d[0], d[2]), sf = flat(s.sunDir[0], s.sunDir[2]);
  const side = 0.5 + 0.5 * Math.min(1, Math.max(-1, fd[0] * sf[0] + fd[1] * sf[1]));
  const c = fromSkyQ(mix(q[0], q[1], side ** s.warmPow));
  const mu = dot(unit([d[0], 1e-4, d[2]]), s.sunDir);
  return add(sc(c, 1 + mie[3] * skyLobe(SKY_GLOW.broad, Math.max(1 - mu, 0))), sc(s.sunTint, s.glowWide * 0.5 * Math.max(mu, 0) ** 3));
}

/** fcSkyLight(d, detail): the map's linear radiance before its gain. p: skyLightParams. */
function skyLight(s, d, detail, p) {
  let col = add(skyRadiance(s, d), sc(s.sunTint, -s.glowTight * Math.max(dot(d, s.sunDir), 0) ** 720));
  for (const layer of [highClouds(s, d), lowClouds(s, d, detail)]) if (layer) col = mix(col, layer[0], layer[1]);
  if (Math.abs(d[1]) < 0.4) { const bk = marineBank(s, d); if (bk) col = mix(col, bk[0], bk[1]); }
  col = col.map((v) => Math.max(v, 0));
  const l = lum(col), cool = clamp01((col[2] - col[0]) / Math.max(col[2], 1e-4));
  const keepBlue = p[2] * (LOW_SKY_BLUE + (1 - LOW_SKY_BLUE) * sm(0, 0.6, d[1]));
  col = mix([l, l, l], col, 1 - (1 - keepBlue) * cool);
  const f = flat(d[0], d[2]);
  if (d[1] > -0.04 && d[1] < 0.2) {
    const u = Math.atan2(f[0], -f[1]) * (0.5 / Math.PI) + 0.5;
    const c1 = Math.floor(u * 37), c2 = Math.floor(u * 89), c3 = Math.floor(u * 211);
    const top = 0.022 + 0.04 * hash(c1) + 0.07 * Math.max(0, hash(c2 + 31.7) - 0.72) / 0.28 * hash(c2 + 3.1) + 0.008 * hash(c3 + 7.3);
    const albedo = 0.3 * (0.65 + 0.7 * hash(c2 + 11.3)), sunOn = Math.max(-(f[0] * s.sunDir[0] + f[1] * s.sunDir[2]), 0) * 0.75;
    let facade = sc(add(sc(s.sunLight, sunOn), sc(add(s.hemiSky, s.hemiGround), 0.5)), albedo / Math.PI);
    facade = add(facade, sc([0.05, 0.036, 0.021], p[0] * (0.25 + 0.75 * hash(c2 + 5.7))));
    facade = mix(facade, air(s, d), p[1]);
    col = mix(col, facade, sm(-0.035, -0.02, d[1]) * (1 - sm(top - 0.004, top + 0.004, d[1])));
  }
  if (d[1] < -0.02) {
    let street = add(s.envGround, sc([0.008, 0.0055, 0.003], p[0]));
    street = mix(street, air(s, d), p[1] * 0.8 * sm(-0.12, -0.02, d[1]));
    col = mix(col, street, 1 - sm(-0.035, -0.02, d[1]));
  }
  return col;
}

/** The gain the vertex stage finds: the brightness target over the light-weighted mean of 96 directions. */
function gainOf(s, p) {
  const w = ringWeights().map((x) => x / RING_AZIMUTHS), sf = flat(s.sunDir[0], s.sunDir[2]), a0 = Math.atan2(sf[0], -sf[1]);
  let m = 0;
  RING_ELEV.forEach((e, i) => {
    const se = Math.sin(e * Math.PI / 180), ce = Math.sqrt(1 - se * se);
    for (let j = 0; j < RING_AZIMUTHS; j++) {
      const az = a0 + (j + 0.5 * (i % 2)) * (2 * Math.PI / RING_AZIMUTHS);
      m += w[i] * lum(skyLight(s, [Math.sin(az) * ce, se, -Math.cos(az) * ce], -1, p));
    }
  });
  return Math.min(40, Math.max(0.5, p[3] / Math.max(m, 1e-4)));
}

/** The map (one sky: no gain) around five normals: up, toward the sun, across, away, down. `time`: ?time= (clear only). */
function skyMap(id, time = null) {
  const presets = structuredClone(PRESETS);
  applyDay(presets, lookSettings('high').day, { time });
  const s = resolvePreset(presets[id]), p = skyLightParams(s, id);
  const sf = flat(s.sunDir[0], s.sunDir[2]);
  const normals = { up: [0, 1, 0], toward: [sf[0], 0, sf[1]], across: [sf[1], 0, -sf[0]], away: [-sf[0], 0, -sf[1]], down: [0, -1, 0] };
  const sums = Object.fromEntries(Object.keys(normals).map((k) => [k, { c: [0, 0, 0], w: 0 }]));
  const NE = 48, NA = 96;
  for (let i = 0; i < NE; i++) {
    const e = -Math.PI / 2 + (i + 0.5) * Math.PI / NE;
    for (let j = 0; j < NA; j++) {
      const a = (j + 0.5) * 2 * Math.PI / NA, d = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
      const c = skyLight(s, d, 1, p);
      for (const [k, n] of Object.entries(normals)) {
        const wt = dot(d, n) * Math.cos(e);
        if (wt > 0) { sums[k].c = add(sums[k].c, sc(c, wt)); sums[k].w += wt; }
      }
    }
  }
  const L = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, sc(v.c, 1 / v.w)]));
  return { s, gain: gainOf(s, p), L, elevation: presets[id].sun.elevation };
}
const MAPS = Object.fromEntries(['clear', 'morning', 'dusk'].map((id) => [id, skyMap(id)]));
const DAY_ENV = 0.34; // main.js: the route's environment intensity by day

/** White Lambert radiance of each face (fill and sun), with the weather row `w` of a level (`map`: another skyMap; `cityShare`: setSkyFill's `city`). */
export function budget(id, w, map = MAPS[id], cityShare = CITY_SHARE) {
  const { s, gain, L, elevation } = map, el = elevation * Math.PI / 180, env = DAY_ENV * (w.env ?? 1), keep = 1 - (w.skyCut ?? 0);
  const sky = sc(s.hemiSky, (w.hemi ?? 1) / Math.PI), ground = sc(s.hemiGround, (w.hemi ?? 1) / Math.PI), sun = sc(s.sunLight, (w.sun ?? 1) / Math.PI);
  // sky-fill.js wfSkyKept: where a cut is set the kept light takes the city's colour on a wall, at its own luminance
  const city = sc(ground, lum(sky) / lum(ground)), share = keep < 1 ? cityShare : 0;
  const kept = (ny) => mix(sky, city, share * Math.max(0, 1 - ny * ny));
  const fill = (ny, map) => add(add(sc(kept(ny), keep * (0.5 + 0.5 * ny)), sc(ground, 0.5 - 0.5 * ny)), sc(map, gain * env));
  const shade = { up: fill(1, L.up), toward: fill(0, L.toward), across: fill(0, L.across), away: fill(0, L.away), down: fill(-1, L.down) };
  const key = { up: sc(sun, Math.sin(el)), toward: sc(sun, Math.cos(el)) };
  return {
    shade, key, lit: { up: add(shade.up, key.up), toward: add(shade.toward, key.toward) },
    reflection: gain * env,                                                  // the map against the sky it shows
    skies: (keep * lum(sky) + lum(L.up) * gain * env) / lum(L.up),             // sky light on a roof, in skies
    sunToSky: lum(s.sunLight) * (w.sun ?? 1) / (Math.PI * lum(L.up)),          // the direct sun against one sky
  };
}
const before = (id) => budget(id, weatherTable('low')[id]);
const after = (id) => budget(id, weatherLook(lookSettings('high'), id));
// the sunlit face that holds the weather's exposure: the street under a high sun, a front facing a low one
const REF = { clear: 'up', morning: 'toward', dusk: 'toward' };

// ------------------------------------------------------------------ the tables
test('the weather tables: Low keeps the tuned balance; every level with the sky light shares one table', () => {
  const low = lookSettings('low').weather;
  assert.deepEqual(low.clear, { sun: 1.03, hemi: 0.93, env: 0.94, haze: 1.2 });
  assert.deepEqual(low.morning, { sun: 1.06, hemi: 0.83, env: 0.81, haze: 1.8 });
  assert.deepEqual(low.dusk, { sun: 1.05, hemi: 0.8, env: 0.8, haze: 1.6 });
  for (const level of LOOK_LEVELS.filter((l) => l !== 'low')) {
    const w = lookSettings(level).weather;
    assert.deepEqual(w, lookSettings('high').weather, level);
    for (const id of ['blue-hour', 'night', 'fog', 'morning']) assert.deepEqual(w[id], low[id], `${level} ${id}: unchanged`);
    for (const id of WEATHER_IDS) {
      // (dusk: the hemisphere also carries the twilight sky's light the deep dome lacks: 'dusk-exposure' below)
      if (id !== 'dusk') assert.equal(w[id].hemi, low[id].hemi, `${id}: the hemisphere light object keeps its strength (other code reads it as the sky)`);
      assert.equal(w[id].haze, low[id].haze, `${id}: haze unchanged`);
      const cut = w[id].skyCut ?? 0;
      assert.ok(cut >= 0 && cut < 1, `${id}: skyCut ${cut}`);
    }
  }
  assert.equal(weatherLook({}, 'clear').skyCut, undefined, 'no table: no cut');
});

// ------------------------------------------------------------------ the budget
test('the model: the map is held to the street HDR\'s brightness, so before it the sky was counted 1.5 to 3 times', () => {
  for (const id of ['clear', 'morning', 'dusk']) {
    const { gain } = MAPS[id], b = before(id);
    assert.ok(gain > 2 && gain < 12, `${id}: gain ${gain.toFixed(2)}`);
    assert.ok(b.skies > 1.3, `${id}: ${b.skies.toFixed(2)} skies before`);
  }
  assert.ok(before('clear').skies > 2.4 && before('dusk').skies > 2.8, 'clear and dusk counted the sky over twice');
  assert.ok(before('clear').reflection > 1.4 && before('dusk').reflection > 2, 'and their mirrors showed a sky brighter than the dome');
});

test('one sky: the map shows the sky at its own brightness, the hemisphere adds about half a sky of bounce', () => {
  for (const id of ['clear', 'morning', 'dusk']) {
    const a = after(id);
    assert.ok(a.reflection > 0.9 && a.reflection < 1.15, `${id}: the map at ${a.reflection.toFixed(2)} x the sky`);
    // (dusk's dome is the art's deep blue: its open ground takes the twilight sky's share of the sun, 'dusk-exposure')
    if (id !== 'dusk') assert.ok(a.skies > 1.3 && a.skies < 1.7, `${id}: ${a.skies.toFixed(2)} skies on a roof`);
  }
});

test('the direct sun against one sky is in the range of hazy to clear coastal air', () => {
  // direct normal over diffuse horizontal light: about 4 to 8 under a high clear sky, less through haze and near the horizon
  for (const id of ['clear', 'morning', 'dusk']) {
    const r = after(id).sunToSky;
    assert.ok(r >= 2.5 && r <= 9, `${id}: ${r.toFixed(2)}`);
  }
  assert.ok(after('clear').sunToSky >= 4, 'the clear afternoon is clear air');
});

test('the lower the sun, the dimmer, on every level (golden light\'s order)', () => {
  for (const level of LOOK_LEVELS) {
    const y = (id) => lum(resolvePreset(PRESETS[id]).sunLight) * weatherLook(lookSettings(level), id).sun;
    assert.ok(y('dusk') < y('morning') && y('morning') < y('clear'), `${level}: ${['dusk', 'morning', 'clear'].map((id) => y(id).toFixed(2))}`);
  }
});

test('contrast: the sunlit face keeps its brightness, the shade loses the sky it had twice', () => {
  for (const id of ['clear', 'morning', 'dusk']) {
    const a = after(id), b = before(id), ref = REF[id];
    const held = stops(lum(a.lit[ref]), lum(b.lit[ref]));
    // (dusk: the sun stays dimmer than the morning's, so the front facing it loses up to a quarter stop)
    assert.ok(held <= 0.1 && held >= (id === 'dusk' ? -0.25 : -0.1), `${id}: sunlit ${ref} moved ${held.toFixed(2)} stops`);
    for (const face of ['up', 'toward', 'across', 'away', 'down']) assert.ok(lum(a.shade[face]) <= lum(b.shade[face]) * 1.01, `${id} ${face}: shade not brighter`);
    // a white wall in shade is still readable (golden light's floor)
    assert.ok(lum(a.shade.across) > 0.12, `${id}: shade ${lum(a.shade.across).toFixed(3)}`);
  }
  const ratio = (x, face) => lum(x.lit[face]) / lum(x.shade[face]);
  const c = after('clear'), cb = before('clear');
  assert.ok(ratio(cb, 'up') < 2.3 && ratio(c, 'up') > 3.2 && ratio(c, 'up') < 4.5, `clear street ${ratio(cb, 'up').toFixed(2)} -> ${ratio(c, 'up').toFixed(2)}`);
  assert.ok(ratio(c, 'toward') > 3.2 && ratio(c, 'toward') < 4.5, `clear wall ${ratio(c, 'toward').toFixed(2)}`);
  assert.ok(Math.abs(stops(lum(c.lit.toward), lum(cb.lit.toward))) < 0.15, 'a clear wall facing the sun stays about as bright');
  // golden light (look/golden-light.spec-node.mjs): a front facing the low dusk sun gets 4 to 8 times its fill on Low;
  // with the sky light, 2.5 to 4 (dusk-exposure: the shade takes the twilight sky's light, below)
  const d = after('dusk'), keyFill = lum(d.key.toward) / lum(d.shade.toward);
  assert.ok(keyFill >= 2.5 && keyFill <= 4, `dusk key to fill ${keyFill.toFixed(2)}`);
});

test('no recolour: roofs keep their colour; a shaded wall takes the city\'s at the same brightness, still cooler than the sunlit side', () => {
  for (const id of ['clear', 'morning', 'dusk']) {
    const a = after(id), b = before(id), sky = budget(id, weatherLook(lookSettings('high'), id), MAPS[id], 0);
    const k = cct(a.shade.up) / cct(b.shade.up);
    // (dusk: open ground takes the twilight sky's blue-violet, 'dusk-exposure' below)
    if (id !== 'dusk') assert.ok(Math.abs(k - 1) < 0.12, `${id} up: ${Math.round(cct(b.shade.up))} K -> ${Math.round(cct(a.shade.up))} K`);
    for (const face of ['up', 'down']) assert.deepEqual(a.shade[face], sky.shade[face], `${id} ${face}: the city share is a wall's only`);
    for (const face of ['toward', 'across', 'away']) {
      assert.ok(Math.abs(lum(a.shade[face]) / lum(sky.shade[face]) - 1) < 1e-9, `${id} ${face}: no light added or removed`);
      assert.ok(cct(a.shade[face]) <= cct(sky.shade[face]) + 1, `${id} ${face}: toward the city, not away from it`);
    }
    assert.ok(cct(a.shade.across) > cct(a.lit.toward) + 1000, `${id}: shade ${Math.round(cct(a.shade.across))} K, sunlit ${Math.round(cct(a.lit.toward))} K`);
  }
  // morning has no cut: the kept light is the whole sky, as before
  assert.deepEqual(after('morning').shade, budget('morning', weatherLook(lookSettings('high'), 'morning'), MAPS.morning, 0).shade);
  // a clear-day wall in shade stays a cool white (daylight shade), only less blue than the sky's
  const c = after('clear');
  for (const face of ['across', 'away']) assert.ok(cct(c.shade[face]) > 6800 && cct(c.shade[face]) < 9000, `clear ${face}: ${Math.round(cct(c.shade[face]))} K`);
});

// ------------------------------------------------------------------ dusk-exposure (2026-12-15)
// Dusk's dome is the art's deep blue, so with the map held to it open ground in shade took a quarter of the sun's
// light, in a magenta from the map's warm glow: lawns, roads and car roofs went near black. A clear sky gives the
// ground about half the sun's light with the sun 2.4 degrees up, so the hemisphere carries the rest (look/settings.js).
const DUSK_WAS = Object.freeze({ sun: 1.15, hemi: 0.8, env: 0.35, haze: 1.6, skyCut: 0.42 });   // env-balance's row
const airMass = (el) => 1 / (Math.sin(el * Math.PI / 180) + 0.50572 * (el + 6.07995) ** -1.6364);  // Kasten and Young
/**
 * Beam over diffuse light on open ground under a clear sky with the sun `el` degrees up, in the light the eye sees: the
 * ASHRAE 2013 clear-sky model (beam and diffuse optical depths of a June coastal sky) for the power, times each part's
 * luminous efficacy (lm/W; the low beam is reddened to about 55, the blue sky gives about 130).
 */
function beamToSky(el, { tb = 0.39, td = 2.24, beam = 55, sky = 130 } = {}) {
  const m = airMass(el), ab = 1.454 - 0.406 * tb - 0.268 * td + 0.021 * tb * td, ad = 0.507 + 0.205 * tb - 0.08 * td - 0.19 * tb * td;
  return (Math.exp(-tb * m ** ab) / Math.exp(-td * m ** ad)) * (beam / sky);
}

test('dusk-exposure: open ground in shade takes the twilight sky\'s share of the sun, in blue-violet; the sunlit front, mirrors and Low keep theirs', async () => {
  const { acesFilmic, linearToSrgb, hexToLinear } = await import('../art/tonemap.js');
  const { gradeColor } = await import('./grade.mjs');
  const w = weatherLook(lookSettings('high'), 'dusk'), now = after('dusk'), was = budget('dusk', DUSK_WAS), { s, elevation } = MAPS.dusk;
  // the clear-sky ratio: power 4.4 to 1, light about 1.9 to 1
  const physical = beamToSky(elevation);
  assert.ok(Math.abs(beamToSky(elevation, { beam: 130 }) - 4.4) < 0.3 && physical > 1.6 && physical < 2.2, `clear sky ${physical.toFixed(2)}`);
  const sunToGround = (row, b) => lum(s.sunLight) * row.sun / Math.PI / lum(b.shade.up);   // a face turned to the sun
  assert.ok(sunToGround(DUSK_WAS, was) > 2 * physical, `before: ${sunToGround(DUSK_WAS, was).toFixed(2)} to 1, half the sky's share`);
  const r = sunToGround(w, now);
  assert.ok(r >= physical && r <= physical * 1.3, `now ${r.toFixed(2)} to 1 (the model ${physical.toFixed(2)}; dusk stays on the dim side)`);
  // open ground gains most of a stop, a wall less (it sees half the sky), and every shade stays below the morning's
  const gain = stops(lum(now.shade.up), lum(was.shade.up));
  assert.ok(gain > 0.6 && gain < 1, `open ground +${gain.toFixed(2)} stops`);
  for (const face of ['toward', 'across', 'away', 'down']) assert.ok(stops(lum(now.shade[face]), lum(was.shade[face])) < gain, face);
  for (const face of ['up', 'toward', 'across', 'away']) assert.ok(lum(now.shade[face]) < lum(after('morning').shade[face]), `${face}: dimmer than the morning`);
  // the sunlit front keeps its light (the sun gives back what the fill adds); mirrors still show the dome
  assert.ok(Math.abs(stops(lum(now.lit.toward), lum(was.lit.toward))) < 0.03, `sunlit front ${stops(lum(now.lit.toward), lum(was.lit.toward)).toFixed(3)} stops`);
  assert.equal(w.env, DUSK_WAS.env);
  assert.equal(now.reflection, was.reflection);
  // the colour: blue leads, red and green near even (blue-violet, 11000 K and up); it was magenta (red 1.4 x green)
  const [ur, ug, ub] = now.shade.up;
  assert.ok(ub > 1.6 * Math.max(ur, ug) && ur / ug > 0.95 && ur / ug < 1.2 && cct(now.shade.up) > 11000, `open ground ${now.shade.up.map((v) => v.toFixed(3))}`);
  assert.ok(was.shade.up[0] / was.shade.up[1] > 1.3, 'before: magenta');
  // what the screen shows (three's ACES, the look's grade): a mown lawn (src/render/grass.ts LAWN_GREEN times
  // src/render/lawn-look.ts LAWN_SKY.green) and wet asphalt under the open sky, display codes
  const show = (b, albedo) => gradeColor(acesFilmic(b.shade.up.map((v, i) => v * albedo[i])).map(linearToSrgb), lookSettings('high').grade).map((v) => Math.round(v * 255));
  const lawn = hexToLinear('#4a5c2a').map((v, i) => v * [0.84, 1.1, 0.96][i]), asphalt = [0.07, 0.07, 0.07];
  const [lw, ln, aw, an] = [show(was, lawn), show(now, lawn), show(was, asphalt), show(now, asphalt)];
  assert.ok(ln[1] >= 1.5 * lw[1] && ln[1] >= 25 && ln[1] <= 50 && ln[1] > ln[0] && ln[1] > ln[2], `lawn ${lw} -> ${ln}: dark green, readable`);
  assert.ok(Math.max(...an) >= 1.6 * Math.max(...aw) && Math.max(...an) <= 45, `asphalt ${aw} -> ${an}`);
  // materials without the map get about the same sky; Low, the clear afternoon and the morning keep their rows
  assert.ok(1 - w.skyCut >= 0.85 && w.skyCut > 0, 'a small cut: walls still take the city\'s colour (brick-tint)');
  assert.deepEqual(weatherTable('low').dusk, { sun: 1.05, hemi: 0.8, env: 0.8, haze: 1.6 });
  assert.deepEqual(lookSettings('high').weather.clear, { sun: 1.44, hemi: 0.93, env: 0.62, haze: 1.2, skyCut: 0.55 });
  assert.deepEqual(lookSettings('high').weather.morning, weatherTable('low').morning);
});

// ------------------------------------------------------------------ the shader
const pars = T.ShaderChunk.lights_pars_begin;

test('the chunk: only the hemisphere\'s sky term, only in materials with a cube-UV map; zero leaves three\'s light', () => {
  const out = patchSkyFillChunk(pars);
  assert.ok(out, 'three r186 anchor found');
  assert.equal(patchSkyFillChunk(out), null, 'patched once');
  assert.equal(patchSkyFillChunk('no hemisphere here'), null);
  const kept = 'wfSkyKept( hemiLight.skyColor, hemiLight.groundColor, dotNL )';
  assert.ok(out.includes(`mix( hemiLight.groundColor, ${kept}, hemiDiffuseWeight )`));
  assert.ok(!out.includes('mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight )'));
  // everything else in the chunk is three's own
  assert.equal(out.replace(SKY_FILL_GLSL.trimStart(), '').replace(kept, 'hemiLight.skyColor'), pars);
  // inside the hemisphere block, declared before use (dotNL too), the uniform only where the map is
  const block = out.slice(out.indexOf('#if NUM_HEMI_LIGHTS > 0'));
  assert.ok(block.indexOf('float wfSkyKeep()') < block.indexOf('getHemisphereLightIrradiance'));
  assert.ok(block.indexOf('vec3 wfSkyKept(') < block.indexOf('getHemisphereLightIrradiance'));
  assert.ok(block.indexOf('float dotNL = dot( normal, hemiLight.direction );') < block.indexOf(kept));
  assert.match(SKY_FILL_GLSL, /#if defined\( USE_ENVMAP \) && defined\( STANDARD \) && defined\( ENVMAP_TYPE_CUBE_UV \)\s+\/\/[^\n]*\n\s+uniform vec4 wfSkyFill;/);
  // the building shader's mark that the map is the open sky (city-facades/siding-finish.js): with the map only
  const branch = SKY_FILL_GLSL.slice(0, SKY_FILL_GLSL.indexOf('#else'));
  assert.equal(count(SKY_FILL_GLSL, '#define WF_SKY_FILL'), 1);
  assert.ok(branch.includes('#define WF_SKY_FILL'));
  // without the map: three's light, the sky's colour
  assert.match(SKY_FILL_GLSL, /#else\s+float wfSkyKeep\(\) \{ return 1\.0; \}\s+vec3 wfSkyKept\( vec3 sky, vec3 ground, float up \) \{ return sky; \}\s+#endif/);
  // WebKit-safe: no division by ~0 (the ground's luminance is guarded), no pow/sqrt/normalize, loops or derivatives
  assert.match(SKY_FILL_GLSL, /\/ max\( g, 1e-4 \)/);
  assert.match(SKY_FILL_GLSL, /step\( 1e-4, g \)/);
  assert.ok(!/\bdiscard\b|dFdx|dFdy|fwidth|\bfor\s*\(|\bwhile\b|\bpow\(|\bsqrt\(|normalize\(/.test(SKY_FILL_GLSL));
  // envMapIntensity is declared before the hemisphere in three's physical shader
  const inc = [...T.ShaderLib.physical.fragmentShader.matchAll(/#include <(\w+)>/g)].map((m) => m[1]);
  assert.ok(inc.indexOf('envmap_common_pars_fragment') < inc.indexOf('lights_pars_begin'));
  assert.match(T.ShaderChunk.envmap_common_pars_fragment, /uniform float envMapIntensity;/);
});

test('setSkyFill: the share, and all of it once a material\'s map is half the scene\'s', () => {
  const u = { value: new Float32Array(4) };
  setSkyFill(u, 0.55, 0.21);
  assert.ok(Math.abs(u.value[0] - 0.55) < 1e-6 && Math.abs(u.value[1] - 2 / 0.21) < 1e-4);
  const keep = (envMapIntensity) => 1 - u.value[0] * clamp01(envMapIntensity * u.value[1]);
  assert.ok(Math.abs(keep(0.21) - 0.45) < 1e-6 && Math.abs(keep(0.81) - 0.45) < 1e-6, 'the scene map and the cab\'s brighter own map');
  assert.equal(keep(0), 1, 'a material whose map gives nothing keeps the whole hemisphere');
  setSkyFill(u, 0, 0.21); assert.equal(u.value[0], 0); assert.equal(u.value[1], 0);
  setSkyFill(u, 0.5, 0); assert.equal(u.value[1], 0, 'no environment: no cut');
  setSkyFill(u, 7, 0.3); assert.equal(u.value[0], 1);
  setSkyFill(u, Number.NaN, Number.NaN); assert.deepEqual([...u.value.slice(0, 2)], [0, 0]);
  // .z: the city's share of the kept light on a wall, only where a cut is set
  setSkyFill(u, 0.55, 0.21); assert.equal(u.value[2], CITY_SHARE);
  assert.ok(CITY_SHARE > 0 && CITY_SHARE <= 1);
  setSkyFill(u, 0.55, 0.21, 0.4); assert.ok(Math.abs(u.value[2] - 0.4) < 1e-6);
  setSkyFill(u, 0.55, 0.21, 3); assert.equal(u.value[2], 1);
  setSkyFill(u, 0.55, 0.21, Number.NaN); assert.equal(u.value[2], 0);
  setSkyFill(u, 0, 0.21); assert.equal(u.value[2], 0, 'no cut: the kept light is the whole sky, its own colour');
  setSkyFill(u, 0.55, 0); assert.equal(u.value[2], 0, 'no environment: three\'s hemisphere');
  setSkyFill(null, 0.5, 0.3); // a level without it
});

test('installSkyFill: one shared uniform for the standard and physical materials, kept shared by three\'s cloning', () => {
  const chunks = { lights_pars_begin: pars }, lib = structuredClone({ standard: { uniforms: {} }, physical: { uniforms: {} }, basic: { uniforms: {} } });
  const u = { value: new Float32Array(4) };
  assert.equal(installSkyFill({ chunks, shaderLib: lib, uniform: u }), u);
  assert.ok(chunks.lights_pars_begin.includes('wfSkyKeep'));
  assert.equal(lib.standard.uniforms.wfSkyFill, u);
  assert.equal(lib.physical.uniforms.wfSkyFill, u);
  assert.equal(lib.basic.uniforms.wfSkyFill, undefined, 'unlit materials have no hemisphere');
  const once = chunks.lights_pars_begin;
  installSkyFill({ chunks, shaderLib: lib, uniform: u });
  assert.equal(chunks.lights_pars_begin, once, 'a second install changes nothing');
  const cloned = T.UniformsUtils.clone({ wfSkyFill: u });
  u.value[0] = 0.4;
  assert.equal(cloned.wfSkyFill.value[0], u.value[0], 'every material sees the same values');
  const warn = console.warn;
  console.warn = () => {};
  try { assert.equal(installSkyFill({ chunks: { lights_pars_begin: 'nothing to patch' }, shaderLib: lib, uniform: u }), null); }
  finally { console.warn = warn; }
});

test('the patched physical shader compiles as GLSL ES 3.00, with and without the map', { skip: !canCompile && 'glslangValidator is not installed' }, () => {
  const keep = T.ShaderChunk.lights_pars_begin;
  T.ShaderChunk.lights_pars_begin = patchSkyFillChunk(pars);
  try {
    const shader = { vertexShader: T.ShaderLib.physical.vertexShader, fragmentShader: T.ShaderLib.physical.fragmentShader };
    const env = { STANDARD: '', USE_ENVMAP: '', ENVMAP_TYPE_CUBE_UV: '', ENVMAP_MODE_REFLECTION: '', ENVMAP_BLENDING_NONE: '',
      CUBEUV_TEXEL_WIDTH: 0.0026, CUBEUV_TEXEL_HEIGHT: 0.002, CUBEUV_MAX_MIP: '7.0' };
    assert.equal(compile(shader, { defines: env }), '');
    assert.equal(compile(shader, { defines: { STANDARD: '' } }), '');
  } finally { T.ShaderChunk.lights_pars_begin = keep; }
});

// ------------------------------------------------------------------ the look applies it
function fakeRenderer() {
  return {
    capabilities: { getMaxAnisotropy: () => 16 }, shadowMap: { enabled: true, type: T.PCFShadowMap, autoUpdate: true },
    info: { render: { calls: 0, triangles: 0, points: 0, lines: 0 } }, toneMappingExposure: 1, domElement: null,
    getRenderTarget: () => null, setRenderTarget() {}, render() {}, getDrawingBufferSize: (v) => v.set(64, 48),
    getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {}, clear() {}, setPixelRatio() {},
  };
}

test('the look: Low leaves three\'s hemisphere; Medium and up set the share for the weather while the map is the sky light', async () => {
  const { createLook } = await import('./index.js');
  const original = T.ShaderChunk.lights_pars_begin;
  const low = createLook(fakeRenderer(), { level: 'low' });
  assert.equal(T.ShaderChunk.lights_pars_begin, original, 'no change on Low');
  assert.equal(T.ShaderLib.standard.uniforms.wfSkyFill, undefined);
  const look = createLook(fakeRenderer(), { level: 'medium', settings: { ...lookSettings('medium'), post: false } });
  assert.ok(T.ShaderChunk.lights_pars_begin.includes('wfSkyKeep'));
  const u = T.ShaderLib.physical.uniforms.wfSkyFill;
  assert.ok(u && u === T.ShaderLib.standard.uniforms.wfSkyFill);
  const scene = new T.Scene();
  const sun = new T.DirectionalLight(); sun.name = 'atmosphere-sun';
  const hemi = new T.HemisphereLight(); hemi.name = 'atmosphere-hemisphere';
  scene.add(sun, hemi);
  scene.environmentIntensity = 0.34;
  const sky = { weather: 'clear', sunDirection: new T.Vector3(0, 1, 0) };
  look.attach(scene, sky);
  const camera = new T.PerspectiveCamera(60, 4 / 3, 0.1, 1000);
  look.render(scene, camera);
  assert.equal(u.value[0], 0, 'no environment map: no cut');
  scene.environment = new T.Texture(); scene.environment.name = 'fc-sky-light';
  look.render(scene, camera);
  const w = weatherLook(lookSettings('medium'), 'clear');
  assert.ok(Math.abs(u.value[0] - w.skyCut) < 1e-6, `clear: ${u.value[0]}`);
  assert.ok(Math.abs(u.value[1] - 2 / (0.34 * w.env)) < 1e-3);
  assert.equal(u.value[2], CITY_SHARE, 'clear: a shaded wall takes the city\'s colour');
  assert.equal(hemi.intensity, w.hemi, 'the light object itself keeps its strength');
  assert.equal(sun.intensity, w.sun);
  assert.equal(scene.environmentIntensity, 0.34, 'the route\'s intensity is put back');
  sky.weather = 'night';
  look.render(scene, camera);
  assert.equal(u.value[0], 0, 'night: the tuned balance');
  assert.equal(u.value[2], 0, 'night: the sky\'s own colour');
  sky.weather = 'clear';
  scene.environment.name = 'urban_street_01_512.hdr';
  look.render(scene, camera);
  assert.equal(u.value[0], 0, 'the street HDR (fallback): no cut');
  assert.equal(u.value[2], 0, 'the street HDR (fallback): the sky\'s own colour');
  low.dispose(); look.dispose();
});

test('jefferson: the low sky is screened by the city, so shaded red brick stays red-brown, not lilac', () => {
  const src = readFileSync(new URL('./sky-light.js', import.meta.url), 'utf8');
  assert.match(src, /float keepBlue = uEnvLight\.z \* mix\(\$\{LOW_SKY_BLUE\.toFixed\(2\)\}, 1\.0, smoothstep\(0\.0, 0\.6, d\.y\)\);/);
  assert.ok(LOW_SKY_BLUE > 0 && LOW_SKY_BLUE < 1);
  const brick = [0.228, 0.091, 0.066]; // facade-kit brick-red mean (linear)
  for (const id of ['clear', 'morning', 'dusk']) {
    const a = after(id);
    for (const face of ['across', 'away']) {
      const c = a.shade[face].map((v, i) => v * brick[i]);
      assert.ok(c[0] > 1.8 * c[2] && c[0] > c[1], `${id} ${face}: shaded brick ${c.map((v) => v.toFixed(4))}`);
    }
  }
  // the zenith keeps its blue (glass and car roofs mirror it): saturation there is the full COOL share
  const { s } = MAPS.clear, p = skyLightParams(s, 'clear'), z = skyLight(s, [0, 1, 0], 1, p);
  assert.ok(z[2] > 1.4 * z[0], `zenith ${z.map((v) => v.toFixed(3))}`);
});

test('jefferson at 09:30: a shaded warm wall keeps its hue (red, not magenta), as the sky-coloured kept light did not', () => {
  // hue angle of a linear colour (degrees; red 0, magenta 300): a warm finish reads lilac once its hue wraps past red
  const hue = ([r, g, b]) => {
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    const h = 60 * (mx === r ? (g - b) / d : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    return h < 0 ? h + 360 : h;
  };
  const warm = (h) => h >= 0 && h < 30;
  const w = weatherLook(lookSettings('high'), 'clear');
  // Jefferson St's right-hand front (facades-windows--jefferson-street): salmon paint on lap siding after the air's palette, the
  // kit's brick, the finish itself (linear)
  const finishes = { salmon: [0.46, 0.313, 0.257], brick: [0.228, 0.091, 0.066], finish: [0.615, 0.349, 0.249] };
  for (const map of [skyMap('clear', '09:30'), MAPS.clear]) {
    const a = budget('clear', w, map), sky = budget('clear', w, map, 0);
    for (const [name, alb] of Object.entries(finishes)) {
      assert.ok(warm(hue(alb)), name);
      for (const face of ['toward', 'across', 'away']) {
        const now = a.shade[face].map((v, i) => v * alb[i]), was = sky.shade[face].map((v, i) => v * alb[i]);
        assert.ok(warm(hue(now)) && now[1] >= now[2] * 0.995, `${name} ${face}: hue ${hue(now).toFixed(1)} (${now.map((v) => v.toFixed(4))})`);
        assert.ok(hue(now) - hue(alb) > -17, `${name} ${face}: ${hue(alb).toFixed(1)} -> ${hue(now).toFixed(1)}`);
        if (name === 'salmon') assert.ok(was[2] > was[1] && hue(was) > 300, `${name} ${face}: the sky-coloured kept light made it lilac (${hue(was).toFixed(1)})`);
      }
    }
  }
});

// ------------------------------------------------------------------ jefferson's siding (brick-tint round 3)
// The right-hand front of facades-windows--jefferson-street (building 201006.0001538, a 14.5 m 1953 shop block) is the
// facade kit's lap siding (family 3, seed 0.749: layer 4) in parcel finish 0xc79083 through the air's palette, and its
// north face is in shade at 09:30. Its satin boards (roughness 0.556) mirror what lies down the street at a low angle:
// the open sky in the sky light, where the street photo had buildings. The model: three r186's IBL for that view (the
// DFG table three ships, the prefiltered map as a GGX lobe around three's reflect vector), plus the kept hemisphere.
const SIDING = [0.461, 0.335, 0.306]; // linear albedo: 0xc79083 -> mix(c, grey, 0.35) * 0.84 (city-air fcAirWall)
const DFG = (() => {
  const t = getDFGLUT(), d = t.image.data, n = t.image.width;
  // texture2D( dfgLUT, vec2( roughness, dotNV ) ): bilinear, clamped, half floats (scale, bias)
  return (rough, nv) => {
    const x = Math.min(n - 1, Math.max(0, rough * n - 0.5)), y = Math.min(n - 1, Math.max(0, nv * n - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const at = (i, j, c) => T.DataUtils.fromHalfFloat(d[(j * n + i) * 2 + c]);
    return [0, 1].map((c) => (at(x0, y0, c) * (1 - fx) + at(x1, y0, c) * fx) * (1 - fy) + (at(x0, y1, c) * (1 - fx) + at(x1, y1, c) * fx) * fy);
  };
})();

function sidingView() {
  const map = skyMap('clear', '09:30'), { s, gain } = map, p = skyLightParams(s, 'clear');
  const w = weatherLook(lookSettings('high'), 'clear'), env = gain * DAY_ENV * w.env;
  const dirs = [], NE = 48, NA = 96;
  for (let i = 0; i < NE; i++) {
    const e = -Math.PI / 2 + (i + 0.5) * Math.PI / NE;
    for (let j = 0; j < NA; j++) {
      const a = (j + 0.5) * 2 * Math.PI / NA, d = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
      dirs.push({ d, L: sc(skyLight(s, d, 1, p), env), dw: Math.cos(e) });
    }
  }
  const lobe = (R, weight) => { let c = [0, 0, 0], t = 0; for (const { d, L, dw } of dirs) { const k = weight(dot(d, R)) * dw; if (k > 0) { c = add(c, sc(L, k)); t += k; } } return sc(c, 1 / t); };
  const n = unit([-0.105, 0, -0.994]), eye = [-1997.9, 6, -1403.2];
  // the kept hemisphere on a wall (budget: ny = 0), and the map's diffuse light around the wall's normal
  const keep = 1 - (w.skyCut ?? 0), sky = sc(s.hemiSky, w.hemi / Math.PI), ground = sc(s.hemiGround, w.hemi / Math.PI);
  const hemi = add(sc(mix(sky, sc(ground, lum(sky) / lum(ground)), CITY_SHARE), keep * 0.5), sc(ground, 0.5));
  const E = lobe(n, (c) => Math.max(c, 0));
  /** The wall's radiance `along` m east of the eye, `up` m above its base (3.4 m), for a board roughness. */
  function shade(along, up, rough) {
    const P = [eye[0] + along, 3.4 + up, -1394.9 - 0.108 * (along - 0.3)], v = unit(P.map((x, i) => eye[i] - x));
    const nv = Math.max(dot(n, v), 1e-3), a2 = rough ** 4;
    const R = unit(mix(add(sc(n, 2 * dot(n, v)), sc(v, -1)), n, a2)); // getIBLRadiance: mix( reflect, normal, r^4 )
    const Ls = lobe(R, (c) => (c > 0 ? a2 / (Math.PI * (((1 + c) / 2) * (a2 - 1) + 1) ** 2) * c : 0));
    const [fa, fb] = DFG(rough, nv), FssEss = 0.04 * fa + fb, Ems = 1 - fa - fb, Favg = 0.04 + 0.96 * 0.047619;
    const FmsEms = FssEss * Favg / (1 - Ems * Favg) * Ems;
    const sheen = add(sc(Ls, FssEss), sc(E, FmsEms));
    const diffuse = add(sc(E.map((x, i) => x * SIDING[i]), 1 - FssEss - FmsEms), hemi.map((x, i) => x * SIDING[i]));
    return { total: add(diffuse, sheen), sheen, diffuse };
  }
  return { s, w, n, shade };
}

test('jefferson siding at 09:30: its satin boards mirrored the open low sky and read mauve; the building\'s paint roughness keeps them salmon', () => {
  const hue = ([r, g, b]) => {
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    const h = 60 * (mx === r ? (g - b) / d : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    return h < 0 ? h + 360 : h;
  };
  const kit = JSON.parse(readFileSync(new URL('../../public/textures/facades/facade-kit.json', import.meta.url), 'utf8'));
  assert.equal(kit.layers[SIDING_LAYER].name, 'siding-lap');
  const { s, n, shade } = sidingView();
  assert.ok(dot(n, s.sunDir) < 0, 'the north front is in shade at 09:30');
  assert.ok(hue(SIDING) > 5 && hue(SIDING) < 20, 'the paint is salmon');
  // the view's wall: 15 to 60 m down the street, ground floor to roof; the boards' roughness spread (p10, mean, p90)
  const wasHue = [], nowHue = [];
  for (const along of [15, 30, 60]) for (const up of [1, 5, 9, 13]) for (const r of [0.5, 0.556, 0.63]) {
    const was = shade(along, up, r), now = shade(along, up, kitRoughness(r, SIDING_LAYER)), at = `${along} m, ${up} m up, r ${r}`;
    wasHue.push(hue(was.total)); nowHue.push(hue(now.total));
    // with the satin boards the sheen was up to a third of the wall's light; with the paint's roughness about a tenth
    assert.ok(lum(now.sheen) / lum(now.total) < 0.14, `${at}: sheen ${(lum(now.sheen) / lum(now.total)).toFixed(3)}`);
    // pink-red, as main showed it (346 degrees there), not mauve: blue stays near green, and it reads as its fill does
    assert.ok(hue(now.total) >= 330 && now.total[2] < now.total[1] * 1.18, `${at}: hue ${hue(now.total).toFixed(1)} (${now.total.map((v) => v.toFixed(4))})`);
    assert.ok(Math.abs(hue(now.total) - hue(now.diffuse)) < 16, `${at}: ${hue(now.diffuse).toFixed(1)} -> ${hue(now.total).toFixed(1)}`);
    // no light added; the sheen it loses is at most about a fifth of the wall (the farthest, most grazing boards)
    const k = lum(now.total) / lum(was.total);
    assert.ok(k <= 1 + 1e-9 && k > 0.78, `${at}: ${k.toFixed(3)}`);
  }
  // before: mauve up the front and down the street (the capture's 330 to 290 degrees); after: one hue, floor to roof
  const spread = (h) => Math.max(...h) - Math.min(...h);
  assert.ok(Math.min(...wasHue) < 315 && spread(wasHue) > 30, `satin: ${Math.min(...wasHue).toFixed(0)}..${Math.max(...wasHue).toFixed(0)}`);
  assert.ok(spread(nowHue) < 10, `paint: ${Math.min(...nowHue).toFixed(0)}..${Math.max(...nowHue).toFixed(0)}`);
});

test('jefferson siding: a sunlit front keeps its colour and brightness with the paint\'s roughness (no recolour)', () => {
  const { s, w, shade } = sidingView();
  const sun = sc(s.sunLight, w.sun), L = unit(s.sunDir), f = flat(L[0], L[2]), n = [f[0], 0, f[1]];
  // three r186 RE_Direct_Physical: GGX (Schlick F, correlated Smith V) and Lambert x (1 - F)
  const direct = (v, rough) => {
    const a = rough * rough, a2 = a * a, h = unit(add(v, L));
    const nl = Math.max(dot(n, L), 0), nv = Math.max(dot(n, v), 1e-3), nh = Math.max(dot(n, h), 0), vh = Math.max(dot(v, h), 0);
    const F = 0.04 + 0.96 * (1 - vh) ** 5;
    const V = 0.5 / (nl * Math.sqrt(a2 + (1 - a2) * nv * nv) + nv * Math.sqrt(a2 + (1 - a2) * nl * nl) + 1e-6);
    const D = a2 / (Math.PI * (nh * nh * (a2 - 1) + 1) ** 2);
    return add(sc(sun, nl * F * V * D), SIDING.map((x, i) => sun[i] * nl * x / Math.PI * (1 - F)));
  };
  for (const turn of [0, 0.6, 1.1]) {
    const v = unit([n[0] * Math.cos(turn) - n[2] * Math.sin(turn), 0.15, n[2] * Math.cos(turn) + n[0] * Math.sin(turn)]);
    for (const r of [0.5, 0.556, 0.63]) {
      // (the shaded north front's fill stands in for this front's: the sun is ten times it)
      const was = add(direct(v, r), shade(30, 5, r).total), now = add(direct(v, kitRoughness(r, SIDING_LAYER)), shade(30, 5, kitRoughness(r, SIDING_LAYER)).total);
      assert.ok(Math.abs(lum(now) / lum(was) - 1) < 0.03, `view ${turn} rad, r ${r}: ${lum(was).toFixed(4)} -> ${lum(now).toFixed(4)}`);
      const h = (c) => Math.atan2(Math.sqrt(3) * (c[1] - c[2]), 2 * c[0] - c[1] - c[2]) * 180 / Math.PI;
      assert.ok(Math.abs(h(now) - h(was)) < 2.5, `view ${turn} rad, r ${r}: hue ${h(was).toFixed(1)} -> ${h(now).toFixed(1)}`);
    }
  }
});
