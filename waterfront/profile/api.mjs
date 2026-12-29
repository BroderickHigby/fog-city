// The leaderboard client: the player's identity on this device, the server calls, and the local
// fallback. Any network failure (no server, timeout, 5xx) marks the client offline and the caller
// gets { offline: true }; the game never waits on the board. No DOM here, so node tests run it.
const KEY = 'fogcity.board.v1';
const LOCAL_KEY = 'fogcity.board.local.v1';
const OFF_KEY = 'fogcity.board.off.v1'; // set by "Delete my online data": no new player is made until the player joins again
const GHOST_KEY = 'fogcity.ghost.v1'; // the runs kept for ghost races (waterfront/ghost/run.mjs): "Delete my online data" removes them too
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const DEFAULT_BOARD_URL = 'http://127.0.0.1:8788';
const FINISH_RETRIES = 3;
const JOIN_TO_REPORT = 'Join the leaderboard to send a report.';

/**
 * Where the board is: a <meta name="fog-city-board" content="https://..."> in the page (set when
 * hosting), else a ?boardUrl= on this machine (loopback only, so a shared link cannot send a
 * player's name or email elsewhere), else the local default.
 */
export function boardUrl(search = '', meta = null) {
  const clean = (raw, remote) => {
    try {
      const u = new URL(raw);
      const local = LOOPBACK.has(u.hostname);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
      if (!remote && !local) return null;
      return u.origin;
    } catch { return null; }
  };
  return (meta && clean(meta, true)) || clean(new URLSearchParams(search).get('boardUrl') ?? '', false) || DEFAULT_BOARD_URL;
}

/**
 * Whether this page uses the board, and which one. `?board=0` turns it off anywhere.
 * - A page on this machine (development, tests): only with `?board=1`, and only a local board,
 *   so a test run never writes to the public board.
 * - A hosted page: on when the page names its board in the meta tag.
 * `meta` is { url, email }: the tag's content and its data-email ("on" when the board sends mail).
 */
export function boardSetup(search = '', meta = null, hostname = '') {
  const params = new URLSearchParams(search);
  const want = params.get('board');
  if (want === '0') return { on: false, base: null, email: false };
  if (LOOPBACK.has(hostname) || hostname === '') {
    return { on: want === '1', base: boardUrl(search, null), email: true };
  }
  // QA/film hooks can alter race timing. Never send those runs to a hosted board.
  if (params.has('perf')) return { on: false, base: null, email: false };
  const base = boardUrl('', meta?.url ?? null);
  const named = base !== DEFAULT_BOARD_URL;
  return { on: named, base: named ? base : null, email: named && meta?.email === 'on' };
}

function readJson(storage, key, fallback) {
  try { return JSON.parse(storage?.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}
function writeJson(storage, key, value) {
  try { value === null ? storage?.removeItem(key) : storage?.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

/** The local record of bests by course, kept on this device whether or not the server answers. */
export function recordLocal(storage, courseId, ms) {
  const local = readJson(storage, LOCAL_KEY, { bests: {} });
  const before = local.bests[courseId] ?? null;
  const improved = before === null || ms < before;
  if (improved) local.bests[courseId] = ms;
  writeJson(storage, LOCAL_KEY, local);
  return { best: local.bests[courseId], improved };
}

export function localName(storage) {
  const local = readJson(storage, LOCAL_KEY, { bests: {} });
  if (!local.name) { local.name = 'FogRunner-' + String(Math.floor(Math.random() * 10000)).padStart(4, '0'); writeJson(storage, LOCAL_KEY, local); }
  return local.name;
}

/**
 * waits(): true while online play waits for the player to agree to the rules (inside the apps:
 * online-safety/rules.mjs needsRules). Until then the client makes no player and posts nothing, as after
 * "Delete my online data"; the lists stay readable.
 */
export function createBoardClient({ base = DEFAULT_BOARD_URL, storage = null, fetch = globalThis.fetch, timeoutMs = 8000, retryMs = 2000, waits = () => false } = {}) {
  let identity = readJson(storage, KEY, null);
  let online = null; // null: not tried yet
  const isOff = () => Boolean(waits()) || readJson(storage, OFF_KEY, false);

  async function call(method, path, body, signed = true) {
    if (!fetch) { online = false; return { offline: true }; }
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (signed && identity) headers.authorization = 'Bearer ' + identity.token;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
      const data = await res.json().catch(() => null);
      // (a 5xx, or a body cut off by the timeout while the game was busy loading, counts as offline)
      if (res.status >= 500 || data === null) { online = false; return { offline: true }; }
      online = true;
      if (res.status === 401 && signed) { identity = null; writeJson(storage, KEY, null); }
      return res.ok ? { ok: true, data } : { ok: false, status: res.status, error: data.error, message: data.message ?? 'The board refused that.' };
    } catch {
      online = false;
      return { offline: true };
    } finally { clearTimeout(timer); }
  }

  /**
   * Sign in a player this device already has, and make none: { fresh: true } means the device has
   * no player yet. The page calls this when it loads, so a visitor who never opens the board or
   * starts a race leaves nothing on the server.
   */
  async function signIn() {
    if (isOff()) return { off: true, data: { name: null, email: null } };
    if (identity) {
      const me = await call('GET', '/players/me');
      if (me.ok) { identity = { ...identity, name: me.data.name }; writeJson(storage, KEY, identity); return me; }
      if (me.offline) return { offline: true, data: { name: identity.name ?? localName(storage), email: null } };
    }
    return { ok: true, fresh: true, data: { name: null, email: null } };
  }

  /** Sign in (or create the player once). Returns the profile, or { offline } with a local name. */
  let pendingPlayer;
  function ensurePlayer() {
    pendingPlayer ??= loadOrCreatePlayer().finally(() => { pendingPlayer = null; });
    return pendingPlayer;
  }

  async function loadOrCreatePlayer() {
    if (isOff()) return { off: true, data: { name: null, email: null } };
    if (identity) {
      const me = await call('GET', '/players/me');
      if (me.ok) { identity = { ...identity, name: me.data.name }; writeJson(storage, KEY, identity); return me; }
      if (me.offline) return { offline: true, data: { name: identity.name ?? localName(storage), email: null } };
    }
    const made = await call('POST', '/players', {}, false);
    if (made.offline) return { offline: true, data: { name: localName(storage), email: null } };
    if (!made.ok) return made;
    identity = made.data;
    writeJson(storage, KEY, identity);
    return { ok: true, data: { id: identity.id, name: identity.name, email: null } };
  }

  return {
    get online() { return online; },
    get name() { return identity?.name ?? null; },
    get off() { return isOff(); },
    join() { writeJson(storage, OFF_KEY, null); },
    ensurePlayer,
    signIn,
    async rename(name) {
      const r = await call('PATCH', '/players/me', { name });
      if (r.ok) { identity = { ...identity, name: r.data.name }; writeJson(storage, KEY, identity); }
      return r;
    },
    setEmail: (email, consentVersion, consentText) => call('PUT', '/players/me/email', { email, consent: true, consentVersion, consentText }),
    removeEmail: () => call('DELETE', '/players/me/email'),
    async deleteData() {
      const r = identity ? await call('DELETE', '/players/me') : { ok: true, data: { deleted: true } };
      if (r.ok) { identity = null; writeJson(storage, KEY, null); writeJson(storage, LOCAL_KEY, null); writeJson(storage, GHOST_KEY, null); writeJson(storage, OFF_KEY, true); }
      return r;
    },
    /**
     * Report another player's name on a list. why: 'name' | 'cheating' | 'other'; courseId: 'daily' or a
     * course id (where the name was seen; optional). The board takes reports from players only, so a
     * device with none makes its player first; after "Delete my online data" nothing is sent until the
     * player joins again.
     */
    async report(name, why, courseId) {
      if (isOff()) return { ok: false, message: JOIN_TO_REPORT };
      if (!identity) {
        const me = await ensurePlayer();
        if (me.off) return { ok: false, message: JOIN_TO_REPORT };
        if (me.offline) return { offline: true };
        if (!me.ok) return me;
      }
      return call('POST', '/reports', { name, why, courseId });
    },
    /** Asks for the run's token at the green light. One lost call asks again at once: the board refuses a time longer than the token's age. */
    async startRun(courseId) {
      if (!identity || isOff()) return { offline: true };
      const r = await call('POST', '/runs', { courseId });
      return r.offline && identity ? call('POST', '/runs', { courseId }) : r;
    },
    /** Sends a run's time. A lost call is sent again, so one bad moment of the network does not cost the player the run. */
    async finishRun(runToken, courseId, timeMs) {
      const send = () => call('POST', '/runs/finish', { runToken, courseId, timeMs });
      let r = await send();
      for (let k = 1; r.offline && k <= FINISH_RETRIES; k++) {
        await new Promise((done) => setTimeout(done, k * retryMs));
        r = await send();
        // (the lost call did arrive, and only its answer was lost: the board has judged the run. Its best and rank say how it stands)
        if (r.error === 'token_used') {
          const mine = await call('GET', `/courses/${encodeURIComponent(courseId)}/me`);
          if (mine.offline) { r = mine; continue; }
          // (a refused run stays refused: only a stored best at least this fast shows that the time counted)
          if (mine.ok && mine.data.best && mine.data.best.ms <= timeMs)
            return { ok: true, data: { accepted: true, timeMs, improved: mine.data.best.ms === timeMs, best: mine.data.best, rank: mine.data.rank, of: mine.data.of } };
          return r;
        }
      }
      return r;
    },
    /** The game's menu settings kept with this player (menu-layers/sync.mjs): { settings, at }. Only for a device that has a player. */
    async settings() {
      if (!identity || isOff()) return { offline: !identity ? false : true, none: true };
      return call('GET', '/players/me/settings');
    },
    /** Keeps the settings with this player. Makes no player: a device without one keeps them only here. */
    async saveSettings(settings) {
      if (!identity || isOff()) return { none: true };
      return call('PUT', '/players/me/settings', { settings });
    },
    /** Does this device have a player on the board? */
    get joined() { return Boolean(identity) && !isOff(); },
    top: (courseId) => call('GET', `/courses/${encodeURIComponent(courseId)}/top`, undefined, false),
    /** Sends the packed run of the player's best time on a course (waterfront/ghost). The board takes it only for the time it holds. */
    saveGhost: (courseId, timeMs, data) => call('PUT', `/courses/${encodeURIComponent(courseId)}/ghost`, { timeMs, data }),
    /** A ghost to race: who = 'leader' | 'ahead' | 'me'. { ghost: { name, ms, data, me } | null }. Signed when this device has a player. */
    ghost: (courseId, who) => call('GET', `/courses/${encodeURIComponent(courseId)}/ghost?who=${encodeURIComponent(who)}`),
  };
}
