// The room's notes under the loop's clean screen: lasting ones wait, passing ones go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST_HELD, createNotes } from './quiet.mjs';

test('notes wait for the loop to end, and passing ones are dropped', () => {
  let quiet = false;
  const seen = [], notes = createNotes({ isQuiet: () => quiet, show: (text) => seen.push(text) });
  notes.add('A joined');
  notes.add('A: Hi!', { passing: true });
  assert.deepEqual(seen, ['A joined', 'A: Hi!'], 'shown at once on a normal screen');
  quiet = true;
  notes.add('A honked', { passing: true });
  for (const who of 'BCDE') notes.add(who + ' joined');
  assert.equal(notes.flush(), false);
  assert.equal(seen.length, 2, 'nothing shows during the loop');
  quiet = false;
  assert.equal(notes.flush(), true);
  assert.deepEqual(seen.slice(2), ['C joined', 'D joined', 'E joined'].slice(-MOST_HELD));
  assert.equal(notes.flush(), true);
  assert.equal(seen.length, 2 + MOST_HELD, 'each once');
});
