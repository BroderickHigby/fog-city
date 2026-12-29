// Which streets get the double yellow line that is painted from afar (shaders.js, ROAD_AIR).
// Near the car the paint is a mesh of its own (markings.js): it follows roads.json, so only two-way arterials
// and collectors have a yellow line. The far line knew nothing but the width of the ribbon. Residential
// streets (11 m) and one-way collectors (11.4 m, the same as the two-way ones) got it too, and it ran away
// from the car: always there 40 m ahead, never under the wheels.
// The class of a street is in its ribbon's gray (pipeline/lib/mesh.ts, ROAD_COLOR). One-way is in no tile:
// markOneWay writes it into the alpha of the ribbon's vertex color, which an opaque road does not use.

/** Gray of a collector's ribbon in the tiles, as red out of 255 (a residential street has 13). */
export const COLLECTOR_RED = 12;
/** A vertex may stand this far from the place its u gives it across the street, metres (bends, corrected tiles). */
const SLACK_M = 0.6;
const CELL_M = 64;

/** Index of the one-way collectors' segments by cell. `at(x, z, u)`: is a ribbon vertex there, with `u` across the
 * street (0 to 1), part of one of them? Where a two-way street crosses one, its line ends at the junction. */
export function oneWayIndex(edges) {
  const cells = new Map();
  for (const e of edges) {
    if (e.kind !== 'collector' || !e.oneway || e.pedestrian) continue;
    const reach = e.widthM / 2 + SLACK_M;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
      const segment = { ax, az, dx: bx - ax, dz: bz - az, width: e.widthM };
      for (let cx = Math.floor((Math.min(ax, bx) - reach) / CELL_M); cx <= Math.floor((Math.max(ax, bx) + reach) / CELL_M); cx++) {
        for (let cz = Math.floor((Math.min(az, bz) - reach) / CELL_M); cz <= Math.floor((Math.max(az, bz) + reach) / CELL_M); cz++) {
          const key = `${cx},${cz}`;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(segment);
        }
      }
    }
  }
  return {
    at(x, z, u) {
      for (const s of cells.get(`${Math.floor(x / CELL_M)},${Math.floor(z / CELL_M)}`) ?? []) {
        const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / (s.dx * s.dx + s.dz * s.dz || 1)));
        if (Math.abs(Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) - Math.abs(u - 0.5) * s.width) < SLACK_M) return true;
      }
      return false;
    },
  };
}

/** Alpha 0 on the ribbons of one-way collectors. Once per tile, before it is drawn. Returns the vertices marked. */
export function markOneWay(geometry, matrixWorld, index) {
  const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv'), color = geometry.getAttribute('color');
  if (!position || !uv || color?.itemSize !== 4) return 0;
  const e = matrixWorld.elements;
  let marked = 0;
  for (let i = 0; i < position.count; i++) {
    if (Math.round(color.getX(i) * 255) !== COLLECTOR_RED) continue;
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    if (!index.at(e[0] * x + e[4] * y + e[8] * z + e[12], e[2] * x + e[6] * y + e[10] * z + e[14], uv.getX(i))) continue;
    color.setW(i, 0);
    marked++;
  }
  if (marked) color.needsUpdate = true;
  return marked;
}
