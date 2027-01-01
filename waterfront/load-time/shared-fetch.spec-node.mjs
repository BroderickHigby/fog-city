import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHARED_FILES, sharedImages, shareFetch, shareLoad, shareSources } from './shared-fetch.mjs';

const BASE = 'https://fogcity.test/game/';
function server() {
  const calls = [];
  const fetchImpl = async (input, init) => {
    calls.push({ url: String(input?.url ?? input), init });
    await new Promise((r) => setTimeout(r, 5));
    if (String(input).includes('missing')) return new Response('no', { status: 404 });
    return new Response(new Uint8Array([1, 2, 3, calls.length]), { status: 200, headers: { 'content-type': 'model/gltf-binary' } });
  };
  return { calls, fetchImpl };
}

test('crowd bodies asked for together download once, and each caller gets its own bytes', async () => {
  const { calls, fetchImpl } = server();
  const f = shareFetch(fetchImpl, SHARED_FILES, 50, BASE);
  const [a, b, c] = await Promise.all([
    f('city-assets/models/crowd/Male_Adult_03.glb'),
    f(BASE + 'city-assets/models/crowd/Male_Adult_03.glb', { priority: 'low' }),
    f(new Request(BASE + 'city-assets/models/crowd/Male_Adult_03.glb', { signal: new AbortController().signal })),
  ]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, BASE + 'city-assets/models/crowd/Male_Adult_03.glb');
  const bytes = await Promise.all([a, b, c].map((r) => r.arrayBuffer()));
  for (const x of bytes) assert.deepEqual([...new Uint8Array(x)], [1, 2, 3, 1]);
  assert.notEqual(bytes[0], bytes[1]);
  assert.equal(a.headers.get('content-type'), 'model/gltf-binary');
  // Kept for a short while, then asked again.
  await f('city-assets/models/crowd/Male_Adult_03.glb');
  assert.equal(calls.length, 1);
  await new Promise((r) => setTimeout(r, 80));
  await f('city-assets/models/crowd/Male_Adult_03.glb');
  assert.equal(calls.length, 2);
});

test('other files, ranges and failed answers are not shared', async () => {
  const { calls, fetchImpl } = server();
  const f = shareFetch(fetchImpl, SHARED_FILES, 1000, BASE);
  await Promise.all([f('city-assets/models/ferry-building.glb'), f('city-assets/models/ferry-building.glb')]);
  assert.equal(calls.length, 2);
  await Promise.all([f('city-assets/models/crowd/dax.glb', { headers: { Range: 'bytes=0-9' } }), f('city-assets/models/crowd/dax.glb', { method: 'HEAD' })]);
  assert.equal(calls.length, 4);
  const [x, y] = await Promise.all([f('city-assets/models/crowd/missing.glb'), f('city-assets/models/crowd/missing.glb')]);
  assert.equal(x.status, 404);
  assert.equal(y.status, 404);
  assert.equal(calls.length, 6);
});

test('a network error reaches every waiting caller and is not kept', async () => {
  let n = 0;
  const f = shareFetch(async () => { n++; throw new TypeError('offline'); }, SHARED_FILES, 1000, BASE);
  const results = await Promise.allSettled([f('models/crowd/driver.glb'), f('models/crowd/driver.glb')]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  await assert.rejects(f('models/crowd/driver.glb'));
  assert.equal(n, 2);
});

test('the hydrants are shared too: two parts of the street ask for them after the first frame', () => {
  assert.ok(SHARED_FILES.test(BASE + 'city-assets/tiles/sf/hydrants.json'));
  assert.ok(!SHARED_FILES.test(BASE + 'city-assets/tiles/sf/parking.json'));
});

test('a picture that five house fronts ask for loads once, and all get the same one', async () => {
  const loads = [];
  const picture = shareLoad(async (url, init) => { loads.push([url, init]); await new Promise((r) => setTimeout(r, 5)); return { url }; }, 30);
  const five = await Promise.all(Array.from({ length: 5 }, (_, i) => picture('stone.webp', { priority: i ? 'low' : 'high' })));
  assert.deepEqual(loads, [['stone.webp', { priority: 'high' }]]);
  assert.ok(five.every((img) => img === five[0]));
  assert.equal(await picture('stone.webp'), five[0]); // (in the moment after it)
  await picture('brick.webp');
  assert.equal(loads.length, 2);
  await new Promise((r) => setTimeout(r, 60));
  assert.notEqual(await picture('stone.webp'), five[0]); // (later the browser's own cache has the file)
  assert.equal(loads.length, 3);
});

test('a picture that does not come fails for everybody who waits, and the next one asks again', async () => {
  let loads = 0;
  const picture = shareLoad(async () => { loads++; await null; throw Error('404'); });
  const both = await Promise.allSettled([picture('missing.webp'), picture('missing.webp')]);
  assert.deepEqual(both.map((r) => r.reason.message), ['404', '404']);
  assert.equal(loads, 1);
  await assert.rejects(picture('missing.webp'), /404/);
  assert.equal(loads, 2);
});

test('a picture that is still in use is given again later; one that nobody holds is loaded again', async () => {
  let loads = 0;
  const load = async (url) => ({ url, load: ++loads });
  const picture = shareLoad(load, 5, { whileUsed: true });
  const pier = await picture('concrete.webp');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(await picture('concrete.webp'), pier);
  assert.equal(loads, 1);
  // (nobody holds it any more: the collector takes it, and the next one loads the file)
  const { setFlagsFromString } = await import('node:v8'), { runInNewContext } = await import('node:vm');
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc');
  await (async () => { await picture('brick.webp'); })();
  assert.equal(loads, 2);
  await new Promise((r) => setTimeout(r, 30));
  collect();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((await picture('brick.webp')).load, 3);
});

test('two piers that ask for the same concrete, together or later, get one <img>; a failure reaches both', async () => {
  const started = [], count = { start: 0, end: 0, error: 0 };
  const loader = { manager: { itemStart: () => count.start++, itemEnd: () => count.end++, itemError: () => count.error++ } };
  const load = sharedImages((_, url, onLoad, onProgress, onError) => { const img = { url }; started.push({ img, onLoad, onError }); return img; });
  const got = [], ask = (file) => load(loader, file, 'https://fogcity.test/' + file, (img) => got.push(img), undefined, (e) => got.push(e));
  ask('concrete.webp'); ask('concrete.webp');
  assert.equal(started.length, 1);
  assert.deepEqual(got, []);
  started[0].onLoad(started[0].img);
  assert.deepEqual(got, [started[0].img, started[0].img]);
  ask('concrete.webp');
  await null;
  assert.equal(started.length, 1);
  assert.equal(got[2], started[0].img);
  // (three's own load tells the manager of the first one)
  assert.deepEqual(count, { start: 2, end: 2, error: 0 });
  got.length = 0;
  ask('gone.webp'); ask('gone.webp');
  started[1].onError('404');
  assert.deepEqual(got, ['404', '404']);
  assert.deepEqual(count, { start: 3, end: 3, error: 1 });
  ask('gone.webp');
  assert.equal(started.length, 3); // (asked again)
  load(loader, 'a', 'data:image/png;base64,AA', () => {}); load(loader, 'a', 'data:image/png;base64,AA', () => {});
  assert.equal(started.length, 5);
});

test('textures of one <img> share one Source, so the graphics chip has one copy; each keeps its own repeat', async () => {
  const T = await import('three'), pictures = { a: { width: 1 }, b: { width: 1 } };
  class ImageLoader { setCrossOrigin() {} setPath() {} load(url, onLoad) { onLoad(pictures[url]); } }
  const load = shareSources({ Texture: T.Texture, ImageLoader }), done = [];
  const [one, two, other] = ['a', 'a', 'b'].map((url) => load.call({}, url, (t) => done.push(t)));
  assert.deepEqual(done, [one, two, other]);
  assert.equal(one.image, pictures.a);
  assert.equal(two.source, one.source);
  assert.notEqual(other.source, one.source);
  one.repeat.set(4, 4);
  assert.equal(two.repeat.x, 1);
  assert.ok(one.version > 0 && two.version > 0);
});
