// The driver name and the menu's settings, saved online with the player's leaderboard record (owner, 2026-12-28: "it shouldn't
// be saved to this device. It should save to a database"; issue 724). The board is the game's own Cloudflare service, so no new
// account or service: GET and PUT /players/me/settings keep one small JSON object per player (server/leaderboard/app.mjs).
//
// What goes up is a copy of a few local storage entries, by key (SYNC_KEYS). Local storage stays the working copy, so the game
// reads its settings as before and nothing waits on the network. A page that loads with none of them (a new browser, a cleared one)
// takes the board's; a later save on another device wins over an older one here.
// No DOM: storage, the board client and the clock are passed in, so the specs run in node.

/** The entries kept online: the driver name, the trainer's settings (FTP, weight, gear, hills, units, paint), the picture
 *  quality, the radio and voice mix, and captions. Progress, money and best times are not settings and stay out. */
export const SYNC_KEYS = Object.freeze(['fog-city-name.v1', 'fogcity.trainer.v1', 'fogcity.quality', 'fog-city-mixer.v1', 'fogcity.captions']);
/** When this browser last sent or took the board's copy. */
export const STAMP_KEY = 'fogcity.settings-sync.v1';
/** The board keeps at most this much (app.mjs SETTINGS_MAX): an entry that would pass it is left out. */
export const MAX_CHARS = 3600;
/** Wait this long after a change before saving, so a run of changes is one save. */
export const SAVE_AFTER_MS = 3000;

const get = (storage, key) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
const set = (storage, key, value) => { try { storage?.setItem(key, value); } catch { /* storage is optional */ } };

/** The entries as the board keeps them: { v: 1, keys: { key: text } }, only those present, within MAX_CHARS. */
export function snapshot(storage, keys = SYNC_KEYS) {
  const out = { v: 1, keys: {} };
  let size = 20;
  for (const key of keys) {
    const text = get(storage, key);
    if (text === null) continue;
    if (size + key.length + text.length + 8 > MAX_CHARS) continue;
    out.keys[key] = text;
    size += key.length + text.length + 8;
  }
  return out;
}

/**
 * What to do with the board's copy when the page loads. local: snapshot(); stamp: this browser's last sync time (ms) or 0;
 * remote: { settings, at } from the board, or null. Returns { take: { key: text } } to write here, and send: true when this
 * browser's copy should go up instead.
 */
export function reconcile(local, stamp, remote) {
  const theirs = remote?.settings?.v === 1 && remote.settings.keys && typeof remote.settings.keys === 'object' ? remote.settings.keys : null;
  const mine = local.keys;
  if (!theirs) return { take: {}, send: Object.keys(mine).length > 0 };
  const take = {};
  const newer = Number(remote.at) > Number(stamp || 0);
  for (const [key, text] of Object.entries(theirs)) {
    if (!SYNC_KEYS.includes(key) || typeof text !== 'string') continue;
    // (an entry this browser does not have comes down; one it has comes down only when the board's copy is newer than the last
    //  time this browser sent or took it)
    if (!(key in mine) || (newer && mine[key] !== text)) take[key] = text;
  }
  const missingThere = Object.keys(mine).some((k) => !(k in theirs));
  return { take, send: !newer && (missingThere || Object.keys(mine).some((k) => theirs[k] !== undefined && theirs[k] !== mine[k])) };
}

/**
 * The keeper. client: the leaderboard client (profile/api.mjs) or null; storage: localStorage; now(): ms. Call start() once,
 * then poll() now and then (index.js: every 5 s, never in a frame). onTaken(keys) hears which entries came from the board.
 */
export function createSettingsSync({ client = null, storage = null, now = () => Date.now(), onTaken = () => {} } = {}) {
  let sent = null, changedAt = null, busy = false, started = false;
  const text = () => JSON.stringify(snapshot(storage));
  const state = { last: null };
  async function send() {
    if (!client?.joined || busy) return { none: true };
    busy = true;
    try {
      const body = snapshot(storage), json = JSON.stringify(body);
      const r = await client.saveSettings(body);
      if (r?.ok) { sent = json; set(storage, STAMP_KEY, String(r.data?.at ?? now())); state.last = { ok: true, at: r.data?.at ?? now() }; }
      else state.last = { ok: false, offline: Boolean(r?.offline), message: r?.message ?? null };
      return r;
    } finally { busy = false; }
  }
  return {
    state,
    /** Takes the board's copy where this browser has none or an older one, then sends this browser's when the board's is older. */
    async start() {
      if (started) return { started: true };
      started = true;
      if (!client?.joined) { sent = text(); return { none: true }; }
      const remote = await client.settings();
      if (!remote?.ok) { sent = text(); return remote ?? { none: true }; }
      const local = snapshot(storage);
      const plan = reconcile(local, Number(get(storage, STAMP_KEY)) || 0, remote.data);
      for (const [key, value] of Object.entries(plan.take)) set(storage, key, value);
      if (Object.keys(plan.take).length) { set(storage, STAMP_KEY, String(remote.data.at)); onTaken(Object.keys(plan.take)); }
      sent = text();
      if (plan.send) { sent = null; await send(); }
      return { ok: true, took: Object.keys(plan.take), sent: plan.send };
    },
    /** Looks for a change since the last save and saves SAVE_AFTER_MS after the last one. */
    async poll() {
      const t = now(), json = text();
      if (!client?.joined) { sent = json; return null; } // (no player on the board: nothing to keep online)
      if (json === sent) { changedAt = null; return null; }
      changedAt ??= t;
      if (t - changedAt < SAVE_AFTER_MS) return null;
      changedAt = null;
      return send();
    },
    /** Saves now (the quit step, a name save). */
    flush: () => send(),
  };
}
