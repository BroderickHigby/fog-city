// How a moored boat moves on the harbor's sheltered water: a little heave with the passing swell,
// a slow roll and pitch, and a small yaw that its mooring lines allow. One pure function of the
// clock, mirrored exactly in the vertex shader (MOTION_GLSL), so the GPU animates every boat with
// no per-boat CPU work and tests can check the bounds here.
//
// Frequencies are whole cycles per PERIOD seconds, so the shader's clock can wrap at PERIOD with
// no jump. The swell term travels across the harbor (SWELL_DIR, SWELL_LENGTH): neighbouring boats
// rise one after another instead of in unison.

export const PERIOD = 600;
/** Whole cycles per PERIOD: heave (2), roll (2), pitch, yaw (2). */
export const CYCLES = Object.freeze({ heave: [110, 167], roll: [143, 251], pitch: 127, yaw: [23, 37] });
/** Amplitudes for a 9 m boat at wave strength 1: metres and radians. */
export const AMPLITUDE = Object.freeze({ heave: 0.045, roll: 0.028, pitch: 0.0105, yaw: 0.026 });
/** The swell comes in through the harbor mouths from the north-west. Unit (x, z). */
export const SWELL_DIR = Object.freeze([0.6, 0.8]);
export const SWELL_LENGTH = 38;
/** Smaller boats move more, within these bounds. */
export const SIZE_RANGE = Object.freeze([0.62, 1.4]);
/** The weather's wave strength (art/presets.js water.waves) maps to a gentle factor in this range. */
export const WAVE_RANGE = Object.freeze([0.55, 1.12]);

const W = (k) => (2 * Math.PI * k) / PERIOD;

/** Size factor for a hull length, metres. */
export function sizeFactor(length) {
  return Math.min(SIZE_RANGE[1], Math.max(SIZE_RANGE[0], 9 / Math.max(1, length)));
}
/** The motion factor for the atmosphere's wave strength. */
export function waveFactor(waves) {
  const w = Number.isFinite(waves) ? waves : 0.8;
  return Math.min(WAVE_RANGE[1], Math.max(WAVE_RANGE[0], 0.5 + 0.5 * w));
}
/** The swell's phase at a boat's position, radians. */
export function swellPhase(x, z) {
  return ((x * SWELL_DIR[0] + z * SWELL_DIR[1]) * 2 * Math.PI) / SWELL_LENGTH;
}

/**
 * The boat's offset at time t (seconds): heave (m, up), roll (rad, about its long axis), pitch
 * (rad, bow up positive) and yaw (rad, added to its heading). phase: the boat's own phase;
 * swell: swellPhase(x, z); size: sizeFactor(length); wave: waveFactor(...).
 */
export function mooredMotion(t, phase, swell, size, wave) {
  const tt = ((t % PERIOD) + PERIOD) % PERIOD;
  const a = size * wave;
  return {
    heave: AMPLITUDE.heave * a * (0.65 * Math.sin(W(CYCLES.heave[0]) * tt - swell + 0.35 * phase) + 0.35 * Math.sin(W(CYCLES.heave[1]) * tt + phase)),
    roll: AMPLITUDE.roll * a * (0.7 * Math.sin(W(CYCLES.roll[0]) * tt - swell + 1.3 * phase) + 0.3 * Math.sin(W(CYCLES.roll[1]) * tt + 0.4 * phase)),
    pitch: AMPLITUDE.pitch * a * Math.sin(W(CYCLES.pitch) * tt - swell + 2.1 * phase),
    yaw: AMPLITUDE.yaw * wave * (0.7 * Math.sin(W(CYCLES.yaw[0]) * tt + phase) + 0.3 * Math.sin(W(CYCLES.yaw[1]) * tt + 0.6 * phase)),
  };
}

/** The largest offsets mooredMotion can return, for budgets and tests. */
export function motionBounds() {
  const a = SIZE_RANGE[1] * WAVE_RANGE[1];
  return { heave: AMPLITUDE.heave * a, roll: AMPLITUDE.roll * a, pitch: AMPLITUDE.pitch * a, yaw: AMPLITUDE.yaw * WAVE_RANGE[1] };
}

const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
/**
 * Vertex-shader chunk: declares the attribute and uniforms and harborMove(p) / harborTurn(n),
 * the same motion as mooredMotion. aMotion = (phase, swell phase, size, unused).
 */
export const MOTION_GLSL = /* glsl */ `
attribute vec4 aMotion;
uniform float uHarborTime;
uniform float uHarborWave;
mat3 harborRot;
float harborHeave;
void harborSetup() {
  float t = uHarborTime;
  float ph = aMotion.x, sw = aMotion.y, a = aMotion.z * uHarborWave;
  const float TW = ${f((2 * Math.PI) / PERIOD)};
  harborHeave = ${f(AMPLITUDE.heave)} * a * (0.65 * sin(TW * ${f(CYCLES.heave[0])} * t - sw + 0.35 * ph) + 0.35 * sin(TW * ${f(CYCLES.heave[1])} * t + ph));
  float roll = ${f(AMPLITUDE.roll)} * a * (0.7 * sin(TW * ${f(CYCLES.roll[0])} * t - sw + 1.3 * ph) + 0.3 * sin(TW * ${f(CYCLES.roll[1])} * t + 0.4 * ph));
  float pitch = ${f(AMPLITUDE.pitch)} * a * sin(TW * ${f(CYCLES.pitch)} * t - sw + 2.1 * ph);
  float yaw = ${f(AMPLITUDE.yaw)} * uHarborWave * (0.7 * sin(TW * ${f(CYCLES.yaw[0])} * t + ph) + 0.3 * sin(TW * ${f(CYCLES.yaw[1])} * t + 0.6 * ph));
  // Model space: bow toward -z, starboard +x. Roll about z, pitch about x (bow up), yaw about y
  // (a compass bearing grows clockwise seen from above, which is -y rotation).
  float cr = cos(roll), sr = sin(roll), cp = cos(pitch), sp = sin(pitch), cy = cos(-yaw), sy = sin(-yaw);
  mat3 Rz = mat3(cr, sr, 0.0, -sr, cr, 0.0, 0.0, 0.0, 1.0);
  mat3 Rx = mat3(1.0, 0.0, 0.0, 0.0, cp, sp, 0.0, -sp, cp);
  mat3 Ry = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  harborRot = Ry * Rx * Rz;
}
vec3 harborMove(vec3 p) { return harborRot * p + vec3(0.0, harborHeave, 0.0); }
vec3 harborTurn(vec3 n) { return harborRot * n; }
`;
