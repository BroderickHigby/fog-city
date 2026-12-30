// A second try for a game file that did not arrive (2026-12-24: fogcity.fun answers 503 for one file in about 1 of
// 20 visits, and the same file loads a moment later). Without it a player lost that part of the city until a reload.
//
// fetchAgain wraps the page's fetch (index.js). importAgain wraps every import() of the built game: build.mjs puts it
// in Vite's preload helper. A later import() of the same address asks the server again in Chrome 158, but not in
// Safari 26, Firefox 142 or Chromium 141: they keep the failure for the whole page (scripts/qa/waterfront/
// import-again.mjs, 2026-12-24). For those, a later try asks for the file under another address (?again=1, 2, 3);
// build.mjs adds `globalThis.__fcAgain` to the address of every import().
// What stays: when the file that failed is one that the module itself imports, those browsers keep that failure too,
// and the game goes on without the part, as before.
// A request that gets no answer at all, neither good nor bad (issue 897), is asked for once more when nothing comes any more (askAgain).
// Not covered: a file whose body breaks off halfway, and an <img> that does not go through fetch.

/** The waits before the second, third and fourth try (ms). */
export const WAITS = [500, 2000, 6000];
/** Answers that say "not now". A 404 is final. */
const BUSY = new Set([429, 500, 502, 503, 504]);
/** What browsers say when a module file did not arrive (an error thrown by the module's own code is not one of these). */
const NOT_LOADED = /dynamically imported module|importing a module script failed/i;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** load(), with this added to the address it imports (an import() reads its address at once). */
function loadAs(load, again) {
  globalThis.__fcAgain = again;
  try { return load(); } finally { globalThis.__fcAgain = ''; }
}

export async function importAgain(load, waits = WAITS) {
  for (let n = 0; ; n++) {
    let failure;
    // The plain address first, then the others in the same order every time: two callers of one file must get the
    // same copy of it, and an address that failed before answers at once.
    for (let k = 0; k <= n; k++) {
      try {
        return await loadAs(load, k ? `?again=${k}` : '');
      } catch (error) {
        if (!NOT_LOADED.test(error?.message ?? '')) throw error;
        failure = error;
      }
    }
    if (n >= waits.length) throw failure;
    await pause(waits[n]);
  }
}

/** Requests without an answer: what asks for each of them a second time. */
const open = new Set();
/** Nothing comes any more (./stands-still.mjs): each file that has no answer yet is asked for once more, beside its first request. -> how many */
export function askAgain() {
  const waiting = [...open];
  open.clear();
  for (const ask of waiting) ask();
  return waiting.length;
}
/** One request, and perhaps a second one beside it (askAgain): the first answer counts, an error only when no other request is on its way. The second goes
 *  to another address: a browser may let a second request for the same one wait for the first. */
function answered(fetchImpl, input, init, base) {
  return new Promise((resolve, reject) => {
    let going = 0, over = false;
    const ask = (what) => {
      going++;
      fetchImpl(what, init).then((response) => {
        if (over) { response.body?.cancel().catch(() => {}); return; } // (the other request was sooner: the file does not come over the line twice)
        over = true;
        open.delete(second);
        resolve(response);
      }, (error) => { if (--going) return; open.delete(second); reject(error); });
    };
    const second = () => {
      const request = typeof input === 'object' && 'method' in input ? input : null, url = new URL(request?.url ?? input, base);
      url.searchParams.set('again', '1');
      ask(request ? new Request(url, request) : url.href);
    };
    open.add(second);
    ask(input);
  });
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
        const response = await answered(fetchImpl, input, init, base);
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
