// node --test server/leaderboard/test/
// backup.mjs (a consistent copy of the SQLite file) and tools/floors.mjs (fastest time per
// course beside its floor). Temporary folders only: no network.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { backupSqlite } from '../backup.mjs';
import { COURSES } from '../courses.mjs';
import { openSqliteStore } from '../store/sqlite.mjs';
import { clock, formatFloors, readFloors } from '../tools/floors.mjs';

const backupTool = fileURLToPath(new URL('../backup.mjs', import.meta.url));
const floorsTool = fileURLToPath(new URL('../tools/floors.mjs', import.meta.url));

function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fog-city-backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function addPlayer(store, id, name, { email, times = {} } = {}) {
  await store.createPlayer({ id, name, nameKey: name.toLowerCase(), secretHash: 'hash-of-' + id, createdAt: 1_000 });
  if (email) await store.putEmail({ playerId: id, email, status: 'confirmed', consentAt: 1_000, consentVersion: '2026-11-30',
    confirmHash: 'confirm-' + id, unsubscribeHash: 'unsubscribe-' + id, confirmedAt: 2_000 });
  for (const [courseId, ms] of Object.entries(times)) await store.saveBest({ playerId: id, courseId, ms, at: 3_000 });
}

/** A live store with enough rows to fill several pages, plus two named players. */
async function liveStore(t, dir) {
  const file = path.join(dir, 'leaderboard.sqlite');
  const store = openSqliteStore(file);
  t.after(() => store.close().catch(() => {}));
  for (let i = 0; i < 200; i++) await addPlayer(store, 'filler' + i, 'Filler' + i, { times: { north: 70_000 + i } });
  await addPlayer(store, 'keeper', 'HarborKeeper', { email: 'keeper@example.test', times: { north: 61_250, wharf: 33_100 } });
  await addPlayer(store, 'leaver', 'ZebraQuartzRider', { email: 'needle-in-haystack@example.test', times: { north: 58_900, ggp: 95_000 } });
  return { file, store };
}

// (only the tables this spec fills: the store may gain others)
const known = ({ bests, emails, players, runs }) => ({ bests, emails, players, runs });

const rowsOf = (file, sql, ...args) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return db.prepare(sql).all(...args).map((row) => ({ ...row })); } finally { db.close(); }
};

test('the copy opens and holds the rows, while the server still has the database open', async (t) => {
  const dir = tempDir(t);
  const { file, store } = await liveStore(t, dir);
  const out = path.join(dir, 'copy.sqlite');
  const result = backupSqlite(file, out);

  assert.equal(result.file, out);
  assert.equal(result.bytes, statSync(out).size);
  assert.deepEqual(known(result.tables), { bests: 204, emails: 2, players: 202, runs: 0 });
  // One self-contained file, readable by its owner only; no part file is left.
  assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('copy')), ['copy.sqlite']);
  assert.equal(statSync(out).mode & 0o777, 0o600);
  assert.deepEqual(rowsOf(out, 'PRAGMA integrity_check'), [{ integrity_check: 'ok' }]);
  assert.deepEqual(rowsOf(out, 'PRAGMA journal_mode'), [{ journal_mode: 'delete' }]);

  // The copy opens as a store and answers like the live one.
  const copy = openSqliteStore(out);
  t.after(() => copy.close().catch(() => {}));
  assert.deepEqual(await copy.getPlayer('keeper'), await store.getPlayer('keeper'));
  assert.deepEqual(await copy.getEmail('keeper'), await store.getEmail('keeper'));
  assert.deepEqual(await copy.top('north', 5), await store.top('north', 5));
  assert.equal((await copy.top('north', 1))[0].name, 'ZebraQuartzRider');
  assert.deepEqual(await copy.getBest('leaver', 'ggp'), { playerId: 'leaver', courseId: 'ggp', ms: 95_000, at: 3_000 });

  // The copy is one moment: a write after it is in the live file and not in the copy.
  await addPlayer(store, 'late', 'LateArrival', { times: { north: 50_000 } });
  assert.equal((await store.top('north', 1))[0].name, 'LateArrival');
  assert.equal(rowsOf(out, 'SELECT COUNT(*) AS n FROM players WHERE id = ?', 'late')[0].n, 0);
});

test('a deleted player is not in a copy made after the delete: not as a row and not as bytes', async (t) => {
  const dir = tempDir(t);
  const { file, store } = await liveStore(t, dir);
  const before = path.join(dir, 'before.sqlite');
  backupSqlite(file, before);
  assert.equal(rowsOf(before, 'SELECT name FROM players WHERE id = ?', 'leaver')[0].name, 'ZebraQuartzRider');
  assert.ok(readFileSync(before).includes('needle-in-haystack@example.test'));

  assert.equal(await store.deletePlayer('leaver'), true);
  const after = path.join(dir, 'after.sqlite');
  const result = backupSqlite(file, after);

  assert.deepEqual(known(result.tables), { bests: 202, emails: 1, players: 201, runs: 0 });
  for (const [table, column] of [['players', 'id'], ['bests', 'player_id'], ['emails', 'player_id'], ['runs', 'player_id']])
    assert.equal(rowsOf(after, `SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, 'leaver')[0].n, 0, table);
  // Nothing of the player is left in the file's bytes either (no free page carries the old rows).
  const bytes = readFileSync(after);
  for (const trace of ['needle-in-haystack@example.test', 'ZebraQuartzRider', 'zebraquartzrider', 'hash-of-leaver', 'confirm-leaver', 'unsubscribe-leaver'])
    assert.ok(!bytes.includes(trace), trace);
  // The other players are untouched.
  assert.ok(bytes.includes('keeper@example.test'));
  assert.equal(rowsOf(after, 'SELECT name FROM players WHERE id = ?', 'keeper')[0].name, 'HarborKeeper');
});

test('the copy never overwrites, never changes the source, and a failed run leaves no part file', async (t) => {
  const dir = tempDir(t);
  const { file, store } = await liveStore(t, dir);
  await store.close();
  const sourceBefore = readFileSync(file);

  // A closed database (no -wal beside it) copies too, and the source's bytes do not change.
  const out = path.join(dir, 'copy.sqlite');
  backupSqlite(file, out);
  assert.deepEqual(readFileSync(file), sourceBefore);
  assert.throws(() => backupSqlite(file, out), /already exists/);
  assert.throws(() => backupSqlite(file, file), /is the database itself/);
  assert.throws(() => backupSqlite(path.join(dir, 'missing.sqlite'), path.join(dir, 'x.sqlite')), /No database file/);
  assert.throws(() => backupSqlite(file, path.join(dir, 'no-such-folder', 'x.sqlite')), /folder for the copy does not exist/);

  const notADatabase = path.join(dir, 'notes.sqlite');
  writeFileSync(notADatabase, 'this is not a database, only some text that is long enough to be read as a header\n'.repeat(4));
  assert.throws(() => backupSqlite(notADatabase, path.join(dir, 'bad.sqlite')));
  assert.ok(!existsSync(path.join(dir, 'bad.sqlite')));
  assert.ok(!existsSync(path.join(dir, 'bad.sqlite.part')));
});

test('the backup command prints one line of JSON and fails with a message', async (t) => {
  const dir = tempDir(t);
  const { file } = await liveStore(t, dir);
  const out = path.join(dir, 'cli.sqlite');
  const printed = JSON.parse(execFileSync(process.execPath, ['--no-warnings', backupTool, file, out], { encoding: 'utf8' }));
  assert.equal(printed.file, out);
  assert.equal(printed.tables.players, 202);
  const again = spawnSync(process.execPath, ['--no-warnings', backupTool, file, out], { encoding: 'utf8' });
  assert.equal(again.status, 1);
  assert.match(again.stderr, /^Backup failed: The copy path already exists/);
  assert.equal(spawnSync(process.execPath, ['--no-warnings', backupTool, file], { encoding: 'utf8' }).status, 2);
});

test('floors: the fastest stored time for each course beside its floor', async (t) => {
  const dir = tempDir(t);
  const { file, store } = await liveStore(t, dir);
  await addPlayer(store, 'old', 'OldCourseFan', { times: { retired: 12_345 } });
  const rows = readFloors(file);

  assert.deepEqual(rows.map((r) => r.courseId), [...Object.keys(COURSES), 'retired']);
  const by = Object.fromEntries(rows.map((r) => [r.courseId, r]));
  assert.deepEqual(by.north, { courseId: 'north', name: COURSES.north.name, floorMs: COURSES.north.floorMs, fastestMs: 58_900, players: 202,
    overFloorMs: 58_900 - COURSES.north.floorMs });
  assert.deepEqual(by.wharf, { courseId: 'wharf', name: COURSES.wharf.name, floorMs: COURSES.wharf.floorMs, fastestMs: 33_100, players: 1,
    overFloorMs: 33_100 - COURSES.wharf.floorMs });
  assert.deepEqual(by.alamo, { courseId: 'alamo', name: COURSES.alamo.name, floorMs: COURSES.alamo.floorMs, fastestMs: null, players: 0, overFloorMs: null });
  assert.deepEqual(by.retired, { courseId: 'retired', name: '(not in courses.mjs)', floorMs: null, fastestMs: 12_345, players: 1, overFloorMs: null });

  // The same numbers from a backup copy, and from the command.
  const copy = path.join(dir, 'copy.sqlite');
  backupSqlite(file, copy);
  assert.deepEqual(readFloors(copy), rows);
  const printed = execFileSync(process.execPath, ['--no-warnings', floorsTool, copy], { encoding: 'utf8' });
  assert.equal(printed, formatFloors(rows) + '\n');
  const lines = printed.trimEnd().split('\n');
  assert.equal(lines.length, 1 + rows.length);
  assert.match(lines[0], /^course\s+name\s+floor\s+fastest\s+over floor\s+players$/);
  const north = lines.find((line) => line.startsWith('north '));
  assert.ok(north.includes(COURSES.north.name) && north.includes(clock(COURSES.north.floorMs)) && north.includes('0:58.900') && north.endsWith(' 202'), north);
  assert.match(lines.at(-1), /^retired\s+\(not in courses\.mjs\)\s+-\s+0:12\.345\s+-\s+1$/);

  assert.equal(spawnSync(process.execPath, ['--no-warnings', floorsTool], { encoding: 'utf8' }).status, 2);
  const missing = spawnSync(process.execPath, ['--no-warnings', floorsTool, path.join(dir, 'missing.sqlite')], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^Could not read the times: No database file/);
});

test('floors: times print as minutes, seconds and milliseconds, and a time under the floor shows as negative', () => {
  assert.equal(clock(62_345), '1:02.345');
  assert.equal(clock(45_000), '0:45.000');
  assert.equal(clock(605_007), '10:05.007');
  assert.equal(clock(null), '-');
  const text = formatFloors([{ courseId: 'x', name: 'X', floorMs: 45_000, fastestMs: 44_500, players: 3, overFloorMs: -500 }]);
  assert.match(text.split('\n')[1], /^x\s+X\s+0:45\.000\s+0:44\.500\s+-0\.500 s\s+3$/);
});
