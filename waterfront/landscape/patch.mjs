// The photographed ground of Crissy Field and Marina Green as a height to ask: ground.js draws it as one mesh a site,
// on the city's 10 m lattice, a little over the city's own ground. Between the lattice points it runs straight, so it can
// lie well over the ground there. What is laid on it (the bike path) asks here how high it is drawn.
export const PATCH_CELL = 10, PATCH_LIFT = 0.045;

/** (x, z) => how high the photographed ground is drawn at a point, or -Infinity where none is. `sites`: [{ bounds }], `height`: the ground it is laid on. */
export function patchTop(sites, height) {
  const kept = new Map(), at = (i, j) => {
    const k = (i + 32768) * 65536 + j + 32768; let y = kept.get(k);
    if (y === undefined) kept.set(k, y = height(i * PATCH_CELL, j * PATCH_CELL) + PATCH_LIFT);
    return y;
  };
  return (x, z) => {
    if (!sites.some(({ bounds: [x0, z0, x1, z1] }) => x >= x0 && x <= x1 && z >= z0 && z <= z1)) return -Infinity;
    const i = Math.floor(x / PATCH_CELL), j = Math.floor(z / PATCH_CELL), u = x / PATCH_CELL - i, v = z / PATCH_CELL - j, b = at(i + 1, j), c = at(i, j + 1);
    // (the same diagonal as the mesh: ground.js, groundPatchSteps)
    return u + v <= 1 ? at(i, j) * (1 - u - v) + b * u + c * v : at(i + 1, j + 1) * (u + v - 1) + c * (1 - u) + b * (1 - v);
  };
}
