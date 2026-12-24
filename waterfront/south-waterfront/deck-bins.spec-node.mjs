import test from 'node:test';
import assert from 'node:assert/strict';
import { deckTops } from './deck-bins.mjs';

const rect = (x, z, w, d) => [[x, z], [x + w, z], [x + w, z + d], [x, z + d]];
const inside = ([a, , c], x, z) => x >= a[0] && x < c[0] && z >= a[1] && z < c[1];

test('gives the same top as a search through every deck', () => {
  let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const decks = Array.from({ length: 160 }, () => ({ poly: rect(r() * 200 - 100, r() * 200 - 100, 1 + r() * 60, 1 + r() * 9), top: r() * 4 }));
  const at = deckTops(decks);
  let hits = 0;
  for (let i = 0; i < 20000; i++) {
    const x = r() * 260 - 130, z = r() * 260 - 130;
    const tops = decks.filter((d) => inside(d.poly, x, z)).map((d) => d.top);
    assert.equal(at(x, z), tops.length ? Math.max(...tops) : null);
    if (tops.length) hits++;
  }
  assert.ok(hits > 2000);
});

test('a ramp answers for itself, a little past its edge too, and a lawn gives its own height', () => {
  const ramp = { poly: rect(1, 1, 5, 2), top: 9, heightAt: (x) => (x > 0.9 && x < 6.1 ? x / 10 : null) };
  const at = deckTops([ramp, { poly: rect(20, 1, 5, 5), top: 1, bed: 'b' }], (bed, x) => (bed === 'b' ? x / 100 : null));
  assert.equal(at(0.95, 2), 0.095);
  assert.equal(at(7, 2), null);
  assert.equal(at(22, 3), 0.22);
});
