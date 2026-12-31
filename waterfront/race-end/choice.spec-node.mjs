// LC_ALL=C node --test waterfront/race-end/choice.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { END, nearbyThings, endChoices, createEndChoice } from './choice.mjs';

const row = (name, more = {}) => ({ name, ...more });
const spots = [
  { id: 'getaway', x: 100, z: 0, row: row('Getaway') },
  { id: 'getaway', x: 30, z: 0, row: row('Getaway') },
  { id: 'jump', x: 0, z: 400, row: row('Jump') },
  { id: 'far', x: 5000, z: 0, row: row('Far away') },
  { id: 'last', x: 10, z: 0, row: row('Last race', { race: { rival: 'dax' } }) },
  { id: 'night', x: 12, z: 0, row: row('Robot night', { night: true }) },
  { id: 'cake', x: 0, z: 200, row: row('Cake run') },
];

test('only things that are really close, nearest first, two at most, one entry each', () => {
  const near = nearbyThings(spots, { x: 0, z: 0 });
  assert.deepEqual(near.map((t) => t.id), ['getaway', 'cake']);
  assert.equal(near[0].meters, 30);
  assert.ok(nearbyThings(spots, { x: 0, z: 0 }, { max: 5 }).every((t) => t.meters <= END.nearM));
});

test('never the story\'s last race, Robot night, or what is left out', () => {
  const ids = nearbyThings(spots, { x: 0, z: 0 }, { max: 9, not: ['getaway'] }).map((t) => t.id);
  assert.deepEqual(ids, ['cake', 'jump']);
  assert.deepEqual(nearbyThings(spots, null), []);
  assert.deepEqual(nearbyThings(spots, { x: 0, z: 0 }, { max: 0 }), []);
});

test('the buttons: next race, race again, the things here', () => {
  const list = endChoices({ next: { name: 'Lombard', level: 2 }, here: [{ id: 'cake', name: 'Cake run', meters: 200 }] });
  assert.deepEqual(list.map((c) => c.id), ['next', 'again', 'do:cake']);
  assert.equal(list[0].label, 'Next race · Level 2 · Lombard');
  assert.match(list[2].label, /^Cake run · 0\.1 mi$/);
  assert.deepEqual(endChoices({ next: null, again: false }), []);
});

test('the count starts the lit one; a held count waits; the D-pad lights another', () => {
  const c = createEndChoice();
  assert.ok(c.open('race:1', ['next', 'again'], { autoS: 7 }));
  assert.equal(c.open('race:1', ['next']), false, 'asked again each frame: nothing changes');
  assert.equal(c.lit(), 'next');
  assert.equal(c.step(6, { hold: true }), null);
  assert.equal(c.step(6), null);
  c.move(1, 7);
  assert.equal(c.lit(), 'again');
  assert.equal(c.step(6.5), null, 'the count started again for the new one');
  assert.equal(c.step(1), 'again');
  assert.equal(c.up(), false);
});

test('without a count the choice goes by itself, and starts nothing', () => {
  const c = createEndChoice();
  c.open('opening:1', ['getaway', 'next'], { pick: 'next' });
  assert.equal(c.lit(), 'next');
  assert.equal(c.step(END.lifeS - 1), null);
  assert.equal(c.up(), true);
  assert.equal(c.step(2), null);
  assert.equal(c.up(), false);
});

test('take and close', () => {
  const c = createEndChoice();
  c.open('race:2', ['next', 'again', 'do:cake']);
  c.move(-1);
  assert.equal(c.lit(), 'do:cake');
  assert.equal(c.take(), 'do:cake');
  c.open('race:3', ['next']);
  c.close('opening:');
  assert.equal(c.up(), true, 'another kind of choice stays');
  c.close('race:');
  assert.equal(c.up(), false);
});

test('a long stop (two minutes) holds the count where it was; pedalling again it goes on from there and starts the lit one', () => {
  const c = createEndChoice();
  c.open('race:3', ['next', 'again'], { autoS: END.rideS });
  for (let i = 0; i < 60; i++) c.step(1 / 60);
  const before = c.left();
  for (let i = 0; i < 120 * 60; i++) assert.equal(c.step(1 / 60, { hold: true }), null);
  assert.ok(c.up());
  assert.equal(c.left(), before);
  let started = null;
  for (let i = 0; i < END.rideS * 60 && !started; i++) started = c.step(1 / 60);
  assert.equal(started, 'next');
});

test('no key, no choice: open refuses it, and close and the count never throw (joined with other trainer work, a race end gave none)', () => {
  const c = createEndChoice();
  assert.equal(c.open(undefined, ['next', 'again'], { autoS: END.rideS }), false);
  assert.equal(c.open('', ['next'], { autoS: 1 }), false);
  assert.equal(c.up(), false);
  assert.doesNotThrow(() => { c.close('race:'); c.close(undefined); c.step(1 / 60); c.take(); });
  assert.ok(c.open('race:2', ['next'], { autoS: 0.05 }));
  assert.doesNotThrow(() => c.close(undefined));
  assert.equal(c.up(), false);
  assert.ok(c.open('race:3', ['next'], { autoS: 0.05 }));
  let started = null;
  for (let i = 0; i < 10 && !started; i++) started = c.step(1 / 60);
  assert.equal(started, 'next');
});
