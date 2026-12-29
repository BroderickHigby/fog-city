import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHARED_FILES, shareFetch, shareLoad } from './shared-fetch.mjs';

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
