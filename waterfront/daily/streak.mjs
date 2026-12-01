// Fog City daily shift: the streak of San Francisco days played, and its store.
// Pure: the storage and the clock are arguments. No DOM, no Math.random, no server.
import { addDays, dayKey, daysBetween, isDayKey } from './day.mjs';

export const STREAK_KEY = 'fog-city-daily.v1';
export const UNLOCKS_KEY = 'fog-city-unlocks.v1';
const VERSION = 1;
const HISTORY_SHOWN = 30; // days in state().history
const HISTORY_KEPT = 400; // played days kept in the store

/**
 * The rewards, each given once: `day` is the streak that earns it, `bonusCents` the money (integer
 * cents, as the taximeter counts), `unlock` the record appended to the unlock list.
 * The amounts and the unlock ids are first values for the owner to set.
 */
export const STREAK_REWARDS = Object.freeze(
  [
    { day: 3, bonusCents: 5000, unlock: { kind: 'badge', id: 'streak-3' } },
    { day: 7, bonusCents: 15000, unlock: { kind: 'badge', id: 'streak-7' } },
    { day: 14, bonusCents: 40000, unlock: { kind: 'badge', id: 'streak-14' } },
    { day: 30, bonusCents: 100000, unlock: { kind: 'badge', id: 'streak-30' } },
  ].map((reward) => Object.freeze({ ...reward, unlock: Object.freeze(reward.unlock) }))
);

const emptyStore = () => ({ version: VERSION, streak: 0, longest: 0, days: {}, rewards: [] });
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const isRank = (value) => Number.isSafeInteger(value) && value >= 1;
const isEntry = (entry) =>
  isRecord(entry) &&
  Number.isFinite(entry.total) &&
  Number.isFinite(entry.best) &&
  entry.best >= entry.total &&
  (entry.rank === undefined || isRank(entry.rank));

/** True when a parsed store has every field in the shape this module writes. */
function isSound(store) {
  if (!isRecord(store) || store.version !== VERSION) return false;
  if (!isCount(store.streak) || !isCount(store.longest) || store.longest < store.streak) return false;
  if (!isRecord(store.days) || !Array.isArray(store.rewards) || !store.rewards.every(isCount)) return false;
  const days = Object.keys(store.days);
  // (a streak needs a played day, and a played day has a streak of 1 or more)
  if ((store.streak > 0) !== (days.length > 0)) return false;
  return days.every((day) => isDayKey(day) && isEntry(store.days[day]));
}

/** The stored text as a store. Anything that is missing or corrupt gives an empty store. */
function parseStore(raw) {
  try {
    const store = JSON.parse(raw);
    return isSound(store) ? store : emptyStore();
  } catch {
    return emptyStore();
  }
}

/** The latest played day in a store, or null. Day keys sort as text. */
const lastDay = (store) => Object.keys(store.days).reduce((latest, day) => (day > latest ? day : latest), '') || null;

/** The streak as it stands on `day`: yesterday's streak is still alive, a missed day sets it to 0. */
function streakOn(store, day) {
  const last = lastDay(store);
  return last !== null && daysBetween(last, day) <= 1 ? store.streak : 0;
}

/**
 * The store as the server sees it: `day` is today, so later days in the store cannot have happened
 * (a device clock was ahead). They are dropped and the streak is counted again from what is left.
 */
function trimToDay(store, day) {
  const last = lastDay(store);
  if (last === null || last <= day) return store;
  const kept = Object.keys(store.days)
    .filter((played) => played <= day)
    .sort();
  let streak = kept.length ? 1 : 0;
  for (let i = kept.length - 1; i > 0 && daysBetween(kept[i - 1], kept[i]) === 1; i--) streak++;
  return { ...store, streak, days: Object.fromEntries(kept.map((played) => [played, store.days[played]])) };
}

/** The newest HISTORY_KEPT played days, oldest first. */
function newestDays(days) {
  const keys = Object.keys(days).sort().slice(-HISTORY_KEPT);
  return Object.fromEntries(keys.map((day) => [day, days[day]]));
}

const sameUnlock = (record, unlock) =>
  isRecord(record) && record.source === 'streak' && record.kind === unlock.kind && record.id === unlock.id;

/**
 * The daily streak. A day counts when the player finishes the daily shift at least once on that
 * San Francisco day.
 *
 * storage: an object with getItem(key) and setItem(key, text), such as localStorage, or null to
 *   keep the streak in memory only. A storage that throws is treated the same way.
 * now: a function that returns the time as a Date or epoch milliseconds, such as Date.now.
 * rewards: the reward table (STREAK_REWARDS when left out).
 */
export function createStreak({ storage = null, now, rewards = STREAK_REWARDS } = {}) {
  if (typeof now !== 'function') throw new TypeError('createStreak needs now: a function that returns the time');
  let persistent = Boolean(storage);
  // What was last read or written: the text and the store parsed from it.
  let held = { raw: undefined, store: emptyStore() };

  // Every call reads the stored text again, so two open tabs see each other's days.
  function read() {
    if (persistent) {
      try {
        const raw = storage.getItem(STREAK_KEY);
        if (raw !== held.raw) held = { raw, store: parseStore(raw) };
      } catch {
        persistent = false;
      }
    }
    return held.store;
  }

  function write(store) {
    held = { raw: undefined, store };
    if (!persistent) return;
    try {
      const raw = JSON.stringify(store);
      storage.setItem(STREAK_KEY, raw);
      held.raw = raw;
    } catch {
      persistent = false; // (the streak carries on in memory for this session)
    }
  }

  /** The unlock list, or null when it cannot be read or a newer build wrote it. */
  function readUnlocks() {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(UNLOCKS_KEY);
    } catch {
      return null;
    }
    const fresh = { version: VERSION, unlocks: [] };
    if (raw === null || raw === undefined) return fresh;
    let list;
    try {
      list = JSON.parse(raw);
    } catch {
      return fresh;
    }
    if (isRecord(list) && list.version === VERSION && Array.isArray(list.unlocks)) return list;
    // (a newer build's list is left alone; anything else is corrupt and starts again)
    return isRecord(list) && Number.isSafeInteger(list.version) && list.version > VERSION ? null : fresh;
  }

  /** Appends the unlock of each claimed reward that the list does not hold yet. Never removes a record. */
  function appendUnlocks(claimed) {
    const list = readUnlocks();
    if (!list) return;
    const onList = (unlock) => list.unlocks.some((record) => sameUnlock(record, unlock));
    const missing = rewards
      .filter((reward) => claimed.includes(reward.day) && !onList(reward.unlock))
      .map((reward) => ({ ...reward.unlock, source: 'streak' }));
    if (!missing.length) return;
    try {
      storage.setItem(UNLOCKS_KEY, JSON.stringify({ ...list, unlocks: [...list.unlocks, ...missing] }));
    } catch {
      // The streak store still knows the reward: the next day that counts tries again.
    }
  }

  /** Today and the store to work on. A valid serverDay is the truth; without one the device clock is used. */
  function open(serverDay) {
    if (isDayKey(serverDay)) return { day: serverDay, store: trimToDay(read(), serverDay) };
    return { day: dayKey(now()), store: read() };
  }

  /**
   * Books one finished daily shift. `total` is the shift's score (a number that is not finite counts
   * as 0); `rank` is the player's place that day, when known; `serverDay` is the day key a server
   * gave, when there is one.
   * Returns { day, counted, clockBack, streak, longest, todayBest, bonusCents, reward }:
   * `counted` is true for the first finish of the day; `clockBack` is true when the device clock is
   * on a day before the last played day (nothing is booked); `bonusCents` is the money of a reward
   * reached with this finish, else 0; `reward` is { day, bonusCents, unlock } or null.
   */
  function finish(result) {
    const { total, rank, serverDay } = result ?? {};
    const { day, store } = open(serverDay);
    const last = lastDay(store);
    if (last !== null && day < last) {
      const { streak, longest } = store;
      const todayBest = store.days[day]?.best ?? null;
      return { day, counted: false, clockBack: true, streak, longest, todayBest, bonusCents: 0, reward: null };
    }
    const score = Number.isFinite(total) ? total : 0;
    const before = store.days[day];
    const counted = !before;
    const entry = { total: score, best: before ? Math.max(before.best, score) : score };
    const place = isRank(rank) ? rank : before?.rank; // (the latest known rank of the day)
    if (place !== undefined) entry.rank = place;
    const streak = !counted ? store.streak : last !== null && daysBetween(last, day) === 1 ? store.streak + 1 : 1;

    let reward = null;
    let claimed = store.rewards;
    if (counted) {
      const due = rewards.find((candidate) => candidate.day === streak);
      // (a reward is given once: not again after reset() or a corrupt store, while its unlock is on the list)
      const owned = due && (readUnlocks()?.unlocks ?? []).some((record) => sameUnlock(record, due.unlock));
      if (due && !claimed.includes(due.day)) {
        claimed = [...claimed, due.day];
        if (!owned) reward = { day: due.day, bonusCents: due.bonusCents, unlock: { ...due.unlock, source: 'streak' } };
      }
    }
    const longest = Math.max(store.longest, streak);
    write({ version: VERSION, streak, longest, days: newestDays({ ...store.days, [day]: entry }), rewards: claimed });
    if (counted && claimed.length) appendUnlocks(claimed);
    const bonusCents = reward ? reward.bonusCents : 0;
    return { day, counted, clockBack: false, streak, longest, todayBest: entry.best, bonusCents, reward };
  }

  /**
   * { day, streak, longest, todayBest, history }: `todayBest` is null until today is played;
   * `history` has one row for each of the last 30 days, oldest first, today last:
   * { day, played, total, best, rank }, with null for what is not known.
   */
  function state(options) {
    const { day, store } = open(options?.serverDay);
    const history = [];
    for (let back = HISTORY_SHOWN - 1; back >= 0; back--) {
      const at = addDays(day, -back);
      const entry = store.days[at];
      const { total = null, best = null, rank = null } = entry ?? {};
      history.push({ day: at, played: Boolean(entry), total, best, rank });
    }
    const todayBest = store.days[day]?.best ?? null;
    return { day, streak: streakOn(store, day), longest: store.longest, todayBest, history };
  }

  /** Empties the streak store: days, streak, longest and claimed rewards. The unlock list is not touched. */
  function reset() {
    write(emptyStore());
  }

  return { finish, state, reset };
}
