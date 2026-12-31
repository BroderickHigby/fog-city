// A release on Cloudflare reaches its machines one after the other. Until all have it, a visitor can get the new page from one machine
// and ask another, which still has the build before, for the page's files: 404, and the game does not start (4 of 12 releases of the
// preview on 2026-12-29). The old page never has this fault, because a release keeps the files of earlier builds (keep-old-builds.mjs).
// So the release goes out in two steps: first the new files with the pages of the build before, then, when they are there, the new pages.
//   node scripts/qa/waterfront/two-step-release.mjs first <new site> <address> <dir>  makes the site of the first step in <dir>
//   node scripts/qa/waterfront/two-step-release.mjs wait <site> <address>             waits until every answer comes from <site>
// The Cloudflare job of waterfront-pages.yml uses both. One machine in one place asks, so REST_MS more is waited for the other places.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LIST } from './keep-old-builds.mjs';

/** Every question must be answered from the new site for this long, without a break. */
export const QUIET_MS = 30_000;
/** Then this much longer, for places this machine does not ask. */
export const REST_MS = 30_000;
/** The release stops as failed when the site is not the new one after this time. */
export const LIMIT_MS = 5 * 60_000;
/** So long may one address take to connect. Node's own limit is 250 ms, and on a busy network every question then failed (2026-12-30). */
export const CONNECT_MS = 5_000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The files that name a build's other files, or say which build this is. All others may be there early without harm. */
export const isPage = (name) => name.endsWith('.html') || name === 'release.json';

/** The address of a file: Cloudflare gives <folder>/index.html at <folder>/, and page.html at page (html_handling in wrangler.jsonc). */
export const addressOf = (name) => name.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');

async function names(dir) {
  const all = await fs.readdir(dir, { recursive: true, withFileTypes: true });
  return all.filter((f) => f.isFile()).map((f) => path.relative(dir, path.join(f.parentPath, f.name)).split(path.sep).join('/'));
}

/** A question on a connection of its own, past every cache on the way. */
export async function ask(site, name) {
  const url = new URL(addressOf(name), site);
  url.searchParams.set('step', `${Date.now()}-${Math.random()}`);
  return new Promise((done, fail) => {
    const headers = { 'cache-control': 'no-cache' };
    const request = (url.protocol === 'http:' ? http : https).get(url, { agent: false, headers, autoSelectFamilyAttemptTimeout: CONNECT_MS, signal: AbortSignal.timeout(20_000) }, (r) => {
      const parts = [];
      r.on('data', (part) => parts.push(part)).on('end', () => done({ status: r.statusCode, bytes: Buffer.concat(parts) })).on('error', fail);
    });
    request.on('error', fail);
  });
}

/** The site of the first step: <dir> gets every file of the new site (as links), but its pages are those the address gives now. */
export async function first({ site, address, dir, asking = ask }) {
  assert.deepEqual(await fs.readdir(dir).catch(() => []), [], `${dir} is not empty`);
  const kept = [], fresh = [];
  for (const name of await names(site)) {
    const to = path.join(dir, name);
    await fs.mkdir(path.dirname(to), { recursive: true });
    if (!isPage(name)) { await fs.link(path.join(site, name), to); continue; }
    const now = await asking(address, name);
    // (a page the site does not have yet stays away until the second step)
    if (now.status === 404) { fresh.push(name); continue; }
    assert.equal(now.status, 200, `${name} answers ${now.status}`);
    await fs.writeFile(to, now.bytes);
    kept.push(name);
  }
  return { kept, fresh };
}

/** Waits until every answer is the file of <site>, again and again for quietMs. A question without an answer proves nothing: the wait goes on,
 *  and it is counted apart from the old answers. Returns the seconds and both counts. */
export async function wait({ site, address, quietMs = QUIET_MS, restMs = REST_MS, limitMs = LIMIT_MS, asking = ask, log = console.log }) {
  const all = await names(site);
  const list = JSON.parse(await fs.readFile(path.join(site, LIST), 'utf8').catch(() => '{}'));
  const newest = Object.entries(list.files ?? {}).filter(([name, f]) => f.replaced == null && all.includes(name)).map(([name]) => name);
  const pages = all.filter(isPage), assets = (newest.length ? newest : all.filter((n) => /^assets\//.test(n))).filter((n) => /\.(js|css)$/.test(n));
  const want = new Map(await Promise.all([...pages, ...assets].map(async (n) => [n, sha(await fs.readFile(path.join(site, n)))])));
  const start = Date.now();
  let quiet = null, old = 0, silent = 0, asked = 0, last = null, why = '';
  while (Date.now() - start < limitMs) {
    // each round: every page, and forty of the code files, other ones each time
    const some = Array.from({ length: Math.min(40, assets.length) }, (_, i) => assets[(asked + i) % assets.length]);
    const wrong = (await Promise.all([...new Set([...pages, ...some])].map(async (name) => {
      const got = await asking(address, name).catch((error) => ({ failed: error.code || error.message || error.name }));
      return got.status === 200 && sha(got.bytes) === want.get(name) ? null : { ...got, name };
    }))).filter(Boolean);
    asked += some.length;
    if (wrong.length) {
      const stale = wrong.filter((w) => !w.failed), none = wrong.filter((w) => w.failed), at = (Date.now() - start) / 1000, said = [];
      old += stale.length; silent += none.length; quiet = null;
      if (stale.length) { last = at; said.push(`${stale.length} old answers, for example ${stale[0].status} ${stale[0].name}`); }
      if (none.length) { why = none[0].failed; said.push(`${none.length} questions without an answer, for example ${none[0].name} (${why})`); }
      log(`${at.toFixed(1)} s: ${said.join('; ')}`);
    } else quiet ??= Date.now();
    if (quiet !== null && Date.now() - quiet >= quietMs && asked >= assets.length) {
      await sleep(restMs);
      return { seconds: (Date.now() - start) / 1000, old, lastOldAt: last, silent };
    }
    await sleep(500);
  }
  throw Error(`${address} was not seen as the new site after ${limitMs / 1000} s: ${old} old answers${old ? `, the last one after ${last.toFixed(1)} s` : ''}, and ${silent} questions without an answer${silent ? ` (${why})` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [step, site, address, dir] = process.argv.slice(2);
  if (step === 'first' && dir) console.log('First step:', JSON.stringify(await first({ site, address, dir })));
  else if (step === 'wait' && address) console.log('All answers are from the new site:', JSON.stringify(await wait({ site, address })));
  else { console.error('usage: two-step-release.mjs first <new site> <address> <dir> | wait <site> <address>'); process.exit(2); }
}
