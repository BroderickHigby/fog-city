// The rider's body as fourteen points (joints), the one form that a stance on the board, a fall and getting up share:
// poses.mjs places them, ragdoll.mjs lets them fall, body.js turns the drawn skeleton to them. Pure.

/** The joints, in the order of a set of points (each [x, y, z], metres). */
export const J = Object.freeze({ crown: 0, neck: 1, shL: 2, shR: 3, hipL: 4, hipR: 5, elL: 6, haL: 7, elR: 8, haR: 9, knL: 10, anL: 11, knR: 12, anR: 13 });
export const JOINTS = 14;

/** The driver's measures (public/models/crowd/driver.glb), metres. */
export const BODY = Object.freeze({ shoulder: 0.2, hip: 0.09, torso: 0.55, neck: 0.13, head: 0.2, upperArm: 0.286, foreArm: 0.271, thigh: 0.399, calf: 0.397, ankle: 0.1 });

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Turn v about the unit axis k by an angle. */
export function turn(v, k, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), x = cross(k, v), d = dot(k, v) * (1 - c);
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d];
}
/** The middle joint of a limb from `a` to about `b` (as near as it reaches) that bends toward `pole`: [middle, end]. */
export function bend(a, b, upper, lower, pole) {
  const to = sub(b, a), far = Math.max(1e-6, len(to)), d = unit(to), reach = Math.min(Math.max(far, Math.abs(upper - lower) + 0.02), upper + lower - 0.002);
  let p = add(pole, d, -dot(pole, d));
  p = len(p) < 1e-4 ? unit(cross(d, [1, 0, 0])) : unit(p);
  const along = (upper * upper + reach * reach - lower * lower) / (2 * reach), out = Math.sqrt(Math.max(0, upper * upper - along * along));
  return [add(add(a, d, along), p, out), add(a, d, reach)];
}
