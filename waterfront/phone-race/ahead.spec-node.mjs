import test from 'node:test';
import assert from 'node:assert/strict';
import { askAhead, countWaits } from './ahead.mjs';

/** A page whose line gives nothing until the test says so: { page, asked, give(name, bytes), end(name), fail(name) }. */
function pageOf() {
  const asked = [], open = new Map(), kept = new Map();
  const page = {
    performance, document: { baseURI: 'https://race.test/' },
    localStorage: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) },
    fetch(url) {
      const name = String(url).split('/').pop(); asked.push(name);
      return new Promise((yes, no) => { let line; const body = new ReadableStream({ start(it) { line = it; } }); const answer = new Response(body, { headers: { 'content-type': 'text/plain' } }); open.set(name, { yes: () => yes(answer), no, line }); });
    },
  };
  const settle = () => new Promise((done) => setTimeout(done, 5));
  return {
    page, asked, kept,
    async give(name, text) { const it = open.get(name); it.yes(); it.line.enqueue(new TextEncoder().encode(text)); await settle(); },
    async end(name) { open.get(name).line.close(); await settle(); },
    async fail(name) { open.get(name).no(new Error('no line')); await settle(); },
  };
}
const FILES = [['one', 4, 4, 0], ['two', 4, 4, 0], ['three', 4, 4, 0], ['four', 4e6, 4e6, 0], ['behind', 4, 4, 1]];

test('one file at a time until the program runs, then a few, and what comes behind the title last', async () => {
  const { page, asked, give, end } = pageOf(), it = askAhead(FILES, { page, most: 2 });
  assert.deepEqual(asked, ['one'], 'the line belongs to the program');
  await give('one', 'abcd'); await end('one');
  assert.deepEqual(asked, ['one', 'two']);
  it.here(() => {});
  assert.deepEqual(asked, ['one', 'two', 'three']);
  await give('three', 'abcd'); await end('three');
  assert.deepEqual(asked, ['one', 'two', 'three', 'four']);
  await give('two', 'abcd'); await end('two');
  assert.equal(asked.includes('behind'), false, 'the title view is not there yet');
  await give('four', 'x'.repeat(3.9e6));
  assert.equal(asked.at(-1), 'behind', 'its last piece is on the line: no pause');
});

test('the game reads each file once from here, and everything else from the line', async () => {
  const { page, asked, give, end } = pageOf(), it = askAhead(FILES.slice(0, 2), { page });
  assert.deepEqual(it.names(), ['https://race.test/one', 'https://race.test/two']);
  const answer = page.fetch('./one');
  await give('one', 'ab'); await give('one', 'cd'); await end('one');
  assert.equal(await (await answer).text(), 'abcd'); assert.equal((await answer).headers.get('content-type'), 'text/plain');
  assert.deepEqual(it.names(), ['https://race.test/two']);
  page.fetch('one'); page.fetch('song');
  assert.deepEqual(asked, ['one', 'two', 'one', 'song']);
});

test('the bar only goes forward, and is full when the game says so', async () => {
  const { page, kept, give, end } = pageOf(), it = askAhead(FILES.slice(0, 2), { page }), seen = [], look = (done) => seen.push(it.part(done));
  it.here(() => {});
  look(0); await give('one', 'abcd'); look(.2); await end('one'); look(.1); await give('two', 'abcd'); await end('two'); look(.9);
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b)); assert.ok(seen.at(-1) < 1);
  assert.equal(it.part(1), 1);
  const work = [...kept.values()][0]; assert.ok(Number(work) >= .3, 'the next visit knows how long this device works after the last file');
  await new Promise((done) => setTimeout(done, 400)); it.part(1);
  assert.equal([...kept.values()][0], work, 'what the game asks after its start is no work of the start');
});

test('a file that breaks off is asked for again, and after the last try the game hears of it', async () => {
  const { page, asked, give, end, fail } = pageOf();
  askAhead(FILES.slice(0, 1), { page, tries: 2 });
  const answer = page.fetch('one');
  await fail('one'); await new Promise((done) => setTimeout(done, 450)); // (it waits .4 s first)
  assert.deepEqual(asked, ['one', 'one']);
  await give('one', 'abcd'); await end('one');
  assert.equal(await (await answer).text(), 'abcd');

  const second = pageOf(); askAhead(FILES.slice(0, 1), { page: second.page, tries: 1 });
  const never = second.page.fetch('one'); await second.fail('one');
  await assert.rejects(never, /no line/);
});

test('the count waits for the rest of the street, at the top while it is far and at the end until it is there', () => {
  const at = (count, seconds) => countWaits({ phase: 'count', count }, seconds);
  assert.equal(at(3, 5), true); assert.equal(at(3, 2.4), false); assert.equal(at(2, 1.2), false); assert.equal(at(2, 2.5), true);
  assert.equal(at(1, 0), true, 'not one step of the race before it'); assert.equal(at(3, undefined), true);
  for (const phase of ['grid', 'race', 'done']) assert.equal(countWaits({ phase, count: 3 }, 99), false);
});
