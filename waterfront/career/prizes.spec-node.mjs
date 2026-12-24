// LC_ALL=C node --test waterfront/career/prizes.spec-node.mjs
// The prizes in a session: the catch-up of an old save, a new rank, a relic set and the city, a reload that grants
// nothing twice, a page without the garage's door, a door that throws. The door is the real progress store.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPrizes, storedRelicIds, PRIZE_NOTE_MS } from './prizes.mjs';
import { RELICS, SETS } from '../relics/relics.mjs';
import { createProgressStore } from '../progress/store.mjs';
import { memoryStorage } from '../progress/test-helpers.mjs';

const setIds = (set) => RELICS.filter((r) => r.set === set).map((r) => r.id);
/** A game with the progress store on `storage`: the door, the facts, the notes. */
function game(storage = memoryStorage(), facts = {}) {
  const store = createProgressStore(storage, { warn: () => {} });
  const g = { storage, store, notes: [], rank: 1, relics: [], city: null, door: { grant: (kind, id, source) => store.grant(kind, id, source) }, ...facts };
  g.prizes = createPrizes({ door: () => g.door, rank: () => g.rank, relicIds: () => g.relics, city: () => g.city, note: (n) => g.notes.push(n), sets: SETS });
  return g;
}
const ticks = (g, n, step = 10) => { for (let t = 0; t < n; t += step) g.prizes.frame(step); };

test('the catch-up: an old save at rank 12 with the Dot-com set gets its five prizes and one note', () => {
  const g = game(undefined, { rank: 12, relics: setIds('dotcom') });
  const fresh = g.prizes.catchUp();
  assert.deepEqual(fresh.map((it) => it.id), ['curb-scrape-silver', 'marine-layer-pearl', 'graveyard-navy', 'tip-jar', 'dial-up']);
  for (const it of fresh) assert.equal(g.store.get().grants[it.kind + ':' + it.id], 'career');
  assert.equal(g.notes.length, 1);
  assert.equal(g.notes[0].title, '5 prizes are yours');
  assert.equal(g.notes[0].ms, PRIZE_NOTE_MS);
  // (the city is counted later: its prize comes when the streets module has its numbers)
  g.city = 12;
  ticks(g, 130);
  assert.ok(g.store.owns('paint', 'street-sign-green'));
  assert.equal(g.notes.at(-1).label, '10% of the city · prize');
  assert.equal(g.notes.length, 2);
});

test('a reload grants nothing twice and says nothing', () => {
  const storage = memoryStorage();
  const a = game(storage, { rank: 9, relics: setIds('web2'), city: 30 });
  assert.equal(a.prizes.catchUp().length, 3 + 1 + 2);
  const b = game(storage, { rank: 9, relics: setIds('web2'), city: 30 });
  assert.deepEqual(b.prizes.catchUp(), []);
  ticks(b, 400);
  assert.deepEqual(b.notes, []);
  assert.deepEqual(b.prizes.info().granted, []);
});

test('a new rank: its prizes are granted at once and handed to the rank-up note, once', () => {
  const g = game(undefined, { rank: 3 });
  g.prizes.catchUp();
  assert.deepEqual(g.notes.map((n) => n.title), ['Curb-scrape silver paint is yours']);
  assert.deepEqual(g.prizes.forRanks(3, 5), [], 'no prize at ranks 4 and 5');
  assert.deepEqual(g.prizes.forRanks(5, 6).map((it) => it.id), ['marine-layer-pearl']);
  assert.deepEqual(g.prizes.forRanks(5, 6), [], 'the same rank again gives nothing');
  assert.deepEqual(g.prizes.forRanks(6, 12).map((it) => it.id), ['graveyard-navy', 'tip-jar']);
  assert.equal(g.notes.length, 1, 'the rank-up note is the career\'s own: no second note here');
});

test('a relic set done: the prize waits for the next frame, so the relics\' own notes come first', () => {
  const g = game();
  g.prizes.catchUp();
  g.relics = setIds('crypto').slice(0, 9);
  g.prizes.relicFound(); g.prizes.frame(1);
  assert.equal(g.notes.length, 0, 'nine of ten: nothing yet');
  g.relics = setIds('crypto');
  g.prizes.relicFound();
  assert.equal(g.notes.length, 0, 'not in the event itself');
  g.prizes.frame(1);
  assert.ok(g.store.owns('paint', 'cold-storage-pearl'));
  assert.deepEqual([g.notes[0].label, g.notes[0].title, g.notes[0].tone, g.notes[0].priority], ['Crypto Winter set · prize', 'Cold storage pearl paint is yours', 'gold', 2]);
  // (the last relic of all: the set's prize and the collection's, a note each)
  g.relics = RELICS.map((r) => r.id);
  g.prizes.relicFound(); g.prizes.frame(1);
  const titles = g.notes.slice(1).map((n) => n.title);
  assert.deepEqual(titles, ['Dial-up horn is yours', 'Beta badge lime paint is yours', 'Push alert horn is yours', 'Hallucination pearl paint is yours', 'Boom and bust paint is yours']);
  assert.equal(g.notes.at(-1).label, 'Every relic · prize');
});

test('the city: 10% and 25%, looked at after a new street and at most every half second', () => {
  const g = game(undefined, { city: 4 });
  g.prizes.catchUp();
  assert.equal(g.prizes.info().cityKnown, true);
  g.city = 10.2;
  g.prizes.streetDriven(); g.prizes.frame(10);
  assert.ok(!g.store.owns('paint', 'street-sign-green'), 'not before half a second');
  ticks(g, 30);
  assert.ok(g.store.owns('paint', 'street-sign-green'));
  assert.equal(g.notes.at(-1).priority, 1, 'after the streets module\'s own 10% note (priority 1)');
  g.city = 25;
  ticks(g, 60);
  assert.ok(!g.store.owns('horn', 'hilltop-echo'), 'no new street, no look');
  g.prizes.streetDriven(); ticks(g, 40);
  assert.ok(g.store.owns('horn', 'hilltop-echo'));
  assert.equal(g.notes.at(-1).priority, 2);
  assert.equal(g.notes.filter((n) => n.label?.includes('of the city')).length, 2);
  // (both won: the streets' numbers are not asked for again, however many streets come)
  assert.equal(g.prizes.info().cityDone, true);
  let asked = 0;
  const h = createPrizes({ door: () => g.door, rank: () => 1, city: () => { asked++; return 30; }, sets: SETS });
  h.catchUp();
  const first = asked;
  for (let i = 0; i < 20; i++) { h.streetDriven(); h.frame(40); }
  assert.equal(asked, first, 'a save that owns both: one look at the start, then none');
});

test('no garage on the page: nothing granted, nothing said; when the door comes the catch-up runs', () => {
  const g = game(undefined, { rank: 6 });
  const door = g.door;
  g.door = null;
  assert.deepEqual(g.prizes.catchUp(), []);
  assert.deepEqual(g.prizes.forRanks(6, 9), []);
  assert.equal(g.notes.length, 0);
  assert.equal(g.prizes.info().waiting, true);
  ticks(g, 600);
  assert.equal(g.notes.length, 0);
  g.door = door;
  ticks(g, 310);
  assert.ok(g.store.owns('paint', 'curb-scrape-silver') && g.store.owns('paint', 'marine-layer-pearl'));
  assert.equal(g.prizes.info().waiting, false);
  assert.equal(g.notes.length, 1);
});

test('a door or a fact that throws never breaks the career', () => {
  const g = game(undefined, { rank: 30 });
  g.door = { grant() { throw new Error('quota'); } };
  assert.deepEqual(g.prizes.catchUp(), []);
  const h = createPrizes({ door: () => ({ grant: () => true }), rank: () => 3, relicIds: () => { throw new Error('x'); }, city: () => { throw new Error('y'); }, note: () => { throw new Error('z'); } });
  assert.deepEqual(h.catchUp().map((it) => it.id), ['curb-scrape-silver']);
  h.relicFound(); h.streetDriven();
  for (let i = 0; i < 50; i++) h.frame(10);
});

test('the relics\' own record: the found ids, and nothing from a record that cannot be read', () => {
  const s = memoryStorage({ 'fog-city-relics.v1': JSON.stringify({ v: 1, found: { 'launch-flutes': 1, 'tag-cloud': 2 }, bonus: {} }) });
  assert.deepEqual(storedRelicIds(s), ['launch-flutes', 'tag-cloud']);
  for (const bad of ['{', 'null', '[]', '{"v":2,"found":{"a":1}}', '{"v":1,"found":["a"]}']) assert.deepEqual(storedRelicIds(memoryStorage({ 'fog-city-relics.v1': bad })), [], bad);
  assert.deepEqual(storedRelicIds(null), []);
});
