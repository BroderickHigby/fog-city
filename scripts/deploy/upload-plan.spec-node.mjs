// node --test scripts/deploy/upload-plan.spec-node.mjs
// The upload plan for a built copy: keys, types, encodings, cache rules and totals. Reads files
// only: no network, no cloud SDK.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { IMMUTABLE, REVALIDATE, cacheControlOf, contentTypeOf, isContentNamed, planUpload } from './upload-plan.mjs';

const tool = fileURLToPath(new URL('./upload-plan.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/built-copy', import.meta.url));

function folderTotals(dir) {
  let files = 0, bytes = 0;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    files += 1;
    bytes += statSync(path.join(entry.parentPath, entry.name)).size;
  }
  return { files, bytes };
}

function tempBuild(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fog-city-plan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), data);
  }
  return dir;
}

test('the fixture folder gives the expected plan', () => {
  const plan = planUpload(fixture);
  assert.deepEqual(plan.files, [
    { key: 'assets/index-Bx7Kq2Lp.js', source: 'assets/index-Bx7Kq2Lp.js.gz', contentType: 'text/javascript; charset=utf-8',
      contentEncoding: 'gzip', cacheControl: 'public, max-age=31536000, immutable', bytes: 54 },
    { key: 'assets/index-Dk3mPq8Z.css', source: 'assets/index-Dk3mPq8Z.css', contentType: 'text/css; charset=utf-8',
      contentEncoding: null, cacheControl: 'public, max-age=31536000, immutable', bytes: 15 },
    { key: 'audio/horn.ogg', source: 'audio/horn.ogg', contentType: 'audio/ogg',
      contentEncoding: null, cacheControl: 'no-cache', bytes: 29 },
    { key: 'city-assets/models/ferry-building-0f3a9c1d2e4b5a67.bin', source: 'city-assets/models/ferry-building-0f3a9c1d2e4b5a67.bin',
      contentType: 'application/octet-stream', contentEncoding: null, cacheControl: 'public, max-age=31536000, immutable', bytes: 40 },
    { key: 'city-assets/models/ferry-building.glb', source: 'city-assets/models/ferry-building.glb', contentType: 'model/gltf-binary',
      contentEncoding: null, cacheControl: 'no-cache', bytes: 31 },
    { key: 'city-assets/tiles/sf/roads.json', source: 'city-assets/tiles/sf/roads.json.gz', contentType: 'application/json',
      contentEncoding: 'gzip', cacheControl: 'no-cache', bytes: 33 },
    { key: 'index.html', source: 'index.html', contentType: 'text/html; charset=utf-8',
      contentEncoding: null, cacheControl: 'no-cache', bytes: 124 },
    { key: 'north-beach/credits.html', source: 'north-beach/credits.html', contentType: 'text/html; charset=utf-8',
      contentEncoding: null, cacheControl: 'no-cache', bytes: 38 },
  ]);
  assert.deepEqual(plan.skipped, []);
  assert.deepEqual(plan.problems, []);
});

test('no .gz key is left in the plan, and every .gz source is sent as gzip', () => {
  const plan = planUpload(fixture);
  for (const file of plan.files) {
    assert.ok(!/\.gz$/i.test(file.key), file.key);
    assert.equal(file.contentEncoding, /\.gz$/i.test(file.source) ? 'gzip' : null, file.source);
    if (file.contentEncoding === 'gzip') assert.equal(file.source, file.key + '.gz');
  }
  assert.equal(plan.totals.gzipFiles, 2);
});

test('the totals match the folder', () => {
  const plan = planUpload(fixture);
  const folder = folderTotals(fixture);
  assert.deepEqual(folder, { files: 8, bytes: 364 });
  assert.equal(plan.totals.folderFiles, folder.files);
  assert.equal(plan.totals.folderBytes, folder.bytes);
  assert.equal(plan.totals.uploadFiles, plan.files.length);
  assert.equal(plan.totals.uploadBytes, plan.files.reduce((n, f) => n + f.bytes, 0));
  // (nothing is skipped in the fixture, so what is uploaded is the whole folder)
  assert.equal(plan.totals.uploadFiles, folder.files);
  assert.equal(plan.totals.uploadBytes, folder.bytes);
  assert.equal(plan.totals.immutableFiles, 3);
  assert.equal(plan.totals.immutableBytes, 54 + 15 + 40);
  for (const file of plan.files) assert.equal(file.bytes, statSync(path.join(fixture, file.source)).size, file.source);
});

test('index.html is no-cache and only content-named files are cached for a year', () => {
  assert.equal(cacheControlOf('index.html'), 'no-cache');
  assert.equal(REVALIDATE, 'no-cache');
  assert.equal(IMMUTABLE, 'public, max-age=31536000, immutable');
  for (const hashed of ['assets/index-Bx7Kq2Lp.js', 'assets/index-Bx7Kq2Lp.js.map', 'assets/ferry-building-AbCd_12-.glb',
    'bin/world.colliders.bin.3f9c2a7d41be', 'bin/pack.3f9c2a7d41be.gz.part0', 'city-assets/models/ferry-building-0f3a9c1d2e4b5a67.bin'])
    assert.ok(isContentNamed(hashed), hashed);
  // An eight-letter word after a dash, a date and a short hex run are not hashes.
  for (const plain of ['index.html', 'assets.index.json', 'city-assets/models/ferry-building.glb', 'tiles/sf/t3_-9.glb',
    'shots/photo-202611301200.jpg', 'models/cab-deadbeef.glb', 'audio/horn.ogg', 'north-beach/credits.html'])
    assert.ok(!isContentNamed(plain), plain);
});

test('content types come from the extension, with a safe fallback', () => {
  assert.equal(contentTypeOf('a/b/model.GLB'), 'model/gltf-binary');
  assert.equal(contentTypeOf('x.wasm'), 'application/wasm');
  assert.equal(contentTypeOf('x.webp'), 'image/webp');
  assert.equal(contentTypeOf('x.mp3'), 'audio/mpeg');
  assert.equal(contentTypeOf('third-party-notices.txt'), 'text/plain; charset=utf-8');
  assert.equal(contentTypeOf('bin/pack.3f9c2a7d41be.gz.part0'), 'application/octet-stream');
  assert.equal(contentTypeOf('LICENSE'), 'application/octet-stream');
  assert.equal(contentTypeOf('weird.constructor'), 'application/octet-stream');
});

test('when x and x.gz both exist, the .gz one is uploaded and the other is listed as skipped', (t) => {
  const gz = gzipSync(Buffer.from('let a = 1;\n'));
  const dir = tempBuild(t, { 'index.html': '<!doctype html>', 'assets/app-Aa11Bb22.js': 'let a = 1;\n', 'assets/app-Aa11Bb22.js.gz': gz });
  const plan = planUpload(dir);
  assert.deepEqual(plan.files.map((f) => [f.key, f.source, f.contentEncoding]), [
    ['assets/app-Aa11Bb22.js', 'assets/app-Aa11Bb22.js.gz', 'gzip'], ['index.html', 'index.html', null]]);
  assert.deepEqual(plan.skipped.map((s) => [s.source, s.bytes]), [['assets/app-Aa11Bb22.js', 11]]);
  assert.deepEqual(plan.problems, []);
  // Uploaded plus skipped is the whole folder.
  assert.equal(plan.totals.uploadFiles + plan.totals.skippedFiles, plan.totals.folderFiles);
  assert.equal(plan.totals.uploadBytes + plan.totals.skippedBytes, plan.totals.folderBytes);
  assert.deepEqual(folderTotals(dir), { files: plan.totals.folderFiles, bytes: plan.totals.folderBytes });
});

test('a prefix goes in front of every key and is checked', () => {
  const plan = planUpload(fixture, { prefix: 'releases/2026-12-01' });
  assert.ok(plan.files.every((f) => f.key.startsWith('releases/2026-12-01/')));
  assert.equal(plan.files.find((f) => f.source === 'index.html').key, 'releases/2026-12-01/index.html');
  assert.equal(plan.files.find((f) => f.source === 'assets/index-Dk3mPq8Z.css').cacheControl, IMMUTABLE);
  for (const bad of ['/releases', 'releases/', '../up', 'a/../b', 'a b'])
    assert.throws(() => planUpload(fixture, { prefix: bad }), /prefix/, bad);
});

test('problems: a hidden file, a symbolic link, a .gz that is not gzip, and .gz files the page asks for by name', (t) => {
  const gz = gzipSync(Buffer.from('pack'));
  const dir = tempBuild(t, {
    'index.html': '<!doctype html>',
    '.env': 'NOT_A_REAL_SECRET=1\n',
    'data/notes.json.gz': 'plain text, not gzip',
    'bin/world.colliders.bin.3f9c2a7d41be.gz': gz,
    'assets.index.json': JSON.stringify({ version: 3, encoding: 'gzip',
      files: { 'tiles/sf/world.colliders.bin': { src: 'bin/world.colliders.bin.3f9c2a7d41be.gz', offset: 0, length: 4 } } }),
    '.well-known/security.txt': 'Contact: none yet\n',
  });
  symlinkSync(path.join(dir, 'index.html'), path.join(dir, 'link.html'));
  const plan = planUpload(dir);
  assert.equal(plan.problems.length, 4, plan.problems.join('\n'));
  assert.ok(plan.problems.some((p) => p.startsWith('.env: a hidden file')));
  assert.ok(plan.problems.some((p) => p.startsWith('link.html: a symbolic link')));
  assert.ok(plan.problems.some((p) => p.startsWith('data/notes.json.gz: named .gz but its bytes are not gzip')));
  assert.ok(plan.problems.some((p) => p.startsWith('bin/world.colliders.bin.3f9c2a7d41be.gz: the page asks for this file by its .gz name')));
  // The hidden file and the link are not in the plan; .well-known is an ordinary folder.
  assert.ok(!plan.files.some((f) => f.source === '.env' || f.source === 'link.html'));
  assert.ok(plan.files.some((f) => f.key === '.well-known/security.txt'));
});

test('the command prints the plan as JSON, exits 1 on problems and 2 on bad use', (t) => {
  const out = execFileSync(process.execPath, [tool, fixture, '--prefix', 'releases/a'], { encoding: 'utf8' });
  const plan = JSON.parse(out);
  assert.equal(plan.prefix, 'releases/a');
  assert.equal(plan.files.length, 8);
  assert.deepEqual(plan.files, planUpload(fixture, { prefix: 'releases/a' }).files);

  const dir = tempBuild(t, { 'index.html': 'x', '.DS_Store': 'x' });
  const bad = spawnSync(process.execPath, [tool, dir], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).problems.length, 1);
  assert.match(bad.stderr, /1 problem/);

  assert.equal(spawnSync(process.execPath, [tool], { encoding: 'utf8' }).status, 2);
  assert.equal(spawnSync(process.execPath, [tool, path.join(dir, 'missing')], { encoding: 'utf8' }).status, 2);
});

test('a dry run only: the tool imports node built-ins and nothing that could upload', () => {
  const source = readFileSync(tool, 'utf8');
  const imports = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ['node:fs', 'node:path', 'node:url']);
  assert.doesNotMatch(source, /\bfetch\(|node:https?|node:net|node:child_process|@aws-sdk|aws-sdk|import\(/);
});
