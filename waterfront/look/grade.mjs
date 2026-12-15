// The display finish of the shared look (Medium, High, Ultra, Cinematic): the sharpening, tone, colour and
// dither steps at the end of the composite pass (look/post.js), as plain maths here (tests, tools) and as the
// GLSL the pass includes, both from the same numbers.
//
//   node --test waterfront/look/grade.spec-node.mjs
//
// Where it sits. Every material is tone mapped by three (ACES Filmic, exposure 1.0) and written as sRGB into
// the look's 8-bit picture, exactly once (post.js: the picture counts as the screen); the fog and the sky are
// mixed in display colours there, and the sky presets are display colours put through the inverse of that
// curve (art/tonemap.js). So the finish works on a finished display picture, and leaves three things where
// they are: black, white, and the 18 % grey card, which ACES at exposure 1.0 puts at display 0.5. The
// exposure stays 1.0: the new curve keeps that anchor, so nothing needs rebalancing.
//
// What it does, in this order:
//   1 sharpen    contrast-adaptive (AMD CAS), as before, but an edge may overshoot the range of its own
//                neighbourhood by at most SHARPEN_OVERSHOOT: fine texture still sharpens, while a palm
//                frond or an overhead wire against the sky grows no bright or dark rim.
//   2 tone       contrast on the picture's brightness only; the colour is scaled with it (in linear light),
//                so hue and saturation stay as the materials and the sky presets made them. The old grade
//                raised the contrast of each channel separately, which also pushed every mid-tone colour
//                (sky, lawns, bay) further from grey. The brightness the curve reads is halfway between
//                the luminance (Rec. 709) and the brightest channel: a deep blue looks brighter than its
//                luminance says, and this keeps the presets' deep sky and bay as bright as the old grade
//                showed them (within about a tenth of a stop). Above mid grey the brightness
//                goes back through the film curve to scene light, gets the contrast there, and comes
//                forward through the same curve, scaled so white stays white: sunlit surfaces gain range
//                and roll off toward white on the film curve's own shoulder. Below mid grey the toe gets
//                TOE_SHARE of that contrast far down (shade as deep as the old grade made it, still ending
//                at black with detail), easing to the full contrast at the pivot: no kink.
//   3 roll-off   toward white, colours whose every channel is bright (a sunlit wall, a cloud, the haze
//                round the sun) lose some of their tint, as film does when all three layers near their
//                shoulder; a strong colour (a race marker, a taxi) keeps it, because its weakest channel
//                is far from the shoulder. A colour the contrast pushes past the display's range comes
//                back along the line to grey of its own brightness, which keeps its hue (a clipped
//                channel would turn orange into yellow); so does one a saturation above 1 pushes below 0.
//   4 saturation one multiplier, in linear light around the luminance (1: as rendered).
//   5 dither     +-1 code of fixed triangular noise before the canvas rounds to 8 bits (fading out over the
//                last two codes at black and at white), so the grade's own re-rounding adds no steps to a
//                slow gradient. Fixed per pixel: no flicker. Off when the pass writes to the cinema
//                passes (they add their own grain).
//
// Settings (look/settings.js): `sharpen` 0 (off) to 1; `grade` contrast (1 none), saturation (1 none),
// rolloff (0 none: the share of colour a highlight whose every channel is white loses), dither (codes of
// noise, 0 off). Contrast 1, saturation 1, rolloff 0 and dither 0 give the picture back unchanged.

/** Display 0.5: where three's ACES Filmic puts an 18 % grey card at exposure 1.0 (0.4985 exactly). */
export const PIVOT_DISPLAY = 0.5;
/** The pass's linear light: display value ^ 2.2 (the same pair as the occlusion step; an exact round trip). */
export const GAMMA = 2.2;
export const toLin = (c) => Math.max(c, 0) ** GAMMA;
export const toDisp = (c) => Math.max(c, 0) ** (1 / GAMMA);
export const PIVOT = PIVOT_DISPLAY ** GAMMA;
export const LUMA = Object.freeze([0.2126, 0.7152, 0.0722]);

// three r186's ACES fit on the grey axis (RRTAndODTFit in tonemapping_pars_fragment; art/tonemap.js has the
// full colour version). v is scene light / 0.6 at exposure 1.0.
const F = Object.freeze({ a: 0.0245786, b: 0.000090537, c: 0.983729, d: 0.432951, e: 0.238081 });
export const film = (v) => (v * (v + F.a) - F.b) / (v * (F.c * v + F.d) + F.e);
/** The positive v with film(v) = y, for y in 0..1 (1 - c*y stays above 0.016 there). */
export function filmInverse(y) {
  const a = 1 - F.c * y, b = F.a - F.d * y, c = F.b + F.e * y;
  return (-b + Math.sqrt(b * b + 4 * a * c)) / (2 * a);
}
/** Scene light (v) of the pivot: the contrast above mid grey turns around it. */
export const PIVOT_SCENE = filmInverse(PIVOT);

/** The share of the contrast the deep shade gets (contrast 1.2: toe 1.12, the old grade's). */
export const TOE_SHARE = 0.6;
/** Scene light (v) that the film curve takes to display white. */
export const FILM_WHITE = filmInverse(1);

/** The roll-off starts when a colour's weakest channel passes this linear value (display 0.66) and is whole at white. */
export const ROLLOFF_FROM = 0.4;
/** How far (display units, 2.5 codes) a sharpened pixel may pass the brightest or darkest of its neighbours. */
export const SHARPEN_OVERSHOOT = 0.01;
/** The strongest negative lobe of the sharpening (FSR's RCAS limit): keeps its divisor at 0.25 or more. */
export const SHARPEN_LOBE_LIMIT = 0.1875;

const clamp01 = (x) => Math.min(Math.max(x, 0), 1);
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Step 2 on a linear luminance y (0..1): the tone curve. contrast 1 gives y back. Above the pivot: the
 * contrast in scene light, scaled so white stays white; its slope at the pivot (about `contrast`, in log
 * terms) carries on below, easing down to the toe's 1 + (contrast - 1) * TOE_SHARE toward black.
 */
export function gradeTone(y, contrast = 1) {
  const x = clamp01(y);
  const up = (v) => film(PIVOT_SCENE * (v / PIVOT_SCENE) ** contrast) - PIVOT;
  const white = (1 - PIVOT) / Math.max(up(FILM_WHITE), 1e-3);
  if (x >= PIVOT) return clamp01(PIVOT + up(filmInverse(x)) * white);
  const slope = contrast * white, toe = 1 + (contrast - 1) * TOE_SHARE, r = Math.max(x, 1e-6) / PIVOT;
  return PIVOT * r ** toe * Math.exp((slope - toe) * (r - 1));
}

/** What the tone curve reads of a linear colour: halfway between its luminance and its brightest channel (greys: the value). */
export const brightness = (l) => 0.5 * (l[0] * LUMA[0] + l[1] * LUMA[1] + l[2] * LUMA[2]) + 0.5 * Math.max(l[0], l[1], l[2]);

/**
 * Steps 2 to 4 on a display colour [r, g, b] (0..1, the sRGB-like display values the picture holds).
 * Returns display values before the dither. `grade`: { contrast, saturation, rolloff }.
 */
export function gradeColor(rgb, grade = {}) {
  const contrast = grade.contrast ?? 1, saturation = grade.saturation ?? 1, rolloff = grade.rolloff ?? 0;
  let l = rgb.map(toLin);
  const n = brightness(l);
  const k = gradeTone(n, contrast) / Math.max(n, 1e-6);
  l = l.map((x) => x * k);
  const y2 = l[0] * LUMA[0] + l[1] * LUMA[1] + l[2] * LUMA[2];   // at most the toned brightness, so at most 1
  const lo = Math.min(l[0], l[1], l[2]);
  const keep = saturation * (1 - rolloff * smoothstep(ROLLOFF_FROM, 1, lo));
  l = l.map((x) => y2 + (x - y2) * keep);
  // past the display's range (above 1, or below 0 after a saturation above 1): back toward grey, hue kept
  const top = Math.max(l[0], l[1], l[2]), bot = Math.min(l[0], l[1], l[2]);
  let fit = 1;
  if (top > 1) fit = (1 - y2) / (top - y2);
  if (bot < 0) fit = Math.min(fit, y2 / (y2 - bot));
  l = l.map((x) => y2 + (x - y2) * fit);
  return l.map((x) => Math.min(toDisp(x), 1));
}

// Interleaved gradient noise (Jimenez 2014): even over any small neighbourhood, so its rounding pattern
// has no visible structure. Two taps a fixed step apart make the triangular distribution.
const fract = (x) => x - Math.floor(x);
export const ign = (x, y) => fract(52.9829189 * fract(0.06711056 * x + 0.00583715 * y));
export const DITHER_STEP = Object.freeze([47, 17]);
/** Step 5: the noise added to a display value v at pixel (x, y), in display units. `codes`: the settings' dither. */
export function ditherAt(x, y, v, codes = 1) {
  const n = ign(x, y) + ign(x + DITHER_STEP[0], y + DITHER_STEP[1]) - 1;   // -1..1, triangular
  return (n * codes * clamp01(Math.min(v, 1 - v) * 127.5)) / 255;
}

/**
 * Step 1 on one channel: centre c and its four neighbours (display values), amount 0..1 (the settings'
 * sharpen). Never leaves 0..1, nor the range of the five values by more than SHARPEN_OVERSHOOT.
 */
export function sharpenChannel(c, n, s, e, w, amount) {
  const mn = Math.min(c, n, s, e, w), mx = Math.max(c, n, s, e, w);
  const amp = Math.sqrt(clamp01(Math.min(mn, 1 - mx) / Math.max(mx, 1e-3)));
  const k = Math.max(-amp * (0.125 + 0.075 * amount) * amount * 1.6, -SHARPEN_LOBE_LIMIT);
  const r = (c + k * (n + s + e + w)) / (1 + 4 * k);
  return Math.min(Math.max(r, Math.max(mn - SHARPEN_OVERSHOOT, 0)), Math.min(mx + SHARPEN_OVERSHOOT, 1));
}

const f = (x) => { const s = String(+x.toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };

/**
 * GLSL for the composite pass: `vec3 lookSharpen(c, n, s, e, w, amount)` (step 1),
 * `vec3 lookGrade(vec3 c, vec3 g)` (steps 2 to 4; g = contrast, saturation, rolloff) and
 * `vec3 lookDither(vec3 c, vec2 px, float codes)` (step 5). No textures, no derivatives, no loops; every pow
 * has a non-negative base and every division a divisor of 0.016 or more.
 */
export const GRADE_GLSL = /* glsl */`
vec3 lookSharpen(vec3 c, vec3 n, vec3 s, vec3 e, vec3 w, float amount) {
  vec3 mn = min(c, min(min(n, s), min(e, w))), mx = max(c, max(max(n, s), max(e, w)));
  // contrast-adaptive: less sharpening where the neighbourhood already has strong contrast
  vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-3), 0.0, 1.0));
  vec3 k = max(-amp * mix(0.125, 0.2, amount) * amount * 1.6, vec3(-${f(SHARPEN_LOBE_LIMIT)}));
  vec3 r = (c + k * (n + s + e + w)) / (1.0 + 4.0 * k);
  // no rim: at most ${f(SHARPEN_OVERSHOOT)} past the neighbourhood's own range
  return clamp(r, max(mn - ${f(SHARPEN_OVERSHOOT)}, 0.0), min(mx + ${f(SHARPEN_OVERSHOOT)}, 1.0));
}
float lookFilm(float v) { return (v * (v + ${f(F.a)}) - ${f(F.b)}) / (v * (${f(F.c)} * v + ${f(F.d)}) + ${f(F.e)}); }
float lookTone(float y, float k) {
  y = clamp(y, 0.0, 1.0);
  // white stays white: the scale that takes the film curve's own white to 1 (1 at k = 1)
  float white = ${f(1 - PIVOT)} / max(lookFilm(${f(PIVOT_SCENE)} * pow(${f(FILM_WHITE / PIVOT_SCENE)}, k)) - ${f(PIVOT)}, 1e-3);
  if (y < ${f(PIVOT)}) {
    float toe = 1.0 + (k - 1.0) * ${f(TOE_SHARE)}, r = max(y, 1e-6) / ${f(PIVOT)};
    return ${f(PIVOT)} * pow(r, toe) * exp((k * white - toe) * (r - 1.0));
  }
  float a = 1.0 - ${f(F.c)} * y, b = ${f(F.a)} - ${f(F.d)} * y, c = ${f(F.b)} + ${f(F.e)} * y;
  float v = (-b + sqrt(b * b + 4.0 * a * c)) / (2.0 * a);
  return clamp(${f(PIVOT)} + (lookFilm(${f(PIVOT_SCENE)} * pow(v / ${f(PIVOT_SCENE)}, k)) - ${f(PIVOT)}) * white, 0.0, 1.0);
}
vec3 lookGrade(vec3 c, vec3 g) {
  vec3 l = pow(max(c, 0.0), vec3(${f(GAMMA)}));
  vec3 luma = vec3(${LUMA.map(f).join(', ')});
  float n = 0.5 * dot(l, luma) + 0.5 * max(l.r, max(l.g, l.b));
  l *= lookTone(n, g.x) / max(n, 1e-6);
  float y2 = dot(l, luma);
  float lo = min(l.r, min(l.g, l.b));
  l = y2 + (l - y2) * (g.y * (1.0 - g.z * smoothstep(${f(ROLLOFF_FROM)}, 1.0, lo)));
  float top = max(l.r, max(l.g, l.b)), bot = min(l.r, min(l.g, l.b)), fit = 1.0;
  if (top > 1.0) fit = (1.0 - y2) / (top - y2);
  if (bot < 0.0) fit = min(fit, y2 / (y2 - bot));
  l = y2 + (l - y2) * fit;
  return min(pow(max(l, 0.0), vec3(${f(1 / GAMMA)})), 1.0);
}
float lookIgn(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 lookDither(vec3 c, vec2 px, float codes) {
  float n = lookIgn(px) + lookIgn(px + vec2(${f(DITHER_STEP[0])}, ${f(DITHER_STEP[1])})) - 1.0;
  return c + n * codes * clamp(min(c, 1.0 - c) * 127.5, 0.0, 1.0) / 255.0;
}`;
