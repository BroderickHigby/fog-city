// The box the planting and the ground mask of Sutro Tower's hill cover, shared by the bake
// (make-sutro-forest.mjs, Node only) and the game (ground.js, planting.js).
/** [x0, z0, x1, z1] in game metres: Mount Sutro, the tower's hill and Twin Peaks. */
export const REGION = Object.freeze([-6250, 3600, -4250, 5350]);
/** Metres a pixel of sutro-ground.png. */
export const MASK_M = 2;
