// A stand-in for the Worker's D1 binding, on Node's SQLite, with the tables of ../migrations/.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
  // (D1 numbers its parameters ?1, ?2; node:sqlite takes them in that order too)
  const bound = (sql, args) => {
    const rows = () => db.prepare(sql).all(...args).map((r) => ({ ...r }));
    return { first: async () => rows()[0] ?? null, all: async () => ({ results: rows(), success: true }), run: async () => { rows(); return { success: true }; } };
  };
  return {
    prepare: (sql) => ({ bind: (...args) => bound(sql, args), ...bound(sql, []) }),
    batch: async (statements) => { const out = []; for (const s of statements) out.push(await s.all()); return out; },
    exec: (sql) => db.exec(sql),
  };
}
