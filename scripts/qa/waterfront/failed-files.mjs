// The site's answers during a test visit. The game asks again for a file the server refuses for a moment
// (waterfront/load-time/second-try.mjs), so a 5xx is a failure only when the same file has not arrived GRACE_MS later;
// one that did arrive is in `recovered`. A 404 is a failure at once.
export const GRACE_MS = 30000;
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
    /** Files that never arrived. `all`: also those still within their time (the visit is over). */
    failed(all = false) {
      return [...waiting].filter(([, m]) => all || now() - m.at > graceMs).map(([path, m]) => `${m.status} ${path}`);
    },
    waiting: () => waiting.size,
  };
}
