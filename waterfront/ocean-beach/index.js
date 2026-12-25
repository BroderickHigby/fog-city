// Ocean Beach close to: clumps of dune grass on the dunes and on the bank between the two highways, round the player
// (wild-hill/index.js draws them). The sand and the plants' ground are in the city's own ground shader (ground.mjs).
// `?oceanBeach=0` leaves the clumps out.
import { BOUNDS, duneClumps } from './plan.mjs';
import { createWildHill } from '../wild-hill/index.js';

export function createOceanBeach(scene, ground, options = {}) {
  const [x0, z0, x1, z1] = BOUNDS;
  return createWildHill(scene, ground, {
    name: 'Ocean Beach', id: 'ocean-beach', off: 'oceanBeach', outline: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], bounds: BOUNDS, step: 1.25, trails: [], rocks: [],
    rules: { clumpsOf: (cx, cz, _mask, spacing) => duneClumps(cx, cz, ground, spacing) },
    mask: async () => () => null, bushes: async () => [],
  }, { ...options, addCover: undefined });
}
