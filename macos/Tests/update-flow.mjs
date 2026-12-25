// "The Mac app always plays the newest game": the pass or fail tests, on a Mac with Xcode.
//
//   node macos/Tests/update-flow.mjs <empty folder>
//
// It builds the app (macos/package.sh local) around a small stand-in game: a page that answers the app's self test like the
// real one, and says in its title which version it is. The keys are made for this run. Newer games come from a server on
// this computer. Then the app's own program starts again and again, and each time it says which game it played, how long
// the player waited and what it fetched. The app keeps the versions of these runs in a folder of their own.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { publicText, writeSignedList } from '../../scripts/mac-app/game-list.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const work = path.resolve(process.argv[2] ?? '');
assert(process.argv[2], 'Usage: node macos/Tests/update-flow.mjs <empty folder>');
await fs.mkdir(work, { recursive: true });
assert.equal((await fs.readdir(work)).length, 0, 'The folder must be empty: ' + work);

// ---- the stand-in game (with a real loading picture)

const page = (name) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Fog City</title><script type="module" src="./assets/game-${name}.js"></script></head>
<body><img id="loading-view" src="./assets/opening.webp" alt="">
<main id="world" tabindex="-1"><canvas width="320" height="200"></canvas></main>
<button id="drive" disabled>Take the wheel</button><button id="mute" aria-pressed="true">Sound</button>
<dialog id="game-recovery"><p id="recovery-message"></p></dialog></body></html>
`;
/** kind: 'good'; 'broken' (the page says that it could not start); 'silent' (nothing ever happens). */
const script = (name, kind) => `const byId = (id) => document.getElementById(id);
const tile = (await (await fetch('./city-assets/tiles/sf/tile.txt')).text()).trim();
if (${JSON.stringify(kind)} === 'broken') byId('game-recovery').showModal();
if (${JSON.stringify(kind)} === 'good') {
  const done = (request) => new Promise((yes, no) => { request.onsuccess = () => yes(request.result); request.onerror = () => no(request.error); });
  const open = indexedDB.open('stand-in');
  open.onupgradeneeded = () => open.result.createObjectStore('progress');
  const db = await done(open), races = ((await done(db.transaction('progress').objectStore('progress').get('races'))) ?? 0) + 1;
  await done(db.transaction('progress', 'readwrite').objectStore('progress').put(races, 'races'));
  const starts = Number(localStorage.getItem('starts') ?? 0) + 1;
  localStorage.setItem('starts', starts);
  document.title = ['game ${name}', tile, 'starts ' + starts, 'races ' + races, 'left ' + (localStorage.getItem('left') ?? 0)].join(' | ');
  addEventListener('pagehide', () => localStorage.setItem('left', starts));
  const car = { x: 0, z: 0, speed: 0, grounded: true };
  let mode = 'intro', gas = false;
  addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'w') gas = true; });
  addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'w') gas = false; });
  setInterval(() => { if (gas && mode === 'driver') { car.speed = 10; car.z -= .5; } }, 50);
  byId('mute').onclick = () => byId('mute').setAttribute('aria-pressed', String(byId('mute').getAttribute('aria-pressed') !== 'true'));
  byId('drive').onclick = () => { mode = 'driver'; document.body.classList.add('playing'); };
  byId('drive').disabled = false;
  window.__waterfront = { info: () => ({ mode, draws: 1, triangles: 2, car: { ...car }, cityLoad: { landmarks: 0, landmarksMissing: [] }, controls: {} }) };
  window.__waterfrontStatus = () => ({ mode });
  document.body.classList.add('city-ready', 'city-shown');
}
`;

const still = await fs.readFile(path.join(root, 'waterfront/menu-starts/stills/marina-foschia-spider-golden.webp'));
const same = { 'assets/opening.webp': still, 'city-assets/tiles/sf/roads.json': '{"roads":[]}', 'support/index.html': '<!doctype html><title>Support</title>' };
for (let i = 0; i < 30; i++) same[`city-assets/blocks/block-${i}.glb`] = randomBytes(40_000);

const commit = (name) => Buffer.from(name.padEnd(20, '.')).toString('hex');
const T0 = 1_800_000_000;
/** Writes a version of the stand-in game into a folder. minute: when it was made; big: bytes of a new file of its own. */
async function game(name, { kind = 'good', big = 0 } = {}) {
  const folder = path.join(work, 'games', name);
  const files = { ...same, 'index.html': page(name), 'release.json': JSON.stringify({ revision: commit(name) }), 'opening-picture.json': '{"wide":"./assets/opening.webp"}',
    [`assets/game-${name}.js`]: script(name, kind), 'city-assets/tiles/sf/tile.txt': 'tile ' + name, ...(big ? { [`city-assets/new-${name}.glb`]: randomBytes(big) } : {}) };
  for (const [place, bytes] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(folder, place)), { recursive: true });
    await fs.writeFile(path.join(folder, place), bytes);
  }
  return folder;
}

// ---- the website, on this computer

const ours = generateKeyPairSync('ed25519').privateKey, stranger = generateKeyPairSync('ed25519').privateKey;
const website = { folder: null, asked: [], rules: {} };
const server = http.createServer(async (request, response) => {
  const place = new URL(request.url, 'http://local').pathname.slice(1);
  website.asked.push(place);
  const rule = Object.entries(website.rules).find(([part]) => place.includes(part))?.[1] ?? {};
  if (rule.silent) return;
  if (rule.wait) await new Promise((done) => setTimeout(done, rule.wait));
  const bytes = await fs.readFile(path.join(website.folder, place)).catch(() => null);
  if (!bytes) { response.writeHead(404).end(); return; }
  if (rule.wrong) bytes[0] ^= 1;
  response.writeHead(200, { 'content-length': bytes.length });
  if (rule.cut) { response.write(bytes.subarray(0, bytes.length / 2)); setTimeout(() => response.destroy(), 200); return; }
  response.end(bytes);
});
/** Puts a version on the website, signed. Returns the places of its own files (what a Mac with another version fetches). */
async function publish(name, { minute, kind, big, key = ours, app = '1.2.0' }) {
  website.folder = await game(name, { kind, big });
  website.rules = {};
  await writeSignedList(website.folder, key, { time: T0 + minute * 60, app });
}
const files = () => website.asked.filter((place) => !place.startsWith('mac/game/version') && !place.startsWith('mac/game/list'));

// ---- the app

let exe, address;
/** Starts the app once. Returns its receipt: { title, version, update: { found, waited, … } }. */
async function start(...flags) {
  website.asked = [];
  const app = spawn(exe, ['--smoke-test', '--update', ...flags], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', notes = '';
  app.stdout.on('data', (text) => { out += text; });
  app.stderr.on('data', (text) => { notes += text; });
  const stop = setTimeout(() => app.kill('SIGKILL'), 240_000);
  await once(app, 'close');
  clearTimeout(stop);
  let receipt;
  try { receipt = JSON.parse(out.trim().split('\n').at(-1)); } catch { assert.fail('The app gave no receipt.\n' + out + notes); }
  assert(receipt.pass, 'The self test failed:\n' + JSON.stringify(receipt, null, 1) + '\n' + notes);
  const [version, tile, ...counts] = receipt.menu.title.split(' | '), [starts, races, left] = counts.map((text) => Number(text.split(' ')[1]));
  assert.equal(tile, version.replace('game', 'tile'), 'All files are of one version: ' + receipt.menu.title);
  console.log(`  ${version}: ${receipt.update.found}, waited ${receipt.update.waited.toFixed(1)} s, asked for ${website.asked.length} files`);
  return { version, starts, races, left, update: receipt.update, receipt };
}

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  address = `http://127.0.0.1:${server.address().port}/`;
  const first = await game('A');
  execFileSync(path.join(root, 'macos/package.sh'), ['local', path.join(work, 'package')], { stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, FOG_CITY_SITE_DIR: first, FOG_CITY_GAME_TIME: String(T0), FOG_CITY_UPDATE_KEY: publicText(ours), FOG_CITY_UPDATES: address } });
  execFileSync('ditto', ['-x', '-k', path.join(work, 'package/Fog-City-macOS-QA.zip'), path.join(work, 'app')]);
  exe = path.join(work, 'app/Fog City.app/Contents/MacOS/FogCity');
});
after(() => { server.closeAllConnections(); server.close(); });

let last; // the receipt of the start before
/** One more start of a page, with the same progress. */
const goesOn = (now, pages = 1) => {
  assert.deepEqual([now.starts, now.races], [last.starts + pages, last.races + pages], 'The progress of the player goes on');
  assert.equal(now.left, now.starts - 1, 'What the game stores when the player quits is there at the next start');
  last = now;
};

test('nothing new on the website: the app plays its own game', async () => {
  await publish('A', { minute: 0 });
  last = await start('--update-fresh');
  assert.equal(last.version, 'game A');
  assert.equal(last.update.found, 'newest');
  assert.deepEqual(website.asked, ['mac/game/version.txt']);
});

test('a newer game: the same start plays it, and only the files that changed are fetched', async () => {
  await publish('B', { minute: 1, big: 3_000_000 });
  const now = await start();
  assert.equal(now.version, 'game B');
  assert.equal(now.update.found, 'ready');
  const places = files();
  assert.equal(places.length, 5, places.join());
  for (const own of ['mac/game/page-', 'release.json', 'assets/game-B.js', 'city-assets/tiles/sf/tile.txt', 'city-assets/new-B.glb']) assert(places.some((place) => place.startsWith(own)), own);
  goesOn(now);
});

test('the next start plays it at once: one question to the website, no file', async () => {
  const now = await start();
  assert.equal(now.version, 'game B');
  assert.deepEqual(website.asked, ['mac/game/version.txt']);
  assert(now.update.waited < 2, 'waited ' + now.update.waited);
  goesOn(now);
});

test('an answer that never comes holds the start for 4 seconds, not longer', async () => {
  website.rules = { 'version.txt': { silent: true } };
  const now = await start();
  assert.equal(now.version, 'game B');
  assert.match(now.update.found, /^no answer/);
  assert(now.update.waited > 3 && now.update.waited < 5.5, 'waited ' + now.update.waited);
  goesOn(now);
});

test('no network: the newest game that is here opens at once', async () => {
  const port = server.address().port;
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  const now = await start();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  assert.equal(now.version, 'game B');
  assert.match(now.update.found, /^no answer/);
  assert(now.update.waited < 2, 'waited ' + now.update.waited);
  goesOn(now);
});

test('a game that somebody else signed is not taken', async () => {
  await publish('X', { minute: 9, key: stranger });
  const now = await start();
  assert.equal(now.version, 'game B');
  assert.match(now.update.found, /not signed/);
  assert.deepEqual(files(), []);
  goesOn(now);
});

test('an older game does not take the place of a newer one', async () => {
  await publish('A', { minute: 0 });
  const now = await start();
  assert.equal(now.version, 'game B');
  assert.equal(now.update.found, 'newest');
  goesOn(now);
});

test('a wrong file is never played, and the start after it fetches that file only', async () => {
  await publish('C', { minute: 3, big: 200_000 });
  website.rules = { 'new-C.glb': { wrong: true } };
  let now = await start();
  assert.equal(now.version, 'game B');
  assert.match(now.update.found, /^failed/);
  goesOn(now);
  website.rules = {};
  now = await start();
  assert.equal(now.version, 'game C');
  assert.deepEqual(files(), ['city-assets/new-C.glb']);
  goesOn(now);
});

test('a download that breaks off goes on at the next start', async () => {
  await publish('D', { minute: 4, big: 2_000_000 });
  website.rules = { 'new-D.glb': { cut: true } };
  let now = await start();
  assert.equal(now.version, 'game C');
  goesOn(now);
  website.rules = {};
  now = await start();
  assert.equal(now.version, 'game D');
  assert.deepEqual(files(), ['city-assets/new-D.glb']);
  goesOn(now);
});

test('a file that got damaged on this Mac is fetched again', async () => {
  const now = await start('--update-damage', 'city-assets/new-D.glb');
  assert.equal(now.version, 'game D');
  assert.deepEqual(files(), ['city-assets/new-D.glb']);
  goesOn(now);
});

test('a slow line: the game opens after 8 seconds without a byte, and the new one is there at the next start', async () => {
  await publish('E', { minute: 5, big: 500_000 });
  website.rules = { 'new-E.glb': { wait: 14_000 } };
  let now = await start('--update-picture');
  // (what the player sees meanwhile, for a look at it: a JPEG in base64)
  console.log('PICTURE ' + now.update.picture);
  assert.equal(now.version, 'game D');
  assert.equal(now.update.found, 'ready');
  assert(now.update.waited > 7 && now.update.waited < 11, 'waited ' + now.update.waited);
  goesOn(now);
  now = await start();
  assert.equal(now.version, 'game E');
  assert.deepEqual(files(), []);
  goesOn(now);
});

test('Reload Game opens the newest game in the running app, with its own files', async () => {
  await publish('F', { minute: 6, big: 500_000 });
  website.rules = { 'new-F.glb': { wait: 10_000 } };
  const now = await start('--update-reload');
  assert.equal(now.version, 'game F');
  goesOn(now, 2); // (E opened first)
});

test('a new game that cannot start gives way to the one before it, and is not tried again that day', async () => {
  await publish('G', { minute: 7, kind: 'broken' });
  let now = await start();
  assert.equal(now.version, 'game F');
  assert.deepEqual(now.update.gaveWay, [commit('G')]);
  goesOn(now);
  now = await start();
  assert.equal(now.version, 'game F');
  assert.deepEqual(now.update.gaveWay, []);
  assert.deepEqual(files(), []);
  goesOn(now);
});

test('a new game that says nothing gives way too, when its time is up', async () => {
  await publish('H', { minute: 8, kind: 'silent' });
  const now = await start('--update-patience', '6');
  assert.equal(now.version, 'game F');
  assert.deepEqual(now.update.gaveWay, [commit('H')]);
  goesOn(now);
});

test('the good game after them is taken', async () => {
  await publish('I', { minute: 9 });
  const now = await start();
  assert.equal(now.version, 'game I');
  goesOn(now);
});

test('a game that needs a newer app is not taken', async () => {
  await publish('J', { minute: 10, app: '99.0.0' });
  const now = await start();
  assert.equal(now.version, 'game I');
  assert.equal(now.update.found, 'needs a newer app');
  assert.deepEqual(files(), []);
  goesOn(now);
});

test('each start writes down its seconds: to the window, the picture, the menu, the game and the drive', () => {
  const steps = last.receipt.start, at = (step) => steps.find((it) => it.step.startsWith(step))?.seconds;
  console.log(steps.map((it) => `  ${it.seconds.toFixed(1)} s  ${it.step}`).join('\n'));
  const [open, picture, menu, shown, drive] = ['The window opens', 'The page shows its picture', 'The menu answers', 'The game shows', 'The player drives'].map(at);
  assert(open > 0 && open < picture && open < menu, 'They count from the moment the app was opened');
  assert(menu <= shown && shown <= drive && drive < 60, JSON.stringify(steps));
  // (the log of macOS keeps them for later, with those of the starts before)
  const log = execFileSync('/usr/bin/log', ['show', '--last', '15m', '--style', 'compact', '--predicate', 'subsystem == "fun.fogcity.player"'], { encoding: 'utf8', maxBuffer: 1e8 });
  assert(log.split('\n').filter((line) => line.includes('The player drives')).length > 5, log.slice(-2000));
});

test('old versions leave the disk, and the app itself is as we signed it', async () => {
  await publish('I', { minute: 9 });
  const now = await start();
  assert.deepEqual(now.update.versions, [commit('I')], 'Only the version that plays is kept');
  assert(now.update.stored < 200_000, `${now.update.stored} bytes on the disk`);
  execFileSync('codesign', ['--verify', '--strict', path.join(work, 'app/Fog City.app')]);
  goesOn(now);
});
