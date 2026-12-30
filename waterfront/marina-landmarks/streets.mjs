// Clearance from the street graph: how far a point is outside the nearest carriageway
// (distance to the centreline less half the drawn width). Pure; built once per roads.json.
import { squareOf } from '../../src/sim/number-grid.ts';
import { streetGrid } from '../street-pieces.mjs';

export function streetGapFn(roads, cell = 60) {
  const edges = roads?.edges ?? [], half = Float64Array.from(edges, (e) => e.widthM / 2);
  const { grid, pieces: { edge, ax, az, bx, bz } } = streetGrid(edges, cell, (e, i) => half[i]);
  return (x, z) => {
    let best = Infinity;
    const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      for (let s = squareOf(grid, i, j), n = grid.starts[s]; n < grid.starts[s + 1]; n++) {
        const k = grid.items[n], dx = bx[k] - ax[k], dz = bz[k] - az[k], l = dx * dx + dz * dz;
        const t = l ? Math.max(0, Math.min(1, ((x - ax[k]) * dx + (z - az[k]) * dz) / l)) : 0;
        best = Math.min(best, Math.hypot(x - ax[k] - dx * t, z - az[k] - dz * t) - half[edge[k]]);
      }
    }
    return best;
  };
}

/** A ring shrunk toward its centre until every vertex is `clear` metres outside the streets. */
export function clearOfStreets(ring, gap, clear = 0.8) {
  const c = ring.reduce((m, p) => [m[0] + p[0] / ring.length, m[1] + p[1] / ring.length], [0, 0]);
  for (let k = 1; k >= 0.5; k -= 0.02) {
    const r = ring.map(([x, z]) => [c[0] + (x - c[0]) * k, c[1] + (z - c[1]) * k]);
    if (r.every(([x, z]) => gap(x, z) > clear)) return r;
  }
  return null;
}
