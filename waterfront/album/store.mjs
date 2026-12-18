// The postcard album's local store: which postcards the player has collected (a small record in
// localStorage) and the photos themselves (blobs in IndexedDB, or in memory when IndexedDB is not there).
// No server. Tested by album.spec-node.mjs with a fake storage and a memory blob store.
import postcards from '../menu-postcards/postcards.json' with { type: 'json' };
import { albumPages, progress } from './rules.mjs';

export const STORE_KEY = 'fogcity.album.v1';
export const ROLL_MAX = 12; // photos kept on the "My photos" page (postcard photos are always kept)
const legacyPages = albumPages(postcards.views);

function empty() { return { v: 1, found: {}, roll: [] }; }

/** Read a saved record; a damaged one gives an empty album (never throws). */
export function parseRecord(text) {
  try {
    const r = JSON.parse(text ?? 'null');
    if (!r || r.v !== 1 || typeof r.found !== 'object' || Array.isArray(r.found)) return empty();
    const found = {};
    for (const [id, e] of Object.entries(r.found)) if (e && typeof e.at === 'string') found[id] = e;
    const roll = Array.isArray(r.roll) ? r.roll.filter(p => p && typeof p.key === 'string').slice(-ROLL_MAX) : [];
    const bonuses = new Set(Array.isArray(r.bonuses) ? r.bonuses.filter(id => typeof id === 'string') : []);
    // Old versions paid every full page, including its aerial frames. A new
    // photo record can be complete before the separate bonus write succeeds.
    if (r.separateClaims !== true) {
      for (const page of progress(legacyPages, found).pages) if (page.done) bonuses.add(page.id);
    }
    return { v: 1, found, roll, bonuses: [...bonuses], separateClaims: true };
  } catch { return empty(); }
}

/** A blob store in memory (the fallback, and the specs' store). */
export function memoryBlobs() {
  const m = new Map();
  return { kind: 'memory', put: async (k, b) => { m.set(k, b); }, get: async (k) => m.get(k) ?? null, del: async (k) => { m.delete(k); }, keys: async () => [...m.keys()] };
}

/** A blob store in IndexedDB (database fogcity-album, store photos). Resolves to null without IndexedDB. */
export function indexedBlobs(idb = globalThis.indexedDB) {
  if (!idb) return Promise.resolve(null);
  return new Promise((resolve) => {
    let req;
    try { req = idb.open('fogcity-album', 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => req.result.createObjectStore('photos');
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      const run = (mode, fn) => new Promise((ok, fail) => {
        const tx = db.transaction('photos', mode), r = fn(tx.objectStore('photos'));
        tx.oncomplete = () => ok(r?.result ?? null);
        tx.onerror = tx.onabort = () => fail(tx.error);
      });
      resolve({
        kind: 'indexeddb',
        put: (k, b) => run('readwrite', s => s.put(b, k)),
        get: (k) => run('readonly', s => s.get(k)),
        del: (k) => run('readwrite', s => s.delete(k)),
        keys: () => run('readonly', s => s.getAllKeys()),
      });
    };
  });
}

/**
 * The album store. storage: a localStorage-like object (or null); blobs: a blob store (or a promise of one).
 * now: () => Date for the date on each photo.
 */
export function createAlbumStore({ storage = null, blobs = memoryBlobs(), now = () => new Date() } = {}) {
  let record = empty(), persistent = Boolean(storage);
  let blobStore = memoryBlobs();
  const ready = Promise.resolve(blobs).then(b => { if (b) blobStore = b; }).catch(() => {});
  if (persistent) { try { record = parseRecord(storage.getItem(STORE_KEY)); } catch { persistent = false; } }
  // Keep legacy v1 claims. A failed photo save later in the session must not
  // turn a restored album into one eligible for in-memory bonuses.
  const claimStorage = persistent ? storage : null;
  const legacy = new Set(record.bonuses);
  const claimed = new Set();
  const bonusKey = id => STORE_KEY + '.bonus.' + id;
  function bonusStatus(id) {
    if (legacy.has(id) || claimed.has(id)) return true;
    try { return claimStorage?.getItem(bonusKey(id)) === '1'; }
    catch { return null; } // Unknown. Neither pay again nor report a successful booking.
  }
  function save() {
    if (!persistent) return;
    try {
      // Carry forward legacy credits even if this tab predates their migration.
      // No separate write is required to retain them across a photo reset.
      const current = parseRecord(storage.getItem(STORE_KEY));
      for (const id of current.bonuses ?? []) legacy.add(id);
      storage.setItem(STORE_KEY, JSON.stringify({ ...record, bonuses: [...legacy], separateClaims: true }));
    } catch { persistent = false; }
  }
  let seq = 0;
  /**
   * Keep one photo: it goes on the roll, and it fills the frame of each postcard in `collects` that is
   * still empty (a postcard keeps its first photo; `replace` puts the new one in its frame).
   * meta: { weather, w, h, filter }. Returns { key, newly: [ids collected for the first time] }.
   */
  async function addPhoto(blob, meta = {}, collects = [], { replace = false } = {}) {
    await ready;
    const at = now().toISOString();
    const key = 'shot:' + at + ':' + (seq++);
    try { await blobStore.put(key, blob); } catch { blobStore = memoryBlobs(); await blobStore.put(key, blob); }
    const entry = { key, at, weather: meta.weather ?? null, w: meta.w ?? null, h: meta.h ?? null, filter: meta.filter ?? null };
    record.roll.push({ ...entry, postcards: collects });
    const newly = [];
    for (const id of collects) {
      if (!record.found[id]) newly.push(id);
      if (!record.found[id] || replace) record.found[id] = { ...entry, first: record.found[id]?.first ?? at };
    }
    await prune();
    save();
    return { key, newly };
  }
  /** Drop the oldest roll photos past ROLL_MAX; a photo still in a postcard frame keeps its blob. */
  async function prune() {
    while (record.roll.length > ROLL_MAX) {
      const old = record.roll.shift();
      const used = Object.values(record.found).some(e => e.key === old.key) || record.roll.some(p => p.key === old.key);
      if (!used) { try { await blobStore.del(old.key); } catch { /* a missing blob changes nothing */ } }
    }
  }
  return {
    ready,
    addPhoto,
    photo: async (key) => { await ready; try { return await blobStore.get(key); } catch { return null; } },
    found: () => ({ ...record.found }),
    has: (id) => Object.hasOwn(record.found, id),
    roll: () => record.roll.slice(),
    persistent: () => persistent,
    blobKind: () => blobStore.kind,
    hasPageBonus: id => bonusStatus(id) === true,
    // One permanent key per page. A stale photo roll, reset or different page
    // in another tab can never overwrite it when the wallet forgets old IDs.
    claimPage(id) {
      if (bonusStatus(id) !== false) return false;
      if (claimStorage) {
        const key = bonusKey(id);
        try {
          claimStorage.setItem(key, '1');
          if (claimStorage.getItem(key) !== '1') return false;
        } catch {
          // A later photo or reload can retry without announcing a payout.
          return false;
        }
      }
      claimed.add(id);
      return true;
    },
    /** Remove the photos, keeping bonuses already paid. */
    async clear() {
      await ready;
      for (const k of await blobStore.keys().catch(() => [])) await blobStore.del(k).catch(() => {});
      record = empty();
      save();
    },
  };
}
