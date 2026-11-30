// The QA notes endpoint: local only, one fixed folder, nothing outside it, dev server only.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createNotesHandler, insideRoot, refusal, urlParts, qaNotesPlugin, QA_NOTES_ROOT, QA_NOTES_PREFIX } from './notes-server.ts';
import { makeNote } from './note-record.ts';

const RIDE = '2026-11-29-test01';
const note = (index, at) => makeNote({
  ride: RIDE, index, createdAt: at, rideSeconds: 10, tag: 'gap', written: 'kerb missing', transcript: null,
  place: { street: 'Bay St', crossFrom: 'Laguna St', crossTo: 'Buchanan St', district: 'marina', districtName: 'Marina', lat: 37.8, lon: -122.43, x: 1, z: 2, heading: 0, rideMetre: 5, repeat: false },
  building: null, camera: { eye: [0, 2, 0], target: [0, 2, -30], fov: 64, view: 'ahead' }, weather: { id: 'clear', label: 'Clear afternoon' },
  files: { screenshot: 'screenshot.png', clip: null, voice: 'voice.webm' }, media: { clipSeconds: null, clipPreRollSeconds: null, voiceSeconds: 2, bytes: {} },
});

async function serve(root) {
  const handler = createNotesHandler({ root });
  const server = http.createServer((req, res) => handler(req, res, () => { res.statusCode = 404; res.end('next'); }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const call = (method, path, { body, headers = {} } = {}) => new Promise((resolveCall, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { 'x-qa-notes': '1', host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let data = ''; res.on('data', (d) => (data += d)); res.on('end', () => resolveCall({ status: res.statusCode, json: (() => { try { return JSON.parse(data); } catch { return data; } })() }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
  return { port, call, close: () => new Promise((r) => server.close(r)) };
}

test('the fixed folder is ~/workspace/ai-output/fog-city-qa-notes, and the plugin runs on the dev server only', () => {
  assert.equal(QA_NOTES_ROOT, resolve(homedir(), 'workspace/ai-output/fog-city-qa-notes'));
  const p = qaNotesPlugin();
  assert.equal(p.apply({}, { command: 'serve', mode: 'development', isPreview: false }), true);
  assert.equal(p.apply({}, { command: 'serve', mode: 'production', isPreview: true }), false);
  assert.equal(p.apply({}, { command: 'build', mode: 'production' }), false);
  assert.equal(typeof p.configureServer, 'function');
  assert.equal(p.configurePreviewServer, undefined);
});

test('path guard: names outside the patterns, encoded or dotted parts and escapes are refused', () => {
  const root = '/tmp/qa-root';
  assert.equal(insideRoot(root, RIDE, 'n001-123456', 'note.json'), `/tmp/qa-root/${RIDE}/n001-123456/note.json`);
  assert.equal(insideRoot(root, '..', 'etc'), null);
  assert.equal(insideRoot(root, '/etc/passwd'), null);
  assert.equal(insideRoot(root, ''), null);
  for (const bad of ['/__qa-notes/../x', '/__qa-notes/a/%2e%2e/b', '/__qa-notes/a\\b', '/__qa-notes/a//b', '/__qa-notes/./a', '/elsewhere/a']) assert.equal(urlParts(bad), null, bad);
  assert.deepEqual(urlParts(`${QA_NOTES_PREFIX}${RIDE}/n001-123456/note.json?x=1`), [RIDE, 'n001-123456', 'note.json']);
});

test('local only: another address, another host, a foreign origin or a missing header is refused', () => {
  const req = (over = {}) => ({ method: 'PUT', socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:5173', 'x-qa-notes': '1', ...over.headers }, ...over.top });
  assert.equal(refusal(req()), null);
  assert.equal(refusal({ ...req(), socket: { remoteAddress: '::ffff:127.0.0.1' } }), null);
  assert.match(refusal({ ...req(), socket: { remoteAddress: '192.168.1.20' } }), /only 127\.0\.0\.1/);
  assert.match(refusal({ ...req(), socket: { remoteAddress: '::1' } }), /only 127\.0\.0\.1/);
  assert.match(refusal(req({ headers: { host: 'evil.example:5173' } })), /host/);
  assert.match(refusal(req({ headers: { origin: 'https://evil.example' } })), /foreign origin/);
  assert.equal(refusal(req({ headers: { origin: 'http://127.0.0.1:5173' } })), null);
  assert.match(refusal(req({ headers: { 'sec-fetch-site': 'cross-site' } })), /same-origin/);
  assert.match(refusal(req({ headers: { 'x-qa-notes': undefined } })), /x-qa-notes/);
  assert.equal(refusal({ ...req({ headers: { 'x-qa-notes': undefined } }), method: 'GET' }), null);
});

test('saving a note writes its files and NOTES.md; delete moves it aside; nothing lands outside the folder', async () => {
  const base = mkdtempSync(join(tmpdir(), 'qa-notes-'));
  const root = join(base, 'notes');
  mkdirSync(root);
  const { call, close } = await serve(root);
  try {
    assert.equal((await call('GET', '/__qa-notes/status')).json.ok, true);
    assert.equal((await call('PUT', `/__qa-notes/${RIDE}/ride.json`, { body: JSON.stringify({ ride: RIDE, started: new Date(2026, 10, 29, 18).toISOString() }) })).status, 200);
    const a = note(1, new Date(2026, 10, 29, 18, 1, 2)), b = note(2, new Date(2026, 10, 29, 18, 3, 4));
    for (const n of [a, b]) {
      assert.equal((await call('PUT', `/__qa-notes/${RIDE}/${n.id}/screenshot.png`, { body: Buffer.from([137, 80, 78, 71]) })).status, 200);
      assert.equal((await call('PUT', `/__qa-notes/${RIDE}/${n.id}/voice.webm`, { body: 'opus' })).status, 200);
      const r = await call('PUT', `/__qa-notes/${RIDE}/${n.id}/note.json`, { body: JSON.stringify(n) });
      assert.equal(r.status, 200);
    }
    const md = readFileSync(join(root, RIDE, 'NOTES.md'), 'utf8');
    assert.match(md, /2 notes/);
    assert.ok(md.indexOf('## 1. Gap · Bay St at Laguna St (Marina)') > 0 && md.indexOf('## 2. Gap') > md.indexOf('## 1. Gap'));
    assert.deepEqual(readdirSync(join(root, RIDE, a.id)).sort(), ['note.json', 'screenshot.png', 'voice.webm']);
    // refusals
    const refused = async (method, path, body = 'x', headers = {}) => (await call(method, path, { body, headers })).status;
    assert.equal(await refused('PUT', `/__qa-notes/${RIDE}/${a.id}/NOTES.md`), 400);
    assert.equal(await refused('PUT', `/__qa-notes/${RIDE}/${a.id}/../../x.json`), 400);
    assert.equal(await refused('PUT', `/__qa-notes/${RIDE}/%2e%2e/note.json`), 400);
    assert.equal(await refused('PUT', `/__qa-notes/..%2f..%2fetc/n001-010203/note.json`), 400);
    assert.equal(await refused('PUT', `/__qa-notes/2026-11-29-other1/n009-010203/note.json`, JSON.stringify(a)), 400, 'note.json must match its folder');
    assert.equal(await refused('PUT', `/__qa-notes/${RIDE}/${a.id}/note.json`, 'x', { 'x-qa-notes': '' }), 403);
    assert.equal(await refused('PUT', `/__qa-notes/${RIDE}/${a.id}/note.json`, 'x', { origin: 'https://evil.example' }), 403);
    assert.equal(await refused('PUT', `/__qa-notes/${RIDE}/${a.id}/note.json`, 'x', { host: 'evil.example' }), 403);
    // a ride folder that is a link to elsewhere is refused
    mkdirSync(join(base, 'outside'));
    symlinkSync(join(base, 'outside'), join(root, '2026-11-29-linked'));
    assert.equal(await refused('PUT', `/__qa-notes/2026-11-29-linked/n001-010203/screenshot.png`), 400);
    assert.deepEqual(readdirSync(join(base, 'outside')), []);
    // delete the last note: moved to _deleted/, NOTES.md rewritten
    assert.equal((await call('DELETE', `/__qa-notes/${RIDE}/${b.id}`)).status, 200);
    assert.ok(!existsSync(join(root, RIDE, b.id)));
    assert.equal(readdirSync(join(root, RIDE, '_deleted')).length, 1);
    assert.match(readFileSync(join(root, RIDE, 'NOTES.md'), 'utf8'), /1 note\./);
    // nothing was written next to the root
    assert.deepEqual(readdirSync(base).sort(), ['notes', 'outside']);
    // other paths pass through to the dev server
    assert.equal((await call('GET', '/waterfront/')).json, 'next');
  } finally {
    await close();
    rmSync(base, { recursive: true, force: true });
  }
});
