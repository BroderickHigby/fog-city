// Hidden subtrees keep their world matrices until they show again (air-perf 3, 2026-12-02).
//
// three's scene.updateMatrixWorld() (once per render: the screen, the shadow map, the wet road's mirror)
// walks every object, visible or not. On the ride along some 7,500 of the scene's 10,500 objects are
// hidden or under a hidden parent (crowd skeletons waiting in the pool, far cars, night lights by day),
// and that walk was some 10 % of the main thread at CPU x3. Here, only inside the scene's own walk, a
// hidden object and everything under it are passed over. Nothing hidden is drawn, so the picture is the
// same: an object that was passed over keeps `matrixWorldNeedsUpdate`, and the first walk after it shows
// again brings it and its children up to date before they are drawn. A direct call on an object
// (obj.updateMatrixWorld(), getWorldPosition, Box3.setFromObject) is not changed.
// Off with ?quality=cinema, ?trailer= and ?hiddenSkip=0 (installed from air-perf/governor.js).
import * as T from 'three';

export function installHiddenMatrixSkip({ enabled = true } = {}) {
  const stats = { on: false };
  if (!enabled || globalThis.__fcHiddenSkip) return stats;
  const base = T.Object3D.prototype.updateMatrixWorld;
  let walking = false;
  T.Object3D.prototype.updateMatrixWorld = function (force) {
    if (walking && this.visible === false && !this.isBone) { // (src/render/bone-walk.ts hides the bones of shown people)
      if (force) this.matrixWorldNeedsUpdate = true;
      return;
    }
    return base.call(this, force);
  };
  const sceneOwn = Object.hasOwn(T.Scene.prototype, 'updateMatrixWorld') ? T.Scene.prototype.updateMatrixWorld : null;
  T.Scene.prototype.updateMatrixWorld = function (force) {
    if (walking) return (sceneOwn ?? base).call(this, force);
    walking = true;
    try { return (sceneOwn ?? base).call(this, force); } finally { walking = false; }
  };
  globalThis.__fcHiddenSkip = true;
  stats.on = true;
  return stats;
}
