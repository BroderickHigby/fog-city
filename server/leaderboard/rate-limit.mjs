// Fixed-window rate limits in memory, keyed by bucket and key (an IP or a player id).
// One process only; a hosted board with several instances moves this to a shared store.
/** The limits of the board. The local server and the hosted Worker use the same table. */
export const DEFAULT_RATES = Object.freeze({
  ip: { limit: 120, windowMs: 60_000 },          // any request, per client IP
  player: { limit: 60, windowMs: 60_000 },       // any signed-in request, per player
  // (many players can share one address: a campus, an office, a phone carrier. 10 an hour shut them out.)
  create: { limit: 60, windowMs: 60 * 60_000 },  // new players, per IP
  email: { limit: 5, windowMs: 60 * 60_000 },    // email sign-ups, per player
  emailLink: { limit: 20, windowMs: 60 * 60_000 }, // confirm and unsubscribe links, per IP
  dailyRun: { limit: 60, windowMs: 10 * 60_000 }, // daily shift starts, per player
  ghost: { limit: 20, windowMs: 10 * 60_000 },    // ghost run uploads, per player
  // (the phone page's "email me the link": a carrier can put many phones behind one address)
  desktopLink: { limit: 20, windowMs: 60 * 60_000 },               // desktop-link requests, per IP
  desktopLinkAddress: { limit: 3, windowMs: 24 * 60 * 60_000 },    // desktop-link mails, per email address
});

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

/**
 * The rate-limit key of a client address. An IPv4 address is its own key (also when it arrives
 * as ::ffff:1.2.3.4). An IPv6 address counts by its /64: one home or phone holds a whole /64, so
 * a client cannot get a fresh limit by moving to the next address in it.
 */
export function addressKey(address) {
  const a = String(address ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  if (!a) return 'unknown';
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped) return mapped[1];
  if (!a.includes(':')) return a;
  const [head, tail] = a.split('::');
  const first = head ? head.split(':') : [], last = tail ? tail.split(':') : [];
  // ("::" stands for the missing groups; a dotted IPv4 tail fills two)
  const width = first.length + last.length + (/\./.test(last.at(-1) ?? first.at(-1) ?? '') ? 1 : 0);
  const groups = tail === undefined ? first : [...first, ...Array(Math.max(0, 8 - width)).fill('0'), ...last];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}
