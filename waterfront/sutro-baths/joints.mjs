// Whole bodies as solved joints (park-life/rig.mjs): turned over, moved, and mixed from one pose to the next.
import { apply, mix, mul, rot, solvePose } from '../park-life/rig.mjs';

const POINTS = ['P', 'hipL', 'hipR', 'neck', 'shL', 'shR', 'head', 'elL', 'elR', 'wrL', 'wrR', 'knL', 'knR', 'anL', 'anR', 'toL', 'toR'];
const FRAMES = ['Rp', 'Rc', 'Rh'];

/** The body turned over forwards by `angle` about its hips. */
export function turnOver(j, angle) {
  const R = rot(0, angle, 0), out = { mouth: j.mouth };
  for (const k of POINTS) out[k] = apply(R, j[k][0] - j.P[0], j[k][1] - j.P[1], j[k][2] - j.P[2]).map((v, i) => v + j.P[i]);
  for (const k of FRAMES) out[k] = mul(R, j[k]);
  return out;
}

export function moved(j, y) {
  const out = { ...j };
  for (const k of POINTS) out[k] = [j[k][0], j[k][1] + y, j[k][2]];
  return out;
}

const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); };

/** From `a` (0) to `b` (1), for poses that are not far apart. */
export function between(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = { mouth: 0 };
  for (const k of POINTS) out[k] = a[k].map((v, i) => mix(v, b[k][i], t));
  for (const k of FRAMES) {
    const m = a[k].map((v, i) => mix(v, b[k][i], t));
    const y = unit([m[1], m[4], m[7]]), x0 = [m[0], m[3], m[6]], along = x0[0] * y[0] + x0[1] * y[1] + x0[2] * y[2];
    const x = unit(x0.map((v, i) => v - along * y[i]));
    const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    out[k] = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  }
  return out;
}

/** Feet together at the edge: `down` 0 straight to 1 knees bent, arms from behind (-1) to overhead (1). */
export function crouch(d, down, arms) {
  const arm = d.upperArm + d.forearm, a = arms * 1.45 + 1.45, lean = .75 * Math.max(0, down);
  const hipY = d.hipY * (.995 - .24 * down), sh = [hipY + d.torso * Math.cos(lean), -d.torso * Math.sin(lean) + .10 * Math.max(0, down)];
  const pose = { hipY, pz: .10 * Math.max(0, down), pBend: lean, hNod: -.6 * lean, ground: true };
  for (const [side, S] of [[-1, 'L'], [1, 'R']]) {
    const swing = arms < 0 ? arms * 1.6 : a;
    pose['hand' + S] = [side * (d.shoulderHalf * (1 - .55 * Math.max(0, arms)) + .03), sh[0] - arm * .96 * Math.cos(arms < 0 ? swing : swing), sh[1] - arm * .96 * Math.sin(swing)];
    pose['foot' + S] = [side * d.hipHalf * .7, d.ankleY + Math.max(0, -down) * d.hipY, 0];
    pose['point' + S] = down < 0 ? .7 : 0;
  }
  return solvePose(d, pose);
}
