// Every file the release reaches through new URL(..., import.meta.url) must be in the release.
// Vite bundles such a file only when the path is one literal string. A path glued together at
// run time ('../textures/' + name + '.webp') is left in the code untouched and 404s on the
// live site (Jefferson Street fronts, Dec 2026). This builds the public release and checks it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { decodeStreetPack } from './load-time/street-pack.mjs';
import { mergeTiles } from './load-time/start-area.mjs';
import { OPENING_STARTS } from './sticky/opening-starts.mjs';
import { decodeColliderPack } from '../src/sim/pack.ts';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The first argument of each `new URL(<arg>, import.meta.url)` call in a piece of built code. */
export function assetUrlArguments(code) {
  const found = [];
  for (let at = code.indexOf('new URL('); at !== -1; at = code.indexOf('new URL(', at + 1)) {
    let depth = 0, quote = null, end = -1, comma = -1;
    for (let i = at + 7; i < code.length; i++) {
      const c = code[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') { if (--depth === 0) { end = i; break; } }
      else if (c === ',' && depth === 1 && comma === -1) comma = i;
    }
    if (end === -1 || comma === -1) continue;
    if (code.slice(comma + 1, end).trim() !== 'import.meta.url') continue;
    const before = code.slice(Math.max(0, at - 60), at);
    found.push({ arg: code.slice(at + 8, comma).trim(), before });
  }
  return found;
}

/** The literal path of an argument, or null when the build could not have seen the whole path. */
export function literalPath(arg) {
  const m = /^(["'`])([^"'`]*)\1$/.exec(arg);
  if (!m || (m[1] === '`' && m[2].includes('${'))) return null;
  return m[2];
}

// Vite's own module-preload helper resolves an import specifier, not an asset:
// `import.meta.resolve?new URL(import.meta.resolve(e)):new URL(e,import.meta.url)`.
const isPreloadHelper = ({ arg, before }) => /^[\w$]+$/.test(arg) && before.endsWith(`new URL(import.meta.resolve(${arg})):`);
// A template path with a variable (new URL(`./shrubs/${name}.glb`, import.meta.url)) is one Vite can
// read: it bundles every matching file and looks the name up in a table, `Object.assign({...})[...]`.
const isGlobTable = ({ arg }) => /^Object\.assign\(\{"[^"]+":/.test(arg);

test('helpers read built code the way Vite writes it', () => {
  const code = 'a=new URL(`x-1.webp`,import.meta.url),b=new URL(`../t/`+f+`.webp`,import.meta.url),'
    + 'c=new URL(location.href),d=import.meta.resolve?new URL(import.meta.resolve(e)):new URL(e,import.meta.url),'
    + 'g=new URL(Object.assign({"./s/a.glb":A,"./s/b.glb":B})[`./s/${n}.glb`],import.meta.url)';
  const args = assetUrlArguments(code);
  assert.deepEqual(args.map(a => a.arg), ['`x-1.webp`', '`../t/`+f+`.webp`', 'e', 'Object.assign({"./s/a.glb":A,"./s/b.glb":B})[`./s/${n}.glb`]']);
  assert.ok(isGlobTable(args[3]));
  assert.ok(!isGlobTable(args[1]));
  assert.equal(literalPath(args[0].arg), 'x-1.webp');
  assert.equal(literalPath(args[1].arg), null);
  assert.equal(literalPath('`a/${b}.png`'), null);
  assert.ok(isPreloadHelper(args[2]));
  assert.ok(!isPreloadHelper(args[1]));
});

test('the public release ships every file its code asks for by URL', { timeout: 600000 }, () => {
  // (realpath: on macOS the temp folder is a /var symlink, which build.mjs --public-release refuses)
  const out = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'waterfront-release-')));
  try {
    execFileSync(process.execPath, [path.join(here, 'build.mjs'), '--public-release', out], { stdio: 'pipe' });
    const problems = [];
    let checked = 0;
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? (e.name === 'city-assets' ? [] : walk(path.join(dir, e.name))) : [path.join(dir, e.name)]);
    const files = walk(out);
    const entry = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    const scripts = Array.from(entry.matchAll(/<script type="module"[^>]* src="([^"]+)"/g), m => m[1]);
    assert.match(scripts[0], /assets\/grid-[\w-]+\.js$/);
    assert.match(scripts[1], /assets\/game-[\w-]+\.js$/);
    assert.ok(fs.statSync(path.join(out, scripts[0])).size < 200000, 'keep the first control independent of the renderer');

    // Follow the emitted modules, including re-exports. Counting preload tags
    // alone would miss requests that only start once the browser parses a file.
    function staticGraph(entry) {
      const files = new Set([path.resolve(out, entry)]);
      for (const file of files) {
        const { staticImports, staticExports } = parseSync(file, fs.readFileSync(file, 'utf8')).module;
        for (const { moduleRequest } of [...staticImports, ...staticExports.flatMap(e => e.entries)]) {
          if (moduleRequest) files.add(path.resolve(path.dirname(file), moduleRequest.value));
        }
      }
      return files;
    }
    const deferred = entry.match(/<template id="play-assets">([\s\S]*?)<\/template>/);
    assert.ok(deferred?.[1].includes(scripts[1]), 'hold the game script until Play');
    assert.doesNotMatch(entry.replace(deferred[0], ''), /rel="modulepreload"/);
    const menu = staticGraph(scripts[0]);
    assert.equal(menu.size, 1, 'the download menu must not pull in game dependencies');
    const play = staticGraph(scripts[1]);
    assert.ok(play.delete(path.resolve(out, scripts[0])), 'reuse the same menu and radio on Play');
    assert.ok(play.size <= 6, 'expected at most six more scripts on Play, got ' + play.size);
    for (const page of files.filter(file => file.endsWith('.html') && file !== path.join(out, 'index.html'))) {
      const html = fs.readFileSync(page, 'utf8');
      for (const file of play) {
        if (path.basename(file).startsWith('modulepreload-polyfill-')) continue;
        assert.ok(!html.includes(path.basename(file)), 'do not preload game code on ' + page);
      }
    }

    const earlyPack = entry.match(/window\.__fcOpeningPack = onceMore\(\(again, signal\) => inflate\(get\(pick\('\.\/(assets\/streets-start-[a-f0-9]{16}\.bin)'\) \+ again, /); // (at once, and once more when nothing comes: load-time/stands-still.mjs)
    assert.ok(earlyPack, 'start fetching the compressed start-area pack while the game module loads');
    // (the rest packs are fetched by name from ./assets/ after the first frame)
    const restName = entry.match(/'(streets-rest-[a-f0-9]{16}\.bin)'/);
    assert.ok(restName, 'name the rest of the street pack');
    const restPack = [restName[0], 'assets/' + restName[1]];
    assert.ok(fs.existsSync(path.join(out, restPack[1])), 'ship the rest of the street pack');
    const restTables = entry.match(/'(street-tables-rest-[a-f0-9]{16}\.bin)'/);
    assert.ok(restTables && fs.existsSync(path.join(out, 'assets', restTables[1])), 'name and ship the rest of the street tables');
    assert.ok(!entry.includes('world.colliders.bin'), 'do not preload the raw copy as well');
    const pack = file => decodeColliderPack(decodeStreetPack(gunzipSync(fs.readFileSync(path.join(out, file))))).tiles;
    const source = decodeColliderPack(fs.readFileSync(path.join(out, 'city-assets/tiles/sf/world.colliders.bin'))).tiles;
    assert.deepEqual(mergeTiles(pack(earlyPack[1]), pack(restPack[1])), source, 'preserve every collision record');
    // Brotli browsers get a second copy of every pack with the same bytes inside.
    const gzipPacks = files.filter(f => /\/assets\/(streets-[a-z-]+|street-tables-[a-z-]+|walk-[01]|course-grades)-[a-f0-9]{16}\.bin$/.test(f));
    // A start outside the start area has the streets of its own race in two files (load-time/start-streets.mjs): at most 1.25 MB, and the page names them.
    const away = Object.keys(OPENING_STARTS).filter(id => OPENING_STARTS[id].ownStreets), houses = new Map(source.map(tile => [tile.tileId, tile.buildings]));
    assert.equal(gzipPacks.length, 7 + 2 * away.length);
    for (const id of away) {
      const own = ['streets', 'street-tables'].map(kind => gzipPacks.find(f => f.includes(`/assets/${kind}-${id}-`)));
      assert.ok(own.every(f => f && entry.includes(path.basename(f))), id);
      assert.ok(own.reduce((sum, f) => sum + fs.statSync(f.replace(/\.bin$/, '.br.bin')).size, 0) <= 1.25e6, id);
      const tiles = pack(path.relative(out, own[0]));
      assert.ok(tiles.length > 5 && tiles.every(tile => { assert.deepEqual(tile.buildings, houses.get(tile.tileId), tile.tileId); return true; }), id);
    }
    for (const gz of gzipPacks) {
      const br = brotliDecompressSync(fs.readFileSync(gz.replace(/\.bin$/, '.br.bin')));
      assert.equal(Buffer.compare(br, gunzipSync(fs.readFileSync(gz))), 0, 'same bytes in ' + path.basename(gz));
    }
    assert.ok(files.some(f => /cab-cross-open-web-[\w-]+\.glb$/.test(f)));
    assert.ok(!files.some(f => /cab-cross-open-[\w-]{8}\.glb$/.test(f)));
    const mac = fs.readFileSync(path.join(out, 'mac/index.html'), 'utf8');
    assert.match(mac, /macos-desktop\/Fog-City-macOS\.dmg/);
    assert.doesNotMatch(mac, /unzip|\.zip/i);
    // The App Store listing names these two pages, and the apps open them offline (privacy/privacy.spec-node.mjs).
    for (const page of ['privacy', 'support']) {
      assert.match(fs.readFileSync(path.join(out, page, 'index.html'), 'utf8'), /mailto:broderick@daringly\.io/, page);
    }
    const songs = new Set(files.filter(f => f.endsWith('.mp3')).map(f => path.basename(f).replace(/-[\w-]{8}\.mp3$/, '.mp3')));
    const radio = path.join(here, 'assets/radio');
    const suno = fs.readdirSync(path.join(radio, 'suno')).filter(f => f.endsWith('.mp3'));
    assert.equal(suno.length, 18);
    for (const track of ['every-light-turned-green', 'take-the-long-way-down-geary', 'last-patch-of-sun', 'there-you-are']) {
      assert.ok(suno.includes(track + '.mp3'), 'missing Bay FM original ' + track);
    }
    assert.ok(songs.has('all-i-want-is-tonight.mp3'));
    const vocals = new Set([...suno, 'love-is-the-funk.mp3', 'foolish-game.mp3']);
    for (const song of vocals) assert.ok(songs.has(song), 'missing vocal track ' + song);
    for (const song of fs.readdirSync(radio)) {
      if (song.endsWith('.mp3') && !vocals.has(song)) assert.ok(!songs.has(song), 'unexpected track ' + song);
    }
    for (const file of files.filter(f => f.endsWith('.js'))) {
      const code = fs.readFileSync(file, 'utf8');
      for (const call of assetUrlArguments(code)) {
        if (isPreloadHelper(call) || isGlobTable(call)) continue;
        const rel = path.relative(out, file);
        const literal = literalPath(call.arg);
        if (literal === null) {
          problems.push(`${rel}: new URL(${call.arg}, import.meta.url) is built at run time, so the build cannot bundle it. Write the whole path as one string, or use import.meta.glob.`);
          continue;
        }
        if (/^[a-z]+:/i.test(literal)) continue;
        checked++;
        const target = path.resolve(path.dirname(file), literal.split(/[?#]/)[0]);
        if (!fs.existsSync(target)) problems.push(`${rel}: ${literal} is not in the release (would 404).`);
      }
    }
    assert.ok(checked > 100, 'expected the game to reach many bundled files by URL, found ' + checked);
    assert.deepEqual(problems, []);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
