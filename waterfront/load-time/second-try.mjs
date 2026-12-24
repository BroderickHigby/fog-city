// A second try for a game file that did not arrive (2026-12-24: fogcity.fun answers 503 for one file in about 1 of
// 20 visits, and the same file loads a moment later). Without it a player lost that part of the city until a reload.
//
// fetchAgain wraps the page's fetch (index.js). importAgain wraps every import() of the built game: build.mjs puts it
// in Vite's preload helper. A failed import() asks the server again in Chrome (checked in 158, also when a file that
// the module itself imports was the one that failed) and in Firefox 155 and later. Older Firefox keeps the failure
// for the whole page, and Safari may keep it when such an inner file failed: the later tries then fail as well, and
// the game goes on without the part, as before.
// Not covered: a file whose body breaks off halfway, and an <img> that does not go through fetch.

/** The waits before the second, third and fourth try (ms). */
export const WAITS = [500, 2000, 6000];
/** Answers that say "not now". A 404 is final. */
const BUSY = new Set([429, 500, 502, 503, 504]);
/** What browsers say when a module file did not arrive (an error thrown by the module's own code is not one of these). */
const NOT_LOADED = /dynamically imported module|importing a module script failed/i;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

export async function importAgain(load, waits = WAITS) {
  for (let n = 0; ; n++) {
    try {
      return await load();
    } catch (error) {
      if (n >= waits.length || !NOT_LOADED.test(error?.message ?? '')) throw error;
      await pause(waits[n]);
    }
  }
}

/** A fetch() that asks again for a file of this site. Calls to other servers, and all but GET, pass through once. */
export function fetchAgain(fetchImpl, { waits = WAITS, base = globalThis.location?.href } = {}) {
  const again = (input, init) => {
    const request = typeof input === 'object' && 'method' in input ? input : null;
    if ((init?.method ?? request?.method ?? 'GET').toUpperCase() !== 'GET') return false;
    try {
      const url = new URL(request?.url ?? input, base);
      return /^https?:$/.test(url.protocol) && url.origin === new URL(base).origin;
    } catch { return false; }
  };
  return async (input, init) => {
    if (!again(input, init)) return fetchImpl(input, init);
    const signal = init?.signal ?? (typeof input === 'object' ? input.signal : null);
    for (let n = 0; ; n++) {
      const last = n >= waits.length;
      try {
        const response = await fetchImpl(input, init);
        if (last || !BUSY.has(response.status)) return response;
        response.body?.cancel().catch(() => {});
      } catch (error) {
        if (last || signal?.aborted || error?.name === 'AbortError') throw error;
      }
      await pause(waits[n]);
      signal?.throwIfAborted();
    }
  };
}
