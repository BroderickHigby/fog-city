// The App Store edition (edition.mjs): what the Mac, iPhone and iPad apps from the App Store carry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { imageSizeFromBytes } from '../air-perf/texture-gate.js';
import { appStoreCredits, GAME_CREDITS } from '../credits/credits-data.mjs';
import { appStoreModules, EDITION_FILE, LEFT_OUT, packedShopNames, plainSigns, signPictures, songsIn, SWAPS, withoutWebsiteParts } from './edition.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const repo = path.join(root, '..');
const read = (file, as = 'utf8') => fs.readFileSync(path.join(root, file), as);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const words = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

/** A model file's JSON and binary parts. */
function parts(glb) {
  const end = 20 + glb.readUInt32LE(12);
  return { json: JSON.parse(glb.toString('utf8', 20, end)), bin: glb.subarray(end + 8) };
}
const view = ({ json, bin }, i) => { const { byteOffset = 0, byteLength } = json.bufferViews[i]; return bin.subarray(byteOffset, byteOffset + byteLength); };

test('radio: every song of the apps is on their credits page with a license that allows it', () => {
  const list = read(SWAPS['bay-fm/playlist.js']);
  const files = new Map([...list.matchAll(/import (\w+) from '([^']+)\?url';/g)].map(([, name, file]) => [name, file]));
  const songs = [...list.matchAll(/\['([^']+)', (\w+)\]/g)].map(([, title, name]) => ({ title, file: files.get(name) }));
  assert.equal(songs.length, 4);
  assert.equal(new Set(songs.map((s) => s.file)).size, songs.length, 'each song once');
  assert.equal(files.size, songs.length, 'nothing imported that does not play');
  const credits = [...read(SWAPS['assets/radio/credits.html']).matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, html]) => ({ html, text: words(html) }));
  assert.equal(credits.length, songs.length, 'one credit a song');
  for (const { title, file } of songs) {
    assert.match(file, /^\.\.\/assets\/radio\/[\w-]+\.mp3$/, title + ' comes from the folder of licensed songs');
    assert.ok(fs.existsSync(path.join(root, 'bay-fm', file)), file);
    const [name, artist] = title.split(' · ');
    const credit = credits.find((c) => c.text.replace(/^“/, '').startsWith(name));
    assert.ok(credit, 'no credit for ' + name);
    assert.ok(credit.text.includes(artist.split(' feat. ')[0]), 'the credit names ' + artist);
    assert.match(credit.html, /https:\/\/creativecommons\.org\/(?:licenses\/by\/[34]\.0|publicdomain\/zero\/1\.0)\//, name);
  }
});

test('ballpark: the plain signs take the place of the sheet with the logos, and nothing else changes', () => {
  const glb = fs.readFileSync(path.join(repo, 'public/models/oracle-park.glb'));
  const signs = read('app-store/oracle-park-signs.webp', null), note = JSON.parse(read('app-store/oracle-park-signs.json'));
  const before = parts(glb), out = plainSigns(glb, signs, note), after = parts(out);
  const sheet = before.json.images.find((i) => i.name === 'oracle-park-atlas').bufferView;
  assert.equal(sha256(view(before, sheet)), sha256(fs.readFileSync(path.join(repo, 'public/textures/oracle-park/atlas.webp'))));
  assert.deepEqual(view(after, sheet), signs);
  assert.equal(out.length, glb.length);
  before.json.bufferViews.forEach((v, i) => { if (i !== sheet && v.buffer === 0) assert.deepEqual(view(after, i), view(before, i), 'part ' + i); });
  before.json.bufferViews[sheet].byteLength = signs.length;
  assert.deepEqual(after.json, before.json);
  // A new sheet needs new plain signs.
  assert.throws(() => plainSigns(glb, signs, { ...note, fromSha256: '0'.repeat(64) }), /oracle-park-plain-signs\.py/);
  assert.throws(() => plainSigns(glb, signs.subarray(1), note), /oracle-park-plain-signs\.py/);
});

test('pictures: each one with invented names has the size and the file name of the website\'s', async () => {
  const pictures = await signPictures(root);
  assert.equal(pictures.length, 20);
  for (const { source, from, to } of pictures) {
    assert.equal(path.basename(to), path.basename(from), source + ' (the loading order goes by the name)');
    const size = imageSizeFromBytes(fs.readFileSync(from));
    assert.ok(size, source);
    assert.deepEqual(imageSizeFromBytes(fs.readFileSync(to)), size, source);
  }
  assert.deepEqual(fs.readdirSync(path.join(root, 'app-store/signs')).sort(), [...pictures.map(({ to }) => path.basename(to)), 'signs.json'].sort(), 'no picture without its note');
});

test('pictures: a module gets the App Store picture, and a changed one stops the build', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'waterfront-signs-')), site = path.join(home, 'waterfront');
  try {
    fs.mkdirSync(path.join(site, 'app-store/signs'), { recursive: true });
    fs.mkdirSync(path.join(site, 'pier'));
    fs.writeFileSync(path.join(site, 'pier/sign.webp'), 'real');
    fs.writeFileSync(path.join(site, 'app-store/signs/sign.webp'), 'invented');
    const note = (fromSha256) => fs.writeFileSync(path.join(site, 'app-store/signs/signs.json'), JSON.stringify({ made: 'make.py', signs: { 'waterfront/pier/sign.webp': { fromSha256, sha256: sha256('invented') } } }));
    note(sha256('real'));
    const plugin = appStoreModules(site), at = (name) => path.join(site, 'pier', name);
    await plugin.buildStart();
    assert.throws(() => plugin.buildEnd(), /sign\.webp/, 'the game no longer has the picture');
    const code = "import a from './sign.webp?url';\nconst b = new URL(\"../pier/sign.webp\", import.meta.url), c = './other.webp', d = 'sign.webp';";
    assert.equal(plugin.transform(code, at('index.js') + '?v=1').code, code.replace('./sign.webp?url', '../app-store/signs/sign.webp?url').replace('../pier/sign.webp', '../app-store/signs/sign.webp'));
    assert.equal(plugin.transform("const c = './other.webp';", at('index.js')), null);
    note(sha256('older'));
    await assert.rejects(appStoreModules(site).buildStart(), /run python3 make\.py sign\.webp/);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('credits: the two logos are credited on the website only', () => {
  const names = (groups) => groups.flatMap((g) => g.entries.map((e) => e.what));
  const gone = names(GAME_CREDITS).filter((what) => !names(appStoreCredits()).includes(what));
  assert.equal(gone.length, 2);
  for (const what of gone) assert.match(what, /^Oracle Park: the (?:Coca-Cola script|SF cap mark)/);
});

test('pages: no beta, no other download', () => {
  for (const page of ['index.html', 'support/index.html', 'privacy/index.html']) {
    const website = read(page), app = withoutWebsiteParts(website);
    assert.equal(website.match(/<!-- website:/g)?.length, website.match(/<!-- :website -->/g)?.length, page + ': every mark has its end');
    assert.doesNotMatch(app, /testflight|\.dmg|mac\/"|<!-- :?website/i, page);
  }
  const app = withoutWebsiteParts(read('index.html'));
  for (const id of ['game-recovery', 'script-help', 'intro', 'start-panel', 'help', 'hud', 'options']) assert.ok(app.includes(`id="${id}"`), id);
});

test('the built edition has its own songs, signs, pictures, shop names and pages, and says what it is', { timeout: 600000 }, async () => {
  // (realpath: on macOS the temp folder is a /var symlink, which build.mjs --public-release refuses)
  const out = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'waterfront-app-store-')));
  try {
    execFileSync(process.execPath, [path.join(root, 'build.mjs'), '--public-release', '--app-store', out], { stdio: 'pipe' });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, EDITION_FILE), 'utf8')), { edition: 'app-store', songs: 4 });
    const songs = await songsIn(out, root);
    assert.equal(songs.length, 4);
    assert.ok(songs.every((name) => !name.includes('/')), 'no song of the website: ' + songs);
    const shops = JSON.parse(fs.readFileSync(path.join(out, 'city-assets/tiles/sf/storefront-names.json'), 'utf8'));
    assert.equal(shops.fictionalNames, true);
    assert.deepEqual(Object.keys(shops.names), Object.keys(JSON.parse(fs.readFileSync(path.join(repo, 'public/tiles/sf/storefront-names.json'), 'utf8')).names), 'every shop keeps a sign');
    const packed = await packedShopNames(out);
    assert.deepEqual(Object.keys(packed).sort(), Object.keys(shops.names).sort(), 'the packed street tables have every shop');
    for (const [id, name] of Object.entries(packed)) assert.equal(name, shops.names[id].name);
    const signs = parts(fs.readFileSync(path.join(out, 'city-assets/models/oracle-park.glb')));
    assert.deepEqual(view(signs, signs.json.images.find((i) => i.name === 'oracle-park-atlas').bufferView), read('app-store/oracle-park-signs.webp', null));
    const built = new Set(fs.readdirSync(out, { recursive: true }).filter((name) => /\.(?:webp|png)$/.test(name)).map((name) => sha256(fs.readFileSync(path.join(out, name)))));
    for (const { source, from, to } of await signPictures(root)) {
      assert.ok(built.has(sha256(fs.readFileSync(to))), 'the invented names of ' + source);
      assert.ok(!built.has(sha256(fs.readFileSync(from))), 'the real names of ' + source);
    }
    for (const file of [...LEFT_OUT.map((name) => 'city-assets/' + name), 'mac']) assert.ok(!fs.existsSync(path.join(out, file)), file);
    const assets = fs.readdirSync(path.join(out, 'assets'));
    assert.ok(assets.some((name) => /^credits-app-store-[\w-]{8}\.html$/.test(name)));
    const code = assets.filter((name) => name.endsWith('.js')).map((name) => fs.readFileSync(path.join(out, 'assets', name), 'utf8')).join('\n');
    assert.ok(code.includes('Funkorama · Kevin MacLeod') && !code.includes('All I Want Is Tonight'));
    assert.ok(code.includes('Harbor Foundry') && !code.includes('Y Combinator'), 'invented names in the code too');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
