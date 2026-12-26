// Bones moved on top of a clip that has already played this frame, and put back before the next one: a robot's
// reaching arms and hanging head, and the player's gun arm. The clips and the feet stay the crowd's own.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { TUNE } from './uprising.mjs';

const BONES = { head: 'Head', neck: 'Neck', spine: 'Spine1', chest: 'Spine2', upR: 'R_UpperArm', foreR: 'R_Forearm', handR: 'R_Hand', upL: 'L_UpperArm', foreL: 'L_Forearm', handL: 'L_Hand', legR: 'R_Thigh', legL: 'L_Thigh', eyeR: 'REye', eyeL: 'LEye' };
const rigs = new WeakMap();
/** The named bones of a Rocketbox body, found once. */
export function bonesOf(root) {
  let b = rigs.get(root);
  if (!b) {
    b = {};
    for (const [k, name] of Object.entries(BONES)) b[k] = root.getObjectByName('Bip01_' + name) ?? root.getObjectByName('Bip01 ' + name.replace('_', ' ')) ?? null;
    rigs.set(root, b);
  }
  return b;
}

const a = new Vector3(), c = new Vector3(), now = new Vector3(), q = new Quaternion(), p = new Quaternion(), full = new Quaternion();

export function createPoser() {
  const kept = []; let used = 0;
  function keep(bone) {
    const slot = kept[used] ??= { bone: null, q: new Quaternion(), size: 1 };
    used++; slot.bone = bone; slot.q.copy(bone.quaternion); slot.size = bone.scale.x;
  }
  /** Turn `bone` by the world rotation `turn`. */
  function turnWorld(bone, turn) {
    bone.parent.getWorldQuaternion(p);
    q.copy(p).invert().multiply(turn).multiply(p);
    bone.quaternion.premultiply(q);
    bone.updateWorldMatrix(false, true);
  }
  /** Point the bone (toward its child joint) along the world direction `to`, by `weight`. */
  function point(bone, child, to, weight = 1) {
    if (!bone?.parent || !child || weight <= 0) return;
    keep(bone);
    a.setFromMatrixPosition(bone.matrixWorld); c.setFromMatrixPosition(child.matrixWorld);
    now.copy(c).sub(a).normalize();
    full.setFromUnitVectors(now, to);
    if (weight < 1) full.slerp(p.identity(), 1 - weight);
    turnWorld(bone, full);
  }
  function twist(bone, axis, angle) {
    if (!bone?.parent || !angle) return;
    keep(bone);
    turnWorld(bone, full.setFromAxisAngle(axis, angle));
  }
  return {
    /** Before the clips play again. */
    begin() { while (used) { const s = kept[--used]; s.bone.quaternion.copy(s.q); s.bone.scale.setScalar(s.size); } },
    point, twist,
    /** The limb from this bone on is gone: it draws in to its joint, and the skin round it closes over the end. */
    remove(bone) { if (bone?.parent) { keep(bone); bone.scale.setScalar(.001); bone.updateWorldMatrix(false, true); } },
    /** Turn the bone by the world rotation `by`. */
    turn(bone, by) { if (bone?.parent) { keep(bone); turnWorld(bone, by); } },
  };
}

const f = new Vector3(), side = new Vector3(), to = new Vector3(), up = new Vector3(0, 1, 0);
const smooth = (from, to_, x) => { const k = Math.min(1, Math.max(0, (x - from) / (to_ - from))); return k * k * (3 - 2 * k); };
/** The change, k 0..1: the person stops and bends over as something moves under the skin, shakes harder and harder with the
 *  arms pulled in, then thrown wide; at TUNE.jerk the body snaps upright, a little too far, and stands there as a machine. */
function changePose(poser, b, r, time, k) {
  const over = smooth(.02, .2, k) * (1 - smooth(TUNE.jerk - .03, TUNE.jerk + .035, k)), shake = smooth(.1, .55, k) * (1 - smooth(TUNE.jerk, TUNE.jerk + .05, k));
  const wide = smooth(.42, .58, k) * (1 - smooth(TUNE.jerk, TUNE.jerk + .04, k)), after = k - TUNE.jerk, snap = after > 0 ? Math.exp(-after * 22) * Math.cos(after * 62) : 0, stand = smooth(TUNE.jerk, TUNE.jerk + .05, k);
  // (fast, never the same twice, and in bursts: a body that is not its own)
  const n = (f, o) => Math.sin(time * f + r.id * 1.7 + o) * Math.sin(time * f * .37 + o * 3.1), burst = shake * (.45 + .55 * Math.max(0, Math.sin(time * 7.3 + r.id)));
  poser.twist(b.spine, side, -over * (.62 - .5 * wide) + snap * .34 + burst * .10 * n(47, 1)); poser.twist(b.spine, f, burst * .16 * n(39, 2)); poser.twist(b.chest, up, burst * .22 * n(43, 3));
  poser.twist(b.head, side, -over * .35 * (1 - wide) + wide * .75 + snap * .3); poser.twist(b.head, f, burst * .45 * n(53, 4) + stand * .10 * (r.id % 2 ? 1 : -1)); poser.twist(b.head, up, burst * .4 * n(41, 5));
  const hold = Math.max(over, stand, wide);
  for (const [upper, fore, hand, s] of [[b.upR, b.foreR, b.handR, 1], [b.upL, b.foreL, b.handL, -1]]) {
    if (!upper) continue;
    // (pulled in to the chest; then out, stiff to the fingers; then at the sides)
    to.copy(f).multiplyScalar(.55 * over * (1 - wide)).addScaledVector(side, s * (.2 + 1.5 * wide + burst * .3 * n(49, s + 6))).addScaledVector(up, -1 + .9 * wide + burst * .3 * n(37, s + 8)).normalize(); poser.point(upper, fore, to, hold);
    to.copy(f).multiplyScalar(.6 * over * (1 - wide)).addScaledVector(side, s * (-.75 * over * (1 - wide) + 1.3 * wide + .04)).addScaledVector(up, .75 * over * (1 - wide) - 1.0 * stand - .15 * wide + burst * .35 * n(57, s + 9)).normalize(); poser.point(fore, hand, to, hold);
  }
}
/** A robot's body: arms reaching at the player, jerking as they go; the head hangs, then snaps up to strike. */
export function robotPose(poser, root, r, time) {
  const b = bonesOf(root), changing = r.phase === 'turn', k = Math.min(1, Math.max(0, (r.morph - .35) / .5));
  if ((!k && !changing) || !b.upR) return;
  root.updateWorldMatrix(true, true);
  f.set(Math.sin(r.heading), 0, -Math.cos(r.heading)); side.set(-f.z, 0, f.x);
  if (changing) { changePose(poser, b, r, time, r.t / TUNE.turn); return; }
  // (held for a moment and let go: a servo's motion, not a muscle's)
  const tick = Math.floor(time * 9 + r.id * 1.7), jerk = (n) => { const s = Math.sin((tick + n) * 12.9898 + r.id * 4.1) * 43758.5453; return s - Math.floor(s) - .5; };
  const strike = r.phase === 'strike' ? Math.min(1, r.t / .42) : 0, swing = r.phase === 'strike' && r.t > .42 ? Math.max(0, 1 - (r.t - .42) / .3) : 0;
  const lift = r.phase === 'stagger' ? .5 : 0, seed = (r.id % 5) / 5;
  // Aiming: still, and exact, as only a machine is. The right arm is the gun; the left hand holds it; the shots push it up.
  const { open = 0, recoil = 0 } = r.body ?? {};
  const lost = r.lost ?? 0;
  // (no legs: it drags itself along, bent forward; one: it swings over the other at each step)
  if ((lost & 48) === 48) poser.twist(b.spine, side, -.55 + .1 * Math.sin(time * 7 + r.id)); else if (lost & 48) poser.twist(b.spine, f, (lost & 16 ? 1 : -1) * (.16 + .12 * Math.sin(time * 8 + r.id)));
  // The warning before an attack: arms at their sides, all heads tilt to the same side at once; then they bend forward to run.
  const stare = r.body?.stare ?? 0;
  if (stare || (r.body?.still && r.phase === 'hunt')) { // (still: nobody attacks yet)
    const tilt = Math.min(1, Math.max(0, (stare - .3) / .06)), bend = Math.min(1, Math.max(0, (stare - .8) / .15));
    poser.twist(b.head, f, k * tilt * .42); poser.twist(b.spine, side, -k * bend * .5); poser.twist(b.head, side, k * bend * .4);
    for (const [upper, fore, hand, s] of [[b.upR, b.foreR, b.handR, 1], [b.upL, b.foreL, b.handL, -1]]) {
      if (!upper) continue;
      to.copy(up).multiplyScalar(-1).addScaledVector(side, s * (.12 + .25 * bend)).addScaledVector(f, -.5 * bend).normalize(); poser.point(upper, fore, to, k); poser.point(fore, hand, to.addScaledVector(f, .9 * bend).normalize(), k);
    }
    return;
  }
  if (open > .02) {
    poser.twist(b.spine, side, k * open * (.10 + recoil * .14)); poser.twist(b.head, side, -k * open * .08);
    to.copy(f).addScaledVector(side, -.12).addScaledVector(up, .02 + recoil * .22).normalize();
    poser.point(b.upR, b.foreR, to, k * open); poser.point(b.foreR, b.handR, to, k * open);
    if (b.upL) {
      a.setFromMatrixPosition(b.upL.matrixWorld); c.setFromMatrixPosition(b.foreR.matrixWorld).addScaledVector(f, .12).sub(a);
      const reach = c.length(); c.normalize(); to.copy(c).addScaledVector(up, -Math.max(0, .5 - reach) * 1.6 - .25).normalize();
      poser.point(b.upL, b.foreL, to, k * open);
      a.setFromMatrixPosition(b.foreL.matrixWorld); to.setFromMatrixPosition(b.handR.matrixWorld).addScaledVector(f, -.08).addScaledVector(up, -.05).sub(a).normalize();
      poser.point(b.foreL, b.handL, to, k * open);
    }
    if (open > .5) return;
  }
  // Sprinting: the clip's own arms and legs, the whole body thrown forward, the head up and on him. Close to him the arms come up.
  const run = r.phase === 'hunt' && !(lost & 48) ? smooth(3.6, 6.5, r.v ?? 0) : 0;
  if (run) { poser.twist(b.spine, side, -k * run * .30); poser.twist(b.head, side, k * run * .34); poser.twist(b.head, f, k * run * (r.id % 2 ? .12 : -.12)); if (run > .98) return; }
  for (const [upper, fore, hand, s] of [[b.upR, b.foreR, b.handR, 1], [b.upL, b.foreL, b.handL, -1]]) {
    // (one arm hangs dead on some of them)
    const dead = r.id % 7 === 0 && s < 0 && !strike;
    const high = dead ? -1.5 : -.32 + .28 * jerk(s + 3) + (seed - .4) * .5 + strike * 1.25 - swing * 2.1 + lift;
    const wide = s * (.12 + .2 * jerk(s + 9) + lift);
    to.copy(f).addScaledVector(side, wide).addScaledVector(up, high).normalize();
    poser.point(upper, fore, to, k * (1 - run));
    to.copy(f).addScaledVector(side, -s * (.08 + .15 * seed)).addScaledVector(up, dead ? -1.2 : high * .55 + .12).normalize();
    poser.point(fore, hand, to, k * (1 - run));
  }
  poser.twist(b.spine, side, -k * (1 - run) * (.16 - .3 * lift));
  poser.twist(b.head, f, k * ((r.id % 2 ? 1 : -1) * (.12 + .3 * seed) * (1 - strike) + .22 * jerk(1)));
}

const hands = new WeakMap(), along = new Vector3(), across = new Vector3(), want = new Vector3();
function fingers(root, hand, s) {
  let f = hands.get(hand);
  if (!f) {
    const n = (k) => root.getObjectByName(`Bip01_${s > 0 ? 'R' : 'L'}_Finger${k}`) ?? root.getObjectByName(`Bip01 ${s > 0 ? 'R' : 'L'} Finger${k}`);
    hands.set(hand, f = { all: [1, 2, 3, 4].map((k) => [n(k), n(k + '1')]) });
  }
  return f;
}
/** The hand turned round its own arm: the thumb side up, as round a grip. */
function thumbUp(poser, root, hand, s) {
  const f = fingers(root, hand, s);
  if (!f.all[0][0] || !f.all[3][0]) return;
  a.setFromMatrixPosition(hand.matrixWorld);
  along.setFromMatrixPosition(f.all[1][0].matrixWorld).sub(a).normalize();
  across.setFromMatrixPosition(f.all[0][0].matrixWorld).sub(c.setFromMatrixPosition(f.all[3][0].matrixWorld)).addScaledVector(along, 0);
  across.addScaledVector(along, -across.dot(along)).normalize();
  want.copy(up).addScaledVector(along, -along.y).normalize();
  poser.twist(hand, along, Math.atan2(c.crossVectors(across, want).dot(along), across.dot(want)));
}
/** A hand closed round a grip: the thumb side up, the fingers turned in toward the palm. s: 1 right, -1 left. */
function fist(poser, root, hand, s) {
  const f = fingers(root, hand, s);
  if (!f.all[0][0] || !f.all[3][0]) return;
  thumbUp(poser, root, hand, s);
  for (const [base, mid] of f.all) { if (base) poser.twist(base, want, s * HOLD.curl); if (mid) poser.twist(mid, want, s * HOLD.curl2); }
}

/** How a long gun is held. Metres and radians, in the frame of the sight (aiming) or of the chest (carrying). */
export const HOLD = {
  palm: .036, curl: 1.16, curl2: 1.12, turn: .03, low: .034, drum: .008, lowLeft: .010, elbowRight: 1.2, elbowLeft: -.35,
  // (hollow: where the stock's end is pushed against the jacket, from the shoulder's joint in the chest's frame: right, up, back; then from there to the hand)
  aim: { hollow: [-.05, -.01, -.06], ahead: .45, aheadUp: .02, out: -.02, up: -.09, chest: -.4, lean: .12, head: .25 },
  carry: { ahead: .42, out: -.08, up: .01, low: .21, x: -.8, y: -.05, z: .4, elbowOut: .3, elbowAhead: -.5 },
};
const holds = new WeakMap();
/** HOLD with what a gun's own fitted hands change of it (`hold`). */
function holdOf(fit) {
  if (!fit?.hold) return HOLD;
  let h = holds.get(fit); if (!h) holds.set(fit, h = { ...HOLD, ...fit.hold, aim: { ...HOLD.aim, ...fit.hold.aim }, carry: { ...HOLD.carry, ...fit.hold.carry } });
  return h;
}
/** The right hand closed round a gun that hangs at the side: the arm keeps its own swing. Where the gun goes: the hand's bone, and the way the arm points in `out`. */
export function lowHand(poser, root, out) {
  const b = bonesOf(root);
  if (!b.handR || !b.foreR) return null;
  root.updateWorldMatrix(true, true);
  const f = fingers(root, b.handR, 1);
  if (f.all[0][0] && f.all[3][0]) {
    across.setFromMatrixPosition(f.all[0][0].matrixWorld).sub(c.setFromMatrixPosition(f.all[3][0].matrixWorld)).normalize(); want.copy(across);
    for (const [base, mid] of f.all) { if (base) poser.twist(base, want, 1.05); if (mid) poser.twist(mid, want, 1.2); }
  }
  out.setFromMatrixPosition(b.handR.matrixWorld).sub(a.setFromMatrixPosition(b.foreR.matrixWorld)).normalize();
  return b.handR;
}
/** The middle of a closed hand (world): where a grip is. s: 1 right, -1 left. */
export function palm(root, s, out) {
  const b = bonesOf(root), hand = s > 0 ? b.handR : b.handL, base = fingers(root, hand, s).all[1][0];
  out.setFromMatrixPosition(hand.matrixWorld);
  if (!base) return out;
  a.setFromMatrixPosition(base.matrixWorld).sub(out); // (a little in front of the knuckles' line, on the side the fingers close to)
  const across_ = fingers(root, hand, s).all; c.setFromMatrixPosition(across_[0][0].matrixWorld).sub(now.setFromMatrixPosition(across_[3][0].matrixWorld));
  now.crossVectors(c, a).normalize().multiplyScalar(s * HOLD.palm);
  return out.addScaledVector(a, .92).add(now);
}
const elbow = new Vector3(), aimed = new Vector3();
/** Two bones to a point: the hand comes to `target`, the elbow out toward `pole`. */
function reachTo(poser, upper, fore, hand, target, pole, weight) {
  a.setFromMatrixPosition(upper.matrixWorld); c.setFromMatrixPosition(fore.matrixWorld); const l1 = c.distanceTo(a); a.setFromMatrixPosition(hand.matrixWorld); const l2 = c.distanceTo(a);
  a.setFromMatrixPosition(upper.matrixWorld); aimed.copy(target).sub(a);
  const d = Math.min(l1 + l2 - .004, Math.max(.08, aimed.length())); aimed.normalize();
  const cos = Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  elbow.copy(pole).addScaledVector(aimed, -pole.dot(aimed)).normalize().multiplyScalar(Math.sqrt(1 - cos * cos)).addScaledVector(aimed, cos).normalize();
  poser.point(upper, fore, to.copy(elbow), weight);
  c.setFromMatrixPosition(fore.matrixWorld); poser.point(fore, hand, to.copy(target).sub(c).normalize(), weight);
}
const pole = new Vector3(), spot = new Vector3(), held = new Vector3();
const chestX = new Vector3(), chestY = new Vector3(), chestZ = new Vector3(), basis = new Matrix4(), isNow = new Quaternion(), wanted = new Quaternion();
const rests = new WeakMap();
/** The chest bone's own frame against the body's (right, up, back), and the right shoulder's joint in it, as the body was made. The jacket goes with that bone; the joint swings with the arm. */
function restOf(root, b) {
  let rest = rests.get(root); if (rest) return rest;
  rest = { q: new Quaternion(), joint: new Vector3() };
  root.traverse((o) => {
    const k = o.isSkinnedMesh ? o.skeleton.bones : null; if (!k || rest.found || !k.includes(b.chest) || !k.includes(b.upR) || !k.includes(b.upL)) return;
    const toChest = o.skeleton.boneInverses[k.indexOf(b.chest)], at = (bone, out) => out.setFromMatrixPosition(basis.copy(o.skeleton.boneInverses[k.indexOf(bone)]).invert()).applyMatrix4(toChest);
    at(b.upR, chestX).sub(at(b.upL, a)).normalize(); at(b.neck, chestY).normalize();
    chestY.addScaledVector(chestX, -chestY.dot(chestX)).normalize(); chestZ.crossVectors(chestX, chestY);
    at(b.upR, rest.joint); rest.q.setFromRotationMatrix(basis.makeBasis(chestX, chestY, chestZ)); rest.found = true;
  });
  rests.set(root, rest); return rest;
}
const joint = new Vector3();
/** The chest as it stands now (world), and `joint`, where the right shoulder is when the arm hangs still. */
function chestNow(root, b, out) {
  const rest = restOf(root, b);
  b.chest.getWorldQuaternion(out).multiply(rest.q); b.chest.localToWorld(joint.copy(rest.joint));
  chestX.set(1, 0, 0).applyQuaternion(out); chestY.set(0, 1, 0).applyQuaternion(out); chestZ.set(0, 0, 1).applyQuaternion(out);
  return out;
}
/** The chest turned to face `yaw`, leaning `lean` forward: a gun at the shoulder stays still while the legs run. */
function squareChest(poser, root, b, yaw, lean, weight) {
  chestNow(root, b, isNow);
  chestZ.set(-Math.sin(yaw) * Math.cos(lean), Math.sin(lean), Math.cos(yaw) * Math.cos(lean)); chestX.set(Math.cos(yaw), 0, Math.sin(yaw)); chestY.crossVectors(chestZ, chestX);
  wanted.setFromRotationMatrix(basis.makeBasis(chestX, chestY, chestZ)).multiply(isNow.invert());
  if (weight < 1) wanted.slerp(p.identity(), 1 - weight);
  poser.turn(b.spine, wanted);
}
/** From where a gun's grip is to be held to where the fitted hand's bone is then: the gun points along `aim`, its top to `top`. */
function wristOf(at, fit, aim, top) {
  const [x, y, z] = fit.right.wrist;
  return at.addScaledVector(top, holdOf(fit).low + y).addScaledVector(aim, -z).addScaledVector(a.crossVectors(aim, top), x);
}
/** A long gun at the shoulder: the right hand on its grip. Then holdFore() puts the left hand where the gun has it. */
function longPose(poser, root, aim, kick, weight = 1, fit = null) {
  const b = bonesOf(root), h = holdOf(fit).aim;
  if (!b.upR || !b.upL || !b.neck || !b.chest) return null;
  root.updateWorldMatrix(true, true);
  const yaw = Math.atan2(aim.x, -aim.z), pitch = Math.asin(Math.max(-1, Math.min(1, aim.y)));
  headNow.copy(b.head.getWorldQuaternion(q)); // (the head stays level: only the chest turns under it)
  squareChest(poser, root, b, yaw - h.chest, h.lean - pitch * .6 - kick * .05, weight);
  poser.turn(b.head, wanted.copy(headNow).multiply(b.head.getWorldQuaternion(isNow).invert()));
  side.crossVectors(aim, up).normalize(); above.crossVectors(side, aim);
  poser.twist(b.head, side, (pitch * .8 - h.head) * weight);
  // (from the hollow of the shoulder, which goes with the chest, forward along the gun: the stock stays pushed against the jacket)
  chestNow(root, b, isNow); spot.fromArray(h.hollow).applyQuaternion(isNow).add(joint).addScaledVector(aim, h.ahead - Math.max(0, pitch) * h.aheadUp).addScaledVector(side, h.out).addScaledVector(above, h.up);
  if (fit) { reachTo(poser, b.upR, b.foreR, b.handR, wristOf(spot, fit, aim, above.crossVectors(side, aim)), pole.copy(up).multiplyScalar(-1).addScaledVector(side, holdOf(fit).elbowRight), weight); return b.handR; }
  // (the palm comes to that place, however the clip has turned the wrist)
  leftAt.copy(spot); spot.addScaledVector(aim, -.08);
  for (let i = 0; i < 4; i++) { reachTo(poser, b.upR, b.foreR, b.handR, spot, pole.copy(up).multiplyScalar(-1).addScaledVector(side, HOLD.elbowRight), weight); if (i < 3) spot.add(leftAt).sub(palm(root, 1, held)); }
  if (weight > .5) fist(poser, root, b.handR, 1);
  return b.handR;
}
const headNow = new Quaternion(), above = new Vector3();
/** A long gun carried low across the body, both arms down, so that nobody takes it for a gun that is raised: the way it points in `out`. It goes with the chest. While its cell is changed (`reload` 0..1) it comes up to the chest, where the hands have room. */
function carryPose(poser, root, heading, out, fit = null, reload = null) {
  const b = bonesOf(root), h = holdOf(fit).carry, lift = reload === null ? 0 : Math.max(0, Math.min(1, reload / .12, (1 - reload) / .12));
  if (!b.upR || !b.upL || !b.neck || !b.chest) return null;
  root.updateWorldMatrix(true, true);
  chestNow(root, b, isNow); const cx = side.copy(chestX), cy = above.copy(chestY), cz = f.copy(chestZ).negate();
  out.copy(cz).multiplyScalar(h.z).addScaledVector(cx, h.x).addScaledVector(cy, h.y).normalize();
  spot.copy(joint).addScaledVector(cz, h.ahead).addScaledVector(cx, h.out).addScaledVector(cy, h.up - h.low * (1 - lift));
  if (fit) wristOf(spot, fit, out, c.copy(up).addScaledVector(out, -out.y).normalize());
  reachTo(poser, b.upR, b.foreR, b.handR, spot, pole.copy(cy).multiplyScalar(-1).addScaledVector(cx, h.elbowOut).addScaledVector(cz, h.elbowAhead), 1);
  if (!fit) fist(poser, root, b.handR, 1);
  return b.handR;
}
/** The left hand on the point `at` (world) of the gun. */
function holdFore(poser, root, at, aim, weight = 1) {
  const b = bonesOf(root);
  if (!b.upL) return;
  side.crossVectors(aim, up).normalize();
  // (twice: how the palm lies off the wrist is known once the arm is there)
  spot.copy(at).addScaledVector(aim, -.07);
  for (let i = 0; i < 4; i++) {
    reachTo(poser, b.upL, b.foreL, b.handL, spot, pole.copy(up).multiplyScalar(-1).addScaledVector(side, -.35), weight);
    if (weight > .5) thumbUp(poser, root, b.handL, -1);
    if (i < 3) spot.add(at).sub(palm(root, -1, held));
  }
  if (weight > .5) fist(poser, root, b.handL, -1);
}
/** The player's gun arm(s) along `aim` (a world direction), the body turned a little into it. `two`: both hands. */
export function gunPose(poser, root, aim, kick, two = true, weight = 1) {
  const b = bonesOf(root);
  if (!b.upR) return null;
  root.updateWorldMatrix(true, true);
  side.crossVectors(aim, up).normalize();
  to.copy(aim).addScaledVector(up, -.10 + kick * .30).addScaledVector(side, .06).normalize();
  poser.point(b.upR, b.foreR, to, weight);
  to.copy(aim).addScaledVector(up, .03 + kick * .45).addScaledVector(side, -.10).normalize();
  poser.point(b.foreR, b.handR, to, weight);
  if (two && b.upL) {
    // The left hand comes to the right one.
    a.setFromMatrixPosition(b.upL.matrixWorld); c.setFromMatrixPosition(b.handR.matrixWorld);
    c.addScaledVector(aim, .06).addScaledVector(up, -.03).sub(a);
    const reach = c.length(); c.normalize();
    to.copy(c).addScaledVector(up, -Math.max(0, .62 - reach) * .9).addScaledVector(side, -Math.max(0, .62 - reach) * 1.2).normalize();
    poser.point(b.upL, b.foreL, to, weight);
    a.setFromMatrixPosition(b.foreL.matrixWorld); c.setFromMatrixPosition(b.handR.matrixWorld);
    to.copy(c).addScaledVector(aim, .06).addScaledVector(up, -.03).sub(a).normalize();
    poser.point(b.foreL, b.handL, to, weight);
    if (weight > .5) fist(poser, root, b.handL, -1);
  }
  if (weight > .5) fist(poser, root, b.handR, 1);
  return b.handR;
}

const handBones = new WeakMap(), LETTER = { '1': 'R', '-1': 'L' };
/** The hand's bones, the hand first and each finger from its root on: [name in ray-hands.mjs, bone]. */
function handOf(root, s) {
  let h = handBones.get(root); if (!h) handBones.set(root, h = {});
  return h[s] ??= ['Hand', ...[0, 1, 2, 3, 4].flatMap((k) => [`${k}`, `${k}1`, `${k}2`])].map((k) => {
    const name = `${LETTER[s]}_${k === 'Hand' ? k : 'Finger' + k}`; return [k, root.getObjectByName('Bip01_' + name) ?? root.getObjectByName('Bip01 ' + name.replace('_', ' '))];
  }).filter(([, bone]) => bone);
}
const gunQ = new Quaternion(), handQ = new Quaternion(), other = new Quaternion(), forward = new Vector3();
/** Every bone of a hand turned as it was fitted to the gun: `bones` (blended by k with `next`), in a frame turned by gunQ. */
function setHand(poser, root, s, bones, next = null, k = 0) {
  for (const [name, bone] of handOf(root, s)) {
    if (!bones[name]) continue;
    handQ.fromArray(bones[name]); if (next?.[name] && k > 0) handQ.slerp(other.fromArray(next[name]), k);
    poser.turn(bone, wanted.multiplyQuaternions(gunQ, handQ).multiply(bone.getWorldQuaternion(isNow).invert()));
  }
}
/** Half of the hand's turn round its arm goes to the forearm, so that the sleeve does not wring at the wrist. */
function easeWrist(poser, fore, hand, before) {
  if (!hand) return;
  fore.getWorldQuaternion(isNow); hand.getWorldQuaternion(wanted); handQ.copy(isNow).invert().multiply(wanted).multiply(other.copy(before).invert()); // (from where the clip had it, in the forearm's frame)
  along.copy(hand.position).normalize(); const turn = 2 * Math.atan2(handQ.x * along.x + handQ.y * along.y + handQ.z * along.z, handQ.w), half = Math.atan2(Math.sin(turn), Math.cos(turn)) * .5;
  forward.setFromMatrixPosition(hand.matrixWorld).sub(a.setFromMatrixPosition(fore.matrixWorld)).normalize();
  poser.twist(fore, forward, half);
}
const wrist = new Vector3(), back = new Vector3(), sideways = new Vector3(), leftAt = new Vector3(), cellSpot = new Vector3(), beforeR = new Quaternion(), beforeL = new Quaternion();
/** A long gun in both hands, for one frame: the body's pose, the gun's place, then the left hand on it.
 *  carry: { heading }, across the chest. Else `aim` (unit, world), `kick` 0..1 of a shot, `weight` how far the body follows.
 *  reload: 0..1 through the change of the cell, or null; trigger: the finger is on it. Returns the right hand's bone, or null without a body. */
export function holdLong(poser, root, guns, id, { carry = null, aim, kick = 0, weight = 1, reload = null, left = true, trigger = kick > .05 }) {
  const b = bonesOf(root), fit = guns.hands?.(id) ?? null;
  if (fit && b.handR && b.handL) { beforeR.copy(b.handR.quaternion); beforeL.copy(b.handL.quaternion); }
  const bone = carry ? carryPose(poser, root, carry.heading, aim, fit, reload) : longPose(poser, root, aim, kick, weight, fit);
  if (!bone) return null;
  if (fit) wrist.setFromMatrixPosition(bone.matrixWorld); else palm(root, 1, wrist);
  back.copy(aim);
  if (!carry) {
    back.y += kick * .035;
    if (reload !== null) { const k = Math.sin(Math.PI * Math.min(1, reload * 1.1)); back.y += k * .22; sideways.set(-aim.z, 0, aim.x); back.addScaledVector(sideways, -k * HOLD.turn); }
  }
  guns.group.position.copy(wrist); guns.group.up.copy(up); guns.group.lookAt(back.multiplyScalar(-1).add(wrist)); guns.group.updateWorldMatrix(true, true);
  if (fit) {
    // (the gun lies where its grip fits the hand that the arm has brought there)
    guns.group.getWorldQuaternion(gunQ);
    guns.group.position.sub(a.fromArray(fit.right.wrist).applyQuaternion(gunQ)); guns.group.updateWorldMatrix(true, true);
    for (const pass of [0, 1]) { setHand(poser, root, 1, fit.right.bones, trigger ? fit.fire : null, 1); if (!pass) easeWrist(poser, b.foreR, b.handR, beforeR); }
    if (!left || !b.upL) return bone;
    const k = guns.cellAt(reload, cellSpot);
    leftAt.fromArray(fit.left.wrist).applyQuaternion(gunQ).add(guns.group.position);
    if (k > 0) leftAt.lerp(cellSpot.add(a.fromArray(fit.cell.wrist).setY(fit.cell.wrist[1] - holdOf(fit).drum).applyQuaternion(gunQ)), k);
    side.set(1, 0, 0).applyQuaternion(gunQ);
    reachTo(poser, b.upL, b.foreL, b.handL, leftAt, pole.copy(up).multiplyScalar(-1).addScaledVector(side, holdOf(fit).elbowLeft), weight);
    for (const pass of [0, 1]) { setHand(poser, root, -1, fit.left.bones, fit.cell.bones, k); if (!pass) easeWrist(poser, b.foreL, b.handL, beforeL); }
    return bone;
  }
  // (the hand sits under the gun's body, not in it)
  guns.group.position.addScaledVector(sideways.setFromMatrixColumn(guns.group.matrixWorld, 1), HOLD.low); guns.group.updateWorldMatrix(true, true);
  if (left && guns.left(id, reload, leftAt)) holdFore(poser, root, reload === null ? leftAt.addScaledVector(sideways, -HOLD.lowLeft) : leftAt, aim);
  return bone;
}
