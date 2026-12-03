// air-perf 2 (2026-12-01): merge a still group's direct mesh children that share a material into one mesh
// per material (one draw instead of one per piece). For hand-built fronts made of many small quads.
//   mergeStaticChildren(root)  -> number of draws saved
// Only plain meshes are taken (not instanced, skinned, morphed, or with their own onBeforeRender); the
// merged geometry keeps the attributes the pieces share, in the group's own space. Pieces with different
// shadow flags, render order or attribute sets stay apart.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** The key pieces must share to be merged. Pure, for the spec. */
export function mergeKey(mesh) {
  const g = mesh.geometry;
  const attrs = Object.keys(g.attributes).sort().map((k) => `${k}:${g.attributes[k].itemSize}:${g.attributes[k].array.constructor.name}:${g.attributes[k].normalized}`).join(',');
  return [mesh.material.uuid, attrs, g.index ? 'i' : 'n', mesh.castShadow, mesh.receiveShadow, mesh.renderOrder, mesh.visible, mesh.layers.mask].join('|');
}

export function mergeStaticChildren(root) {
  const groups = new Map();
  for (const o of root.children) {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.children.length) continue;
    if (o.morphTargetInfluences || o.geometry.morphAttributes?.position || o.geometry.groups.length) continue;
    if (o.onBeforeRender !== T.Object3D.prototype.onBeforeRender || o.geometry.attributes.position?.isInterleavedBufferAttribute) continue;
    const k = mergeKey(o);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  let saved = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const parts = list.map((o) => { o.updateMatrix(); return o.geometry.clone().applyMatrix4(o.matrix); });
    const merged = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const first = list[0];
    const mesh = new T.Mesh(merged, first.material);
    mesh.name = first.name || 'merged';
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder; mesh.layers.mask = first.layers.mask;
    mesh.userData.airMerged = list.length;
    for (const o of list) { root.remove(o); o.geometry.dispose(); }
    root.add(mesh);
    saved += list.length - 1;
  }
  return saved;
}
