// One switch for every spoken line in the game (owner, 2026-12-28: a switch to turn off the voice; issue 700): Dax and the race's
// lines, the story's voices, the Bay FM host, the robot calls, street shouts and overheard talk. Music, the engine, effects and the
// radio's songs are not voices and stay as they are. With the voices off a line that carries information shows as its caption
// (the players return false, and their callers then write the words). The choice is remembered on this device.
// No DOM: storage is passed in for the specs.
export const VOICES_KEY = 'fogcity.voices.v1';

const listeners = new Set();
let cached = null;
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** Are the game's voices on? On unless the player turned them off. */
export function voicesOn(storage = store()) {
  if (cached !== null && storage === store()) return cached;
  let on = true;
  try { on = storage?.getItem(VOICES_KEY) !== 'off'; } catch { on = true; }
  if (storage === store()) cached = on;
  return on;
}

/** Turns the voices on or off, remembers it, and tells whoever listens (a line on air stops at once). */
export function setVoicesOn(on, storage = store()) {
  const value = Boolean(on);
  try { storage?.setItem(VOICES_KEY, value ? 'on' : 'off'); } catch { /* storage is optional: it lasts this page */ }
  if (storage === store()) cached = value;
  for (const fn of listeners) { try { fn(value); } catch { /* a listener's error is its own */ } }
  return value;
}

/** Called with true or false on each change. Returns an unsubscribe function. */
export function onVoicesChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** The switch's label. */
export const voicesLabel = (on) => (on ? 'Voices on' : 'Voices off');

/** Tests: forget the cached value. */
export function resetVoicesCache() { cached = null; }
