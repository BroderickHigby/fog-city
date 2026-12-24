// Everything the race can show is drawn once behind the loading picture: its shader, its shape and its pictures are then
// on the graphics chip. Before, an iPad stopped for three quarters of a second when the first race came to a new kind of wall.
import { BackSide, DoubleSide, MeshDepthMaterial } from 'three';

/** The shadow shader of a solid thing. It needs no picture and always culls the same side, whatever it draws. */
function solidShadow(side) {
  const material = new MeshDepthMaterial({ side });
  for (const [key, value] of [['side', side], ['map', null], ['alphaMap', null]]) Object.defineProperty(material, key, { get: () => value, set() {} });
  return material;
}

/**
 * Give everything solid its own shadow shader. three has one for all of them, which takes the picture of the mesh it
 * draws: so with other things in view it needs new shaders, in the middle of a race.
 */
export function steadyShadows(scene) {
  const one = solidShadow(BackSide), both = solidShadow(DoubleSide);
  scene.traverse((it) => { if (it.isMesh && it.castShadow && !it.customDepthMaterial && !(it.material.alphaTest > 0) && !it.material.alphaToCoverage) it.customDepthMaterial = it.material.side === DoubleSide ? both : one; });
}

/**
 * Glass and paint with two sides in one draw. three would draw them twice, back and front, and set up the program again
 * each time: at 60 pictures a second that was a millisecond of every one.
 */
export function onePass(scene) { scene.traverse((it) => { for (const material of [it.material].flat()) if (material) material.forceSinglePass = true; }); }

/** One frame with one mesh of every kind (the same material and the same corners), wherever it stands. Changes nothing else. `only`: a Set of the meshes to draw. */
export function drawEveryKind(renderer, scene, camera, only = null) {
  const seen = new Map(), before = [];
  scene.traverse((it) => {
    before.push([it, it.visible, it.frustumCulled, it.count]);
    it.visible = true;
    if (!it.isMesh) return;
    if (only && !only.has(it)) { it.visible = false; return; }
    const kinds = seen.get(it.material) ?? new Map(), corners = it.geometry.attributes.position, had = kinds.get(corners) ?? 0, kind = it.castShadow ? 2 : 1;
    it.visible = !(had & kind);
    kinds.set(corners, had | kind); seen.set(it.material, kinds);
    it.frustumCulled = false;
    if (it.isInstancedMesh) it.count = Math.max(1, it.count);
  });
  renderer.render(scene, camera);
  for (const [it, visible, culled, count] of before) { it.visible = visible; it.frustumCulled = culled; if (it.isInstancedMesh) it.count = count; }
}
