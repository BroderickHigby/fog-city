// Distance from a point to the nearest road edge, from the SF road graph (public/tiles/sf/roads.json:
// edges with polyline `points` [[x, z], ...] and `widthM`). A uniform grid of segment ids keeps a
// query to a few dozen segments. Used only to fade the wet-pavement pass off the road network.

const CELL_M = 48;

/**
 * Build an index over `roads.edges`. Returns distance(x, z): metres from (x, z) to the nearest
 * road edge (0 on a carriageway), or Infinity beyond `reach` metres of every road.
 */
export function roadDistance(roads, reach = 40) {
  const edges = Array.isArray(roads?.edges) ? roads.edges : [];
  const ax = [], az = [], bx = [], bz = [], half = [];
  const grid = new Map();
  const key = (i, j) => i * 73856093 ^ j * 19349663;
  for (const edge of edges) {
    const pts = edge?.points;
    if (!Array.isArray(pts)) continue;
    const h = Math.max(1.5, (Number(edge.widthM) || 7) / 2);
    for (let k = 1; k < pts.length; k++) {
      const [x0, z0] = pts[k - 1], [x1, z1] = pts[k];
      if (![x0, z0, x1, z1].every(Number.isFinite)) continue;
      const id = ax.length;
      ax.push(x0); az.push(z0); bx.push(x1); bz.push(z1); half.push(h);
      const pad = h + reach;
      for (let i = Math.floor((Math.min(x0, x1) - pad) / CELL_M); i <= Math.floor((Math.max(x0, x1) + pad) / CELL_M); i++) {
        for (let j = Math.floor((Math.min(z0, z1) - pad) / CELL_M); j <= Math.floor((Math.max(z0, z1) + pad) / CELL_M); j++) {
          const c = key(i, j);
          let list = grid.get(c);
          if (!list) grid.set(c, list = []);
          list.push(id);
        }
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
