// Populated once by the promenade before it requests the closest visible rigs.
// The load gate reads this only before the first frame, without importing the renderer.
export const openingRigFiles = new Set();
