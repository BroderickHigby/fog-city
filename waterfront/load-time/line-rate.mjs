// How fast the line is, from the start's own downloads: the bytes that crossed it, over the time at least one
// download was on it (resource timing). Time the page spends building, with the line idle, does not count, so
// a fast processor does not make a slow line look fast, and a slow one does not make a fast line look slow.
//
// Why (Mac, 2026-12-24, Chrome at 12 Mbit/s): the gate (./index.js) holds back what the first frame does not
// wait for on a slow start, and it called a start slow only when the start's files took more than 5.2 s. With
// the smaller start of PR 330 the files took 5.3 s, and some visits came in just under the limit: the gate
// then took the line for a fast one, and the full Ferry Building (5.3 MB), the driver and the shop data
// (2.2 MB) shared the line with the street's last files. The first frame came at 11.0 s instead of 8.6 s
// after Play Online. The time a start takes says more about the processor than about the line.

/** Below this many bytes over the line the downloads cannot tell its speed: a start from the browser's cache. */
export const MIN_LINE_BYTES = 1_000_000;

/**
 * Bytes per second over the line for the downloads that began at or after `since` (performance.now() time),
 * or null when fewer than MIN_LINE_BYTES crossed it. A download counts with its bytes over the wire
 * (transferSize: 0 when the cache answered, so a cached file adds neither bytes nor time) and the time from
 * its start to its last byte; overlapping downloads share their time.
 * @param {Iterable<{ startTime: number, responseEnd: number, transferSize?: number }>} entries
 * @param {number} since
 * @returns {number | null}
 */
export function lineRate(entries, since = 0) {
  const spans = [];
  let bytes = 0;
  for (const entry of entries) {
    const size = entry.transferSize ?? 0;
    if (!(size > 0) || !(entry.startTime >= since) || !(entry.responseEnd > entry.startTime)) continue;
    bytes += size;
    spans.push([entry.startTime, entry.responseEnd]);
  }
  if (bytes < MIN_LINE_BYTES) return null;
  spans.sort((a, b) => a[0] - b[0]);
  let busy = 0, [from, to] = spans[0];
  for (const [start, end] of spans) {
    if (start > to) { busy += to - from; from = start; to = end; }
    else if (end > to) to = end;
  }
  busy += to - from;
  return bytes / (busy / 1000);
}

/**
 * Under this the line is slow for the start: what a fast start fetches along with the street's last files
 * (the full Ferry Building 5.3 MB, the driver and the shop data 2.2 MB, with the city's own 1.7 MB) needs
 * about 4.6 MB/s to come in the 2 s from 'world' to the first frame on a fast processor. 40 Mbit/s.
 */
export const FAST_LINE_BYTES_PER_S = 5e6;

/** A slow line, by the downloads that began at or after `since`; false when they cannot tell its speed. */
export function slowLine(entries, since = 0) {
  const rate = lineRate(entries, since);
  return rate !== null && rate < FAST_LINE_BYTES_PER_S;
}
