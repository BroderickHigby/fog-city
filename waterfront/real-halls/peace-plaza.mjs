// Japantown's Peace Plaza: a level paved square between the two halls of the Japan Center, Post Street and Geary
// Boulevard, with the pagoda in its southwest quarter. Pure data and heights; peace-plaza.js draws it.
//
// The square's lines follow from the city outlines of the two halls; 49 by 55 m, against 160 by 197 ft in the
// landmark report (README.md). The city's ground is a 10 m lattice that rolls and falls to Geary here, so the plaza
// has its own height, for the picture, for shoes and for tires (`plazaTop`), as the Fort Mason yard has.
import { PAGODA } from '../district-landmarks/sites.mjs';

const O = [-3181.05, 1113.3], U = [0.98741, -0.15818];
/** `s` runs east along Post Street, `t` south toward Geary Boulevard. */
export const plazaAt = (s, t) => [O[0] + U[0] * s - U[1] * t, O[1] + U[1] * s + U[0] * t];
export const plazaLocal = (x, z) => [(x - O[0]) * U[0] + (z - O[1]) * U[1], -(x - O[0]) * U[1] + (z - O[1]) * U[0]];
export const HALF = 24.2, DEEP = 55.5;
/** The level of the paving: the pagoda's lowest step lies just above it. */
export const LEVEL = PAGODA.base + 0.1;
/** The stairs up from Geary Boulevard at the southeast corner. */
export const STAIRS = Object.freeze({ s0: 14.5, s1: 19.5, t0: 49.3, t1: DEEP });
const STREET_LIFT = 0.36; // (the sidewalk stands this high over the drawn ground)
export const PLAZA_RING = Object.freeze([plazaAt(-HALF, -1), plazaAt(HALF, -1), plazaAt(HALF, DEEP), plazaAt(-HALF, DEEP)]);

const smooth = (v) => { const k = Math.max(0, Math.min(1, v)); return k * k * (3 - 2 * k); };
export const onStairs = (s, t) => s > STAIRS.s0 && s < STAIRS.s1 && t > STAIRS.t0 && t <= STAIRS.t1;
/** The height of the paving at [s, t] over the ground `ground(x, z)`. */
export function plazaHeight(s, t, ground) {
  const [x, z] = plazaAt(s, t), here = ground(x, z);
  if (onStairs(s, t)) {
    const foot = ground(...plazaAt((STAIRS.s0 + STAIRS.s1) / 2, DEEP + 0.5)) + STREET_LIFT;
    return Math.max(here + 0.03, LEVEL + (foot - LEVEL) * (t - STAIRS.t0) / (STAIRS.t1 - STAIRS.t0));
  }
  if (t > 12) return Math.max(LEVEL, here + 0.06);
  const street = ground(...plazaAt(s, 0)) + STREET_LIFT;
  return Math.max(LEVEL + (street - LEVEL) * (1 - smooth(t / 12)), here + 0.06);
}
/** The paving under a shoe or a tire, or null outside the plaza. */
export function createPlazaTop(ground) {
  return (x, z) => {
    if (x < -3212 || x > -3140 || z < 1100 || z > 1180) return null;
    const [s, t] = plazaLocal(x, z);
    return Math.abs(s) <= HALF && t >= 0 && t <= DEEP ? plazaHeight(s, t, ground) : null;
  };
}

/** Raised planters with a stone face: middle s, t, half length along s and t, height. */
export const PLANTERS = Object.freeze([
  ...[-11, 11].flatMap((s) => [14, 25].map((t) => ({ s, t, a: 1.5, b: 3.6, h: 0.55, plant: 'plum' }))),
  { s: -20.6, t: 17, a: 1.2, b: 8, h: 0.5, plant: 'cherry' }, { s: -20.6, t: 36, a: 1.2, b: 7, h: 0.5, plant: 'cherry' },
  { s: 22.4, t: 20, a: 1.1, b: 9, h: 0.5, plant: 'pine' }, { s: 22.4, t: 40, a: 1.1, b: 6.5, h: 0.5, plant: 'pine' },
]);
/** Round planters of concrete at the southeast: s, t, radius. */
export const TUBS = Object.freeze([[8, 34, 1.1], [13.5, 37, 1.1], [7, 42, 1.1], [12.6, 44.6, 1.1]]);
/** The wall over Geary Boulevard, on both sides of the stairs, and the stairs' cheeks: [s0, s1, t0, t1]. */
export const WALLS = Object.freeze([
  [-HALF, STAIRS.s0, DEEP - 0.4, DEEP], [STAIRS.s1, HALF, DEEP - 0.4, DEEP],
  [STAIRS.s0 - 0.35, STAIRS.s0, STAIRS.t0, DEEP], [STAIRS.s1, STAIRS.s1 + 0.35, STAIRS.t0, DEEP],
]);
export const WALL_TOP = LEVEL + 1.05;
export const OBELISK = Object.freeze({ s: 0, t: 4.4, half: 0.45, h: 3.6 });
/** Lanterns in two rows from the obelisk toward the middle of the plaza. */
export const LANTERNS = Object.freeze([-5.4, 5.4].flatMap((s) => [10, 15, 20, 25, 30].map((t) => [s, t])));

/** Solid things of the plaza in the form of the city's building records (collision only). */
export function plazaRecords() {
  const box = (id, s0, s1, t0, t1, baseY, topY) => ({ id: `peace-plaza-${id}`, baseY, topY, footprint: [plazaAt(s0, t0), plazaAt(s1, t0), plazaAt(s1, t1), plazaAt(s0, t1)] });
  return [
    ...PLANTERS.map((p, i) => box(`planter-${i}`, p.s - p.a, p.s + p.a, p.t - p.b, p.t + p.b, LEVEL - 0.5, LEVEL + p.h)),
    ...TUBS.map(([s, t, r], i) => box(`tub-${i}`, s - r * 0.85, s + r * 0.85, t - r * 0.85, t + r * 0.85, LEVEL - 0.2, LEVEL + 0.8)),
    ...WALLS.map(([s0, s1, t0, t1], i) => box(`wall-${i}`, s0, s1, t0, t1, 43, WALL_TOP)),
    box('obelisk', -OBELISK.half, OBELISK.half, OBELISK.t - OBELISK.half, OBELISK.t + OBELISK.half, LEVEL - 0.2, LEVEL + OBELISK.h),
  ];
}
/** Trees in the form of the city's list: [id, x, z, class (0 broadleaf, 1 conifer), height]. */
export const PLAZA_TREES = Object.freeze(PLANTERS.flatMap((p) => {
  const n = p.plant === 'plum' ? [-1.7, 1.7] : p.b > 7.5 ? [-5.4, 0, 5.4] : [-3.4, 3.4];
  return n.map((d) => [p.s, p.t + d, p.plant === 'pine' ? 1 : 0, p.plant === 'plum' ? 4.2 : p.plant === 'cherry' ? 5.2 : 6.4]);
}).map(([s, t, cls, h], i) => { const [x, z] = plazaAt(s, t); return [6107000 + i, Math.round(x * 100) / 100, Math.round(z * 100) / 100, cls, h]; }));
