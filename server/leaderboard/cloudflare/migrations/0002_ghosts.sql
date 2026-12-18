-- Ghost races: the packed run behind a best time, one per player and course (ghosts.mjs).
-- The same table as store/sqlite.mjs. Deleting a player deletes their ghosts.
CREATE TABLE IF NOT EXISTS ghosts (
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, course_id TEXT NOT NULL,
  ms INTEGER NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (player_id, course_id)
);
CREATE INDEX IF NOT EXISTS ghosts_course_ms ON ghosts(course_id, ms);
UPDATE meta SET value = '2' WHERE key = 'schema';
