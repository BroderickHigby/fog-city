// Posing the rider on the Rocketbox skeleton (public/models/crowd, Bip01_* bones) for a sample of
// the boarding choreography (choreography.mjs). Pure three.js math: no DOM, network or clock.
//
// The pose is built in layers, each frame, in the frame of the rider root's parent (the occupants
// group: the cab frame under the sprung body):
// 1. the base: the character's standing idle blended toward the occupants' seated pose (`seat`);
// 2. the root turned to the facing and moved so the hip joints land on the hips target;
// 3. the spine bent forward, sideways and twisted, the neck and head ducked and turned;
// 4. two-bone IK puts each ankle on its target, the knee toward the facing, the sole flat;
// 5. two-bone IK puts each palm on its grip (a point and a hand frame), weighted by the reach;
// 6. the occupants' exact seated pose over everything by `exact`, the walker's last pose by `from`.
import * as T from 'three';

// ---------------------------------------------------------------- pose snapshots
/**
 * Every bone's local position, rotation and scale under `root`, and the root's own transform.
 * The occupants module takes two per rider body: the standing idle and the seated pose.
 */
export function snapshotPose(root) {
  const bones = [];
  root.traverse((o) => { if (o.isBone) bones.push(o); });
  const n = bones.length, pos = new Float32Array(n * 3), quat = new Float32Array(n * 4), scale = new Float32Array(n * 3);
  bones.forEach((b, i) => { b.position.toArray(pos, i * 3); b.quaternion.toArray(quat, i * 4); b.scale.toArray(scale, i * 3); });
  return Object.freeze({ names: Object.freeze(bones.map((b) => b.name)), pos, quat, scale,
    rootPos: root.position.clone(), rootQuat: root.quaternion.clone() });
}
/** The bones of `root` in a snapshot's order (null where the root lacks one). */
export function boneList(root, snap) {
  const map = new Map();
  root.traverse((o) => { if (o.isBone) map.set(o.name, o); });
  return snap.names.map((n) => map.get(n) ?? null);
}
/** Put a snapshot's bone transforms (not the root's) on `bones`. */
export function applyPose(bones, snap) {
  bones.forEach((b, i) => { if (!b) return; b.position.fromArray(snap.pos, i * 3); b.quaternion.fromArray(snap.quat, i * 4); b.scale.fromArray(snap.scale, i * 3); });
}
/** A pose as plain arrays (same layout as a snapshot), read from `bones` and a root transform. */
export function readPose(bones, rootPos, rootQuat, out = null) {
  const n = bones.length;
  out ??= { pos: new Float32Array(n * 3), quat: new Float32Array(n * 4), scale: new Float32Array(n * 3),
    rootPos: new T.Vector3(), rootQuat: new T.Quaternion() };
  bones.forEach((b, i) => { if (!b) return; b.position.toArray(out.pos, i * 3); b.quaternion.toArray(out.quat, i * 4); b.scale.toArray(out.scale, i * 3); });
  out.rootPos.copy(rootPos); out.rootQuat.copy(rootQuat);
  return out;
}
const _qa = new T.Quaternion(), _qb = new T.Quaternion();
/** Blend the current pose of `bones` (and root `r`) toward `pose` by w (0 keeps it, 1 is `pose`). */
export function blendToward(bones, r, pose, w) {
  if (!(w > 0)) return;
  const k = Math.min(1, w);
  bones.forEach((b, i) => {
    if (!b) return;
    _qa.fromArray(pose.quat, i * 4); b.quaternion.slerp(_qa, k);
    b.position.x += (pose.pos[i * 3] - b.position.x) * k;
    b.position.y += (pose.pos[i * 3 + 1] - b.position.y) * k;
    b.position.z += (pose.pos[i * 3 + 2] - b.position.z) * k;
  });
  r.position.lerp(pose.rootPos, k); r.quaternion.slerp(pose.rootQuat, k);
}

// ---------------------------------------------------------------- bones and IK helpers
const LIMB = (s) => [s + '_Thigh', s + '_Calf', s + '_Foot', s + '_Toe0', s + '_Clavicle', s + '_UpperArm', s + '_Forearm', s + '_Hand',
  s + '_Finger0', s + '_Finger01', s + '_Finger02', ...[1, 2, 3, 4].flatMap((f) => [s + '_Finger' + f, s + '_Finger' + f + '1', s + '_Finger' + f + '2'])];
const NAMES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...LIMB('L'), ...LIMB('R')];
/** The Rocketbox bones under `root`, keyed without the Bip01_ prefix; throws on another rig. */
export function rocketboxBones(root) {
  const out = {};
  for (const n of NAMES) {
    const bone = root.getObjectByName('Bip01_' + n);
    if (!bone) throw Error('Not a Rocketbox skeleton: missing Bip01_' + n);
    out[n] = bone;
  }
  return out;
}

const _a = new T.Vector3(), _b = new T.Vector3(), _c = new T.Vector3(), _d = new T.Vector3(), _e = new T.Vector3();
const _q = new T.Quaternion(), _q2 = new T.Quaternion(), _m = new T.Matrix4();
const pos = (o, v) => v.setFromMatrixPosition(o.matrixWorld);

/** Rotate `bone` (a world-space swing, its roll kept) so the line to `child` points along `dir`. */
function aim(bone, child, dir) {
  pos(child, _a).sub(pos(bone, _b));
  if (_a.lengthSq() < 1e-12 || dir.lengthSq() < 1e-12) return;
  _q.setFromUnitVectors(_a.normalize(), _c.copy(dir).normalize());
  bone.getWorldQuaternion(_q2).premultiply(_q);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateWorldMatrix(false, true);
}
/** Set a bone's world rotation from its local X (along the bone) and local Y, given in world space. */
function orient(bone, x, y) {
  _a.copy(x).normalize(); _b.copy(y).addScaledVector(_a, -_a.dot(y)).normalize(); _c.crossVectors(_a, _b);
  _m.makeBasis(_a, _b, _c); _q2.setFromRotationMatrix(_m);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateWorldMatrix(false, true);
}
/** Turn a bone about a world axis by `angle` (rad), keeping the rest of its pose. */
function turn(bone, axis, angle) {
  if (!angle) return;
  _q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2).premultiply(_q);
  bone.parent.getWorldQuaternion(_q).invert();
  bone.quaternion.copy(_q.multiply(_q2));
  bone.updateWorldMatrix(false, true);
}
const _s = new T.Vector3(), _to = new T.Vector3(), _pv = new T.Vector3(), _elbow = new T.Vector3();
/**
 * Two-bone IK: `upper` (hip or shoulder), `fore` (knee or elbow), `end` (ankle or wrist) to `target`,
 * bending toward `pole` (a world direction). Out of reach, the limb points at it nearly straight.
 */
function reach(upper, fore, end, target, pole) {
  pos(upper, _s); const la = pos(fore, _d).distanceTo(_s), lb = pos(end, _e).distanceTo(_d);
  _to.subVectors(target, _s);
  const d = Math.min(Math.max(_to.length(), Math.abs(la - lb) + 1e-3), la + lb - 1e-3);
  _to.normalize(); _pv.copy(pole).addScaledVector(_to, -_to.dot(pole));
  if (_pv.lengthSq() < 1e-10) _pv.set(0, 1, 0).addScaledVector(_to, -_to.y);
  _pv.normalize();
  const cosA = (la * la + d * d - lb * lb) / (2 * la * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _elbow.copy(_to).multiplyScalar(la * cosA).addScaledVector(_pv, la * sinA).add(_s);
  aim(upper, fore, _elbow.sub(_s));
  aim(fore, end, _e.copy(target).sub(pos(fore, _d)));
}
/** The palm point is this far along the hand (x) and toward the palm (y) from the wrist joint (seat-pose.mjs PALM). */
export const PALM = Object.freeze({ along: 0.085, in: 0.03 });
/** The palm point of a posed hand bone, in the root's parent frame. */
export function palmPoint(hand, out = new T.Vector3()) {
  const e = hand.matrixWorld.elements;
  return hand.getWorldPosition(out).addScaledVector(_a.set(e[0], e[1], e[2]).normalize(), PALM.along)
    .addScaledVector(_b.set(e[4], e[5], e[6]).normalize(), PALM.in);
}
function curlFingers(b, s, curl) {
  if (!curl) return;
  for (const f of [1, 2, 3, 4]) {
    const k = curl * (1 + 0.08 * (f - 1));
    b[s + '_Finger' + f].rotateZ(k * 0.85); b[s + '_Finger' + f + '1'].rotateZ(k * 1.1); b[s + '_Finger' + f + '2'].rotateZ(k * 0.8);
  }
  b[s + '_Finger01'].rotateZ(curl * 0.35); b[s + '_Finger02'].rotateZ(curl * 0.3);
  b[s + '_Hand'].updateWorldMatrix(false, true);
}

// ---------------------------------------------------------------- skinned vertices
const _v = new T.Vector3();
const LEADS = new WeakMap();
function leads(o) {
  let l = LEADS.get(o.geometry);
  if (!l) {
    const si = o.geometry.getAttribute('skinIndex'), sw = o.geometry.getAttribute('skinWeight');
    l = new Uint16Array(si.count);
    for (let i = 0; i < si.count; i++) { let lead = 0, w = -1; for (let k = 0; k < 4; k++) { const wk = sw.getComponent(i, k); if (wk > w) { w = wk; lead = si.getComponent(i, k); } } l[i] = lead; }
    LEADS.set(o.geometry, l);
  }
  return l;
}
/** Every posed vertex of the skinned meshes under `root`, in the frame of `root`'s parent, with its lead bone's name. */
export function eachVertex(root, fn) {
  const parent = root.parent;
  const inv = parent ? new T.Matrix4().copy(parent.matrixWorld).invert() : null;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const n = o.geometry.getAttribute('position').count, lead = leads(o), bones = o.skeleton.bones;
    for (let i = 0; i < n; i++) { o.getVertexPosition(i, _v); _v.applyMatrix4(o.matrixWorld); if (inv) _v.applyMatrix4(inv); fn(_v, bones[lead[i]].name, i); }
  });
}

// ---------------------------------------------------------------- the rider rig
const UP = new T.Vector3(0, 1, 0);
const hipCentre = (b, out) => pos(b.L_Thigh, out).add(pos(b.R_Thigh, _e)).multiplyScalar(0.5);

/**
 * Prepare the rider `root` (a compacted Rocketbox body, its parent the cab frame) for boarding.
 * `stand` and `seated` are snapshotPose() of its standing idle and of the occupants' seated pose
 * (with the seated root transform). Measures what the choreography needs, once.
 */
export function createRiderRig(root, { stand, seated }) {
  const b = rocketboxBones(root), list = boneList(root, stand);
  const parent = root.parent; parent?.remove(root);
  const keep = readPose(list, root.position, root.quaternion);
  // The standing idle at the origin, facing -Z.
  applyPose(list, stand); root.position.set(0, 0, 0); root.quaternion.identity(); root.updateMatrixWorld(true);
  let sole = Infinity;
  eachVertex(root, (v, bone) => { if (/L_Foot|L_Toe/.test(bone) && v.y < sole) sole = v.y; });
  const ankleL = pos(b.L_Foot, new T.Vector3()), ankleR = pos(b.R_Foot, new T.Vector3()), toe = pos(b.L_Toe0, new T.Vector3());
  const hip = hipCentre(b, new T.Vector3());
  // The head's outline (hair included) as its extreme points in 13 directions over the upper
  // hemisphere, in the head bone's own frame: wherever the head turns, the highest is among them.
  const headInv = new T.Matrix4().copy(b.Head.matrixWorld).invert(), dirs = [];
  for (const el of [Math.PI / 2, 1.0, 0.45]) for (let k = 0, n = el === Math.PI / 2 ? 1 : 6; k < n; k++) {
    const az = (k / n) * Math.PI * 2;
    dirs.push(new T.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)));
  }
  const best = dirs.map(() => ({ d: -Infinity, p: new T.Vector3() })), neckY = pos(b.Neck, new T.Vector3()).y;
  eachVertex(root, (v, bone) => {
    if (bone !== 'Bip01_Head' || v.y < neckY) return;
    dirs.forEach((d, i) => { const k = v.dot(d); if (k > best[i].d) { best[i].d = k; best[i].p.copy(v); } });
  });
  const headPoints = best.filter((x) => Number.isFinite(x.d)).map((x) => x.p.clone().applyMatrix4(headInv));
  const standParams = {
    sole,
    hipH: hip.y - sole, ankleH: ankleL.y - sole,
    toeLength: toe.distanceTo(ankleL),
    toePitch: Math.atan2(toe.y - ankleL.y, Math.hypot(toe.x - ankleL.x, toe.z - ankleL.z)),
    // the hips over the feet centre (the walker's position), and each ankle from it, facing -Z
    hipXZ: new T.Vector2(hip.x, hip.z),
    feet: { L: ankleL.clone().setY(ankleL.y - sole), R: ankleR.clone().setY(ankleR.y - sole) },
  };
  // The seated pose where the occupants put it.
  applyPose(list, seated); root.position.copy(seated.rootPos); root.quaternion.copy(seated.rootQuat); root.updateMatrixWorld(true);
  const seatParams = { hip: hipCentre(b, new T.Vector3()), feet: { L: pos(b.L_Foot, new T.Vector3()), R: pos(b.R_Foot, new T.Vector3()) } };
  // Back to what it was.
  applyPose(list, keep); root.position.copy(keep.rootPos); root.quaternion.copy(keep.rootQuat);
  parent?.add(root); root.updateMatrixWorld(true);
  return { root, bones: b, list, stand, seated, standParams, seatParams, headPoints, scratch: null, from: null };
}

// ---------------------------------------------------------------- reach assist
/** The arm reaches this share of its length at most (a straight arm looks locked). */
export const REACH_SHARE = 0.965;
/** The most the torso bends further toward a grip (rad). */
export const ASSIST_MAX = 0.45;
/** The most the hips sink further (knees bend) toward a grip while standing (m). */
export const DROP_MAX = 0.14;
const _hipT = new T.Vector3();
const _sh = new T.Vector3(), _gw = new T.Vector3(), _dir = new T.Vector3(), _axis = new T.Vector3(), _gx = new T.Vector3(), _gy = new T.Vector3();
/** The wrist target of a grip {p, x, y} into `out`. */
function wristOf(h, out) {
  _gx.copy(h.x).normalize(); _gy.copy(h.y).addScaledVector(_gx, -_gx.dot(h.y)).normalize();
  return out.copy(h.p).addScaledVector(_gx, -PALM.along).addScaledVector(_gy, -PALM.in);
}
/** How far (m) hand `s`'s shoulder is beyond the reach of its grip, and the direction (into _dir). */
function shortfall(rig, s, h) {
  const b = rig.bones, arm = rig.armLength[s];
  pos(b[s + '_UpperArm'], _sh); wristOf(h, _gw);
  _dir.subVectors(_gw, _sh);
  return _dir.length() - REACH_SHARE * arm;
}
const smoothW = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const _sq0 = new T.Quaternion(), _sq1 = new T.Quaternion();
/**
 * Bend for a grip the arm cannot quite reach, as if the reach were full, then scaled by the reach's
 * weight: the assist grows and fades with the reach, so nothing jumps when a hand lets go.
 */
function reachAssist(rig, f, up) {
  rig.assist = { lean: 0, drop: 0 };
  // The open-cab vault has its own crouch, release and free-flight arc. A
  // receding palm must let go when the legs launch, not pull the head back
  // toward a rail that is now beyond arm's reach.
  if (f.vaultEntry) return;
  const b = rig.bones;
  rig.armLength ??= Object.fromEntries(SIDES.map(([s]) => {
    const a = pos(b[s + '_UpperArm'], new T.Vector3()), e = pos(b[s + '_Forearm'], new T.Vector3()), w = pos(b[s + '_Hand'], new T.Vector3());
    return [s, a.distanceTo(e) + e.distanceTo(w)];
  }));
  let weight = 0;
  // (only the door's grips: a hand on the knee or the cushion goes with the body)
  const assisted = (h) => h && h.w > 0 && h.p && !h.knee && h.at !== 'seatEdge';
  for (const [s] of SIDES) { const h = f.hands[s]; if (assisted(h)) weight = Math.max(weight, h.w); }
  if (!(weight > 0)) return;
  _sq0.copy(b.Spine.quaternion); _sq1.copy(b.Spine1.quaternion);
  // Standing, the knees bend first (the head stays clear of the glass); then the torso bends.
  const standing = f.seat < 0.1;
  const target = _hipT.copy(f.hips);
  let total = 0, drop = 0;
  for (let i = 0; i < 10 && total < ASSIST_MAX; i++) {
    let worst = 0, side = null;
    for (const [s] of SIDES) { const h = f.hands[s]; if (!assisted(h)) continue; const d = shortfall(rig, s, h); if (d > worst) { worst = d; side = s; } }
    if (!side || worst < 0.002) break;
    if (standing && drop < DROP_MAX) {
      const d = Math.min(DROP_MAX - drop, worst + 0.004);
      drop += d; target.addScaledVector(up, -d);
    } else {
      // bend the torso toward the grip: about the horizontal axis across the shoulder-to-wrist line
      shortfall(rig, side, f.hands[side]);
      _dir.addScaledVector(up, -_dir.dot(up));
      if (_dir.lengthSq() < 1e-8) break;
      _axis.crossVectors(up, _dir.normalize());
      const step = Math.min(ASSIST_MAX - total, worst * 1.5 + 0.01);
      turn(b.Spine, _axis, step * 0.6); turn(b.Spine1, _axis, step * 0.4);
      total += step;
    }
    rig.root.updateMatrixWorld(true);
    hipCentre(b, _hip);
    rig.root.position.add(_t.copy(target).sub(_hip)); rig.root.updateMatrixWorld(true);
  }
  // scale it by the reach's weight
  const k = smoothW(weight);
  if (k < 1) {
    b.Spine.quaternion.slerp(_sq0, 1 - k); b.Spine1.quaternion.slerp(_sq1, 1 - k);
    target.copy(f.hips).addScaledVector(up, -drop * k);
    rig.root.updateMatrixWorld(true);
    hipCentre(b, _hip);
    rig.root.position.add(_t.copy(target).sub(_hip)); rig.root.updateMatrixWorld(true);
  }
  rig.assist = { lean: total * k, drop: drop * k };
}

// ---------------------------------------------------------------- headroom
/**
 * The underside of the cab over the curbside rear opening, as a height for the head's highest
 * point at (x, z), cab frame; Infinity where nothing is overhead. Measured from cab.glb: the
 * headliner over the rear seat (1.398 at its outboard edge, x 0.70), the cant rail's lip over the
 * opening (1.245 from x 0.73 to 0.82), open sky beyond the tumblehome (x > 0.92). Piecewise
 * linear in x, so the bend it asks for changes smoothly as the head moves.
 */
export function ceilingOver(x, z) {
  const OPEN = 1.8;
  const pts = [[0.6, 1.415], [0.68, 1.398], [0.73, 1.245], [0.82, 1.245], [0.92, OPEN]];
  let y = OPEN;
  if (x <= pts[0][0]) y = 1.42;
  else for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; y = y0 + (y1 - y0) * (x - x0) / (x1 - x0); break; }
  // over the opening (z 0.3 to 1.0); it fades to open sky over 10 cm either side
  const outside = Math.max(0, 0.3 - z, z - 1.0), k = Math.min(1, outside / 0.1);
  return y + (OPEN - y) * k * k * (3 - 2 * k);
}
/** The head's points stay this far under the ceiling. */
export const HEAD_CLEAR = 0.012;
/** The most the upper back and head bend further for headroom (rad). */
export const DUCK_MAX = 0.6;
const _hp = new T.Vector3();
/**
 * The cab's right side, as the least x the head may have at height y beside it (cab.glb, measured
 * at z 0.3 to 1.5): the body to the belt (0.92), the side glass tumbling in to 0.80 at the cant
 * rail, and over the roof's edge and drip rail (to 1.52 m) the head keeps outside x 0.90.
 */
export function sideAt(y, z) {
  if (y > 1.52) return -Infinity;
  if (y > 1.38) return z > -0.8 && z < 1.15 ? 0.9 : -Infinity;
  if (z < 0.3 || z > 2.0) return -Infinity;
  if (y <= 0.95) return 0.93;
  if (y <= 1.05) return 0.93 - (y - 0.95) * 0.7;
  return 0.86 - (y - 1.05) * 0.18;
}
/** How far the head is over the ceiling, and into the cab's side from outside (m; below 0 is clear). */
function headExcess(rig) {
  let ceil = -Infinity, side = -Infinity;
  for (const p of rig.headPoints) {
    _hp.copy(p).applyMatrix4(rig.bones.Head.matrixWorld);
    // (the ceiling averaged over 20 cm in x: the cant rail's 15 cm step asks for a bend that grows
    // over a few frames, not in one)
    let c = 0;
    for (const dx of [-0.1, -0.05, 0, 0.05, 0.1]) c += ceilingOver(_hp.x + dx, _hp.z);
    ceil = Math.max(ceil, _hp.y + HEAD_CLEAR - c / 5);
    if (_hp.x > 0.8) side = Math.max(side, sideAt(_hp.y, _hp.z) + HEAD_CLEAR - _hp.x);
  }
  return { ceil, side };
}
const _away = new T.Vector3(), _ax2 = new T.Vector3(), UPV = new T.Vector3(0, 1, 0);
/** Radians of bend per metre the head is over (one step, so the bend follows the head smoothly). */
export const DUCK_GAIN = 4;
function bendAway(b, away, angle) {
  if (!(angle > 0) || away.lengthSq() < 1e-8) return;
  _ax2.crossVectors(UPV, away.normalize());
  turn(b.Spine1, _ax2, angle * 0.45); turn(b.Spine2, _ax2, angle * 0.25); turn(b.Head, _ax2, angle * 0.3);
}
/**
 * Keep the head under the roof and off the cab's side, as one smooth function of the keyed pose:
 * - sitting in or getting out (the base pose toward seated), the roof over the opening: facing
 *   the curb the head ducks forward over the knees, out of the opening; turned toward the front it
 *   bends in toward the cabin, away from the rail and the open door. Between the two the bend
 *   fades through zero, so it never flips from one side to the other;
 * - standing beside the cab, its glass, pillars and roof edge: the head bends away from them.
 */
function headroomAssist(rig, f, right, fwd) {
  const b = rig.bones;
  rig.root.updateMatrixWorld(true);
  const { ceil, side } = headExcess(rig);
  const sitting = smoothW((f.seat - 0.05) / 0.15);
  const outW = smoothW((f.yaw - 1.3) / 0.25), scale = Math.abs(2 * outW - 1);
  const duckCeil = Math.min(DUCK_MAX, DUCK_GAIN * Math.max(0, ceil)) * sitting * scale;
  const duckSide = Math.min(DUCK_MAX, DUCK_GAIN * Math.max(0, side)) * (1 - sitting);
  if (outW > 0.5) _away.copy(fwd).setY(0); else _away.set(-1, 0, 0);
  bendAway(b, _away, duckCeil);
  bendAway(b, _away.set(1, 0, 0), duckSide);
  rig.root.updateMatrixWorld(true);
  // (Spine1, Spine2 and Head carry no thigh: the hips do not move)
  rig.duck = duckCeil + duckSide;
  void right;
}

// ---------------------------------------------------------------- one frame
const _bp = new T.Vector3(), _bx = new T.Vector3(), _by = new T.Vector3();
const _hip = new T.Vector3(), _t = new T.Vector3(), _r = new T.Vector3(), _f = new T.Vector3(), _x = new T.Vector3(),
  _y = new T.Vector3(), _w = new T.Vector3(), _pole = new T.Vector3(), _ax = new T.Vector3();
const _yawQ = new T.Quaternion(), _uprQ = new T.Quaternion();
const SIDES = [['L', -1], ['R', 1]];
const ARM = ['UpperArm', 'Forearm', 'Hand'];
const FINGERS = (s) => [s + '_Finger0', s + '_Finger01', s + '_Finger02', ...[1, 2, 3, 4].flatMap((f) => [s + '_Finger' + f, s + '_Finger' + f + '1', s + '_Finger' + f + '2'])];

/**
 * Pose `rig` for one frame. `f` is a frame of targets already in the root's parent frame:
 * {hips: Vector3, yaw, upright: Quaternion|null (the world's upright as a rotation in this frame),
 *  lean, side, twist, nod, look, seat, exact,
 *  feet: {L: {ankle: Vector3, yaw}, R}, hands: {L: {w, curl, p, x, y}|null, R}}
 * and `from` (optional) {pose, w}: blend from an earlier pose (the walker's) by w.
 */
export function solveFrame(rig, f, from = null) {
  const { root, bones: b, list } = rig;
  const parent = root.parent; parent?.remove(root);
  // 1. the base
  const seatW = Math.min(1, Math.max(0, f.seat));
  rig.scratch ??= readPose(list, root.position, root.quaternion);
  applyPose(list, rig.stand);
  if (seatW > 0) {
    // blend toward the seated bones (not the seated root: the root is placed below)
    const s = rig.seated;
    list.forEach((bone, i) => { if (!bone) return; _qa.fromArray(s.quat, i * 4); bone.quaternion.slerp(_qa, seatW);
      bone.position.x += (s.pos[i * 3] - bone.position.x) * seatW; bone.position.y += (s.pos[i * 3 + 1] - bone.position.y) * seatW;
      bone.position.z += (s.pos[i * 3 + 2] - bone.position.z) * seatW; });
  }
  // 2. facing and the hips
  _yawQ.setFromAxisAngle(UP, -f.yaw);
  if (f.upright) _uprQ.copy(f.upright).multiply(_yawQ).slerp(_yawQ, seatW); else _uprQ.copy(_yawQ);
  root.quaternion.copy(_uprQ); root.position.set(0, 0, 0); root.updateMatrixWorld(true);
  hipCentre(b, _hip);
  root.position.copy(f.hips).sub(_hip); root.updateMatrixWorld(true);
  // the body's axes: forward, right, up (of the facing)
  const fwd = _f.set(0, 0, -1).applyQuaternion(_uprQ), right = _r.set(1, 0, 0).applyQuaternion(_uprQ), up = _ax.set(0, 1, 0).applyQuaternion(_uprQ);
  // 3. the spine, neck and head
  // (Biped: the thighs hang from Spine and the clavicles from Neck, so the bend at Spine also
  // tilts the hips; the root is moved again below so the hip joints stay on their target.)
  const split = [['Spine', 0.6], ['Spine1', 0.25], ['Spine2', 0.15]];
  for (const [n, k] of split) {
    turn(b[n], up, -f.twist * k);
    turn(b[n], fwd, f.side * k);
    turn(b[n], right, -f.lean * k);
  }
  // the duck: the upper back rounds and the head bows (not the neck, which carries the shoulders)
  turn(b.Spine2, right, -f.nod * 0.3);
  turn(b.Head, right, -f.nod * 0.7);
  turn(b.Head, up, -f.look);
  root.updateMatrixWorld(true);
  hipCentre(b, _hip);
  root.position.add(_t.copy(f.hips).sub(_hip)); root.updateMatrixWorld(true);
  // A grip the arm cannot quite reach: the torso bends toward it by what the arm lacks, no more
  // (each character's own arm; a short one leans further).
  reachAssist(rig, f, up);
  if (!f.openTop) headroomAssist(rig, f, right, fwd);
  // 4. the legs
  for (const [s, side] of SIDES) {
    const foot = f.feet[s];
    if (!foot) continue;
    // the knee goes forward of the facing, up a little, splayed out a little
    _pole.copy(fwd);
    if (f.vaultEntry) {
      // Fold the knees along the closed door toward the footwell as the torso
      // turns across it. A knee driven straight toward the palm hits the metal.
      _pole.lerp(_t.set(0, 0, -1), .72);
      _pole.normalize();
    }
    _pole.addScaledVector(up, 0.35 + 0.65 * seatW).addScaledVector(right, side * 0.18 * (f.splay ?? 1));
    reach(b[s + '_Thigh'], b[s + '_Calf'], b[s + '_Foot'], foot.ankle, _pole);
    // the sole flat at the idle's own pitch, toes along the foot's facing, turned out a little
    const fy = foot.yaw + side * 0.12, p = rig.standParams.toePitch - (foot.toeDown ?? 0);
    _t.set(Math.sin(fy) * Math.cos(p), Math.sin(p), -Math.cos(fy) * Math.cos(p));
    if (f.upright) _t.applyQuaternion(_q.copy(f.upright));
    aim(b[s + '_Foot'], b[s + '_Toe0'], _t);
  }
  // 5. the hands
  for (const [s, side] of SIDES) {
    const h = f.hands[s];
    const arm = ARM.map((n) => b[s + '_' + n]);
    if (h?.knee) {
      // the palm on the thigh toward the knee (as the occupants' lap pose), fingers toward the knee
      const knee = pos(b[s + '_Calf'], _t), hip = pos(b[s + '_Thigh'], _e);
      _gx.subVectors(knee, hip);
      if (_gx.lengthSq() < 1e-8) _gx.copy(fwd);
      _gx.normalize();
      h.p = h.kneeP ??= new T.Vector3(); h.x = h.kneeX ??= new T.Vector3(); h.y = h.kneeY ??= new T.Vector3();
      h.p.copy(hip).lerp(knee, 0.62).addScaledVector(up, 0.09).addScaledVector(right, -side * 0.02);
      h.x.copy(_gx).addScaledVector(up, -0.25); h.y.copy(up).negate();
    }
    if (h && h.w > 0 && h.p) {
      // The reach moves the hand's target from where the base pose holds it to the grip, and the
      // arm always solves for the target: blending the arm's rotations instead would flip when
      // the two arm poses are far apart.
      const before = arm.map((bone) => bone.quaternion.clone());
      const e = arm[2].matrixWorld.elements, w = Math.min(1, h.w);
      palmPoint(arm[2], _bp);
      _bx.set(e[0], e[1], e[2]).normalize(); _by.set(e[4], e[5], e[6]).normalize();
      _x.copy(_bx).lerp(_gx.copy(h.x).normalize(), w).normalize();
      _y.copy(_by).lerp(_gy.copy(h.y).normalize(), w);
      _y.addScaledVector(_x, -_x.dot(_y)).normalize();
      _bp.lerp(h.p, w);
      _w.copy(_bp).addScaledVector(_x, -PALM.along).addScaledVector(_y, -PALM.in);
      // the elbow: down, out and a little back; out and back for a hand on the knee; back and out
      // for a hand behind on the cushion
      if (h.at === 'knee') _pole.copy(up).multiplyScalar(0.5).addScaledVector(right, side * 0.35).addScaledVector(fwd, 0.3);
      else if (h.at === 'seatEdge') _pole.copy(up).multiplyScalar(0.25).addScaledVector(right, side * 0.5).addScaledVector(fwd, -0.8);
      // inside, between the door card and the seat back: the elbow down and in
      else if (h.at === 'lever' || h.at === 'armrest') _pole.copy(up).multiplyScalar(-0.7).addScaledVector(right, -side * 0.45);
      else _pole.copy(up).multiplyScalar(-0.7).addScaledVector(right, side * 0.75).addScaledVector(fwd, -0.15);
      reach(arm[0], arm[1], arm[2], _w, _pole);
      orient(arm[2], _x, _y);
      // the start of a reach eases out of the base arm (the elbow may sit differently)
      if (w < 0.35) {
        const k = smoothW(w / 0.35);
        arm.forEach((bone, i) => { const ik = bone.quaternion.clone(); bone.quaternion.copy(before[i]).slerp(ik, k); });
        b[s + '_Clavicle'].updateWorldMatrix(false, true);
      }
    }
    if (h?.curl) curlFingers(b, s, h.curl * (h.w ?? 1));
  }
  // 6. the exact seated pose, then the earlier pose
  if (f.exact > 0) blendToward(list, root, rig.seated, f.exact);
  if (from?.pose && from.w > 0) blendToward(list, root, from.pose, from.w);
  parent?.add(root);
  root.updateMatrixWorld(true);
}
