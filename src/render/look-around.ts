// Objects the renderer prepares before the camera turns to them (waterfront/air-perf/look-around.js picks them).
// three meets an object only when it is in view: its shader program, its pictures and its shape then all start at
// once, for everything on the new side of a street corner. An object in this set passes every view test, so it goes
// through the same draw path (and the same per-frame budgets) while it is still beside or behind the car.
import * as THREE from "three";

export const lookAround = new Set<THREE.Object3D>();

let installed = false;
/** Lets the objects in the set pass three's own view test. */
export function installLookAround(): void {
  if (installed) return;
  installed = true;
  (globalThis as { __fcLookAround?: Set<THREE.Object3D> }).__fcLookAround = lookAround; // (scripts/qa/waterfront/late-meter.js leaves these out)
  const inView = THREE.Frustum.prototype.intersectsObject;
  THREE.Frustum.prototype.intersectsObject = function (object) {
    return (lookAround.size > 0 && lookAround.has(object)) || inView.call(this, object);
  };
}
