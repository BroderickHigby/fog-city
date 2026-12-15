// Pure rules of the cinema finish (no three.js), shared by look/cinema.js and its node spec.
// The shaders do the same sums per pixel; these give the per-frame numbers that drive them (and the per-pixel
// bloom sums, so the spec can check them).

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The film curve of the picture (three's ACES filmic fit, RRTAndODTFit, without its colour matrices) and its exact
// inverse. The picture reaching the cinema passes is already through this curve (display-referred, clipped at 1), so
// bloom takes it back to scene light first: a lamp head at display white is 25.7, a lit stone wall at display 0.93
// only 2.5, where on the display scale they were 1.0 and 0.93. Units: the curve's input, scene light x exposure / 0.6.
const A = 0.0245786, B = 0.000090537, C = 0.983729, D = 0.4329510, E = 0.238081;
/** The film curve: scene light (curve units, >= 0) to display-linear light. */
export function acesFit(v) {
  const x = Math.max(0, v);
  return (x * (x + A) - B) / (x * (C * x + D) + E);
}
/** Its inverse: display-linear light (0..1, clamped) to scene light. Finite everywhere: 25.7 at display white. */
export function acesFitInverse(y) {
  const t = clamp(Number(y) || 0, 0, 1);
  const a = 1 - t * C, b = A - t * D, c = -(B + t * E);   // a >= 0.016, c < 0: the root is real and positive
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

/**
 * Bloom numbers for a night level n (0 day .. 1 night) and a fog flag: { threshold, knee, intensity, cap, karis }.
 * Threshold, knee and cap are scene light in film-curve units (acesFit): the bloom takes only light the display
 * clipped or nearly clipped (lamp heads, clock faces, sun glints), not a bright wall.
 */
export function bloomFor(bloom, night, fog = false) {
  const n0 = clamp(Number(night) || 0, 0, 1);
  const n = n0 * n0;   // dusk (about 0.85) stays nearer the day end: a bright sky is not a lamp
  const mix = (k) => bloom.day[k] + (bloom.night[k] - bloom.day[k]) * n;
  const boost = fog ? (bloom.fogBoost ?? 1) : 1;
  return { threshold: mix('threshold'), knee: mix('knee'), intensity: mix('intensity') * boost, cap: bloom.cap ?? 12, karis: bloom.karis ?? 1 };
}

/**
 * The bloom's light from one pixel (the prefilter's sum per tap): its display-linear max channel (0..1) back to scene
 * light, capped (a clipped area is not brighter than a lamp), less a soft-kneed threshold. b: bloomFor's numbers.
 */
export function bloomLight(b, displayLinear) {
  const v = Math.min(acesFitInverse(displayLinear), b.cap);
  let rq = clamp(v - b.threshold + b.knee, 0, 2 * b.knee);
  rq = (rq * rq) / (4 * b.knee + 1e-4);
  return Math.max(rq, v - b.threshold);
}

/**
 * The Karis average of the first downsample: five boxes of four taps (centre box half the weight), each weighted by
 * 1 / (1 + karis x its light), so a lone hot pixel (a glint on a car that comes and goes frame to frame) cannot flash
 * a halo, while an even lamp keeps its light. boxes: five light values, centre first.
 */
export function karisAverage(boxes, karis = 1) {
  const share = [0.5, 0.125, 0.125, 0.125, 0.125];
  let sum = 0, wsum = 0;
  boxes.forEach((l, i) => { const w = share[i] / (1 + karis * Math.max(0, l)); sum += l * w; wsum += w; });
  return sum / wsum;
}

/** Depth-of-field share for a camera this many metres above the ground: 1 at street level, 0 high up. */
export function dofShare(dof, heightAboveGround) {
  return 1 - smoothstep(dof.lowFrom, dof.lowTo, Number(heightAboveGround) || 0);
}

/**
 * The lens of a frame: a 24 mm-high film frame, the focal length that gives the camera's vertical fov, the set
 * f-number. `share` (dofShare) fades the blur out for high cameras. Returns the numbers the shader uses.
 */
export function lensFor(dof, fovDeg, pictureHeight = 1080, share = 1) {
  const focal = 12 / Math.tan(((Number(fovDeg) || 50) * Math.PI) / 360);
  return { focal, fNumber: dof.fNumber, pxPerMm: (pictureHeight / 24) * share, maxPx: dof.maxPx * (pictureHeight / 1080) };
}

/** Circle of confusion in pixels for a point at distance d (m) with focus f (m): the shader's sum. */
export function cocPx(dof, d, f, { fov = 50, height = 1080, share = 1 } = {}) {
  const L = lensFor(dof, fov, height, share);
  const k = (L.focal * L.focal) / (L.fNumber * Math.max(f * 1000 - L.focal, 1));
  return Math.min((k * Math.abs(d - f)) / Math.max(d, 1e-3) * L.pxPerMm, L.maxPx);
}

/**
 * How much of one frame's screen motion to smear: a fixed shutter (half of a 60 fps frame) whatever the
 * real frame time, so a slow frame does not smear more. 0 after a pause (a frame gap over 1 s; a jump cut is caught per pixel in the shader).
 */
export function shutterScale(motion, dtSeconds) {
  const dt = Number(dtSeconds) || 0;
  if (dt <= 0 || dt > 1) return 0;
  return motion.strength * Math.min(1, (0.5 / 60) / dt);
}

/** Sun-shaft strength for a weather id and the sun's place on screen (ndc x, y; facing: sun ahead of the camera). */
export function shaftStrength(shafts, weather, { x, y, facing, sunUp }) {
  const base = shafts[weather] ?? shafts.clear ?? 0;
  if (!base || !facing || !(sunUp > -0.02)) return 0;
  const off = Math.max(Math.abs(x), Math.abs(y));
  return base * (1 - smoothstep(1.0, 1.6, off)) * smoothstep(-0.02, 0.06, sunUp);
}
