// The player's driver name (owner, 2026-12-01: "put their name in at the end if they do the race").
// One name for the whole game: the opening race's local board (waterfront/sticky), and, with ?board=1,
// the shared leaderboard client (waterfront/profile). The name is kept on this device; the card asks
// once, after the first race, prefilled with the automatic name (one tap keeps it).
// No DOM here: storage, the sticky store and the profile client are passed in, so the specs run in node.
import { BOARD_KEY, cleanName, onlineName } from '../sticky/board.mjs';
import { STORE_KEY } from '../sticky/store.mjs';

export const NAME_KEY = 'fog-city-name.v1';
const read = (storage, key, fallback) => { try { return JSON.parse(storage?.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; } };
const write = (storage, key, value) => { try { storage?.setItem(key, JSON.stringify(value)); } catch { /* storage is optional */ } };

/** Local board rows with the old name (this player's) take the new name. Returns how many changed. */
export function renameLocalRows(storage, from, to) {
  const all = read(storage, BOARD_KEY, {});
  let n = 0;
  for (const rows of Object.values(all)) for (const row of Array.isArray(rows) ? rows : []) if (row?.you && row.name === from) { row.name = to; n++; }
  if (n) write(storage, BOARD_KEY, all);
  return n;
}

/**
 * The name keeper. storage: localStorage or null; profile: globalThis.__fogProfile or null (its client
 * renames on the shared board); setLocal(name): the sticky store's setName, when the store is in hand.
 */
export function createNameKeeper({ storage = null, profile = null, setLocal = null } = {}) {
  let mem = {}; // (private mode: the name lasts this page)
  let board = null; // (the leaderboard client main.js hands over: useClient)
  const own = () => ({ ...mem, ...read(storage, NAME_KEY, {}) });
  const listeners = new Set();
  const keeper = {
    /** The name to show: the one the player chose, else the shared board's, else the sticky store's. */
    get() {
      return cleanName(own().name) ?? cleanName(profile?.name?.()) ?? cleanName(read(storage, STORE_KEY, {})?.name) ?? null;
    },
    /** true once the player kept or typed a name. */
    asked: () => Boolean(own().asked),
    /** Ask on this result card? Only the first time. */
    shouldAsk() { return !keeper.asked(); },
    /** Keep the shown name as it is (one tap). */
    keep(name = keeper.get()) { return keeper.set(name ?? ''); },
    /**
     * Save a name. Returns { ok, name, note }: ok false with a note when the text is not a name.
     * The shared board rename is waited for; when it fails the name is still kept on this device.
     */
    async set(text) {
      const name = cleanName(text);
      if (!name) return { ok: false, name: keeper.get(), note: 'Use 3 to 20 letters, numbers, spaces, dots or dashes.' };
      const before = keeper.get();
      mem = { name, asked: true, at: Date.now() };
      write(storage, NAME_KEY, mem);
      try { setLocal?.(name); } catch { /* the sticky store is optional */ }
      if (before && before !== name) renameLocalRows(storage, before, name);
      let note = 'Saved on this device.';
      const client = board ?? profile?.client;
      const online = onlineName(name) ?? name; // (the board's letters: no spaces)
      if (client && !client.off && client.name !== online) {
        try {
          // (a name the player saves is their name on the board: the board's player is made for it, issue 724)
          if (!client.name && client.ensurePlayer) { const made = await client.ensurePlayer(); if (made?.offline || made?.off) throw Error('offline'); }
          const r = client.name === online ? { ok: true } : await client.rename(online);
          note = r?.ok ? 'Saved on the leaderboard.' : r?.offline ? 'Board offline. Saved on this device.' : (r?.message ?? note);
        } catch { note = 'Board offline. Saved on this device.'; }
      } else if (client && !client.off) note = 'Saved on the leaderboard.';
      for (const fn of listeners) { try { fn(name); } catch { /* a listener's error is its own */ } }
      return { ok: true, name, note };
    },
    /** The leaderboard client (profile/index.js), so a saved name is saved online. */
    useClient(client) { board = client ?? null; },
    /** Called with the new name after each save. Returns an unsubscribe function. */
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return keeper;
}

/** The one keeper for the page (made on first use). */
export function nameKeeper() {
  if (!globalThis.__fogName) {
    let storage = null;
    try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
    // (the profile client may attach after this: read it each time)
    const profile = { name: () => globalThis.__fogProfile?.name?.(), get client() { return globalThis.__fogProfile?.client ?? null; } };
    globalThis.__fogName = createNameKeeper({ storage, profile });
  }
  return globalThis.__fogName;
}
