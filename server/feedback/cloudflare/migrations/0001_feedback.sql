-- Players' requests (issue 721). Cleaned text and a salted address hash only: no audio, no IP, no name.
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  words TEXT NOT NULL,              -- JSON array of topic words
  status TEXT NOT NULL DEFAULT 'open', -- open | posted | rejected
  at INTEGER NOT NULL,
  issue INTEGER,
  issue_url TEXT
);
CREATE INDEX IF NOT EXISTS groups_at ON groups (at DESC);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL REFERENCES groups (id),
  text TEXT NOT NULL,
  words TEXT NOT NULL,
  spoken INTEGER NOT NULL DEFAULT 0,
  removed INTEGER NOT NULL DEFAULT 0,
  who TEXT NOT NULL,
  at INTEGER NOT NULL,
  posted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS requests_group ON requests (group_id);
CREATE INDEX IF NOT EXISTS requests_who ON requests (who, at);
CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS hits_key ON hits (key, at);
-- (screening and the Mac fixer: kind bug|feature|question; state new|accepted|answer|rejected|fixing|fixed)
ALTER TABLE requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'feature';
ALTER TABLE requests ADD COLUMN state TEXT NOT NULL DEFAULT 'new';
ALTER TABLE requests ADD COLUMN summary TEXT NOT NULL DEFAULT '';
ALTER TABLE requests ADD COLUMN reason TEXT NOT NULL DEFAULT '';
ALTER TABLE requests ADD COLUMN pr TEXT;
ALTER TABLE requests ADD COLUMN lease_until INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS requests_state ON requests (state, at);
-- (the owner's Allow from the email, and the Mac's local branch while it waits: states now also
-- evaluating | built | publishing)
ALTER TABLE requests ADD COLUMN allowed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE requests ADD COLUMN branch TEXT;
