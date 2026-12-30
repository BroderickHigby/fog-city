// A small human rig for park-life: body proportions, and a pose solver that turns a pose
// description (pelvis, chest and head angles, hand and foot targets) into joint positions.
// Pure math, no three.js: the instanced figures (figures.js) and the skinned near bodies
// (near-bodies.js) both draw from the same joints, so a person moves the same way in both tiers.
//
// Frame: metres, the person's root on the ground between the feet, +y up, the person faces -z,
// their right hand is at +x. Angles follow the game's compass sense: a positive turn is to the
// right (clockwise seen from above), a positive bend leans forward, a positive lean tips right.
// Proportions are standard adult anthropometry (joint heights as fractions of stature).

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** Rotation matrices: 9 numbers, row-major. R = Ry(-turn) * Rx(-bend) * Rz(-lean). */
export function rot(turn = 0, bend = 0, lean = 0) {
  const cy = Math.cos(-turn), sy = Math.sin(-turn), cx = Math.cos(-bend), sx = Math.sin(-bend), cz = Math.cos(-lean), sz = Math.sin(-lean);
  // Ry * Rx
  const a00 = cy, a01 = sy * sx, a02 = sy * cx;
  const a10 = 0, a11 = cx, a12 = -sx;
  const a20 = -sy, a21 = cy * sx, a22 = cy * cx;
  // (Ry*Rx) * Rz
  return [
    a00 * cz + a01 * sz, -a00 * sz + a01 * cz, a02,
    a10 * cz + a11 * sz, -a10 * sz + a11 * cz, a12,
    a20 * cz + a21 * sz, -a20 * sz + a21 * cz, a22,
  ];
}
export function mul(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
export const apply = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * Body proportions for a person of `height` metres. build -1 (slim) to 1 (broad); child true
 * gives a child's larger head and shorter legs.
 */
export function bodyDims({ height = 1.72, build = 0, child = false } = {}) {
  const H = height, b = clamp(build, -1, 1);
  const legShare = child ? 0.47 : 0.53;
  const hipY = H * legShare;
  const thigh = hipY * 0.478, shin = hipY * 0.452;
  const ankleY = hipY - thigh - shin;
  const headR = H * (child ? 0.083 : 0.066);
  const neck = H * (child ? 0.025 : 0.04);
  const torso = H - hipY - neck - headR * 2.05;
  return {
    H, child, build: b, hipY, thigh, shin, ankleY,
    hipHalf: H * (0.052 + 0.008 * b),
    torso, neck, headR,
    shoulderHalf: H * (child ? 0.105 : 0.118 + 0.01 * b),
    shoulderDrop: torso * 0.1,
    upperArm: H * (child ? 0.165 : 0.172),
    forearm: H * (child ? 0.15 : 0.155),
    hand: H * 0.055,
    footLen: H * 0.15,
    girth: 1 + 0.18 * b,
  };
}

// Two-bone IK: root a, target t, segment lengths l1, l2 and a pole direction. Returns [mid, end].
export function twoBone(a, t, l1, l2, pole) {
  let d = sub(t, a);
  const dist = clamp(len(d), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-4);
  d = norm(d);
  let p = sub(pole, scale(d, dot(pole, d)));
  if (len(p) < 1e-6) p = Math.abs(d[1]) < 0.9 ? sub([0, 1, 0], scale(d, d[1])) : sub([1, 0, 0], scale(d, d[0]));
  p = norm(p);
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const mid = add(add(a, scale(d, along)), scale(p, h));
  return [mid, add(a, scale(d, dist))];
}

/** A standing pose: everything at rest. */
export function restPose(dims) {
  return { hipY: dims.hipY * 0.995 };
}

/**
 * Solve a pose. Hand targets: an array is in the root frame; { c: [x, y, z] } is relative to the
 * shoulder in the chest frame. Foot targets are ankle positions in the root frame. Missing hands
 * hang at the sides, missing feet stand under the hips.
 */
export function solvePose(dims, pose = {}) {
  const d = dims;
  const P = [pose.px ?? 0, pose.hipY ?? d.hipY * 0.995, pose.pz ?? 0];
  const Rp = rot(pose.pTurn ?? 0, pose.pBend ?? 0, pose.pLean ?? 0);
  const Rc = mul(Rp, rot(pose.cTurn ?? 0, pose.cBend ?? 0, pose.cLean ?? 0));
  const Rh = mul(Rc, rot(pose.hTurn ?? 0, pose.hNod ?? 0, pose.hTilt ?? 0));
  const hipL = add(P, apply(Rp, -d.hipHalf, 0, 0)), hipR = add(P, apply(Rp, d.hipHalf, 0, 0));
  const neck = add(P, apply(Rc, 0, d.torso, 0));
  const shL = add(neck, apply(Rc, -d.shoulderHalf, -d.shoulderDrop, 0));
  const shR = add(neck, apply(Rc, d.shoulderHalf, -d.shoulderDrop, 0));
  const head = add(neck, apply(Rh, 0, d.neck + d.headR, -0.1 * d.headR));
  const reach = d.upperArm + d.forearm;
  const hand = (side, sh, spec, pole) => {
    let t;
    if (!spec) t = add(sh, apply(Rc, side * 0.035 * d.H, -reach * 0.985, 0.012 * d.H));
    else if (Array.isArray(spec)) t = spec;
    else t = add(sh, apply(Rc, spec.c[0], spec.c[1], spec.c[2]));
    const p = pole ? (Array.isArray(pole) ? pole : apply(Rc, pole.c[0], pole.c[1], pole.c[2])) : apply(Rc, side * 0.35, -0.1, 0.9);
    return twoBone(sh, t, d.upperArm, d.forearm, p);
  };
  // (a hand that is somebody's own habit brings its elbow along, moves.mjs ownWay: so an act that takes the hand takes the elbow too)
  const elbow = (own, spec) => own ?? (spec?.e ? { c: spec.e } : undefined);
  const [elL, wrL] = hand(-1, shL, pose.handL, elbow(pose.elbowL, pose.handL));
  const [elR, wrR] = hand(1, shR, pose.handR, elbow(pose.elbowR, pose.handR));
  const foot = (side, hip, spec, pole) => {
    const t = spec ?? [hip[0], d.ankleY, hip[2]];
    const p = pole ?? apply(Rp, side * 0.08, 0, -1);
    const r = twoBone(hip, t, d.thigh, d.shin, p);
    // a knee never bends into the ground: take the other bend
    return r[0][1] < 0.04 && hip[1] > 0.04 ? twoBone(hip, t, d.thigh, d.shin, [-p[0], -p[1], -p[2]]) : r;
  };
  const [knL, anL] = foot(-1, hipL, pose.footL, pose.kneeL);
  const [knR, anR] = foot(1, hipR, pose.footR, pose.kneeR);
  // Feet point along their own turn (or the pelvis), tipping down with pose.pointL/R (0..1).
  const toe = (side, an, yaw, point) => {
    const pelvisYaw = pose.pTurn ?? 0;
    const a = (yaw ?? 0) + pelvisYaw + side * 0.12;
    const drop = clamp(point ?? 0, 0, 1) * 1.1, reach = d.footLen * Math.cos(drop);
    return add(an, [Math.sin(a) * reach, -d.ankleY * 0.7 - d.footLen * Math.sin(drop) * 0.9, -Math.cos(a) * reach]);
  };
  const toL = toe(-1, anL, pose.toeL, pose.pointL), toR = toe(1, anR, pose.toeR, pose.pointR);
  return { P, Rp, Rc, Rh, hipL, hipR, neck, shL, shR, head, elL, elR, wrL, wrR, knL, knR, anL, anR, toL, toR, mouth: pose.mouth ?? 0 };
}

/** The lowest point of a solved pose (feet, knees, hands, head), for resting bodies on the ground. */
export function lowestPoint(j, dims) {
  let y = Math.min(j.anL[1] - dims.ankleY, j.anR[1] - dims.ankleY, j.toL[1] - 0.03, j.toR[1] - 0.03, j.knL[1] - 0.06, j.knR[1] - 0.06, j.head[1] - dims.headR);
  y = Math.min(y, j.wrL[1] - 0.04, j.wrR[1] - 0.04, j.P[1] - 0.1);
  return y;
}

// --- deterministic numbers -----------------------------------------------------------------
/** 32-bit integer hash (murmur3 finaliser). */
export function hash32(...values) {
  let h = 0x9e3779b9;
  for (const v of values) {
    h = Math.imul(h ^ (typeof v === 'number' ? Math.floor(v * 1000) | 0 : strHash(String(v))), 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  }
  return h >>> 0;
}
function strHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h | 0; }
/** A number in [0, 1) from the hash of the values. */
export const rand = (...values) => hash32(...values) / 4294967296;
/** A seeded stream of numbers in [0, 1). */
export function stream(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let v = Math.imul(s ^ (s >>> 15), 1 | s); v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v; return ((v ^ (v >>> 14)) >>> 0) / 4294967296; };
}
