// The triangles of a lawn on the drawn city ground (ground.js). The surveyed ground is a 10 m lattice, but beside a street that is
// laid level (../road-level) it is a 2.5 m one: a lawn in squares of 10 m would reach from the hillside over the lane like a bridge
// (McDowell Avenue at Fort Mason, issue 828). A square whose ground is not one of those two flat triangles is cut into squares of 2.5 m.
export const CELL = 10;
const FINE = 4, FLAT = .02; // squares along the side of a cut one; m: what may lie between a square of 10 m and the ground

/** { points: [[x, z]], heights, indices } of the lattice over [x0, z0, x1, z1]; a generator that pauses after every few rows. */
export function* lawnLattice([x0, z0, x1, z1], height) {
  const left = Math.floor(x0 / CELL) * CELL, top = Math.floor(z0 / CELL) * CELL, M = CELL / FINE;
  const nx = Math.ceil((x1 - left) / CELL), nz = Math.ceil((z1 - top) / CELL), wide = nx * FINE + 1;
  const points = [], heights = [], indices = [], at = new Map(), known = new Map();
  const look = (i, k) => {
    const key = k * wide + i;
    if (!known.has(key)) known.set(key, height(left + i * M, top + k * M));
    return known.get(key);
  };
  const node = (i, k) => {
    const key = k * wide + i;
    if (!at.has(key)) { at.set(key, points.length); points.push([left + i * M, top + k * M]); heights.push(look(i, k)); }
    return at.get(key);
  };
  // (same diagonal as heightOnField and the San Francisco terrain mesh)
  const square = (i, k, size) => {
    const a = node(i, k), b = node(i + size, k), c = node(i, k + size), d = node(i + size, k + size);
    indices.push(a, c, b, b, c, d);
  };
  for (let kz = 0; kz < nz; kz++) {
    if (kz % 2 === 1) yield;
    for (let kx = 0; kx < nx; kx++) {
      const i = kx * FINE, k = kz * FINE;
      const a = look(i, k), b = look(i + FINE, k), c = look(i, k + FINE), d = look(i + FINE, k + FINE);
      let flat = true;
      for (let v = 0; flat && v <= FINE; v++) for (let u = 0; flat && u <= FINE; u++) {
        const s = u / FINE, t = v / FINE, plane = s + t <= 1 ? a + (b - a) * s + (c - a) * t : d + (c - d) * (1 - s) + (b - d) * (1 - t);
        flat = Math.abs(look(i + u, k + v) - plane) <= FLAT;
      }
      if (flat) square(i, k, FINE);
      else for (let v = 0; v < FINE; v++) for (let u = 0; u < FINE; u++) square(i + u, k + v, 1);
    }
  }
  return { points, heights, indices };
}
