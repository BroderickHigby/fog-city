// Fixed-window rate limits in memory, keyed by bucket and key (an IP or a player id).
// One process only; a hosted board with several instances moves this to a shared store.
export function createRateLimiter(rules, now = Date.now) {
  const windows = new Map();
  let sweptAt = now();
  return {
    /** null when allowed, else the seconds to wait. */
    hit(bucket, key) {
      const rule = rules[bucket];
      if (!rule) throw Error('No rate rule: ' + bucket);
      const t = now();
      if (t - sweptAt > 60_000) { for (const [k, w] of windows) if (w.until <= t) windows.delete(k); sweptAt = t; }
      const id = bucket + ':' + key;
      let w = windows.get(id);
      if (!w || w.until <= t) { w = { until: t + rule.windowMs, count: 0 }; windows.set(id, w); }
      w.count++;
      return w.count > rule.limit ? Math.ceil((w.until - t) / 1000) : null;
    },
    size: () => windows.size,
  };
}
