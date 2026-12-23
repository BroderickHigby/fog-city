// One download for a file that several parts of the game ask for at the same moment.
//
// The crowd bodies (models/crowd/*.glb, 1.5 to 2.3 MB each) are wanted by the promenade, the park
// life, the race fans, the cab, the streetcar and the walking driver. Each loads them with its own
// fetch() or GLTFLoader, often in the same few milliseconds after the menu is playable. A browser
// does not join two requests for one URL that are in flight together: on 2026-12-18 a 90 s session
// downloaded 13 crowd files twice (11.5 MB, also with the HTTP cache on).
//
// shareFetch(fetch, test, keepMs) returns a fetch() that sends one request for a matching URL while
// it is in flight and for keepMs after it is in, and gives every caller its own copy of the bytes
// (a new Response each time, so a caller can read or transfer its body). Only plain GET requests
// are shared (no Range or other request headers). The shared request carries no caller's abort
// signal, so one caller giving up does not fail the others. A failed or non-ok answer is not kept:
// the next caller asks the server again.
export const SHARED_FILES = /\/models\/crowd\/[^/?#]+\.glb(?:$|[?#])/;
export const SHARE_KEEP_MS = 15000;

function plainGet(input, init) {
  const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
  if (method !== 'GET' || init?.body) return false;
  const headers = [init?.headers, typeof input === 'object' && 'headers' in input ? input.headers : null];
  return headers.every((h) => !h || (typeof h.keys === 'function' ? h.keys().next().done : Object.keys(h).length === 0));
}

export function shareFetch(fetchImpl, test = SHARED_FILES, keepMs = SHARE_KEEP_MS, base = undefined) {
  const shared = new Map(); // absolute URL -> Promise<{ bytes, status, headers } | { response }>
  const urlOf = (input) => {
    const raw = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
    if (typeof raw !== 'string') return null;
    try { return new URL(raw, base ?? globalThis.location?.href).href; } catch { return null; }
  };
  return function sharedFetch(input, init) {
    const key = urlOf(input);
    if (!key || !test.test(key) || !plainGet(input, init)) return fetchImpl(input, init);
    let entry = shared.get(key);
    if (entry) return entry.then((got) => (got.response ? fetchImpl(input, init) : copy(got)));
    entry = Promise.resolve(fetchImpl(key, init?.priority ? { priority: init.priority } : undefined)).then(async (response) => {
      if (!response.ok) { shared.delete(key); return { response }; }
      const bytes = await response.arrayBuffer();
      const headers = {};
      for (const name of ['content-type', 'last-modified', 'etag']) {
        const value = response.headers.get(name);
        if (value) headers[name] = value;
      }
      setTimeout(() => { if (shared.get(key) === entry) shared.delete(key); }, keepMs);
      return { bytes, status: response.status, headers };
    }).catch((error) => { shared.delete(key); throw error; });
    shared.set(key, entry);
    return entry.then((got) => got.response ?? copy(got));
  };
}

function copy({ bytes, status, headers }) {
  return new Response(bytes.slice(0), { status, headers });
}
