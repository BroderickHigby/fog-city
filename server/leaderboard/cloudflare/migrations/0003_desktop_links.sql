-- Phone visitors who asked for the game link by mail (POST /desktop-link). One row per address.
-- The same table as store/sqlite.mjs. unsubscribe_hash is set when the mail goes out.
CREATE TABLE IF NOT EXISTS desktop_links (
  email_key TEXT PRIMARY KEY, email TEXT NOT NULL, created_at INTEGER NOT NULL, consent_version TEXT NOT NULL,
  notify INTEGER NOT NULL DEFAULT 0, sent_at INTEGER, tries INTEGER NOT NULL DEFAULT 0, unsubscribe_hash TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS desktop_links_pending ON desktop_links(sent_at, created_at);
UPDATE meta SET value = '3' WHERE key = 'schema';
