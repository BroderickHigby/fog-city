-- Reports: a player reports another player's name on a fastest-times list (POST /reports). The same
-- table as store/sqlite.mjs. reporter is the reporting player's id. Deleting a player deletes the
-- reports about them; the owner reviews the rest (GET /admin/reports).
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  name TEXT NOT NULL, reporter TEXT NOT NULL, why TEXT NOT NULL, place TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_player ON reports(player_id, name);
CREATE INDEX IF NOT EXISTS reports_at ON reports(at);
UPDATE meta SET value = '3' WHERE key = 'schema';
