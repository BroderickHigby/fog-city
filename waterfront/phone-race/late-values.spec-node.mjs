// What an async function learns after a wait must reach the functions that run in every frame (scripts/qa/waterfront/late-values.mjs says
// why it does not in Safari's engine). The small race stood still at "1" for ever, once in fifty starts on a quick line.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { lateValues } from '../../scripts/qa/waterfront/late-values.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const names = (text) => lateValues(text).map((it) => it.name);

/** Looked at by hand: no function that runs often keeps the old value of these. */
const FINE = {
  'waterfront/main.js': ['car', 'pos', 'previous'], // (every tick or frame of the game writes them again, from an inner function)
  'waterfront/world.mjs': ['startArea', 'tableArea', 'restNow', 'partTables', 'pack', // (read once or twice in a whole start)
    'grounds'], // (both worlds have the same heights)
};

test('the ways of writing it that kept the old value in Safari’s engine are found', () => {
  assert.deepEqual(names(`async function start() { let ready = false; const frame = () => !ready; await files(); ready = true; }`), ['ready']);
  assert.deepEqual(names(`async function start() { let city = null; function frame() { return city?.size; } city = await files(); }`), ['city']);
  assert.deepEqual(names(`const start = async () => { let n = 0; const frame = () => n; for (const it of all) { await it; n++; } };`), ['n']);
  assert.deepEqual(names(`class Game { async start() { { let on = false; this.frame = () => on; await files(); if (more) { on = true; } } } }`), ['on']);
  assert.deepEqual(names(`function* steps() { let part = 1; const bar = () => part; yield; part = 2; }`), ['part']);
  assert.deepEqual(names(`async function start() { let a = 0; const frame = () => a; await files(); ({ a } = { a: 1 }); }`), ['a']);
});

test('the ways that were right in it pass', () => {
  assert.deepEqual(names(`async function start() { const run = { ready: false }; const frame = () => !run.ready; await files(); run.ready = true; }`), [], 'a field of an object');
  assert.deepEqual(names(`async function start() { let ready = false; const frame = () => !ready, set = () => { ready = true; }; await files(); set(); }`), [], 'set by an inner function');
  assert.deepEqual(names(`async function start() { let ready = false; const frame = () => !ready; files().then(() => { ready = true; }); }`), [], 'set in then()');
  assert.deepEqual(names(`let ready = false; const frame = () => !ready; async function start() { await files(); ready = true; }`), [], 'a variable outside');
  assert.deepEqual(names(`async function start() { let a = 1; const frame = () => a; a = 2; await files(); }`), [], 'set before the wait');
  assert.deepEqual(names(`async function start() { let a = 1; await files(); a = 2; return () => a; }`), [], 'nobody could read it before');
  assert.deepEqual(names(`function* steps() { for (let i = 0; i < 9; i++) { list.push(() => i); yield; } for (const it of all) { let a = it; yield; a = 2; run(() => a); } }`), [], 'new in each turn of a loop');
});

test('no function of the game waits for a value that can stay old in Safari’s engine', () => {
  const files = execFileSync('git', ['ls-files', 'waterfront/*.js', 'waterfront/*.mjs', 'src/*.ts'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 }).split('\n').filter((it) => it && !/\.(spec-node|test|d)\.\w+$|\/tools\//.test(it));
  assert.ok(files.length > 1000, 'the files of the game');
  const found = [];
  for (const file of files) {
    let text = ''; try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch { continue; } // (deleted and not yet committed)
    if (!/\bawait\b|\byield\b/.test(text)) continue;
    for (const it of lateValues(text, file)) if (!FINE[file]?.includes(it.name)) found.push(`${file}:${it.line} "${it.name}" is set after a wait at line ${it.set.join(', ')} and read at line ${it.read.join(', ')}: make it a field of an object, or let a small inner function set it`);
  }
  assert.deepEqual(found, []);
});
