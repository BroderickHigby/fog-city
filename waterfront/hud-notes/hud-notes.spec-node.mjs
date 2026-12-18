import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoteQueue, NOTE_MS, STALE_MS, MAX_WAITING } from './queue.mjs';

test('one note shows at a time, each for its own time, in the order they came', () => {
  const q = createNoteQueue();
  q.push({ title: 'First' }, 0);
  q.push({ title: 'Second' }, 10);
  assert.equal(q.tick(20).title, 'First');
  assert.equal(q.tick(NOTE_MS[1] + 19).title, 'First');
  assert.equal(q.tick(NOTE_MS[1] + 20).title, 'Second');
  assert.equal(q.tick(2 * NOTE_MS[1] + 21), null);
});

test('a big note goes before the routine ones that were waiting', () => {
  const q = createNoteQueue();
  q.push({ title: 'New street', priority: 0 }, 0);
  q.push({ title: 'Relic found', priority: 1 }, 1);
  q.push({ title: 'New rank', priority: 2 }, 2);
  assert.equal(q.tick(3).title, 'New rank');
  assert.equal(q.tick(3 + NOTE_MS[2]).title, 'Relic found');
  assert.equal(q.tick(3 + NOTE_MS[2] + NOTE_MS[1]).title, 'New street');
});

test('waiting notes with the same key become one and count how many', () => {
  const q = createNoteQueue();
  q.push({ title: 'Chestnut St', key: 'street', priority: 0 }, 0);
  q.push({ title: 'Scott St', key: 'street', priority: 0 }, 5);
  const third = q.push({ title: 'Beach St', key: 'street', priority: 0 }, 9);
  assert.equal(third.count, 3);
  assert.equal(q.size(), 1);
  const shown = q.tick(10);
  assert.equal(shown.title, 'Beach St');
  assert.equal(shown.count, 3);
  // (the note on screen is not merged into: the next one of the same key waits its turn)
  assert.equal(q.push({ title: 'Bay St', key: 'street', priority: 0 }, 11).count, 1);
});

test('while the game is busy nothing new starts, and the note on screen still ends on time', () => {
  const q = createNoteQueue();
  q.push({ title: 'Shown before the race' }, 0);
  assert.equal(q.tick(1).title, 'Shown before the race');
  q.push({ title: 'Came during the race', priority: 2 }, 2);
  assert.equal(q.tick(100, { hold: true }).title, 'Shown before the race');
  assert.equal(q.tick(1 + NOTE_MS[1], { hold: true }), null);
  assert.equal(q.tick(60_000, { hold: true }), null);
  assert.equal(q.tick(60_001).title, 'Came during the race');
});

test('a routine note that waited too long is dropped, a bigger one is kept', () => {
  const q = createNoteQueue();
  q.push({ title: 'Old street', priority: 0 }, 0);
  q.push({ title: 'Gig paid', priority: 2 }, 0);
  q.tick(STALE_MS + 1, { hold: true });
  assert.equal(q.size(), 1);
  assert.equal(q.tick(STALE_MS + 2).title, 'Gig paid');
});

test('the waiting list is bounded: the oldest routine note goes first', () => {
  const q = createNoteQueue();
  q.push({ title: 'Keep me', priority: 2 }, 0);
  for (let i = 0; i < MAX_WAITING + 3; i++) q.push({ title: 'Street ' + i, priority: 0 }, i);
  assert.equal(q.size(), MAX_WAITING);
  assert.equal(q.tick(100).title, 'Keep me');
  assert.equal(q.tick(100 + NOTE_MS[2]).title, 'Street 4');
});

test('a note needs a title; the defaults fill the rest; dismiss clears the screen', () => {
  const q = createNoteQueue();
  assert.equal(q.push({ line: 'no title' }, 0), null);
  assert.equal(q.push(null, 0), null);
  const n = q.push({ title: 'Hello', priority: 9, ms: 10 }, 0);
  assert.equal(n.priority, 2);
  assert.equal(n.ms, 800);
  assert.equal(n.tone, 'gold');
  assert.equal(q.tick(1).title, 'Hello');
  q.dismiss();
  assert.equal(q.current(), null);
  assert.equal(q.tick(2), null);
});
