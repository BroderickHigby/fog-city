// LC_ALL=C node --test waterfront/race/field-trial.spec-node.mjs
// The race size a computer can carry, measured before the first race (field-trial.mjs) and paid fairly (field.mjs fullFieldPlace).
import assert from 'node:assert/strict';
import test from 'node:test';
import { TRIAL, createFieldTrial, fieldSizeForTrial, keptSize, keepSize, KEPT_KEY } from './field-trial.mjs';
import { FIELD_SIZE, CHASE, fullFieldPlace } from './field.mjs';

test('a fast computer keeps the full field; a slow one gets fewer cars, a very slow one the fewest', () => {
  const per = (ms, rivals) => ms / rivals;
  assert.equal(fieldSizeForTrial(per(2, 23)), FIELD_SIZE.full, 'a tick of 2 ms for 23 rivals');
  assert.equal(fieldSizeForTrial(per(2, 23), true), FIELD_SIZE.phone, 'a phone never has more than its own size');
  assert.equal(fieldSizeForTrial(per(TRIAL.budget * 1.4, 23)), FIELD_SIZE.slow);
  assert.equal(fieldSizeForTrial(per(TRIAL.budget * 4, 23)), FIELD_SIZE.slowest);
  assert.equal(fieldSizeForTrial(null), FIELD_SIZE.full, 'nothing measured: the full field, as before');
  assert.ok(FIELD_SIZE.slowest > CHASE.cars, 'still a big field: the pack rules hold');
});

test('the trial skips its first ticks and answers with its faster ticks: a busy moment does not decide it', () => {
  const t = createFieldTrial({ ticks: 8, skip: 2 });
  t.feed(500, 23); t.feed(400, 23); // (compiling: not counted)
  for (const ms of [2.3, 2.3, 2.4, 2.3, 2.5, 2.3, 2.4]) { t.feed(ms, 23); assert.equal(t.done(), false); }
  t.feed(90, 23); // (one long tick: a garbage collection)
  assert.equal(t.done(), true);
  assert.equal(t.perCar(), 2.3 / 23);
  t.feed(1000, 23);
  assert.equal(t.perCar(), 2.3 / 23, 'measured once: later ticks change nothing');
});

test('ticks that vary a lot are measured again, and the last try counts', () => {
  const t = createFieldTrial({ ticks: 4, skip: 0, again: 1 });
  for (const ms of [2, 2, 9, 9]) t.feed(ms, 23); // (half of them slow: the computer was busy)
  assert.equal(t.done(), false, 'measured again');
  assert.equal(t.info().tries, 2);
  for (const ms of [2, 2, 2.1, 2.2]) t.feed(ms, 23);
  assert.equal(t.done(), true);
  assert.equal(fieldSizeForTrial(t.perCar()), FIELD_SIZE.full);
  const u = createFieldTrial({ ticks: 4, skip: 0, again: 1 });
  for (const ms of [2, 2, 9, 9, 3, 3, 12, 12]) u.feed(ms, 23);
  assert.equal(u.done(), true, 'the last try counts whatever it is');
});

test('a close call keeps the larger field', () => {
  assert.equal(fieldSizeForTrial(TRIAL.budget * 1.1 / 23), FIELD_SIZE.full, '10 percent over the budget: still 24 cars');
  assert.equal(fieldSizeForTrial(TRIAL.budget * 1.3 / 23), FIELD_SIZE.slow);
});

test('a cut field pays by the place stretched over a full field', () => {
  assert.equal(fullFieldPlace(1, 10), 1);
  assert.equal(fullFieldPlace(2, 10), 4);
  assert.equal(fullFieldPlace(10, 10), 24, 'last is last');
  assert.equal(fullFieldPlace(3, 14), 5);
  assert.equal(fullFieldPlace(5, 24), 5, 'a full field is unchanged');
  for (let cars = 2; cars < 24; cars++) for (let p = 2; p <= cars; p++) assert.ok(fullFieldPlace(p, cars) >= p, 'never paid better than the true place');
});

test('a device keeps the size it chose: near a limit the race does not change from one visit to the next', () => {
  const at = (share) => TRIAL.budget * TRIAL.close * share / 23; // (one rival's ms when 23 rivals take `share` of the limit)
  assert.equal(fieldSizeForTrial(at(1.1)), FIELD_SIZE.slow, 'just over the limit, measured fresh: 14 cars');
  assert.equal(fieldSizeForTrial(at(1.1), false, FIELD_SIZE.full), FIELD_SIZE.full, 'kept 24 and just over: still 24');
  assert.equal(fieldSizeForTrial(at(1.6), false, FIELD_SIZE.full), FIELD_SIZE.slow, 'kept 24 and well over: 14');
  assert.equal(fieldSizeForTrial(at(.95), false, FIELD_SIZE.slow), FIELD_SIZE.slow, 'kept 14 and just under: still 14');
  assert.equal(fieldSizeForTrial(at(.6), false, FIELD_SIZE.slow), FIELD_SIZE.full, 'kept 14 and well under: 24');
  assert.equal(fieldSizeForTrial(null, false, FIELD_SIZE.slow), FIELD_SIZE.slow, 'nothing measured: the kept size');
  assert.equal(fieldSizeForTrial(at(.5), true, FIELD_SIZE.full), FIELD_SIZE.phone, 'a phone never takes more than its own size');
});

test('the chosen size is kept in the browser, and a blocked storage changes nothing', () => {
  const box = new Map(), storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  assert.equal(keptSize(storage), null);
  keepSize(14, storage);
  assert.equal(keptSize(storage), 14);
  assert.match(box.get(KEPT_KEY), /14/);
  const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };
  assert.equal(keptSize(blocked), null);
  assert.doesNotThrow(() => keepSize(10, blocked));
});
