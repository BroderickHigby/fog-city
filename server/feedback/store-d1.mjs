// The review queue in Cloudflare D1, the same shape as store-memory.mjs.
import { STEPS } from './store-memory.mjs';

const DAY = 24 * 60 * 60_000;

export function d1Store(db) {
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results ?? [];
  const one = async (sql, ...args) => (await db.prepare(sql).bind(...args).first()) ?? null;
  const run = (sql, ...args) => db.prepare(sql).bind(...args).run();
  const group = (row) => row && { id: row.id, words: JSON.parse(row.words), status: row.status, at: row.at, issue: row.issue, issueUrl: row.issue_url };
  const row1 = (r) => ({ id: r.id, group: r.group_id, text: r.text, words: JSON.parse(r.words), spoken: !!r.spoken, removed: r.removed, at: r.at,
    posted: !!r.posted, kind: r.kind, state: r.state, summary: r.summary, reason: r.reason, pr: r.pr, allowed: r.allowed ?? 0, branch: r.branch ?? null });
  async function view(g) {
    const c = await one('SELECT COUNT(*) n, SUM(posted = 0) u, MAX(at) last FROM requests WHERE group_id = ?', g.id);
    const samples = await all('SELECT id, text, spoken, at, posted, kind, state, summary, reason, pr FROM requests WHERE group_id = ? ORDER BY at DESC LIMIT 5', g.id);
    return { ...g, count: c?.n ?? 0, unposted: c?.u ?? 0, last: Math.max(g.at, c?.last ?? 0),
      samples: samples.map((r) => ({ ...r, spoken: !!r.spoken, posted: !!r.posted })) };
  }
  return {
    async windowCount(key, windowMs, t) { return (await one('SELECT COUNT(*) n FROM hits WHERE key = ? AND at > ?', key, t - windowMs))?.n ?? 0; },
    async windowHit(key, windowMs, t) {
      await run('INSERT INTO hits (key, at) VALUES (?, ?)', key, t);
      if (Math.random() < 0.02) await run('DELETE FROM hits WHERE at < ?', t - DAY); // (every window is a day or less)
    },
    async isRepeat(who, lower, since) { return !!(await one('SELECT 1 FROM requests WHERE who = ? AND at >= ? AND lower(text) = ? LIMIT 1', who, since, lower)); },
    async recentGroups(n) { return (await all('SELECT * FROM groups ORDER BY at DESC LIMIT ?', n)).map(group); },
    async newGroup({ words, at }) {
      const row = await one("INSERT INTO groups (words, status, at) VALUES (?, 'open', ?) RETURNING *", JSON.stringify(words), at);
      return group(row);
    },
    async addRequest(r) {
      await run('INSERT INTO requests (group_id, text, words, spoken, removed, who, at, kind, state, summary, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        r.group, r.text, JSON.stringify(r.words), r.spoken ? 1 : 0, r.removed, r.who, r.at, r.kind ?? 'feature', r.state ?? 'new', r.summary ?? '', r.reason ?? '');
    },
    async setRequest(id, change) {
      const cols = { state: 'state', pr: 'pr', reason: 'reason', summary: 'summary', leaseUntil: 'lease_until', allowed: 'allowed', branch: 'branch' };
      const keys = Object.keys(change).filter((k) => cols[k]);
      if (keys.length) await run(`UPDATE requests SET ${keys.map((k) => cols[k] + ' = ?').join(', ')} WHERE id = ?`, ...keys.map((k) => change[k]), id);
    },
    async countState(states) { return (await one(`SELECT COUNT(*) n FROM requests WHERE state IN (${states.map(() => '?').join(',')})`, ...states))?.n ?? 0; },
    async claim(step, t, leaseMs) {
      const [from, busy] = STEPS[step];
      const ready = step === 'publish' ? 'state = ? AND allowed = 1' : 'state = ?';
      const row = await one(`UPDATE requests SET state = ?, lease_until = ? WHERE id = (SELECT id FROM requests WHERE (${ready}) OR (state = ? AND lease_until < ?) ORDER BY at LIMIT 1) RETURNING *`,
        busy, t + leaseMs, from, busy, t);
      return row && { ...row1(row), step };
    },
    async request(id) { const row = await one('SELECT * FROM requests WHERE id = ?', id); return row && row1(row); },
    async group(id) { const g = group(await one('SELECT * FROM groups WHERE id = ?', id)); return g ? view(g) : null; },
    async groups(status, n) {
      const rows = status === 'all' ? await all('SELECT * FROM groups') : await all('SELECT * FROM groups WHERE status = ?', status);
      const views = await Promise.all(rows.map((r) => view(group(r))));
      return views.sort((a, b) => b.count - a.count || b.last - a.last).slice(0, n);
    },
    async setGroup(id, change) {
      const cols = { status: 'status', issue: 'issue', issueUrl: 'issue_url' };
      const keys = Object.keys(change).filter((k) => cols[k]);
      if (keys.length) await run(`UPDATE groups SET ${keys.map((k) => cols[k] + ' = ?').join(', ')} WHERE id = ?`, ...keys.map((k) => change[k]), id);
    },
    async requests(groupId) {
      return (await all('SELECT * FROM requests WHERE group_id = ? ORDER BY at', groupId)).map(row1);
    },
    async markPosted(ids) { if (ids.length) await run(`UPDATE requests SET posted = 1 WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids); },
  };
}
