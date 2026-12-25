// The darker foliage inside a crown: the lighter level's leaves, which the caller turns and draws smaller.
// A cypress or a pine gets three such layers, a turn and a little lower each. With one, its few flat pads stood
// apart on bare limbs like a bonsai; the old trees of the Presidio and the park carry one closed, shelving crown.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** [turn in radians, height shift as a share of the tree, width, height scale] of the layers a conifer adds. */
export const LAYERS = Object.freeze([[2.2, 0.035, 1.16, 0.97], [4.3, -0.05, 1.1, 1]].map(Object.freeze));
const made = new WeakMap();

export function innerFoliage(leaves, species, height) {
  if (species !== 'cypress' && species !== 'pine') return leaves;
  if (!made.has(leaves)) {
    const up = new T.Vector3(0, 1, 0), at = new T.Vector3(), turn = new T.Quaternion(), size = new T.Vector3();
    const merged = mergeGeometries([leaves, ...LAYERS.map(([angle, shift, wide, tall]) => leaves.clone().applyMatrix4(
      new T.Matrix4().compose(at.set(0, height * shift, 0), turn.setFromAxisAngle(up, angle), size.set(wide, tall, wide))))]);
    merged.computeBoundingBox(); merged.computeBoundingSphere();
    made.set(leaves, merged);
  }
  return made.get(leaves);
}
