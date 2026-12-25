// The green middle strips of the wide streets (pure). The streamed curbs (neighborhood-curbs.mjs) already lay a stone
// strip along the inner edge of each half of a divided street; this plans what grows on them: grass and tall palms on
// Dolores Street, low plants in bark on the others.
//
// Dolores Street: DataSF draws each half 14.7 m wide, so the two halves meet and the street had no middle strip at all.
// The real one has a grass strip about 5 m wide with a row of Canary Island date palms, open at each crossing. The
// correction narrows each half on its inner side only: the outer curbs, the nodes and the ends stay where they are, so
// traffic, parked cars, curbs, paint and tree clearance all read one record.
//
// Geary, Van Ness, Sunset, Portola and Park Presidio have the same fault: halves that overlap by up to 5 m, one gray
// field of six lanes. They get room for one stone strip (2.35 m) or, on Sunset Boulevard, two.
import { hash } from '../wild-hill/rules.mjs';
import { CURB_WIDTH } from '../curbs.mjs';

export const DOLORES = Object.freeze({ name: 'Dolores St', gap: 5.05, lanes: 2, was: 14.7, least: 11 });
/** Every street whose halves are drawn too wide: the strip it gets, m, its width in the data, and the least a half keeps. */
export const WIDENED = Object.freeze({
  [DOLORES.name]: DOLORES,
  'Geary Blvd': { gap: 2.8, lanes: 3, was: 14.7, least: 11 }, 'Van Ness Ave': { gap: 2.8, lanes: 3, was: 14.7, least: 11 }, 'Portola Dr': { gap: 2.8, lanes: 3, was: 14.7, least: 11 },
  'Park Presidio Blvd': { gap: 2.8, lanes: 3, was: 14.7, least: 10.4 }, 'Sunset Blvd': { gap: 5.05, lanes: 2, was: 11.4, least: 8 },
});
/** Palms stand this far apart, m, and this far from the end of the grass. */
export const PALM_EVERY = 13.5, PALM_END = 4;
/** Bed ends this far from the corner of the street's full width (crosswalk and turn room), its edge this far inside the curb face. */
export const BED_END = 9, EDGE = 0.38;
/**
 * Room between the curbs of the two halves, m: from the first, one half lays a stone strip 2.35 m wide (the one that
 * comes first in the road list, neighborhood-curbs.mjs), from the second both do; past the third it is no middle strip.
 */
export const ROOM = Object.freeze([2.65, 4.65, 9]);
const PLANTED = new Set(['Geary Blvd', 'Van Ness Ave', 'Webster St', 'Diamond Heights Blvd', 'Sunset Blvd', 'Junipero Serra Blvd', 'Evans Ave', 'Font Blvd', 'Mansell St', 'Monterey Blvd',
  'Alemany Blvd', 'Park Presidio Blvd', 'Sloat Blvd', 'Cesar Chavez St', 'Potrero Ave', 'Portola Dr', 'Lake Merced Blvd', "O'Shaughnessy Blvd", 'Laguna Honda Blvd', 'Lincoln Way', 'Geneva Ave', 'Cargo Way']);
const STEP = 2.5;

export function correctMedianRoads(roads) {
  const halves = new Map(), narrow = new Map();
  for (const e of roads.edges) if (e.oneway && WIDENED[e.name]?.was === e.widthM && e.points.length > 3) halves.set(e.name + e.a + '>' + e.b, e);
  for (const e of halves.values()) {
    const other = halves.get(e.name + e.b + '>' + e.a), rule = WIDENED[e.name];
    if (!other) continue;
    const mid = Math.floor(e.points.length / 2), x = (e.points[mid - 1][0] + e.points[mid][0]) / 2, z = (e.points[mid - 1][1] + e.points[mid][1]) / 2;
    const far = onLine(other.points.slice(1, -1), x, z);
    // Each half gives up as much as the strip lacks, at most down to two lanes and a row of parked cars.
    const less = far ? Math.max(0, Math.min(rule.was - rule.least, (rule.gap - (far.d - rule.was)) / 2)) : 0;
    if (less > 0.01) narrow.set(e, less);
  }
  if (!narrow.size) return roads;
  return { ...roads, edges: roads.edges.map((e) => {
    const less = narrow.get(e);
    if (!less) return e;
    const p = e.points, points = p.map((q, i) => {
      if (!i || i === p.length - 1) return q;
      // To the right of travel, away from the middle, square to the straight part between the two bends.
      const a = p[Math.max(1, i - 1)], b = p[Math.min(p.length - 2, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [Math.round((q[0] - (b[1] - a[1]) / l * less / 2) * 100) / 100, Math.round((q[1] + (b[0] - a[0]) / l * less / 2) * 100) / 100];
    });
    return { ...e, points, widthM: Math.round((e.widthM - less) * 100) / 100, lanes: WIDENED[e.name].lanes };
  }) };
}

function onLine(points, x, z) {
  let best = null;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, l2 = dx * dx + dz * dz;
    if (!(l2 > 0)) continue;
    const t = ((x - ax) * dx + (z - az) * dz) / l2;
    if (t < 0 || t > 1) continue;
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
    if (!best || d < best.d) best = { x: px, z: pz, d };
  }
  return best;
}
/**
 * The beds: [{ id, street, lawn, rows: [{ s, x, z, nx, nz, half }] }], a row every 2.5 m along the middle; (nx, nz) points
 * across, half is the half width of the grass or soil. A bed breaks where the strip gets too narrow or too wide.
 */
export function medianBeds(roads) {
  const halves = new Map(), beds = [], order = new Map();
  roads.edges.forEach((e, i) => { if (e.oneway && e.name && (e.name === DOLORES.name || PLANTED.has(e.name)) && e.points.length > 3) halves.set(e.name + e.a + '>' + e.b, e), order.set(e, i); });
  for (const e of halves.values()) {
    const other = halves.get(e.name + e.b + '>' + e.a);
    if (!other || e.id > other.id) continue;
    const mine = e.points.slice(1, -1), theirs = other.points.slice(1, -1);
    let length = 0; for (let i = 1; i < mine.length; i++) length += Math.hypot(mine[i][0] - mine[i - 1][0], mine[i][1] - mine[i - 1][1]);
    let rows = [];
    const flush = () => { if (rows.length > 5) beds.push({ id: e.id + (beds.at(-1)?.edge === e.id ? '+' + beds.length : ''), edge: e.id, street: e.name, lawn: e.name === DOLORES.name, rows }); rows = []; };
    for (let s = BED_END; s <= length - BED_END; s += STEP) {
      let left = s, x = 0, z = 0;
      for (let i = 1; i < mine.length; i++) {
        const dx = mine[i][0] - mine[i - 1][0], dz = mine[i][1] - mine[i - 1][1], l = Math.hypot(dx, dz);
        if (left <= l || i === mine.length - 1) { x = mine[i - 1][0] + dx / l * left; z = mine[i - 1][1] + dz / l * left; break; }
        left -= l;
      }
      const far = onLine(theirs, x, z), room = far ? far.d - (e.widthM + other.widthM) / 2 : 0;
      if (!far || room < ROOM[0] || room > ROOM[2]) { flush(); continue; }
      // The middle between the two inner curbs, for halves of different width too.
      const nx = (far.x - x) / far.d, nz = (far.z - z) / far.d, one = room < ROOM[1], wide = one ? CURB_WIDTH : room;
      const at = e.widthM / 2 + (one && order.get(other) < order.get(e) ? room - wide / 2 : wide / 2);
      rows.push({ s, x: x + nx * at, z: z + nz * at, nx, nz, half: wide / 2 - EDGE });
    }
    flush();
  }
  return beds;
}
/** Above every number in the city's inventory and in embarcadero/median-palms.mjs. */
const FIRST_ID = 9126000;
/** The palms of the grass beds: [x, z, height]. */
export function medianPalms(beds) {
  const out = [];
  for (const bed of beds) {
    if (!bed.lawn) continue;
    const from = bed.rows[0].s + PALM_END, to = bed.rows.at(-1).s - PALM_END, n = Math.max(1, Math.round((to - from) / PALM_EVERY));
    for (let i = 0; i <= n; i++) {
      const s = from + (to - from) * i / n, k = Math.max(0, Math.min(bed.rows.length - 2, Math.floor((s - bed.rows[0].s) / STEP))), a = bed.rows[k], b = bed.rows[k + 1], t = (s - a.s) / STEP;
      const h = hash(Math.round(a.x), Math.round(a.z), 91);
      out.push([Math.round((a.x + (b.x - a.x) * t) * 100) / 100, Math.round((a.z + (b.z - a.z) * t) * 100) / 100, Math.round((10.5 + 4.2 * h) * 10) / 10]);
    }
  }
  return out;
}
export function registerDoloresPalms(inventory, roads) {
  const palm = inventory.classes.indexOf('palm');
  if (inventory.world !== 'sf' || palm < 0 || !roads) return inventory;
  const own = medianPalms(medianBeds(roads)).map(([x, z, height], i) => [FIRST_ID + i, x, z, palm, height, 6.6, 0.6]);
  return { ...inventory, trees: inventory.trees.filter(([id]) => id < FIRST_ID || id >= FIRST_ID + own.length).concat(own) };
}
/** Low plants of the beds that are not grass: [x, z, height, wide, turn, green, light]; kept under 0.8 m, clear of `trunk(x, z)`. */
export function bedPlants(bed, trunk = () => false) {
  if (bed.lawn) return [];
  const out = [], first = Math.round(bed.rows[0].x * 3 + bed.rows[0].z);
  for (let i = 1; i < bed.rows.length - 1; i++) for (let k = 0; k < 4; k++) {
    const a = bed.rows[i];
    if (a.bare || bed.rows[i - 1].bare || bed.rows[i + 1].bare) continue;
    const h = (salt) => hash(first + i, k, salt);
    if (h(81) > 0.8) continue;
    const height = 0.32 + 0.42 * h(82), wide = 0.42 + 0.34 * h(83), across = (h(84) * 2 - 1) * Math.max(0, a.half - wide), along = (k / 4 + h(85) / 4 - 0.5) * STEP;
    const x = a.x + a.nx * across - a.nz * along, z = a.z + a.nz * across + a.nx * along;
    if (!trunk(x, z)) out.push([x, z, height, wide, h(86) * 6.283, Math.floor(hash(Math.floor((first + i) / 4), 0, 87) * 5), 0.8 + 0.45 * h(88)]);
  }
  return out;
}
