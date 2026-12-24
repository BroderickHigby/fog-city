import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { imageSizeFromBytes } from '../air-perf/texture-gate.js';
import { assetKey } from './policy.mjs';
import { phoneFile, phonePictures, sharedImages, withCopy } from './phone-pictures.mjs';

const repo = new URL('../../', import.meta.url);
const read = (file) => readFile(new URL(file, repo));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const list = JSON.parse(await read('waterfront/load-time/phone-pictures.json'));
const { pictures } = JSON.parse(await read('scripts/assets/phone-pictures.json'));

test('every small copy was made from the picture in this checkout, at the size a phone draws', async () => {
  assert.deepEqual(list, Object.keys(pictures));
  const inventory = new Set((await read('waterfront/public-assets.txt')).toString().split('\n'));
  await Promise.all(list.map(async (key) => {
    const { source, made_from: from, copy, kind, size } = pictures[key];
    // Run python3 scripts/assets/phone-pictures.py after a change to a picture.
    assert.equal(sha256(await read(source)), from, source + ' changed: its small copy is out of date');
    const bytes = await read('public/' + phoneFile(key));
    assert.equal(sha256(bytes), copy, key);
    assert.deepEqual(imageSizeFromBytes(new Uint8Array(bytes)), size, key);
    assert.equal(Math.max(...size), kind === 'color' ? 512 : 256, key);
    assert.ok(inventory.has(phoneFile(key)), key + ' is in the public release');
  }));
  const files = (await readdir(new URL('public/textures/phone/', repo), { recursive: true })).filter((f) => f.endsWith('.webp'));
  assert.equal(files.length, list.length, 'no copy without a picture');
});

test('a key names one picture: the two leaf atlases and the materials of a built game', async () => {
  const copy = phonePictures(list, 'https://game.example/city-assets/');
  const at = (url) => copy(assetKey(url, 'https://game.example/'));
  assert.equal(at('/city-assets/textures/vegetation/leaf-atlas-broadleaf.webp'), 'https://game.example/city-assets/textures/phone/vegetation/leaf-atlas-broadleaf.webp');
  assert.equal(at('/assets/marine-concrete_albedo-BAG6jq4B.webp'), 'https://game.example/city-assets/textures/phone/asset/marine-concrete_albedo.webp');
  assert.equal(at('/city-assets/textures/far-city/city-mask.webp'), null);
  assert.equal(copy(null), null);
  // A built game names an imported picture by its file name alone.
  const names = (await Promise.all(['waterfront', 'src'].map((dir) => readdir(new URL(dir + '/', repo), { recursive: true })))).flat().map((f) => f.split('/').pop());
  for (const key of list) if (key.startsWith('asset:')) assert.equal(names.filter((n) => n === key.slice(6)).length, 1, key);
  // The app for the App Store has its own sign pictures under the names of the website's: they must keep their own.
  const signs = new Set((await readdir(new URL('waterfront/app-store/signs/', repo)).catch(() => [])));
  for (const key of list) assert.ok(!signs.has(key.split(/[/:]/).pop()), key);
});

test('the file itself comes when its copy is missing', async () => {
  const answer = (ok, type) => ({ ok, headers: new Headers({ 'content-type': type }) });
  const get = (answers) => { const asked = []; return [asked, async (address) => { asked.push(address); if (answers[address] === 'down') throw new Error('down'); return answers[address]; }]; };
  const file = answer(true, 'image/webp'), small = answer(true, 'image/webp');
  let [asked, fetch] = get({ small, file });
  assert.equal(await withCopy(fetch, 'small', 'file'), small);
  assert.deepEqual(asked, ['small']);
  for (const missing of [answer(false, 'text/plain'), answer(true, 'text/html; charset=utf-8'), 'down']) {
    [asked, fetch] = get({ small: missing, file });
    assert.equal(await withCopy(fetch, 'small', 'file'), file);
    assert.deepEqual(asked, ['small', 'file']);
  }
  [asked, fetch] = get({ file });
  assert.equal(await withCopy(fetch, null, 'file'), file);
  assert.deepEqual(asked, ['file']);
});

test('one <img> for everybody who asks for the same picture; one that failed is asked for again', async () => {
  const share = sharedImages(), image = {}, got = [];
  let loads = 0, finish, fail;
  const load = (done, failed) => { loads++; finish = done; fail = failed; };
  const ask = () => new Promise((resolve) => share('leaves', load, (img) => { got.push(img); resolve(); }, (e) => { got.push(e); resolve(); }));
  const first = ask(), second = ask();
  finish(image);
  await Promise.all([first, second, ask()]);
  assert.equal(loads, 1);
  assert.deepEqual(got, [image, image, image]);
  const broken = new Promise((resolve) => share('bark', load, null, resolve)), error = new Error('404');
  fail(error);
  assert.equal(await broken, error);
  const again = new Promise((resolve) => share('bark', load, resolve, null));
  finish(image);
  assert.equal(await again, image);
  assert.equal(loads, 3);
});
