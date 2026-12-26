import test from 'node:test';
import assert from 'node:assert/strict';
import { readable, scenario } from './flow.mjs';

test('the most words at one time, and the texts that go before they can be read', () => {
  const lines = [
    { at: 0, gone: 10, where: 'notice', text: 'Pick up your rider', count: 4 },
    { at: 4, gone: 4.5, where: 'card', text: 'Drive eight new blocks of the city', count: 7 },
    { at: 9, gone: null, where: 'map', text: 'Old Mason St', count: 3 },
  ];
  const { most, short } = readable(lines);
  assert.equal(most.words, 11);
  assert.equal(most.at, 4);
  assert.deepEqual(short.map((l) => [l.at, l.seconds, l.needs]), [[4, .5, 2.3]]);
});

test('a text that still stands at the end is not too short, and one word is read at once', () => {
  assert.deepEqual(readable([{ at: 3, gone: null, where: 'a', text: 'Keep driving', count: 2 }, { at: 1, gone: 1.2, where: 'b', text: 'GO', count: 1 }]).short, []);
  assert.equal(readable([]).most.words, 0);
});

test('the play is the first visit with keys, with the page file for the words', () => {
  assert.equal(scenario.id, 'flow-first-visit');
  assert.equal(scenario.page.length, 2);
});
