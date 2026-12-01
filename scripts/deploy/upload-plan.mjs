#!/usr/bin/env node
// The upload plan for a built copy of the game, printed as JSON.
//
//   node scripts/deploy/upload-plan.mjs <built folder> [--prefix releases/<name>]
//
// A dry run and nothing else: it reads the folder and prints what an upload to the game bucket
// would send. It uploads nothing, opens no connection and imports no cloud SDK.
//
// For each file the plan gives:
//   key              the object key (the path under the folder, "/" separated, after --prefix)
//   source           the file it comes from, relative to the folder
//   contentType      by the key's extension
//   contentEncoding  "gzip" for a .gz file, else null
//   cacheControl     content-named files: one year, immutable; everything else: no-cache
//   bytes            the size of the file on disk (what is sent)
//
// Rules:
// - A .gz file is uploaded under its name without ".gz", with Content-Encoding: gzip, so the
//   browser decodes it and the page asks for the plain name. No key in the plan ends in ".gz".
//   When "x" and "x.gz" both exist, the .gz one is uploaded and the plain one is listed under
//   `skipped` (a bucket holds one object per key).
// - A file is content-named ("hashed") when its name carries a hex hash of 12 or more digits
//   (bin/world.colliders.bin.3f9c2a7d41be, ferry-building-0f3a9c1d2e4b5a67.bin), or when it is in
//   the bundler's assets/ folder with the bundler's 8-character hash (assets/index-Bx7Kq2Lp.js).
//   Its bytes never change under that name, so it may be cached for a year.
// - Everything else, index.html first of all, gets "no-cache": the browser and the CDN keep a
//   copy but ask whether it is still current before each use. A release is uploaded under a new
//   prefix and the CDN is switched to it, so a plain name can hold new bytes after any release.
//
// `problems` lists what must be fixed before any upload; the exit code is 1 when it is not empty:
// a symbolic link, a hidden file (a stray .env or .DS_Store would become public), a .gz file
// that is not gzip, or a build whose page asks for its .gz files by that name (pnpm build's
// bin/*.gz, listed in assets.index.json), which this renaming would break.

import { closeSync, lstatSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const IMMUTABLE = 'public, max-age=31536000, immutable';
export const REVALIDATE = 'no-cache';

const TEXT = '; charset=utf-8';
const TYPES = Object.freeze({
  html: 'text/html' + TEXT, css: 'text/css' + TEXT, js: 'text/javascript' + TEXT, mjs: 'text/javascript' + TEXT,
  json: 'application/json', map: 'application/json', geojson: 'application/geo+json',
  webmanifest: 'application/manifest+json', txt: 'text/plain' + TEXT, md: 'text/markdown' + TEXT,
  csv: 'text/csv' + TEXT, xml: 'application/xml', svg: 'image/svg+xml', wasm: 'application/wasm',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', ico: 'image/x-icon', ktx2: 'image/ktx2', hdr: 'image/vnd.radiance',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
  ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf',
});
const FALLBACK_TYPE = 'application/octet-stream';

/** The Content-Type for a key, by its last extension. */
export function contentTypeOf(key) {
  const name = key.slice(key.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  return Object.hasOwn(TYPES, ext) ? TYPES[ext] : FALLBACK_TYPE;
}

// (a hex run with both a digit and a letter: a date such as 202611301200 is not a hash)
const HEX_HASH = /(?:^|[.-])(?=[0-9a-f]*[0-9])(?=[0-9a-f]*[a-f])[0-9a-f]{12,64}(?=\.|$)/;
const BUNDLER_HASH = /-[A-Za-z0-9_-]{8}(?:\.[A-Za-z0-9]+)+$/;

/** True when the key's bytes can never change under that name. */
export function isContentNamed(key) {
  const name = key.slice(key.lastIndexOf('/') + 1);
  return HEX_HASH.test(name) || (key.startsWith('assets/') && BUNDLER_HASH.test(name));
}

export const cacheControlOf = (key) => (isContentNamed(key) ? IMMUTABLE : REVALIDATE);

function walk(root, rel, files, problems) {
  const entries = readdirSync(path.join(root, rel), { withFileTypes: true });
  for (const entry of entries) {
    const child = rel ? rel + '/' + entry.name : entry.name;
    if (entry.name.startsWith('.') && entry.name !== '.well-known') {
      problems.push(`${child}: a hidden file or folder is not part of a build (remove it)`);
    } else if (entry.isSymbolicLink()) {
      problems.push(`${child}: a symbolic link is not followed (build into a folder of real files)`);
    } else if (entry.isDirectory()) {
      walk(root, child, files, problems);
    } else if (entry.isFile()) {
      files.push({ source: child, bytes: lstatSync(path.join(root, child)).size });
    } else {
      problems.push(`${child}: not a regular file`);
    }
  }
}

function startsWithGzipMagic(file) {
  const fd = openSync(file, 'r');
  try {
    const head = Buffer.alloc(2);
    return readSync(fd, head, 0, 2, 0) === 2 && head[0] === 0x1f && head[1] === 0x8b;
  } finally { closeSync(fd); }
}

/** The .gz names the page of a `pnpm build` copy asks for (assets.index.json), or none. */
function gzNamesThePageRequests(root) {
  let index;
  try { index = JSON.parse(readFileSync(path.join(root, 'assets.index.json'), 'utf8')); } catch { return new Set(); }
  const names = new Set();
  const add = (src) => { if (typeof src === 'string' && src.endsWith('.gz')) names.add(src); };
  for (const entry of Object.values(index?.files ?? {})) add(entry?.src);
  for (const [src, parts] of Object.entries(index?.parts ?? {})) {
    add(src);
    for (const part of Array.isArray(parts) ? parts : []) add(part?.src);
  }
  return names;
}

const PREFIX = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The upload plan for the built copy in `folder`. Pure reading: no file is changed and nothing
 * leaves the machine. `prefix` (optional, "releases/<name>") goes in front of every key.
 */
export function planUpload(folder, { prefix = '' } = {}) {
  if (prefix && (!PREFIX.test(prefix) || prefix.split('/').some((part) => part === '.' || part === '..')))
    throw Error('The prefix may hold letters, digits, ".", "_", "-" and "/" between parts: ' + prefix);
  if (!lstatSync(folder).isDirectory()) throw Error('Not a folder: ' + folder);

  const found = [];
  const problems = [];
  walk(folder, '', found, problems);
  found.sort((a, b) => byCodeUnit(a.source, b.source));

  const requested = gzNamesThePageRequests(folder);
  const byKey = new Map();
  const skipped = [];
  for (const file of found) {
    const gz = file.source.toLowerCase().endsWith('.gz');
    const key = gz ? file.source.slice(0, -'.gz'.length) : file.source;
    if (gz && (key === '' || key.endsWith('/'))) { problems.push(`${file.source}: no name is left without ".gz"`); continue; }
    if (gz && !startsWithGzipMagic(path.join(folder, file.source))) problems.push(`${file.source}: named .gz but its bytes are not gzip`);
    if (gz && requested.has(file.source))
      problems.push(`${file.source}: the page asks for this file by its .gz name (assets.index.json); uploaded as "${key}" it would not be found`);
    const entry = {
      key: (prefix ? prefix + '/' : '') + key,
      source: file.source,
      contentType: contentTypeOf(key),
      contentEncoding: gz ? 'gzip' : null,
      cacheControl: cacheControlOf(key),
      bytes: file.bytes,
    };
    const twin = byKey.get(key);
    if (!twin) { byKey.set(key, entry); continue; }
    // "x" and "x.gz": one key, so the compressed one is the one that is sent.
    const [keep, drop] = gz ? [entry, twin] : [twin, entry];
    byKey.set(key, keep);
    skipped.push({ source: drop.source, bytes: drop.bytes, reason: `"${keep.source}" is uploaded as "${keep.key}"` });
  }

  const files = [...byKey.values()].sort((a, b) => byCodeUnit(a.key, b.key));
  const sum = (list) => list.reduce((total, f) => total + f.bytes, 0);
  const immutable = files.filter((f) => f.cacheControl === IMMUTABLE);
  return {
    folder,
    prefix,
    files,
    skipped,
    totals: {
      folderFiles: found.length, folderBytes: sum(found),
      uploadFiles: files.length, uploadBytes: sum(files),
      skippedFiles: skipped.length, skippedBytes: sum(skipped),
      gzipFiles: files.filter((f) => f.contentEncoding === 'gzip').length,
      immutableFiles: immutable.length, immutableBytes: sum(immutable),
    },
    problems,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--prefix');
  const prefix = at >= 0 ? args.splice(at, 2)[1] : '';
  if (args.length !== 1 || args[0].startsWith('-') || prefix === undefined) {
    console.error('Usage: node scripts/deploy/upload-plan.mjs <built folder> [--prefix releases/<name>]');
    process.exit(2);
  }
  let plan;
  try { plan = planUpload(args[0], { prefix }); } catch (error) { console.error(error.message); process.exit(2); }
  console.log(JSON.stringify(plan, null, 2));
  if (plan.problems.length) {
    console.error(`${plan.problems.length} problem(s): fix them before any upload.\n  ` + plan.problems.join('\n  '));
    process.exit(1);
  }
}
