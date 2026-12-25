import test from 'node:test';
import assert from 'node:assert/strict';
import { firstSong } from './first-song.mjs';

test('a new game starts on any song but the one of the last visit', () => {
  const kept = new Map(), storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  const titles = ['a', 'b', 'c', 'd'], seen = new Set();
  let last = -1;
  for (let i = 0; i < 200; i++) {
    const now = firstSong(titles, { storage });
    assert.notEqual(now, last);
    seen.add(last = now);
  }
  assert.equal(seen.size, 4);
});
test('without storage, and with one song, it still answers', () => {
  const broken = { getItem() { throw Error('no'); }, setItem() { throw Error('no'); } };
  assert.equal(firstSong(['a', 'b'], { storage: broken, random: () => .99 }), 1);
  assert.equal(firstSong(['a'], { storage: { getItem: () => 'a', setItem() {} } }), 0);
});
