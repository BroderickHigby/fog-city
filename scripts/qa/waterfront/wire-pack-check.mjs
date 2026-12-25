#!/usr/bin/env node
// Prove that both pack paths of the inline loader (waterfront/build.mjs) give the same bytes.
//   node scripts/qa/waterfront/wire-pack-check.mjs --dist <waterfront build> [--port 4191] [--native webkit,firefox]
// Run 1 (gzip): plain Chromium. Run 2 (brotli): Chromium with a test shim that lets
// DecompressionStream accept 'brotli' (Chromium has no native Brotli stream yet). The shim
// hands the compressed bytes to Node's zlib, so the loader's own logic runs: codec choice,
// the .br.bin file names, the size check. Each run hashes the inflated street pack, street
// tables and walker packs in the page and compares them with the gzip files from disk.
// --native <engines>: also run the page's loader in Playwright's WebKit or Firefox with no shim and
// with the game's own scripts blocked (the loader is inline, so it still runs). The engine picks its
// codec itself; the hashes and the files asked for must match that codec. An engine that is not
// installed is reported and skipped.
import { chromium, firefox, webkit } from '@playwright/test';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { serveDir } from '../../serve-waterfront.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const dist = path.resolve(arg('dist', 'dist-waterfront'));
const port = Number(arg('port', 4191));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Expected: the gzip files, inflated. Their names come from the page's inline loader.
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
// The start-area packs come first; the rest of the street packs are fetched after the first frame.
const named = kind => html.match(new RegExp('(' + kind + '-[a-f0-9]{16})\\.bin'))?.[1];
const packs = { streets: named('streets-start'), tables: named('street-tables-start'),
  rest: named('streets-rest'), restTables: named('street-tables-rest') };
if (Object.values(packs).some(name => !name)) throw Error('The page names no start or rest packs: ' + JSON.stringify(packs));
const walks = JSON.parse(html.match(/(\[\{"file":"walk-0[^\]]*\])/)[1]).map(w => w.file.replace(/\.bin$/, ''));
const names = [...Object.values(packs), ...walks];
const expected = Object.fromEntries(names.map(n =>
  [n, sha(gunzipSync(fs.readFileSync(path.join(dist, 'assets', n + '.bin'))))]));

// Capture the loader's promises before main.js takes them and deletes the globals.
const capture = () => {
  let pack, extras;
  Object.defineProperty(window, '__fcOpeningPack', { configurable: true,
    get: () => pack, set: v => { pack = v; window.__t3Pack = v; } });
  Object.defineProperty(window, '__fcOpeningExtras', { configurable: true,
    get: () => extras, set: f => { extras = () => (window.__t3Extras = f()); } });
};
// The page starts its pack downloads only when the visitor picks how to play
// (window.__fcStartPacks, called by menu-starts/online.js). Start them here once.
const startPacks = () => window.__fcOpeningPack || window.__fcStartPacks?.();
const brotliShim = () => {
  const Native = window.DecompressionStream;
  window.DecompressionStream = function (format) {
    if (format !== 'brotli') return new Native(format);
    const chunks = [];
    return new TransformStream({
      transform: chunk => { chunks.push(chunk); },
      async flush(controller) {
        const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let at = 0;
        for (const c of chunks) { all.set(c, at); at += c.length; }
        let bin = '';
        for (let i = 0; i < all.length; i += 0x8000) bin += String.fromCharCode(...all.subarray(i, i + 0x8000));
        const out = await window.__t3Brotli(btoa(bin));
        controller.enqueue(Uint8Array.from(atob(out), c => c.charCodeAt(0)));
      },
    });
  };
};

const hashes = async () => {
  const hex = async b => b ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))]
    .map(x => x.toString(16).padStart(2, '0')).join('') : null;
  const { tables, rest, restTables, walks } = window.__t3Extras ?? window.__fcOpeningExtras();
  return { codec: window.__fcOpeningCodec, streets: await hex(await (window.__t3Pack ?? window.__fcOpeningPack)),
    tables: await hex(await tables), rest: await hex(await rest()), restTables: await hex(await restTables()),
    walks: await Promise.all(walks(null, Promise.resolve()).map(async w => hex(await w))), // (the detailed walkers in a worker, as at the first race)
    // The loading bar's plan must name the files this codec fetches.
    plan: (({ pack, first = {}, late = {} } = {}) => [pack?.[0], ...Object.keys(first), ...Object.keys(late)]
      .filter(name => /\/(streets|street-tables|walk-[01])-/.test(name ?? '')))(window.__fcOpeningPlan) };
};
const want = { streets: expected[packs.streets], tables: expected[packs.tables], rest: expected[packs.rest],
  restTables: expected[packs.restTables], walks: walks.map(w => expected[w]) };
// The page must take `codec` (null: its own choice), ask for that codec's six files and no raw pack, and get the same bytes.
// (a worker that cannot inflate falls back to the page: one file can be asked for twice)
function report(label, codec, got, fetched) {
  const packFiles = [...new Set(fetched.filter(p => /\/assets\/(streets|street-tables|walk-[01])-/.test(p)).map(p => path.basename(p)))];
  const ext = got.codec === 'brotli' ? '.br.bin' : '.bin';
  const ok = (codec ? got.codec === codec : ['gzip', 'brotli'].includes(got.codec)) &&
    got.streets === want.streets && got.tables === want.tables && got.rest === want.rest && got.restTables === want.restTables &&
    got.walks.every((h, i) => h === want.walks[i]) && packFiles.length === 6 &&
    got.plan.length > 0 && got.plan.every(f => f.endsWith(ext) && (ext === '.br.bin' || !f.endsWith('.br.bin'))) && packFiles.every(f => f.endsWith(ext) && (ext === '.br.bin' || !f.endsWith('.br.bin'))) &&
    !fetched.some(p => p.endsWith('/world.colliders.bin'));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: codec=${got.codec} files=${packFiles.join(',')}`);
  console.log(`  loading bar plan: ${got.plan.map(f => path.basename(f)).join(',')}`);
  console.log(`  streets ${got.streets?.slice(0, 16)} tables ${got.tables?.slice(0, 16)} rest ${got.rest?.slice(0, 16)} rest tables ${got.restTables?.slice(0, 16)} walks ${got.walks.map(h => h?.slice(0, 16)).join(',')}`);
  return ok;
}

const server = await serveDir(dist, port);
let failed = false;
try {
  for (const codec of ['gzip', 'brotli']) {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      const page = await browser.newPage();
      const fetched = [];
      page.on('request', r => fetched.push(new URL(r.url()).pathname));
      if (codec === 'brotli') {
        await page.exposeFunction('__t3Brotli', b64 => brotliDecompressSync(Buffer.from(b64, 'base64')).toString('base64'));
        await page.addInitScript(brotliShim);
      }
      await page.addInitScript(capture);
      await page.goto(`http://127.0.0.1:${port}/`);
      await page.evaluate(startPacks);
      await page.waitForFunction(() => window.__t3Pack && (window.__t3Extras || window.__fcOpeningExtras), null, { timeout: 120000 });
      failed = !report(codec, codec, await page.evaluate(hashes), fetched) || failed;
    } finally {
      await browser.close();
    }
  }
  for (const name of (arg('native', '') || '').split(',').filter(Boolean)) {
    const engine = { webkit, firefox, chromium }[name];
    let browser;
    try { browser = await engine.launch(); }
    catch (error) {
      // Skip an engine that is not installed; any other launch failure fails the check.
      const missing = /Executable doesn't exist|npx playwright install/.test(String(error.message));
      console.log(`${missing ? 'SKIP' : 'FAIL'} ${name} (native): ${String(error.message).split('\n')[0]}`);
      failed ||= !missing;
      continue;
    }
    try {
      const page = await browser.newPage();
      const fetched = [];
      page.on('request', r => fetched.push(new URL(r.url()).pathname));
      // Only the page and its packs: the inline loader runs, the game does not.
      await page.route('**/*', route => {
        const file = new URL(route.request().url()).pathname;
        return file === '/' || /\/assets\/[\w.-]+\.bin$/.test(file) ? route.continue() : route.abort();
      });
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
      await page.evaluate(startPacks);
      await page.waitForFunction(() => window.__fcOpeningPack && window.__fcOpeningExtras, null, { timeout: 120000 });
      const got = await page.evaluate(hashes);
      failed = !report(`${name} ${browser.version()} (native)`, null, got, fetched.filter(p => p.endsWith('.bin'))) || failed;
    } finally {
      await browser.close();
    }
  }
} finally {
  server.close();
}
process.exit(failed ? 1 : 0);
