// LC_ALL=C node --test waterfront/look/golden-light.spec-node.mjs
// The direct and fill light of the morning and dusk weathers: the sun and hemisphere of art/presets.js times the
// weather multipliers of look/settings.js, checked against a clear-sky model.
//  - The sun's colour is sunlight after its path through the air at the preset's elevation: Rayleigh and aerosol
//    scattering and ozone, over the Kasten-Young air mass, seen by the CIE 1931 observer. A low sun is warmer.
//  - A wall facing the low sun gets 4 to 8 times as much light from the sun as from the sky and the street around
//    it (the hemisphere light plus the street reflection map that main.js lays on the scene): the golden-hour key
//    to fill, so the sunlit side glows and the shaded side reads as shade without going black.
//  - The fill is cooler than the key (shade blue, sunlit stone warm) and the light from below is a warm bounce.
// The clear afternoon is the owner's reference and stays as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRESETS } from '../art/presets.js';
import { hexToLinear, acesFilmic } from '../art/tonemap.js';
import { lookSettings, weatherLook, LOOK_LEVELS } from './settings.js';

const RAD = Math.PI / 180;
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const scale = (c, k) => c.map((v) => v * k);
const add = (a, b) => a.map((v, i) => v + b[i]);

// ------------------------------------------------------------------ colour temperature
/** Correlated colour temperature (kelvin) of a linear sRGB colour (McCamy 1992). */
export function cct([r, g, b]) {
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const s = X + Y + Z, x = X / s, y = Y / s, n = (x - 0.3320) / (0.1858 - y);
  return 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
}

// ------------------------------------------------------------------ sunlight through clear air
// CIE 1931 colour matching functions, the multi-lobe fit of Wyman, Sloan and Shirley (2013).
const lobe = (x, m, s1, s2) => { const t = (x - m) / (x < m ? s1 : s2); return Math.exp(-0.5 * t * t); };
const cmf = (nm) => [
  1.056 * lobe(nm, 599.8, 37.9, 31.0) + 0.362 * lobe(nm, 442.0, 16.0, 26.7) - 0.065 * lobe(nm, 501.1, 20.4, 26.2),
  0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1),
  1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8)];
const planck = (nm, T) => { const l = nm * 1e-9; return 1 / (l ** 5 * (Math.exp(1.4388e-2 / (l * T)) - 1)); };
const xyzToLinear = ([X, Y, Z]) => [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.2040 * Y + 1.0570 * Z];
/** Relative optical air mass at `el` degrees up (Kasten and Young 1989). */
export const airMass = (el) => 1 / (Math.sin(el * RAD) + 0.50572 * (el + 6.07995) ** -1.6364);
/** The same for the ozone layer, 22 km up. */
const ozoneMass = (el) => { const c = Math.sin(el * RAD); return (1 + 22 / 6370) / Math.sqrt(c * c + 44 / 6370); };

/**
 * Sunlight at elevation `el` (degrees) through a clear atmosphere: linear sRGB relative to the sun above the air
 * (so a white sun is [1, 1, 1]) and its luminance share `Y`. `aerosol`: Angstrom turbidity (optical depth at 1 um;
 * about 0.05 for clean ocean air, 0.1 for a hazy coastal day).
 */
export function sunlightThroughAir(el, { aerosol = 0.07 } = {}) {
  const m = airMass(el), mo = ozoneMass(el), xyz = [0, 0, 0], top = [0, 0, 0];
  for (let nm = 380; nm <= 780; nm += 2) {
    const um = nm / 1000;
    const rayleigh = 0.008569 * um ** -4 * (1 + 0.0113 * um ** -2 + 0.00013 * um ** -4);
    const haze = aerosol * um ** -1.3, ozone = 0.042 * Math.exp(-(((um - 0.603) / 0.085) ** 2));  // Chappuis band, 300 DU
    const e = planck(nm, 5778), t = Math.exp(-m * (rayleigh + haze) - mo * ozone), c = cmf(nm);
    for (let k = 0; k < 3; k++) { xyz[k] += e * t * c[k]; top[k] += e * c[k]; }
  }
  const rgb = xyzToLinear(xyz), white = xyzToLinear(top);
  return { rgb: rgb.map((v, i) => Math.max(0, v / white[i])), Y: xyz[1] / top[1] };
}

// ------------------------------------------------------------------ the street reflection map's fill
// main.js lays assets/urban_street_01_512.hdr on the scene (scene.environment) at environmentIntensity 0.34 for
// every weather but night, and look/index.js multiplies that by the weather's `env`. A diffuse surface gets the
// map's cosine-weighted mean radiance around its normal: measured from the file (the test below checks it).
const STREET_MAP = Object.freeze({ intensity: 0.34, up: [1.193, 1.312, 1.616], side: [0.362, 0.389, 0.459], down: [0.086, 0.074, 0.071] });

/** Radiance (white Lambert surface) of a wall facing the sun, a wall in shade, the ground in sun and in shade, an underside. */
// (env-balance 2026-12-15: this street map is Low's environment; Medium and up light the scene with the sky light, whose
// budget look/sky-fill.spec-node.mjs checks, the same 4 to 8 at dusk included)
export function golden(id, settings = lookSettings('low')) {
  const p = PRESETS[id], w = weatherLook(settings, id), el = p.sun.elevation * RAD;
  const sun = scale(hexToLinear(p.sun.color), p.sun.intensity * w.sun);
  const sky = scale(hexToLinear(p.hemi.sky), p.hemi.intensity * w.hemi), ground = scale(hexToLinear(p.hemi.ground), p.hemi.intensity * w.hemi);
  const env = STREET_MAP.intensity * w.env;
  // three.js: a hemisphere light gives irradiance mix(ground, sky, 0.5 + 0.5 n.y), a Lambert surface returns it / pi
  const hemi = (ny) => scale(add(scale(sky, 0.5 + 0.5 * ny), scale(ground, 0.5 - 0.5 * ny)), 1 / Math.PI);
  const shadeWall = add(hemi(0), scale(STREET_MAP.side, env)), shadeGround = add(hemi(1), scale(STREET_MAP.up, env));
  const keyWall = scale(sun, Math.cos(el) / Math.PI), keyGround = scale(sun, Math.sin(el) / Math.PI);
  return {
    sun, sky, ground, keyWall, shadeWall, shadeGround, hemiWall: hemi(0),
    litWall: add(keyWall, shadeWall), litGround: add(keyGround, shadeGround),
    underside: add(hemi(-1), scale(STREET_MAP.down, env)),
  };
}

// ------------------------------------------------------------------ tests
test('the clear-sky model: a lower sun is warmer and dimmer; the clear afternoon sun is the 36 degree sun', () => {
  let last = Infinity, lastY = Infinity;
  for (const el of [60, 36, 17, 8, 4, 2.4]) {
    const s = sunlightThroughAir(el), k = cct(s.rgb);
    assert.ok(k < last && s.Y < lastY, `${el} degrees: ${Math.round(k)} K`);
    last = k; lastY = s.Y;
  }
  assert.ok(Math.abs(cct(sunlightThroughAir(36).rgb) - 5300) < 200, 'about 5300 K at 36 degrees');
  assert.ok(Math.abs(cct(sunlightThroughAir(2.4).rgb) - 2150) < 200, 'about 2150 K at 2.4 degrees');
  assert.ok(Math.abs(airMass(90) - 1) < 0.001 && Math.abs(airMass(0) - 37.9) < 0.2, 'air mass 1 overhead, about 38 at the horizon');
});

test('each daylight sun has the colour of sunlight at its elevation', () => {
  // the band between clean ocean air and a hazy coastal day, with room for the art (the sky is not a model)
  for (const id of ['clear', 'morning', 'dusk']) {
    const { elevation, color } = PRESETS[id].sun;
    const hazy = cct(sunlightThroughAir(elevation, { aerosol: 0.1 }).rgb), clean = cct(sunlightThroughAir(elevation, { aerosol: 0.05 }).rgb);
    const k = cct(hexToLinear(color));
    assert.ok(k >= hazy * 0.9 && k <= clean * 1.12, `${id} sun ${color}: ${Math.round(k)} K, air ${Math.round(hazy)} to ${Math.round(clean)} K`);
  }
  const k = (id) => cct(hexToLinear(PRESETS[id].sun.color));
  assert.ok(k('dusk') < k('morning') && k('morning') < k('clear'), 'the lower the sun, the warmer');
  // and the dimmer (the eye adapts, so far less than the air's own 30-fold drop from 36 to 2.4 degrees)
  const y = (id) => lum(golden(id).sun);
  assert.ok(y('dusk') < y('morning') && y('morning') < y('clear'), 'the lower the sun, the dimmer');
});

test('golden hour: a sunlit wall gets 4 to 8 times the light of a shaded one, on every level with the street map', () => {
  for (const level of LOOK_LEVELS.filter((l) => l === 'low')) {
    for (const id of ['morning', 'dusk']) {
      const g = golden(id, lookSettings(level));
      const ratio = lum(g.keyWall) / lum(g.shadeWall);
      assert.ok(ratio >= 4 && ratio <= 8, `${level} ${id}: sun to fill ${ratio.toFixed(2)}`);
      // the shade stays readable: a white wall in shade is not black
      assert.ok(lum(g.shadeWall) > 0.12, `${level} ${id}: shade ${lum(g.shadeWall).toFixed(3)}`);
    }
  }
});

test('warm key, cool fill, warm bounce', () => {
  for (const id of ['morning', 'dusk']) {
    const g = golden(id);
    const key = cct(g.sun), fill = cct(g.shadeWall), sky = cct(g.sky), bounce = cct(g.ground);
    assert.ok(fill > key + 4000, `${id}: shade ${Math.round(fill)} K against sun ${Math.round(key)} K`);
    assert.ok(cct(g.litWall) < fill - 3000, `${id}: a sunlit wall reads warmer than a shaded one`);
    assert.ok(sky > 10000, `${id}: the sky fill is blue (${Math.round(sky)} K)`);
    assert.ok(bounce < 5500 && lum(g.ground) < lum(g.sky), `${id}: the light from below is a dimmer warm bounce`);
  }
});

test('the sunlit side does not burn out under the tone curve', () => {
  // a white (0.8) wall in full sun keeps every channel below the top of three's ACES curve, and is no brighter
  // than the clear afternoon's sunlit ground (the brightest daylight surface)
  const display = (c) => acesFilmic(scale(c, 0.8));
  const clear = lum(display(golden('clear').litGround));
  for (const id of ['morning', 'dusk']) {
    const shown = display(golden(id).litWall);
    assert.ok(Math.max(...shown) < 0.95, `${id}: ${shown.map((v) => v.toFixed(2))}`);
    assert.ok(lum(shown) < clear, `${id}: ${lum(shown).toFixed(3)} against ${clear.toFixed(3)}`);
  }
});

test('the clear afternoon and the other weathers keep their light', () => {
  assert.deepEqual(PRESETS.clear.sun, { azimuth: 232, elevation: 36, color: '#fff1df', intensity: 3.4, disc: 60, radius: 0.32 });
  assert.deepEqual(PRESETS.clear.hemi, { sky: '#b4c8e6', ground: '#8c7b66', intensity: 1.6 });
  const w = lookSettings('low').weather;
  assert.deepEqual(w.clear, { sun: 1.03, hemi: 0.93, env: 0.94, haze: 1.2 });
  // same fields, so the atmosphere, the low sky and their uniforms are unchanged
  for (const id of ['morning', 'dusk']) {
    assert.deepEqual(Object.keys(PRESETS[id].sun).sort(), Object.keys(PRESETS.clear.sun).sort());
    assert.deepEqual(Object.keys(PRESETS[id].hemi).sort(), ['ground', 'intensity', 'sky']);
    assert.equal(PRESETS[id].sun.azimuth, { morning: 82, dusk: 296 }[id], 'the sun stays where it was');
    assert.equal(PRESETS[id].sun.elevation, { morning: 17, dusk: 2.4 }[id]);
  }
});

test('the street reflection map constants match the shipped file', () => {
  // cosine-weighted mean radiance of the equirect RGBE file, every 2nd texel: up, and the mean of 8 horizontal normals
  const buf = readFileSync(new URL('../assets/urban_street_01_512.hdr', import.meta.url));
  let pos = 0;
  const line = () => { let s = ''; while (buf[pos] !== 10) s += String.fromCharCode(buf[pos++]); pos++; return s; };
  while (line() !== '');
  const [, H, W] = line().match(/-Y (\d+) \+X (\d+)/).map(Number);
  const data = new Float32Array(W * H * 3), scan = new Uint8Array(W * 4);
  for (let y = 0; y < H; y++) {
    if (buf[pos] === 2 && buf[pos + 1] === 2) {
      pos += 4;
      for (let c = 0; c < 4; c++) for (let x = 0; x < W;) {
        let n = buf[pos++];
        if (n > 128) { n -= 128; const v = buf[pos++]; while (n--) scan[4 * x++ + c] = v; } else while (n--) scan[4 * x++ + c] = buf[pos++];
      }
    } else for (let i = 0; i < W * 4; i++) scan[i] = buf[pos++];
    for (let x = 0; x < W; x++) {
      const e = scan[4 * x + 3], f = e ? 2 ** (e - 136) : 0;
      for (let c = 0; c < 3; c++) data[(y * W + x) * 3 + c] = scan[4 * x + c] * f;
    }
  }
  const mean = (n) => {
    const out = [0, 0, 0]; let wsum = 0;
    for (let y = 0; y < H; y += 2) {
      const th = (y + 0.5) / H * Math.PI, st = Math.sin(th), dy = Math.cos(th);
      for (let x = 0; x < W; x += 2) {
        const ph = (x + 0.5) / W * 2 * Math.PI, c = st * Math.cos(ph) * n[0] + dy * n[1] + st * Math.sin(ph) * n[2];
        if (c <= 0) continue;
        wsum += c * st;
        for (let k = 0; k < 3; k++) out[k] += data[(y * W + x) * 3 + k] * c * st;
      }
    }
    return out.map((v) => v / wsum);
  };
  const up = mean([0, 1, 0]);
  let side = [0, 0, 0];
  for (let a = 0; a < 8; a++) side = add(side, scale(mean([Math.cos(a * Math.PI / 4), 0, Math.sin(a * Math.PI / 4)]), 1 / 8));
  assert.ok(Math.abs(lum(up) / lum(STREET_MAP.up) - 1) < 0.03, `up ${lum(up).toFixed(3)}`);
  assert.ok(Math.abs(lum(side) / lum(STREET_MAP.side) - 1) < 0.03, `side ${lum(side).toFixed(3)}`);
});
