// A page opened before a release must still find its own build's files (keep-old-builds.mjs), against a loopback site.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { choose, keepOldBuilds, LIST, KEEP_HOURS, MAX_BYTES } from './keep-old-builds.mjs';

const HOUR = 3600_000;

/** Releases one after another: each is built in a fresh folder, then served as the live site. */
async function site(t) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'keep-old-'));
  let live = null;
  const server = http.createServer(async (request, response) => {
    const body = live && await fs.readFile(path.join(live, new URL(request.url, 'http://x').pathname)).catch(() => null);
    response.statusCode = body ? 200 : 404;
    response.end(body ?? '');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(async () => { server.close(); await fs.rm(root, { recursive: true, force: true }); });
  let n = 0;
  return {
    live: () => live,
    async release(files, options) {
      const dir = path.join(root, String(n++));
      for (const [name, text] of Object.entries({ 'index.html': 'page ' + n, ...files })) {
        await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
        await fs.writeFile(path.join(dir, name), text);
      }
      const result = await keepOldBuilds(dir, `http://127.0.0.1:${server.address().port}/`, { pause: 1, ...options });
      live = dir;
      return { ...result, assets: (await fs.readdir(path.join(dir, 'assets'))).sort() };
    },
  };
}

test('files of earlier builds stay for a day after the release that replaced them, then go', async (t) => {
  const s = await site(t);
  const first = await s.release({ 'assets/a-1.js': 'a1', 'assets/same-1.js': 's' }, { now: 0 });
  assert.equal(first.warnings.length, 1, 'the first release finds no list and says so');
  assert.deepEqual((await s.release({ 'assets/a-2.js': 'a2', 'assets/same-1.js': 's' }, { now: 10 * HOUR })).assets, ['a-1.js', 'a-2.js', 'same-1.js']);
  assert.equal(await fs.readFile(path.join(s.live(), 'assets/a-1.js'), 'utf8'), 'a1');
  const third = await s.release({ 'assets/a-3.js': 'a3', 'assets/same-1.js': 's' }, { now: 34 * HOUR });
  assert.deepEqual(third.assets, ['a-1.js', 'a-2.js', 'a-3.js', 'same-1.js'], 'a-1 was replaced 24 h ago, not when it was built');
  assert.deepEqual(third.warnings, []);
  assert.deepEqual((await s.release({ 'assets/a-4.js': 'a4', 'assets/same-1.js': 's' }, { now: (10 + KEEP_HOURS) * HOUR })).assets, ['a-2.js', 'a-3.js', 'a-4.js', 'same-1.js']);
});

test('a file that comes back in a new build counts as new again', async (t) => {
  const s = await site(t);
  await s.release({ 'assets/a-1.js': 'a1' }, { now: 0 });
  await s.release({ 'assets/a-2.js': 'a2' }, { now: HOUR });
  await s.release({ 'assets/a-1.js': 'a1' }, { now: 2 * HOUR });
  assert.equal(JSON.parse(await fs.readFile(path.join(s.live(), LIST), 'utf8')).files['assets/a-1.js'].replaced, null);
});

test('over the size limit, the longest-replaced files go first', () => {
  const live = { 'assets/old.js': { bytes: 40, replaced: 1 }, 'assets/new.js': { bytes: 40, replaced: 2 }, 'assets/live.js': { bytes: 40, replaced: null } };
  const r = choose({ live, built: new Set(), builtBytes: 100, now: 3, maxBytes: 185 });
  assert.deepEqual(r.kept.map(([name]) => name), ['assets/live.js', 'assets/new.js']);
  assert.equal(r.dropped, 1);
  assert.equal(r.totalBytes, 180);
  assert.ok(MAX_BYTES < 1_000_000_000);
});

test('the live list cannot write outside assets/', () => {
  const f = { bytes: 1, replaced: null };
  const live = { '../x.js': f, 'assets/../index.html': f, 'assets/..': f, '/etc/x': f, 'index.html': f, 'assets/ok-1.js': f };
  assert.deepEqual(choose({ live, built: new Set(), builtBytes: 0, now: 0 }).kept.map(([name]) => name), ['assets/ok-1.js']);
});

test('a file that is damaged or gone is left out with a warning, and the release goes on', async (t) => {
  const s = await site(t);
  await s.release({ 'assets/bad-1.js': 'one', 'assets/gone-1.js': 'two', 'assets/ok-1.js': 'three' }, { now: 0 });
  await fs.writeFile(path.join(s.live(), 'assets/bad-1.js'), 'xxx');
  await fs.rm(path.join(s.live(), 'assets/gone-1.js'));
  const r = await s.release({ 'assets/b-2.js': 'b' }, { now: 1 });
  assert.deepEqual(r.assets, ['b-2.js', 'ok-1.js']);
  assert.equal(r.warnings.length, 2);
});

test('the release job adds them before it packs the site', () => {
  const workflow = readFileSync(new URL('../../../.github/workflows/waterfront-pages.yml', import.meta.url), 'utf8');
  const keep = workflow.indexOf('keep-old-builds.mjs "$RUNNER_TEMP/site" https://fogcity.fun/');
  assert.ok(keep > workflow.indexOf('stamp-pages.mjs') && keep < workflow.indexOf('upload-pages-artifact@'));
});
