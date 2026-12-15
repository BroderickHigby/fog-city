// Camera-centred sky: gradient, sun and glow, three cloud layers, and a display-space band that
// melts the horizon into the scene fog colour. The same GLSL lights the water's reflections, the
// distant hills' aerial perspective and the environment map, so every part agrees.
//
// The dome is drawn at the far plane (z = w, as three.js draws its own background), after every
// opaque object, so early depth rejection skips the pixels the city already covers.
import * as T from 'three';
import { STARLIGHT } from './starlight.js';

// How the sun lights the sky (fcSkyBase; the CPU mirror skyRadiance uses the same numbers).
//   aureole, core  Henyey-Greenstein k = (1 - g)^2 / 2g of the glow round the sun (uGlow.y) and the
//                  core round the disc (uGlow.z): g about 0.86 and 0.975, half strength 7 and 1 degree out
//   broad          the same for the whole sky's forward scattering (g 0.7, close to the CIE clear sky's
//                  exp(-3 gamma)); broadGain scales the preset's aureole strength into it, broadHaze is the
//                  optical depth that dims it for a low sun: exp(-broadHaze / sin(sun elevation))
//   liftPower      the glow's tint high in the sky is the sun tint to this power (less air, less reddening),
//                  reached liftTop (sin elevation) above the horizon; the horizon keeps the preset's tint
//   liftAir        (dusk-horizon 2026-12-15) the air mass of the view path that reddens the horizon glow. Looking up
//                  shortens only that path; the sunlight crosses its own air mass m (Kasten-Young) whatever the
//                  view, so the power is m / (m + liftAir): a high sun (m 1.7) keeps liftPower, a setting one
//                  (m 17 at 2.4 degrees) about 0.8, and its glow stays amber above the horizon (glowLiftPower)
export const SKY_GLOW = Object.freeze({ aureole: 0.012, core: 0.0003, broad: 0.064, broadGain: 5, broadHaze: 0.3, liftPower: 0.3, liftTop: 0.25, liftAir: 4 });
/** A number as a GLSL float literal. */
const glf = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

export const SKY_PARS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunTint;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;    // horizon away from the sun
uniform vec3 uHorizonSun; // horizon under the sun
uniform vec3 uHaze;       // ~4 degrees up, away from the sun (dusk: the pink anti-twilight)
uniform vec3 uHazeSun;    // ~4 degrees up, toward the sun (dusk: pale gold)
uniform vec4 uSkyShape;   // warm power, haze stop sin(elev), mid stop sin(elev), starlight
uniform vec4 uGlow;       // wide, mid, tight glow; sun disc radiance
uniform vec2 uSunCos;     // cos(outer radius), cos(inner radius)
uniform vec2 uBand;       // sin(elevation) where the fog band starts and ends
uniform vec3 uSkyQ[6];    // the six stops above in OkLab's cube-root LMS (setSkyGradient), horizon to zenith
uniform vec4 uSkyMie;     // rgb: glow tint high in the sky (less reddened); w: broad forward-scatter gain
uniform vec4 uLow;       // cover, altitude m, softness, opacity
uniform vec3 uLowLit;
uniform vec3 uLowShade;
uniform vec4 uHigh;       // cover, altitude m, softness, opacity
uniform vec3 uHighLit;
uniform vec3 uHighShade;
uniform vec2 uHighDir;    // unit wind direction of the high layer (streak axis)
uniform vec4 uBank;       // amount, height sin(elev), centre azimuth rad, half width rad
uniform vec4 uBankColor;  // rgb, rim light
uniform vec4 uWindLow;    // wrapped offsets (m): banks xy, detail zw
uniform vec4 uWindHigh;   // wrapped offsets (tile units): high xy; bank drift z
uniform sampler2D tCloud;
`;

// Cloud shape constants, shared by the GLSL below and its CPU mirror (lowCloudDepth, for the specs).
// The means are those of the noise texture's channels (art/noise.js), so each added term is zero-mean
// and a preset's cover keeps meaning the share of sky covered.
export const LOW_CLOUD = Object.freeze({
  mid: 0.8, midMean: 0.402,     // the bank tile's own 2 km billows (B) and 1 km wisps (A): cells within a bank
  erode: 1.8, puffMean: 0.395,  // 400 m billows, 800 m lumps, 200 m wisps that wear the margins into puffs
  add: 0.5,                     // share of that detail that may add to a bank (the rest only cuts into it)
  fine: 0.25, billowMean: 0.339, // the 1600 m tile's billows, overhead
  bias: -0.11,                  // keeps every preset's cover where it was with the old field
  opacity: 2.2,                 // Beer: opacity per softness unit of depth
  maxAdd: 0.71,                 // the most erosion and fine wear can add: 1.8 * 0.605 * 0.5 + 0.25 * 0.661
});
export const HIGH_CLOUD = Object.freeze({ fibre: 0.25, wispMean: 0.497, opacity: 1.4 });
// Low banks' light (fcLowClouds and its CPU mirror lowCloudColor). Each shadow term is weighted by the
// part's thickness, 1 - exp(-thickness * depth^2): darkening needs real thickness. A bank turns opaque by
// depth 1 (Beer, LOW_CLOUD.opacity), but its margins and wisps are worn thin in every direction, so they
// take almost no shadow; half thick at depth 2, a core (depth 4 and up) gets the full shading.
// shadowCap: the most cloud toward the sun, in multiples of the part's own depth; sun, column: diffusion
// through the cloud toward the sun and through the column above the base; octave: multiple scattering,
// each further order this much weaker and seeing this share of the optical depth (lowCloudDiffusion);
// airSat: the share of the air's saturation in a thin part's shaded colour.
export const LOW_LIGHT = Object.freeze({ thickness: 0.173, shadowCap: 1.5, sun: 4, column: 2, octave: 0.5, airSat: 0.5 });

/**
 * The share of the light that reaches a part of a low bank through diffusion depth `od` (fcLowClouds'
 * `light` before the view's side): three scattering orders, each LOW_LIGHT.octave weaker and seeing that
 * share of the depth (Wrenninge 2013; Hillaire 2016), normalised to 1 at od 0.
 */
export function lowCloudDiffusion(od) {
  const o = LOW_LIGHT.octave;
  return (1 / (1 + od) + o / (1 + o * od) + (o * o) / (1 + o * o * od)) / (1 + o + o * o);
}

/** CPU mirror of the low banks' depth in softness units (0 at the margin). a, b, fine: RGBA 0..1 of the three fetches. */
export function lowCloudDepth(a, b, fine, cover, softness, overhead = 1) {
  const C = LOW_CLOUD;
  const bank = 0.5 + (a[0] * 0.6 + a[1] * 0.4 - 0.5) * 3 + (a[2] * 0.6 + a[3] * 0.4 - C.midMean) * C.mid + C.bias - (1 - cover);
  const x = b[2] * 0.55 + b[1] * 0.3 + b[3] * 0.15 - C.puffMean;
  const wear = C.erode * (x < 0 ? x : x * C.add) + (fine[2] - C.billowMean) * C.fine * overhead;
  return Math.max(bank + wear, 0) / Math.max(softness, 0.02);
}

/**
 * CPU mirror of fcLowClouds' colour (linear RGB, before alpha). s: a resolved preset (atmosphere.js
 * resolvePreset); d: unit view direction; depth: lowCloudDepth; toSun: the tap toward the sun in softness
 * units (depth * 0.5 where there is none); dist: metres to the cloud (0: no distance fade).
 */
export function lowCloudColor(s, d, depth, toSun, dist = 0) {
  const L = LOW_LIGHT, sy = Math.max(s.sunDir[1], 0);
  const thick = 1 - Math.exp(-L.thickness * depth * depth);
  const shadow = Math.min(toSun, depth * L.shadowCap) * thick;
  const l0 = lowCloudDiffusion(L.sun * shadow + L.column * depth * thick * sy);
  const [fx, fz] = flat(d[0], d[2]), [sx, sz] = flat(s.sunDir[0], s.sunDir[2]);
  const facing = 0.5 - 0.5 * Math.min(1, Math.max(-1, fx * sx + fz * sz)), sides = (1 - smooth(0.06, 0.4, d[1])) * thick;
  const a = l0 * (1 + (0.7 + 0.3 * facing - 1) * sides), light = a + (Math.sqrt(l0) - a) * facing * sides;
  const h = Math.hypot(d[0], 0.02, d[2]);
  const air = skyRadiance(s, [d[0] / h, 0.02 / h, d[2] / h]);
  const al = 0.2126 * air[0] + 0.7152 * air[1] + 0.0722 * air[2];
  const p = Math.min(1, Math.max(1e-4, light)) ** 1.4;
  const mu = Math.max(d[0] * s.sunDir[0] + d[1] * s.sunDir[1] + d[2] * s.sunDir[2], 0);
  const lining = s.glowMid * 1.2 * mu ** 5 * Math.exp(-1.5 * depth), fade = (1 - Math.exp(-dist / 34000)) * 0.9;
  return air.map((c, i) => {
    const amb = al + (c - al) * L.airSat, shade = amb + (s.lowShade[i] - amb) * thick;
    const col = shade + (s.lowLit[i] - shade) * p + s.sunTint[i] * lining;
    return col + (c - col) * fade;
  });
}

// The gradient's colour helpers, on their own (the Low dome, low-sky.js, bakes skyRadiance into a table instead).
export const SKY_OKLAB = /* glsl */ `// OkLab's cube-root LMS (uSkyQ) back to linear RGB. The stops blend in OkLab, a perceptual space,
// so a blend from peach to blue passes through pale gold and grey instead of mauve.
vec3 fcSkyRgb(vec3 q) {
  return max(mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147,
    0.2309699292, -0.3413193965, 1.7076147010) * (q * q * q), 0.0);
}

// Monotone (Fritsch-Carlson) tangent from the secants on either side of a stop: the curve never
// overshoots a stop, so no ring brighter or darker than its neighbours.
vec3 fcSkySlope(vec3 a, vec3 b) {
  vec3 m = 0.5 * (a + b) * step(0.0, a * b);
  return sign(m) * min(abs(m), 3.0 * min(abs(a), abs(b)));
}`;

export const SKY_FUNCS = /* glsl */ `
vec2 fcFlat(vec2 v) { float l = length(v); return l > 1e-4 ? v / l : vec2(0.0, -1.0); }

${SKY_OKLAB}

// Henyey-Greenstein phase normalised to 1 toward the sun, om = 1 - cos(angle to the sun),
// k = (1 - g)^2 / 2g: a bright core with a long tail, where pow(mu, n) is a blob that stops short.
float fcLobe(float k, float om) { float x = k / (k + om); return x * sqrt(x); }

// Four stops up the sky: horizon, haze (about 4 degrees), mid (about 19 degrees), zenith. The two
// low stops change with azimuth from the side away from the sun to the side facing it. A plain
// two-stop blend from peach to blue passes through mauve; real dusk goes through pale gold.
vec3 fcSkyBase(vec3 d) {
  float y = max(d.y, 0.0);
  // clamp: a dot of unit vectors can land a hair outside [-1, 1], and pow() of a negative is NaN
  float cosAz = clamp(dot(fcFlat(d.xz), fcFlat(uSunDir.xz)), -1.0, 1.0);
  float side = 0.5 + 0.5 * cosAz;
  vec3 q0 = mix(uSkyQ[0], uSkyQ[1], pow(side, uSkyShape.x));
  vec3 q1 = mix(uSkyQ[2], uSkyQ[3], pow(side, uSkyShape.x * 1.4));
  // a monotone cubic in sqrt(elevation) through the four stops: no kink at a stop, so no Mach band
  float t = sqrt(y), t1 = max(sqrt(uSkyShape.y), 1e-3), t2 = sqrt(uSkyShape.z);
  float h1 = max(t2 - t1, 1e-3), h2 = max(1.0 - t2, 1e-3);
  vec3 s0 = (q1 - q0) / t1, s1 = (uSkyQ[4] - q1) / h1, s2 = (uSkyQ[5] - uSkyQ[4]) / h2;
  vec3 m1 = fcSkySlope(s0, s1), m2 = fcSkySlope(s1, s2);
  vec3 a = q0, b = q1, ma = s0, mb = m1;
  float t0 = 0.0, h = t1;
  if (t >= t2) { a = uSkyQ[4]; b = uSkyQ[5]; ma = m2; mb = s2; t0 = t2; h = h2; }
  else if (t >= t1) { a = q1; b = uSkyQ[4]; ma = m1; mb = m2; t0 = t1; h = h1; }
  float u = clamp((t - t0) / h, 0.0, 1.0), u2 = u * u, u3 = u2 * u;
  vec3 col = fcSkyRgb((2.0 * u3 - 3.0 * u2 + 1.0) * a + (3.0 * u2 - 2.0 * u3) * b + h * ((u3 - 2.0 * u2 + u) * ma + (u3 - u2) * mb));
  float mu = dot(d, uSunDir), om = max(1.0 - mu, 0.0), mp = max(mu, 0.0);
  // Forward scattering lights the whole sky harder toward the sun (the shape of the CIE clear-sky
  // indicatrix): the same air, so the sky keeps its own hue. Strong for a high sun, gone at sunset.
  col *= 1.0 + uSkyMie.w * fcLobe(${glf(SKY_GLOW.broad)}, om) / (1.0 + y);
  // Haze glow along the sun's horizon, the aureole and the core around the disc, in the sun's
  // colour: reddened on the horizon, yellower higher up, where the light crossed less air.
  vec3 tint = mix(uSunTint, uSkyMie.rgb, smoothstep(0.0, ${glf(SKY_GLOW.liftTop)}, y));
  col += tint * (uGlow.x * mp * mp * mp * exp(-y * 9.0) + uGlow.y * fcLobe(${glf(SKY_GLOW.aureole)}, om) + uGlow.z * fcLobe(${glf(SKY_GLOW.core)}, om));
  return col;
}

// The colour of the air itself near the horizon in direction d: the horizon blend plus only the
// broad forward-scatter glow. Hills and far water fade toward this, not toward the sun's halo,
// so land against the sunset stays a dark silhouette instead of turning into a bright smear.
vec3 fcAir(vec3 d) {
  float cosAz = clamp(dot(fcFlat(d.xz), fcFlat(uSunDir.xz)), -1.0, 1.0);
  float side = 0.5 + 0.5 * cosAz;
  vec3 c = fcSkyRgb(mix(uSkyQ[0], uSkyQ[1], pow(side, uSkyShape.x)));
  float mu = dot(normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 1e-4, 0.0)), uSunDir);
  c *= 1.0 + uSkyMie.w * fcLobe(${glf(SKY_GLOW.broad)}, max(1.0 - mu, 0.0));
  return c + uSunTint * (uGlow.x * 0.5 * pow(max(mu, 0.0), 3.0));
}

// Low banks (stratocumulus, fair-weather cumulus) as a slab with depth. The bank field (8 km and 4 km
// cells, as before) carries its own 2 km billows and 1 km wisps, so a bank breaks into cells. 400 m
// billows erode the margins into rounded puffs: they cut into a bank more than they add to it, so no
// specks appear in clear sky. Opacity grows with depth (Beer), so a margin thins out instead of ending
// on a hard line. Light: one tap toward the sun reads how much cloud the sunlight crosses to reach this
// point (self-shadow: sunlit flanks, grey middles and bases; diffusion over three scattering orders),
// weighted by the part's own thickness, so margins and wisps stay white and keep at least the sky's
// brightness, and only thick cores go grey; thin cloud toward the sun glows
// (silver lining), and distance fades a bank into the horizon air. detail < 0: one fetch, for reflections.
float fcLowBank(vec4 a) {
  return (a.r * 0.6 + a.g * 0.4 - 0.5) * 3.0 + (a.b * 0.6 + a.a * 0.4 - ${glf(LOW_CLOUD.midMean)}) * ${glf(LOW_CLOUD.mid)} - ${glf(-LOW_CLOUD.bias)};
}
float fcLowErode(vec4 b) {
  float x = b.b * 0.55 + b.g * 0.3 + b.a * 0.15 - ${glf(LOW_CLOUD.puffMean)};
  return ${glf(LOW_CLOUD.erode)} * (x < 0.0 ? x : x * ${glf(LOW_CLOUD.add)});
}
vec4 fcLowClouds(vec3 d, float detail) {
  if (uLow.x <= 0.001 || d.y < 0.008) return vec4(0.0);
  float dist = uLow.y / d.y;
  vec2 p = d.xz * dist;
  float range = 1.0 - smoothstep(24000.0, 72000.0, dist);
  float k = max(detail, 0.0);
  vec4 a = texture2D(tCloud, (p + uWindLow.xy) * (1.0 / 32000.0));
  // fBm sums bunch around 0.5; the stretch in fcLowBank makes cover read as the share of sky covered
  float bank = 0.5 + fcLowBank(a) - (1.0 - uLow.x);
  // the most the detail below can add: where even that stays short of the edge, skip its fetches
  if (bank + ${glf(LOW_CLOUD.maxAdd)} * k <= 0.0) return vec4(0.0);
  float wear = 0.0;
  if (detail > 0.0) {
    wear = fcLowErode(texture2D(tCloud, (p + uWindLow.zw) * (1.0 / 6400.0))) * k;
    // overhead the banks are close: a finer scale (1600 m tile) keeps their margins billowy
    float overhead = smoothstep(0.15, 0.45, d.y) * k;
    if (overhead > 0.0) wear += (texture2D(tCloud, (p + uWindLow.zw) * (1.0 / 1600.0)).b - ${glf(LOW_CLOUD.billowMean)}) * ${glf(LOW_CLOUD.fine)} * overhead;
  }
  float soft = max(uLow.z, 0.02);
  float depth = max(bank + wear, 0.0) / soft;
  float alpha = (1.0 - exp(-${glf(LOW_CLOUD.opacity)} * depth)) * uLow.w * range;
  if (alpha <= 0.002) return vec4(0.0);
  vec2 sunFlat = fcFlat(uSunDir.xz);
  // self-shadow: the bank a shadow length toward the sun (a cloud's depth over tan(elevation))
  float sunEl = max(uSunDir.y, 0.03);
  float toSun = depth * 0.5;
  if (detail >= 0.0) {
    float reach = clamp(400.0 * sqrt(max(1.0 - sunEl * sunEl, 0.0)) / sunEl, 150.0, 1500.0);
    vec4 s = texture2D(tCloud, (p + sunFlat * reach + uWindLow.xy) * (1.0 / 32000.0));
    toSun = max(0.5 + fcLowBank(s) - (1.0 - uLow.x) + wear * 0.5, 0.0) / soft;
  }
  // Optical depth drives the shading. thick: 0 at a wisp, toward 1 in a bank's core, with the square of
  // depth: darkening needs real thickness (half at depth 2; the margins are opaque by depth 1 but worn thin
  // in every direction). A thin part holds little cloud toward the sun too (the wear that thinned it thins
  // the sun's path; a wisp worn from a bank is not in the whole bank's shadow): the shadow is at most
  // ${glf(LOW_LIGHT.shadowCap)} times its own depth and fades with its thickness, so margins and wisps stay sunlit and white, and
  // only thick middles and bases go grey.
  float thick = 1.0 - exp(-${glf(LOW_LIGHT.thickness)} * depth * depth);
  float shadow = min(toSun, depth * ${glf(LOW_LIGHT.shadowCap)}) * thick;
  // light through the cloud toward the sun and, with the sun high, through the column above the base
  // we see from below. Diffusion, not Beer, over three scattering orders (each ${glf(LOW_LIGHT.octave)} as strong, seeing
  // ${glf(LOW_LIGHT.octave)} of the depth: Wrenninge 2013, Hillaire 2016): light scattered many times fills a middle.
  float od = ${glf(LOW_LIGHT.sun)} * shadow + ${glf(LOW_LIGHT.column)} * depth * thick * max(uSunDir.y, 0.0);
  float light = (1.0 / (1.0 + od) + ${glf(LOW_LIGHT.octave)} / (1.0 + ${glf(LOW_LIGHT.octave)} * od) + ${glf(LOW_LIGHT.octave ** 2)} / (1.0 + ${glf(LOW_LIGHT.octave ** 2)} * od)) / ${glf(1 + LOW_LIGHT.octave + LOW_LIGHT.octave ** 2)};
  // low in the sky we see a thick cloud's sides: with the sun behind us the side facing us is the sunlit
  // one, with the sun behind the clouds it is the shaded one. A thin part has no shaded side (thick).
  float facing = 0.5 - 0.5 * clamp(dot(fcFlat(d.xz), sunFlat), -1.0, 1.0);
  float sides = (1.0 - smoothstep(0.06, 0.4, d.y)) * thick;
  light = mix(light * mix(1.0, mix(0.7, 1.0, facing), sides), sqrt(light), facing * sides);
  // the shaded side: the preset's shade in a thick core; a thin part out of the sun is still lit by the
  // sky around it and by light scattered many times inside it, so it keeps the brightness of the air
  // (the horizon sky in this azimuth, at ${glf(LOW_LIGHT.airSat)} of its saturation: the dome and the ground light it too)
  vec3 air = fcSkyBase(normalize(vec3(d.x, 0.02, d.z)));
  vec3 amb = mix(vec3(dot(air, vec3(0.2126, 0.7152, 0.0722))), air, ${glf(LOW_LIGHT.airSat)});
  vec3 col = mix(mix(amb, uLowShade, thick), uLowLit, pow(clamp(light, 0.0001, 1.0), 1.4));
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunTint * (uGlow.y * 1.2 * pow(mu, 5.0) * exp(-1.5 * depth));
  col = mix(col, air, (1.0 - exp(-dist * (1.0 / 34000.0))) * 0.9);
  return vec4(col, alpha);
}

// High streaks (cirrus, altocumulus), stretched along the upper wind. Fibres from the finest channel
// of the detail fetch; opacity grows with thickness (Beer) instead of rising to a flat plateau; thick
// patches shade their own undersides.
vec4 fcHighClouds(vec3 d) {
  if (uHigh.x <= 0.001 || d.y < 0.02) return vec4(0.0);
  float dist = uHigh.y / d.y;
  vec2 p = d.xz * dist;
  vec2 q = vec2(dot(p, uHighDir), dot(p, vec2(-uHighDir.y, uHighDir.x)) * 2.2) * (1.0 / 52000.0) + uWindHigh.xy;
  vec4 a = texture2D(tCloud, q);
  vec4 b = texture2D(tCloud, q * 3.0 + vec2(0.37, 0.11));
  float dens = 0.5 + (a.r * 0.42 + a.g * 0.38 + b.g * 0.2 - 0.5) * 2.6 + (b.a - ${glf(HIGH_CLOUD.wispMean)}) * ${glf(HIGH_CLOUD.fibre)};
  float depth = max(dens - (1.0 - uHigh.x), 0.0) / max(uHigh.z, 0.02);
  float alpha = (1.0 - exp(-${glf(HIGH_CLOUD.opacity)} * depth)) * uHigh.w * (1.0 - smoothstep(50000.0, 170000.0, dist));
  if (alpha <= 0.002) return vec4(0.0);
  float side = clamp(0.5 + 0.5 * dot(fcFlat(d.xz), fcFlat(uSunDir.xz)), 0.0, 1.0);
  vec3 col = mix(uHighShade, uHighLit, pow(side, 1.6) * mix(1.0, 0.6, clamp(depth * 0.5, 0.0, 1.0)));
  float mu = max(dot(d, uSunDir), 0.0);
  col += uSunTint * (uGlow.y * 0.25 * pow(mu, 6.0) * exp(-0.7 * depth));
  col = mix(col, fcSkyBase(normalize(vec3(d.x, 0.03, d.z))), smoothstep(22000.0, 130000.0, dist) * 0.7);
  return vec4(col, alpha);
}

// The marine layer waiting on the horizon outside the Gate: a lumpy band in one compass sector.
vec4 fcBank(vec3 d) {
  if (uBank.x <= 0.001) return vec4(0.0);
  float az = atan(d.x, -d.z);
  float dAz = abs(mod(az - uBank.z + PI, 2.0 * PI) - PI);
  float sector = 1.0 - smoothstep(uBank.w * 0.45, uBank.w, dAz);
  if (sector <= 0.0) return vec4(0.0);
  float u = az / (2.0 * PI);
  // A low wall of fog: long gentle swells along the horizon, soft rounded tops, no spikes.
  float n1 = textureLod(tCloud, vec2(u * 4.0 + uWindHigh.z, 0.29), 0.0).r;
  float n2 = textureLod(tCloud, vec2(u * 13.0 - uWindHigh.z * 2.0, 0.71), 0.0).g;
  float top = uBank.y * sector * (0.35 + 0.9 * n1 + 0.22 * (n2 - 0.5));
  if (top <= 0.0005) return vec4(0.0);
  float h = d.y / top;   // 0 at the waterline, 1 at the top of the bank
  float alpha = (1.0 - smoothstep(0.35, 1.0, h)) * uBank.x;
  // the inside of the bank: faint vertical billows drifting with it
  float n3 = textureLod(tCloud, vec2(u * 29.0 + uWindHigh.z * 3.0, clamp(h, 0.0, 1.0) * 0.18 + 0.4), 0.0).b;
  float rimBand = smoothstep(0.3, 1.0, h);
  float mu = max(dot(d, uSunDir), 0.0);
  vec3 col = uBankColor.rgb * (0.88 + 0.16 * n3 + 0.12 * clamp(h, 0.0, 1.0));
  col += uSunTint * (uBankColor.a * (uGlow.x * 0.7 * pow(mu, 6.0) + uGlow.y * 0.3 * pow(mu, 30.0)) * rimBand);
  return vec4(col, alpha);
}
`;

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
#ifdef FC_REVERSED_DEPTH
  p.z = 0.0;
#else
  p.z = p.w;
#endif
  gl_Position = p;
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
${SKY_PARS}
uniform vec3 fogColor;
uniform vec3 uEnvGround;
varying vec3 vDir;
${SKY_FUNCS}
${STARLIGHT}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = fcSkyBase(d);
#ifndef FC_ENV
  if (uSkyShape.w > 0.0) col += fcStars(d) * uSkyShape.w;
  // the disc: a rim antialiased over one pixel (fwidth of a smooth value, outside any branch) and
  // limb darkening, stronger in blue, so the edge is dimmer and warmer than the centre
  float om = max(1.0 - dot(d, uSunDir), 0.0), omR = max(1.0 - uSunCos.x, 1e-7);
  float disc = clamp((omR - om) / max(fwidth(om), 1e-9) + 0.5, 0.0, 1.0) * smoothstep(-0.004, 0.012, d.y);
  vec3 limb = 1.0 - vec3(0.5, 0.6, 0.75) * (1.0 - sqrt(max(1.0 - om / omR, 0.0)));
  col += uSunTint * limb * (uGlow.w * disc);
#endif
  vec4 hi = fcHighClouds(d);
  col = mix(col, hi.rgb, hi.a);
  vec4 lo = fcLowClouds(d, 1.0);
  col = mix(col, lo.rgb, lo.a);
  vec4 bk = fcBank(d);
  col = mix(col, bk.rgb, bk.a);
#ifdef FC_ENV
  col = mix(col, uEnvGround, 1.0 - smoothstep(-0.22, 0.0, d.y));
#endif
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
#ifndef FC_ENV
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - smoothstep(uBand.x, uBand.y, d.y));
  // triangular dither of one 8-bit step (interleaved-gradient noise and its transpose, uncorrelated):
  // the slow gradients reach the 8-bit picture without bands. (three's dithering: half a step, uniform.)
  vec2 px = gl_FragCoord.xy;
  float n = fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))))
    + fract(52.9829189 * fract(dot(px.yx, vec2(0.06711056, 0.00583715)))) - 1.0;
  gl_FragColor.rgb += n * (1.0 / 255.0);
#endif
}
`;

/** Shared uniform objects: every atmosphere material holds these same {value} wrappers. */
export function createSkyUniforms(cloudTexture) {
  const v3 = () => ({ value: new T.Vector3() });
  return {
    uSunDir: { value: new T.Vector3(0, 1, 0) },
    uSunTint: v3(), uZenith: v3(), uMid: v3(), uHorizon: v3(), uHorizonSun: v3(), uHaze: v3(), uHazeSun: v3(),
    uSkyShape: { value: new T.Vector4() },
    uGlow: { value: new T.Vector4() }, uSunCos: { value: new T.Vector2(0.9999, 1) },
    uBand: { value: new T.Vector2(0, 0.02) },
    uSkyQ: { value: Array.from({ length: 6 }, () => new T.Vector3(0.5, 0.5, 0.5)) }, uSkyMie: { value: new T.Vector4(1, 1, 1, 0) },
    uLow: { value: new T.Vector4() }, uLowLit: v3(), uLowShade: v3(),
    uHigh: { value: new T.Vector4() }, uHighLit: v3(), uHighShade: v3(),
    uHighDir: { value: new T.Vector2(1, 0) },
    uBank: { value: new T.Vector4() }, uBankColor: { value: new T.Vector4() },
    uWindLow: { value: new T.Vector4() }, uWindHigh: { value: new T.Vector4() },
    uEnvGround: v3(),
    uSunLight: v3(), uHemiSky: v3(), uHemiGround: v3(),
    tCloud: { value: cloudTexture },
  };
}

/** Per-material fog uniforms; three.js fills them from scene.fog every frame. */
export function fogUniforms() {
  return T.UniformsUtils.clone(T.UniformsLib.fog);
}

export function createSkyMaterial(shared, { env = false, reversedDepth = false } = {}) {
  const defines = {};
  if (env) defines.FC_ENV = '';
  if (reversedDepth) defines.FC_REVERSED_DEPTH = '';
  return new T.ShaderMaterial({
    name: env ? 'fc-sky-env' : 'fc-sky',
    uniforms: { ...shared, ...fogUniforms() },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines,
    side: T.BackSide,
    depthWrite: false,
    depthTest: true,
    depthFunc: T.LessEqualDepth,
    fog: true,
    // dithering: the sky's own, in the shader (never in the environment, linear HDR: no 8-bit steps)
    dithering: false,
  });
}

export function createSkyMesh(material) {
  const mesh = new T.Mesh(new T.SphereGeometry(1, 32, 16), material);
  mesh.name = 'atmosphere-sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1002;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ---- CPU side: the stops in OkLab, and a mirror of fcSkyBase (the scene fog colour, specs) ----

const flat = (x, z) => { const l = Math.hypot(x, z); return l > 1e-4 ? [x / l, z / l] : [0, -1]; };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
// OkLab (Ottosson 2020) to its cube-root LMS stage; the last OkLab matrix is linear, so a blend here is a blend in OkLab
const LMS = [0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566, 0.0883024619, 0.2817188376, 0.6299787005];
const LMS_RGB = [4.0767416621, -3.3077115913, 0.2309699292, -1.2684380046, 2.6097574011, -0.3413193965, -0.0041960863, -0.7034186147, 1.7076147010];
const mul3 = (m, v) => [0, 3, 6].map((r) => m[r] * v[0] + m[r + 1] * v[1] + m[r + 2] * v[2]);

/** Linear RGB -> OkLab's cube-root LMS (the space uSkyQ holds). */
export const toSkyQ = (rgb) => mul3(LMS, rgb).map((v) => Math.cbrt(Math.max(v, 0)));
/** fcSkyRgb: cube-root LMS -> linear RGB. */
export const fromSkyQ = (q) => mul3(LMS_RGB, q.map((v) => v * v * v)).map((v) => Math.max(v, 0));
/** HG phase normalised to 1 toward the sun (fcLobe); om = 1 - cos(angle to the sun). */
export const skyLobe = (k, om) => { const x = k / (k + om); return x * Math.sqrt(x); };

/** Relative air mass toward a body sin(elevation) `y` up (Kasten-Young 1989; the horizon's 38 below it). */
export function airMass(y) {
  const e = Math.asin(Math.min(1, Math.max(0, y))) * (180 / Math.PI);
  return 1 / (Math.sin(e * (Math.PI / 180)) + 0.50572 * (e + 6.07995) ** -1.6364);
}
/**
 * The power that takes the glow's horizon tint to its tint high in the sky, for a sun sin(elevation) `y` up: the
 * share of the horizon glow's reddening that the sunlight's own path makes, m / (m + liftAir), never below liftPower.
 */
export function glowLiftPower(y) {
  const m = airMass(y);
  return Math.max(SKY_GLOW.liftPower, m / (m + SKY_GLOW.liftAir));
}

const gradients = new WeakMap();
/** The values setSkyGradient uploads for a resolved preset state: { q: six stops, mie: [r, g, b, gain] }. */
export function skyGradient(s) {
  let g = gradients.get(s);
  if (!g) {
    const q = [s.horizon, s.horizonSun, s.haze, s.hazeSun, s.mid, s.zenith].map(toSkyQ);
    const power = glowLiftPower(s.sunDir[1]);
    const lift = s.sunTint.map((v) => Math.max(v, 1e-4) ** power);
    const gain = s.glowMid * SKY_GLOW.broadGain * Math.exp(-SKY_GLOW.broadHaze / Math.max(s.sunDir[1], 0.02));
    g = { q, mie: [...lift, gain] };
    gradients.set(s, g);
  }
  return g;
}

/** Upload the sky's OkLab stops and scatter values for state `s` (atmosphere.js apply). */
export function setSkyGradient(U, s) {
  const g = skyGradient(s);
  g.q.forEach((q, i) => U.uSkyQ.value[i].fromArray(q));
  U.uSkyMie.value.fromArray(g.mie);
}

// fcSkySlope
const slope = (a, b) => a.map((x, i) => {
  const y = b[i], m = x * y >= 0 ? 0.5 * (x + y) : 0;
  return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.min(Math.abs(x), Math.abs(y)));
});
/** fcSkySlope on the CPU: the monotone tangent between two secants (vec3 as arrays). */
export const skySlope = slope;
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** fcSkyBase on the CPU: linear sky radiance (no clouds, no disc) in unit direction d = [x, y, z]. */
export function skyRadiance(s, d) {
  const { q, mie } = skyGradient(s);
  const y = Math.max(d[1], 0);
  const [fx, fz] = flat(d[0], d[2]), [sx, sz] = flat(s.sunDir[0], s.sunDir[2]);
  const side = 0.5 + 0.5 * Math.min(1, Math.max(-1, fx * sx + fz * sz));
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const q0 = lerp(q[0], q[1], side ** s.warmPow), q1 = lerp(q[2], q[3], side ** (s.warmPow * 1.4));
  const t = Math.sqrt(y), t1 = Math.max(Math.sqrt(s.hazeStop), 1e-3), t2 = Math.sqrt(s.midStop);
  const h1 = Math.max(t2 - t1, 1e-3), h2 = Math.max(1 - t2, 1e-3);
  const sec = (a, b, h) => a.map((v, i) => (b[i] - v) / h);
  const s0 = sec(q0, q1, t1), s1 = sec(q1, q[4], h1), s2 = sec(q[4], q[5], h2);
  const m1 = slope(s0, s1), m2 = slope(s1, s2);
  let [a, b, ma, mb, t0, h] = [q0, q1, s0, m1, 0, t1];
  if (t >= t2) [a, b, ma, mb, t0, h] = [q[4], q[5], m2, s2, t2, h2];
  else if (t >= t1) [a, b, ma, mb, t0, h] = [q1, q[4], m1, m2, t1, h1];
  const u = clamp01((t - t0) / h), u2 = u * u, u3 = u2 * u;
  const col = fromSkyQ(a.map((v, i) => (2 * u3 - 3 * u2 + 1) * v + (3 * u2 - 2 * u3) * b[i] + h * ((u3 - 2 * u2 + u) * ma[i] + (u3 - u2) * mb[i])));
  const mu = d[0] * s.sunDir[0] + d[1] * s.sunDir[1] + d[2] * s.sunDir[2], om = Math.max(1 - mu, 0), mp = Math.max(mu, 0);
  const lit = 1 + mie[3] * skyLobe(SKY_GLOW.broad, om) / (1 + y);
  const k = smooth(0, SKY_GLOW.liftTop, y);
  const glow = s.glowWide * mp ** 3 * Math.exp(-y * 9) + s.glowMid * skyLobe(SKY_GLOW.aureole, om) + s.glowTight * skyLobe(SKY_GLOW.core, om);
  return col.map((c, i) => c * lit + (s.sunTint[i] + (mie[i] - s.sunTint[i]) * k) * glow);
}

/** Linear sky radiance on the horizon at compass azimuth `az` (radians), bank included. */
export function horizonRadiance(s, az) {
  const out = skyRadiance(s, [Math.sin(az), 0, -Math.cos(az)]);
  // The marine layer covers the horizon in its sector; blend its average tone in.
  const dAz = Math.abs(((az - s.bankAz + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  const e0 = s.bankHalfWidth * 0.45, e1 = s.bankHalfWidth;
  const t = Math.min(1, Math.max(0, (dAz - e0) / Math.max(e1 - e0, 1e-4)));
  const sector = 1 - t * t * (3 - 2 * t);
  const k = s.bankAmount * sector * 0.85;
  for (let i = 0; i < 3; i++) out[i] += (s.bankColor[i] - out[i]) * k;
  return out;
}
