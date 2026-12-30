// Pose builders for park-life: standing, walking, running, sitting, kneeling, lying, dancing,
// laughing and the arm gestures the activities combine. Each returns a pose for rig.mjs solvePose.
// Hand targets { c: [x, y, z] } are relative to the shoulder in the chest frame (x outward for the
// right hand, negated for the left by `side`); arrays are in the person's root frame.
import { TAU, clamp, mix, smooth } from './rig.mjs';

export const side = (s, x, y, z) => ({ c: [s * x, y, z] });
const reach = (d) => d.upperArm + d.forearm;

/** Standing. Somebody of a group (activities.mjs castGroup) stands in a way of their own, `d.own`: see ownWay. */
export function stand(d, o = {}) {
  const w = d.own;
  if (!w) return { hipY: d.hipY * 0.995, ...o };
  const wide = d.hipHalf * (1.15 + 0.35 * w.turn), ahead = 0.065 * w.ahead, k = d.H / 1.72;
  return { hipY: d.hipY * 0.985, px: 0.035 * k * w.aside, footL: [-wide, d.ankleY, ahead * k], footR: [wide, d.ankleY, -ahead * k], toeL: -0.12 - 0.12 * w.ahead, toeR: 0.12 - 0.12 * w.ahead, ...restingArms(d, w.arms), ...o };
}
/** Arms hanging, with a gentle sway (0 still). */
export function hang(d, s, sway = 0) {
  return side(s, 0.04 * d.H, -reach(d) * 0.97, 0.03 + sway);
}

/**
 * What is somebody's own in how they stand and move, whatever the others do (issue 441: no two of five people in one pose): the leg that
 * carries them, a foot ahead, how upright the back is, where the chest looks, a lean, each -1 to 1, and what the arms do while they have
 * nothing to do. `i` is the person's number in the group. The steps from one number to the next were searched for: they keep any two of
 * eight people who follow each other as far apart as they can be.
 */
export function ownWay(i, seed = 0) {
  const at = (step, from) => 2 * ((i * step + from + (seed % 89) / 89) % 1) - 1;
  return { aside: at(0.6383, 0.1), ahead: at(0.5615, 0.3), back: at(0.9029, 0.6), turn: at(0.2743, 0.8), lean: at(0.5018, 0.45), arms: (i + seed) % ARMS };
}
const ARMS = 6, NOBODY = { aside: 0, ahead: 0, back: 0, turn: 0, lean: 0, arms: 0 };
/** The way of the person with these sizes; somebody who is in no group has none. */
export const wayOf = (d) => d.own ?? NOBODY;
/** What arms do that have nothing to do. A hand's `e` is where its elbow points (rig.mjs). */
function restingArms(d, habit) {
  const k = d.H / 1.72, at = (s, x, y, z, e) => ({ c: [s * x * k, y * k, z * k], ...(e && { e: [s * e[0], e[1], e[2]] }) });
  switch (habit) {
    case 1: return { handL: hang(d, -1), handR: at(1, 0.02, -0.3, 0.02, [1, 0, 0.5]) }; // a hand on the hip
    case 2: return { handL: at(-1, -0.16, -0.28, -0.2), handR: at(1, -0.18, -0.25, -0.22) }; // the arms crossed
    case 3: return { handL: at(-1, 0.03, -0.42, -0.1, [1, -0.2, 0.7]), handR: at(1, 0.03, -0.42, -0.1, [1, -0.2, 0.7]) }; // the hands in the pockets of the jacket
    case 4: return { handL: at(-1, -0.15, -0.44, -0.14), handR: at(1, -0.17, -0.43, -0.16) }; // one hand holds the other in front
    case 5: return { handL: at(-1, 0.02, -0.12, -0.24), handR: hang(d, 1) }; // a hand at the strap of a bag
    default: return { handL: hang(d, -1), handR: hang(d, 1) };
  }
}

/** How far behind the hips a foot is at `q` (in strides, -0.5 to 0.5): on the ground it goes back at the speed of the walk, so it stands still on the street; in the air it swings forward. */
function footBack(q) {
  const u = (((q + Math.PI / 2) / Math.PI) % 2 + 2) % 2;
  if (u >= 1) return u - 1.5;
  const a = u * u, b = a * u;
  return 0.5 * (2 * b - 3 * a + 1) + (b - 2 * a + u) - 0.5 * (3 * a - 2 * b) + (b - a);
}

/** Walking in place in the root frame; `ph` in cycles, `stride` the foot travel (m). */
export function walk(d, ph, o = {}) {
  const stride = o.stride ?? 0.58 * d.H / 1.72, a = ph * TAU, lift = o.lift ?? 0.085, w = wayOf(d);
  const step = (q) => [0, d.ankleY + lift * Math.pow(Math.max(0, Math.cos(q)), 1.6), stride * footBack(q)];
  const fl = step(a), fr = step(a + Math.PI);
  // (one goes on a narrow line and swings the arms, the next one goes wide and holds them near)
  const wide = d.hipHalf * (0.95 + 0.3 * w.aside), swing = (o.arms ?? 1) * (0.22 + 0.11 * w.turn) * stride / 0.58, out = 0.055 + 0.03 * w.ahead;
  fl[0] = -wide; fr[0] = wide;
  return {
    hipY: d.hipY * (0.982 + 0.008 * w.back - 0.012 * Math.sin(a) ** 2) - (o.crouch ?? 0), px: 0.03 * w.lean,
    pTurn: 0.07 * Math.sin(a), cTurn: -0.1 * Math.sin(a), cBend: o.lean ?? 0.03,
    footL: fl, footR: fr,
    handL: side(-1, out * d.H, -reach(d) * 0.95, 0.04 - swing * Math.sin(a)),
    handR: side(1, out * d.H, -reach(d) * 0.95, 0.04 + swing * Math.sin(a)),
  };
}
/** Running in place; `ph` in cycles. */
export function run(d, ph, o = {}) {
  const a = ph * TAU, stride = o.stride ?? 0.9 * d.H / 1.72;
  const step = (q) => {
    const swingPhase = Math.cos(q) > 0;
    return [0, d.ankleY + (swingPhase ? 0.26 * Math.pow(Math.cos(q), 1.2) : 0.02), stride * footBack(q)];
  };
  const fl = step(a), fr = step(a + Math.PI);
  fl[0] = -d.hipHalf * 0.9; fr[0] = d.hipHalf * 0.9;
  const pump = 0.2 * Math.sin(a);
  const arms = o.arms ?? 1;
  return {
    hipY: d.hipY * (0.95 + 0.035 * Math.abs(Math.cos(a))),
    pTurn: 0.09 * Math.sin(a), cTurn: -0.14 * Math.sin(a), cBend: o.lean ?? 0.16, hNod: -0.1,
    footL: fl, footR: fr, kneeL: undefined, kneeR: undefined,
    handL: arms ? side(-1, 0.1, -0.33, -0.12 - pump) : undefined,
    handR: arms ? side(1, 0.1, -0.33, -0.12 + pump) : undefined,
    elbowL: { c: [-0.4, -0.3, 0.8] }, elbowR: { c: [0.4, -0.3, 0.8] },
  };
}

/** Sitting on the grass. kind: 'cross' (cross-legged), 'knees' (knees up), 'legs' (legs out). */
export function sit(d, kind = 'cross', o = {}) {
  const y = 0.13 * d.H / 1.72 + d.ankleY * 0.2;
  const base = { hipY: y + 0.04, cBend: o.bend ?? 0.08, pBend: -0.12, pointL: 0.3, pointR: 0.3, ...sittingArms(d, y, kind) };
  if (kind === 'cross') return { ...base, footL: [0.16, 0.07, -0.34], footR: [-0.16, 0.07, -0.3], kneeL: [-1, 0.2, -0.4], kneeR: [1, 0.2, -0.4], toeL: 1.1, toeR: -1.1 };
  if (kind === 'knees') return { ...base, cBend: o.bend ?? 0.25, footL: [-0.16, d.ankleY, -0.48], footR: [0.16, d.ankleY, -0.48], kneeL: [-0.2, 1, -0.3], kneeR: [0.2, 1, -0.3], pointL: 0, pointR: 0 };
  return { ...base, cBend: o.bend ?? -0.05, footL: [-0.12, 0.06, -0.86], footR: [0.12, 0.06, -0.84], kneeL: [0, 1, -0.2], kneeR: [0, 1, -0.2], pointL: 0.1, pointR: 0.1 };
}
/** What the arms of somebody who sits on the grass do while they have nothing to do. */
function sittingArms(d, y, kind) {
  const k = d.H / 1.72, knee = (kind === 'knees' ? 0.5 : kind === 'legs' ? 0.16 : 0.24) * k, wide = kind === 'cross' ? 0.3 * k : 0.17 * k;
  switch (d.own ? d.own.arms : 0) {
    case 1: return { handL: [-0.27 * k, 0.05, 0.28 * k], handR: [0.27 * k, 0.05, 0.28 * k] }; // leans back on both hands
    case 2: return { handL: [-0.05 * k, y + 0.16 * k, -0.27 * k], handR: [0.05 * k, y + 0.19 * k, -0.27 * k] }; // in the lap
    case 3: return { handL: [-0.3 * k, 0.05, 0.16 * k], handR: [wide, knee, -0.32 * k] }; // one on the grass, one on the knee
    case 4: return { handL: [-wide, knee, -0.32 * k], handR: [wide, knee, -0.32 * k] }; // on the knees
    case 5: return { handL: [-wide, knee, -0.32 * k], handR: { c: [-0.14 * k, -0.24 * k, -0.2 * k] } }; // one on the knee, one round the other arm
    default: return {};
  }
}
/** Sitting on a bench seat `seat` metres high, the seat under the pelvis, feet on the ground in front. */
export function sitBench(d, o = {}) {
  const seat = o.seat ?? 0.44, knee = d.thigh * 0.92, w = wayOf(d);
  return {
    hipY: seat + 0.075, pz: 0.03, pBend: -0.06, cBend: o.bend ?? 0.06, seated: true,
    footL: [-0.14 - 0.04 * w.turn, d.ankleY, -knee - 0.04 + 0.08 * w.ahead], footR: [0.14 + 0.04 * w.aside, d.ankleY, -knee + 0.02 - 0.08 * w.ahead], kneeL: [-0.1, 0.6, -1], kneeR: [0.1, 0.6, -1], pointL: 0.1, pointR: 0.1,
    handL: [-0.17, seat + 0.17, -knee * 0.55], handR: [0.17, seat + 0.17, -knee * 0.55], ...benchArms(w.arms, seat, knee),
  };
}
/** What the arms of somebody on a bench do while they have nothing to do (0: on the thighs). */
function benchArms(habit, seat, knee) {
  switch (habit) {
    case 1: return { handL: side(-1, -0.16, -0.28, -0.2), handR: side(1, -0.18, -0.25, -0.22) }; // crossed
    case 2: return { handL: [-0.04, seat + 0.14, -knee * 0.82], handR: [0.04, seat + 0.16, -knee * 0.84] }; // between the knees
    case 3: return { handL: [-0.31, seat + 0.05, 0.02] }; // one on the bench
    case 4: return { handL: [-0.15, seat + 0.15, -knee * 0.92], handR: [0.15, seat + 0.15, -knee * 0.92] }; // on the knees
    case 5: return { handR: side(1, -0.2, -0.3, -0.18) }; // one across the lap
    default: return {};
  }
}
/** Hands and knees, torso level, facing -z. */
export function allFours(d, o = {}) {
  const hip = d.thigh + 0.06;
  return {
    hipY: hip, pBend: Math.PI / 2 - (o.tilt ?? 0.08), cBend: 0.02, hNod: -1.0,
    footL: [-d.hipHalf, 0.09, d.shin * 0.92], footR: [d.hipHalf, 0.09, d.shin * 0.92],
    kneeL: [0, -1, -0.2], kneeR: [0, -1, -0.2], pointL: 0.95, pointR: 0.95,
    handL: [-d.shoulderHalf * 0.95, 0.03, -d.torso * 0.96 - 0.02], handR: [d.shoulderHalf * 0.95, 0.03, -d.torso * 0.96 - 0.02],
    elbowL: [-0.2, 0, 0.4], elbowR: [0.2, 0, 0.4], ground: true,
  };
}
/** Kneeling upright (on both knees). */
export function kneel(d, o = {}) {
  return {
    hipY: d.thigh + 0.07, cBend: o.bend ?? 0.05,
    footL: [-d.hipHalf, 0.08, d.shin * 0.95], footR: [d.hipHalf, 0.08, d.shin * 0.95],
    kneeL: [0, -1, -0.1], kneeR: [0, -1, -0.1], pointL: 0.95, pointR: 0.95, ground: true,
  };
}
/** Lying on the back (head toward +z) or the side. */
export function lie(d, kind = 'back', o = {}) {
  const y = 0.11 * d.H / 1.72;
  if (kind === 'side') return {
    hipY: y + 0.05, pBend: -Math.PI / 2 + 0.05, pLean: Math.PI / 2 - 0.15, cBend: 0.05, hNod: 0.3,
    footL: [-0.05, 0.12, -0.9], footR: [0.05, 0.22, -0.78], kneeL: [0, 0.3, -1], kneeR: [0, 0.3, -1],
    pointL: 0.6, pointR: 0.6, ground: true,
  };
  return {
    hipY: y, pBend: -Math.PI / 2 + 0.04, cBend: o.bend ?? 0.04, hNod: o.nod ?? 0.35,
    footL: [-0.14, 0.07 + (o.kickL ?? 0), -0.9 + (o.kneesUp ?? 0)], footR: [0.14, 0.07 + (o.kickR ?? 0), -0.9 + (o.kneesUp ?? 0)],
    kneeL: [-0.2, 1, -0.3], kneeR: [0.2, 1, -0.3], pointL: 0.8, pointR: 0.8, ground: true,
  };
}

/** Laughing: a chuckle through the ribcage, head back, a hand on the belly. */
export function laugh(d, t, pose, o = {}) {
  const k = o.k ?? 1, c = 0.5 + 0.5 * Math.sin(t * 15.7) * Math.sin(t * 3.1 + 1);
  return {
    ...pose, cBend: (pose.cBend ?? 0) + k * (0.06 + 0.1 * c) * (o.fold ?? 1), hNod: (pose.hNod ?? 0) - k * (0.25 + 0.1 * c),
    mouth: k * (0.5 + 0.5 * c),
    ...(o.hands === false ? {} : laughingArms(wayOf(d), c)),
  };
}
/** One holds the belly and points, one hides the mouth, one slaps the thighs; and the same with the other hand. */
function laughingArms(w, c) {
  const s = w.arms < 3 ? 1 : -1, near = s > 0 ? 'handL' : 'handR', far = s > 0 ? 'handR' : 'handL', up = 0.05 * w.ahead;
  switch (w.arms % 3) {
    case 1: return { [near]: side(-s, 0.02 + up, -0.4 + up, -0.1), [far]: side(s, -0.16, 0.06 + 0.02 * c, -0.2) };
    case 2: return { [near]: side(-s, 0.04, -0.46 + 0.05 * c, -0.22), [far]: side(s, 0.06, -0.3 + 0.05 * c, -0.28) };
    default: return { [near]: side(-s, 0.12, -0.32, -0.24), [far]: side(s, 0.18, -0.12 + 0.05 * c, -0.3) };
  }
}
/** A wave of the right hand above the head. */
export function wave(d, t, pose, s = 1) {
  const w = Math.sin(t * 13);
  return { ...pose, [s > 0 ? 'handR' : 'handL']: side(s, 0.24 + 0.1 * w, 0.52, -0.06), [s > 0 ? 'elbowR' : 'elbowL']: { c: [s * 1, -0.2, 0.2] }, hTilt: s * 0.1 };
}
/** Pointing with one arm along a direction in the root frame (unit vector). */
export function pointAt(d, pose, dir, s = 1) {
  const r = reach(d) * 0.97, sh = [s * d.shoulderHalf, d.hipY + d.torso - d.shoulderDrop, 0];
  return { ...pose, [s > 0 ? 'handR' : 'handL']: [sh[0] + dir[0] * r, sh[1] + dir[1] * r, sh[2] + dir[2] * r] };
}

// --- dance moves --------------------------------------------------------------------------
export const DANCES = ['bounce', 'armsUp', 'robot', 'sprinkler', 'point', 'shuffle', 'airGuitar', 'sway', 'twist', 'raiseRoof'];
/** One dance move at beat time `b` (beats). Returns the pose and a turn of the whole body. */
export function dance(d, move, b, o = {}) {
  return ownReach(danced(d, move, b, o), wayOf(d), d.H / 1.72);
}
/** In the same move everybody holds their arms a little higher, lower or closer, and their back their own way. (k: a child's arms are shorter.
 *  Closer, never wider: on their way down both hands would pass the height of the shoulders far out, and for a moment that is a T.) */
function ownReach(pose, w, k) {
  for (const [hand, s, up] of [['handL', -1, w.back], ['handR', 1, w.aside]]) {
    const at = pose[hand];
    if (at?.c) pose[hand] = { ...at, c: [at.c[0] - s * Math.min(0.03 * k * (1 + w.turn), Math.max(0, s * at.c[0])), at.c[1] + 0.07 * k * up, at.c[2] + 0.04 * k * w.ahead] };
  }
  pose.cLean = (pose.cLean ?? 0) + 0.05 * w.lean;
  return pose;
}
function danced(d, move, b, o) {
  const w = wayOf(d);
  b += 0.16 * w.lean; // (nobody is on the beat to the hundredth of a second)
  const a = b * Math.PI, bob = Math.abs(Math.sin(a)), s1 = Math.sin(a), c1 = Math.cos(a), wide = d.hipHalf * (1.4 + 0.3 * w.turn), ahead = 0.05 * w.ahead;
  const base = { hipY: d.hipY * (0.965 - 0.035 * bob), px: 0.025 * w.aside, footL: [-wide, d.ankleY, 0.02 + ahead], footR: [wide, d.ankleY, -0.02 - ahead], hNod: 0.15 * bob - 0.05 };
  switch (move) {
    case 'armsUp': return { ...base, pLean: 0.06 * s1, cLean: 0.08 * s1, handL: side(-1, 0.2 + 0.12 * s1, 0.55, -0.05), handR: side(1, 0.2 - 0.12 * s1, 0.55, -0.05), hTilt: 0.15 * s1 };
    case 'robot': {
      const POSES = [[0.5, -0.1], [-0.2, 0.4], [0.3, 0.3], [-0.4, -0.2]], step = Math.floor(b), q = clamp((b - step) / 0.16, 0, 1);
      const to = POSES[((step % 4) + 4) % 4], from = POSES[(((step - 1) % 4) + 4) % 4], snap = [mix(from[0], to[0], q), mix(from[1], to[1], q)]; // (a jerk, not a jump)
      return { ...base, hipY: d.hipY * 0.98, cTurn: 0.25 * snap[0], hTurn: 0.6 * snap[1],
        handL: side(-1, 0.1, -0.24 + 0.16 * snap[0], -0.4), handR: side(1, 0.1, -0.24 - 0.16 * snap[1], -0.4), elbowL: { c: [-1, 0, 0] }, elbowR: { c: [1, 0, 0] } };
    }
    case 'sprinkler': {
      const u = ((b % 8) + 8) % 8, sweep = u < 7 ? u / 7 : 1 - smooth(u - 7); // (and quickly back)
      return { ...base, cTurn: -0.6 + 1.2 * sweep, hTurn: -0.2 + 0.4 * sweep, handL: side(-1, 0.05, 0.25, 0.1), elbowL: { c: [-1, 0.5, 0] }, handR: side(1, 0.6, 0.05 + 0.05 * Math.sin(b * TAU * 2), -0.15) };
    }
    case 'point': {
      const up = 0.5 + 0.5 * Math.tanh(4 * s1); // (up on one beat and down on the next, and quick between them)
      return { ...base, pLean: 0.1 * s1, handR: side(1, mix(-0.15, 0.35, up), mix(-0.5, 0.5, up), mix(-0.2, -0.25, up) - 0.7 * up * (1 - up)), handL: side(-1, 0.18, -0.35, -0.05), hTurn: 0.6 * up - 0.3 };
    }
    case 'shuffle': {
      const k = Math.sin(b * Math.PI * 2);
      return { ...base, footL: [-d.hipHalf * (1.1 + 0.6 * k), d.ankleY + 0.04 * Math.max(0, k), 0.1 * k], footR: [d.hipHalf * (1.1 - 0.6 * k), d.ankleY + 0.04 * Math.max(0, -k), -0.1 * k], toeL: 0.5 * k, toeR: -0.5 * k, handL: side(-1, 0.15, -0.3, -0.2 + 0.1 * k), handR: side(1, 0.15, -0.3, -0.2 - 0.1 * k) };
    }
    case 'airGuitar': {
      const strum = Math.sin(b * TAU * 2);
      return { ...base, cBend: 0.15 + 0.1 * bob, hNod: 0.35 * bob, handL: side(-1, 0.45, -0.1, -0.35), elbowL: { c: [-1, -0.3, 0] }, handR: side(1, -0.2, -0.38 + 0.08 * strum, -0.25) };
    }
    case 'sway': {
      const sw = Math.sin(b * Math.PI * 0.5);
      return { ...base, hipY: d.hipY * 0.975, pLean: 0.08 * sw, cLean: -0.12 * sw, hTilt: 0.2 * sw,
        handL: side(-1, 0.14 + 0.06 * Math.sin(b * 1.4), -0.3 + 0.16 * Math.sin(b * 1.1), -0.24), handR: side(1, 0.14 + 0.06 * Math.sin(b * 1.3 + 2), -0.3 + 0.16 * Math.sin(b * 1.1 + 1.6), -0.24), turn: 0.4 * Math.sin(b * 0.31) };
    }
    case 'twist': return { ...base, hipY: d.hipY * (0.93 + 0.03 * s1), pTurn: 0.45 * s1, cTurn: -0.3 * s1, footL: [-d.hipHalf * 1.3, d.ankleY, 0], footR: [d.hipHalf * 1.3, d.ankleY, 0], toeL: 0.5 * s1, toeR: 0.5 * s1, handL: side(-1, 0.25, -0.2, -0.25 - 0.1 * s1), handR: side(1, 0.25, -0.2, -0.25 + 0.1 * s1) };
    case 'raiseRoof': return { ...base, handL: side(-1, 0.25, 0.1 + 0.3 * bob, -0.1), handR: side(1, 0.25, 0.1 + 0.3 * bob, -0.1), elbowL: { c: [-1, -0.2, 0] }, elbowR: { c: [1, -0.2, 0] } };
    default: return { ...base, pTurn: 0.12 * s1, handL: side(-1, 0.12, -0.35 + 0.15 * bob, -0.2), handR: side(1, 0.12, -0.35 + 0.15 * (1 - bob), -0.2), elbowL: { c: [-0.6, -0.4, 0.6] }, elbowR: { c: [0.6, -0.4, 0.6] } };
  }
}

/** Blend two poses (numbers and target arrays; a missing value takes the other pose's). */
export function blendPose(a, b, t, d) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const va = a[k] ?? defaultOf(k, d), vb = b[k] ?? defaultOf(k, d);
    if (typeof va === 'number' && typeof vb === 'number') out[k] = mix(va, vb, t);
    else if (Array.isArray(va) && Array.isArray(vb)) out[k] = [mix(va[0], vb[0], t), mix(va[1], vb[1], t), mix(va[2], vb[2], t)];
    else if (va?.c && vb?.c) {
      out[k] = { c: [mix(va.c[0], vb.c[0], t), mix(va.c[1], vb.c[1], t), mix(va.c[2], vb.c[2], t)] };
      if (va.e || vb.e) { const q = k === 'handL' ? -1 : 1, plain = [0.35 * q, -0.1, 0.9], ea = va.e ?? plain, eb = vb.e ?? plain; out[k].e = [mix(ea[0], eb[0], t), mix(ea[1], eb[1], t), mix(ea[2], eb[2], t)]; }
    }
    else if (va == null || vb == null) out[k] = va ?? vb;
    else out[k] = t < 0.5 ? va : vb;
  }
  return out;
}
function defaultOf(k, d) {
  if (k === 'hipY') return d.hipY;
  if (k === 'handL' || k === 'handR') return hang(d, k === 'handL' ? -1 : 1);
  if (k === 'footL') return [-d.hipHalf, d.ankleY, 0];
  if (k === 'footR') return [d.hipHalf, d.ankleY, 0];
  if (k === 'ground') return false;
  if (/^(knee|elbow)[LR]$/.test(k)) return undefined;
  return 0;
}
export { smooth, clamp, mix, TAU };
