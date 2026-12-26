#!/usr/bin/env node
// The built, bundled waterfront game for play (not for the agents' dev captures):
//
//   node scripts/build-waterfront.mjs [outDir=dist-waterfront] [--bundle-only] [--no-minify]   (--bundle-only: code changed, models
//   did not; --no-minify: readable names for a CPU profile)
//   node scripts/serve-waterfront.mjs [outDir=dist-waterfront] [port=4173]   then open http://127.0.0.1:4173/
//
// 1. vite build of waterfront/index.html: one minified bundle split into a few chunks, instead of
//    some 700 script files the dev server sends one by one. The glb files the code imports are
//    compressed on the way out (scripts/assets/compress-glb.mjs).
// 2. city-assets/: the checkout's public/ as the game reads it (CITY_ASSET_ROOT), copied as APFS
//    clones (no disk used for unchanged files), every glb replaced by its compressed form; the
//    source files in public/ are not touched.
// 3. A .gz (and a .br when brotli does better) beside each large binary and JSON file that gzip makes
//    10 % smaller or more: the server sends the best one the browser takes (Content-Encoding br or
//    gzip), as a web host serves precompressed files (nginx gzip_static / brotli_static).
// 4. A size report: build/size.json (bytes and files of the bundle and of city-assets).
// Repeatable: compressed models are cached by content in node_modules/.cache/fogcity-glb/.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants as fsc, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, lstatSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlib, gzipSync } from 'node:zlib';
import { compressGlb } from './assets/compress-glb.mjs';
import { shuffleBytes } from '../src/io/assets.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundleOnly = process.argv.includes('--bundle-only'); // keep an earlier build's city-assets/ (code changes only)
const out = path.resolve(ROOT, process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist-waterfront');
if (out === ROOT || ROOT.startsWith(out + path.sep) || out.startsWith(path.join(ROOT, 'public'))) throw new Error(`refusing to build into ${out}`);
const t0 = performance.now();
const say = (m) => console.log(`[build-waterfront ${((performance.now() - t0) / 1000).toFixed(0).padStart(4)} s] ${m}`);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

// --- 1. the bundle -------------------------------------------------------------------------------
const assets = path.join(out, 'city-assets');
if (bundleOnly && existsSync(assets)) {
  for (const e of readdirSync(out)) if (e !== 'city-assets') rmSync(path.join(out, e), { recursive: true, force: true });
} else {
  rmSync(out, { recursive: true, force: true });
}
mkdirSync(out, { recursive: true });
const glbNotes = [];
const compressAssets = {
  name: 'fogcity-compress-glb',
  async generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type !== 'asset' || !file.fileName.endsWith('.glb')) continue;
      const src = new Uint8Array(file.source);
      const rel = file.originalFileNames?.[0] ?? file.names?.[0] ?? file.fileName;
      const { bytes, note } = await compressGlb(src, rel);
      file.source = bytes;
      glbNotes.push([rel, src.byteLength, bytes.byteLength, note]);
    }
  },
};
const { build } = await import('vite');
say('vite build');
await build({
  configFile: false, root: path.join(ROOT, 'waterfront'), publicDir: false, base: './', logLevel: 'warn',
  define: { __FOGCITY_SHUFFLED__: true, __FOGCITY_RELAY_URL__: JSON.stringify(process.env.RELAY_URL ?? '') },
  plugins: [compressAssets],
  build: {
    outDir: out, emptyOutDir: false, reportCompressedSize: false, target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 4000,
    minify: !process.argv.includes('--no-minify'),
    // (the districts' fonts stay files: each loads only when its name shows)
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    rollupOptions: { input: { index: path.join(ROOT, 'waterfront/index.html') } },
  },
});

// Files the code names with a built string (new URL('./stills/' + name, import.meta.url)): vite cannot
// see them, so they are copied where the bundle (assets/*.js) resolves them. Without this the menu
// postcards were missing (404) in the built copy.
const DYNAMIC_DIRS = [
  ['waterfront/menu-postcards/stills', 'assets/stills'],
  ['waterfront/assets/harbor', 'assets/harbor'],
  ['waterfront/marina-houses/textures', 'marina-houses/textures'],
];
for (const [from, to] of DYNAMIC_DIRS) {
  if (!existsSync(path.join(ROOT, from))) continue;
  mkdirSync(path.dirname(path.join(out, to)), { recursive: true });
  execFileSync('cp', ['-Rc', path.join(ROOT, from) + '/', path.join(out, to)]);
}

// --- 2. city-assets: public/ cloned, models compressed ------------------------------------------
const pub = path.join(ROOT, 'public');
let before = 0, after = 0, n = 0;
const keep = bundleOnly && existsSync(assets);
if (!keep) { say('city-assets'); execFileSync('cp', ['-Rc', pub + '/', assets]); } // APFS clones: unchanged files cost no disk
const glbs = keep ? [] : walk(assets).filter((f) => f.endsWith('.glb') && !lstatSync(f).isSymbolicLink()).sort();
// Four models at a time (each compresses its images in parallel too).
let next = 0;
async function worker() {
  while (next < glbs.length) {
    const f = glbs[next++];
    const rel = 'public/' + path.relative(assets, f);
    const src = new Uint8Array(readFileSync(f));
    const { bytes, note } = await compressGlb(src, rel);
    before += src.byteLength; after += bytes.byteLength;
    if (bytes !== src) { unlinkSync(f); writeFileSync(f, bytes); }
    if (++n % 50 === 0) say(`models ${n}/${glbs.length}: ${(before / 1e6).toFixed(0)} MB -> ${(after / 1e6).toFixed(0)} MB`);
    if (note.includes('failed')) glbNotes.push([rel, src.byteLength, bytes.byteLength, note]);
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);
say(`models ${glbs.length}: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);

// Files the game's load gate fetches byte-shuffled (waterfront/load-time/policy.json "shuffled":
// the collider pack's int16 and int32 records gzip about 15 % smaller shuffled by 4).
const policy = JSON.parse(readFileSync(path.join(ROOT, 'waterfront/load-time/policy.json'), 'utf8'));
for (const key of policy.shuffled ?? []) {
  const f = path.join(assets, key);
  if (existsSync(f)) writeFileSync(f + '.s4', shuffleBytes(new Uint8Array(readFileSync(f)), 4));
}

// --- 3. precompressed siblings -------------------------------------------------------------------
say('gzip and brotli siblings');
const SIBLINGS = path.join(ROOT, 'node_modules/.cache/fogcity-siblings');
mkdirSync(SIBLINGS, { recursive: true });
let gz = 0;
for (const f of walk(out)) {
  if (keep && f.startsWith(assets + path.sep) && !f.endsWith('.s4')) continue;
  if (!/\.(bin|glb|json|js|css|html|wasm|svg|txt|hdr|s4)$/.test(f)) continue;
  if (f.includes(`${path.sep}landmark-studies${path.sep}`)) continue;
  const size = statSync(f).size;
  if (size < 2048) continue;
  const raw = readFileSync(f);
  // Cached by content (node_modules/.cache/fogcity-siblings/): brotli at quality 11 is slow.
  const key = path.join(SIBLINGS, createHash('sha256').update(raw).digest('hex').slice(0, 32));
  if (!existsSync(key + '.done')) {
    const z = gzipSync(raw, { level: 9 });
    if (z.byteLength < size * 0.9) {
      writeFileSync(key + '.gz', z);
      const br = brotliCompressSync(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11, [zlib.BROTLI_PARAM_LGWIN]: 24, [zlib.BROTLI_PARAM_SIZE_HINT]: size } });
      if (br.byteLength < z.byteLength) writeFileSync(key + '.br', br);
    }
    writeFileSync(key + '.done', '');
  }
  if (existsSync(key + '.gz')) { copyFileSync(key + '.gz', f + '.gz', fsc.COPYFILE_FICLONE); gz++; }
  if (existsSync(key + '.br')) copyFileSync(key + '.br', f + '.br', fsc.COPYFILE_FICLONE);
}

// --- 4. report -----------------------------------------------------------------------------------
const bundleFiles = walk(out).filter((f) => !f.startsWith(assets + path.sep) && !/\.(gz|br)$/.test(f));
const report = {
  bundle: { files: bundleFiles.length, bytes: bundleFiles.reduce((s, f) => s + statSync(f).size, 0) },
  models: { files: glbs.length, sourceBytes: before, shippedBytes: after },
  gzipSiblings: gz,
  glbNotes,
};
mkdirSync(path.join(out, 'build'), { recursive: true });
writeFileSync(path.join(out, 'build/size.json'), JSON.stringify(report, null, 2));
say(`done: bundle ${report.bundle.files} files ${(report.bundle.bytes / 1e6).toFixed(1)} MB; models ${(before / 1e6).toFixed(0)} -> ${(after / 1e6).toFixed(0)} MB; ${gz} .gz files -> ${out}`);
