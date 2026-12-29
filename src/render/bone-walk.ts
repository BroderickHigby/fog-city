// A crowd body has about eighty bones and one or two meshes. three's draw walk visits every visible object of
// the scene, in the screen pass and again in the shadow pass, so the bones of twenty people cost more than their
// meshes. Bones are never drawn: with the top bone marked not visible both walks stop there. The matrix walk
// still poses them (waterfront/air-perf/hidden-matrix.js passes over hidden objects, but not over bones).
import type * as THREE from "three";

/** Keep `root`'s skeletons out of the draw walks. A skeleton that carries anything drawable is left as it is. */
export function hideBones(root: THREE.Object3D): void {
  const tops: THREE.Object3D[] = [];
  root.traverse(o => { if ((o as THREE.Bone).isBone && !(o.parent as THREE.Bone | null)?.isBone) tops.push(o); });
  for (const top of tops) {
    let onlyBones = true;
    top.traverse(o => {
      const drawn = o as THREE.Object3D & { isMesh?: boolean; isLine?: boolean; isPoints?: boolean; isSprite?: boolean; isLight?: boolean };
      if (drawn.isMesh || drawn.isLine || drawn.isPoints || drawn.isSprite || drawn.isLight) onlyBones = false;
    });
    if (onlyBones) top.visible = false;
  }
}
