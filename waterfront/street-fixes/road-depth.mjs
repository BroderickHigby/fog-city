// How far inside a street a place lies. For what is planted or laid beside a street from its own data (a park's trees from an
// aerial picture, a lawn drawn as one sheet): the game's streets do not run exactly where such data has them.
const CELL = 50;

/** The streets a car drives at ground level: no footpaths, no freeways, no bridges. */
export const groundStreets = (roads) => roads.edges.filter((e) => !e.pedestrian && e.kind !== 'freeway' && e.kind !== 'ramp' && !e.gradeSeparated && !e.bridge);

/**
 * (x, z) => metres inside the nearest curb line: positive in a street, negative beside it, `-reach` at that distance and beyond.
 * `box` [x0, z0, x1, z1] limits it to the streets of one place. A street's ends are round, so a junction's middle counts as street.
 */
export function createRoadDepth(roads, { box = null, reach = 6 } = {}) {
  const grid = new Map();
  for (const e of groundStreets(roads)) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], h = e.widthM / 2, r = h + reach;
    const x0 = Math.min(ax, bx) - r, x1 = Math.max(ax, bx) + r, z0 = Math.min(az, bz) - r, z1 = Math.max(az, bz) + r;
    if (box && (x1 < box[0] || x0 > box[2] || z1 < box[1] || z0 > box[3])) continue;
    const s = [ax, az, bx - ax, bz - az, h];
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
      const k = x + ',' + z, list = grid.get(k);
      if (list) list.push(s); else grid.set(k, [s]);
    }
  }
  return (x, z) => {
    let depth = -reach;
    for (const [ax, az, dx, dz, h] of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      const l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
      depth = Math.max(depth, h - Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return depth;
  };
}
