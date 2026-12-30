// The site's answers during a test visit. The game asks again for a file the server refuses for a moment
// (waterfront/load-time/second-try.mjs), so a 5xx is a failure only when the same file has not arrived GRACE_MS later;
// one that did arrive is in `recovered`. A 404 is a failure at once.
// The same goes for a connection that broke off (2026-12-25: ERR_CONNECTION_CLOSED for one far tile, and the visit was red although
// the game asks again).
export const GRACE_MS = 30000;
/** What browsers say when the line or the server dropped a request. A name or a certificate that is wrong is not one of these. */
export const DROPPED = /ERR_(CONNECTION_(CLOSED|RESET|TIMED_OUT)|EMPTY_RESPONSE|NETWORK_CHANGED|TIMED_OUT|HTTP2_[A-Z_]+|QUIC_[A-Z_]+)|NS_ERROR_NET_(RESET|INTERRUPT|TIMEOUT|PARTIAL_TRANSFER)|network connection was lost/i;
export function createFailedFiles({ now = Date.now, graceMs = GRACE_MS } = {}) {
  const waiting = new Map(); // path -> { status, at }
  const recovered = [];
  return {
    recovered,
    /** One answer. Returns the failure to report at once, or null. */
    see(status, path) {
      if (status >= 500) { if (!waiting.has(path)) waiting.set(path, { status, at: now() }); return null; }
      if (status >= 400) return `${status} ${path}`;
      const missed = waiting.get(path);
      if (missed) { waiting.delete(path); recovered.push(`${missed.status} ${path}`); }
      return null;
    },
    /** A request without an answer, or one that broke off. Returns the failure to report at once, or null. */
    lost(reason, path) {
      if (!DROPPED.test(reason)) return `${reason} ${path}`;
      if (!waiting.has(path)) waiting.set(path, { status: reason, at: now() });
      return null;
    },
    /** Files that never arrived. `all`: also those still within their time (the visit is over). */
    failed(all = false) {
      return [...waiting].filter(([, m]) => all || now() - m.at > graceMs).map(([path, m]) => `${m.status} ${path}`);
    },
    waiting: () => waiting.size,
  };
}

/** The requests that are still without an answer or an error, longest first: "12 s https://site/a.glb". `open`: request -> when it
 *  started (ms). The part after "?" is left out: it can hold a player's key. */
export const openRequests = (open, now, most = 15) => [...open].sort((a, b) => a[1] - b[1]).slice(0, most)
  .map(([request, at]) => `${Math.round((now - at) / 1000)} s ${request.url().split('?')[0].slice(0, 200)}`);
