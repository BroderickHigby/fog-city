import assert from 'node:assert/strict';
import { test } from 'node:test';
import { greenNote } from './instruments.js';

test('the wait at a red light stands behind the note of the drive, or alone', () => {
  assert.equal(greenNote('Drop off passenger · 41 s', 5), 'Drop off passenger · 41 s · Green in 5 s');
  assert.equal(greenNote('', 5), 'Green in 5 s'); // (a shift: the box with the clock says the rest)
});
