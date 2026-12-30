import { CURB_BASE_LIFT } from '../curbs.mjs';
import { onTrailCrossing } from './crossings.mjs';
import { TRAIL_WIDTH } from './width.mjs';

const HALF = TRAIL_WIDTH / 2,
  // The steepest the paving gets, along the path and from side to side.
  GRADE = 0.08,
  // It lies this much over whatever ground is drawn under it.
  OVER = 0.02,
  // The ground and the photographed ground (landscape/patch.mjs) are drawn on this lattice, or on a coarser one with lines in the same places.
  LATTICE = 2.5,
  CELL = 8;

/** A piece of paving between two cross sections is drawn as these two triangles (paving.mjs). Its corners: 0 and 1 the inner and the outer edge
 * of this section, 2 and 3 those of the next. */
export const TRIANGLES = [[0, 1, 2], [1, 3, 2]];
/** How much each of the four corners counts at (u, t), 0 to 1 from the inner to the outer edge and from this section to the next. */
const weights = (u, t) => (u + t <= 1 ? [1 - u - t, u, t, 0] : [0, 1 - t, 1 - u, u + t - 1]);

/** The path's paving as cross sections every 2.5 m, each with a height at both edges. The drawn
 * paving, the bicycles and the shoes of people on it all read these, so they agree at the
 * transitions from slab to grass. Where the ground drops or tilts, the paving ramps.
 * `grass(x, z)`: the photographed ground drawn over the city's own (landscape/patch.mjs), or -Infinity. */
export function makeSections(trail, ground, curbTop, harborGrade, grass = () => -Infinity) {
  const count = Math.ceil(trail.length / 2.5),
    step = trail.length / count;
  // The corners of the paving, with the ground, the harbor's deck and the grass under them (asked for once each: this runs while the game starts).
  const corners = Array.from({ length: count + 1 }, (_, i) =>
    [-HALF, HALF].map((offset) => {
      const { x, z } = trail.at(i * step, offset);
      return { x, z, ground: ground(x, z), deck: harborGrade.drawnGround(x, z), grass: grass(x, z) };
    }),
  );
  // (at a crossing the paving lies on the road)
  const groundTop = (p) =>
    Math.max(
      (p.ground ?? ground(p.x, p.z)) + (onTrailCrossing(p.x, p.z, step) ? CURB_BASE_LIFT : 0.1),
      (p.deck ?? harborGrade.drawnGround(p.x, p.z)) + 0.025,
    );
  const rows = corners.map(([inside, outside], i) => {
    const shoulder = trail.at(i * step, -HALF - 0.22);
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
  // Between its corners the ground can be higher than under them: a bank between the street and the lawn. The paving
  // rises until none of it comes through, each corner by its share, so it is no higher than it must be. The ground and
  // the grass are flat between the lines of a lattice (every 2.5 m along x, along z and along the diagonal of a cell),
  // so they stand highest over a triangle of the paving where such a line crosses one of its sides, or at a point of
  // the lattice inside it. Only there is it looked at: a point missed by some centimeters is a spot of lawn on the path.
  const clear = (i, sides, inside = false) => {
    const row = rows[i],
      next = rows[Math.min(i + 1, count)],
      at = [...corners[i], ...corners[Math.min(i + 1, count)]],
      lift = onTrailCrossing((at[0].x + at[3].x) / 2, (at[0].z + at[3].z) / 2, step + HALF) ? CURB_BASE_LIFT : 0,
      deck = at.some((p) => p.deck > p.ground);
    const highest = (soil, lawn, boards) => Math.max(soil + lift, lawn, deck ? boards : -Infinity),
      under = (x, z) => highest(ground(x, z), grass(x, z), deck ? harborGrade.drawnGround(x, z) : -Infinity),
      stands = (p) => highest(p.ground, p.grass, p.deck);
    const rise = (top, w) => {
      const paving = row.inner * w[0] + row.outer * w[1] + next.inner * w[2] + next.outer * w[3];
      if (paving >= top + OVER) return;
      const share = (top + OVER - paving) / (w[0] * w[0] + w[1] * w[1] + w[2] * w[2] + w[3] * w[3]);
      row.inner += share * w[0];
      row.outer += share * w[1];
      next.inner += share * w[2];
      next.outer += share * w[3];
    };
    for (const [m, n] of sides) {
      const p = at[m],
        q = at[n],
        meet = (f) => {
          const w = [0, 0, 0, 0];
          w[m] = 1 - f;
          w[n] = f;
          rise(f === 0 ? stands(p) : f === 1 ? stands(q) : under(p.x + (q.x - p.x) * f, p.z + (q.z - p.z) * f), w);
        },
        meetLines = (from, to) => {
          for (let k = Math.ceil(Math.min(from, to) / LATTICE); k * LATTICE < Math.max(from, to); k++) meet((k * LATTICE - from) / (to - from));
        };
      meet(0);
      meet(1);
      meetLines(p.x, q.x);
      meetLines(p.z, q.z);
      meetLines(p.x + p.z, q.x + q.z);
    }
    if (!inside) return;
    const minX = Math.min(at[0].x, at[1].x, at[2].x, at[3].x),
      maxX = Math.max(at[0].x, at[1].x, at[2].x, at[3].x),
      minZ = Math.min(at[0].z, at[1].z, at[2].z, at[3].z),
      maxZ = Math.max(at[0].z, at[1].z, at[2].z, at[3].z);
    for (let x = Math.ceil(minX / LATTICE) * LATTICE; x < maxX; x += LATTICE)
      for (let z = Math.ceil(minZ / LATTICE) * LATTICE; z < maxZ; z += LATTICE)
        for (const [a, b, c] of TRIANGLES) {
          const ux = at[b].x - at[a].x,
            uz = at[b].z - at[a].z,
            vx = at[c].x - at[a].x,
            vz = at[c].z - at[a].z,
            u = ((x - at[a].x) * vz - (z - at[a].z) * vx) / (ux * vz - uz * vx),
            v = ((z - at[a].z) * ux - (x - at[a].x) * uz) / (ux * vz - uz * vx);
          if (u < 0 || v < 0 || u + v > 1) continue;
          const w = [0, 0, 0, 0];
          w[a] = 1 - u - v;
          w[b] = u;
          w[c] = v;
          rise(under(x, z), w);
        }
    // (the harbor's deck lies on no lattice, but it is level: where it begins or ends under a piece of the path it is looked at every 25 cm)
    if (deck && [[0, 1], [2, 3], [0, 2], [1, 3]].some(([a, b]) => Math.abs(at[a].deck - at[b].deck) > 0.05))
      for (let t = 0; t <= 1; t += 0.1)
        for (let u = 0; u <= 1; u += 0.0625) {
          const w = weights(u, t);
          rise(under(at[0].x * w[0] + at[1].x * w[1] + at[2].x * w[2] + at[3].x * w[3], at[0].z * w[0] + at[1].z * w[1] + at[2].z * w[2] + at[3].z * w[3]), w);
        }
  };
  for (let i = 0; i <= count; i++) clear(i, [[0, 1]]);
  for (let i = 0; i < count; i++) clear(i, [[0, 2], [1, 3], [1, 2]], true);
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
      [w0, w1, w2, w3] = weights((offset + HALF) / TRAIL_WIDTH, t);
    return a.inner * w0 + a.outer * w1 + b.inner * w2 + b.outer * w3;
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
