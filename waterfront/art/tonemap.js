// ACES Filmic exactly as three.js r186 applies it (tonemapping_pars_fragment.glsl.js), on the CPU.
//
// Why: three.js mixes fog in display space, after tone mapping. To make the sky's horizon, the
// water's far edge and the scene fog agree, the atmosphere computes the fog colour on the CPU with
// the same curve the GPU uses. The inverse lets a preset say "this should look #1d3466 on screen"
// and get the scene radiance that produces it at the recommended exposure.

// Row-major copies of three's column-major GLSL matrices.
const IN = [0.59719, 0.35458, 0.04823, 0.07600, 0.90834, 0.01566, 0.02840, 0.13383, 0.83777];
const OUT = [1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602];

function mul(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ];
}

const IN_INV = invert3(IN);
const OUT_INV = invert3(OUT);

const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);

// Positive root of fit(v) = y.
function fitInverse(y) {
  const a = 1 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, c = -(0.000090537 + 0.238081 * y);
  if (a <= 1e-6) return 64;
  return Math.max(0, (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a));
}

/** Scene-linear RGB -> display-linear RGB (0..1), ACES Filmic as three.js r186 applies it. */
export function acesFilmic(rgb, exposure = 1) {
  const k = exposure / 0.6;
  const v = mul(IN, [rgb[0] * k, rgb[1] * k, rgb[2] * k]).map(fit);
  return mul(OUT, v).map((x) => Math.min(1, Math.max(0, x)));
}

/** Display-linear RGB -> the scene-linear RGB that ACES maps to it (clamped, hue kept closely). */
export function acesFilmicInverse(rgb, exposure = 1) {
  const y = mul(OUT_INV, rgb).map((x) => Math.min(0.985, Math.max(0, x)));
  const s = mul(IN_INV, y.map(fitInverse));
  const k = 0.6 / exposure;
  return s.map((x) => Math.max(0, x * k));
}

export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToSrgb(hex) {
  const n = typeof hex === 'number' ? hex : parseInt(String(hex).replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** "#rrggbb" as it should appear on screen -> scene-linear radiance at the given exposure. */
export function displayHexToScene(hex, exposure = 1) {
  return acesFilmicInverse(hexToSrgb(hex).map(srgbToLinear), exposure);
}

/** "#rrggbb" -> linear RGB (for albedos and light colours, which are not tone-mapped targets). */
export function hexToLinear(hex) {
  return hexToSrgb(hex).map(srgbToLinear);
}
