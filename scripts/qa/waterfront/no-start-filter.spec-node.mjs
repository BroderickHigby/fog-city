// The recovery probe must reject invalid selections before opening a browser or starting a server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function run(t, only) {
  const dir = mkdtempSync(join(tmpdir(), 'no-start-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const folder = join(dir, 'qa/waterfront'), fixture = join(dir, 'node_modules/@playwright/test');
  mkdirSync(folder, { recursive: true });
  mkdirSync(fixture, { recursive: true });
  const script = join(folder, 'no-start.mjs');
  copyFileSync(new URL('./no-start.mjs', import.meta.url), script);
  writeFileSync(join(dir, 'serve-waterfront.mjs'), 'export function serveDir() { throw Error("unexpected server"); }');
  writeFileSync(join(fixture, 'package.json'), '{"type":"module","main":"index.js"}');
  writeFileSync(join(fixture, 'index.js'), `
    export const devices = {};
    export const chromium = { launch: () => ({ close() {}, newContext() { throw Error("fixture"); } }) };
  `);
  const result = spawnSync(process.execPath, [script, 'http://127.0.0.1/'], {
    env: { ...process.env, ONLY: only }, encoding: 'utf8', timeout: 5000,
  });
  assert.ifError(result.error);
  return result;
}

test('a typo or a mixed selection cannot silently shorten a recovery run', (t) => {
  for (const only of ['typo', 'no-3d,typo', ' , ']) {
    const result = run(t, only);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Invalid ONLY/);
    assert.equal(result.stdout, '');
  }
});

test('a valid subset exercises exactly the selected cases, ignoring spaces and duplicates', (t) => {
  const result = run(t, 'no-3d, game-script,no-3d');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL no-3d: fixture/);
  assert.match(result.stdout, /FAIL game-script: fixture/);
  assert.match(result.stdout, /FAIL: 2 of 2/);
});

test('without a filter all configured recovery faults run', (t) => {
  const result = run(t, undefined);
  assert.equal(run(t, '').stdout, result.stdout);
  assert.match(result.stdout, /FAIL silent-once: fixture/, 'those that get no answer too (issue 897)');
  assert.match(result.stdout, /FAIL: 21 of 21/);
});
