// Live multiplayer: who the player is. The first time a device plays it gets a guest account from
// the room server and keeps its key here; "Sign in with Google" turns that into a Google account
// that follows the player to other devices. No DOM: storage and fetch are handed in.
const KEY = 'fogcity.mp.v1';

function read(storage) {
  try { const v = JSON.parse(storage?.getItem(KEY) ?? 'null'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function write(storage, value) {
  try { storage?.setItem(KEY, JSON.stringify(value)); } catch { /* private mode: the account lasts this page only */ }
}

export function createIdentity({ base, storage = null, fetch = globalThis.fetch, timeoutMs = 20_000 }) {
  let kept = read(storage); // { token, guest: { id, secret }, account }
  // (live: the server has answered for this session since the page opened, so it is not asked again for each room)
  let pending = null, config = null, live = false;

  async function call(method, path, body, token = null) {
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(base + path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
      const data = await res.json().catch(() => null);
      if (data === null || res.status >= 500) return { offline: true };
      return res.ok ? { ok: true, data } : { ok: false, status: res.status, error: data.error, message: data.message ?? 'The server refused that.' };
    } catch { return { offline: true }; } finally { clearTimeout(timer); }
  }
  function keep(data) {
    kept = { token: data.token, guest: data.guest ?? (data.account.signedIn ? undefined : kept.guest), account: data.account };
    write(storage, kept);
    live = true;
    return kept.account;
  }

  return {
    /** The account as last known: { id, name, signedIn, stats } or null. */
    get account() { return kept.account ?? null; },
    get token() { return kept.token ?? null; },
    /** { googleClientId } from the server (null when Google sign-in is off), asked once. */
    async config() { config ??= (await call('GET', '/mp/config')).data ?? null; return config; },
    /** The session for this device: continues the one kept, or makes a guest; asked once a page. { ok, account } | { offline } | { ok: false, message }. */
    start() {
      if (live && !pending) return Promise.resolve({ ok: true, account: kept.account });
      pending ??= call('POST', '/mp/session', { token: kept.token, guest: kept.guest }).then((r) => (r.ok ? { ok: true, account: keep(r.data) } : r)).finally(() => { pending = null; });
      return pending;
    },
    /** Google's ID token from its button: this device's guest becomes that Google account (or the account comes back). */
    async google(credential) {
      const r = await call('POST', '/mp/session', { token: kept.token, guest: kept.guest, google: credential });
      return r.ok ? { ok: true, account: keep(r.data) } : r;
    },
    async rename(name) {
      const r = await call('PATCH', '/mp/me', { name }, kept.token);
      if (r.ok) { kept = { ...kept, account: r.data.account }; write(storage, kept); return { ok: true, account: kept.account }; }
      return r;
    },
    async refresh() {
      const r = await call('GET', '/mp/me', null, kept.token);
      if (r.ok) { kept = { ...kept, account: r.data.account }; write(storage, kept); }
      return kept.account ?? null;
    },
    /** Back to a guest on this device: the Google account stays on the server, this device forgets it. */
    signOut() { kept = {}; live = false; write(storage, kept); },
    /** "Delete my data": the account on the server, and everything kept here. */
    async remove() {
      const r = await call('DELETE', '/mp/me', null, kept.token);
      if (r.ok || r.status === 401) { kept = {}; live = false; write(storage, kept); return { ok: true }; }
      return r;
    },
    async quick(not = []) { return call('GET', '/mp/quick' + (not.length ? '?not=' + not.join(',') : '')); },
    /**
     * Report a driver met outside a room (the online list; in a room the room takes the report). why: protocol.mjs
     * REPORT_WHY. { ok: true } | { offline: true } | { ok: false, message } (sign in again, no such driver, too many reports).
     */
    async report({ pid, name, why }) {
      const r = await call('POST', '/mp/report', { pid, name, why, where: 'map' }, kept.token);
      return r.ok ? { ok: true } : r.offline ? { offline: true } : { ok: false, message: r.message };
    },
  };
}
