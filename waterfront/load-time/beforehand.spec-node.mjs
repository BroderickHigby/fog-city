import assert from 'node:assert/strict';
import test from 'node:test';
import { AT_ONCE, SLOW, beforeTurn, createBeforehand, roomFor } from './beforehand.mjs';
import { QUICK } from './line-seen.mjs';

const BASE = 'https://game.test/play/', at = (name) => `https://game.test/${name}`;
const settle = () => new Promise((r) => setTimeout(r, 5));

/** A server whose answers end when the test says so. */
function server() {
  const asked = [];
  const fetch = (url, init) => new Promise((resolve, reject) => {
    asked.push({ url, init, ok: (text = 'bytes of ' + url, status = 200) => { resolve(new Response(text, { status, headers: { 'content-type': 'model/gltf-binary' } })); return settle(); }, fail: () => { reject(new TypeError('Failed to fetch')); return settle(); } });
  });
  return { asked, fetch, get urls() { return asked.map((q) => q.url); } };
}
/** The page and its worker, side by side: what one posts the other gets a moment later. The worker runs the very text that a browser's gets. */
function pair() {
  const page = server(), line = server(), here = {}, waiting = [], there = { postMessage: (data) => { if (page.busy) waiting.push(data); else queueMicrotask(() => here.onmessage({ data })); } };
  here.postMessage = (data) => queueMicrotask(() => there.onmessage({ data: structuredClone(data) }));
  const hand = createBeforehand(page.fetch, { base: BASE, open: (work) => { new Function(`return ${work}`)()(there, line.fetch); return here; } });
  return { page, line, hand, port: here, hear: () => { page.busy = false; for (const data of waiting.splice(0)) here.onmessage({ data }); return settle(); } };
}

test('a file that came before its turn is what the game gets, and the server is asked once', async () => {
  const { page, line, hand } = pair();
  hand.plan(['/car.glb'], 1);
  await settle();
  assert.deepEqual(line.urls, [at('car.glb')]);
  assert.equal(line.asked[0].init.priority, 'low');
  await line.asked[0].ok('car');
  assert.equal(hand.count, 1);
  const answer = await hand.fetch('/car.glb', { priority: 'high' });
  assert.deepEqual([answer.status, answer.headers.get('content-type'), await answer.text()], [200, 'model/gltf-binary', 'car']);
  assert.equal(page.asked.length, 0);
  // (the next one who wants it asks the server, as before)
  hand.fetch('/car.glb');
  assert.deepEqual(page.urls, ['/car.glb']);
});

test('a file whose turn comes while it is on the line is waited for, not asked for again', async () => {
  const { page, line, hand } = pair();
  hand.plan(['/car.glb'], 1);
  await settle();
  const answer = hand.fetch(new Request(at('car.glb')), { priority: 'high' }); // (three's loaders ask with a Request)
  await settle();
  assert.equal(line.asked.length, 1);
  await line.asked[0].ok('car');
  assert.equal(await (await answer).text(), 'car');
  assert.equal(page.asked.length, 0);
});

test('a file whose turn comes before it was begun goes at once, past all that wait, with the priority of its turn', async () => {
  const { line, hand } = pair();
  hand.plan(['/a.glb', '/b.glb', '/c.glb'], 1);
  await settle();
  const answer = hand.fetch('/c.glb', { priority: 'high' });
  await settle();
  assert.deepEqual(line.urls, [at('a.glb'), at('c.glb')]);
  assert.equal(line.asked[1].init.priority, 'high');
  await line.asked[1].ok('c');
  assert.equal(await (await answer).text(), 'c');
  await line.asked[0].ok();
  assert.deepEqual(line.urls.slice(2), [at('b.glb')], 'and it does not come twice');
});

test('a busy page that asks for a file before it has heard that it is here does not make it come twice', async () => {
  const { page, line, hand, hear } = pair();
  hand.plan(['/a.glb', '/b.glb'], 2);
  await settle();
  page.busy = true;
  await line.asked[0].ok('a'); await line.asked[1].fail();
  const a = hand.fetch('/a.glb'), b = hand.fetch('/b.glb');
  await settle();
  assert.equal(line.asked.length, 2);
  await hear();
  assert.equal(await (await a).text(), 'a');
  assert.deepEqual(page.urls, ['/b.glb'], 'the lost one is asked for again');
  page.asked[0].ok('b');
  assert.equal(await (await b).text(), 'b');
  // (the same file wanted a second time, later: it comes anew)
  hand.plan(['/a.glb', '/d.glb'], 0, 0); hand.plan(['/a.glb'], 1);
  const again = hand.fetch('/a.glb');
  await settle();
  assert.deepEqual(line.urls.slice(2), [at('a.glb')]);
  await line.asked[2].ok('a again');
  assert.equal(await (await again).text(), 'a again');
});

test('a file that was lost on the way is asked for again in its turn', async () => {
  const { page, line, hand } = pair();
  hand.plan(['/a.glb', '/b.glb', '/c.glb'], 3);
  await settle();
  const waits = hand.fetch('/c.glb', { priority: 'high' });
  await line.asked[0].fail(); await line.asked[1].ok('busy', 503); await line.asked[2].fail();
  assert.equal(hand.count, 0);
  hand.fetch('/a.glb', { priority: 'high' }); hand.fetch('/b.glb');
  assert.deepEqual(page.urls, ['/c.glb', '/a.glb', '/b.glb']);
  assert.equal(page.asked[0].init.priority, 'high');
  page.asked[0].ok('c');
  assert.equal(await (await waits).text(), 'c');
});

test('the line has as many files as there is room, in the order of the newest list; those of the near street go side by side', async () => {
  const { line, hand } = pair();
  hand.plan(['/n1', '/n2', '/n3', '/a', '/b', '/c'], 2, 3);
  await settle();
  assert.deepEqual(line.urls, ['n1', 'n2', 'n3'].map(at));
  await line.asked[0].ok();
  assert.equal(line.asked.length, 3, 'two are on the line still');
  await line.asked[1].ok();
  assert.deepEqual(line.urls.slice(3), [at('a')]);
  hand.plan(['/n1', '/n2', '/n3', '/c', '/b'], 2, 3); // (the car turned: another file is nearer now)
  await settle();
  await line.asked[2].ok();
  assert.deepEqual(line.urls.slice(4), [at('c')]);
  hand.plan([], 0); // (the loading picture has gone)
  await line.asked[3].ok(); await line.asked[4].ok();
  assert.equal(line.asked.length, 5);
});

test('what nobody planned, and a part of a file, goes straight to the server', async () => {
  const { page, line, hand } = pair();
  hand.plan(['/a.glb'], 1);
  await settle();
  const init = { priority: 'high' }, part = new Request(at('a.glb'), { headers: { range: 'bytes=0-99' } });
  hand.fetch('/b.glb', init); hand.fetch(part);
  assert.equal(page.asked[0].init, init);
  assert.equal(page.asked[1].url, part);
  // two who want the same file at once: the second one asks for itself
  hand.fetch('/a.glb'); hand.fetch('/a.glb');
  await settle();
  assert.deepEqual([line.asked.length, page.asked.length], [1, 3]);
});

test('without a worker, or when it stops, every file comes in its turn', async () => {
  const s = server(), none = createBeforehand(s.fetch, { base: BASE, open: () => { throw Error('no workers here'); } });
  none.plan(['/a.glb'], 4);
  none.fetch('/a.glb');
  assert.deepEqual(s.urls, ['/a.glb']);
  const { page, line, hand, port } = pair();
  hand.plan(['/a.glb', '/b.glb', '/c.glb'], 2);
  await settle();
  await line.asked[0].ok('a');
  const waits = hand.fetch('/b.glb');
  port.onerror();
  await settle();
  assert.deepEqual(page.urls, ['/b.glb']);
  page.asked[0].ok('b');
  assert.equal(await (await waits).text(), 'b');
  assert.equal(await (await hand.fetch('/a.glb')).text(), 'a', 'what is here stays');
  hand.plan(['/c.glb'], 2);
  hand.fetch('/c.glb');
  assert.deepEqual(page.urls, ['/b.glb', '/c.glb']);
});

test('when nothing comes any more, on the worker\'s line either, it ends, and who waits for one of its files asks for it on the page\'s own', async () => {
  // (issue 897: a request without an answer. The page's second ask does not know what a worker waits for)
  const { page, line, hand, port } = pair();
  let ended = 0;
  port.terminate = () => { ended++; };
  hand.plan(['/lamp.glb', '/tree.glb'], 2);
  await settle();
  const lamp = hand.fetch('/lamp.glb');
  await settle();
  assert.deepEqual([line.asked.length, page.asked.length], [2, 0]);
  hand.close();
  await settle();
  assert.equal(ended, 1, 'its dead requests end with it');
  assert.deepEqual(page.urls, ['/lamp.glb'], 'the tree has its turn later');
  await page.asked[0].ok('lamp');
  assert.equal(await (await lamp).text(), 'lamp');
  hand.fetch('/tree.glb');
  hand.plan(['/car.glb'], 2);
  hand.close(); // (nothing comes for another while)
  assert.deepEqual([page.urls.at(-1), line.asked.length, ended], ['/tree.glb', 2, 1]);
});

test('as many at once as the line brings in a moment: none on a slow line, or while nobody knows how quick it is', () => {
  const mbps = (n) => roomFor(n * 1e6 / 8);
  assert.deepEqual([roomFor(0), roomFor(SLOW - 1), mbps(5)], [0, 0, 0]);
  assert.deepEqual([mbps(12), mbps(25), mbps(50), mbps(100), mbps(5000), roomFor(Infinity)], [1, 1, 3, AT_ONCE, AT_ONCE, AT_ONCE]);
});

test('on a slow line no file of the first half minute takes it from the near street: only the near street\'s own come before their turn', () => {
  const near = { h: 'tile', first: true, next: 0 }, car = { h: 'full car', first: false, next: 3 }, bench = { h: 'bench', first: false, next: 2 }, far = { h: 'pier', first: false, next: 0 };
  const names = (mbps) => beforeTurn([near, car, bench, far], mbps * 1e6 / 8).map(({ h }) => h);
  assert.deepEqual([names(0), names(12), names(25)], [['tile'], ['tile'], ['tile']]);
  assert.deepEqual([names(100), beforeTurn([car, far], Infinity)], [['tile', 'full car', 'bench'], [car]]);
  assert.ok(QUICK > SLOW);
});
