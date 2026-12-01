// Fog City daily shift: the San Francisco day, its seed and a seeded generator.
// Pure: no DOM, no clock, no Math.random, no import. The same instant gives every player the same
// day key and the same seed, whatever time zone the device is set to.

const ZONE = 'America/Los_Angeles';
const DAY_MS = 86400000;
const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

const sanFrancisco = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const pad = (value, width = 2) => String(value).padStart(width, '0');
const keyOfDate = (utc) => `${pad(utc.getUTCFullYear(), 4)}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;

/** The clock on a San Francisco wall at an instant, as numbers. */
function wallClock(ms) {
  const at = {};
  for (const { type, value } of sanFrancisco.formatToParts(ms)) at[type] = Number(value);
  return at;
}

/** How far the San Francisco wall clock is ahead of UTC at an instant, in ms (negative: it is behind). */
function offsetAt(ms) {
  const at = wallClock(ms);
  return Date.UTC(at.year, at.month - 1, at.day, at.hour, at.minute, at.second) - Math.floor(ms / 1000) * 1000;
}

/** Days from 1970-01-01 to a day key, or null when the text is not a real calendar day. */
function dayNumber(day) {
  const parts = typeof day === 'string' ? DAY_KEY.exec(day) : null;
  if (!parts) return null;
  const ms = Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  // (a day that does not exist, such as 02-30, comes back as another day and is refused)
  return keyOfDate(new Date(ms)) === day ? ms / DAY_MS : null;
}

function needDay(day) {
  const number = dayNumber(day);
  if (number === null) throw new TypeError(`Not a day key (YYYY-MM-DD): ${String(day)}`);
  return number;
}

/** True for a real calendar day written YYYY-MM-DD. */
export const isDayKey = (day) => dayNumber(day) !== null;

/** The day `count` days after a day key (before it, when `count` is negative). */
export function addDays(day, count) {
  if (!Number.isInteger(count)) throw new RangeError('addDays needs a whole number of days');
  return keyOfDate(new Date((needDay(day) + count) * DAY_MS));
}

/** Whole calendar days from one day key to another: 1 when `to` is the day after `from`. */
export const daysBetween = (from, to) => needDay(to) - needDay(from);

/**
 * The calendar day in San Francisco at an instant, written YYYY-MM-DD. Never the device's local day.
 * `date` is a Date or epoch milliseconds. It is required: this module never reads the clock itself.
 */
export function dayKey(date) {
  const ms = typeof date === 'number' ? date : date instanceof Date ? date.getTime() : NaN;
  if (!Number.isFinite(ms)) throw new RangeError('dayKey needs a Date or epoch milliseconds');
  const at = wallClock(ms);
  return `${pad(at.year, 4)}-${pad(at.month)}-${pad(at.day)}`;
}

/**
 * The instant the day ends: the next San Francisco midnight after it, in epoch milliseconds.
 * The day is 23 hours long when the clocks go forward and 25 hours long when they go back.
 */
export function endsAt(day) {
  const wall = (needDay(day) + 1) * DAY_MS; // the next day's 00:00, read as if San Francisco were UTC
  const guess = wall - offsetAt(wall);
  // (once more with the offset in force at the guess, in case the guess sits across a clock change)
  return wall - offsetAt(guess);
}

/**
 * The seed of a day: a 32-bit hash of "fog-city-daily:" + day + ":" + dataVersion.
 * `dataVersion` is a string or a number that changes whenever the fares or races to pick from change.
 */
export function seedFor(day, dataVersion) {
  needDay(day);
  if (typeof dataVersion !== 'string' && !Number.isFinite(dataVersion)) {
    throw new TypeError('seedFor needs the data version (a string or a number)');
  }
  let hash = 0x811c9dc5; // FNV-1a over the UTF-8 bytes
  for (const byte of new TextEncoder().encode(`fog-city-daily:${day}:${dataVersion}`)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  // (a final mix, so that days next to each other get seeds that have nothing in common)
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/**
 * A small seeded generator (mulberry32). The same seed gives the same numbers on every device.
 * next(): a number from 0 up to, not including, 1. int(n): a whole number from 0 to n - 1.
 * pick(list): one item of a list that is not empty.
 */
export function makeRng(seed) {
  if (!Number.isSafeInteger(seed)) throw new TypeError('makeRng needs a whole-number seed');
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => {
    if (!Number.isSafeInteger(n) || n < 1) throw new RangeError('int(n) needs a whole number of 1 or more');
    return Math.floor(next() * n);
  };
  const pick = (list) => list[int(list.length)];
  return { next, int, pick };
}

/**
 * `count` different items of a list, in the order they were drawn. A copy of the list is sorted by
 * `keyOf` first, so the order the data was loaded in does not change the picks. A list shorter than
 * `count` gives every item once. Two items with the same key are refused: with them the picks would
 * depend on the load order again.
 */
export function pickSorted(list, rng, count, keyOf = (item) => item) {
  if (!Number.isInteger(count) || count < 0) throw new RangeError('pickSorted needs a count of 0 or more');
  // (keys compare as text, by code unit: no locale takes part)
  const pool = Array.from(list, (item) => ({ item, key: String(keyOf(item)) }));
  pool.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (let i = 1; i < pool.length; i++) {
    if (pool[i].key === pool[i - 1].key) throw new Error(`pickSorted: two items share the key "${pool[i].key}"`);
  }
  const take = Math.min(count, pool.length);
  for (let i = 0; i < take; i++) {
    const j = i + rng.int(pool.length - i);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, take).map((entry) => entry.item);
}
