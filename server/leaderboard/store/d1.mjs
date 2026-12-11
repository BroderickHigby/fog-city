// The leaderboard store on Cloudflare D1 (SQLite behind a Worker binding). Implements
// store/interface.mjs with the same SQL as sqlite.mjs; the tables come from
// cloudflare/migrations/. `db` is a D1 binding: prepare(sql).bind(...).first() / .all() / .run().
// Two more things live here because the hosted board has no disk and many short-lived instances:
// the run-token key (made once inside the database, so no person ever handles it) and the
// counters of the shared rate limiter.
import { assertStore } from './interface.mjs';

const taken = (error) => /UNIQUE constraint failed: players\.name_key/.test(String(error?.message ?? '') + String(error?.cause?.message ?? ''));
const nameTaken = () => Object.assign(Error('Name taken'), { code: 'name_taken' });

const SQL = {
  insertPlayer: 'INSERT INTO players(id, name, name_key, secret_hash, created_at) VALUES (?, ?, ?, ?, ?)',
  player: 'SELECT id, name, name_key AS nameKey, secret_hash AS secretHash, created_at AS createdAt FROM players WHERE id = ?',
  rename: 'UPDATE players SET name = ?, name_key = ? WHERE id = ?',
  deletePlayer: 'DELETE FROM players WHERE id = ?',
  insertRun: 'INSERT INTO runs(id, player_id, course_id, issued_at, used_at) VALUES (?, ?, ?, ?, NULL)',
  // (one statement marks the run and reads it back, so two finishes cannot both claim it)
  useRun: `UPDATE runs SET used_at = ? WHERE id = ? AND used_at IS NULL
    RETURNING id, player_id AS playerId, course_id AS courseId, issued_at AS issuedAt, used_at AS usedAt`,
  prune: 'DELETE FROM runs WHERE issued_at < ?',
  best: 'SELECT player_id AS playerId, course_id AS courseId, ms, at FROM bests WHERE player_id = ? AND course_id = ?',
  upsertBest: `INSERT INTO bests(player_id, course_id, ms, at) VALUES (?, ?, ?, ?)
    ON CONFLICT(player_id, course_id) DO UPDATE SET ms = excluded.ms, at = excluded.at WHERE excluded.ms < bests.ms`,
  faster: 'SELECT COUNT(*) AS n FROM bests WHERE course_id = ? AND ms < ?',
  count: 'SELECT COUNT(*) AS n FROM bests WHERE course_id = ?',
  top: `SELECT p.name AS name, b.ms AS ms, b.at AS at FROM bests b JOIN players p ON p.id = b.player_id
    WHERE b.course_id = ? ORDER BY b.ms ASC, b.at ASC LIMIT ?`,
  putGhost: `INSERT INTO ghosts(player_id, course_id, ms, data, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(player_id, course_id) DO UPDATE SET ms = excluded.ms, data = excluded.data, at = excluded.at`,
  ghost: `SELECT g.player_id AS playerId, p.name AS name, g.ms AS ms, g.data AS data FROM ghosts g JOIN players p ON p.id = g.player_id
      JOIN bests b ON b.player_id = g.player_id AND b.course_id = g.course_id AND b.ms = g.ms WHERE g.player_id = ? AND g.course_id = ?`,
  leaderGhost: `SELECT g.player_id AS playerId, p.name AS name, g.ms AS ms, g.data AS data FROM ghosts g JOIN players p ON p.id = g.player_id
      JOIN bests b ON b.player_id = g.player_id AND b.course_id = g.course_id AND b.ms = g.ms WHERE g.course_id = ? ORDER BY g.ms ASC, b.at ASC LIMIT 1`,
  ghostAhead: `SELECT g.player_id AS playerId, p.name AS name, g.ms AS ms, g.data AS data FROM ghosts g JOIN players p ON p.id = g.player_id
      JOIN bests b ON b.player_id = g.player_id AND b.course_id = g.course_id AND b.ms = g.ms WHERE g.course_id = ? AND g.ms < ? AND g.player_id <> ? ORDER BY g.ms DESC, b.at DESC LIMIT 1`,
  dailyBest: 'SELECT player_id AS playerId, day, total_cents AS totalCents, parts, at FROM daily_bests WHERE player_id = ? AND day = ?',
  upsertDaily: `INSERT INTO daily_bests(player_id, day, total_cents, parts, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(player_id, day) DO UPDATE SET total_cents = excluded.total_cents, parts = excluded.parts, at = excluded.at
    WHERE excluded.total_cents > daily_bests.total_cents`,
  dailyAhead: `SELECT COUNT(*) AS n FROM daily_bests WHERE day = ?1 AND (total_cents > ?2
    OR (total_cents = ?2 AND (at < ?3 OR (at = ?3 AND player_id < ?4))))`,
  dailyCount: 'SELECT COUNT(*) AS n FROM daily_bests WHERE day = ?',
  dailyTop: `SELECT p.name AS name, b.total_cents AS totalCents FROM daily_bests b JOIN players p ON p.id = b.player_id
    WHERE b.day = ? ORDER BY b.total_cents DESC, b.at ASC, b.player_id ASC LIMIT ?`,
  dailyHistory: `SELECT player_id AS playerId, day, total_cents AS totalCents, parts, at FROM daily_bests
    WHERE player_id = ? AND day < ? ORDER BY day DESC LIMIT ?`,
  putEmail: `INSERT INTO emails(player_id, email, status, consent_at, consent_version, confirm_hash, unsubscribe_hash, confirmed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET email = excluded.email, status = excluded.status,
    consent_at = excluded.consent_at, consent_version = excluded.consent_version, confirm_hash = excluded.confirm_hash,
    unsubscribe_hash = excluded.unsubscribe_hash, confirmed_at = excluded.confirmed_at`,
  email: `SELECT player_id AS playerId, email, status, consent_at AS consentAt, consent_version AS consentVersion,
    confirm_hash AS confirmHash, unsubscribe_hash AS unsubscribeHash, confirmed_at AS confirmedAt FROM emails WHERE player_id = ?`,
  confirm: `UPDATE emails SET status = 'confirmed', confirmed_at = ? WHERE confirm_hash = ? AND status = 'pending'`,
  unsubscribe: 'DELETE FROM emails WHERE unsubscribe_hash = ?',
  deleteEmail: 'DELETE FROM emails WHERE player_id = ?',
  putDesktopLink: `INSERT INTO desktop_links(email_key, email, created_at, consent_version, notify, sent_at, tries, unsubscribe_hash)
    VALUES (?, ?, ?, ?, ?, NULL, 0, NULL) ON CONFLICT(email_key) DO UPDATE SET email = excluded.email, created_at = excluded.created_at,
    consent_version = excluded.consent_version, notify = excluded.notify, sent_at = NULL, tries = 0, unsubscribe_hash = NULL`,
  pendingDesktopLinks: `SELECT email_key AS emailKey, email, created_at AS createdAt, consent_version AS consentVersion, notify,
    sent_at AS sentAt, tries FROM desktop_links WHERE sent_at IS NULL AND tries < ? ORDER BY created_at ASC LIMIT ?`,
  desktopLinkSent: `UPDATE desktop_links SET sent_at = ?, unsubscribe_hash = ? WHERE email_key = ?`,
  desktopLinkFailed: `UPDATE desktop_links SET tries = tries + 1 WHERE email_key = ?`,
  pruneDesktopLinks: `DELETE FROM desktop_links WHERE notify = 0 AND sent_at IS NOT NULL AND sent_at < ?`,
  unsubscribeLink: `DELETE FROM desktop_links WHERE unsubscribe_hash = ?`,
  metaInsert: 'INSERT OR IGNORE INTO meta(key, value) VALUES (?, ?)',
  meta: 'SELECT value FROM meta WHERE key = ?',
  // ?1 id, ?2 the end of a new window, ?3 now. A window that is over starts again at 1.
  hit: `INSERT INTO rate_windows(id, until, count) VALUES (?1, ?2, 1)
    ON CONFLICT(id) DO UPDATE SET count = CASE WHEN until <= ?3 THEN 1 ELSE count + 1 END,
      until = CASE WHEN until <= ?3 THEN ?2 ELSE until END
    RETURNING until, count`,
  pruneWindows: 'DELETE FROM rate_windows WHERE until <= ?',
};

export function openD1Store(db) {
  const q = (name, ...args) => db.prepare(SQL[name]).bind(...args);
  const changed = async (name, ...args) => Number((await q(name, ...args).run()).meta.changes) > 0;
  const first = async (name, ...args) => (await q(name, ...args).first()) ?? null;
  const all = async (name, ...args) => (await q(name, ...args).all()).results;
  const daily = (row) => (row ? { ...row, parts: JSON.parse(row.parts) } : null);
  const link = (row) => ({ ...row, notify: Boolean(row.notify) });
  return assertStore({
    async createPlayer(p) {
      try { await q('insertPlayer', p.id, p.name, p.nameKey, p.secretHash, p.createdAt).run(); } catch (e) { if (taken(e)) throw nameTaken(); throw e; }
    },
    getPlayer: (id) => first('player', id),
    async renamePlayer(id, name, key) {
      try { await q('rename', name, key, id).run(); } catch (e) { if (taken(e)) throw nameTaken(); throw e; }
    },
    deletePlayer: (id) => changed('deletePlayer', id),
    async issueRun(r) { await q('insertRun', r.id, r.playerId, r.courseId, r.issuedAt).run(); },
    claimRun: (id, usedAt) => first('useRun', usedAt, id),
    async pruneRuns(before) { return Number((await q('prune', before).run()).meta.changes); },
    async saveBest(b) {
      const improved = await changed('upsertBest', b.playerId, b.courseId, b.ms, b.at);
      return { improved, best: await first('best', b.playerId, b.courseId) };
    },
    getBest: (playerId, courseId) => first('best', playerId, courseId),
    async rankOf(courseId, ms) {
      const [faster, count] = await db.batch([q('faster', courseId, ms), q('count', courseId)]);
      return { rank: Number(faster.results[0].n) + 1, of: Number(count.results[0].n) };
    },
    async top(courseId, limit) { return (await all('top', courseId, limit)).map((r, i) => ({ rank: i + 1, ...r })); },
    async saveGhost(g) { await q('putGhost', g.playerId, g.courseId, g.ms, g.data, g.at).run(); },
    getGhost: (playerId, courseId) => first('ghost', playerId, courseId),
    leaderGhost: (courseId) => first('leaderGhost', courseId),
    ghostAhead: (courseId, ms, playerId) => first('ghostAhead', courseId, ms, playerId),
    async saveDailyBest(b) {
      const improved = await changed('upsertDaily', b.playerId, b.day, b.totalCents, JSON.stringify(b.parts), b.at);
      return { improved, best: daily(await first('dailyBest', b.playerId, b.day)) };
    },
    async getDailyBest(playerId, day) { return daily(await first('dailyBest', playerId, day)); },
    async dailyRankOf(b) {
      const [ahead, count] = await db.batch([q('dailyAhead', b.day, b.totalCents, b.at, b.playerId), q('dailyCount', b.day)]);
      return { rank: Number(ahead.results[0].n) + 1, players: Number(count.results[0].n) };
    },
    async dailyTop(day, limit) { return (await all('dailyTop', day, limit)).map((r, i) => ({ rank: i + 1, ...r })); },
    async dailyHistory(playerId, beforeDay, limit) { return (await all('dailyHistory', playerId, beforeDay, limit)).map(daily); },
    async putEmail(e) {
      await q('putEmail', e.playerId, e.email, e.status, e.consentAt, e.consentVersion, e.confirmHash, e.unsubscribeHash, e.confirmedAt ?? null).run();
    },
    getEmail: (playerId) => first('email', playerId),
    confirmEmail: (hash, at) => changed('confirm', at, hash),
    // (not `||`: both tables are cleared, whichever holds the token)
    async unsubscribe(hash) { const a = await changed('unsubscribe', hash), b = await changed('unsubscribeLink', hash); return a || b; },
    deleteEmail: (playerId) => changed('deleteEmail', playerId),
    async putDesktopLink(l) { await q('putDesktopLink', l.emailKey, l.email, l.createdAt, l.consentVersion, l.notify ? 1 : 0).run(); },
    async pendingDesktopLinks(limit, maxTries) { return (await all('pendingDesktopLinks', maxTries, limit)).map(link); },
    desktopLinkSent: (emailKey, hash, at) => changed('desktopLinkSent', at, hash, emailKey),
    async desktopLinkFailed(emailKey) { await q('desktopLinkFailed', emailKey).run(); },
    async pruneDesktopLinks(before) { return Number((await q('pruneDesktopLinks', before).run()).meta.changes); },
    async close() {},

    // Not in the store interface (the hosted board only):
    /** The value under `key`; `make()` gives the value the first time. Every instance reads the same one. */
    async metaOnce(key, make) {
      const have = await first('meta', key);
      if (have) return have.value;
      await q('metaInsert', key, make()).run();
      return (await first('meta', key)).value;
    },
    async metaGet(key) { return (await first('meta', key))?.value ?? null; },
    /** One request in the window of `id`: null when allowed, else the seconds to wait. */
    async hitWindow(id, rule, t) {
      const w = await q('hit', id, t + rule.windowMs, t).first();
      return w.count > rule.limit ? Math.ceil((w.until - t) / 1000) : null;
    },
    async pruneWindows(t) { return Number((await q('pruneWindows', t).run()).meta.changes); },
  });
}
