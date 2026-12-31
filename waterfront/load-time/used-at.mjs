// Where a file is used, told by the part of the game that places it.
//
// policy.json names the places of files that stand in one place or a few. A kind of tree, lamp or bench stands in many, and
// only the part that places them knows where. It says so just before it asks for the files:
//   usedAt(['models/street/bench-city_lod1.glb'], [[12, 40], [96, 41], ...]);
//   usedAt(['models/street/bench-city.glb'], [[12, 40], [96, 41], ...], { reach: 32, light: true });
//                                     (a full model: drawn within 32 m only, and the light one stands there until it comes)
//   usedAt(['models/vegetation/conifer-pine.glb'], 6200);                      (metres to the nearest one, when there are thousands)
//   usedAt(['models/ferry-building.glb'], [[12, 40]], { ahead: true });        (seen from there, on the way of the first half minute)
// The gate then fetches them nearest first (policy.mjs distanceTo), and the loading picture waits for them only if they are
// drawn in the near street and nothing stands there until they come (near-first.mjs). Several parts may use one file: the
// nearest use counts.
const told = new Map(); // key (policy.mjs assetKey) -> { r: 0, p: null, uses: [{ p | d, reach, light }] }

/**
 * `keys`: paths under the asset root. `where`: [[x, z], ...], or the metres from the viewer to the nearest one (Infinity: none
 * known). `reach`: metres from which the file is drawn at all, or from which anybody would miss it. `light`: a light model is drawn in its place until it comes.
 * `ahead`: the start itself does not show it, but the way of the drive does (near-first.mjs aheadOf).
 */
export function usedAt(keys, where, { reach = Infinity, light = false, ahead = false } = {}) {
  const use = { ...(typeof where === 'number' ? { d: where } : { p: where }), reach, light, ...(ahead ? { ahead } : {}) };
  for (const key of keys) {
    const place = told.get(key);
    if (place) place.uses.push(use); // (in place: a file that already waits is sorted by it)
    else told.set(key, { r: 0, p: null, uses: [use] });
  }
}

/** What was told for a file (policy.mjs placesFor), or null. */
export const toldPlace = (key) => told.get(key) ?? null;
