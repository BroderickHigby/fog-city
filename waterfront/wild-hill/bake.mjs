// Chert outcrops for a wild hill: in the cuts beside its road, on its summits and on its steepest slopes. Used by
// twin-peaks/make-twin-peaks.mjs and corona-heights/make-corona-heights.mjs.
import { groundNoise } from '../landscape/park-noise.mjs';
import { hash, smooth } from './rules.mjs';

const GRID = 6.5, ROAD_REACH = 15;

/** Outcrops of one hill [x, ground y, z, radius, height, turn, shape]; `keep(x, z, r)` may refuse a place. */
export function bakeRocks({ bounds, peaks, openGround, trailEdge }, height, maskAt, keep = () => true) {
  const rocks = [];
  for (let k = Math.floor(bounds[1] / GRID); k * GRID < bounds[3]; k++) for (let i = Math.floor(bounds[0] / GRID); i * GRID < bounds[2]; i++) {
    const x = (i + hash(i, k, 11)) * GRID, z = (k + hash(i, k, 12)) * GRID;
    if (!openGround(maskAt, x, z, 2.6)) continue;
    const gx = (height(x + 4, z) - height(x - 4, z)) / 8, gz = (height(x, z + 4) - height(x, z - 4)) / 8, slope = Math.hypot(gx, gz);
    // The nearest pavement, and how far the ground here stands over it.
    let near = ROAD_REACH, rise = 0;
    for (let a = 0; a < 16; a++) for (let d = 1.5; d < near; d += 1.5) {
      const px = x + Math.cos(a * Math.PI / 8) * d, pz = z + Math.sin(a * Math.PI / 8) * d, m = maskAt(px, pz);
      if (m && m[0] < 120) { near = d; rise = height(x, z) - height(px, pz); break; }
    }
    const cut = near < ROAD_REACH && rise > 0.8 && rise / near > 0.2;
    const summit = peaks.some(([px, pz]) => Math.hypot(x - px, z - pz) < 30);
    const drift = groundNoise(x * 0.045 + 8, z * 0.045 + 3), chance = cut ? 0.03 + 0.6 * smooth(0.45, 0.8, drift) : summit ? 0.2 : slope > 0.45 ? 0.16 * smooth(0.55, 0.8, drift) : 0;
    if (hash(i, k, 13) >= chance) continue;
    const r = (cut ? 1.3 : 0.8) + (cut ? 1.5 : 1.1) * hash(i, k, 14) ** 1.5, tall = r * (0.75 + 0.5 * hash(i, k, 15));
    if (near < r + 2 || !keep(x, z, r) || trailEdge(x, z) < r + 0.8) continue;
    // Its long side lies across the slope, as the beds crop out.
    const turn = Math.atan2(-gz, gx) + Math.PI / 2 + (hash(i, k, 16) - 0.5) * 0.7;
    rocks.push([x, height(x, z), z, r, tall, turn].map((v) => Math.round(v * 100) / 100).concat(Math.floor(hash(i, k, 17) * 4)));
  }
  return rocks;
}
