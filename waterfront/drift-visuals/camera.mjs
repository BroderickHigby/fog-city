// Drift visuals: the chase camera on a long drift (render time only; waterfront/chase.js reads race.fov and
// race.swing through fx.js's cue). Pure: no three.js, no DOM, no clock.
//  - FOV push: after `from` s of a held drift the field of view opens, up to `fov` degrees by `full` s;
//    it closes again over `out` s after the drift.
//  - Swing: the camera follows the car's velocity a little more (up to `swing` rad), so the car shows more of
//    its angle against the road; it comes in with the FOV push.
//  - prefers-reduced-motion: half the push, no swing.
export const DRIFT_CAMERA = Object.freeze({ from: .7, full: 2.4, fov: 4.5, swing: .075, inS: .45, outS: .8 });

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createDriftCamera() { return { held: 0, push: 0, sign: 0 }; }

/**
 * One drawn frame. o: { drifting, slipSign (+1: the velocity points right of the nose), dt, reduced }.
 * Returns { fov (degrees added), swing (rad added to the camera's yaw) }.
 */
export function stepDriftCamera(s, { drifting = false, slipSign = 0, dt = 1 / 60, reduced = false } = {}) {
  const C = DRIFT_CAMERA;
  s.held = drifting ? s.held + dt : 0;
  const want = drifting ? smooth(C.from, C.full, s.held) : 0;
  s.push += (want - s.push) * (1 - Math.exp(-dt * 3 / (want > s.push ? C.inS : C.outS)));
  if (drifting && slipSign) s.sign = Math.sign(slipSign);
  if (s.push < 1e-4) { s.push = 0; if (!drifting) s.sign = 0; }
  return { fov: C.fov * s.push * (reduced ? .5 : 1), swing: reduced ? 0 : C.swing * s.push * s.sign };
}
