// Shapes that go for good: a tile behind the car, a curb strip out of range, a detail mesh that a newer one replaces.
//
// geometry.dispose() alone lets three draw the shape again later. Where the numbers of a drawn shape live on the GPU
// only (a phone: waterfront/air-perf/geometry-release.js), its buffers then have to wait for the garbage collector,
// and a drive across town left up to 46 MB of streets on the graphics chip that way.
import type * as THREE from "three";

const NONE = new Float32Array(0);

/**
 * Frees a shape that nothing will draw or read again: its GPU buffers go now, and on a phone or tablet its numbers too
 * (`fcForChip` stands on every attribute where they live on the GPU only). Not for a shared shape.
 */
export function dropGeometry(geometry: THREE.BufferGeometry): void {
  geometry.dispose();
  for (const attribute of [...Object.values(geometry.attributes), ...Object.values(geometry.morphAttributes).flat(), geometry.index]) {
    if (!attribute) continue;
    const numbers = "data" in attribute ? attribute.data : attribute;
    if ("fcForChip" in numbers) numbers.array = NONE;
  }
}

/** dropGeometry() for every shape under `root`. */
export function dropShapes(root: THREE.Object3D): void {
  root.traverse((o) => {
    const { geometry } = o as THREE.Mesh;
    if (geometry) dropGeometry(geometry);
  });
}
