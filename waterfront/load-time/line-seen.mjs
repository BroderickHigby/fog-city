// How quick is this visitor's connection? The files that are in tell it. The loading bar counts with it (./bar.js), and so does the
// gate, which lets files come before their turn while the line rests (./beforehand.mjs).

/** Files of so many bytes tell how quick the connection is. */
const SEEN_FROM = 150e3;
/**
 * Bytes a second (40 Mbit/s). A slower line has no rest to fill: there the loading picture waits for the line, not for the page. So only the near
 * street's own files come until it has gone, and none of the first half minute's takes the line from them (./near-first.mjs lets, ./beforehand.mjs
 * beforeTurn). In Golden Gate Park with 12 Mbit/s 9 MB of car bodies went in front of the museum that the picture waits for: six seconds (2026-12-30).
 */
export const QUICK = 5e6;

/**
 * Bytes a second that the connection gives at least: the files that came, over the time in which any of them was coming (0: too little to
 * tell). files: [[first byte, last byte (ms), bytes], ...]. On a first visit Chrome's own guess (navigator.connection) is a fixed number of
 * 1.4 to 3 Mbit/s, whatever the line is: the bar then stood still for its first seconds. Pure.
 */
export function lineSeen(files) {
  let bytes = 0, ms = 0, until = 0;
  for (const [start, end, size] of [...files].sort((a, b) => a[0] - b[0])) { bytes += size; ms += Math.max(0, end - Math.max(until, start)); until = Math.max(until, end); }
  return bytes < SEEN_FROM ? 0 : bytes / Math.max(0.02, ms / 1000);
}

/** rate(): lineSeen of all files of this page that came over the line so far. Where nearly all of them lay in the browser's store: Infinity. */
export function watchLine({ Watch = globalThis.PerformanceObserver } = {}) {
  const came = [];
  let counted = 0, stored = 0, rate = 0;
  try {
    new Watch((list) => {
      for (const { transferSize, encodedBodySize, responseStart, responseEnd } of list.getEntries()) {
        if (!(encodedBodySize > 0 && responseStart > 0)) continue;
        if (transferSize > 0) came.push([responseStart, responseEnd, encodedBodySize]); else stored += encodedBodySize;
      }
    }).observe({ type: 'resource', buffered: true });
  } catch { /* (nobody knows it then) */ }
  return {
    rate() {
      if (came.length !== counted) { counted = came.length; rate = lineSeen(came); }
      return rate || (stored > SEEN_FROM ? Infinity : 0);
    },
  };
}
