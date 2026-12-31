import test from 'node:test';
import assert from 'node:assert/strict';
import { askAgain, fetchAgain, importAgain } from './second-try.mjs';

const waits = [1, 1, 1], base = 'https://game.test/play/';
/** A server that gives these answers in turn (a number: that status; an Error: no connection), then 200. */
function server(...answers) {
  const asked = [];
  const ask = async (input) => {
    asked.push(String(input?.url ?? input));
    const next = answers.shift() ?? 200;
    if (next instanceof Error) throw next;
    return new Response(next === 200 ? 'file' : 'no', { status: next });
  };
  return { asked, fetch: fetchAgain(ask, { waits, base }) };
}

test('a file that is refused or cut off is asked for again', async () => {
  const s = server(503, new TypeError('Failed to fetch'));
  assert.equal(await (await s.fetch('./assets/a.glb')).text(), 'file');
  assert.equal(s.asked.length, 3);
});

test('a file that stays refused gives its last answer; no connection gives its error', async () => {
  const s = server(503, 503, 503, 503, 503);
  assert.equal((await s.fetch('./a.glb')).status, 503);
  assert.equal(s.asked.length, 4);
  const down = () => new TypeError('Failed to fetch');
  await assert.rejects(server(down(), down(), down(), down()).fetch('./a.glb'), /Failed to fetch/);
});

test('one try only: a missing file, another server, a POST', async () => {
  for (const [status, ...call] of [[404, './a.glb'], [503, 'https://board.test/top'], [503, './a', { method: 'POST' }], [503, new Request('https://game.test/a', { method: 'POST' })]]) {
    const s = server(status);
    assert.equal((await s.fetch(...call)).status, status);
    assert.equal(s.asked.length, 1);
  }
});

test('a caller that gives up is not asked for again', async () => {
  const stop = new AbortController();
  const s = server(503);
  const answer = s.fetch('./a.glb', { signal: stop.signal });
  stop.abort();
  await assert.rejects(answer, { name: 'AbortError' });
  assert.equal(s.asked.length, 1);
});

/** A server that answers when the test says so: ends[n](a Response or an Error) ends the request n. */
function quiet() {
  const asked = [], ends = [];
  const ask = (input) => { asked.push(String(input?.url ?? input)); return new Promise((resolve, reject) => ends.push((end) => (end instanceof Error ? reject(end) : resolve(end)))); };
  return { asked, ends, fetch: fetchAgain(ask, { waits, base }) };
}
const turn = () => new Promise((done) => setTimeout(done, 5));

test('a file that nobody answers is asked for once more when nothing comes any more, and the first answer counts', async () => {
  const s = quiet(), file = s.fetch('./assets/a.bin?v=2', { priority: 'high' });
  assert.equal(askAgain(), 1);
  assert.deepEqual(s.asked, ['./assets/a.bin?v=2', 'https://game.test/play/assets/a.bin?v=2&again=1'], 'another address: a browser may let a second request for the same one wait for the first');
  s.ends[1](new Response('second'));
  assert.equal(await (await file).text(), 'second');
  s.ends[0](new Response('first')); // (nobody waits for it any more)
  assert.equal(askAgain(), 0);
  const request = quiet(), asked = request.fetch(new Request('https://game.test/play/b.bin', { headers: { range: 'bytes=0-9' } }));
  askAgain();
  request.ends[0](new Response('first'));
  assert.equal(await (await asked).text(), 'first');
  assert.equal(request.asked[1], 'https://game.test/play/b.bin?again=1');
});

test('a file that still has no answer is asked for again each time that nothing comes, also when one of its requests has failed', async () => {
  const s = quiet(), file = s.fetch('./assets/a.bin');
  askAgain();
  s.ends[0](new TypeError('Failed to fetch')); // (the first line is cut in the end, and the second request gets no answer either)
  await turn();
  assert.equal(askAgain(), 1);
  assert.deepEqual(s.asked.slice(1), ['https://game.test/play/assets/a.bin?again=1', 'https://game.test/play/assets/a.bin?again=2']);
  s.ends[2](new Response('third'));
  assert.equal(await (await file).text(), 'third');
  assert.equal(askAgain(), 0);
});

test('the answer that comes later is let go: a file does not come over the line twice', async () => {
  let gone = 0;
  const long = () => new Response(new ReadableStream({ cancel() { gone++; } }));
  const s = quiet(), file = s.fetch('./assets/a.bin');
  askAgain();
  s.ends[1](long());
  const first = await file;
  assert.equal(gone, 0);
  s.ends[0](long());
  await turn();
  assert.equal(gone, 1);
  assert.equal(first.bodyUsed, false, 'the one that counts stays whole');
});

test('a file that has its answer is not asked for again, nor a call to another server', async () => {
  const s = quiet(), file = s.fetch('./a.bin'), board = s.fetch('https://board.test/top');
  s.ends[0](new Response('file'));
  await file;
  assert.equal(askAgain(), 0);
  s.ends[1](new Response('top'));
  await board;
});

test('the second request is no loss: its error counts only when the first has failed too, and then the later tries follow', async () => {
  const s = quiet(), file = s.fetch('./a.bin');
  askAgain();
  s.ends[1](new TypeError('Failed to fetch'));
  await turn();
  assert.equal(s.asked.length, 2, 'the first still waits');
  s.ends[0](new TypeError('Failed to fetch'));
  await turn();
  assert.equal(s.asked.length, 3);
  s.ends[2](new Response('file'));
  assert.equal(await (await file).text(), 'file');
});

test('a module that did not arrive is imported again; an error in its own code is not', async () => {
  let n = 0;
  const messages = ['Failed to fetch dynamically imported module: x', 'error loading dynamically imported module: x', 'Importing a module script failed.'];
  assert.equal(await importAgain(async () => { if (n < 3) throw new TypeError(messages[n++]); return 'part'; }, waits), 'part');
  let own = 0;
  await assert.rejects(importAgain(async () => { own++; throw new TypeError('x is not a function'); }, waits), /not a function/);
  assert.equal(own, 1);
  let tries = 0;
  await assert.rejects(importAgain(async () => { tries++; throw new TypeError(messages[0]); }, waits), /Failed to fetch/);
  assert.equal(tries, 1 + 2 + 3 + 4); // (each round starts at the plain address)
});

test('a browser that keeps a failed import: another address gets the file, and every caller gets the same copy', async () => {
  const map = new Map(), asked = []; // address -> its module, or null for one that failed
  let refusals = 2;
  const load = async () => {
    const address = './part.js' + (globalThis.__fcAgain || '');
    await null;
    if (!map.has(address)) { asked.push(address); map.set(address, refusals-- > 0 ? null : { address }); }
    if (!map.get(address)) throw new TypeError('Importing a module script failed.');
    return map.get(address);
  };
  const first = await importAgain(load, waits), second = await importAgain(load, waits);
  assert.equal(first.address, './part.js?again=2');
  assert.equal(second, first);
  assert.deepEqual(asked, ['./part.js', './part.js?again=1', './part.js?again=2']);
  assert.equal(globalThis.__fcAgain, '');
});
