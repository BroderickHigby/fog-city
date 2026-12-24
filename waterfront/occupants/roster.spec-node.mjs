import assert from 'node:assert/strict';
import test from 'node:test';
import { CROWD_FILES, characterFor } from '../../src/render/crowd-humans.ts';
import { RUNNERS, JOGGERS, dealtOutfits, runnerOf } from '../promenade/runners/index.js';
import { CAST, RIDER_FILES, castFor } from './roster.mjs';

test('a phone casts eight of the characters, as many women as men, dealt evenly', () => {
  assert.equal(CAST, CROWD_FILES);
  assert.equal(RIDER_FILES.length, CROWD_FILES.length - 1);
  const phone = castFor(true);
  assert.equal(new Set(phone).size, 8);
  assert.ok(phone.every(file => CROWD_FILES.includes(file)));
  // characterFor() deals the first half (women) and the second (men) in turn. Two bodies stay out: Race Dax's, and one that cannot ride.
  phone.forEach((file, i) => assert.equal(file.includes('/Female_'), i < 4, file));
  assert.ok(!phone.some(file => /Male_Adult_(06|10)\./.test(file)));
  const worn = new Map();
  for (let id = 0; id < 80; id++) {
    const file = phone[characterFor(id, phone.length)];
    assert.ok(id - (worn.get(file)?.at(-1) ?? -100) >= 5, 'two people side by side wear the same body');
    worn.set(file, [...worn.get(file) ?? [], id]);
  }
  assert.ok([...worn.values()].every(ids => ids.length === 10));
});

test('joggers on a phone share four outfits, and the two local kits stay with their wearers', () => {
  assert.equal(JOGGERS, RUNNERS);
  assert.deepEqual(dealtOutfits(false), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(dealtOutfits(true).map(i => RUNNERS[i].gender), ['m', 'm', 'f', 'f']);
  for (const id of ['shirtless-shorts', 'tank-shorts']) assert.equal(runnerOf({ id: 5, runnerOutfit: id }).id, id);
});
