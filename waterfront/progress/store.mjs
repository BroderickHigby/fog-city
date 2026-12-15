// Progress S5: the progress store (pure; the storage is passed in). What the player owns (paints,
// horns, upgrades, cars), what is chosen, the story of each rival, and the switches the owner
// decides. localStorage key `fog-city-progress.v1`. The wallet stays in the taximeter: this store
// never holds a balance. No three.js, no DOM, no clock.
//  - Load checks every field. Unknown ids are dropped. Corrupt data gives the clean default and one
//    console warning. A save that fails (private mode) keeps the game playable in memory.
//  - grant(kind, id, source) is the one door for every source (the shop, a rival, a streak, the
//    album) and is idempotent. On load the records of `fog-city-unlocks.v1` are merged in.
import { KINDS, STOCK, itemOf } from './catalog.mjs';
import { RIVAL_IDS } from './rivals-story.mjs';

export const KEY = 'fog-city-progress.v1';
export const UNLOCKS_KEY = 'fog-city-unlocks.v1';
export const VERSION = 1;
/**
 * The owner's switches (CHANGE.md lists them), built with these defaults:
 *  - closedInDebt: 'all' (in debt nothing can be bought) | 'upgrades' (only upgrades are closed);
 *  - upgradesOnBoard: false (a board run races the stock car) | true (upgrades count on the board too).
 */
export const DEFAULT_SETTINGS = Object.freeze({ closedInDebt: 'all', upgradesOnBoard: false });
const SETTING_VALUES = Object.freeze({ closedInDebt: ['all', 'upgrades'], upgradesOnBoard: [false, true] });

export function defaultRival() { return { beats: 0, step: 0, rematch: null, tries: 0 }; }
/** The clean default: the stock items owned and chosen, every rival at the start of the story. */
export function defaultProgress() {
  return {
    version: VERSION,
    owned: Object.fromEntries(KINDS.map((k) => [k, [...STOCK[k]]])),
    chosen: { car: 'taxi', paint: 'taxi-yellow', horn: 'stock' },
    rivals: Object.fromEntries(RIVAL_IDS.map((id) => [id, defaultRival()])),
    grants: {},
    pending: [],
    races: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

/** Old saves to this version. v0 (a draft shape: `paints`, `horns` lists at the top) is the only older one. */
export function migrate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.version === VERSION) return raw;
  if (raw.version === 0 || raw.version === undefined) {
    return { ...raw, version: VERSION, owned: raw.owned ?? { paint: raw.paints ?? [], horn: raw.horns ?? [], upgrade: raw.upgrades ?? [], car: raw.cars ?? [] } };
  }
  return null; // (a newer save than this build knows: the default, and the old save is left untouched until a write)
}

const int = (v, lo, hi) => (Number.isSafeInteger(v) && v >= lo && v <= hi ? v : null);
/** A checked progress object from anything (a parsed save), or null when it cannot be read at all. */
export function validate(raw0) {
  const raw = migrate(raw0);
  if (!raw || typeof raw.owned !== 'object' || !raw.owned) return null;
  const out = defaultProgress();
  for (const k of KINDS) {
    const list = Array.isArray(raw.owned[k]) ? raw.owned[k] : [];
    for (const id of list) if (typeof id === 'string' && itemOf(k, id) && !out.owned[k].includes(id)) out.owned[k].push(id);
  }
  const ch = raw.chosen && typeof raw.chosen === 'object' ? raw.chosen : {};
  for (const [k, kind] of [['car', 'car'], ['paint', 'paint'], ['horn', 'horn']]) if (typeof ch[k] === 'string' && out.owned[kind].includes(ch[k])) out.chosen[k] = ch[k];
  const rv = raw.rivals && typeof raw.rivals === 'object' ? raw.rivals : {};
  for (const id of RIVAL_IDS) {
    const r = rv[id];
    if (!r || typeof r !== 'object') continue;
    out.rivals[id] = { beats: int(r.beats, 0, 1e6) ?? 0, step: int(r.step, 0, 3) ?? 0, rematch: r.rematch === 'won' ? 'won' : null, tries: int(r.tries, 0, 1e6) ?? 0 };
  }
  if (raw.grants && typeof raw.grants === 'object') {
    for (const [key, source] of Object.entries(raw.grants)) {
      const [kind, ...rest] = key.split(':'), id = rest.join(':');
      if (itemOf(kind, id) && out.owned[kind].includes(id) && typeof source === 'string') out.grants[key] = source.slice(0, 40);
    }
  }
  if (Array.isArray(raw.pending)) out.pending = raw.pending.filter((p) => p && typeof p.booking === 'string' && /^shop:/.test(p.booking) && itemOf(p.kind, p.id) && Number.isSafeInteger(p.price)).slice(-16);
  if (Array.isArray(raw.races)) out.races = raw.races.filter((r) => typeof r === 'string').slice(-32);
  const st = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  for (const [k, values] of Object.entries(SETTING_VALUES)) if (values.includes(st[k])) out.settings[k] = st[k];
  return out;
}

/**
 * The ids that the streak (waterfront/daily/streak.mjs) wrote before 2026-12-14. They are not catalog ids, so
 * the store dropped those records and a player who reached the streak did not get the item. Read as the item.
 */
export const LEGACY_UNLOCK_IDS = Object.freeze({ 'paint:streak-fog-grey': 'fog-grey', 'horn:streak-foghorn': 'foghorn',
  'paint:streak-bridge-orange': 'international-orange', 'horn:streak-cable-car-bell': 'cable-bell' });

/** The unlock records another build wrote (`fog-city-unlocks.v1`): [{ kind, id, source }], tolerant of its shape. */
export function readUnlocks(text) {
  let raw;
  try { raw = JSON.parse(text ?? 'null'); } catch { return []; }
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.unlocks) ? raw.unlocks : Array.isArray(raw?.list) ? raw.list : Array.isArray(raw?.items) ? raw.items : [];
  return list.filter((r) => r && typeof r.kind === 'string' && typeof r.id === 'string')
    .map((r) => (Object.hasOwn(LEGACY_UNLOCK_IDS, r.kind + ':' + r.id) ? { ...r, id: LEGACY_UNLOCK_IDS[r.kind + ':' + r.id] } : r))
    .filter((r) => itemOf(r.kind, r.id))
    .map((r) => ({ kind: r.kind, id: r.id, source: typeof r.source === 'string' ? r.source.slice(0, 40) : 'unlock' }));
}

/**
 * The store on `storage` (localStorage or null). `warn` gets the one warning a corrupt save gives.
 * Returns { get (a copy), grant, owns, choose, setSetting, reload, save, update(fn), available }.
 */
export function createProgressStore(storage, { warn = (...a) => console.warn(...a) } = {}) {
  let data = defaultProgress();
  let writable = Boolean(storage);
  let warned = false;
  function load() {
    data = defaultProgress();
    if (!storage) return;
    let text = null;
    try { text = storage.getItem(KEY); } catch { writable = false; return; }
    if (text !== null) {
      let parsed = null;
      try { parsed = JSON.parse(text); } catch { parsed = undefined; }
      const ok = parsed === undefined ? null : validate(parsed);
      if (ok) data = ok;
      else if (!warned) { warned = true; warn('[progress] the saved progress could not be read; starting clean'); }
    }
    let unlocks = null;
    try { unlocks = storage.getItem(UNLOCKS_KEY); } catch { unlocks = null; }
    for (const u of readUnlocks(unlocks)) grantIn(data, u.kind, u.id, u.source);
  }
  function save() {
    if (!writable) return false;
    try { storage.setItem(KEY, JSON.stringify(data)); return true; } catch { writable = false; return false; }
  }
  function grantIn(d, kind, id, source) {
    if (!itemOf(kind, id)) return false;
    const key = kind + ':' + id;
    if (d.owned[kind].includes(id)) { if (!d.grants[key] && !STOCK[kind].includes(id)) d.grants[key] = String(source).slice(0, 40); return false; }
    d.owned[kind].push(id);
    d.grants[key] = String(source ?? 'grant').slice(0, 40);
    return true;
  }
  load();
  // (a store that cannot write keeps its changes in memory: re-reading would drop them)
  const refresh = () => { if (writable) load(); };
  const copy = () => JSON.parse(JSON.stringify(data));
  return {
    get: copy,
    /** Re-read the save (another tab may have written it). */
    reload() { refresh(); return copy(); },
    save,
    /** Grant an item: true when it is new. Idempotent: a second grant changes nothing. Saved at once. */
    grant(kind, id, source = 'grant') {
      refresh();
      const added = grantIn(data, kind, id, source);
      if (added) save();
      return added;
    },
    owns: (kind, id) => data.owned[kind]?.includes(id) ?? false,
    /** Choose an owned car, paint or horn. */
    choose(kind, id) {
      if (!['car', 'paint', 'horn'].includes(kind) || !data.owned[kind].includes(id)) return false;
      refresh();
      if (!data.owned[kind].includes(id)) return false;
      data.chosen[kind] = id;
      save();
      return true;
    },
    setSetting(name, value) {
      if (!SETTING_VALUES[name]?.includes(value)) return false;
      refresh(); data.settings[name] = value; save(); return true;
    },
    /** A change of the saved data under `fn(data)` (a fresh copy is loaded first); saved after. */
    update(fn) { refresh(); const r = fn(data); validate(data) && save(); return r; },
    get available() { return writable; },
  };
}
