// What the loading bar (./bar.js) hears from the rest of the start: the marks main.js sets
// (./timings.js markLoad) and how much of each large file has come in (the gate in ./index.js sees
// every fetch). A plain list and a map, so the bar can start before or after the game module does.
// The gate also reads from here when a body last grew: a file still arriving is a busy line.
// No DOM: the gate and the timings import this in Node too.

const marks = []; // [name, ms since the page opened]
const streams = new Map(); // file -> bytes of its body read so far (after the browser's own decoding)
const listeners = new Set();
let counting = null; // (url) => the name the bar knows the file by, or null for a file it does not count
let grewAt = 0; // ms since the page opened: when a body the bar counts or the gate watches last grew
const clock = () => (typeof performance === 'undefined' ? 0 : performance.now());

function tell(kind, name) {
  for (const listener of listeners) {
    try { listener(kind, name); } catch { /* the bar never breaks the start */ }
  }
}

/** A start-up mark was reached (./timings.js). */
export function signalMark(name, at = clock()) {
  if (marks.length < 64) marks.push([name, at]); // (a start sets about ten)
  tell('mark', name);
}

/** The bar asks for the bodies of some files to be counted (null: none, as after the first frame). */
export function countStreams(nameOf) { counting = nameOf; if (!nameOf) streams.clear(); }

/**
 * The gate hands over each response as it arrives. A second reader counts the body of a file the bar
 * asked for. With `watch` (the gate's own large files, which the game reads whole) it also notes each
 * part of the body as it comes (streamedAt), whether the bar counts the file or not, and with no bar.
 * The game reads its own copy as before. Never throws.
 */
export function countBody(url, response, watch = false) {
  try {
    if (!response?.ok || !response.body) return;
    const file = counting ? counting(url) : null;
    if (!file && !watch) return;
    const reader = response.clone().body.getReader();
    let seen = 0;
    const read = () => reader.read().then(({ done, value }) => {
      if (done) return undefined;
      const count = Boolean(file && counting);
      if (!count && !watch) return reader.cancel();
      grewAt = clock();
      if (count) { seen += value.byteLength; streams.set(file, seen); }
      return read();
    });
    read().catch(() => {});
  } catch { /* a response that cannot be read twice is only not counted */ }
}

export const loadSignals = Object.freeze({
  marks: () => marks.slice(),
  streamed: (file) => streams.get(file) ?? 0,
  /** When a counted or watched body last grew, in ms since the page opened (0: never). The gate reads this: a large file still arriving is a busy line. */
  streamedAt: () => grewAt,
  /** listener(kind, name): kind is 'mark'. Returns the function that stops it. */
  listen(listener) { listeners.add(listener); return () => listeners.delete(listener); },
});
