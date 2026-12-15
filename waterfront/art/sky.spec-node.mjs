// node --test waterfront/art/sky.spec-node.mjs
// The sky dome's gradient and sun light without a GPU: the CPU mirror (skyRadiance) of fcSkyBase, the
// OkLab stops it uploads, and invariants of the GLSL source (uniforms, constants, no derivatives in branches).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { PRESETS, WEATHER_IDS } from './presets.js';
import { resolvePreset } from '../atmosphere.js';
import { acesFilmic, linearToSrgb } from './tonemap.js';
import {
  SKY_PARS, SKY_FUNCS, SKY_GLOW, createSkyUniforms, createSkyMaterial, toSkyQ, fromSkyQ, skyGradient,
  setSkyGradient, skyRadiance, horizonRadiance, skyLobe,
} from './sky.js';

const RAD = Math.PI / 180;
const states = Object.fromEntries(WEATHER_IDS.map((id) => [id, resolvePreset(PRESETS[id])]));
// a unit direction at compass azimuth az (radians) and sin(elevation) y
const dir = (az, y) => { const c = Math.sqrt(1 - y * y); return [Math.sin(az) * c, y, -Math.cos(az) * c]; };
const sunAz = (s) => Math.atan2(s.sunDir[0], -s.sunDir[2]);
const display = (lin) => acesFilmic(lin, 1).map((v) => linearToSrgb(v) * 255);
// the gradient alone: no glow, no forward scattering
const bare = (s) => ({ ...s, glowWide: 0, glowMid: 0, glowTight: 0 });
const close = (a, b, tol, what) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= tol, `${what}: channel ${i} ${v} vs ${b[i]}`));

test('OkLab stops: the cube-root LMS round trip gives the preset colours back', () => {
  for (const [id, s] of Object.entries(states)) {
    for (const k of ['horizon', 'horizonSun', 'haze', 'hazeSun', 'mid', 'zenith']) close(fromSkyQ(toSkyQ(s[k])), s[k], 1e-6, `${id}.${k}`);
  }
});

test('the gradient passes through every authored stop, away from the sun and toward it', () => {
  for (const [id, s0] of Object.entries(states)) {
    const s = bare(s0), away = sunAz(s) + Math.PI, toward = sunAz(s);
    close(skyRadiance(s, dir(away, 0)), s.horizon, 1e-5, `${id} horizon`);
    close(skyRadiance(s, dir(toward, 0)), s.horizonSun, 1e-5, `${id} horizonSun`);
    close(skyRadiance(s, dir(away, s.hazeStop)), s.haze, 1e-5, `${id} haze`);
    close(skyRadiance(s, dir(toward, s.hazeStop)), s.hazeSun, 1e-5, `${id} hazeSun`);
    close(skyRadiance(s, dir(away, s.midStop)), s.mid, 1e-5, `${id} mid`);
    close(skyRadiance(s, [0, 1, 0]), s.zenith, 1e-5, `${id} zenith`);
  }
});

test('no kink at a stop (the piecewise-linear blend made a Mach band there) and no overshoot', () => {
  const tOf = (y) => Math.sqrt(y);
  for (const [id, s0] of Object.entries(states)) {
    const s = bare(s0);
    for (const az of [sunAz(s), sunAz(s) + Math.PI / 2, sunAz(s) + Math.PI]) {
      const q = (t) => toSkyQ(skyRadiance(s, dir(az, t * t)));
      for (const stop of [s.hazeStop, s.midStop]) {
        const t = tOf(stop), h = 2e-4;
        const below = q(t).map((v, i) => (v - q(t - h)[i]) / h), above = q(t + h).map((v, i) => (v - q(t)[i]) / h);
        below.forEach((d, i) => assert.ok(Math.abs(d - above[i]) < 0.02 + 0.05 * Math.abs(d), `${id} slope jumps at a stop: ${d} vs ${above[i]}`));
      }
      // every channel between two stops stays within the two stops' values
      const knots = [0, tOf(s.hazeStop), tOf(s.midStop), 1];
      for (let k = 0; k < 3; k++) {
        const a = q(knots[k]), b = q(knots[k + 1] - 1e-9);
        for (let j = 1; j < 20; j++) {
          const v = q(knots[k] + (knots[k + 1] - knots[k]) * (j / 20));
          v.forEach((x, i) => assert.ok(x >= Math.min(a[i], b[i]) - 1e-6 && x <= Math.max(a[i], b[i]) + 1e-6, `${id} overshoots in segment ${k}`));
        }
      }
    }
  }
});

test('dusk above the sun runs peach, pale gold, pale grey, blue: never mauve', () => {
  // OkLab of a display colour: hue and chroma as the eye reads them on screen
  const oklab = (rgb) => {
    const [r, g, b] = rgb.map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
  };
  const s = states.dusk, az = sunAz(s);
  for (let el = 3; el <= 30; el += 1) {
    const rgb = display(skyRadiance(s, dir(az, Math.sin(el * RAD)))), [a, b] = oklab(rgb);
    const hue = Math.atan2(b, a) / RAD, chroma = Math.hypot(a, b);
    // mauve and pink hues (OkLab -55 to 20 degrees; violet is -33) may only be a near-grey there
    // (the old RGB blend reached 199,164,179: chroma 0.046)
    if (hue > -55 && hue < 20) assert.ok(chroma < 0.025, `${el} degrees: ${rgb.map(Math.round)} chroma ${chroma.toFixed(3)}`);
  }
});

test('the horizon colour the scene fog follows is the sky at elevation 0', () => {
  for (const [id, s] of Object.entries(states)) {
    for (let a = 0; a < 360; a += 15) {
      const az = a * RAD;
      const dAz = Math.abs(((az - s.bankAz + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (s.bankAmount > 0 && dAz < s.bankHalfWidth) continue;   // the marine layer blends in there
      close(horizonRadiance(s, az), skyRadiance(s, dir(az, 0)), 1e-9, `${id} at ${a}`);
    }
  }
});

test('forward scattering: a high sun brightens its side of the sky in its own hue; a setting sun does not', () => {
  assert.ok(skyGradient(states.dusk).mie[3] < 0.01, 'none at sunset');
  assert.ok(skyGradient(states['blue-hour']).mie[3] < 1e-4, 'none below the horizon');
  assert.ok(skyGradient(states.night).mie[3] < 0.02, 'no wide glow round the moon');
  const s = states.clear, g = skyGradient(s).mie[3];
  assert.ok(g > 1, `clear gain ${g}`);
  // same elevation, 20 and 90 degrees of azimuth from the sun (the sun is 36 degrees up in the base preset)
  const y = Math.sin(36 * RAD), side = dir(sunAz(s) + 20 * RAD, y), far = dir(sunAz(s) + 90 * RAD, y);
  const base = skyRadiance(bare(s), side), lit = skyRadiance({ ...bare(s), glowMid: s.glowMid }, side);
  // with only the broad term on (glowMid's own aureole adds a tint on top) the ratio near the sun beats the one at 90 degrees
  const gain = (d) => skyRadiance({ ...bare(s), glowMid: s.glowMid }, d)[2] / skyRadiance(bare(s), d)[2];
  assert.ok(lit[2] > base[2] * 1.2, `brighter toward the sun: ${lit[2]} vs ${base[2]}`);
  assert.ok(gain(side) > gain(far) * 1.1, 'the gain falls off away from the sun');
  // the broad lobe itself is 1 at the sun and halves well within the sky
  assert.equal(skyLobe(SKY_GLOW.broad, 0), 1);
  assert.ok(skyLobe(SKY_GLOW.broad, 1 - Math.cos(30 * RAD)) < 0.5);
});

test('the glow is reddened on the horizon and yellower high in the sky', () => {
  const s = states.dusk, { mie } = skyGradient(s);
  assert.ok(mie[1] / mie[0] > s.sunTint[1] / s.sunTint[0] + 0.2, 'lifted tint has more green');
  assert.deepEqual(mie.slice(0, 3), s.sunTint.map((v) => Math.max(v, 1e-4) ** SKY_GLOW.liftPower));
});

test('setSkyGradient uploads six OkLab stops and the scatter values', () => {
  const U = createSkyUniforms(null);
  setSkyGradient(U, states.morning);
  const g = skyGradient(states.morning);
  assert.equal(U.uSkyQ.value.length, 6);
  U.uSkyQ.value.forEach((v, i) => close(v.toArray(), g.q[i], 1e-12, `stop ${i}`));
  close(U.uSkyMie.value.toArray(), g.mie, 1e-12, 'mie');
});

test('GLSL: every uniform SKY_PARS declares exists in the shared set, constants match, no derivatives in branches', () => {
  const U = createSkyUniforms(null);
  for (const [, name, n] of SKY_PARS.matchAll(/uniform\s+\w+\s+(\w+)(?:\[(\d+)\])?;/g)) {
    assert.ok(name in U, `${name} has no shared uniform (the pier windows, water and hills copy this set)`);
    if (n) assert.equal(U[name].value.length, Number(n), `${name} array length`);
  }
  assert.match(SKY_PARS, /uniform vec3 uSkyQ\[6\];/);
  assert.match(SKY_PARS, /uniform vec4 uSkyMie;/);
  for (const k of ['broad', 'aureole', 'core']) assert.ok(SKY_FUNCS.includes(`fcLobe(${SKY_GLOW[k]}`), `${k} constant in GLSL`);
  assert.ok(!/pow\(mu, (42|720)/.test(SKY_FUNCS), 'old Gaussian lobes are gone');
  const main = createSkyMaterial(U), env = createSkyMaterial(U, { env: true });
  assert.equal(main.dithering, false);
  assert.equal(env.dithering, false);
  const frag = main.fragmentShader, body = frag.slice(frag.indexOf('void main()'));
  assert.ok(!/\bdiscard\b/.test(frag) && !/\bfor\s*\(/.test(body), 'no discard, no loops in main');
  // fwidth only at main's own brace depth (derivatives are undefined in non-uniform control flow)
  const at = body.indexOf('fwidth('), before = body.slice(0, at);
  assert.equal((before.match(/{/g) || []).length - (before.match(/}/g) || []).length, 1);
  // the dither and the disc never reach the (linear HDR) environment map
  const ditherAt = body.indexOf('gl_FragColor.rgb += n'), envGuard = body.lastIndexOf('#ifndef FC_ENV', ditherAt);
  assert.ok(ditherAt > 0 && envGuard > 0 && !body.slice(envGuard, ditherAt).includes('#endif'));
  main.dispose(); env.dispose();
});

test('sky uniforms: the stops are plain numbers for every weather (no NaN into the shader)', () => {
  for (const [id, s] of Object.entries(states)) {
    const g = skyGradient(s);
    for (const x of [...g.q.flat(), ...g.mie]) assert.ok(Number.isFinite(x), `${id}: ${x}`);
    for (let a = 0; a < 360; a += 30) for (const e of [0, 2, 10, 45, 89]) {
      for (const x of skyRadiance(s, dir(a * RAD, Math.sin(e * RAD)))) assert.ok(Number.isFinite(x) && x >= 0, `${id} ${a}/${e}`);
    }
    // the sun's own direction (om = 0) too
    for (const x of skyRadiance(s, s.sunDir)) assert.ok(Number.isFinite(x));
  }
  assert.ok(T.REVISION);
});
