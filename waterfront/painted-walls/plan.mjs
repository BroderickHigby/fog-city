// Big painted walls (pure): which paintings there are, and the shape of one on its wall. walls.mjs lists the walls
// (make-walls.mjs, choose.mjs); index.js draws them.

/** Our own designs, in the order of the picture (make-paintings.mjs): two columns, four rows. */
export const PAINTINGS = Object.freeze(['poppies', 'octopus', 'fog', 'marigolds', 'heron', 'whale', 'cactus', 'hills']);
export const COLUMNS = 2, ROWS = 4;
/** Meters. `apart`: from one wall to the next; `twin`: from one painting to the same one; `roof`: free under the roof edge, behind the crown. */
export const WALL = Object.freeze({ leastLength: 8, mostLength: 34, leastHeight: 5.2, mostHeight: 14.5, mostSlope: 1.6, roof: 0.12, side: 0.25, out: 0.07, apart: 95, twin: 310 });

/**
 * One painting on its wall: { xyz (4 corners: low left, low right, top right, top left as seen from the street), uv, n }.
 * The picture is 2 to 1; a wall of another shape shows its middle part.
 */
export function paintingShape(wall) {
  const len = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]), ux = (wall.b[0] - wall.a[0]) / len, uz = (wall.b[1] - wall.a[1]) / len;
  const nx = -uz, nz = ux, wide = len - 2 * WALL.side, high = wall.top - wall.low, at = (s, y) => [wall.a[0] + ux * s + nx * WALL.out, y, wall.a[1] + uz * s + nz * WALL.out];
  const shape = wide / high, across = Math.min(1, shape / 2), up = Math.min(1, 2 / shape);
  const col = wall.art % COLUMNS, row = Math.floor(wall.art / COLUMNS), pad = 0.004;
  // (cut from the top more than from the foot: the plants and the sea stand at the foot)
  const u0 = 0.5 - across / 2, u1 = 0.5 + across / 2, v0 = (1 - up) * 0.35, v1 = v0 + up;
  const u = (t) => (col + pad + t * (1 - 2 * pad)) / COLUMNS, v = (t) => 1 - (row + 1 - (pad + t * (1 - 2 * pad))) / ROWS;
  return {
    xyz: [at(WALL.side, wall.low), at(len - WALL.side, wall.low), at(len - WALL.side, wall.top), at(WALL.side, wall.top)],
    uv: [[u(u0), v(v0)], [u(u1), v(v0)], [u(u1), v(v1)], [u(u0), v(v1)]], n: [nx, 0, nz], len: wide, high,
  };
}

/** (building id, outward x, outward z) => is this side of the house painted? Its doors, bays and window frames stay away. */
export function paintedSides(walls) {
  const by = new Map();
  for (const w of walls) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    by.set(w.id, [-(w.b[1] - w.a[1]) / len, (w.b[0] - w.a[0]) / len]);
  }
  return (id, nx, nz) => { const n = by.get(id); return !!n && n[0] * nx + n[1] * nz > 0.97; };
}
