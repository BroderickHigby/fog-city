// The files of the next half minute come while the line rests (2026-12-29).
//
// The gate (./index.js) gives every file its turn: what the first picture is built of, then the near street's own, then what stands
// along the way of the first half minute (./near-first.mjs). But the page needs 3 to 5 s to build the street, and the line had
// nothing to do in that time. After it 32 MB came at once, and the loading picture waited for them: 1.8 s of a start at Market
// Street on a line of 100 Mbit/s. So the bytes of a held file come before its turn now and lie in hand. When the game gets a file,
// and what the picture waits for, is as it was.
//
// A worker brings them (keepLine): the page itself is busy for up to 0.8 s at a time, and a file that is in then waits until the page
// hears of it, and the next one with it.
//
// A file that is needed sooner does not wait for one of these. They go with the lowest priority: a server that speaks HTTP/2 or 3 sends
// the others first. And only as many go at once as the line brings in SHARE_MS, for a server that sends all of them side by side.
import { plainGet } from './shared-fetch.mjs';

/** Files at once on a quick line. (A browser opens six ways to a server that speaks HTTP/1.1: the near street keeps two.) */
export const AT_ONCE = 4;
/** What is on the line when a file of the near street is asked for takes no longer than this (ms). */
export const SHARE_MS = 400;
/** Bytes of such a file: the body of a car or of a person has 0.7 to 1.7 MB. */
const FILE_BYTES = 1e6;
/** Bytes a second (8 Mbit/s). On a slower line the near street has all of it. */
export const SLOW = 1e6;

/**
 * Bytes a second (40 Mbit/s). A slower line has no rest to fill: there the loading picture waits for the line, not for the page. So only the
 * near street's own files come before their turn, and none of the first half minute's takes the line from them. (With 12 Mbit/s in Golden
 * Gate Park 28 MB of those came first, and the picture stood twice as long, 2026-12-30.)
 */
export const QUICK = 5e6;
/** Which of these held files may come before their turn? turns: [{ first: the near street's own, next: of the first half minute }, ...]. */
export const beforeTurn = (turns, rate) => turns.filter(({ first, next }) => first || (next && rate >= QUICK));

/** Files that may be on the line together before their turn. `rate`: bytes a second that the line brings, 0 while nobody knows it. */
export const roomFor = (rate) => (rate < SLOW ? 0 : Math.max(1, Math.min(AT_ONCE, Math.round(rate * SHARE_MS / 1000 / FILE_BYTES))));

/**
 * The worker: it brings the files of a list, `room` of them at a time and the first `wide` ones side by side, and one whose turn has come
 * at once. Its text alone goes to the worker: it may use nothing from outside.
 */
export function keepLine(port, get) {
  const begun = new Set(), flying = new Set(), handed = new Set(); // (handed: the page is busy and has not taken it yet)
  let list = [], wide = 0, room = 0;
  const bring = (url, priority) => {
    begun.add(url); flying.add(url);
    get(url, { priority }).then(async (answer) => {
      if (!answer.ok) throw answer;
      const bytes = await answer.arrayBuffer();
      port.postMessage({ url, bytes, type: answer.headers.get('content-type') }, [bytes]);
    }).catch(() => port.postMessage({ url })).then(() => { flying.delete(url); handed.add(url); next(); });
  };
  function next() {
    for (let i = 0; i < list.length; i++) {
      if (begun.has(list[i])) continue;
      if (i >= wide && flying.size >= room) return;
      bring(list[i], 'low');
    }
  }
  port.onmessage = ({ data }) => {
    if (data.taken) { handed.delete(data.taken); return; }
    if (data.now) { if (!flying.has(data.now) && !handed.has(data.now)) bring(data.now, data.priority); return; }
    ({ list, wide, room } = data);
    next();
  };
}
function openWorker(work) {
  const source = URL.createObjectURL(new Blob([`(${work})(self, fetch)`], { type: 'text/javascript' }));
  try { return new Worker(source); } finally { URL.revokeObjectURL(source); }
}

/** A fetch() with a hand: what plan() let come is what the next fetch() of the same address gets. */
export function createBeforehand(fetchImpl, { base = globalThis.location?.href, open = openWorker } = {}) {
  const hand = new Map(); // address -> { answer: it is here, told: somebody waits for it }
  const address = (url) => { try { return new URL(url, base).href; } catch { return null; } };
  let port = null, sent = '', count = 0;
  const stop = () => {
    port = null;
    for (const [at, { answer, told }] of hand) if (!answer) { hand.delete(at); told?.(null); }
  };
  try {
    port = open(keepLine);
    port.onerror = stop;
    port.onmessage = ({ data: { url, bytes, type } }) => {
      port?.postMessage({ taken: url });
      const one = hand.get(url);
      if (!one || one.answer) return;
      const answer = bytes ? new Response(bytes, { status: 200, headers: { 'content-type': type ?? 'application/octet-stream' } }) : null;
      if (answer) count++;
      if (answer && !one.told) { one.answer = answer; return; }
      hand.delete(url); // (one that was lost on the way is asked for again in its turn)
      one.told?.(answer);
    };
  } catch { /* (a page without workers: every file comes in its turn) */ }
  return {
    /** These may come now, in this order; the first `wide` of them side by side. */
    plan(urls, room, wide = 0) {
      if (!port) return;
      const list = room > 0 ? urls.map(address) : [], message = { list, wide, room }, text = JSON.stringify(message);
      if (text === sent) return;
      sent = text;
      for (const at of list) if (!hand.has(at)) hand.set(at, { answer: null, told: null });
      port.postMessage(message);
    },
    /** Its turn has come. */
    fetch(input, init) {
      const at = hand.size && plainGet(input, init) ? address(input?.url ?? input) : null, one = at && hand.get(at);
      if (!one || one.told) return fetchImpl(input, init);
      if (one.answer) { hand.delete(at); return Promise.resolve(one.answer); }
      return new Promise((told) => { one.told = told; port.postMessage({ now: at, priority: init?.priority }); }).then((answer) => answer ?? fetchImpl(input, init));
    },
    /** Files that came before their turn, so far. */
    get count() { return count; },
  };
}
