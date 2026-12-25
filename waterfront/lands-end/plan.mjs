// The woods of Lands End and Lincoln Park: which places carry a tree, and what stands there (pure). The city's tree
// list ends at the last street, so the hills beside El Camino del Mar stood bare. The real ones carry a dense wood of
// wind-bent Monterey cypress and pine above the sea, and rows of the same trees between the fairways of the golf course.
// The outline and the open grounds are drawn by hand from the game's own roads and terrain: a plausible wood in the
// right places, not a survey. data.mjs (make-lands-end.mjs) holds one bit a square of STEP metres.
import { hash as hash2 } from '../wild-hill/rules.mjs';
import { groundNoise } from '../landscape/park-noise.mjs';
import { SPECIES } from '../ggp-ground/tree-plan.mjs';

export const STEP = 10, FRAME = Object.freeze({ x0: -10480, z0: 780, columns: 170, rows: 82 });
/** The squares of the scrub (golden-gate-park/undergrowth.mjs) over the same ground. */
export const SCRUB_FRAME = Object.freeze({ x0: -10480, z0: 780, columns: 567, rows: 274 });
export const CENTER = Object.freeze([-9640, 1180]), HALF = Object.freeze([860, 420]);
export const OUTLINE = Object.freeze([[-8822, 940], [-8900, 880], [-9060, 860], [-9200, 890], [-9330, 770], [-9600, 790], [-9880, 810], [-10100, 1040], [-10330, 1190], [-10480, 1380], [-10300, 1470], [-10215, 1500],
  [-10160, 1585], [-9940, 1585], [-9700, 1562], [-8890, 1522], [-8826, 1500]]);
/** The golf course, on both sides of Legion of Honor Drive. */
export const GOLF = Object.freeze([[-8822, 1010], [-8900, 1092], [-9040, 1092], [-9270, 1025], [-9395, 1100], [-9330, 1230], [-9330, 1350], [-9640, 1360], [-9640, 1562], [-8890, 1530], [-8822, 1510]]);
/** The museum on the hill with its court and lots: no trees here. */
export const MUSEUM = Object.freeze({ x: -9427, z: 1222, r: 88 });
export const inside = (ring, x, z) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > z) !== (ring[j][1] > z) && x < (ring[j][0] - ring[i][0]) * (z - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit;
  return hit;
};
/** How likely a tree stands at a place `y` metres over the sea: a wood with glades, thin on the bluffs, rows on the golf course. */
export function density(x, z, y) {
  if (!inside(OUTLINE, x, z) || Math.hypot(x - MUSEUM.x, z - MUSEUM.z) < MUSEUM.r) return 0;
  if (inside(GOLF, x, z)) return Math.abs(groundNoise(x / 105 + 7, z / 105 + 3) - 0.5) < 0.05 ? 0.8 : 0.015;
  const glade = groundNoise(x / 62 + 19, z / 62 + 31), high = Math.max(0, Math.min(1, (y - 12) / 30));
  return Math.max(0, Math.min(0.86, (glade - 0.3) * 4)) * (0.25 + 0.75 * high);
}
/** The tree of square (i, k): { x, z, species, height, seed }. */
export function treeOf(i, k) {
  const h = (salt) => hash2(i, k, salt), x = FRAME.x0 + (i + 0.5 + 0.7 * (h(101) - 0.5)) * STEP, z = FRAME.z0 + (k + 0.5 + 0.7 * (h(102) - 0.5)) * STEP;
  const block = 0.8 * groundNoise(x / 130 + 3, z / 130 + 11) + 0.2 * h(103), species = block < 0.52 ? 1 : block < 0.68 ? 2 : h(104) < 0.5 ? 0 : 1;
  const [low, high] = [[18, 28], [10, 19], [12, 22]][species];
  return { id: 850000000 + k * FRAME.columns + i, x, z, species: SPECIES[species], conifer: species ? 1 : 0, height: Math.round((low + (high - low) * (0.5 * groundNoise(x / 90, z / 90 + 5) + 0.5 * h(105))) * 10) / 10, seed: Math.floor(h(106) * 1e6) };
}
export function treesOf(bits) {
  const out = [];
  for (let k = 0; k < FRAME.rows; k++) for (let i = 0; i < FRAME.columns; i++) { const n = k * FRAME.columns + i; if (bits[n >> 3] >> (n & 7) & 1) out.push(treeOf(i, k)); }
  return out;
}
