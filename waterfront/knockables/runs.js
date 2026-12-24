// Many objects share one mesh (a market, the crab stands); the ones a car knocked loose are drawn on their
// own (piece-view.js) and left out here.

/**
 * Draw `mesh` without the runs of vertices that have gone. runs: [{ key, start, count }] in the order of the
 * shape, which has no index; gone(key): true for a run to leave out. The material goes back to one draw when
 * none has.
 */
export function drawRuns(mesh, material, runs, gone) {
  const { geometry } = mesh, out = runs.filter((run) => gone(run.key));
  geometry.clearGroups();
  if (!out.length) { mesh.material = material; return; }
  let from = 0;
  for (const run of out) {
    if (run.start > from) geometry.addGroup(from, run.start - from, 0);
    from = run.start + run.count;
  }
  const all = geometry.attributes.position.count;
  if (all > from) geometry.addGroup(from, all - from, 0);
  mesh.material = [material];
}
