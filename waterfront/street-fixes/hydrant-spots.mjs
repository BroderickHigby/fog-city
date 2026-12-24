// Fire hydrants stand on the sidewalk. The hydrant points (public/tiles/sf/hydrants.json) and the road
// graph are separate surveys, so some points fall inside a drawn carriageway: a hydrant stood in a
// driving lane of The Embarcadero. Each such point moves square to the street, over the nearer kerb.
const CELL = 64;
/** Behind the kerb line, metres (the drawn kerb strip is 2.35 m deep), and how far a point may move. */
export const HYDRANT_INSET_M = 0.5, HYDRANT_MAX_MOVE_M = 14;

function segmentGrid(roads) {
  const grid = new Map();
  for (const e of roads.edges) {
    if (e.pedestrian || e.kind === 'freeway' || e.kind === 'ramp' || e.gradeSeparated || e.bridge) continue;
    const half = e.widthM / 2, reach = half + HYDRANT_INSET_M;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], seg = { ax, az, bx, bz, half };
      for (let x = Math.floor((Math.min(ax, bx) - reach) / CELL); x <= Math.floor((Math.max(ax, bx) + reach) / CELL); x++)
        for (let z = Math.floor((Math.min(az, bz) - reach) / CELL); z <= Math.floor((Math.max(az, bz) + reach) / CELL); z++) {
          const key = `${x},${z}`;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(seg);
        }
    }
  }
  return grid;
}

/** The segment whose carriageway (x, z) is deepest in: {in: metres inside the kerb line, nx, nz (away from the line)}, or null. */
function deepest(grid, x, z) {
  let best = null;
  for (const s of grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz);
    if (!l) continue;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (l * l))), d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t), inside = s.half - d;
    if (inside <= 0 || (best && inside <= best.in)) continue;
    const side = (z - s.az) * dx - (x - s.ax) * dz >= 0 ? 1 : -1;
    best = { in: inside, nx: -dz / l * side, nz: dx / l * side };
  }
  return best;
}

/**
 * The hydrants with every point inside a carriageway moved to the nearest free spot: straight over the
 * nearer kerb, over the far one, or along the street past a crossing. A point with no free spot within
 * HYDRANT_MAX_MOVE_M is left out. `blocked(x, z)`: true where a building stands. Input not changed.
 */
export function hydrantSpots(hydrants, roads, blocked = () => false) {
  const grid = segmentGrid(roads), free = (x, z) => !deepest(grid, x, z) && !blocked(x, z);
  return hydrants.flatMap((h) => {
    const at = deepest(grid, h.x, h.z);
    if (!at) return [h];
    let best = null;
    for (let along = 0; along <= HYDRANT_MAX_MOVE_M; along += 1) for (const a of along ? [-along, along] : [0]) for (const side of [1, -1]) {
      for (let out = side > 0 ? at.in + HYDRANT_INSET_M : 1; out <= HYDRANT_MAX_MOVE_M; out += 0.5) {
        const d = Math.hypot(a, out);
        if (d > HYDRANT_MAX_MOVE_M || (best && d >= best.d)) break;
        const x = h.x + at.nx * side * out - at.nz * a, z = h.z + at.nz * side * out + at.nx * a;
        // (the inset holds against the street it crosses too)
        if (free(x, z) && free(x - at.nx * side * HYDRANT_INSET_M * 0.8, z - at.nz * side * HYDRANT_INSET_M * 0.8)) { best = { d, x, z }; break; }
      }
    }
    return best ? [{ ...h, x: Math.round(best.x * 100) / 100, z: Math.round(best.z * 100) / 100, moved: true }] : [];
  });
}
