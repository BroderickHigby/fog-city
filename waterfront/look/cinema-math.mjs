// Pure rules of the cinema finish (no three.js), shared by look/cinema.js and its node spec.
// The shaders do the same sums per pixel; these give the per-frame numbers that drive them.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Bloom numbers for a night level n (0 day .. 1 night) and a fog flag: { threshold, knee, intensity }. */
export function bloomFor(bloom, night, fog = false) {
  const n0 = clamp(Number(night) || 0, 0, 1);
  const n = n0 * n0;   // dusk (about 0.85) stays nearer the day end: a bright sky is not a lamp
  const mix = (k) => bloom.day[k] + (bloom.night[k] - bloom.day[k]) * n;
  const boost = fog ? (bloom.fogBoost ?? 1) : 1;
  return { threshold: mix('threshold'), knee: mix('knee'), intensity: mix('intensity') * boost };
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
