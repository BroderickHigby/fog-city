// The falling body: fourteen points with weight, held together by its bones. They fly on with the speed they had, trip over
// what they hit, tumble down the street and come to rest. Position Verlet, two steps a tick. Pure; small enough for a
// phone (no physics engine to download).
//
// It is slapstick (docs/design.md): nobody is hurt. Nobody on foot is ever touched: a loose body stops short of people.
import { J, JOINTS, len, sub } from './points.mjs';
import { G, gapTo } from './things.mjs';

/** How thick the body is at each joint (m). */
const THICK = Object.freeze([0.1, 0.12, 0.13, 0.13, 0.13, 0.13, 0.06, 0.06, 0.06, 0.06, 0.08, 0.09, 0.08, 0.09]);
/** Each joint's share of the weight (the head and hips lead, the hands follow). */
const MASS = Object.freeze([4, 5, 7, 7, 9, 9, 2, 1.2, 2, 1.2, 5, 2.5, 5, 2.5]);
export const FALL = Object.freeze({
  /** Friction of clothes on asphalt, what is left of a bounce, and drag inside the joints. */
  rub: 0.62, bounce: 0.22, loss: 0.997,
  /** At rest under this speed (m/s) for this long (s), or after this long in all cases (s). */
  still: 0.55, restFor: 0.22, most: 4.2,
});
const RODS = [];
const rod = (a, b) => RODS.push([J[a], J[b]]);
// The trunk is stiff: hips, shoulders and neck each tied to all the others.
for (const [a, b] of [['shL', 'shR'], ['hipL', 'hipR'], ['shL', 'hipL'], ['shR', 'hipR'], ['shL', 'hipR'], ['shR', 'hipL'], ['neck', 'shL'], ['neck', 'shR'], ['neck', 'hipL'], ['neck', 'hipR'], ['crown', 'neck'],
  ['shL', 'elL'], ['elL', 'haL'], ['shR', 'elR'], ['elR', 'haR'], ['hipL', 'knL'], ['knL', 'anL'], ['hipR', 'knR'], ['knR', 'anR']]) rod(a, b);
/** Joints that never come nearer than this (m): no folding flat, no legs through each other. */
const APART = [['crown', 'shL', 0.2], ['crown', 'shR', 0.2], ['crown', 'hipL', 0.55], ['hipL', 'anL', 0.3], ['hipR', 'anR', 0.3], ['knL', 'knR', 0.16], ['anL', 'anR', 0.16], ['shL', 'knL', 0.3], ['shR', 'knR', 0.3], ['shL', 'haL', 0.2], ['shR', 'haR', 0.2]]
  .map(([a, b, d]) => [J[a], J[b], d]);

/**
 * A fall from the joints `points`; `velocity(q)`: how fast ([x, y, z], m/s) the body moves at a joint. `most`: it ends after this
 * long in all cases (s). `pull(p, was, dt)`: the muscles (moves.mjs), or null for a limp body.
 */
export function startFall(points, velocity, { most = FALL.most, pull = null } = {}) {
  const p = points.map((q) => [...q]), rods = RODS.map(([a, b]) => [a, b, len(sub(p[a], p[b]))]);
  return { p, was: p.map((q) => { const v = velocity(q); return [0, 1, 2].map((i) => q[i] - v[i] / 120); }), rods, most, pull, t: 0, rest: 0, hits: 0, done: false };
}

/** One tick (1/60 s). env: { height(x, z, y), wall(x, z, y), things } (things.mjs). Mutates and returns the fall. `thud` is the hardest landing of the tick (m/s). */
export function stepFall(fall, env) {
  const dt = 1 / 120, { p, was, rods } = fall;
  fall.thud = 0;
  let fastest = 0;
  for (let sub2 = 0; sub2 < 2; sub2++) {
    for (let i = 0; i < JOINTS; i++) {
      const q = p[i], o = was[i];
      for (let a = 0; a < 3; a++) { const d = (q[a] - o[a]) * FALL.loss; o[a] = q[a]; q[a] += d; }
      q[1] -= G * dt * dt;
    }
    fall.pull?.(p, was, dt);
    for (let pass = 0; pass < 6; pass++) {
      for (const [a, b, want] of rods) hold(p, a, b, want, false);
      for (const [a, b, want] of APART) hold(p, a, b, want, true);
    }
    for (let i = 0; i < JOINTS; i++) touch(fall, i, env, dt);
  }
  for (let i = 0; i < JOINTS; i++) fastest = Math.max(fastest, len(sub(p[i], was[i])) / dt);
  fall.t += 1 / 60;
  fall.rest = fastest < FALL.still * 3 && speedOf(fall) < FALL.still ? fall.rest + 1 / 60 : 0;
  fall.done = fall.rest > FALL.restFor || fall.t > fall.most;
  return fall;
}
/**
 * After stepFall: ends the fall about `by` seconds after it began, at any speed and on any hill. What asphalt alone does
 * not stop in time slows evenly, all of the body at once. A body still in the air is left alone. height(x, z, y): the street.
 */
export function settleBy(fall, by, height) {
  const m = middleOf(fall.p);
  if (fall.done || m[1] - height(m[0], m[2], m[1]) > 1) return;
  // (asphalt takes about 6 m/s a second by itself)
  const pace = speedOf(fall), more = Math.max(0, pace / Math.max(0.06, by - fall.t) - 6), keep = 1 - Math.min(0.5, more / Math.max(pace, 0.1) / 60);
  for (let i = 0; i < JOINTS; i++) for (const a of [0, 2]) fall.was[i][a] = fall.p[i][a] - (fall.p[i][a] - fall.was[i][a]) * keep;
  // (by now it hardly moves; on a steep block a leg may still slide)
  if (fall.t > by + 0.3) fall.done = true;
}
/** How fast the middle of the body moves (m/s). */
export function speedOf(fall) {
  const a = fall.p[J.hipL], b = fall.was[J.hipL];
  return len(sub(a, b)) * 120;
}
export const middleOf = (points) => points[J.hipL].map((c, i) => (c + points[J.hipR][i]) / 2);

function hold(p, a, b, want, least) {
  const A = p[a], B = p[b], dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], d = Math.hypot(dx, dy, dz) || 1e-6;
  if (least && d >= want) return;
  const k = (d - want) / d, wa = MASS[b] / (MASS[a] + MASS[b]), wb = 1 - wa;
  A[0] += dx * k * wa; A[1] += dy * k * wa; A[2] += dz * k * wa;
  B[0] -= dx * k * wb; B[1] -= dy * k * wb; B[2] -= dz * k * wb;
}

function touch(fall, i, env, dt) {
  const q = fall.p[i], o = fall.was[i], thick = THICK[i];
  // Walls: back to where it was, a little of the speed the other way.
  if (env.wall(q[0], q[2], q[1])) {
    const vx = q[0] - o[0], vz = q[2] - o[2];
    q[0] = o[0]; q[2] = o[2];
    o[0] = q[0] + vx * FALL.bounce; o[2] = q[2] + vz * FALL.bounce;
  }
  for (const t of env.things) {
    const room = thick + (t.person ? 0.5 : 0), gap = gapTo(t, q[0], q[2]);
    if (gap >= room) continue;
    const top = t.top ?? 1.5;
    if (!t.person && q[1] > top - 0.3) {
      // (up onto it over a few steps, and without the speed of that push)
      if (q[1] < top + thick) { const up = Math.min(top + thick - q[1], 0.03); floor(fall, q, o, q[1] + up, dt); }
      continue;
    }
    if (q[1] < (t.y ?? -Infinity) - 0.5) continue;
    const e = 0.03, nx = gapTo(t, q[0] + e, q[2]) - gapTo(t, q[0] - e, q[2]), nz = gapTo(t, q[0], q[2] + e) - gapTo(t, q[0], q[2] - e), n = Math.hypot(nx, nz) || 1;
    // (eased out over a few steps: a body part deep in a car is not shot away)
    const push = Math.min(room - gap, 0.03), into = Math.min(0, ((q[0] - o[0]) * nx + (q[2] - o[2]) * nz) / n);
    q[0] += (nx / n) * push; q[2] += (nz / n) * push;
    o[0] += (nx / n) * (push + into * (1 + FALL.bounce)); o[2] += (nz / n) * (push + into * (1 + FALL.bounce));
  }
  const h = env.height(q[0], q[2], q[1]) + thick;
  if (q[1] < h) floor(fall, q, o, h, dt);
}

function floor(fall, q, o, h, dt) {
  const vx = q[0] - o[0], vz = q[2] - o[2], down = (o[1] - q[1]) / dt, slip = Math.hypot(vx, vz);
  // (friction takes speed as the joint presses down: the push out of the ground this step)
  const press = Math.max(h - q[1], G * dt * dt), keep = slip > 1e-7 ? Math.max(0, 1 - (FALL.rub * press) / slip) : 0;
  if (down > 1.5) { fall.hits++; fall.thud = Math.max(fall.thud, down); }
  q[1] = h;
  o[0] = q[0] - vx * keep; o[2] = q[2] - vz * keep;
  o[1] = q[1] - Math.max(0, down) * dt * FALL.bounce;
}
