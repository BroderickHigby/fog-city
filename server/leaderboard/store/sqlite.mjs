// The leaderboard store on SQLite (Node's built-in node:sqlite: no native dependency).
// One file for local runs; ":memory:" for tests. Implements store/interface.mjs.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { assertStore } from './interface.mjs';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA secure_delete = ON;
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
  secret_hash TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL, issued_at INTEGER NOT NULL, used_at INTEGER
);
CREATE INDEX IF NOT EXISTS runs_issued ON runs(issued_at);
CREATE TABLE IF NOT EXISTS bests (
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, course_id TEXT NOT NULL,
  ms INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player_id, course_id)
);
CREATE INDEX IF NOT EXISTS bests_course_ms ON bests(course_id, ms, at);
CREATE TABLE IF NOT EXISTS ghosts (
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, course_id TEXT NOT NULL,
  ms INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player_id, course_id)
);
CREATE INDEX IF NOT EXISTS ghosts_course_ms ON ghosts(course_id, ms);
CREATE TABLE IF NOT EXISTS daily_bests (
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, day TEXT NOT NULL,
  total_cents INTEGER NOT NULL, parts TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player_id, day)
);
CREATE INDEX IF NOT EXISTS daily_bests_day ON daily_bests(day, total_cents DESC, at, player_id);
CREATE TABLE IF NOT EXISTS emails (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, email TEXT NOT NULL,
  status TEXT NOT NULL, consent_at INTEGER NOT NULL, consent_version TEXT NOT NULL,
  confirm_hash TEXT NOT NULL UNIQUE, unsubscribe_hash TEXT NOT NULL UNIQUE, confirmed_at INTEGER
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta(key, value) VALUES ('schema', '1');
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  name TEXT NOT NULL, reporter TEXT NOT NULL, why TEXT NOT NULL, place TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_player ON reports(player_id, name);
CREATE INDEX IF NOT EXISTS reports_at ON reports(at);
CREATE TABLE IF NOT EXISTS settings (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, data TEXT NOT NULL, at INTEGER NOT NULL
);
`;

const taken = (error) => /UNIQUE constraint failed: players\.name_key/.test(error?.message ?? '');
const nameTaken = () => Object.assign(Error('Name taken'), { code: 'name_taken' });

export function openSqliteStore(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const q = (sql) => db.prepare(sql);
  const s = {
    insertPlayer: q('INSERT INTO players(id, name, name_key, secret_hash, created_at) VALUES (?, ?, ?, ?, ?)'),
    player: q('SELECT id, name, name_key AS nameKey, secret_hash AS secretHash, created_at AS createdAt FROM players WHERE id = ?'),
    playerByName: q('SELECT id, name, name_key AS nameKey, secret_hash AS secretHash, created_at AS createdAt FROM players WHERE name_key = ?'),
    addReport: q('INSERT INTO reports(player_id, name, reporter, why, place, at) VALUES (?, ?, ?, ?, ?, ?)'),
    reporters: q('SELECT COUNT(DISTINCT r.reporter) AS n FROM reports r JOIN players p ON p.id = r.reporter WHERE r.player_id = ? AND r.name = ? AND r.why = ? AND r.at - p.created_at >= ?'),
    reports: q(`SELECT r.player_id AS playerId, p.name AS name, r.name AS reported, r.why AS why, r.place AS place, r.at AS at
      FROM reports r LEFT JOIN players p ON p.id = r.player_id ORDER BY r.at DESC, r.id DESC LIMIT ?`),
    dismissReports: q('DELETE FROM reports WHERE player_id = ?'),
    deleteReportsBy: q('DELETE FROM reports WHERE reporter = ?'),
    rename: q('UPDATE players SET name = ?, name_key = ? WHERE id = ?'),
    deletePlayer: q('DELETE FROM players WHERE id = ?'),
    insertRun: q('INSERT INTO runs(id, player_id, course_id, issued_at, used_at) VALUES (?, ?, ?, ?, NULL)'),
    useRun: q('UPDATE runs SET used_at = ? WHERE id = ? AND used_at IS NULL'),
    run: q('SELECT id, player_id AS playerId, course_id AS courseId, issued_at AS issuedAt, used_at AS usedAt FROM runs WHERE id = ?'),
    prune: q('DELETE FROM runs WHERE issued_at < ?'),
    best: q('SELECT player_id AS playerId, course_id AS courseId, ms, at FROM bests WHERE player_id = ? AND course_id = ?'),
    upsertBest: q(`INSERT INTO bests(player_id, course_id, ms, at) VALUES (?, ?, ?, ?)
      ON CONFLICT(player_id, course_id) DO UPDATE SET ms = excluded.ms, at = excluded.at WHERE excluded.ms < bests.ms`),
    faster: q('SELECT COUNT(*) AS n FROM bests WHERE course_id = ? AND ms < ?'),
    count: q('SELECT COUNT(*) AS n FROM bests WHERE course_id = ?'),
    top: q(`SELECT p.name AS name, b.ms AS ms, b.at AS at FROM bests b JOIN players p ON p.id = b.player_id
      WHERE b.course_id = ? ORDER BY b.ms ASC, b.at ASC LIMIT ?`),
    // (a ghost counts only while it is the run of the time on the board: the join drops a stale one)
    putGhost: q(`INSERT INTO ghosts(player_id, course_id, ms, data, at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(player_id, course_id) DO UPDATE SET ms = excluded.ms, data = excluded.data, at = excluded.at`),
    ghost: q(`SELECT g.player_id AS playerId, p.name AS name, g.ms AS ms, g.data AS data FROM ghosts g JOIN players p ON p.id = g.player_id
      JOIN bests b ON b.player_id = g.player_id AND b.course_id = g.course_id AND b.ms = g.ms WHERE g.player_id = ? AND g.course_id = ?`),
    leaderGhost: q(`SELECT g.player_id AS playerId, p.name AS name, g.ms AS ms, g.data AS data FROM ghosts g JOIN players p ON p.id = g.player_id
      JOIN bests b ON b.player_id = g.player_id AND b.course_id = g.course_id AND b.ms = g.ms WHERE g.course_id = ? ORDER BY g.ms ASC, b.at ASC LIMIT 1`),
    ghostAhead: q(`SELECT g.player_id AS playerId, p.name AS name, g.ms AS ms, g.data AS data FROM ghosts g JOIN players p ON p.id = g.player_id
      JOIN bests b ON b.player_id = g.player_id AND b.course_id = g.course_id AND b.ms = g.ms WHERE g.course_id = ? AND g.ms < ? AND g.player_id <> ? ORDER BY g.ms DESC, b.at DESC LIMIT 1`),
    dailyBest: q('SELECT player_id AS playerId, day, total_cents AS totalCents, parts, at FROM daily_bests WHERE player_id = ? AND day = ?'),
    // (a higher total replaces the row; an equal one does not, so the earlier finish keeps its place)
    upsertDaily: q(`INSERT INTO daily_bests(player_id, day, total_cents, parts, at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(player_id, day) DO UPDATE SET total_cents = excluded.total_cents, parts = excluded.parts, at = excluded.at
      WHERE excluded.total_cents > daily_bests.total_cents`),
    dailyAhead: q(`SELECT COUNT(*) AS n FROM daily_bests WHERE day = ?1 AND (total_cents > ?2
      OR (total_cents = ?2 AND (at < ?3 OR (at = ?3 AND player_id < ?4))))`),
    dailyCount: q('SELECT COUNT(*) AS n FROM daily_bests WHERE day = ?'),
    dailyTop: q(`SELECT p.name AS name, b.total_cents AS totalCents FROM daily_bests b JOIN players p ON p.id = b.player_id
      WHERE b.day = ? ORDER BY b.total_cents DESC, b.at ASC, b.player_id ASC LIMIT ?`),
    dailyHistory: q(`SELECT player_id AS playerId, day, total_cents AS totalCents, parts, at FROM daily_bests
      WHERE player_id = ? AND day < ? ORDER BY day DESC LIMIT ?`),
    putEmail: q(`INSERT INTO emails(player_id, email, status, consent_at, consent_version, confirm_hash, unsubscribe_hash, confirmed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET email = excluded.email, status = excluded.status,
      consent_at = excluded.consent_at, consent_version = excluded.consent_version, confirm_hash = excluded.confirm_hash,
      unsubscribe_hash = excluded.unsubscribe_hash, confirmed_at = excluded.confirmed_at`),
    email: q(`SELECT player_id AS playerId, email, status, consent_at AS consentAt, consent_version AS consentVersion,
      confirm_hash AS confirmHash, unsubscribe_hash AS unsubscribeHash, confirmed_at AS confirmedAt FROM emails WHERE player_id = ?`),
    confirm: q(`UPDATE emails SET status = 'confirmed', confirmed_at = ? WHERE confirm_hash = ? AND status = 'pending'`),
    unsubscribe: q('DELETE FROM emails WHERE unsubscribe_hash = ?'),
    deleteEmail: q('DELETE FROM emails WHERE player_id = ?'),
    putSettings: q(`INSERT INTO settings(player_id, data, at) VALUES (?, ?, ?)
      ON CONFLICT(player_id) DO UPDATE SET data = excluded.data, at = excluded.at`),
    settings: q('SELECT data, at FROM settings WHERE player_id = ?'),
  };
  const plain = (row) => (row ? { ...row } : null);
  const daily = (row) => (row ? { ...row, parts: JSON.parse(row.parts) } : null);
  return assertStore({
    async createPlayer(p) {
      try { s.insertPlayer.run(p.id, p.name, p.nameKey, p.secretHash, p.createdAt); } catch (e) { if (taken(e)) throw nameTaken(); throw e; }
    },
    async getPlayer(id) { return plain(s.player.get(id)); },
    async renamePlayer(id, name, key) {
      try { s.rename.run(name, key, id); } catch (e) { if (taken(e)) throw nameTaken(); throw e; }
    },
    // (the reports this player sent go too: no row is left that names them)
    async deletePlayer(id) { s.deleteReportsBy.run(id); return s.deletePlayer.run(id).changes > 0; },
    async playerByName(key) { return plain(s.playerByName.get(key)); },
    async addReport(r) { s.addReport.run(r.playerId, r.name, r.reporter, r.why, r.place, r.at); },
    async reportersOf(playerId, name, why, minAgeMs) { return Number(s.reporters.get(playerId, name, why, minAgeMs).n); },
    async reports(limit) { return s.reports.all(limit).map((r) => ({ ...r })); },
    async dismissReports(playerId) { return Number(s.dismissReports.run(playerId).changes); },
    async issueRun(r) { s.insertRun.run(r.id, r.playerId, r.courseId, r.issuedAt); },
    async claimRun(id, usedAt) {
      if (s.useRun.run(usedAt, id).changes === 0) return null;
      return plain(s.run.get(id));
    },
    async pruneRuns(before) { return Number(s.prune.run(before).changes); },
    async saveBest(b) {
      const improved = s.upsertBest.run(b.playerId, b.courseId, b.ms, b.at).changes > 0;
      return { improved, best: plain(s.best.get(b.playerId, b.courseId)) };
    },
    async getBest(playerId, courseId) { return plain(s.best.get(playerId, courseId)); },
    async rankOf(courseId, ms) { return { rank: Number(s.faster.get(courseId, ms).n) + 1, of: Number(s.count.get(courseId).n) }; },
    async top(courseId, limit) { return s.top.all(courseId, limit).map((r, i) => ({ rank: i + 1, ...r })); },
    async saveSettings(playerId, data, at) { s.putSettings.run(playerId, data, at); },
    async getSettings(playerId) { return plain(s.settings.get(playerId)); },
    async saveGhost(g) { s.putGhost.run(g.playerId, g.courseId, g.ms, g.data, g.at); },
    async getGhost(playerId, courseId) { return plain(s.ghost.get(playerId, courseId)); },
    async leaderGhost(courseId) { return plain(s.leaderGhost.get(courseId)); },
    async ghostAhead(courseId, ms, playerId) { return plain(s.ghostAhead.get(courseId, ms, playerId)); },
    async saveDailyBest(b) {
      const improved = s.upsertDaily.run(b.playerId, b.day, b.totalCents, JSON.stringify(b.parts), b.at).changes > 0;
      return { improved, best: daily(s.dailyBest.get(b.playerId, b.day)) };
    },
    async getDailyBest(playerId, day) { return daily(s.dailyBest.get(playerId, day)); },
    async dailyRankOf(b) {
      return { rank: Number(s.dailyAhead.get(b.day, b.totalCents, b.at, b.playerId).n) + 1, players: Number(s.dailyCount.get(b.day).n) };
    },
    async dailyTop(day, limit) { return s.dailyTop.all(day, limit).map((r, i) => ({ rank: i + 1, ...r })); },
    async dailyHistory(playerId, beforeDay, limit) { return s.dailyHistory.all(playerId, beforeDay, limit).map(daily); },
    async putEmail(e) {
      s.putEmail.run(e.playerId, e.email, e.status, e.consentAt, e.consentVersion, e.confirmHash, e.unsubscribeHash, e.confirmedAt ?? null);
    },
    async getEmail(playerId) { return plain(s.email.get(playerId)); },
    async confirmEmail(hash, at) { return s.confirm.run(at, hash).changes > 0; },
    async unsubscribe(hash) { return s.unsubscribe.run(hash).changes > 0; },
    async deleteEmail(playerId) { return s.deleteEmail.run(playerId).changes > 0; },
    async close() { db.close(); },
  });
}
