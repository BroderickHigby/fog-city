import { CURB_BASE_LIFT } from '../curbs.mjs';
import { onTrailCrossing } from './crossings.mjs';
import { TRAIL_WIDTH } from './width.mjs';

const HALF = TRAIL_WIDTH / 2,
  // The steepest the paving gets, along the path and from side to side.
  GRADE = 0.08,
  // It lies this much over whatever ground is drawn under it.
  OVER = 0.02,
  CELL = 8;

/** The path's paving as cross sections every 2.5 m, each with a height at both edges. The drawn
 * paving, the bicycles and the shoes of people on it all read these, so they agree at the
 * transitions from slab to grass. Where the ground drops or tilts, the paving ramps.
 * `grass(x, z)`: the photographed ground drawn over the city's own (landscape/patch.mjs), or -Infinity. */
export function makeSections(trail, ground, curbTop, harborGrade, grass = () => -Infinity) {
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
  // Between its edges the ground can be higher than under them: a bank between the street and the lawn. The paving
  // rises until none of it comes through, first each cross section, then what is left between two of them. Of the
  // corners around such a point each rises by its share, so the paving is no higher than it must be.
  const clear = (i, t) => {
    const a = trail.at((i + t) * step, -HALF),
      b = trail.at((i + t) * step, HALF),
      row = rows[i],
      next = rows[t ? i + 1 : i],
      lift = onTrailCrossing((a.x + b.x) / 2, (a.z + b.z) / 2, step + HALF) ? CURB_BASE_LIFT : 0;
    // (a deck of the harbor is asked for between the edges only where one lies under an edge: it costs the most)
    const deck = [a, b].some((p) => harborGrade.drawnGround(p.x, p.z) > ground(p.x, p.z));
    for (let part = 0; part <= 6; part++) {
      const u = part / 6,
        x = a.x + (b.x - a.x) * u,
        z = a.z + (b.z - a.z) * u,
        top = Math.max(ground(x, z) + lift, grass(x, z), deck ? harborGrade.drawnGround(x, z) : -Infinity),
        paving = (row.inner * (1 - u) + row.outer * u) * (1 - t) + (next.inner * (1 - u) + next.outer * u) * t;
      if (paving >= top + OVER) continue;
      const share = (top + OVER - paving) / (((1 - u) ** 2 + u ** 2) * ((1 - t) ** 2 + t ** 2));
      row.inner += share * (1 - t) * (1 - u);
      row.outer += share * (1 - t) * u;
      if (!t) continue;
      next.inner += share * t * (1 - u);
      next.outer += share * t * u;
    }
  };
  for (let i = 0; i <= count; i++) clear(i, 0);
  for (let i = 0; i < count; i++) for (const t of [0.25, 0.5, 0.75]) clear(i, t);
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
