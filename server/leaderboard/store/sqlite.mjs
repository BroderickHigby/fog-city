// The leaderboard store on SQLite (Node's built-in node:sqlite: no native dependency).
// One file for local runs; ":memory:" for tests. Implements store/interface.mjs.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { assertStore } from './interface.mjs';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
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
CREATE TABLE IF NOT EXISTS emails (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, email TEXT NOT NULL,
  status TEXT NOT NULL, consent_at INTEGER NOT NULL, consent_version TEXT NOT NULL,
  confirm_hash TEXT NOT NULL UNIQUE, unsubscribe_hash TEXT NOT NULL UNIQUE, confirmed_at INTEGER
);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO meta(key, value) VALUES ('schema', '1');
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
    putEmail: q(`INSERT INTO emails(player_id, email, status, consent_at, consent_version, confirm_hash, unsubscribe_hash, confirmed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET email = excluded.email, status = excluded.status,
      consent_at = excluded.consent_at, consent_version = excluded.consent_version, confirm_hash = excluded.confirm_hash,
      unsubscribe_hash = excluded.unsubscribe_hash, confirmed_at = excluded.confirmed_at`),
    email: q(`SELECT player_id AS playerId, email, status, consent_at AS consentAt, consent_version AS consentVersion,
      confirm_hash AS confirmHash, unsubscribe_hash AS unsubscribeHash, confirmed_at AS confirmedAt FROM emails WHERE player_id = ?`),
    confirm: q(`UPDATE emails SET status = 'confirmed', confirmed_at = ? WHERE confirm_hash = ? AND status = 'pending'`),
    unsubscribe: q('DELETE FROM emails WHERE unsubscribe_hash = ?'),
    deleteEmail: q('DELETE FROM emails WHERE player_id = ?'),
  };
  const plain = (row) => (row ? { ...row } : null);
  return assertStore({
    async createPlayer(p) {
      try { s.insertPlayer.run(p.id, p.name, p.nameKey, p.secretHash, p.createdAt); } catch (e) { if (taken(e)) throw nameTaken(); throw e; }
    },
    async getPlayer(id) { return plain(s.player.get(id)); },
    async renamePlayer(id, name, key) {
      try { s.rename.run(name, key, id); } catch (e) { if (taken(e)) throw nameTaken(); throw e; }
    },
    async deletePlayer(id) { return s.deletePlayer.run(id).changes > 0; },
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
