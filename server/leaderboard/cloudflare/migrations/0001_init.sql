-- The leaderboard on Cloudflare D1. The same tables as store/sqlite.mjs, plus the windows of the
-- shared rate limiter. D1 keeps foreign keys on, so deleting a player deletes their rows.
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
CREATE TABLE IF NOT EXISTS rate_windows (id TEXT PRIMARY KEY, until INTEGER NOT NULL, count INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS rate_windows_until ON rate_windows(until);
