// The game day of the angel stakes (waterfront/angel) and the district a thing happened in. Pure: the caller passes
// the time (epoch ms) and the place.
//
// A game day is the calendar day in San Francisco, the day of the daily shift: these few lines are copied from
// daily/daily.mjs (sfDay, dayNumber, addDays, dayEnds), and days.spec-node.mjs checks that the two still agree.

const ZONE = 'America/Los_Angeles';
const DAY = 86_400_000;
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The San Francisco calendar day of an instant (epoch ms): "2026-12-23". */
export function sfDay(ms) {
  const p = Object.fromEntries(dayFormat.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** Days since 1970-01-01 of a day key. */
export function dayNumber(day) {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}
/** The day key of a day number. */
export const dayKey = (n) => new Date(n * DAY).toISOString().slice(0, 10);
/** The game day (a day number) of an instant. */
export const gameDay = (ms) => dayNumber(sfDay(ms));
/** The instant (epoch ms) the San Francisco day number `n` ends: the next midnight there (07:00 or 08:00 UTC). */
export function dayEndsAt(n) {
  const next = dayKey(n + 1), [y, m, d] = next.split('-').map(Number);
  const pdt = Date.UTC(y, m - 1, d, 7);
  return sfDay(pdt) === next ? pdt : Date.UTC(y, m - 1, d, 8);
}

// ---------------------------------------------------------------- the district of a place
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** A polygon of the districts file: [outer, ...holes] (rings of [x, z]), or one bare ring. */
function inPolygon(x, z, poly) {
  if (!Array.isArray(poly) || !poly.length) return false;
  if (!Array.isArray(poly[0][0])) return inRing(x, z, poly);
  const [outer, ...holes] = poly;
  return inRing(x, z, outer) && !holes.some((h) => inRing(x, z, h));
}
/** The id of the district (ctx.geography.districts.districts: [{ id, polygons, bbox }]) at (x, z), or null. */
export function districtAt(districts, x, z) {
  if (!Array.isArray(districts) || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  for (const d of districts) {
    const b = d?.bbox;
    if (Array.isArray(b) && (x < b[0] || z < b[1] || x > b[2] || z > b[3])) continue;
    if (Array.isArray(d?.polygons) && d.polygons.some((p) => inPolygon(x, z, p))) return d.id ?? null;
  }
  return null;
}
