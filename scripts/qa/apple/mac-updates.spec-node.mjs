// node --test scripts/qa/apple/mac-updates.spec-node.mjs
// The Mac app of fogcity.fun/mac gets each newer game by itself (macos/Update). This checks the part that the website makes:
// the signed list of the game's files (scripts/mac-app/game-list.mjs). It also checks that the App Store edition of the app
// has nothing of this: Apple lets only its store update an app (App Review Guidelines, 2.4.5).
// The app's side runs on a Mac: macos/Tests/update-flow.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { appKeys, FOLDER, gameFiles, insideList, OLDEST_APP, privateKeyFrom, publicText, PURPOSE, siteVersion, writeSignedList } from '../../mac-app/game-list.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (place) => fs.readFile(path.join(root, place), 'utf8');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const REVISION = 'c0ffee'.padEnd(40, '0'), TIME = 1_800_000_000;
const GAME = { 'index.html': '<!doctype html><title>Fog City</title>', 'release.json': JSON.stringify({ revision: REVISION }), 'support/index.html': '<!doctype html><title>Support</title>',
  'assets/game-a1b2c3.js': 'start();', 'city-assets/tiles/sf/roads.json': '{"roads":[]}', 'city-assets/empty.txt': '' };
const OTHER = { 'race/index.html': '<!doctype html><title>Small race</title>', 'race/assets/race.js': 'race();', 'release-files.json': '{}', 'CNAME': 'fogcity.fun', '_headers': '/*' };

let folder, site;
before(async () => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'mac-updates-'));
  site = path.join(folder, 'site');
  for (const [place, text] of Object.entries({ ...GAME, ...OTHER })) {
    await fs.mkdir(path.dirname(path.join(site, place)), { recursive: true });
    await fs.writeFile(path.join(site, place), text);
  }
});
after(() => fs.rm(folder, { recursive: true, force: true }));

/** Reads a signed site as the app does. Throws where the app refuses. */
async function asTheApp(publicKey) {
  const said = await fs.readFile(path.join(site, FOLDER, 'version.txt')), end = said.indexOf(10);
  const text = said.subarray(end + 1);
  assert(verify(null, text, publicKey, Buffer.from(said.subarray(0, end).toString(), 'base64')), 'not signed by this key');
  const version = JSON.parse(text), [hash, length, place] = version.list;
  const list = await fs.readFile(path.join(site, place));
  assert.equal(sha256(list), hash);
  assert.equal(list.length, length);
  return { ...version, files: JSON.parse(list).files };
}

test('the website signs its list, and the list has every file of the game with its hash and size', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  await writeSignedList(site, privateKey, { time: TIME });
  await writeSignedList(site, privateKey, { time: TIME }); // (a second run changes nothing: it leaves its own files out)
  const version = await asTheApp(publicKey);
  assert.deepEqual([version.format, version.for, version.revision, version.time, version.app], [1, PURPOSE, REVISION, TIME, OLDEST_APP]);
  assert.deepEqual(Object.keys(version.files).sort(), Object.keys(GAME).sort(), 'The game, and not the small race for phones or the lists of the website');
  for (const [place, text] of Object.entries(GAME)) {
    const [hash, length, from] = version.files[place];
    assert.deepEqual([hash, length], [sha256(text), Buffer.byteLength(text)], place);
    assert.equal(Boolean(from), place.endsWith('.html'), 'Only a web page has a copy: a host can add a script to a page on its way out');
    if (from) assert.equal(await fs.readFile(path.join(site, from), 'utf8'), text, from);
  }
  await assert.rejects(asTheApp(generateKeyPairSync('ed25519').publicKey), /not signed/);
});

test('the list inside the app names the same files, with the commit and its time', async () => {
  const list = JSON.parse(await insideList(site, { time: TIME }));
  assert.deepEqual([list.revision, list.time], [REVISION, TIME]);
  assert.deepEqual(list.files, Object.fromEntries([...await gameFiles(site)].map(([place, file]) => [place, [file.sha256, file.bytes]])));
});

test('a name that the app would refuse stops the release', async () => {
  const odd = path.join(site, 'assets/a name.js');
  await fs.writeFile(odd, 'x');
  await assert.rejects(gameFiles(site), /does not take a file with this name/);
  await fs.rm(odd);
});

test('the time of a game is the time of its commit', async () => {
  const head = spawnSync('git', ['log', '-1', '--format=%H %ct'], { cwd: root, encoding: 'utf8' }).stdout.trim().split(' ');
  await fs.writeFile(path.join(site, 'release.json'), JSON.stringify({ revision: head[0] }));
  assert.deepEqual(await siteVersion(site), { revision: head[0], time: Number(head[1]) });
  await fs.writeFile(path.join(site, 'release.json'), GAME['release.json']);
});

test('without the key a release makes no list, and a key that the app does not know stops it', async () => {
  await fs.rm(path.join(site, FOLDER), { recursive: true, force: true });
  const run = (key) => spawnSync(process.execPath, [path.join(root, 'scripts/mac-app/game-list.mjs'), site],
    { encoding: 'utf8', env: { ...process.env, FOG_CITY_GAME_TIME: String(TIME), MAC_UPDATE_KEY: key } });
  const without = run('');
  assert.equal(without.status, 0, without.stderr);
  assert.match(without.stdout, /MAC_UPDATE_KEY is not set/);
  const strange = run(generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'));
  assert.notEqual(strange.status, 0);
  assert.match(strange.stderr, /not the key that the app knows/);
  await assert.rejects(fs.access(path.join(site, FOLDER, 'version.txt')), 'No list in either case');
  assert.throws(() => privateKeyFrom(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')), /Ed25519/);
});

test('the direct download knows the website, the keys, and is new enough for the game of today', async () => {
  const plist = await read('macos/Info.plist');
  const value = (key) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];
  assert.equal(value('FogCityUpdates'), 'https://fogcity.fun/');
  const number = (version) => version.split('.').map(Number).reduce((sum, part) => sum * 1000 + part, 0);
  assert(number(value('CFBundleShortVersionString')) >= number(OLDEST_APP), 'The app of this checkout can run the game of this checkout');
  for (const key of await appKeys()) assert.equal(Buffer.from(key, 'base64').length, 32, 'An Ed25519 key has 32 bytes');
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  assert.equal(publicText(privateKey), publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'));
  assert.match(await read('macos/package.sh'), /-D DIRECT_DOWNLOAD [\s\S]*macos\/Update\/\*\.swift/);
});

test('the App Store edition has no part of this', async () => {
  for (const place of ['ios/project.yml', 'ios/FogCity.xcodeproj/project.pbxproj', 'macos/AppStore-Info.plist', 'macos/store-shots.sh']) {
    assert.doesNotMatch(await read(place), /DIRECT_DOWNLOAD|macos\/Update|GameUpdate|FogCityUpdate/, place);
  }
  // The shared source names the updates only between "#if DIRECT_DOWNLOAD" and its "#else" or "#endif".
  for (const name of await fs.readdir(path.join(root, 'macos/Sources'))) {
    const blocks = []; // the conditions around a line, the inner one last
    for (const [index, line] of (await read('macos/Sources/' + name)).split('\n').entries()) {
      const mark = line.trim();
      if (mark.startsWith('#if')) blocks.push(mark);
      else if (mark.startsWith('#else')) blocks.push('not ' + blocks.pop());
      else if (mark === '#endif') blocks.pop();
      else if (!blocks.includes('#if DIRECT_DOWNLOAD') && !mark.startsWith('//')) {
        assert.doesNotMatch(line, /\bupdates\b|GameUpdate|UpdateBar|Check for Updates/, `${name}:${index + 1}`);
      }
    }
    assert.deepEqual(blocks, [], name);
  }
});
