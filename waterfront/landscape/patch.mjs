// The photographed ground of Crissy Field, Marina Green, Fort Mason and the Washington campus as numbers: ground.js
// draws it as one mesh a site, a little over the city's own ground, and what lies on it (the bike path) asks its height.
//
// The city's ground is a 10 m lattice, and so is this one. But a street is cut into the terrain, and beside a street the
// ground leaves the plane between the lattice points by up to half a metre. A straight piece of photograph stood that
// much over the ground there: over the sidewalk of Mason Street, and through the paving of the bike path (issue 488).
// So a cell in which the ground is not flat is laid in parts of 2.5 m.
export const PATCH_CELL = 10, PATCH_LIFT = 0.045, PATCH_PARTS = 4;
/** A cell is flat when the ground in it stays this near to the plane between its corners, m. */
const FLAT = 0.03;
const PART = PATCH_CELL / PATCH_PARTS;

/** The value at (u, v), 0 to 1, between the corners a (0, 0), b (1, 0), c (0, 1) and d (1, 1): two triangles, with the diagonal of heightOnField and of the city's terrain mesh. */
const between = (a, b, c, d, u, v) => u + v <= 1 ? a * (1 - u - v) + b * u + c * v : d * (u + v - 1) + c * (1 - u) + b * (1 - v);

/** The lattice of one site. `nx`, `nz`: points a side, `at(a, b)`: the drawn height at a point of the 2.5 m lattice, `inParts(ix, iz)`: is this cell laid in parts?, `top(x, z)`: the drawn height at any point of it. */
export function patchLattice([x0, z0, x1, z1], height) {
  const left = Math.floor(x0 / PATCH_CELL) * PATCH_CELL, near = Math.floor(z0 / PATCH_CELL) * PATCH_CELL;
  const nx = Math.ceil((x1 - left) / PATCH_CELL) + 1, nz = Math.ceil((z1 - near) / PATCH_CELL) + 1, wide = (nx - 1) * PATCH_PARTS + 1;
  const kept = new Float32Array(wide * ((nz - 1) * PATCH_PARTS + 1)).fill(NaN), cells = new Int8Array((nx - 1) * (nz - 1)).fill(-1);
  const at = (a, b) => {
    const k = b * wide + a;
    if (Number.isNaN(kept[k])) kept[k] = height(left + a * PART, near + b * PART) + PATCH_LIFT;
    return kept[k];
  };
  const leaves = (ix, iz) => {
    const p = ix * PATCH_PARTS, q = iz * PATCH_PARTS, a = at(p, q), b = at(p + PATCH_PARTS, q), c = at(p, q + PATCH_PARTS), d = at(p + PATCH_PARTS, q + PATCH_PARTS);
    for (let j = 0; j <= PATCH_PARTS; j++) for (let i = 0; i <= PATCH_PARTS; i++)
      if (Math.abs(at(p + i, q + j) - between(a, b, c, d, i / PATCH_PARTS, j / PATCH_PARTS)) > FLAT) return true;
    return false;
  };
  const inParts = (ix, iz) => {
    const k = iz * (nx - 1) + ix;
    if (cells[k] < 0) cells[k] = leaves(ix, iz) ? 1 : 0;
    return cells[k] === 1;
  };
  const top = (x, z) => {
    const ix = Math.min(nx - 2, Math.floor((x - left) / PATCH_CELL)), iz = Math.min(nz - 2, Math.floor((z - near) / PATCH_CELL)), n = inParts(ix, iz) ? 1 : PATCH_PARTS;
    const u = (x - left) / (n * PART), v = (z - near) / (n * PART), a = Math.min(Math.floor(u), (wide - 1) / n - 1), b = Math.min(Math.floor(v), (nz - 1) * PATCH_PARTS / n - 1);
    return between(at(a * n, b * n), at((a + 1) * n, b * n), at(a * n, (b + 1) * n), at((a + 1) * n, (b + 1) * n), u - a, v - b);
  };
  return { left, near, nx, nz, at, inParts, top };
}

/** (x, z) => how high the photographed ground is drawn at a point, or -Infinity where none lies. `sites`: [{ bounds }], `height`: the ground it is laid on. */
export function patchTop(sites, height) {
  const laid = sites.map(({ bounds }) => ({ bounds, lattice: null }));
  return (x, z) => {
    let y = -Infinity;
    for (const site of laid) {
      const [x0, z0, x1, z1] = site.bounds;
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) y = Math.max(y, (site.lattice ??= patchLattice(site.bounds, height)).top(x, z));
    }
    return y;
  };
}

/** The mesh of one site in steps: { xyz, uv, turf, sand, indices }. `masks(x, z)`: [turf, sand] at a point of the 10 m lattice; in the parts of a cell they run straight between its corners. */
export function* patchSteps(bounds, height, masks) {
  const [x0, z0, x1, z1] = bounds, lattice = patchLattice(bounds, height), { left, near, nx, nz, at, inParts } = lattice;
  const xyz = [], uv = [], turf = [], sand = [], indices = [], parts = new Map();
  const put = (a, b, t, s) => {
    const x = left + a * PART, z = near + b * PART;
    xyz.push(x, at(a, b), z); uv.push((x - x0) / (x1 - x0), 1 - (z - z0) / (z1 - z0)); turf.push(t); sand.push(s);
    return turf.length - 1;
  };
  for (let iz = 0; iz < nz; iz++) {
    if (iz % 4 === 3) yield;
    for (let ix = 0; ix < nx; ix++) put(ix * PATCH_PARTS, iz * PATCH_PARTS, ...masks(left + ix * PATCH_CELL, near + iz * PATCH_CELL));
  }
  for (let iz = 0; iz + 1 < nz; iz++) {
    yield;
    for (let ix = 0; ix + 1 < nx; ix++) {
      const a = iz * nx + ix, b = a + 1, c = a + nx, d = c + 1;
      if (!inParts(ix, iz)) { indices.push(a, c, b, b, c, d); continue; }
      const point = (i, j) => {
        if (i % PATCH_PARTS === 0 && j % PATCH_PARTS === 0) return j ? (i ? d : c) : i ? b : a;
        const p = ix * PATCH_PARTS + i, q = iz * PATCH_PARTS + j, k = q * nx * PATCH_PARTS + p;
        let n = parts.get(k);
        if (n === undefined) parts.set(k, n = put(p, q, between(turf[a], turf[b], turf[c], turf[d], i / PATCH_PARTS, j / PATCH_PARTS), between(sand[a], sand[b], sand[c], sand[d], i / PATCH_PARTS, j / PATCH_PARTS)));
        return n;
      };
      for (let j = 0; j < PATCH_PARTS; j++) for (let i = 0; i < PATCH_PARTS; i++) indices.push(point(i, j), point(i, j + 1), point(i + 1, j), point(i + 1, j), point(i, j + 1), point(i + 1, j + 1));
    }
  }
  return { xyz, uv, turf, sand, indices };
}
