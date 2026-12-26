// Distance from a point to the nearest road edge, from the SF road graph (public/tiles/sf/roads.json:
// edges with polyline `points` [[x, z], ...] and `widthM`). A uniform grid of segment ids keeps a
// query to a few dozen segments. The wet-pavement pass fades off the road network with it, and the tires' ground
// (landscape/driving-surface.mjs) gives a street precedence over a lawn.

const CELL_M = 48;

const key = (i, j) => i * 73856093 ^ j * 19349663;
// The streets' pieces, kept for each road graph: the tires' ground and the wet pavement both ask for them at the start.
const kept = new WeakMap();
function segmentsOf(edges) {
  let all = kept.get(edges);
  if (all) return all;
  all = { ax: [], az: [], bx: [], bz: [], half: [] };
  for (const edge of edges) {
    const pts = edge?.points;
    if (!Array.isArray(pts)) continue;
    const h = Math.max(1.5, (Number(edge.widthM) || 7) / 2);
    for (let k = 1; k < pts.length; k++) {
      const x0 = pts[k - 1][0], z0 = pts[k - 1][1], x1 = pts[k][0], z1 = pts[k][1];
      if (!Number.isFinite(x0) || !Number.isFinite(z0) || !Number.isFinite(x1) || !Number.isFinite(z1)) continue;
      all.ax.push(x0); all.az.push(z0); all.bx.push(x1); all.bz.push(z1); all.half.push(h);
    }
  }
  kept.set(edges, all);
  return all;
}

/**
 * Build an index over `roads.edges`. Returns distance(x, z): metres from (x, z) to the nearest
 * road edge (0 on a carriageway), or Infinity beyond `reach` metres of every road.
 */
export function roadDistance(roads, reach = 40) {
  const { ax, az, bx, bz, half } = segmentsOf(Array.isArray(roads?.edges) ? roads.edges : []);
  const grid = new Map();
  for (let id = 0; id < ax.length; id++) {
    const pad = half[id] + reach;
    const i1 = Math.floor((Math.max(ax[id], bx[id]) + pad) / CELL_M);
    const j0 = Math.floor((Math.min(az[id], bz[id]) - pad) / CELL_M), j1 = Math.floor((Math.max(az[id], bz[id]) + pad) / CELL_M);
    for (let i = Math.floor((Math.min(ax[id], bx[id]) - pad) / CELL_M); i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const c = key(i, j), list = grid.get(c);
        if (list) list.push(id);
        else grid.set(c, [id]);
      }
    }
  }
  const distance = (x, z) => {
    const list = grid.get(key(Math.floor(x / CELL_M), Math.floor(z / CELL_M)));
    if (!list) return Infinity;
    let best = Infinity;
    for (const id of list) {
      const dx = bx[id] - ax[id], dz = bz[id] - az[id], len = dx * dx + dz * dz;
      const t = len > 0 ? Math.min(1, Math.max(0, ((x - ax[id]) * dx + (z - az[id]) * dz) / len)) : 0;
      const d = Math.hypot(x - ax[id] - dx * t, z - az[id] - dz * t) - half[id];
      if (d < best) best = d;
    }
    return best > reach ? Infinity : Math.max(0, best);
  };
  distance.segments = ax.length;
  return distance;
}
