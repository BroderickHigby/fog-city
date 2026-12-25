// One look for every mown lawn that the city's open data maps (DataSF): Alta Plaza, Lafayette, Dolores and
// some 200 more. src/render/grass.ts builds the turf and asks this module for its color; blades.js grows its
// tufts in the same color. Before, those lawns were one smooth lime green.
//
// mownTone is the slow part, worked out per corner of the turf (about 10 m apart): broad patches of watered and
// drier grass. The shader adds what is smaller: patches of 6 m, straw, thin worn spots, tufts, blades and daisies.
import { LAWN_OLIVE_GLSL } from './lawn-olive.mjs';
import { groundNoise } from './park-noise.mjs';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Linear RGB: watered grass in a hollow, and the same lawn on a sunny, drier rise. lawnOlive takes both to olive. */
export const MOWN_DEEP = Object.freeze([0.05, 0.12, 0.028]), MOWN_DRY = Object.freeze([0.1, 0.168, 0.044]);

/** The lawn's color (linear) at (x, z), into out[at .. at + 2]. */
export function mownTone(x, z, out = [0, 0, 0], at = 0) {
  const wide = groundNoise((x * 0.8 - z * 0.6) / 47 + 3.7, (x * 0.6 + z * 0.8) / 47), mid = groundNoise(x / 31 + 9.1, z / 31);
  const t = smooth(0.18, 0.86, wide * 0.68 + mid * 0.32);
  for (let i = 0; i < 3; i++) out[at + i] = MOWN_DEEP[i] + (MOWN_DRY[i] - MOWN_DEEP[i]) * t;
  return out;
}

/** GLSL for grass.ts. lawnNoise is its own noise; fcTurfScan the scanned turf; lawnBladesMap the painted blades. */
export const MOWN_PARS = /* glsl */ `
${LAWN_OLIVE_GLSL}
vec3 mownLawn(vec3 tone, vec2 xz, vec3 toEye) {
  float pixel = max(length(dFdx(xz)), length(dFdy(xz)));
  float patchy = lawnNoise(xz * .17 + 5.);
  float grain = texture2D(fcTurfScan, xz * .87).b, clump = texture2D(fcTurfScan, mat2(.8,.6,-.6,.8) * xz * .093).b;
  float straw = smoothstep(.52, .86, patchy + (clump - .5) * .7);
  vec3 c = tone * (.84 + .32 * patchy);
  c = mix(c, vec3(.19, .18, .07), .3 * straw);
  // Thin grass over soil, in ragged spots of a hand or two.
  float worn = smoothstep(.6, .78, clump + (grain - .5) * .35) * smoothstep(.3, .62, 1. - patchy);
  c = mix(c, vec3(.135, .1, .058), .4 * worn);
  c *= 1. + (grain - .5) * .62 + (clump - .5) * .42;
  c *= 1. + lawnBlades(xz) * 1.1;
  c = lawnOlive(c, .2 + .45 * straw);
  // Low over the grass the eye meets the sunlit tips and not the shade between them.
  float low = 1. - clamp(toEye.y, 0., 1.);
  c *= 1. + .14 * low * low * low;
  // Daisies, in drifts, only where a flower head covers a pixel.
  if (pixel < .03) {
    vec2 cell = floor(xz * 3.1), f = fract(xz * 3.1) - .5;
    float h = lawnHash(cell);
    float drift = smoothstep(.6, .8, lawnNoise(xz * .11 + 31.));
    vec2 o = vec2(fract(h * 57.3), fract(h * 91.7)) * .7 - .35;
    float head = 1. - smoothstep(.035, .06, length(f - o));
    c = mix(c, vec3(.62, .62, .55), head * step(1. - .3 * drift, h) * (1. - smoothstep(.012, .03, pixel)));
  }
  return c;
}
`;
