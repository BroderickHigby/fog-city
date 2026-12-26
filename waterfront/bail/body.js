// The drawn driver: turns the player's own walking body (src/render/player-body.ts) to a set of joints (points.mjs) for
// the way out of the car, the tumble and getting up. The trunk is set by the hips and the shoulders, each limb is aimed at
// its next joint, and the head looks where the driver looks. The bones it turned are put back before the clip plays again.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { J } from './points.mjs';

const a = new Vector3(), b = new Vector3(), c = new Vector3(), x = new Vector3(), y = new Vector3(), z = new Vector3();
const q = new Quaternion(), qa = new Quaternion(), qp = new Quaternion(), m = new Matrix4();
const UP = new Vector3(0, 1, 0);
const LIMBS = [['L_UpperArm', 'L_Forearm', 'elL', 'shL'], ['L_Forearm', 'L_Hand', 'haL', 'elL'], ['R_UpperArm', 'R_Forearm', 'elR', 'shR'], ['R_Forearm', 'R_Hand', 'haR', 'elR'],
  ['L_Thigh', 'L_Calf', 'knL', 'hipL'], ['L_Calf', 'L_Foot', 'anL', 'knL'], ['R_Thigh', 'R_Calf', 'knR', 'hipR'], ['R_Calf', 'R_Foot', 'anR', 'knR']];

/** Turn a bone by a turn in the world (its children follow). */
function turnWorld(bone, by) {
  bone.getWorldQuaternion(qa);
  bone.parent.getWorldQuaternion(qp);
  bone.quaternion.copy(qp.invert().multiply(by).multiply(qa));
  bone.updateMatrixWorld(true);
}
/** The turn of a trunk whose left side points along `left` and whose spine along `spine` (made square). */
function basis(out, left, spine) {
  y.copy(spine).normalize();
  z.crossVectors(left, y).normalize();
  x.crossVectors(y, z);
  return out.setFromRotationMatrix(m.makeBasis(x, y, z));
}

export function createRiderBody() {
  let root = null, bones = null, saved = null;
  const from = new Quaternion(), to = new Quaternion(), left = new Vector3(), spine = new Vector3();
  const at = (v, p) => v.set(p[0], p[1], p[2]);
  function find(r) {
    if (root === r) return bones;
    root = r; saved = null;
    const get = (n) => r.getObjectByName('Bip01_' + n);
    bones = { pelvis: get('Pelvis'), spine: get('Spine1') ?? get('Spine'), neck: get('Neck'), head: get('Head'), feet: [[get('L_Foot'), get('L_Toe0')], [get('R_Foot'), get('R_Toe0')]] };
    for (const [p, n] of LIMBS) { bones[p] = get(p); bones[n] = get(n); }
    if (Object.values(bones).flat(2).some((v) => !v)) { console.warn('[bail] the body has no such bones'); bones = null; }
    return bones;
  }
  /** Before the walking clip moves the bones: what a pose turned goes back. */
  function restore() {
    if (!saved) return;
    bones.pelvis.position.copy(saved.at);
    for (const [bone, was] of saved.turns) bone.quaternion.copy(was);
    saved = null;
  }
  const trunk = (out, shL, shR, hipL, hipR) => {
    left.subVectors(hipL, hipR).normalize().add(c.subVectors(shL, shR).normalize());
    spine.copy(shL).add(shR).sub(hipL).sub(hipR);
    return basis(out, left, spine);
  };
  const world = (name) => bones[name].getWorldPosition(new Vector3());
  /**
   * Pose the body root `r` to the joints `P`. `look`: the way the eyes go ([x, y, z], or null: with the trunk).
   * `feet`: the ways the shoes point ([left, right], or null: with the shins). `curl`: how far the back is round (radians).
   */
  function pose(r, P, look = null, feet = null, curl = 0) {
    if (!find(r)) return false;
    restore();
    const turned = [bones.pelvis, bones.spine, bones.neck, bones.head, ...LIMBS.map(([p]) => bones[p]), ...bones.feet.map(([f]) => f)];
    saved = { at: bones.pelvis.position.clone(), turns: turned.map((bone) => [bone, bone.quaternion.clone()]) };
    r.updateMatrixWorld(true);
    // The face's own way before anything turns, to know later where it looks.
    const face = new Vector3(0, 0, -1).applyQuaternion(r.getWorldQuaternion(q)), faced = bones.head.getWorldQuaternion(new Quaternion()).invert();
    const ways = bones.feet.map(([f, t]) => new Vector3().subVectors(t.getWorldPosition(b), f.getWorldPosition(a)).applyQuaternion(f.getWorldQuaternion(q).invert()));
    trunk(from, world('L_UpperArm'), world('R_UpperArm'), world('L_Thigh'), world('R_Thigh'));
    trunk(to, at(new Vector3(), P[J.shL]), at(new Vector3(), P[J.shR]), at(new Vector3(), P[J.hipL]), at(new Vector3(), P[J.hipR]));
    turnWorld(bones.pelvis, q.copy(to).multiply(from.invert()));
    // Hips where the joints say.
    a.addVectors(world('L_Thigh'), world('R_Thigh')).multiplyScalar(0.5);
    at(b, P[J.hipL]).add(at(c, P[J.hipR])).multiplyScalar(0.5).sub(a);
    bones.pelvis.getWorldPosition(a).add(b);
    bones.pelvis.position.copy(bones.pelvis.parent.worldToLocal(a));
    bones.pelvis.updateMatrixWorld(true);
    // The chest turns on over the hips toward the shoulders.
    a.subVectors(world('L_UpperArm'), world('R_UpperArm')).normalize();
    at(b, P[J.shL]).sub(at(c, P[J.shR])).normalize();
    turnWorld(bones.spine, q.setFromUnitVectors(a, b));
    // (round: the hips tip back and the chest forward, about the middle of the back)
    if (curl) for (const [bone, share] of [[bones.pelvis, -0.4], [bones.spine, 1], [bones.neck, 0.3]]) turnWorld(bone, q.setFromAxisAngle(b, curl * share));
    for (const [p, n, end, start] of LIMBS) {
      bones[p].getWorldPosition(a); bones[n].getWorldPosition(b);
      b.sub(a).normalize();
      // (aimed from the joint as drawn: small differences of measure never add up at the hands and shoes)
      at(c, P[J[end]]).sub(end.startsWith('el') || end.startsWith('kn') ? at(x, P[J[start]]) : a).normalize();
      turnWorld(bones[p], q.setFromUnitVectors(b, c));
    }
    if (look) {
      // The neck takes half of the way there, the head the rest; never more than the neck can.
      for (const [bone, share] of [[bones.neck, 0.5], [bones.head, 1]]) {
        a.copy(face).applyQuaternion(faced).applyQuaternion(bones.head.getWorldQuaternion(q));
        at(b, look).normalize();
        const angle = Math.min(1.5, a.angleTo(b)) * share;
        if (angle > 1e-3) turnWorld(bone, q.setFromAxisAngle(c.crossVectors(a, b).normalize(), angle));
      }
      // Level eyes: the top of the head leans no more than a little.
      const crown = a.set(0, 1, 0).applyQuaternion(r.getWorldQuaternion(q)).applyQuaternion(faced).applyQuaternion(bones.head.getWorldQuaternion(q));
      at(b, look).normalize();
      crown.addScaledVector(b, -crown.dot(b)).normalize();
      c.copy(UP).addScaledVector(b, -b.y).normalize();
      const tilt = Math.atan2(x.crossVectors(crown, c).dot(b), crown.dot(c));
      turnWorld(bones.head, q.setFromAxisAngle(b, tilt * 0.75));
    }
    if (feet) bones.feet.forEach(([f], i) => {
      a.copy(ways[i]).applyQuaternion(f.getWorldQuaternion(q)).normalize();
      turnWorld(f, q.setFromUnitVectors(a, at(b, feet[i]).normalize()));
    });
    return true;
  }
  return { pose, restore };
}
