// The arms of a skinned body while its person cheers or films a car (thrills.mjs), laid over whatever clip plays.
// Each arm bone is turned from where the clip has it toward a direction in the body's own frame ([right, up, forward]),
// by the gesture's weight, and put back before the mixer runs again (as glances.mjs does with the head).
import { Quaternion, Vector3 } from 'three';

const ARMS = ['R', 'L'];
/** Direction of the upper arm and the forearm per gesture. `s`: 1 right, -1 left; t: seconds; p: the person's own offset. */
const POSES = {
  cheer: (s, t, p) => { const k = Math.sin(t * 9 + p) * .16; return [[.42 * s + k, .9, .12], [.14 * s + k * 1.6, 1, .1]]; },
  // (both hands bring the phone before the face)
  // After a tumble (tumble.mjs): a fist at the driver, both hands thrown up, or a good laugh with the hands on the belly.
  fist: (s, t, p) => s > 0 ? [[.5, .3, .62], [.1 + Math.sin(t * 13 + p) * .22, 1, .3 + Math.cos(t * 13 + p) * .18]] : [[-.62, -.72, -.1], [.72, -.35, .45]],
  hands: (s, t, p) => { const k = Math.sin(t * 5 + p) * .14; return [[.66 * s, -.35 + k, .45], [.5 * s, .75 + k, .42]]; },
  laugh: (s, t, p) => { const k = Math.sin(t * 17 + p) * .06; return [[.34 * s, -.85, .16 + k], [-.62 * s, -.12 + k, .72]]; },
  film: (s) => [[.3 * s, -.42, .8], [-.42 * s, .72, .62]],
};
const from = new Vector3(), to = new Vector3(), a = new Vector3(), b = new Vector3();
const world = new Quaternion(), swing = new Quaternion(), turn = new Quaternion(), inverse = new Quaternion();
const UP = new Vector3(0, 1, 0);

export function createGestures() {
  const rigs = new WeakMap(), posed = [];
  function rigOf(root) {
    let rig = rigs.get(root);
    if (rig !== undefined) return rig;
    const arms = ARMS.map((s) => ['UpperArm', 'Forearm', 'Hand'].map((n) => root.getObjectByName(`Bip01_${s}_${n}`)));
    rig = arms.every((arm) => arm.every(Boolean)) ? { arms } : null;
    rigs.set(root, rig);
    return rig;
  }
  function aim(bone, child, dir, heading, weight) {
    bone.updateWorldMatrix(true, false); child.updateWorldMatrix(false, false);
    from.subVectors(b.setFromMatrixPosition(child.matrixWorld), a.setFromMatrixPosition(bone.matrixWorld)).normalize();
    // (the body faces its compass heading: forward is (sin h, -cos h))
    const sin = Math.sin(heading), cos = Math.cos(heading);
    to.set(dir[0] * cos + dir[2] * sin, dir[1], dir[0] * sin - dir[2] * cos).normalize();
    turn.identity().slerp(swing.setFromUnitVectors(from, to), weight);
    bone.getWorldQuaternion(world).premultiply(turn);
    posed.push({ bone, original: bone.quaternion.clone() });
    bone.quaternion.copy(bone.parent.getWorldQuaternion(inverse).invert().multiply(world));
    bone.updateMatrixWorld(true);
  }
  return {
    begin() { for (let i = posed.length - 1; i >= 0; i--) posed[i].bone.quaternion.copy(posed[i].original); posed.length = 0; },
    /** Lay the gesture over the body. For 'film': where the phone is, in `phone` (a Matrix4), and true. */
    apply(root, kind, weight, heading, time, phase, phone) {
      const pose = POSES[kind], rig = root && pose && weight > .01 ? rigOf(root) : null;
      if (!rig) return false;
      rig.arms.forEach(([upper, fore, hand], i) => {
        const dirs = pose(i ? -1 : 1, time, phase);
        aim(upper, fore, dirs[0], heading, weight);
        aim(fore, hand, dirs[1], heading, weight);
      });
      if (kind !== 'film' || weight < .6) return false;
      a.setFromMatrixPosition(rig.arms[0][2].matrixWorld); b.setFromMatrixPosition(rig.arms[1][2].matrixWorld);
      a.add(b).multiplyScalar(.5); a.y += .07; a.x += Math.sin(heading) * .05; a.z -= Math.cos(heading) * .05;
      phone.makeRotationFromQuaternion(world.setFromAxisAngle(UP, -heading)).setPosition(a);
      return true;
    },
  };
}
