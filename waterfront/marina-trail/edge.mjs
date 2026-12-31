// The bike path's edge toward the street, for the sidewalk that runs up to it (street-fixes/sidewalk-back.mjs).
import { TRAIL_WIDTH } from './width.mjs';

/** The path is looked for this far behind a sidewalk's raised strip, m. */
export const EDGE_REACH = 3;
const CELL = 8;

/** (x, z, nx, nz) => { m, y }: from a point along the unit normal, how far off the path's edge is and how high the paving stands there; null when it is farther than EDGE_REACH, or when other paving lies up to it (`paved(x, z)`: the harbor's deck on Marina Boulevard). */
export function trailEdge(trail, sections, paved = () => false) {
  const HALF = TRAIL_WIDTH / 2, cells = new Map(), key = (i, j) => (i + 32768) * 65536 + j + 32768, points = [];
  const point = (s, o) => { const p = trail.at(s, o); points.push([p.x, p.z, sections.height(s, o)]); };
  // (its two ends belong to the edge: at Laguna Street a sidewalk comes to the first one)
  point(0, HALF);
  for (let i = 0; i <= sections.count; i++) point(Math.min(trail.length, i * sections.step), -HALF);
  point(trail.length, HALF);
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    for (let a = Math.floor((Math.min(ax, bx) - EDGE_REACH) / CELL); a <= Math.floor((Math.max(ax, bx) + EDGE_REACH) / CELL); a++)
      for (let b = Math.floor((Math.min(az, bz) - EDGE_REACH) / CELL); b <= Math.floor((Math.max(az, bz) + EDGE_REACH) / CELL); b++) { const k = key(a, b), bin = cells.get(k); if (bin) bin.push(i); else cells.set(k, [i]); }
  }
  return (x, z, nx, nz) => {
    let best = null;
    for (const i of cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const [ax, az, ay] = points[i - 1], [bx, bz, by] = points[i], ex = bx - ax, ez = bz - az, turn = nx * ez - nz * ex;
      if (Math.abs(turn) < 1e-9) continue;
      const m = ((ax - x) * ez - (az - z) * ex) / turn, t = ((ax - x) * nz - (az - z) * nx) / turn;
      if (m <= 0 || m > EDGE_REACH || t < 0 || t > 1 || (best && best.m <= m)) continue;
      best = { m, y: ay + (by - ay) * t };
    }
    return best && !paved(x + nx * best.m / 2, z + nz * best.m / 2) ? best : null;
  };
}
