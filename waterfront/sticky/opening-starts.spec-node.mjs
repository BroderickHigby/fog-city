// node --test waterfront/sticky/opening-starts.spec-node.mjs — which race a page opens on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAWN_STARTS, FERRY_START, OPENING_STARTS, STARTS_KEY, drawStart, namedStart, openingStartFor } from './opening-starts.mjs';

const ids = Object.keys(OPENING_STARTS), q = (s) => new URLSearchParams(s);
/** The same "random" numbers on every run. */
const numbers = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const memory = (start = {}) => ({ data: { ...start }, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; } });

test('the first start of a new browser is away from the Ferry Building, never the same twice in a row, all come in each round', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const storage = memory(), random = numbers(seed * 7919), seen = [];
    for (let i = 0; i < 40; i++) seen.push(openingStartFor(q(''), { storage, random }));
    assert.notEqual(seen[0], FERRY_START);
    seen.forEach((id, i) => { if (i) assert.notEqual(id, seen[i - 1], 'seed ' + seed); });
    assert.ok(seen.every((id) => DRAWN_STARTS.includes(id)));
    // (a round holds all of them but the last start of the round before)
    for (const id of DRAWN_STARTS) assert.ok(seen.slice(0, 2 * DRAWN_STARTS.length).includes(id), id + ' within two rounds, seed ' + seed);
  }
});

test('a start named in the address, a test tool and an invitation to friends are not drawn', () => {
  const storage = memory();
  for (const id of ids) assert.equal(openingStartFor(q('start=' + id), { storage }), id);
  assert.equal(openingStartFor(q(''), { storage, automated: true }), FERRY_START);
  assert.equal(openingStartFor(q('mp=room'), { storage }), FERRY_START);
  assert.equal(openingStartFor(q('opening=1'), { storage }), FERRY_START);
  assert.equal(storage.data[STARTS_KEY], undefined, 'none of them uses up a start');
  assert.equal(namedStart(q('start=random'), true), null, 'a test tool can ask for the draw');
  assert.equal(namedStart(q('start=nowhere')), null);
});

test('a broken or old record, or no storage, still gives a start', () => {
  const broken = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  for (const storage of [null, broken, memory({ [STARTS_KEY]: '{not json' }), memory({ [STARTS_KEY]: '{"last":"gone","left":["gone"]}' })])
    assert.ok(DRAWN_STARTS.includes(openingStartFor(q(''), { storage })));
  assert.notEqual(drawStart({ last: 'lombard', left: ['lombard'] }, () => 0).id, 'lombard');
});

test('a record from before a start rested does not bring it back', () => {
  for (let i = 0; i < 20; i++) assert.ok(DRAWN_STARTS.includes(drawStart({ last: 'divisadero', left: ['lombard', 'russian-hill'] }, () => i / 20).id));
});
