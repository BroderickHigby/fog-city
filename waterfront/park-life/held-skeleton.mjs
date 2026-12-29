// A body that keeps its pose for some frames needs no new bones in them: three.js would place every bone again,
// multiply and upload them all for each frame. Held, the last picture of the bones moves and turns with the body.
import * as T from 'three';

/** Gives a skinned body { pose(), keep() }: call pose() before its bones move, and keep() in a frame in which they do not. */
export function heldSkeleton(body) {
  const state = { fresh: true, drawn: false };
  body.traverse((o) => {
    if (o.isBone && !o.parent?.isBone) o.updateMatrixWorld = function (force) { if (state.fresh) T.Bone.prototype.updateMatrixWorld.call(this, force); };
    if (!o.isSkinnedMesh) return;
    // (a mesh that moves with held bones keeps the inverse of the place where they were taken)
    o.updateMatrixWorld = function (force) { (state.fresh ? T.SkinnedMesh : T.Mesh).prototype.updateMatrixWorld.call(this, force); };
    const update = o.skeleton.update;
    if (update.held) return;
    o.skeleton.update = function () { if (state.fresh) { update.call(this); state.drawn = true; } };
    o.skeleton.update.held = true;
  });
  return {
    pose() { state.fresh = true; state.drawn = false; },
    keep() { if (state.drawn) state.fresh = false; },
  };
}
