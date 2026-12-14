// Drivers this player chose to hide (the "block" Apple asks for in games where players see each
// other's names: App Store Review Guideline 1.2). A hidden driver's name is shown nowhere in the game
// (the tag over their car, the room's list, race cards, the maps, the fastest-times lists, ghosts), and
// what they do is not told (joined, left, honked). The list stays on this device: the servers never
// learn whom a player hid. No DOM: storage is localStorage when the page has one.
const KEY = 'fogcity.hidden.v1';
const MAX = 200;
/** A name is kept and matched by its first this many characters (the servers allow 24 at most). */
const NAME_MAX = 40;
/** What the game shows in place of a hidden driver's name. */
export const HIDDEN_NAME = 'Hidden driver';

let storage; // (undefined until first used: localStorage, or what useHiddenStorage was given)
let entries = null; // [{ pid, name, key, at }]
const listeners = new Set();

/** The key a name is matched by: case and separators do not count (the leaderboard's own rule, names.mjs). */
export const nameKey = (name) => String(name ?? '').toLowerCase().replace(/[_-]/g, '');

function store() {
  if (storage === undefined) { try { storage = globalThis.localStorage ?? null; } catch { storage = null; } }
  return storage;
}
const valid = (e) => e && typeof e === 'object' && (typeof e.pid === 'string' || typeof e.key === 'string') && typeof e.name === 'string';
function load() {
  if (entries) return entries;
  try {
    const kept = JSON.parse(store()?.getItem(KEY) ?? '[]');
    entries = Array.isArray(kept) ? kept.filter(valid).slice(0, MAX) : [];
  } catch { entries = []; }
  return entries;
}
function save() {
  try { store()?.setItem(KEY, JSON.stringify(entries)); } catch { /* private mode: the list lasts this page */ }
  for (const fn of listeners) { try { fn(); } catch (error) { console.warn('hidden drivers:', error); } }
}
/**
 * Whether entry `e` is the driver `d`. A driver met in multiplayer carries a pid (the account's public id,
 * the same in every room, whatever the name): two pids decide. Without one on either side (a name on a
 * fastest-times list, where names are unique), the name decides.
 */
const same = (e, d) => (e.pid && d.pid ? e.pid === d.pid : Boolean(d.key) && e.key === d.key);
const cut = (name) => String(name ?? '').slice(0, NAME_MAX);
const driver = (d) => ({ pid: typeof d?.pid === 'string' && d.pid ? d.pid : null, key: nameKey(cut(d?.name)) });

/** Tests, and a page that keeps the list elsewhere: where the list is kept (what was read is dropped). */
export function useHiddenStorage(s) { storage = s; entries = null; }

/** Whether this player hid `d` ({ pid?, name }). */
export function isHidden(d) {
  const who = driver(d);
  if (!who.pid && !who.key) return false;
  return load().some((e) => same(e, who));
}
/** The name to show for `d`: theirs, or HIDDEN_NAME. */
export const shownName = (d) => (isHidden(d) ? HIDDEN_NAME : String(d?.name ?? ''));

/** Hide a driver ({ pid?, name }). True when the list changed. */
export function hideDriver(d) {
  const who = driver(d);
  if (!who.pid && !who.key) return false;
  const known = load().filter((e) => same(e, who));
  if (known.length) {
    // (hidden by name from a fastest-times list, met now with a pid: the pid keeps them hidden under a new name)
    const named = who.pid && !known.some((e) => e.pid) ? known[0] : null;
    if (!named) return false;
    entries = entries.map((e) => (e === named ? { ...e, pid: who.pid } : e));
    save();
    return true;
  }
  entries = [{ pid: who.pid, name: cut(d.name), key: who.key, at: Date.now() }, ...entries].slice(0, MAX);
  save();
  return true;
}
/** Show a hidden driver again ({ pid?, name }, as hiddenDrivers() lists them or as met). */
export function showDriver(d) {
  const who = driver(d), before = load().length;
  entries = entries.filter((e) => !same(e, who));
  if (entries.length === before) return false;
  save();
  return true;
}
/** Everyone this player hid, the latest first: [{ pid, name, at }]. */
export const hiddenDrivers = () => load().map(({ pid, name, at }) => ({ pid, name, at }));
/** Call `fn` whenever the list changes. Returns the function that stops it. */
export function onHiddenChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
