// The daily shift board: the San Francisco day key, and the limits a submitted shift must fit.
//
// Every player drives the same seeded shift each San Francisco calendar day, and the board keeps
// each player's best total of that day. The server does not run the game: it cannot check a
// total, only refuse one that no shift could reach. The numbers that decide that are the named
// constants below. Change one here and the ceiling and the floor follow it; the constants test in
// test/daily.spec-node.mjs pins the results, so a change shows up there too.
//
// The daily shift itself is not in this repository yet (the game client on GitHub is behind the
// owner's copy). A constant marked ASSUMED is this server's reading of the shift, not a number
// taken from the game: check those three against the game before the board is public.
import { COURSES } from './courses.mjs';

// ---- The day ----

/** The board's calendar: a day runs from midnight to midnight in San Francisco. */
export const DAILY_TIME_ZONE = 'America/Los_Angeles';
/** A shift started before midnight may still finish this long after it. */
export const DAILY_GRACE_MS = 10 * 60_000;
/** The version of the city data the day's shift is seeded from. Raise it when a data change moves the shift. */
export const DAILY_DATA_VERSION = 1;
/** How many players the day's top list shows. */
export const DAILY_TOP = 20;
/** How many days the history covers, today included. */
export const HISTORY_DAYS = 30;

// ---- The ceiling: the best possible fares at x4, and first place ----

/** One fare before the multiplier, cents: waterfront/taximeter.mjs quoteRide = 1250 + round(metres * 1.25). */
export const FARE_BASE_CENTS = 1_250;
export const FARE_CENTS_PER_METRE = 1.25;
/**
 * A ride longer than any the dispatch books, metres: waterfront/city-dispatch.mjs wants 650 to
 * 1,600 m and searches up to 850 m and one street past that.
 */
export const LONGEST_RIDE_M = 3_000;
/** The best a single fare pays before the multiplier: 1,250 + 3,000 x 1.25 = 5,000 cents. */
export const BEST_FARE_CENTS = FARE_BASE_CENTS + Math.round(LONGEST_RIDE_M * FARE_CENTS_PER_METRE);
/** The top fare multiplier (x4). */
export const TOP_MULTIPLIER = 4;
/** ASSUMED: the most fares one shift can hold. */
export const MOST_FARES = 12;
/** First place in the shift's race, cents: waterfront/race/field.mjs PURSE[0]. (The $1,000 stake against Dax is not counted.) */
export const FIRST_PLACE_CENTS = 50_000;

/**
 * The parts of a total and the most each can be, cents. A finish sends every part, and the parts
 * add up to the total.
 *   fares: 12 fares x 5,000 cents x 4 = 240,000
 *   race:  first place               =  50,000
 */
export const PART_CEILINGS = Object.freeze({
  fares: MOST_FARES * BEST_FARE_CENTS * TOP_MULTIPLIER,
  race: FIRST_PLACE_CENTS,
});
/** The highest total the board stores: 240,000 + 50,000 = 290,000 cents ($2,900.00). */
export const DAILY_CEILING_CENTS = Object.values(PART_CEILINGS).reduce((sum, cents) => sum + cents, 0);

// ---- The floor: the shortest possible shift ----

/** The top speed the course floors use, m/s (courses.mjs: "about 70 m/s, boost included"). */
export const TOP_SPEED_MPS = 70;
/** The shortest ride the game books, metres (waterfront/journey.mjs startFare: 240 m and up). */
export const SHORTEST_RIDE_M = 240;
/** The stop at each end of a ride, ms (waterfront/journey.mjs updateFare: the cab holds still for 1 s). */
export const CURB_HOLD_MS = 1_000;
/** ASSUMED: the fewest fares in a shift that reaches its end. */
export const FEWEST_FARES = 1;
/** ASSUMED: a shift that reaches its end has driven its race. The quickest course floor: 25,000 ms. */
export const SHORTEST_RACE_MS = Math.min(...Object.values(COURSES).map((course) => course.floorMs));
/** The quickest a fare can be driven: 240 m at 70 m/s and two 1 s stops = 5,429 ms. */
export const SHORTEST_FARE_MS = Math.ceil(SHORTEST_RIDE_M / TOP_SPEED_MPS * 1000) + 2 * CURB_HOLD_MS;
/**
 * The shortest possible shift: 1 fare (5,429 ms) and the race (25,000 ms) = 30,429 ms. Like the
 * course floors it is set below any honest shift. A finish sooner than this after its run token
 * was issued is refused.
 */
export const DAILY_MIN_SHIFT_MS = FEWEST_FARES * SHORTEST_FARE_MS + SHORTEST_RACE_MS;

// ---- Day keys ----

const SF_DATE = new Intl.DateTimeFormat('en-US', { timeZone: DAILY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const utcDay = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);

/** The San Francisco calendar day of an instant (epoch ms): "YYYY-MM-DD". */
export function dayOf(ms) {
  const part = Object.fromEntries(SF_DATE.formatToParts(ms).map((p) => [p.type, p.value]));
  return `${part.year}-${part.month}-${part.day}`;
}

/** True for a real calendar day written "YYYY-MM-DD". */
export function isDay(text) {
  const m = typeof text === 'string' && DAY.exec(text);
  return Boolean(m) && utcDay(+m[1], +m[2], +m[3]) === text;
}

/** The day `n` calendar days after `day` (before it when `n` is negative). */
export function addDays(day, n) {
  const [, y, m, d] = DAY.exec(day);
  return utcDay(+y, +m, +d + n);
}

/**
 * The instant (epoch ms) a San Francisco day starts. San Francisco is 7 or 8 hours behind UTC and
 * changes its clocks at 2 am, so midnight is one of two instants: the one where the day key turns.
 */
export function dayStart(day) {
  const [, y, m, d] = DAY.exec(day);
  for (const hoursBehind of [7, 8]) {
    const t = Date.UTC(+y, +m - 1, +d, hoursBehind);
    if (dayOf(t) === day && dayOf(t - 1) !== day) return t;
  }
  throw Error('No midnight found for ' + day);
}

/** The instant the day ends: the next day's midnight. A day is 23 or 25 hours long when the clocks change. */
export const dayEnd = (day) => dayStart(addDays(day, 1));

/** The token's "course" slot for a daily run. Race course ids never hold a colon, so the two cannot be swapped. */
export const dailyRunKey = (day) => 'daily:' + day;

// ---- A submitted total ----

/**
 * Why a submitted total and its parts are refused, as [code, message], or null when they fit.
 * The total is whole cents from 0 to the ceiling; the parts are exactly the names in
 * PART_CEILINGS, each whole cents from 0 to its own ceiling, and they add up to the total.
 */
export function totalProblem(totalCents, parts) {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) return ['bad_total', 'The total is not a whole number of cents, zero or more.'];
  if (totalCents > DAILY_CEILING_CENTS) return ['over_ceiling', 'That total is more than a shift can earn.'];
  const names = Object.keys(PART_CEILINGS);
  if (!parts || typeof parts !== 'object' || Array.isArray(parts) || Object.keys(parts).length !== names.length
    || !names.every((name) => Object.hasOwn(parts, name) && Number.isSafeInteger(parts[name]) && parts[name] >= 0))
    return ['bad_parts', 'Send the parts ' + names.join(' and ') + ' as whole cents, zero or more.'];
  if (names.some((name) => parts[name] > PART_CEILINGS[name])) return ['over_ceiling', 'One part is more than a shift can earn.'];
  if (names.reduce((sum, name) => sum + parts[name], 0) !== totalCents) return ['bad_parts', 'The parts do not add up to the total.'];
  return null;
}

/** The parts in the order of PART_CEILINGS, as a new plain object (what the store keeps). */
export const cleanParts = (parts) => Object.fromEntries(Object.keys(PART_CEILINGS).map((name) => [name, parts[name]]));

/**
 * The streak: how many days in a row hold a stored shift, counting back from `today`. A day not
 * yet played does not break it: with nothing stored today the count starts at yesterday.
 * `days` are the player's days, newest first, none after `today`. Returns { streak, open }: `open`
 * is true when the list ran out while the run of days was still unbroken (pass more days to go on).
 */
export function countStreak(days, today, from = null) {
  let streak = from?.streak ?? 0, expect = from?.expect ?? today;
  for (const day of days) {
    if (streak === 0 && expect === today && day === addDays(today, -1)) expect = day;
    if (day !== expect) return { streak, open: false, expect };
    streak++;
    expect = addDays(day, -1);
  }
  return { streak, open: true, expect };
}
