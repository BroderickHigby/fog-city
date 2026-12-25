// The forest of Mount Sutro and Twin Peaks near the eye: which tree model stands for each baked tree.
// planting.js draws the whole forest as simple shapes made to be seen from across the city. Beside a road
// they read as green blocks, so inside CLEAR_M hill-trees.js draws Golden Gate Park's tree models at the
// same places and the simple shapes are left out there. Pure data, no DOM.
import { Vector4 } from 'three';

/** Real trees are drawn out to EDGE_M; inside CLEAR_M no simple tree is. Between the two both stand, so no gap shows. */
export const EDGE_M = 235, CLEAR_M = 190;
/** The eye and the distance inside which the simple trees are left out (0 until the models are there). */
export const HILL_EYE = { value: new Vector4(0, 0, 0, 0) };

/** Low quality keeps the simple trees: its memory has no room for the models. `?hillTrees=0` too. */
export const hasHillTrees = (search = globalThis.location?.search ?? '') => {
  const q = new URLSearchParams(search);
  return q.get('quality') !== 'low' && q.get('hillTrees') !== '0';
};

/** The baked rows [x, y, z, height, seed] as the trees that golden-gate-park/groves.js draws. */
export function hillTrees({ gum = [], conifer = [], garden = [] }) {
  const out = [];
  const add = (rows, species) => {
    for (const [x, , z, height, seed] of rows) out.push({ id: 840000000 + out.length, x, z, height, seed: seed * 31 + 7, species: species(seed) });
  };
  add(gum, () => 'eucalyptus');
  add(conifer, (seed) => (seed % 9 < 5 ? 'cypress' : 'pine'));
  add(garden, (seed) => (seed % 2 ? 'round' : 'spreading'));
  return out;
}
