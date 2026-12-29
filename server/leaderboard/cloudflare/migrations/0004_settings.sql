-- The game's driver name and menu settings, one small JSON text per player (app.mjs: GET and PUT /players/me/settings).
-- The same table as store/sqlite.mjs. Deleting a player deletes their settings.
CREATE TABLE IF NOT EXISTS settings (
  player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, data TEXT NOT NULL, at INTEGER NOT NULL
);
UPDATE meta SET value = '4' WHERE key = 'schema';
