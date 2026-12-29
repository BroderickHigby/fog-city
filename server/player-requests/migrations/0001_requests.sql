-- What players ask for in the game (worker.mjs). Only the cleaned words: no sound, no address, no player id.
CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  words TEXT NOT NULL,
  how TEXT NOT NULL,               -- 'voice' | 'typed'
  place TEXT, x INTEGER, z INTEGER, -- where in the game city, never where the player is
  mode TEXT, device TEXT, revision TEXT,
  issue INTEGER,                   -- the GitHub issue that holds it, once filed
  filed_at INTEGER
);
CREATE INDEX IF NOT EXISTS requests_new ON requests(filed_at, at);
-- Counts for the limits. key is a bucket and a scrambled address, or the day's total. Old rows go every hour.
CREATE TABLE IF NOT EXISTS windows (key TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
