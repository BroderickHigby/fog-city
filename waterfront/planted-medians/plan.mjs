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
/** The most that the bend at the end of a half is long, from the shared node to its own line. */
const BEND = 22;
/**
 * Room between the curbs of the two halves, m: from the first, one half lays a stone strip 2.35 m wide (the one that
 * comes first in the road list, neighborhood-curbs.mjs), from the second both do; past the third it is no middle strip.
 */
export const ROOM = Object.freeze([2.65, 4.65, 9]);
const PLANTED = new Set(['Geary Blvd', 'Van Ness Ave', 'Webster St', 'Diamond Heights Blvd', 'Sunset Blvd', 'Junipero Serra Blvd', 'Evans Ave', 'Font Blvd', 'Mansell St', 'Monterey Blvd',
  'Alemany Blvd', 'Park Presidio Blvd', 'Sloat Blvd', 'Cesar Chavez St', 'Potrero Ave', 'Portola Dr', 'Lake Merced Blvd', "O'Shaughnessy Blvd", 'Laguna Honda Blvd', 'Lincoln Way', 'Geneva Ave', 'Cargo Way']);
const STEP = 2.5;
/** Wide corners whose asphalt reaches far past their node (street-markings.json): no bed there. [x, z, radius] */
const OPEN = [[-2672, 6048, 19]];

/** Geary at Masonic Avenue: the ground folds across the lanes there (city-surfaces/road-folds.json), so its halves stay as they are. */
const KEPT = new Set(['c6041101', 'c6041201']);
export function correctMedianRoads(roads) {
  const narrow = new Map(), byName = new Map(), moves = (e) => !KEPT.has(e.id) && WIDENED[e.name].was === e.widthM && e.points.length > 3;
  for (const e of roads.edges) if (e.oneway && WIDENED[e.name] && e.points.length > 1) { if (!byName.has(e.name)) byName.set(e.name, []); byName.get(e.name).push(e); }
  for (const [name, halves] of byName) for (const e of halves) {
    if (!moves(e)) continue;
    const rule = WIDENED[name], inner = e.points.slice(1, -1);
    // The two halves are not quite parallel: the narrowest of five places counts, within the least width of a half.
    let less = 0;
    for (const t of [0.08, 0.3, 0.5, 0.7, 0.92]) {
      const { x, z, tx, tz } = pointAt(inner, t);
      let far = null, other = null;
      for (const o of halves) { const f = o === e ? null : onLine(o.points, x, z); if (f && f.d < 30 && f.along(tx, tz) < -0.9 && (!far || f.d < far.d)) { far = f; other = o; } }
      // Each half gives up as much as the strip lacks. A half that is cut in two within the block keeps its place, and
      // the other one gives it all.
      if (far) less = Math.max(less, (rule.gap - (far.d - (e.widthM + other.widthM) / 2)) / (moves(other) ? 2 : 1));
    }
    less = Math.min(rule.was - rule.least, less);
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

/** The place and direction a share `t` along a line. */
function pointAt(points, t) {
  const l = points.slice(1).map(([x, z], i) => Math.hypot(x - points[i][0], z - points[i][1]));
  let left = l.reduce((a, b) => a + b, 0) * t, i = 0;
  while (i < l.length - 1 && left > l[i]) left -= l[i++];
  const [ax, az] = points[i], tx = (points[i + 1][0] - ax) / (l[i] || 1), tz = (points[i + 1][1] - az) / (l[i] || 1);
  return { x: ax + tx * left, z: az + tz * left, tx, tz };
}
function onLine(points, x, z) {
  let best = null;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][1] - az, l2 = dx * dx + dz * dz;
    if (!(l2 > 0)) continue;
    const t = ((x - ax) * dx + (z - az) * dz) / l2;
    if (t < 0 || t > 1) continue;
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
    if (!best || d < best.d) best = { x: px, z: pz, d, along: (tx, tz) => (dx * tx + dz * tz) / Math.sqrt(l2) };
  }
  return best;
}
/**
 * The beds: [{ id, street, lawn, rows: [{ s, x, z, nx, nz, half }] }], a row every 2.5 m along the middle; (nx, nz) points
 * across, half is the half width of the grass or soil. A bed breaks where the strip gets too narrow or too wide.
 */
export function medianBeds(roads) {
  // The other half is found by its place, not by its nodes: one half may be cut in two in the middle of a block.
  const halves = [], byName = new Map(), beds = [], degree = new Map();
  roads.edges.forEach((e, order) => {
    for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
    if (!e.oneway || !e.name || !(e.name === DOLORES.name || PLANTED.has(e.name)) || e.points.length < 2) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of e.points) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const h = { e, order, x0, x1, z0, z1 };
    halves.push(h); if (!byName.has(e.name)) byName.set(e.name, []); byName.get(e.name).push(h);
  });
  for (const { e, order, x0, x1, z0, z1 } of halves) {
    const p = e.points, others = byName.get(e.name).filter((o) => o.order > order && o.x0 < x1 + 30 && o.x1 > x0 - 30 && o.z0 < z1 + 30 && o.z1 > z0 - 30);
    if (!others.length) continue;
    let length = 0; for (let i = 1; i < p.length; i++) length += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    let rows = [], n = 0;
    const flush = () => { if (rows.length > 5) beds.push({ id: e.id + (n++ ? '+' + n : ''), edge: e.id, street: e.name, lawn: e.name === DOLORES.name, rows }); rows = []; };
    const bend = (a, b) => Math.min(BEND, p.length > 2 ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0);
    const first = degree.get(e.a) > 2 ? BED_END + bend(p[0], p[1]) : 1, end = length - (degree.get(e.b) > 2 ? BED_END + bend(p.at(-1), p.at(-2)) : 1);
    for (let s = first; s <= end; s += STEP) {
      let left = s, x = 0, z = 0, tx = 0, tz = 0;
      for (let i = 1; i < p.length; i++) {
        const dx = p[i][0] - p[i - 1][0], dz = p[i][1] - p[i - 1][1], l = Math.hypot(dx, dz) || 1;
        if (left <= l || i === p.length - 1) { x = p[i - 1][0] + dx / l * left; z = p[i - 1][1] + dz / l * left; tx = dx / l; tz = dz / l; break; }
        left -= l;
      }
      let far = null, other = null;
      for (const o of others) { const f = onLine(o.e.points, x, z); if (f && f.along(tx, tz) < -0.9 && (!far || f.d < far.d)) { far = f; other = o.e; } }
      const room = far ? far.d - (e.widthM + other.widthM) / 2 : 0;
      if (!far || room < ROOM[0] || room > ROOM[2] || OPEN.some(([a, b, r]) => Math.hypot(a - x, b - z) < r)) { flush(); continue; }
      // The middle of the stone between the two inner curbs, for halves of different width too.
      const nx = (far.x - x) / far.d, nz = (far.z - z) / far.d, wide = room < ROOM[1] ? CURB_WIDTH : room, at = e.widthM / 2 + wide / 2;
      const row = { s, x: x + nx * at, z: z + nz * at, nx, nz, half: wide / 2 - EDGE }, back = rows.at(-1);
      // (a jump to the side, where the other half begins a new piece, ends the bed)
      if (back && Math.abs((row.x - back.x) * nx + (row.z - back.z) * nz) > 0.3) flush();
      rows.push(row);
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
  const palms = medianPalms(medianBeds(roads).filter((b) => b.lawn)), xs = palms.map((p) => p[0]), zs = palms.map((p) => p[1]);
  const x0 = Math.min(...xs) - 20, x1 = Math.max(...xs) + 20, z0 = Math.min(...zs) - 20, z1 = Math.max(...zs) + 20;
  const near = roads.edges.filter((e) => e.points.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1));
  // (the last blocks run beside San Jose Avenue: no palm in a road)
  const own = palms.filter(([x, z]) => !near.some((e) => Math.min(onLine(e.points, x, z)?.d ?? Infinity, ...e.points.map(([a, b]) => Math.hypot(a - x, b - z))) < e.widthM / 2 + 1.2)).map(([x, z, height], i) => [FIRST_ID + i, x, z, palm, height, 6.6, 0.6]);
  return { ...inventory, trees: inventory.trees.filter(([id]) => id < FIRST_ID || id >= FIRST_ID + own.length).concat(own) };
}
/** Colors after the five greens: lily of the Nile, lavender, California poppy. */
export const FLOWERS = Object.freeze([[0.1, 0.095, 0.21], [0.13, 0.1, 0.17], [0.27, 0.13, 0.03]]);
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
    // (each stretch has one green, and one stretch in three has flowers of one color between: `FLOWERS`)
    const part = Math.floor((first + i) / 4), flower = hash(part, 0, 89) < 0.36 && h(90) < 0.45 ? 5 + Math.floor(hash(part, 0, 91) * FLOWERS.length) : null;
    if (!trunk(x, z)) out.push([x, z, height, wide, h(86) * 6.283, flower ?? Math.floor(hash(part, 0, 87) * 5), 0.8 + 0.45 * h(88)]);
  }
  return out;
}
