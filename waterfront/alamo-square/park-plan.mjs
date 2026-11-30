// Alamo Square park: the features placed by hand from the public-domain NAIP aerial (the playground, the
// restroom, the tennis court, the flower bed) and the rules that place walls, steps, lamps and benches from the
// park survey (park-survey.json, park-classes.png). No three.js; shared by the ground painter and park.js.
import { ALONG, TOWARD, parkRing } from './site.mjs';

/** The fenced playground: a round court of rubber and sand with a curved stone wall on its south side. */
export const PLAYGROUND = Object.freeze({ x: -3532.3, z: 2109.6, r: 14.0 });
/** The restroom (2019): one storey, flat roof, long side along Steiner's grid. */
export const RESTROOM = Object.freeze({ x: -3541.6, z: 2101.8, w: 5.6, d: 7.8, h: 3.3 });
/** The tennis court under the grove: court 23.77 x 10.97 m in a fenced 34.7 x 17.1 m enclosure, long side along the grid. */
export const TENNIS = Object.freeze({ x: -3562.0, z: 2137.0, length: 34.7, width: 17.1 });
/** The round flower bed on the east lawn, in front of Postcard Row. */
export const BEDS = Object.freeze([{ x: -3498.0, z: 2163.5, r: 3.3 }]);

/** World point at (a along the grid, b toward the street side (west), from a centre. */
export function gridPoint(cx, cz, a, b) { return [cx + ALONG[0] * a + TOWARD[0] * b, cz + ALONG[1] * a + TOWARD[1] * b]; }
/** Inverse of gridPoint: [a, b] of a world point relative to a centre. */
export function gridLocal(cx, cz, x, z) { const dx = x - cx, dz = z - cz; return [dx * ALONG[0] + dz * ALONG[1], dx * TOWARD[0] + dz * TOWARD[1]]; }

/** True when (x, z) falls on a built feature (no tree, lamp or bench there). */
export function onFeature(x, z, margin = 0) {
  if (Math.hypot(x - PLAYGROUND.x, z - PLAYGROUND.z) < PLAYGROUND.r + margin) return true;
  for (const [f, hl, hw] of [[RESTROOM, RESTROOM.d / 2, RESTROOM.w / 2], [TENNIS, TENNIS.length / 2, TENNIS.width / 2]]) {
    const [a, b] = gridLocal(f.x, f.z, x, z);
    if (Math.abs(a) < hl + margin && Math.abs(b) < hw + margin) return true;
  }
  return BEDS.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + margin);
}

/** Read a class at (x, z) from the survey grid (classes: 0 outside, 1 turf, 2 path, 4 bare, 5 grove floor). */
export function classAt(survey, classes, x, z) {
  const g = survey.grid, i = Math.floor((x - g.x0) / g.cell), k = Math.floor((z - g.z0) / g.cell);
  if (i < 0 || k < 0 || i >= g.nx || k >= g.nz) return 0;
  return classes[k * g.nx + i];
}

/**
 * Lamps and benches along the paths: cells on a path's edge, chosen greedily with a minimum spacing, set just
 * off the paving and turned to face it. Deterministic (grid order).
 */
export function pathEdgeSites(survey, classes, { spacing, offset, avoid = [], max = 40 }) {
  const g = survey.grid, out = [];
  const near = (x, z, d) => out.some((s) => Math.hypot(s.x - x, s.z - z) < d) || avoid.some((s) => Math.hypot(s.x - x, s.z - z) < d * 0.5);
  for (let k = 2; k < g.nz - 2; k += 3) for (let i = 2; i < g.nx - 2; i += 3) {
    if (classes[k * g.nx + i] !== 2) continue;
    // Direction to the nearest non-path cell (the path's edge) within 3 m.
    let best = null;
    for (let r = 1; r <= 6 && !best; r++) for (let a = 0; a < 16; a++) {
      const t = (a / 16) * Math.PI * 2, ii = Math.round(i + Math.cos(t) * r), kk = Math.round(k + Math.sin(t) * r);
      const c = classes[kk * g.nx + ii];
      if (c === 1 || c === 5) { best = [Math.cos(t), Math.sin(t), r * g.cell]; break; }
    }
    if (!best) continue;
    const x = g.x0 + (i + 0.5) * g.cell + best[0] * (best[2] + offset), z = g.z0 + (k + 0.5) * g.cell + best[1] * (best[2] + offset);
    if (near(x, z, spacing) || onFeature(x, z, 2)) continue;
    out.push({ x, z, toPath: [-best[0], -best[1]] });
    if (out.length >= max) return out;
  }
  return out;
}

/** The park edge as four sides (Fulton, Steiner, Hayes, Scott), each from corner a to corner b. */
export function parkSides() {
  const [sf, sh, ch, cf] = parkRing();
  return [
    { name: 'Steiner', a: sf, b: sh }, { name: 'Hayes', a: sh, b: ch }, { name: 'Scott', a: ch, b: cf }, { name: 'Fulton', a: cf, b: sf },
  ];
}

/** The postcard view: the open east lawn between the hilltop and the row (photographs, SOURCES.md). */
export const POSTCARD = Object.freeze([[-3584, 2195], [-3570, 2172], [-3462, 2098], [-3449, 2170], [-3552, 2202]]);
export function inPolygon(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** Survey crowns that carry a tree: not on a built feature, not on the open postcard lawn, not a speck. */
export function keptCrowns(crowns) {
  return crowns.filter(([x, z, r]) => !(onFeature(x, z, -1.5) || inPolygon(x, z, POSTCARD) || r < 2.2));
}
