// A consistent copy of the leaderboard's SQLite file, written to a path.
//
//   node server/leaderboard/backup.mjs <sqlite file> <copy path>
//
// The copy is made with SQLite's VACUUM INTO on a read-only connection: one read transaction, so
// the copy is a single moment of the database even while the server is writing (WAL mode), and
// the source is never changed. VACUUM INTO writes only the rows that exist now. A page-for-page
// copy (the file itself, or the SQLite backup API) can still carry the bytes of a deleted row in
// its free pages; this copy cannot, so a player who deleted their data is not in any copy made
// after the delete (test/backup.spec-node.mjs checks the copy's raw bytes).
//
// The copy is one self-contained file (rollback-journal mode, no -wal or -shm beside it),
// readable by its owner only. It is written as "<copy path>.part", checked (integrity_check)
// and then renamed, so a half-written file never has the final name. An existing copy path is
// never overwritten.
//
// Uploading the copy and expiring old copies is the host's job (deploy/backup-to-bucket.sh and
// the bucket's 30-day lifecycle). This file touches the local disk only.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Copies the database at `dbFile` to `outFile`. Returns { file, bytes, tables: { name: rows } }. */
export function backupSqlite(dbFile, outFile) {
  if (typeof dbFile !== 'string' || dbFile === ':memory:' || !existsSync(dbFile)) throw Error('No database file at ' + dbFile);
  if (typeof outFile !== 'string' || !outFile) throw Error('Give the path to write the copy to.');
  if (path.resolve(outFile) === path.resolve(dbFile)) throw Error('The copy path is the database itself.');
  if (existsSync(outFile)) throw Error('The copy path already exists (it is never overwritten): ' + outFile);
  if (!existsSync(path.dirname(path.resolve(outFile)))) throw Error('The folder for the copy does not exist: ' + path.dirname(outFile));

  const part = outFile + '.part';
  rmSync(part, { force: true }); // (left by a run that was stopped half-way)
  try {
    const source = new DatabaseSync(dbFile, { readOnly: true });
    try {
      source.exec('PRAGMA busy_timeout = 10000');
      source.prepare('VACUUM INTO ?').run(part);
    } finally { source.close(); }
    chmodSync(part, 0o600);

    const copy = new DatabaseSync(part, { readOnly: true });
    let tables;
    try {
      const check = copy.prepare('PRAGMA integrity_check').all().map((row) => row.integrity_check);
      if (check.length !== 1 || check[0] !== 'ok') throw Error('The copy failed its integrity check: ' + check.slice(0, 3).join('; '));
      const names = copy.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all();
      tables = Object.fromEntries(names.map(({ name }) => [name, Number(copy.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n)]));
    } finally { copy.close(); }

    renameSync(part, outFile);
    return { file: outFile, bytes: statSync(outFile).size, tables };
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dbFile, outFile, ...rest] = process.argv.slice(2);
  if (!dbFile || !outFile || rest.length) {
    console.error('Usage: node server/leaderboard/backup.mjs <sqlite file> <copy path>');
    process.exit(2);
  }
  try {
    console.log(JSON.stringify(backupSqlite(dbFile, outFile)));
  } catch (error) {
    console.error('Backup failed: ' + error.message);
    process.exit(1);
  }
}
