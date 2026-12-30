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
// (the hydrants: the street's furniture and its people both want them after the first frame; the trees: the streets and the
// forests of the parks draw the same models, 3 MB that came twice in one millisecond on 2026-12-25)
export const SHARED_FILES = /\/(?:models\/(?:crowd|vegetation)\/[^/?#]+\.glb|tiles\/sf\/hydrants\.json)(?:$|[?#])/;
export const SHARE_KEEP_MS = 15000;

/** A plain GET, without a Range or another header of its own? */
export function plainGet(input, init) {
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

/**
 * The same for things nobody changes, such as a picture: everybody who asks while it is on its way, or in the second
 * after it, gets the same one. (Five house fronts at the Embarcadero ask for the same two pictures of a stone wall in the
 * moment after the start: 3.5 MB on the line for 0.7 MB, and five copies on the graphics chip. 2026-12-24)
 * whileUsed: also later, for as long as somebody still holds it. (The piers of the Embarcadero come one after the other, each
 * with the same concrete of 2048 pixels: nine copies on the graphics chip, 22 MB each. 2026-12-29)
 */
export function shareLoad(load, keepMs = 1000, { whileUsed = false } = {}) {
  const shared = new Map(); // URL -> Promise of what `load` gave
  const used = new Map(); // URL -> WeakRef of it
  return (url, ...rest) => {
    let one = shared.get(url);
    if (!one) {
      const still = used.get(url)?.deref();
      if (still) return Promise.resolve(still);
      shared.set(url, one = load(url, ...rest));
      one.then((got) => { if (whileUsed) used.set(url, new WeakRef(got)); setTimeout(() => shared.delete(url), keepMs); }, () => shared.delete(url));
    }
    return one;
  };
}

/**
 * three's ImageLoader.load, with one <img> for each file for as long as somebody holds it: `load(loader, url, onLoad, onProgress,
 * onError)` starts a load and returns its <img>. A picture that is still on its way tells everybody who waits.
 */
export function sharedImages(load) {
  const images = new Map(); // full URL -> WeakRef(<img>)
  const coming = new WeakMap(); // <img> -> those who wait for it: [{ loader, url, onLoad, onError }]
  return (loader, url, full, onLoad, onProgress, onError) => {
    if (typeof full !== 'string' || /^(data|blob):/.test(full)) return load(loader, url, onLoad, onProgress, onError);
    const got = images.get(full)?.deref(), waiting = got && coming.get(got);
    if (waiting) { loader.manager?.itemStart(full); waiting.push({ loader, onLoad, onError }); return got; }
    if (got) {
      loader.manager?.itemStart(full);
      queueMicrotask(() => { onLoad(got); loader.manager?.itemEnd(full); });
      return got;
    }
    const others = [];
    let img = null, done = false;
    const end = (tell) => { done = true; if (img) coming.delete(img); for (const one of others) { tell(one); one.loader.manager?.itemEnd(full); } };
    img = load(loader, url, (i) => { onLoad(i); end((one) => one.onLoad(i)); }, onProgress, (e) => {
      images.delete(full);
      onError(e);
      end((one) => { one.onError(e); one.loader.manager?.itemError(full); });
    });
    if (img && !done) coming.set(img, others);
    if (img) images.set(full, new WeakRef(img));
    return img;
  };
}

/** three's TextureLoader.load, whose textures of one <img> share its Source, and so its copy on the graphics chip (each keeps its own repeat and offset). */
export function shareSources(T) {
  const sources = new WeakMap(); // <img> -> Source
  return function (url, onLoad, onProgress, onError) {
    const texture = new T.Texture(), loader = new T.ImageLoader(this.manager);
    loader.setCrossOrigin(this.crossOrigin);
    loader.setPath(this.path);
    loader.load(url, (img) => {
      const source = sources.get(img);
      if (source?.data === img) texture.source = source;
      else { texture.image = img; sources.set(img, texture.source); }
      texture.needsUpdate = true;
      onLoad?.(texture);
    }, onProgress, onError);
    return texture;
  };
}
