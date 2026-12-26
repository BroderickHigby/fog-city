// Four races in a row over both pieces of the street: node --test waterfront/phone-race/tour.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTour } from './tour.mjs';

const memory = () => { const kept = new Map(); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), kept }; };
const pages = { piers: './', gate: './gate.html' };

test('from the Ferry Building to the Golden Gate Bridge and back, with one button after each race', () => {
  const store = memory(), seen = []; let here = 'piers', back = false;
  for (let race = 0; race < 5; race++) {
    const next = createTour({ here, pages, store }).after(back);
    seen.push([here, back, Boolean(next.page)]);
    if (next.page) assert.equal(next.page, pages[next.piece]); else assert.equal(next.piece, here);
    ({ piece: here, back } = next);
  }
  assert.deepEqual(seen, [['piers', false, true], ['gate', false, false], ['gate', true, true], ['piers', true, false], ['piers', false, true]], 'where, on the way back, and whether the next race is on the other page');
});

test('a build with one piece races there and back, as before', () => {
  for (const here of ['piers', 'gate']) {
    const tour = createTour({ here });
    assert.deepEqual(tour.after(false), { piece: here, back: true, page: null });
    assert.deepEqual(tour.after(true), { piece: here, back: false, page: null });
  }
});

test('the next page hears once what the page before it knows', () => {
  const store = memory(); let now = 1000;
  const from = createTour({ here: 'gate', pages, store, clock: () => now });
  from.leave(from.after(true), { radio: 81.5, rounds: 3 });
  now += 4000;
  assert.equal(createTour({ here: 'gate', pages, store, clock: () => now }).arrive(), null, 'it was not for this page');
  from.leave(from.after(true), { radio: 81.5, rounds: 3 });
  const to = createTour({ here: 'piers', pages, store, clock: () => now });
  assert.deepEqual(to.arrive(), { back: true, radio: 81.5, rounds: 3 });
  assert.equal(to.arrive(), null, 'after a reload the game opens on its first picture');
});

test('an old note is no order: who comes back an hour later finds the first picture', () => {
  const store = memory(); let now = 1000;
  const from = createTour({ here: 'piers', pages, store, clock: () => now });
  from.leave(from.after(false), {});
  now += 3600_000;
  assert.equal(createTour({ here: 'gate', pages, store, clock: () => now }).arrive(), null);
});

test('a page without a storage, or with a broken one, still goes on to the next piece', () => {
  const refuses = { getItem() { throw Error('no'); }, setItem() { throw Error('no'); }, removeItem() { throw Error('no'); } };
  const broken = memory(); broken.setItem('fogcity.phone.tour', '{oops');
  for (const store of [null, refuses, broken]) {
    const tour = createTour({ here: 'piers', pages, store });
    assert.equal(tour.arrive(), null);
    assert.equal(tour.after(false).page, './gate.html');
    tour.leave(tour.after(false), { radio: 1 });
  }
});
