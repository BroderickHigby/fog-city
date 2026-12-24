// Everything the race can show is drawn once behind the loading picture: its shader, its shape and its pictures are then
// on the graphics chip. Before, an iPad stopped for three quarters of a second when the first race came to a new kind of wall.

/** One frame with one mesh of every kind (the same material and the same corners), wherever it stands. Changes nothing else. */
export function drawEveryKind(renderer, scene, camera) {
  const seen = new Map(), before = [];
  scene.traverse((it) => {
    before.push([it, it.visible, it.frustumCulled, it.count]);
    it.visible = true;
    if (!it.isMesh) return;
    const kinds = seen.get(it.material) ?? new Map(), corners = it.geometry.attributes.position, had = kinds.get(corners) ?? 0, kind = it.castShadow ? 2 : 1;
    it.visible = !(had & kind);
    kinds.set(corners, had | kind); seen.set(it.material, kinds);
    it.frustumCulled = false;
    if (it.isInstancedMesh) it.count = Math.max(1, it.count);
  });
  renderer.render(scene, camera);
  for (const [it, visible, culled, count] of before) { it.visible = visible; it.frustumCulled = culled; if (it.isInstancedMesh) it.count = count; }
}
