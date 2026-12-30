// A stand-in for a Cloudflare D1 binding on Node's SQLite, with the tables of ../cloudflare/migrations/
// (as server/leaderboard/test/fake-d1.mjs does for the board).
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const MIGRATIONS = new URL('../cloudflare/migrations/', import.meta.url);

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;'); // (D1 keeps them on)
  for (const file of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
  const bound = (sql, args) => {
    const rows = () => db.prepare(sql).all(...args).map((r) => ({ ...r }));
    return {
      async first() { return rows()[0] ?? null; },
      async all() { return { results: rows(), success: true, meta: {} }; },
      async run() { return { success: true, meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; },
    };
  };
  return {
    prepare: (sql) => ({ bind: (...args) => bound(sql, args), ...bound(sql, []) }),
    async batch(statements) { return Promise.all(statements.map((s) => s.all())); },
    close: () => db.close(),
  };
}
