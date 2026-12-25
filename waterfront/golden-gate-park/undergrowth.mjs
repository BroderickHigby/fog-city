// The bushes, ferns and ivy mounds under Golden Gate Park's trees: where they stand and how each looks. Pure.
// undergrowth.bin (make-undergrowth.mjs) holds one bit a square of STEP metres: 1 where a bush stands. Its place in
// the square, size, turn and green come from the square's number, so the file holds nothing else.
import { MASK } from '../ggp-ground/mask-codec.mjs';
import { groundNoise } from '../landscape/park-noise.mjs';
import { hash } from '../wild-hill/rules.mjs';

export const STEP = 3, COLUMNS = Math.ceil((MASK.x1 - MASK.x0) / STEP), ROWS = Math.ceil((MASK.z1 - MASK.z0) / STEP);
/** The squares of the park. Another wood (lands-end/) has a frame and a file of its own. */
export const PARK_FRAME = Object.freeze({ x0: MASK.x0, z0: MASK.z0, columns: COLUMNS, rows: ROWS });
/** Clear ground between a bush's leaves and a path; between them and the curb of a drive. */
export const PATH_CLEAR = 0.7, CURB_CLEAR = 4;
/** Bay laurel and pittosporum, rhododendron, sword fern, ivy, young growth: linear greens. */
export const GREENS = Object.freeze([[0.048, 0.072, 0.028], [0.036, 0.062, 0.026], [0.075, 0.115, 0.032], [0.052, 0.088, 0.034], [0.1, 0.128, 0.045]]);

/** The bush of square (i, k): { x, z, height, wide (radius), turn, green }. */
export function bushOf(i, k, frame = PARK_FRAME) {
  const drift = groundNoise(i * 0.31 + 5, k * 0.31 + 17), green = Math.min(4, Math.floor((groundNoise(i * 0.17 + 61, k * 0.17 + 3) * 1.6 - 0.3 + 0.22 * (hash(i, k, 74) - 0.5)) * 5));
  // Ferns and ivy stay low; the shrubs of the first two kinds stand up to a man's height and over.
  const kind = Math.max(0, green), tall = kind < 2 ? 1.05 + 1.35 * hash(i, k, 73) ** 1.5 : 0.55 + 0.7 * hash(i, k, 73), height = tall * (0.75 + 0.5 * drift);
  return { x: frame.x0 + (i + 0.5 + 0.62 * (hash(i, k, 71) - 0.5)) * STEP, z: frame.z0 + (k + 0.5 + 0.62 * (hash(i, k, 72) - 0.5)) * STEP,
    height, wide: Math.min(2.1, kind < 2 ? 0.8 + height * 0.55 : 0.75 + height * 0.8), turn: hash(i, k, 75) * 6.283, green: kind, light: 0.8 + 0.45 * hash(i, k, 76) };
}
/** How likely a bush stands on a square: in drifts, denser the deeper the shade of the trees (0 to 1). */
export function wanted(i, k, shade) {
  const drift = groundNoise(i * 0.13 + 23, k * 0.13 + 41);
  return Math.max(0, Math.min(0.8, (shade - 0.1) * 3.2)) * Math.max(0, Math.min(1, (drift - 0.34) / 0.14));
}
export const holds = (bits, i, k, { columns, rows } = PARK_FRAME) => i >= 0 && k >= 0 && i < columns && k < rows && (bits[(k * columns + i) >> 3] >> ((k * columns + i) & 7) & 1) === 1;
/** Every bush within `reach` metres of (x, z). */
export function bushesNear(bits, x, z, reach, visit, frame = PARK_FRAME) {
  const c = (x - frame.x0) / STEP, r = (z - frame.z0) / STEP, n = reach / STEP;
  for (let k = Math.max(0, Math.floor(r - n)); k <= Math.min(frame.rows - 1, r + n); k++) for (let i = Math.max(0, Math.floor(c - n)); i <= Math.min(frame.columns - 1, c + n); i++) if (holds(bits, i, k, frame)) visit(i, k);
}
