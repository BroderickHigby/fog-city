// Fire hydrants stand on the sidewalk. The hydrant points (public/tiles/sf/hydrants.json) and the road
// graph are separate surveys, so some points fall inside a drawn carriageway: a hydrant stood in a
// driving lane of The Embarcadero. Each such point moves square to the street, over the nearer kerb.
// The open middle of a crossing belongs to no street's own width, so the junction paving counts as well.
import { squareAt } from '../../src/sim/number-grid.ts';
import { streetGrid } from '../street-pieces.mjs';

const CELL = 64;
/** Behind the kerb line, metres (the drawn kerb strip is 2.35 m deep), and how far a point may move. */
export const HYDRANT_INSET_M = 0.5, HYDRANT_MAX_MOVE_M = 14;

function segmentGrid(roads) {
  const has = (e) => !(e.pedestrian || e.kind === 'freeway' || e.kind === 'ramp' || e.gradeSeparated || e.bridge);
  return { half: Float64Array.from(roads.edges, (e) => e.widthM / 2), ...streetGrid(roads.edges, CELL, (e) => has(e) ? e.widthM / 2 + HYDRANT_INSET_M : null) };
}

/** The segment whose carriageway (x, z) is deepest in: {in: metres inside the kerb line, nx, nz (away from the line)}, or null. */
function deepest({ grid, pieces, half }, x, z) {
  let best = null;
  for (let s = squareAt(grid, x, z), n = grid.starts[s]; n < grid.starts[s + 1]; n++) {
    const k = grid.items[n], ax = pieces.ax[k], az = pieces.az[k], dx = pieces.bx[k] - ax, dz = pieces.bz[k] - az, l = Math.hypot(dx, dz);
    if (!l) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l))), d = Math.hypot(x - ax - dx * t, z - az - dz * t), inside = half[pieces.edge[k]] - d;
    if (inside <= 0 || (best && inside <= best.in)) continue;
    const side = (z - az) * dx - (x - ax) * dz >= 0 ? 1 : -1;
    best = { in: inside, nx: -dz / l * side, nz: dx / l * side };
  }
  return best;
}

/** The nearest free spot around a point on the paving, with the inset free on all sides; or null. */
function besideCrossing(h, free, inset = HYDRANT_INSET_M * 0.8) {
  const ring = (x, z, r, f) => { for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12; if (!f(x + Math.cos(a) * r, z + Math.sin(a) * r)) return false; } return true; };
  for (let r = 0.25; r <= HYDRANT_MAX_MOVE_M; r += 0.25) for (let k = 0; k < 48; k++) {
    const a = k * Math.PI / 24, x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r;
    if (free(x, z) && ring(x, z, inset, free)) return { d: r, x, z };
  }
  return null;
}

/**
 * (hydrant) => the hydrant, moved to the nearest free spot if its point lies inside a carriageway or a crossing:
 * straight over the nearer kerb, over the far one, along the street past a crossing, or else to any side. A point
 * with no free spot within HYDRANT_MAX_MOVE_M gives null. `blocked(x, z)`: true where a building stands.
 * `crossing(x, z)`: true on the paving of a junction (it costs 0.1 ms a junction, so ask only for hydrants in view).
 */
export function createHydrantSpot(roads, blocked = () => false, crossing = () => false) {
  const streets = segmentGrid(roads), free = (x, z) => !deepest(streets, x, z) && !crossing(x, z) && !blocked(x, z);
  return (h) => {
    const at = deepest(streets, h.x, h.z);
    if (!at && !crossing(h.x, h.z)) return h;
    let best = null;
    if (at) for (let along = 0; along <= HYDRANT_MAX_MOVE_M; along += 1) for (const a of along ? [-along, along] : [0]) for (const side of [1, -1]) {
      for (let out = side > 0 ? at.in + HYDRANT_INSET_M : 1; out <= HYDRANT_MAX_MOVE_M; out += 0.5) {
        const d = Math.hypot(a, out);
        if (d > HYDRANT_MAX_MOVE_M || (best && d >= best.d)) break;
        const x = h.x + at.nx * side * out - at.nz * a, z = h.z + at.nz * side * out + at.nx * a;
        // (the inset holds against the street it crosses too)
        if (free(x, z) && free(x - at.nx * side * HYDRANT_INSET_M * 0.8, z - at.nz * side * HYDRANT_INSET_M * 0.8)) { best = { d, x, z }; break; }
      }
    }
    // (a narrow island has no room for the inset)
    best ??= besideCrossing(h, free) ?? besideCrossing(h, free, 0);
    return best ? { ...h, x: Math.round(best.x * 100) / 100, z: Math.round(best.z * 100) / 100, moved: true } : null;
  };
}

/** All the hydrants on their spots; the ones with none are left out. Input not changed. */
export function hydrantSpots(hydrants, roads, blocked, crossing) {
  const spot = createHydrantSpot(roads, blocked, crossing);
  return hydrants.flatMap((h) => spot(h) ?? []);
}
