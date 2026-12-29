import test from 'node:test';
import assert from 'node:assert/strict';
import { createFailedFiles } from './failed-files.mjs';

test('a refused file that arrives on a later try is not a failure; one that never arrives is', () => {
  let t = 0;
  const files = createFailedFiles({ now: () => t, graceMs: 100 });
  assert.equal(files.see(503, '/a.js'), null);
  assert.equal(files.see(503, '/b.js'), null);
  t = 90;
  files.see(503, '/b.js'); // (a second refusal does not restart its time)
  files.see(200, '/a.js');
  assert.deepEqual(files.failed(), []);
  assert.deepEqual(files.failed(true), ['503 /b.js']);
  t = 101;
  assert.deepEqual(files.failed(), ['503 /b.js']);
  assert.deepEqual(files.recovered, ['503 /a.js']);
});

test('a missing file is a failure at once', () => {
  assert.equal(createFailedFiles().see(404, '/a.js'), '404 /a.js');
});

test('a dropped connection waits for a later try like a refused file; another network failure is one at once', () => {
  let t = 0;
  const files = createFailedFiles({ now: () => t, graceMs: 100 });
  assert.equal(files.lost('net::ERR_CONNECTION_CLOSED', '/a.glb'), null);
  assert.equal(files.lost('net::ERR_CONNECTION_RESET', '/b.glb'), null);
  files.see(200, '/a.glb');
  t = 101;
  assert.deepEqual(files.failed(), ['net::ERR_CONNECTION_RESET /b.glb']);
  assert.deepEqual(files.recovered, ['net::ERR_CONNECTION_CLOSED /a.glb']);
  assert.equal(files.lost('net::ERR_CERT_DATE_INVALID', '/c.glb'), 'net::ERR_CERT_DATE_INVALID /c.glb');
  assert.equal(files.lost('net::ERR_NAME_NOT_RESOLVED', '/c.glb'), 'net::ERR_NAME_NOT_RESOLVED /c.glb');
});
