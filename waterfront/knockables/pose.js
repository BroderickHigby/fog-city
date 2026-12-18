// The drawn pose of a knocked object (knocks.mjs): where it flew and how far it has tumbled, as a
// matrix for an instance whose model stands on its base (y = 0) facing -z. `half` is the object's
// half width: lying on its side, it rests that far up so it does not sink into the ground.
import * as T from 'three';

const axis = new T.Vector3(), turn = new T.Quaternion(), tumble = new T.Quaternion(), up = new T.Vector3(0, 1, 0), at = new T.Vector3(), one = new T.Vector3(1, 1, 1);
/** `yaw` the instance's own turn about +y (as its layer composes it); returns `out`. */
export function knockedMatrix(pose, yaw, half, out = new T.Matrix4()) {
  turn.setFromAxisAngle(up, yaw);
  tumble.setFromAxisAngle(axis.set(pose.ax, 0, pose.az).normalize(), pose.tilt);
  at.set(pose.x, pose.base + pose.y + half * Math.abs(Math.sin(pose.tilt)), pose.z);
  return out.compose(at, tumble.multiply(turn), one);
}
