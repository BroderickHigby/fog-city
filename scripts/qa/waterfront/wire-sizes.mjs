#!/usr/bin/env node
// Measure what a host really sends for the files of the web game's start.
//   node scripts/qa/waterfront/wire-sizes.mjs [--site https://fogcity.fun/] [--json out.json]
// For each start file it asks three times with curl (no --compressed, so the byte count is the body
// on the wire): Accept-Encoding "br, gzip" (a modern browser), "gzip" and "identity". It prints a
// Markdown table: Content-Encoding and bytes for each, plus cf-cache-status. File names come from
// the live page: index.html names the scripts and the street packs; the game scripts name the GLBs.
// Needs curl. Runs from a GitHub runner (.github/workflows/wire-sizes.yml): the cloud container cannot reach the site.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const site = new URL(arg('site', 'https://fogcity.fun/'));
const jsonOut = arg('json', null);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36';

function curl(url, encoding) {
  const out = execFileSync('curl', ['-sS', '-L', '--max-time', '120', '-A', UA, '-H', 'Accept-Encoding: ' + encoding,
    '-o', '/dev/null', '-D', '-', '-w', '\n__SIZE__ %{size_download} %{http_code}', url], { encoding: 'utf8', maxBuffer: 1 << 24 });
  // With -L every hop prints headers. Keep the last block.
  const blocks = out.split(/\r?\n\r?\n(?=HTTP\/)/);
  const last = blocks[blocks.length - 1];
  const header = name => (last.match(new RegExp('^' + name + ':\\s*(.*)$', 'im'))?.[1] ?? '').trim();
  const [, size, status] = out.match(/__SIZE__ (\d+) (\d+)/);
  return { status: Number(status), bytes: Number(size), encoding: header('content-encoding') || 'none',
    type: header('content-type'), cache: header('cf-cache-status'), cacheControl: header('cache-control') };
}
const text = url => execFileSync('curl', ['-sS', '-L', '--compressed', '--max-time', '120', '-A', UA, url], { encoding: 'utf8', maxBuffer: 1 << 28 });

const index = text(site.href);
const scripts = [...index.matchAll(/src="\.?\/?(assets\/[\w.-]+\.js)"/g)].map(m => m[1]);
const styles = [...index.matchAll(/href="\.?\/?(assets\/[\w.-]+\.css)"/g)].map(m => m[1]);
const code = scripts.map(s => text(new URL(s, site).href)).join('\n');
// Street packs: one citywide pack (older pages) or start and rest packs.
const packs = [...new Set([...index.matchAll(/(streets|street-tables)(-start|-rest)?-[a-f0-9]{16}/g)].map(m => m[0]))];
const walks = [...new Set([...index.matchAll(/"file":"(walk-[01]-[a-f0-9]{16})/g)].map(m => m[1]))];
const brotliCopies = /\.br\.bin/.test(index);
const find = pattern => code.match(pattern)?.[0];
const files = [
  ['index.html', ''],
  ...scripts.map(s => [s.replace(/-[\w-]{8}\.js$/, '-*.js'), s]),
  ...styles.slice(0, 1).map(s => [s.replace(/-[\w-]{8}\.css$/, '-*.css'), s]),
  ...[...packs, ...walks].flatMap(base => [
    [base.replace(/-[a-f0-9]{16}$/, '-*.bin'), 'assets/' + base + '.bin'],
    ...(brotliCopies ? [[base.replace(/-[a-f0-9]{16}$/, '-*.br.bin'), 'assets/' + base + '.br.bin']] : []),
  ]),
  ...[/foschia-spider-[\w-]+\.glb/, /ferry-preview-[\w-]+\.glb/, /walking-dog-[\w-]+\.glb/, /grid-fleet-[\w-]+\.glb/,
    /(?<![\w-])reflection-[\w-]+\.webp/, /race-grid-foschia-spider-day-[\w-]+\.webp/]
    .map(p => find(p)).filter(Boolean).map(name => [name.replace(/-[\w-]{8}(\.\w+)$/, '-*$1'), 'assets/' + name]),
  ['tiles/sf/street-detail.json', 'city-assets/tiles/sf/street-detail.json'],
  ['models/humanoid-vat.json', 'city-assets/models/humanoid-vat.json'],
  ['tiles/sf/t0_0.collider.json', 'city-assets/tiles/sf/t0_0.collider.json'],
];

const rows = [];
for (const [label, rel] of files) {
  const url = new URL(rel, site).href;
  const row = { label, path: rel || '/', br: curl(url, 'br, gzip'), gzip: curl(url, 'gzip'), identity: curl(url, 'identity') };
  rows.push(row);
}
const mb = n => (n / 1e6).toFixed(3);
console.log(`Site: ${site.href}  (${new Date().toISOString()})\n`);
console.log('| File | Type | br,gzip: enc | MB | gzip: enc | MB | identity MB | cf-cache | cache-control |');
console.log('|---|---|---|---:|---|---:|---:|---|---|');
for (const r of rows) {
  const bad = [r.br, r.gzip, r.identity].some(x => x.status !== 200) ? ' (HTTP ' + [r.br.status, r.gzip.status, r.identity.status].join('/') + ')' : '';
  console.log(`| ${r.label}${bad} | ${r.br.type} | ${r.br.encoding} | ${mb(r.br.bytes)} | ${r.gzip.encoding} | ${mb(r.gzip.bytes)} | ${mb(r.identity.bytes)} | ${r.br.cache} | ${r.br.cacheControl} |`);
}
// A start fetches one copy of each pack: the .bin (gzip) copy, or the .br.bin copy where the
// browser's DecompressionStream takes Brotli. Total each start apart.
const failedRows = rows.filter(r => [r.br, r.gzip, r.identity].some(x => x.status !== 200));
const isBrotliCopy = r => r.path.endsWith('.br.bin');
const isGzipCopy = r => brotliCopies && r.path.endsWith('.bin') && !isBrotliCopy(r) && /\/(streets|street-tables|walk-[01])-/.test(r.path);
const sum = (key, skip) => mb(rows.filter(r => !skip(r) && !failedRows.includes(r)).reduce((n, r) => n + r[key].bytes, 0));
const totals = skip => `br,gzip ${sum('br', skip)}  gzip ${sum('gzip', skip)}  identity ${sum('identity', skip)}`;
console.log(`\nTotal MB, gzip packs: ${totals(isBrotliCopy)}`);
if (brotliCopies) console.log(`Total MB, Brotli packs (Safari 18.4+, Firefox 147+): ${totals(isGzipCopy)}`);
if (failedRows.length) console.log(`\nINCOMPLETE: ${failedRows.length} file(s) did not answer 200 and are left out of the totals: ${failedRows.map(r => r.label).join(', ')}`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ site: site.href, at: new Date().toISOString(), rows }, null, 2));
if (failedRows.length) process.exitCode = 1;
