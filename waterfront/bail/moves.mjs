// How a driver gets out of a car that moves, as a stunt performer does it: a hand on the door's top, the feet up under the
// body, over the side, a push off the door, the knees up and the arms ahead, down on the shoulder, over and over with the back
// round while the arms and legs are thrown out and drawn in again, and up by hands and knees. The key poses here, and the muscles of the falling body between them
// (ragdoll.mjs gives it weight and the street). Pure.
import { BODY, J, JOINTS, add, bend, cross, dot, len, mix, sub, turn, unit } from './points.mjs';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (u) => u + (u * u * (3 - 2 * u) - u) * 0.6; // (soft at both ends, never quite still between two keys)

// ---------------------------------------------------------------- a body as a trunk and four limbs
/** The trunk's own axes: { o (between the hips), r (its right), s (up the spine), f (the way the chest faces) }. */
export function trunkOf(P) {
  const o = mix(P[J.hipL], P[J.hipR], 0.5), chest = mix(P[J.shL], P[J.shR], 0.5), s = unit(sub(chest, o));
  const across = add(sub(P[J.shR], P[J.shL]), sub(P[J.hipR], P[J.hipL])), r = unit(add(across, s, -dot(across, s)));
  return { o, r, s, f: cross(s, r) };
}
const into = (T, p) => { const d = sub(p, T.o); return [dot(d, T.r), dot(d, T.s), dot(d, T.f)]; };
const outOf = (T, q) => add(add(add(T.o, T.r, q[0]), T.s, q[1]), T.f, q[2]);

/**
 * A pose from its parts: hip (between the hips), spine and face (directions), and for each limb where its end is and the way
 * its elbow or knee points: hands, feet, elbows, knees: [left, right].
 */
export function body({ hip, spine, face, hands, feet, elbows, knees, nod = 0 }) {
  const s = unit(spine), r = unit(cross(face, s)), f = cross(s, r), P = Array(JOINTS), chest = add(hip, s, BODY.torso);
  P[J.neck] = add(add(chest, s, BODY.neck), f, 0.02 + nod * 0.05);
  P[J.crown] = add(P[J.neck], unit(add(s, f, nod)), BODY.head);
  for (const [i, k] of [[0, -1], [1, 1]]) {
    const sh = J.shL + i, hp = J.hipL + i, el = i ? J.elR : J.elL, kn = i ? J.knR : J.knL;
    P[sh] = add(chest, r, k * BODY.shoulder); P[hp] = add(hip, r, k * BODY.hip);
    [P[el], P[el + 1]] = bend(P[sh], hands[i], BODY.upperArm, BODY.foreArm, elbows?.[i] ?? add(add(r.map((v) => v * k * 0.7), s, -1), f, -0.6));
    [P[kn], P[kn + 1]] = bend(P[hp], feet[i], BODY.thigh, BODY.calf, knees?.[i] ?? f);
  }
  return P;
}

const quatOf = ({ r, s, f }) => { // (the columns r, s, -f are a turn)
  const [a, d, g] = r, [b, e, h] = s, [c, m, i] = f.map((v) => -v), t = a + e + i;
  let q;
  if (t > 0) { const k = Math.sqrt(t + 1) * 2; q = [(h - m) / k, (c - g) / k, (d - b) / k, k / 4]; }
  else if (a > e && a > i) { const k = Math.sqrt(1 + a - e - i) * 2; q = [k / 4, (b + d) / k, (c + g) / k, (h - m) / k]; }
  else if (e > i) { const k = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / k, k / 4, (m + h) / k, (c - g) / k]; }
  else { const k = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / k, (m + h) / k, k / 4, (d - b) / k]; }
  return q;
};
function axesOf(q) {
  const l = Math.hypot(...q), [x, y, z, w] = q.map((v) => v / l);
  return { r: [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], s: [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    f: [-2 * (x * z + y * w), -2 * (y * z - x * w), -(1 - 2 * (x * x + y * y))] };
}
function turnBetween(a, b, u) {
  let d = a.reduce((n, v, i) => n + v * b[i], 0);
  const to = d < 0 ? b.map((v) => -v) : b; d = Math.min(1, Math.abs(d));
  const w = Math.acos(d);
  return w < 1e-3 ? to : a.map((v, i) => (v * Math.sin((1 - u) * w) + to[i] * Math.sin(u * w)) / Math.sin(w));
}
/** Where a limb points, and where its elbow or knee points off that line (both unit). */
function limbPole(P, root, mid) {
  const d = unit(sub(P[mid + 1], P[root])), off = sub(P[mid], P[root]);
  return { d, n: unit(add(off, d, -dot(off, d))) };
}
/** That elbow in the trunk axes `to` instead of `from`, for a limb that points along `along` there. */
function carried({ d, n }, from, to, along) {
  const there = (v) => add(add(to.r.map((c) => c * dot(v, from.r)), to.s, dot(v, from.s)), to.f, dot(v, from.f)), d2 = there(d), axis = cross(d2, along), k = len(axis);
  return k < 1e-6 ? there(n) : turn(there(n), axis.map((c) => c / k), Math.atan2(k, dot(d2, along)));
}

/**
 * Between two poses, `u` 0..1: the trunk turns, it is never squeezed through itself, and every bone keeps its length.
 * `planted`: hands and feet go straight from place to place (they stand on something); else they turn with the trunk.
 */
export function between(A, B, u, planted = false) {
  if (u <= 0) return A;
  if (u >= 1) return B;
  const a = trunkOf(A), b = trunkOf(B), T = { o: mix(a.o, b.o, u), ...axesOf(turnBetween(quatOf(a), quatOf(b), u)) };
  const P = A.map((p, i) => outOf(T, mix(into(a, p), into(b, B[i]), u)));
  for (const [root, mid, upper, lower] of [[J.shL, J.elL, BODY.upperArm, BODY.foreArm], [J.shR, J.elR, BODY.upperArm, BODY.foreArm], [J.hipL, J.knL, BODY.thigh, BODY.calf], [J.hipR, J.knR, BODY.thigh, BODY.calf]]) {
    const end = planted ? mix(A[mid + 1], B[mid + 1], u) : P[mid + 1];
    // (the elbow swings round from where it points in one pose to where it points in the other)
    const d = unit(sub(end, P[root])), pole = (X, F) => carried(limbPole(X, root, mid), F, T, d), pa = pole(A, a), pb = pole(B, b);
    [P[mid], P[mid + 1]] = bend(P[root], end, upper, lower, turn(pa, d, Math.atan2(dot(cross(pa, pb), d), dot(pa, pb)) * u));
  }
  return P;
}
/** The pose at time t of keys [{ t, P, planted }]. */
export function along(keys, t) {
  let i = 1;
  while (i < keys.length - 1 && keys[i].t < t) i++;
  const a = keys[i - 1], b = keys[i];
  return between(a.P, b.P, ease(clamp((t - a.t) / (b.t - a.t))), b.planted);
}

// ---------------------------------------------------------------- out of the car
/** Both ways out take this long (s) from the seat to the push that leaves the car. */
export const EXIT_S = 0.46;
/**
 * The keys of the way out, in the car's own frame (u: out from its middle line on the driver's side, y: up from the street,
 * f: forward). near: the limbs on that side. `open`: a car without a roof is left over the side, any other through its door.
 * door: the height of the door's top and how far out it is.
 */
function wayKeys(open, { top, wide }) {
  const seat = { t: 0, hip: [0.365, 0.43, -0.12], spine: [0, 1, -0.16], yaw: 0, near: [0.47, 0.74, 0.36], far: [0.26, 0.74, 0.36], nearFoot: [0.44, 0.24, 0.6], farFoot: [0.28, 0.24, 0.6] };
  if (open) {
    return [seat,
      // a hand on the door's top, the other still on the wheel, the feet come in under the body
      { t: 0.15, hip: [0.42, 0.6, -0.04], spine: [0.2, 1, 0.2], yaw: 0.35, near: [wide, top + 0.03, 0.16], far: [0.3, 0.8, 0.36], nearFoot: [0.45, 0.4, 0.22], farFoot: [0.26, 0.34, 0.24], nod: 0.2 },
      // up: one foot on the seat, the other on the door
      { t: 0.31, hip: [0.64, top + 0.14, -0.04], spine: [0.62, 1, 0.3], yaw: 0.9, near: [wide + 0.04, top + 0.03, 0.26], far: [0.62, top + 0.4, 0.4], nearFoot: [wide - 0.02, top + 0.09, -0.12], farFoot: [0.36, 0.48, -0.1], elbow: [1, -1, 0], nod: 0.3, planted: true },
      // the push: out over the side, the last shoe on the door, the arms on their way to the chest
      { t: EXIT_S, hip: [wide + 0.26, top + 0.56, -0.04], spine: [1, 0.85, -0.05], yaw: 2.1, near: [wide + 0.95, top + 0.86, 0.12], far: [wide + 0.72, top + 0.95, 0.16], nearFoot: [wide + 0.02, top - 0.02, -0.42], farFoot: [wide - 0.04, top + 0.09, 0.04], elbow: [-1, -1, 0], nod: 0.5, planted: true }];
  }
  return [seat,
    // the shoulder and the hand throw the door open
    { t: 0.14, hip: [0.42, 0.45, -0.1], spine: [0.35, 1, 0.05], yaw: 0.35, near: [wide + 0.16, 0.74, 0.3], far: [0.28, 0.78, 0.36], nearFoot: [0.5, 0.28, 0.42], farFoot: [0.28, 0.24, 0.5], nod: 0.3 },
    // low in the door, a shoe on the sill, the back to the way ahead
    { t: 0.31, hip: [0.68, 0.56, -0.12], spine: [0.85, 1, -0.1], yaw: 1.5, near: [wide + 0.3, 0.86, 0.22], far: [0.7, 0.9, 0.3], nearFoot: [wide - 0.06, 0.34, -0.2], farFoot: [0.46, 0.3, 0.2], nod: 0.6 },
    { t: EXIT_S, hip: [wide + 0.28, 0.72, -0.14], spine: [1, 0.5, -0.12], yaw: 2.1, near: [wide + 0.95, 0.9, 0.02], far: [wide + 0.72, 1.0, 0.06], nearFoot: [wide + 0.02, 0.3, -0.45], farFoot: [wide - 0.06, 0.34, 0.02], nod: 0.6, planted: true }];
}
/** The driver on the way out at time t: joints for `side` (-1 out on the left, 1 on the right), as [right, up, forward] of the car. */
export function wayOutPose(t, side, { open = true, top = 0.84, wide = 0.89 } = {}) {
  const keys = wayKeys(open, { top, wide }).map((k) => {
    const w = (p) => [side * p[0], p[1], p[2]], pair = (near, far) => (side < 0 ? [w(near), w(far)] : [w(far), w(near)]);
    // (right, up, forward is a left-handed frame: the pose is built with forward turned to -z, as the game has it)
    const g = (p) => [p[0], p[1], -p[2]], face = g(w([Math.sin(k.yaw), 0, Math.cos(k.yaw)]));
    return { t: k.t, planted: k.planted, P: body({ hip: g(w(k.hip)), spine: g(w(k.spine)), face, hands: pair(k.near, k.far).map(g), feet: pair(k.nearFoot, k.farFoot).map(g), nod: k.nod, elbows: k.elbow && pair([0, 0, 0], k.elbow).map((e, i) => ((i === 0) === (side < 0) ? null : g(e))),
      knees: [-1, 1].map((q) => add(add(face, [0, 1, 0], 0.5), [side * 0.2 * (q === side ? 1 : -0.4), 0, 0])) }) };
  });
  return along(keys, t).map(([x, y, z]) => [x, y, -z]);
}
/** How far the door that the driver throws open stands open (0 to 1), `t` seconds after the start: the wind shuts it again. */
export function doorOut(t) {
  if (t < 0.06 || t > 1.5) return 0;
  return t < 0.24 ? Math.sin(((t - 0.06) / 0.18) * Math.PI / 2) : t < 0.75 ? 1 : 1 - ease((t - 0.75) / 0.75);
}

// ---------------------------------------------------------------- the muscles of a falling body
/** Shapes a body holds: joints from between the hips, in the trunk's axes (right, up the spine, ahead of the chest). */
const shape = (elbow, hand, knee, ankle, chin = 0) => {
  const P = Array(JOINTS);
  P[J.neck] = [0, 0.68, 0.02 + chin * 0.4]; P[J.crown] = [0, 0.68 + BODY.head * (1 - chin * 0.4), 0.02 + chin];
  for (const [i, k] of [[0, -1], [1, 1]]) {
    const m = ([x, y, z]) => [k * x, y, z], el = i ? J.elR : J.elL, kn = i ? J.knR : J.knL;
    P[J.shL + i] = m([BODY.shoulder, BODY.torso, 0]); P[J.hipL + i] = m([BODY.hip, 0, 0]);
    P[el] = m(elbow); P[el + 1] = m(hand); P[kn] = m(knee); P[kn + 1] = m(ankle);
  }
  return P;
};
export const SHAPES = Object.freeze({
  // small: the knees to the chest, the arms round the head
  tuck: shape([0.24, 0.36, 0.2], [0.08, 0.5, 0.36], [0.15, 0.1, 0.37], [0.13, -0.26, 0.22], 0.13),
  // thrown out: the arms and legs go wide, never quite straight
  open: shape([0.44, 0.5, 0.1], [0.66, 0.62, 0.2], [0.2, -0.32, 0.2], [0.3, -0.67, 0.02], 0.02),
  // out of the car: the knees up under it, the arms ahead to meet the street
  reach: shape([0.34, 0.62, 0.22], [0.26, 0.78, 0.42], [0.15, -0.1, 0.38], [0.15, -0.44, 0.17], 0.07),
  // on the way down from high up: the knees up, the arms wide for balance
  fly: shape([0.45, 0.62, 0.02], [0.66, 0.78, 0.12], [0.16, -0.2, 0.33], [0.17, -0.55, 0.13], 0.05),
  // at rest: one knee drawn up to the side, one arm over the head
  rest: shape([0.42, 0.42, 0.08], [0.6, 0.6, 0.2], [0.2, -0.3, 0.2], [0.24, -0.66, 0.06], 0.05).map((q, i) => (i === J.knL ? [-0.36, -0.12, 0.2] : i === J.anL ? [-0.24, -0.46, 0.08] : i === J.elR ? [0.38, 0.76, 0.06] : i === J.haR ? [0.3, 0.98, 0.16] : q)),
});
/** When in a turn each limb is out the farthest (radians): the left arm, the right arm, the left leg, the right leg. No two at once. */
const THROWN = Object.freeze([0.4, 2.7, 4.4, 5.6]);
/** The shape of a body that rolls, by how far round it is (`at`, radians) and how much its limbs are thrown out (`wide`, 0 to 1). */
export function rolling(at, wide = 1) {
  const P = SHAPES.tuck.map((q) => [...q]);
  [J.elL, J.elR, J.knL, J.knR].forEach((j, i) => {
    const out = (0.5 + 0.5 * Math.cos(at - THROWN[i])) * wide;
    for (const k of [j, j + 1]) P[k] = mix(SHAPES.tuck[k], SHAPES.open[k], out);
  });
  return P;
}
/** The shape `P` of a body in the air, `left` s before it lands: the legs run and the arms swing, against each other. */
export function running(P, left) {
  const to = P.map((q) => [...q]), swing = Math.sin(left * 9) * Math.min(1, left * 4);
  for (const [j, k] of [[J.knL, 1], [J.knR, -1], [J.elR, 0.6], [J.elL, -0.6]]) {
    const u = swing * k;
    to[j][1] += u * 0.16; to[j][2] -= Math.abs(u) * 0.06; to[j + 1][1] += u * 0.26; to[j + 1][2] -= u * 0.2;
  }
  return to;
}
const WEIGHT = Object.freeze([4, 5, 7, 7, 9, 9, 2, 1.2, 2, 1.2, 5, 2.5, 5, 2.5]), ALL = WEIGHT.reduce((a, b) => a + b, 0);
export const middle = (P) => P.reduce((m, p, i) => add(m, p, WEIGHT[i] / ALL), [0, 0, 0]);

/** The turn (a vector) of the whole body that the moves `by` of its joints add up to. */
function turnOf(p, by, m) {
  const L = [0, 0, 0], I = [[1e-6, 0, 0], [0, 1e-6, 0], [0, 0, 1e-6]];
  for (let i = 0; i < JOINTS; i++) {
    const d = sub(p[i], m), l = cross(d, by[i]), dd = dot(d, d), w = WEIGHT[i];
    for (let a = 0; a < 3; a++) { L[a] += w * l[a]; for (let b = 0; b < 3; b++) I[a][b] += w * ((a === b ? dd : 0) - d[a] * d[b]); }
  }
  const [r0, r1, r2] = I, c = cross(r1, r2), det = dot(r0, c);
  return add(add(c.map((v) => (v * L[0]) / det), cross(r2, r0), L[1] / det), cross(r0, r1), L[2] / det);
}

/**
 * One step of the muscles, before the bones are held (ragdoll.mjs calls it): the body pulls itself to `shape` with the
 * strength `k`, and turns as `turns` ask ([{ axis, rate (rad/s), gain }]). Neither moves its middle. `give`: the share of a
 * bounce that the body takes up. `limp`: joints that only their weight moves.
 */
export function pull(p, was, { shape: want, k, turns = [], give = 0, limp = [] }, dt) {
  const T = trunkOf(p), m = middle(p), rest = middle(want), O = { ...T, o: [0, 0, 0] };
  const by = p.map((q, i) => sub(add(m, outOf(O, sub(want[i], rest))), q).map((d) => (limp.includes(i) ? 0 : d * k)));
  // (a limb that swings one way turns the rest the other way: muscles alone never spin a body)
  const spin = turnOf(p, by, m);
  for (let i = 0; i < JOINTS; i++) { const d = sub(by[i], cross(spin, sub(p[i], m))); for (let a = 0; a < 3; a++) { p[i][a] += d[a]; was[i][a] += d[a] * 0.5; } }
  const mv = p.reduce((v, q, i) => add(v, sub(q, was[i]), WEIGHT[i] / ALL), [0, 0, 0]);
  for (const { axis, rate, gain } of turns) {
    let turning = 0, load = 0;
    for (let i = 0; i < JOINTS; i++) { const arm = cross(axis, sub(p[i], m)); turning += WEIGHT[i] * dot(sub(sub(p[i], was[i]), mv), arm); load += WEIGHT[i] * dot(arm, arm); }
    const more = (rate * dt - turning / Math.max(load, 1e-6)) * gain;
    for (let i = 0; i < JOINTS; i++) { const d = cross(axis, sub(p[i], m)); for (let a = 0; a < 3; a++) was[i][a] -= d[a] * more; }
  }
  const up = mv[1] / dt - 1;
  if (give && up > 0) for (const q of was) q[1] += up * give * dt;
}
const UP = [0, 1, 0], ARMS = [J.elL, J.haL, J.elR, J.haR];
/** How round the back is (radians) in the pose P: with the knees drawn up, and flat again as the chest comes down on the street. */
export function curlOf(P) {
  const T = trunkOf(P), up = (hip, knee) => dot(unit(sub(P[J[knee]], P[J[hip]])), T.s);
  return 0.75 * clamp(0.75 + (up('hipL', 'knL') + up('hipR', 'knR')) / 2) * clamp(1 + T.f[1] * 1.2);
}
/** What the muscles do now: `v` (the velocity), high (m over the street), down (it has touched), left (s until it lands, about). */
export function muscles(P, v, { high, down, left }) {
  const T = trunkOf(P), speed = Math.hypot(v[0], v[2]), way = speed > 0.3 ? [v[0] / speed, 0, v[2] / speed] : [0, 0, 0];
  if (!down && left > 0.42) return { shape: running(SHAPES.fly, left), k: 0.06 };
  const across = dot(cross(way, UP), T.s) < 0 ? 1 : -1; // (rolling on: the top of the body goes ahead)
  const off = dot(T.s, way), side = dot(cross(UP, T.s), way) < 0 ? -1 : 1, square = { axis: UP, rate: -off * side * 5, gain: down ? 0.06 : 0.03 };
  if (!down) return { shape: running(SHAPES.reach, left), k: 0.07, turns: [{ axis: T.s, rate: across * 4, gain: 0.08 }, square] };
  // (the muscles are slack: the street and the weight of the limbs bend the body as much as they do)
  if (speed > 1.6 && high < 0.9) return { shape: rolling(Math.atan2(T.f[1], dot(T.f, way)) * across, 1), k: 0.05, turns: [{ axis: T.s, rate: across * Math.min(12, speed / 0.3), gain: 0.09 }, square], give: 0.12 };
  // The last turn ends on the chest; the arms drop where they are.
  const back = 1 + T.f[1], turn = Math.abs(T.r[1]) > 0.15 ? Math.sign(T.r[1]) : across;
  return { shape: SHAPES.rest, k: 0.03, limp: ARMS, turns: high < 0.9 ? [{ axis: T.s, rate: turn * Math.min(5, back * 5), gain: 0.08 }] : [], give: 0.12 };
}

// ---------------------------------------------------------------- up again
/** Getting up takes this long (s). */
export const RISE_S = 1.25;
/** The keys from the joints a fall ended in (`from`) to standing at `to` { x, y, z, heading }. height(x, z): the street. `stand`: the last pose. */
export function riseKeys(from, to, height, stand) {
  const T = trunkOf(from), l = Math.hypot(T.s[0], T.s[2]), d = l > 0.2 ? [T.s[0] / l, 0, T.s[2] / l] : [Math.sin(to.heading), 0, -Math.cos(to.heading)];
  // (which way it stands up: its head's way, turned on toward the way it was going)
  const end = Math.atan2(d[0], -d[2]), rest = Math.atan2(Math.sin(to.heading - end), Math.cos(to.heading - end));
  const frame = (k) => { const h = end + rest * k; return { f: [Math.sin(h), 0, -Math.cos(h)], r: [Math.cos(h), 0, Math.sin(h)] }; };
  const at = (F, ahead, side, up, c) => { const x = c[0] + F.f[0] * ahead + F.r[0] * side, z = c[2] + F.f[2] * ahead + F.r[2] * side; return [x, height(x, z) + up, z]; };
  const c0 = [T.o[0], 0, T.o[2]], c1 = [to.x, 0, to.z], A = frame(0), B = frame(0.3), C = frame(0.75), mid = mix(c0, c1, 0.4), late = mix(c0, c1, 0.85), up = [0, 1, 0], down = [0, -1, 0];
  const fours = body({ hip: at(A, -0.06, 0, 0.47, c0), spine: add(A.f, up, 0.16), face: down, nod: -0.3, hands: [at(A, 0.5, -0.24, 0.04, c0), at(A, 0.5, 0.24, 0.04, c0)], feet: [at(A, -0.46, -0.13, 0.08, c0), at(A, -0.46, 0.13, 0.08, c0)],
    knees: [add(down, A.f, 0.35), add(down, A.f, 0.35)], elbows: [add(A.r, A.f, -0.4).map((v) => -v), add(A.r, A.f, -0.4)] });
  const kneel = body({ hip: at(B, 0, 0, 0.55, mid), spine: add(up, B.f, 0.55), face: B.f, nod: 0.1, hands: [at(B, 0.42, -0.2, 0.56, mid), at(B, 0.42, 0.3, 0.12, mid)], feet: [at(B, 0.32, -0.12, 0.1, mid), at(B, -0.42, 0.12, 0.1, mid)],
    knees: [add(B.f, up, 0.9), add(B.f, down, 0.9)] });
  const crouch = body({ hip: at(C, 0.02, 0, 0.74, late), spine: add(up, C.f, 0.42), face: C.f, nod: 0, hands: [at(C, 0.3, -0.2, 0.62, late), at(C, 0.24, 0.24, 0.58, late)], feet: [at(C, 0.2, -0.12, 0.1, late), at(C, -0.16, 0.12, 0.1, late)] });
  return [{ t: 0, P: from.map((q) => [...q]) }, { t: 0.36, P: fours }, { t: 0.68, P: kneel, planted: true }, { t: 0.95, P: crouch, planted: true }, { t: RISE_S, P: stand, planted: true }];
}
export const lengthOf = (P, a, b) => len(sub(P[J[a]], P[J[b]]));
