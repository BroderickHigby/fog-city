// Park people who are knocked over, leap or step aside (promenade/tumble.mjs): its fourteen joints as the joints that
// figures.js and near-bodies.js draw (rig.mjs solvePose), and the other way round. Pure.
import { JOINTS, J, cross, dot, mix, sub, unit } from '../skateboard/points.mjs';

const mid = (a, b) => mix(a, b, 0.5);
/** Row-major turn (rig.mjs) with its right side near `right` and its spine along `up`. */
function frame(right, up) {
  const y = unit(up), k = dot(right, y), x = unit([right[0] - y[0] * k, right[1] - y[1] * k, right[2] - y[2] * k]), z = cross(x, y);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}
const along = (a, r, k) => [a[0] + r[1] * k, a[1] + r[4] * k, a[2] + r[7] * k];

/** The rig's joints for the body points `P` (world) of a person with proportions `d` whose root is at { x, y, z, heading }. */
export function jointsOf(P, d, at) {
  const c = Math.cos(at.heading), s = Math.sin(at.heading);
  const L = P.map((p) => { const x = p[0] - at.x, z = p[2] - at.z; return [x * c + z * s, p[1] - at.y, -x * s + z * c]; });
  const hips = mid(L[J.hipL], L[J.hipR]), chest = mid(L[J.shL], L[J.shR]), spine = sub(chest, hips);
  const Rp = frame(sub(L[J.hipR], L[J.hipL]), spine), Rc = frame(sub(L[J.shR], L[J.shL]), spine), Rh = frame(sub(L[J.shR], L[J.shL]), sub(L[J.crown], L[J.neck]));
  const neck = along(chest, Rc, d.shoulderDrop), head = along(neck, Rh, d.neck + d.headR);
  // The shoes point ahead of the shins, flat when the shin stands.
  const toe = (kn, an) => {
    const shin = unit(sub(an, kn)), ahead = [-Rp[2], -Rp[5], -Rp[8]], k = dot(ahead, shin), f = unit([ahead[0] - shin[0] * k, ahead[1] - shin[1] * k, ahead[2] - shin[2] * k]);
    return [an[0] + f[0] * d.footLen + shin[0] * d.ankleY * 0.7, an[1] + f[1] * d.footLen + shin[1] * d.ankleY * 0.7, an[2] + f[2] * d.footLen + shin[2] * d.ankleY * 0.7];
  };
  return { P: hips, Rp, Rc, Rh, hipL: L[J.hipL], hipR: L[J.hipR], neck, shL: L[J.shL], shR: L[J.shR], head, elL: L[J.elL], elR: L[J.elR], wrL: L[J.haL], wrR: L[J.haR],
    knL: L[J.knL], knR: L[J.knR], anL: L[J.anL], anR: L[J.anR], toL: toe(L[J.knL], L[J.anL]), toR: toe(L[J.knR], L[J.anR]), mouth: 0.7 };
}

/** The body points of a person as drawn: the joints `j` of proportions `d`, root at { x, y, z, heading }. */
export function pointsOf(j, d, at) {
  const c = Math.cos(at.heading), s = Math.sin(at.heading), P = Array(JOINTS);
  const put = (k, v) => { P[k] = [at.x + v[0] * c - v[2] * s, at.y + v[1], at.z + v[0] * s + v[2] * c]; };
  put(J.crown, along(j.neck, j.Rh, d.neck + 2.05 * d.headR)); put(J.neck, along(j.neck, j.Rh, d.neck));
  for (const [k, v] of [['shL', j.shL], ['shR', j.shR], ['hipL', j.hipL], ['hipR', j.hipR], ['elL', j.elL], ['haL', j.wrL], ['elR', j.elR], ['haR', j.wrR], ['knL', j.knL], ['anL', j.anL], ['knR', j.knR], ['anR', j.anR]]) put(J[k], v);
  return P;
}
