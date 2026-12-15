// S3, the streak and the daily record on this device (localStorage key fog-city-daily.v1).
// A day counts when the player finishes the daily shift at least once on that San Francisco day.
// Consecutive days raise the streak; a missed day sets it to 0; two finishes on one day count once.
// A device clock that moves back adds no day. With the board online, the server's day is the truth
// (the caller passes the server's day). Corrupt data resets safely. Pure: no DOM, no clock.
import { addDays, isDay } from './daily.mjs';

export const DAILY_KEY = 'fog-city-daily.v1';
export const UNLOCKS_KEY = 'fog-city-unlocks.v1';
/**
 * The streak rewards (owner decision 3: sizes to confirm): a money bonus now and an unlock record for S5.
 * Each unlock id is a progress catalog id (waterfront/progress/catalog.mjs): the progress store drops a
 * record with an id that the catalog does not have.
 */
export const REWARDS = Object.freeze([
  Object.freeze({ days: 3, cents: 10_000, unlock: Object.freeze({ kind: 'paint', id: 'fog-grey' }), name: 'Fog grey paint' }),
  Object.freeze({ days: 7, cents: 25_000, unlock: Object.freeze({ kind: 'horn', id: 'foghorn' }), name: 'Foghorn horn' }),
  Object.freeze({ days: 14, cents: 50_000, unlock: Object.freeze({ kind: 'paint', id: 'international-orange' }), name: 'International orange paint' }),
  Object.freeze({ days: 30, cents: 100_000, unlock: Object.freeze({ kind: 'horn', id: 'cable-bell' }), name: 'Cable car bell horn' }),
]);
const HISTORY_DAYS = 60;

export const freshDaily = () => ({ version: 1, days: {}, lastDay: null, streak: 0, longest: 0, streakFrom: null, claimed: [], paid: [], attempts: {} });

/** The record from stored text; anything malformed is a fresh record (the game never stops on it). */
export function parseDaily(text) {
  try {
    const d = JSON.parse(text ?? 'null');
    if (!d || typeof d !== 'object' || d.version !== 1 || typeof d.days !== 'object' || Array.isArray(d.days)) return freshDaily();
    const out = freshDaily();
    for (const [day, v] of Object.entries(d.days)) if (isDay(day) && v && Number.isSafeInteger(v.best) && v.best >= 0)
      out.days[day] = { best: v.best, finishes: Number.isSafeInteger(v.finishes) ? v.finishes : 1, rank: Number.isSafeInteger(v.rank) ? v.rank : null, players: Number.isSafeInteger(v.players) ? v.players : null };
    out.lastDay = isDay(d.lastDay) ? d.lastDay : null;
    out.streak = Number.isSafeInteger(d.streak) && d.streak >= 0 ? d.streak : 0;
    out.longest = Math.max(out.streak, Number.isSafeInteger(d.longest) ? d.longest : 0);
    out.streakFrom = isDay(d.streakFrom) ? d.streakFrom : null;
    out.claimed = Array.isArray(d.claimed) ? d.claimed.filter((x) => typeof x === 'string').slice(-50) : [];
    out.paid = Array.isArray(d.paid) ? d.paid.filter((x) => typeof x === 'string').slice(-50) : [];
    out.attempts = d.attempts && typeof d.attempts === 'object' ? Object.fromEntries(Object.entries(d.attempts).filter(([k, v]) => isDay(k) && Number.isSafeInteger(v)).slice(-5)) : {};
    if (!out.lastDay) out.streak = 0;
    return out;
  } catch { return freshDaily(); }
}

/** The streak as of `today`: the stored streak if the last finish was today or yesterday, else 0 (a missed day). */
export function streakOn(d, today) {
  if (!d.lastDay || !isDay(today)) return 0;
  if (d.lastDay === today || addDays(d.lastDay, 1) === today) return d.streak;
  return 0;
}

/** The next attempt number for `day` (an attempt id for the wallet: one id per day and attempt). */
export function nextAttempt(d, day) {
  const n = (d.attempts[day] ?? 0) + 1;
  return { daily: { ...d, attempts: { ...Object.fromEntries(Object.entries(d.attempts).filter(([k]) => k >= addDays(day, -3))), [day]: n } }, attempt: n };
}

/**
 * A finished daily shift on `day` (the server's day when online, else the device's) with `total`
 * cents. Returns { daily, best, isBest, counted (a new day for the streak), streak, rewards }.
 * rewards: the REWARDS the streak reached now, each once per run of the streak.
 */
export function recordFinish(d0, day, total, { rank = null, players = null } = {}) {
  const d = { ...d0, days: { ...d0.days } };
  // (a clock moved back: the finish counts on the last day, it adds no day)
  if (d.lastDay && day < d.lastDay) day = d.lastDay;
  const before = d.days[day];
  const isBest = !before || total > before.best;
  d.days[day] = { best: isBest ? total : before.best, finishes: (before?.finishes ?? 0) + 1,
    rank: rank ?? before?.rank ?? null, players: players ?? before?.players ?? null };
  let counted = false;
  if (d.lastDay !== day) {
    counted = true;
    const continues = d.lastDay && addDays(d.lastDay, 1) === day;
    d.streak = continues ? d.streak + 1 : 1;
    if (!continues) d.streakFrom = day;
    d.lastDay = day;
    d.longest = Math.max(d.longest, d.streak);
  }
  const rewards = [];
  for (const r of REWARDS) {
    const key = r.days + '@' + d.streakFrom;
    if (d.streak >= r.days && !d.claimed.includes(key)) { rewards.push(r); d.claimed = [...d.claimed, key]; }
  }
  // (keep the last 60 days)
  const keep = Object.keys(d.days).sort().slice(-HISTORY_DAYS);
  d.days = Object.fromEntries(keep.map((k) => [k, d.days[k]]));
  return { daily: d, best: d.days[day].best, isBest, counted, streak: d.streak, rewards, day };
}

/** The board's rank for a day, when it answers after the finish. */
export function setRank(d, day, rank, players) {
  if (!d.days[day]) return d;
  return { ...d, days: { ...d.days, [day]: { ...d.days[day], rank, players } } };
}

/** The last `n` days up to `today`: [{ day, played, best, rank }], oldest first. */
export function historyRow(d, today, n = 30) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = addDays(today, -i), v = d.days[day];
    out.push({ day, played: Boolean(v), best: v?.best ?? null, rank: v?.rank ?? null });
  }
  return out;
}

/** Merges the board's history (GET /players/me/history: [{ day, best, rank }]) into the local record: the higher best wins. */
export function mergeServerHistory(d, rows = []) {
  const days = { ...d.days };
  for (const r of rows) {
    if (!isDay(r.day) || !Number.isSafeInteger(r.best)) continue;
    const v = days[r.day];
    days[r.day] = { best: Math.max(v?.best ?? 0, r.best), finishes: v?.finishes ?? 1, rank: r.rank ?? v?.rank ?? null, players: r.players ?? v?.players ?? null };
  }
  return { ...d, days };
}

/** The unlock list (an append-only list with a version field) with one more record. Corrupt text starts a new list. */
export function appendUnlock(text, record) {
  let list = { version: 1, unlocks: [] };
  try {
    const d = JSON.parse(text ?? 'null');
    if (d && d.version === 1 && Array.isArray(d.unlocks)) list = { version: 1, unlocks: d.unlocks };
  } catch { /* a fresh list */ }
  if (list.unlocks.some((u) => u.kind === record.kind && u.id === record.id)) return list;
  return { version: 1, unlocks: [...list.unlocks, record] };
}
