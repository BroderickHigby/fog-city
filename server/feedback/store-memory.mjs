// The review queue in memory: for tests and the local server. store-d1.mjs keeps the same shape in
// Cloudflare D1. Requests hold the cleaned text and a salted address hash, never audio or an IP.
/** step -> [the state it starts from, the state while the Mac works on it] (publish also needs the owner's Allow) */
export const STEPS = Object.freeze({ eval: ['new', 'evaluating'], fix: ['accepted', 'fixing'], publish: ['built', 'publishing'] });

export function memoryStore() {
  const windows = new Map(); // key -> [times]
  const groups = new Map();  // id -> { id, words, status, at, issue, issueUrl }
  const requests = [];       // { id, group, text, words, spoken, removed, who, at, posted }
  let nextGroup = 1, nextRequest = 1;
  const view = (g) => {
    const mine = requests.filter((r) => r.group === g.id);
    return { ...g, count: mine.length, unposted: mine.filter((r) => !r.posted).length, last: Math.max(g.at, ...mine.map((r) => r.at)),
      samples: mine.slice(-5).reverse().map((r) => ({ id: r.id, text: r.text, spoken: r.spoken, at: r.at, posted: r.posted, kind: r.kind, state: r.state, summary: r.summary, reason: r.reason, pr: r.pr })) };
  };
  return {
    async windowCount(key, windowMs, t) { return (windows.get(key) ?? []).filter((x) => x > t - windowMs).length; },
    async windowHit(key, windowMs, t) { windows.set(key, [...(windows.get(key) ?? []).filter((x) => x > t - windowMs), t]); },
    async isRepeat(who, lower, since) { return requests.some((r) => r.who === who && r.at >= since && r.text.toLowerCase() === lower); },
    async recentGroups(n) { return [...groups.values()].sort((a, b) => b.at - a.at).slice(0, n); },
    async newGroup({ words, at }) { const g = { id: nextGroup++, words, status: 'open', at, issue: null, issueUrl: null }; groups.set(g.id, g); return g; },
    async addRequest(r) { requests.push({ state: 'new', kind: 'feature', summary: '', reason: '', ...r, id: nextRequest++, posted: false, pr: null, leaseUntil: 0, allowed: 0, branch: null }); },
    async request(id) { const r = requests.find((x) => x.id === id); return r ? { ...r } : null; },
    async setRequest(id, change) { Object.assign(requests.find((r) => r.id === id) ?? {}, change); },
    async countState(states) { return requests.filter((r) => states.includes(r.state)).length; },
    /** The oldest request ready for a step, leased to the Mac; a step never reported comes back after its lease. */
    async claim(step, t, leaseMs) {
      const [from, busy] = STEPS[step];
      const job = requests.filter((r) => (r.state === from && (step !== 'publish' || r.allowed)) || (r.state === busy && r.leaseUntil < t)).sort((a, b) => a.at - b.at)[0];
      if (!job) return null;
      Object.assign(job, { state: busy, leaseUntil: t + leaseMs });
      return { ...job, step };
    },
    async group(id) { const g = groups.get(id); return g ? view(g) : null; },
    async groups(status, n) { return [...groups.values()].filter((g) => status === 'all' || g.status === status).map(view).sort((a, b) => b.count - a.count || b.last - a.last).slice(0, n); },
    async setGroup(id, change) { Object.assign(groups.get(id), change); },
    async requests(group) { return requests.filter((r) => r.group === group).map((r) => ({ ...r })); },
    async markPosted(ids) { for (const r of requests) if (ids.includes(r.id)) r.posted = true; },
    /** (tests) every stored row, to check nothing personal is kept */
    dump: () => ({ requests: requests.map((r) => ({ ...r })), groups: [...groups.values()] }),
  };
}
