import { CURB_BASE_LIFT } from '../curbs.mjs';
import { onTrailCrossing } from './crossings.mjs';
import { TRAIL_WIDTH } from './width.mjs';

const HALF = TRAIL_WIDTH / 2,
  // The steepest the paving gets, along the path and from side to side.
  GRADE = 0.08,
  CELL = 8;

/** The path's paving as cross sections every 2.5 m, each with a height at both edges. The drawn
 * paving, the bicycles and the shoes of people on it all read these, so they agree at the
 * transitions from slab to grass. Where the ground drops or tilts, the paving ramps. */
export function makeSections(trail, ground, curbTop, harborGrade) {
  const count = Math.ceil(trail.length / 2.5),
    step = trail.length / count;
  // (at a crossing the paving lies on the road)
  const groundTop = (p) =>
    Math.max(
      ground(p.x, p.z) + (onTrailCrossing(p.x, p.z, step) ? CURB_BASE_LIFT : 0.1),
      harborGrade.drawnGround(p.x, p.z) + 0.025,
    );
  const rows = Array.from({ length: count + 1 }, (_, i) => {
    const inside = trail.at(i * step, -HALF),
      outside = trail.at(i * step, HALF),
      shoulder = trail.at(i * step, -HALF - 0.22);
    const inner =
      Math.max(
        groundTop(inside),
        curbTop(inside.x, inside.z) ?? -Infinity,
        curbTop(shoulder.x, shoulder.z) ?? -Infinity,
      ) + 0.015;
    const outer =
      Math.max(groundTop(outside), curbTop(outside.x, outside.z) ?? -Infinity, inner - 0.025 * TRAIL_WIDTH) +
      0.015;
    return { inner, outer, x: (inside.x + outside.x) / 2, z: (inside.z + outside.z) / 2 };
  });
  const ramp = (row, next) => {
    row.inner = Math.max(row.inner, row.outer - GRADE * TRAIL_WIDTH, next ? next.inner - GRADE * step : -Infinity);
    row.outer = Math.max(row.outer, row.inner - GRADE * TRAIL_WIDTH, next ? next.outer - GRADE * step : -Infinity);
  };
  for (let i = 0; i <= count; i++) ramp(rows[i], rows[i - 1]);
  for (let i = count; i >= 0; i--) ramp(rows[i], rows[i + 1]);

  function height(s, offset) {
    const index = Math.min(count - 1, Math.max(0, Math.floor(s / step))),
      t = Math.min(1, Math.max(0, s / step - index));
    const a = rows[index],
      b = rows[index + 1],
      u = (offset + HALF) / TRAIL_WIDTH;
    return (a.inner + (a.outer - a.inner) * u) * (1 - t) + (b.inner + (b.outer - b.inner) * u) * t;
  }

  const cells = new Map(),
    key = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  for (let i = 0; i < count; i++) {
    const a = rows[i],
      b = rows[i + 1],
      seen = new Set();
    for (const p of [a, b])
      for (const dx of [-HALF, HALF]) for (const dz of [-HALF, HALF]) seen.add(key(p.x + dx, p.z + dz));
    for (const k of seen) cells.set(k, [...(cells.get(k) ?? []), i]);
  }
  /** Height of the paving at (x, z), or null beside the path. */
  function top(x, z) {
    let best = null;
    for (const i of cells.get(key(x, z)) ?? []) {
      const a = rows[i],
        b = rows[i + 1],
        dx = b.x - a.x,
        dz = b.z - a.z,
        l = Math.hypot(dx, dz);
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (l * l))),
        off = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (off > HALF + 0.1 || (best && best.off <= off)) continue;
      const side = Math.sign((z - a.z) * dx - (x - a.x) * dz) || 1;
      best = { off, y: height((i + t) * step, side * off) };
    }
    return best && best.y;
  }
  return { count, step, height, top, groundTop };
}
