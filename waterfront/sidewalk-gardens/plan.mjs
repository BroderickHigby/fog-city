// Small gardens on the sidewalks of the home streets (pure): a low stone edge at the curb with grasses, bushes and
// flowers. Each street side is one row of free stretches between the garage doors (street-life/plan.mjs), the trees,
// the posts and the corners; a garden takes a part of a stretch. Every choice comes from a hash of the street side, so
// a street looks the same each time.
import { hash } from '../wild-hill/rules.mjs';
import { medianEdges } from '../street-life/plan.mjs';
import { hash01 } from '../street-furniture-plan.mjs';

/** Share of the street sides with gardens. Downtown and Chinatown have none. */
export const GARDEN_SHARE = Object.freeze({
  'Sunset/Parkside': 0.65, 'Inner Sunset': 0.55, 'Outer Richmond': 0.6, 'Inner Richmond': 0.5, 'Seacliff': 0.6, 'Presidio Heights': 0.5, 'Pacific Heights': 0.4, 'Marina': 0.4,
  'Western Addition': 0.45, 'Hayes Valley': 0.5, 'Japantown': 0.4, 'Haight Ashbury': 0.55, 'Lone Mountain/USF': 0.5, 'Castro/Upper Market': 0.55, 'Noe Valley': 0.6, 'Mission': 0.5,
  'Bernal Heights': 0.65, 'Potrero Hill': 0.6, 'Glen Park': 0.6, 'Twin Peaks': 0.4, 'West of Twin Peaks': 0.55, 'Excelsior': 0.6, 'Outer Mission': 0.5, 'Portola': 0.5,
  'Visitacion Valley': 0.45, 'Oceanview/Merced/Ingleside': 0.5, 'Bayview Hunters Point': 0.45, 'Russian Hill': 0.3, 'Nob Hill': 0.2, 'North Beach': 0.2,
  'Mission Bay': 0.7, 'South of Market': 0.5,
});
/** The planted strip, m from the curb's face. People walk past it from 1.35 m on (promenade/neighborhood-walks.mjs). */
export const STRIP = Object.freeze({ from: 0.3, to: 1.04 });
/** Free sidewalk that stays beside a garden (4 feet), m. */
export const PATH_M = 1.25;
const MIDDLE = (STRIP.from + STRIP.to) / 2, HALF = (STRIP.to - STRIP.from) / 2;
/** The kinds of street with gardens; a wide street has fewer. */
export const KINDS = Object.freeze({ residential: 1, collector: 1, arterial: 0.75 });
const STEP = 0.5, CORNER = 11, SHORTEST = 1.6, LONGEST = 5, GAP = 1.4, KEPT = 0.68;

export function lineOf(points) {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { length: at.at(-1), point(s) {
    let i = 1; while (i < at.length - 1 && at[i] < s) i++;
    const l = at[i] - at[i - 1] || 1, t = (s - at[i - 1]) / l, a = points[i - 1], b = points[i];
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
  } };
}
/** Is `edge` a street that may have gardens on side `dir` (1 right, -1 left)? */
export function gardenSide(edge, dir, district) {
  return KINDS[edge.kind] && edge.widthM <= 20 && edge.points?.length > 1 && hash01('garden:' + edge.id + ':' + dir) < (GARDEN_SHARE[district] ?? 0) * KINDS[edge.kind];
}
/** A point `out` m past the curb of side `dir`, beside the point `p` of the middle line. */
export const beside = (edge, dir, p, out) => ({ x: p.x - p.tz * dir * (edge.widthM / 2 + out), z: p.z + p.tx * dir * (edge.widthM / 2 + out) });

/**
 * The gardens of one street side: [{ id, x, z, half (length), rows: [{ x, z, nx, nz, half }], seed }].
 * `free(x, z, r)`: no door, tree, post or house within r of the point on the strip. (nx, nz) points away from the road.
 */
export function gardensOf(edge, dir, free) {
  const line = lineOf(edge.points), out = [];
  let from = null, k = 0;
  const close = (to) => {
    if (from == null) return;
    let s = from; from = null;
    while (to - s >= SHORTEST) {
      const key = 'garden:' + edge.id + ':' + dir + ':' + k++, long = Math.min(to - s, SHORTEST + 0.4 + (LONGEST - SHORTEST) * hash01(key + 'l')), first = s;
      s += long + GAP;
      if (hash01(key + 'k') > KEPT) continue;
      const n = Math.max(2, Math.ceil(long / 1.2)), rows = [];
      for (let i = 0; i <= n; i++) {
        const p = line.point(first + long * i / n), q = beside(edge, dir, p, MIDDLE);
        rows.push({ x: q.x, z: q.z, nx: -p.tz * dir, nz: p.tx * dir, half: HALF });
      }
      const m = rows[n >> 1];
      out.push({ id: key, x: m.x, z: m.z, half: long / 2, rows, seed: Math.floor(hash01(key + 's') * 9973) });
    }
  };
  for (let s = CORNER; s <= line.length - CORNER; s += STEP) {
    const q = beside(edge, dir, line.point(s), MIDDLE);
    if (free(q.x, q.z, HALF + 0.3)) from ??= s; else close(s - STEP);
  }
  close(line.length - CORNER);
  return out;
}
/** Leaf colors past the greens of the parks: gray sage, lavender, orange poppy, pink, straw grass. */
export const ACCENTS = Object.freeze([[0.12, 0.145, 0.105], [0.12, 0.095, 0.17], [0.24, 0.13, 0.035], [0.17, 0.085, 0.085], [0.19, 0.165, 0.075]]);
/** The plants of a garden: { row, t (between rows), across (m), height, wide, turn, color, light }. One color of flowers a garden. */
export function gardenPlants(garden) {
  const out = [], n = Math.max(4, Math.round(garden.half * 2 / 0.36)), h = (i, salt) => hash(garden.seed, i, salt), accent = Math.floor(h(0, 31) * ACCENTS.length), rich = h(0, 32);
  for (let i = 0; i < n; i++) {
    const kind = h(i, 33), grass = kind > 0.72, u = (i + 0.5 + 0.5 * (h(i, 34) - 0.5)) / n * (garden.rows.length - 1), row = Math.min(garden.rows.length - 2, Math.floor(u));
    const wide = grass ? 0.2 + 0.08 * h(i, 35) : 0.24 + 0.13 * h(i, 35);
    out.push({ row, t: u - row, across: (h(i, 36) * 2 - 1) * (HALF - wide * 0.75), height: grass ? 0.5 + 0.4 * h(i, 37) : 0.24 + 0.4 * h(i, 37) * (0.6 + 0.6 * rich),
      wide, turn: h(i, 38) * 6.283, color: h(i, 39) < 0.2 + 0.3 * rich ? 5 + accent : Math.floor(h(i, 40) * 5), light: 0.95 + 0.5 * h(i, 41) });
  }
  return out;
}
const HALVES_M = 30;
/** Does `o` run the other way, to the left of the longest part of `e` and close to it? */
function besideLeft(e, o) {
  let i = 1, most = 0;
  e.points.forEach((p, k) => { const m = k ? Math.hypot(p[0] - e.points[k - 1][0], p[1] - e.points[k - 1][1]) : 0; if (m > most) { most = m; i = k; } });
  const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], x = (ax + bx) / 2, z = (az + bz) / 2, l = Math.hypot(bx - ax, bz - az) || 1, tx = (bx - ax) / l, tz = (bz - az) / l;
  for (let k = 1; k < o.points.length; k++) {
    const [cx, cz] = o.points[k - 1], dx = o.points[k][0] - cx, dz = o.points[k][1] - cz, m = dx * dx + dz * dz, t = m > 0 ? ((x - cx) * dx + (z - cz) * dz) / m : -1;
    if (t < 0 || t > 1 || (dx * tx + dz * tz) / Math.sqrt(m) > -0.9) continue;
    const left = (cx + dx * t - x) * tz - (cz + dz * t - z) * tx;
    if (left > 0 && left < HALVES_M) return true;
  }
  return false;
}
/** The halves of divided streets, whose left curb is the middle strip and no sidewalk: edge ids. */
export function innerSides(roads) {
  // (by their nodes; or by their place, where one half is cut in two within a block, as Geary at Webster)
  const set = new Set(medianEdges(roads)), byName = new Map();
  for (const e of roads.edges) if (e.oneway && e.name && e.points?.length > 1) { if (!byName.has(e.name)) byName.set(e.name, []); byName.get(e.name).push(e); }
  for (const list of byName.values()) for (const e of list) if (!set.has(e.id) && list.some((o) => o !== e && besideLeft(e, o))) set.add(e.id);
  return set;
}
