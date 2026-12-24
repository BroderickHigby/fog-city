import assert from 'node:assert/strict';
import test from 'node:test';
import { gapRows } from './result-rows.mjs';

test('a race with Dax: the gap to Dax', () => {
  assert.deepEqual(gapRows(123.4, null), [['Gap', '400 ft']]);
  assert.deepEqual(gapRows(40, { rival: 'dax' }), [['Gap', '150 ft']]);
});

test('a rival\'s rematch (Dax does not race): no Gap row', () => {
  assert.deepEqual(gapRows(2734, { rival: 'wes' }), []);
  assert.deepEqual(gapRows(2734, { rival: 'priya', won: true }), []);
});
