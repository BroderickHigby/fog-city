// Run by pnpm test:waterfront in CI.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { addressOf, CONNECT_MS, ask, first, isPage, wait } from './two-step-release.mjs';

const folder = () => fs.mkdtemp(path.join(os.tmpdir(), 'two-steps-'));
async function site(files) {
  const dir = await folder();
  for (const [name, text] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true }); await fs.writeFile(path.join(dir, name), text); }
  return dir;
}
const OLD = { 'index.html': 'old page: a1', 'release.json': '{"revision":"old"}', 'assets/a1.js': 'one' };
const NEW = { 'index.html': 'new page: a2', 'race/index.html': 'race', 'release.json': '{"revision":"new"}', 'assets/a1.js': 'one', 'assets/a2.js': 'two', 'city.glb': 'x' };
const answers = (files) => async (_, name) => (name in files ? { status: 200, bytes: Buffer.from(files[name]) } : { status: 404, bytes: Buffer.from('') });
const read = (dir, name) => fs.readFile(path.join(dir, name), 'utf8');
const quick = { address: 'http://x/', quietMs: 0, restMs: 0, log() {} };

test('the first step has the new files and the pages of the build before', async () => {
  const dir = path.join(await folder(), 'first');
  assert.deepEqual(await first({ site: await site(NEW), address: 'http://x/', dir, asking: answers(OLD) }), { kept: ['index.html', 'release.json'], fresh: ['race/index.html'] });
  assert.equal(await read(dir, 'index.html'), OLD['index.html']);
  assert.equal(await read(dir, 'release.json'), OLD['release.json']);
  for (const name of ['assets/a1.js', 'assets/a2.js', 'city.glb']) assert.equal(await read(dir, name), NEW[name]);
  await assert.rejects(read(dir, 'race/index.html'));
});

test('in every mix of machines a page finds its files (in one step it does not)', async () => {
  const dir = path.join(await folder(), 'first');
  await first({ site: await site(NEW), address: 'http://x/', dir, asking: answers(OLD) });
  const middle = Object.fromEntries(await Promise.all(['index.html', 'assets/a1.js', 'assets/a2.js'].map(async (n) => [n, await read(dir, n)])));
  const works = (page, files) => `assets/${page['index.html'].slice(-2)}.js` in files;
  for (const [a, b] of [[OLD, middle], [middle, OLD], [middle, NEW], [NEW, middle]]) assert.ok(works(a, b));
  assert.equal(works(NEW, OLD), false);
});

test('a site that answers with an error stops the release before anything goes out', async () => {
  await assert.rejects(first({ site: await site(NEW), address: 'http://x/', dir: path.join(await folder(), 'first'), asking: async () => ({ status: 503, bytes: '' }) }), /answers 503/);
});

test('waits through a mix of old and new answers, and never ends while there are old ones', async () => {
  const dir = await site(NEW);
  let n = 0;
  const mixed = (until) => (...q) => answers(n++ < until && n % 3 ? OLD : NEW)(...q);
  const r = await wait({ ...quick, site: dir, asking: mixed(12) });
  assert.ok(r.old > 0 && n > 12);
  n = 0;
  await assert.rejects(wait({ ...quick, site: dir, limitMs: 1200, asking: mixed(Infinity) }), /not seen as the new site after 1\.2 s: \d+ old answers, the last one after [\d.]+ s, and 0 questions without an answer$/);
});

test('a question without an answer is not called an old answer, and the wait does not end on it', async () => {
  const dir = await site(NEW), lines = [];
  // (what Node says when no address connected in time: an error with a code and no words, as in the release of 005b0f0b)
  const mute = async () => { throw Object.assign(new AggregateError([]), { code: 'ETIMEDOUT' }); };
  await assert.rejects(wait({ ...quick, site: dir, limitMs: 700, asking: mute, log: (l) => lines.push(l) }), /: 0 old answers, and [1-9]\d* questions without an answer \(ETIMEDOUT\)$/);
  assert.match(lines[0], /^[\d.]+ s: \d+ questions without an answer, for example \S+ \(ETIMEDOUT\)$/);
  let n = 0;
  const r = await wait({ ...quick, site: dir, asking: (...q) => (n++ < 4 ? mute() : answers(NEW)(...q)) });
  assert.deepEqual([r.old, r.lastOldAt, r.silent], [0, null, 4]);
});

test('pages are asked at the addresses visitors use, each time on a new connection', async () => {
  assert.deepEqual(['index.html', 'race/index.html', 'faq.html', 'assets/a.js'].map(addressOf), ['', 'race/', 'faq', 'assets/a.js']);
  assert.deepEqual(['race/index.html', 'release.json', 'release-files.json', 'assets/a.js'].map(isPage), [true, true, false, false]);
  let connections = 0;
  const server = http.createServer((q, s) => s.end(q.url.split('?')[0])).on('connection', () => { connections++; });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${server.address().port}/`;
  for (let i = 0; i < 3; i++) assert.equal((await ask(address, 'race/index.html')).bytes.toString(), '/race/');
  assert.equal(connections, 3);
  assert.ok(CONNECT_MS >= 3000, 'a lost first packet is sent again after 1 s, and once more after 3 s');
  server.close();
});

test('the release job waits for the files before the pages go out, and its visit is as strict as before', () => {
  const job = readFileSync(new URL('../../../.github/workflows/waterfront-pages.yml', import.meta.url), 'utf8'), release = readFileSync(new URL('../../../deploy/cloudflare/release.sh', import.meta.url), 'utf8');
  assert.match(job, /bash deploy\/cloudflare\/release\.sh "\$RUNNER_TEMP\/site" "\$name"/);
  assert.match(job, /run: node scripts\/qa\/waterfront\/live\.mjs "\$\{\{ steps\.deploy\.outputs\.url \}\}" "\$RUNNER_TEMP\/preview-probe" "\$GITHUB_SHA"/);
  assert.match(release, /steps" first[^\n]+\ndeploy "\$work\/first"\nnode "\$steps" wait "\$work\/first" "\$url"\ndeploy "\$site"\nnode "\$steps" wait "\$site"/);
});
