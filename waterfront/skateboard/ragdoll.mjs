// Off the board: how the body flies when the board stops and the rider does not, and how it gets back on. The fall itself is
// the one of every loose body (waterfront/bail/ragdoll.mjs). Pure.
import { J, JOINTS, add, cross, sub, unit } from '../bail/points.mjs';
import { middleOf, startFall as fallFrom } from '../bail/ragdoll.mjs';

export { FALL, middleOf, settleBy, speedOf, stepFall } from '../bail/ragdoll.mjs';

/** The share of the speed into a thing that the body keeps, away from it. */
const BACK = 0.25;

/**
 * A fall from the joints `points` at the velocity of `hit` (ride.mjs 'bail': { vx, vy, vz, nx, nz, why, low (over the hood of a car) }). `spin` -1..1
 * turns the body a little to one side as it goes, so no two falls look alike.
 */
export function startFall(points, hit, spin = 0) {
  const v = [hit.vx, hit.vy, hit.vz], into = Math.min(0, v[0] * hit.nx + v[2] * hit.nz), speed = Math.hypot(hit.vx, hit.vz);
  const middle = middleOf(points), ahead = speed > 0.5 ? [hit.vx / speed, 0, hit.vz / speed] : [0, 0, -1];
  // The feet are what stops: the body turns over them, forward. A wall or a person takes the speed itself.
  const flat = hit.why === 'wall' || hit.why === 'person';
  const k = flat ? 1 + BACK : hit.why === 'curb' ? 0.12 : hit.low ? 0.35 : 0.7;
  // (up from the street, whichever way it falls)
  const base = [v[0] - hit.nx * into * k, v[1] + (flat ? 1 : hit.low ? 2.8 + Math.min(1.8, speed * 0.1) : 1.3 + Math.min(1.9, speed * 0.1)), v[2] - hit.nz * into * k];
  const over = unit(cross([0, 1, 0], ahead)).map((c) => c * (flat ? 1 : 2 + Math.min(3.5, speed * 0.2))), w = add(over, [0, spin * 2.2, 0]);
  return fallFrom(points, (q) => add(base, cross(w, sub(q, middle))));
}

/**
 * Getting up: from the joints a fall ended in to the joints of the stance `to`, `u` 0..1. The body gathers itself
 * (hands and knees), then stands onto the board.
 */
export function rise(from, to, u) {
  const k = u * u * (3 - 2 * u), out = Array(JOINTS);
  const hop = Math.sin(Math.PI * Math.min(1, u * 1.1)) * 0.12;
  for (let i = 0; i < JOINTS; i++) {
    // (the legs gather first, the head comes up last)
    const late = i >= J.knL ? 0 : i <= J.shR ? 0.18 : 0.08, w = Math.max(0, Math.min(1, (k - late * (1 - k)) / 1));
    out[i] = from[i].map((v, a) => v + (to[i][a] - v) * w + (a === 1 ? hop : 0));
  }
  return out;
}
