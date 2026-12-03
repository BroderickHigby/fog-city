// S3, the daily shift: the day and the seed. Every player in the world shares one day, the calendar
// day in San Francisco, and the same day gives every player the same shift: 3 fares, 1 race and 1
// day rule. Pure: no DOM, no device clock (the caller passes the time), no Math.random.
//  - The day: Intl.DateTimeFormat in America/Los_Angeles, "YYYY-MM-DD". Online, the board names it
//    (GET /daily); offline, the page computes it from the device clock with sfDay(Date.now()).
//  - The seed: a 32-bit hash of "fog-city-daily:<day>:<data version>" into a small seeded generator.
//    The data version holds DATA_VERSION and a fingerprint of the candidate set, so a change to the
//    candidate set changes every player's shift at once.
//  - The fares come from the fare run's own candidate set and route rules: the dispatch streets
//    (city-dispatch.mjs isDispatchStreet), one-way streets the legal way, the dispatcher's junction
//    rules (a gap of 18 m or less, no turn sharper than 2.2 rad), the fare clock of fare-run.mjs and
//    the meter's quote (taximeter.mjs quoteRide: $12.50 and 1.25 cents a metre).
import { isDispatchStreet } from '../city-dispatch.mjs';
import { MOODS, fareClock } from '../sticky/fare-run.mjs';
import { COURSES } from '../race/courses.mjs';
import { gridOrder } from '../race/field.mjs';

/** Bump when the fare rules below change; the candidate set's own fingerprint is added to it. */
export const DATA_VERSION = 'daily-1';
export const SF_ZONE = 'America/Los_Angeles';
export const DAY = 86_400_000;

/** The fare rules of the daily shift. */
export const DAILY = Object.freeze({
  // where a shift may go: this far from the Ferry Building clock tower (m), the game's waterfront
  area: 2600,
  // the first pick-up: this close to the Ferry Building (m)
  firstWithin: 1800,
  // a fare's street route (m)
  minMetres: 420, maxMetres: 900,
  // the next pick-up: within this straight distance of the last drop-off (m)
  nextWithin: 150,
  // "possible at a normal pace": this average speed (m/s) and this long to stop and load (s)
  pace: 10, stop: 8,
  // a pick-up or drop-off street is at least this long (m), as the dispatcher's
  minStreet: 60,
  // and at least this wide (m): no fares in the alleys (Varney Pl, Merchant St), the route may still use them
  minWidth: 9,
  // the dispatcher's junction rules (city-dispatch.mjs)
  junctionGap: 18, sharpest: 2.2,
});
/** The courses a daily race may use: every course in courses.mjs but the north route (its finish starts the Presidio chase). */
export const DAILY_COURSES = Object.freeze(COURSES.map((c) => c.id).filter((id) => id !== 'north').sort());

/** The day rules: what changes, the words on the card. */
export const DAY_RULES = Object.freeze({
  clear: Object.freeze({ id: 'clear', name: 'Clear day', line: 'No change. Just you and the city.', weather: null, tipFactor: 1 }),
  fog: Object.freeze({ id: 'fog', name: 'Fog day', line: 'Marine fog all shift.', weather: 'fog', tipFactor: 1 }),
  night: Object.freeze({ id: 'night', name: 'Night shift, double tips', line: 'Night all shift. Tips count twice.', weather: 'night', tipFactor: 2 }),
});
// The rotation: 7 days, 3 clear, 2 fog, 2 night. Any 7 days in a row hold all 7 entries, so at least
// 2 days in 7 are clear (the parade is not built: CHANGE.md).
export const ROTATION = Object.freeze(['clear', 'fog', 'night', 'clear', 'fog', 'clear', 'night']);

// ------------------------------------------------------------------ the day
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: SF_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** The San Francisco calendar day of an instant (epoch ms): "2026-11-30". */
export function sfDay(ms) {
  const p = Object.fromEntries(dayFormat.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export const isDay = (day) => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && addDays(day, 0) === day;
/** Days since 1970-01-01 of a day key. */
export function dayNumber(day) {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}
export function addDays(day, n) {
  const t = new Date((dayNumber(day) + n) * DAY);
  return t.toISOString().slice(0, 10);
}
/** The instant (epoch ms) the San Francisco day `day` ends: the next midnight there (07:00 or 08:00 UTC). */
export function dayEnds(day) {
  const next = addDays(day, 1), [y, m, d] = next.split('-').map(Number);
  // (Pacific midnight is 07:00 UTC in daylight time, 08:00 UTC in standard time)
  const pdt = Date.UTC(y, m - 1, d, 7);
  return sfDay(pdt) === next ? pdt : Date.UTC(y, m - 1, d, 8);
}
/** "4:05:09" to the next San Francisco midnight. */
export function untilText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

// ------------------------------------------------------------------ the seed
/** FNV-1a with a final mix: a 32-bit hash of a string. */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
/** mulberry32: a small seeded generator, numbers in [0, 1). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const daySeed = (day, version = DATA_VERSION) => hash32('fog-city-daily:' + day + ':' + version);
/** The day's rule: the rotation, from a start the data version picks. */
export function dayRule(day, version = DATA_VERSION) {
  const at = (dayNumber(day) + hash32(version) % 7) % 7;
  return DAY_RULES[ROTATION[at]];
}

// ------------------------------------------------------------------ the candidate set
const angle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const heading = (a, b) => Math.atan2(b[0] - a[0], a[1] - b[1]);
const lineLength = (line) => { let n = 0; for (let i = 1; i < line.length; i++) n += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); return n; };
function pointAlong(line, metres) {
  let left = metres;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], len = Math.hypot(bx - ax, bz - az);
    if (left <= len || i === line.length - 1) {
      const f = len > 0 ? Math.min(1, left / len) : 0;
      return { x: ax + (bx - ax) * f, z: az + (bz - az) * f, heading: heading(line[i - 1], line[i]) };
    }
    left -= len;
  }
  return { x: line[0][0], z: line[0][1], heading: 0 };
}
const r2 = (n) => Math.round(n * 100) / 100;

const cache = new WeakMap();
/**
 * The candidate set from the road graph: every direction of travel on a dispatch street inside the
 * area, sorted by its id ("<edge id>:f" or ":r"), with its curb spot at the middle of the block.
 * Sorted, so a different load order gives the same picks.
 */
export function fareCandidates(roads) {
  if (cache.has(roads)) return cache.get(roads);
  const dirs = [];
  for (const edge of roads.edges) {
    if (!isDispatchStreet(edge)) continue;
    const length = lineLength(edge.points);
    for (const forward of edge.oneway ? [true] : [true, false]) {
      const line = forward ? edge.points : edge.points.slice().reverse();
      dirs.push({ id: edge.id + (forward ? ':f' : ':r'), edge, street: edge.name, start: forward ? edge.a : edge.b, end: forward ? edge.b : edge.a,
        line, length, enter: heading(line[0], line[1]), leave: heading(line.at(-2), line.at(-1)) });
    }
  }
  dirs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const exits = new Map();
  for (const d of dirs) { if (!exits.has(d.start)) exits.set(d.start, []); exits.get(d.start).push(d); }
  const spots = [];
  for (const d of dirs) {
    if (d.length < DAILY.minStreet || d.edge.widthM < DAILY.minWidth) continue;
    const mid = pointAlong(d.line, d.length / 2);
    if (Math.hypot(mid.x, mid.z) > DAILY.area) continue;
    // (the curb: the right side of the travel direction, 1.6 m in from the street's edge)
    const side = Math.max(1.5, d.edge.widthM / 2 - 1.6);
    const x = mid.x + Math.cos(mid.heading) * side, z = mid.z + Math.sin(mid.heading) * side;
    spots.push({ id: d.id, street: d.street, x: r2(x), z: r2(z), heading: r2(mid.heading), dir: d });
  }
  const fingerprint = hash32(spots.map((s) => s.id).join(',')).toString(36);
  const out = { dirs, exits, spots, fingerprint };
  cache.set(roads, out);
  return out;
}

/** The street-route metres from spot a to every spot within `limit` m (the dispatcher's rules), as Map(spot id -> metres). */
export function routeMetres(cands, from, limit = DAILY.maxMetres) {
  const start = from.dir, best = new Map([[start, start.length / 2]]), open = [[start.length / 2, start]];
  const out = new Map();
  const bySpot = new Map(cands.spots.map((s) => [s.dir, s]));
  while (open.length) {
    open.sort((a, b) => b[0] - a[0]);
    const [metres, d] = open.pop();
    if (metres > (best.get(d) ?? Infinity)) continue;
    for (const next of cands.exits.get(d.end) ?? []) {
      if (next.edge === d.edge || angle(d.leave, next.enter) > DAILY.sharpest) continue;
      const gap = Math.hypot(d.line.at(-1)[0] - next.line[0][0], d.line.at(-1)[1] - next.line[0][1]);
      if (gap > DAILY.junctionGap) continue;
      const toMid = metres + gap + next.length / 2;
      const spot = bySpot.get(next);
      if (spot && toMid <= limit && !out.has(spot.id)) out.set(spot.id, Math.round(toMid));
      const through = metres + gap + next.length;
      if (through - next.length / 2 > limit) continue;
      if (through < (best.get(next) ?? Infinity)) { best.set(next, through); open.push([through, next]); }
    }
  }
  return out;
}

/** True when a fare of `metres` fits its clock at a normal pace. */
export const farePossible = (metres, clock) => metres / DAILY.pace + DAILY.stop <= clock;
/** The meter's quote for a street route of `metres` (taximeter.mjs quoteRide, cents). */
export const quoteCents = (metres) => 1250 + Math.round(metres * 1.25);

const spotOut = (s) => ({ id: s.id, street: s.street, x: s.x, z: s.z, heading: s.heading });

/**
 * The daily shift of `day` for this game's data: world = { roads } (the road graph).
 * Returns { day, version, seed, rule, start, fares: [3], race: { course, grid } }, or null when the
 * road graph gives no shift (it always gives one for the shipped city).
 */
export function dailyShift(day, world) {
  const cands = fareCandidates(world.roads);
  const version = DATA_VERSION + '.' + cands.fingerprint;
  const seed = daySeed(day, version), rand = seeded(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const byId = new Map(cands.spots.map((s) => [s.id, s]));
  const firsts = cands.spots.filter((s) => Math.hypot(s.x, s.z) <= DAILY.firstWithin);
  // (up to 40 tries: a pick-up whose block leads to no fare that fits is drawn again)
  for (let attempt = 0; attempt < 40; attempt++) {
    const fares = [];
    let from = pick(firsts), failed = false;
    for (let i = 0; i < 3 && !failed; i++) {
      if (i > 0) {
        const last = fares[i - 1].drop;
        const near = cands.spots.filter((s) => s.id !== last.id && Math.hypot(s.x - last.x, s.z - last.z) <= DAILY.nextWithin);
        if (!near.length) { failed = true; break; }
        from = pick(near);
      }
      const mood = pick(MOODS);
      const reach = routeMetres(cands, from);
      const drops = [...reach].filter(([id, m]) => m >= DAILY.minMetres && id !== from.id && farePossible(m, fareClock(m, mood)))
        .sort((a, b) => (a[0] < b[0] ? -1 : 1));
      if (!drops.length) { failed = true; break; }
      const [dropId, metres] = pick(drops), drop = byId.get(dropId), clock = fareClock(metres, mood);
      fares.push({ n: i + 1, pickup: spotOut(from), drop: spotOut(drop), metres, clock, fareCents: quoteCents(metres),
        mood: mood.id, moodName: mood.name, line: mood.line });
    }
    if (failed) continue;
    const p = fares[0].pickup, d = byId.get(p.id).dir;
    // (the taxi starts at the head of the first pick-up's block, facing along it)
    const start = { x: r2(d.line[0][0]), z: r2(d.line[0][1]), heading: r2(d.enter) };
    const course = pick(DAILY_COURSES);
    return { day, version, seed, rule: dayRule(day).id, start, fares, race: { course, grid: gridOrder(seed) } };
  }
  return null;
}
