// The forest of Mount Sutro, the tower's hill and Twin Peaks stands in the world by itself (2026-12-29).
//
// It used to hang on the model of Sutro Tower, which comes with the last landmarks, 2 s after the loading photo is gone. But two of
// the ten opening races start among its trees (Market Street, Twin Peaks). There the first pictures showed bare hills, and
// then the trees came, the near ones last. So:
//   - a start or a jump near it asks for the trees with its near street (`look`); everywhere else they come with the tower (`bring`);
//   - the city grows them, what the camera sees first (planting.js growPlantings);
//   - the loading photo waits until those that the camera sees stand there (`stands`, ../city.js nearParts).
// The data (sutro-forest.json, about 0.1 MB gzip) is a script of its own, not a part of the start's (sutro-forest-data.mjs: a
// dynamic import of the JSON file itself fails on the Vite dev server).
import { REGION } from './region.mjs';
import { plantingsStand, TIERS } from './planting.js';

export const loadForest = () => import('./sutro-forest-data.mjs').then((m) => m.default);

/** Does an eye at this place see full trees of the forest? */
export const amongTrees = (x, z) => Math.hypot(Math.max(REGION[0] - x, 0, x - REGION[2]), Math.max(REGION[1] - z, 0, z - REGION[3])) < TIERS.near;

/** `parent`: a group in the world's own frame (the trees are baked in world meters). `plant(data)`: makes the planting (createPlanting). */
export function createHillForest({ parent, plant, load = loadForest }) {
  let coming = null, group = null, over = false;
  const bring = () => (coming ??= load().then((data) => {
    if (over) return;
    group = plant(data);
    parent.add(group);
  }).catch((error) => { over = true; console.warn('[golden-gate-set] Sutro forest', error); }));
  const near = (at) => amongTrees(at.x, at.z);
  return {
    /** The trees come now, if they do not already. A promise: they stand in the scene, or cannot be had. */
    bring,
    /** The player is, or will be, at this place { x, z }: near the forest its trees are asked for. */
    look(at) { if (at && near(at)) void bring(); },
    /** No tree on a hill that this camera sees is still to come (the canopy on the bluff of the Golden Gate counts, too). */
    stands(camera) {
      if (!camera) return true;
      return (over || group !== null || !near(camera.position)) && plantingsStand(camera);
    },
    dispose() { over = true; group?.userData.dispose(); group = null; },
  };
}
