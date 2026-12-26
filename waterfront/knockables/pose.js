// The drawn pose of a loose object (knocks.mjs): a matrix for an instance whose model stands on its base
// (y = 0, centered on the item's place). The body turns about its center of mass, `cy` over that base.
import * as T from 'three';

const turn = new T.Quaternion(), at = new T.Vector3(), one = new T.Vector3(1, 1, 1);
export function knockedMatrix(pose, out = new T.Matrix4()) {
  turn.fromArray(pose.q);
  at.set(0, -pose.cy, 0).applyQuaternion(turn);
  at.x += pose.x; at.y += pose.y; at.z += pose.z;
  return out.compose(at, turn, one);
}
