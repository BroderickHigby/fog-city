import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAgain, importAgain } from './second-try.mjs';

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
