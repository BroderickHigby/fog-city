// Distance from a point to the nearest road edge, from the SF road graph (public/tiles/sf/roads.json:
// edges with polyline `points` [[x, z], ...] and `widthM`). A uniform grid of piece numbers keeps a
// query to a few dozen pieces. The wet-pavement pass fades off the road network with it, and the tires' ground
// (landscape/driving-surface.mjs) gives a street precedence over a lawn.
import { squareAt } from '../../src/sim/number-grid.ts';
import { streetGrid } from '../street-pieces.mjs';

const CELL_M = 48;

/**
 * Build an index over `roads.edges`. Returns distance(x, z): metres from (x, z) to the nearest
 * road edge (0 on a carriageway), or Infinity beyond `reach` metres of every road.
 */
export function roadDistance(roads, reach = 40) {
  const edges = Array.isArray(roads?.edges) ? roads.edges : [];
  const half = Float64Array.from(edges, (e) => Math.max(1.5, (Number(e?.widthM) || 7) / 2));
  const { grid, pieces: { count, edge, ax, az, bx, bz } } = streetGrid(edges, CELL_M, (e, i) => half[i] + reach);
  const distance = (x, z) => {
    let best = Infinity;
    for (let s = squareAt(grid, x, z), n = grid.starts[s]; n < grid.starts[s + 1]; n++) {
      const id = grid.items[n], dx = bx[id] - ax[id], dz = bz[id] - az[id], len = dx * dx + dz * dz;
      const t = len > 0 ? Math.min(1, Math.max(0, ((x - ax[id]) * dx + (z - az[id]) * dz) / len)) : 0;
      const d = Math.hypot(x - ax[id] - dx * t, z - az[id] - dz * t) - half[edge[id]];
      if (d < best) best = d;
    }
    return best > reach ? Infinity : Math.max(0, best);
  };
  distance.segments = count;
  return distance;
}
