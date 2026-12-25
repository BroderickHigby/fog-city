// Bones moved on top of a clip that has already played this frame, and put back before the next one: a robot's
// reaching arms and hanging head, and the player's gun arm. The clips and the feet stay the crowd's own.
import { Quaternion, Vector3 } from 'three';

const BONES = { head: 'Head', neck: 'Neck', spine: 'Spine1', upR: 'R_UpperArm', foreR: 'R_Forearm', handR: 'R_Hand', upL: 'L_UpperArm', foreL: 'L_Forearm', handL: 'L_Hand', eyeR: 'REye', eyeL: 'LEye' };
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
    const slot = kept[used] ??= { bone: null, q: new Quaternion() };
    used++; slot.bone = bone; slot.q.copy(bone.quaternion);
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
    begin() { while (used) { const s = kept[--used]; s.bone.quaternion.copy(s.q); } },
    point, twist,
  };
}

const f = new Vector3(), side = new Vector3(), to = new Vector3(), up = new Vector3(0, 1, 0);
/** A robot's body: arms reaching at the player, jerking as they go; the head hangs, then snaps up to strike. */
export function robotPose(poser, root, r, time) {
  const b = bonesOf(root), k = Math.min(1, Math.max(0, (r.morph - .35) / .5));
  if (!k || !b.upR) return;
  root.updateWorldMatrix(true, true);
  f.set(Math.sin(r.heading), 0, -Math.cos(r.heading)); side.set(-f.z, 0, f.x);
  // (held for a moment and let go: a servo's motion, not a muscle's)
  const tick = Math.floor(time * 9 + r.id * 1.7), jerk = (n) => { const s = Math.sin((tick + n) * 12.9898 + r.id * 4.1) * 43758.5453; return s - Math.floor(s) - .5; };
  const strike = r.phase === 'strike' ? Math.min(1, r.t / .42) : 0, swing = r.phase === 'strike' && r.t > .42 ? Math.max(0, 1 - (r.t - .42) / .3) : 0;
  const lift = r.phase === 'stagger' ? .5 : 0, seed = (r.id % 5) / 5;
  // Aiming: still, and exact, as only a machine is. The right arm is the gun; the left hand holds it; the shots push it up.
  const { open = 0, recoil = 0 } = r.body ?? {};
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
  for (const [upper, fore, hand, s] of [[b.upR, b.foreR, b.handR, 1], [b.upL, b.foreL, b.handL, -1]]) {
    // (one arm hangs dead on some of them)
    const dead = r.id % 7 === 0 && s < 0 && !strike;
    const high = dead ? -1.5 : -.32 + .28 * jerk(s + 3) + (seed - .4) * .5 + strike * 1.25 - swing * 2.1 + lift;
    const wide = s * (.12 + .2 * jerk(s + 9) + lift);
    to.copy(f).addScaledVector(side, wide).addScaledVector(up, high).normalize();
    poser.point(upper, fore, to, k);
    to.copy(f).addScaledVector(side, -s * (.08 + .15 * seed)).addScaledVector(up, dead ? -1.2 : high * .55 + .12).normalize();
    poser.point(fore, hand, to, k);
  }
  poser.twist(b.spine, side, -k * (.16 - .3 * lift));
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
/** A hand closed round a grip: the thumb side up, the fingers turned in toward the palm. s: 1 right, -1 left. */
function fist(poser, root, hand, s) {
  const f = fingers(root, hand, s);
  if (!f.all[0][0] || !f.all[3][0]) return;
  a.setFromMatrixPosition(hand.matrixWorld);
  along.setFromMatrixPosition(f.all[1][0].matrixWorld).sub(a).normalize();
  across.setFromMatrixPosition(f.all[0][0].matrixWorld).sub(c.setFromMatrixPosition(f.all[3][0].matrixWorld)).addScaledVector(along, 0);
  across.addScaledVector(along, -across.dot(along)).normalize();
  want.copy(up).addScaledVector(along, -along.y).normalize();
  poser.twist(hand, along, Math.atan2(c.crossVectors(across, want).dot(along), across.dot(want)));
  for (const [base, mid] of f.all) { if (base) poser.twist(base, want, s * 1.15); if (mid) poser.twist(mid, want, s * 1.3); }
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
  now.crossVectors(c, a).normalize().multiplyScalar(s * PALM);
  return out.addScaledVector(a, .92).add(now);
}
const PALM = .006;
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
/** A long gun at the shoulder: the right hand on its grip. Then holdFore() puts the left hand where the gun has it. */
export function longPose(poser, root, aim, kick, weight = 1) {
  const b = bonesOf(root);
  if (!b.upR) return null;
  root.updateWorldMatrix(true, true);
  side.crossVectors(aim, up).normalize();
  // (the body stands a little sideways behind the gun, the head comes down to the sight)
  poser.twist(b.spine, up, -.34 * weight); poser.twist(b.head, up, .30 * weight); poser.twist(b.head, side, -.10 * weight); poser.twist(b.head, aim, .10 * weight);
  spot.setFromMatrixPosition(b.upR.matrixWorld).addScaledVector(aim, .33 - kick * .055).addScaledVector(side, -.045).addScaledVector(up, -.075 + kick * .012);
  reachTo(poser, b.upR, b.foreR, b.handR, spot, pole.copy(up).multiplyScalar(-1).addScaledVector(side, .55), weight);
  if (weight > .5) fist(poser, root, b.handR, 1);
  return b.handR;
}
/** A long gun carried across the chest, muzzle up and to the left: the way it points in `out`. */
export function carryPose(poser, root, heading, out) {
  const b = bonesOf(root);
  if (!b.upR) return null;
  root.updateWorldMatrix(true, true);
  f.set(Math.sin(heading), 0, -Math.cos(heading)); side.set(-f.z, 0, f.x);
  out.copy(f).multiplyScalar(.42).addScaledVector(side, -.84).addScaledVector(up, .36).normalize();
  spot.setFromMatrixPosition(b.upR.matrixWorld).addScaledVector(f, .22).addScaledVector(side, -.03).addScaledVector(up, -.34);
  reachTo(poser, b.upR, b.foreR, b.handR, spot, pole.copy(up).multiplyScalar(-1).addScaledVector(side, .7).addScaledVector(f, -.5), 1);
  fist(poser, root, b.handR, 1);
  return b.handR;
}
/** The left hand on the point `at` (world) of the gun. */
export function holdFore(poser, root, at, aim, weight = 1) {
  const b = bonesOf(root);
  if (!b.upL) return;
  side.crossVectors(aim, up).normalize();
  // (twice: how the palm lies off the wrist is known once the arm is there)
  spot.copy(at).addScaledVector(aim, -.07);
  for (let i = 0; i < 3; i++) {
    reachTo(poser, b.upL, b.foreL, b.handL, spot, pole.copy(up).multiplyScalar(-1).addScaledVector(side, -.35), weight);
    if (i < 2) spot.add(at).sub(palm(root, -1, held));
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
