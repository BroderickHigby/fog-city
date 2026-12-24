import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameEvents, emitGameEvent, onGameEvent, recentGameEvents, GAME_EVENTS } from './game-events.mjs';

test('a listener gets the event with its type, its time and its detail', () => {
  const bus = createGameEvents(() => 1234);
  const seen = [];
  bus.on((e) => seen.push(e));
  const sent = bus.emit('fare', { cents: 1850, metres: 640 });
  assert.deepEqual(seen, [{ cents: 1850, metres: 640, type: 'fare', at: 1234 }]);
  assert.equal(sent, seen[0]);
  assert.ok(Object.isFrozen(seen[0]), 'a listener cannot change what the next one reads');
});

test('a listener can ask for some types only, and can stop', () => {
  const bus = createGameEvents();
  const fares = [], both = [];
  const stop = bus.on((e) => fares.push(e.type), 'fare');
  bus.on((e) => both.push(e.type), ['fare', 'race']);
  bus.emit('fare'); bus.emit('race'); bus.emit('relic');
  stop();
  bus.emit('fare');
  assert.deepEqual(fares, ['fare']);
  assert.deepEqual(both, ['fare', 'race', 'fare']);
  assert.equal(bus.count(), 1);
});

test('a listener that throws does not stop the others or the caller', (t) => {
  const bus = createGameEvents();
  t.mock.method(console, 'warn', () => {});
  const seen = [];
  bus.on(() => { throw new Error('broken listener'); });
  bus.on((e) => seen.push(e.type));
  assert.doesNotThrow(() => bus.emit('race', { won: true }));
  assert.deepEqual(seen, ['race']);
  assert.equal(console.warn.mock.callCount(), 1);
});

test('a detail cannot replace the type or the time, and a missing type is not an event', () => {
  const bus = createGameEvents(() => 7);
  const seen = [];
  bus.on((e) => seen.push(e));
  bus.emit('gig', { type: 'fare', at: 99, id: 'g1' });
  assert.deepEqual(seen, [{ id: 'g1', type: 'gig', at: 7 }]);
  assert.equal(bus.emit(''), null);
  assert.equal(bus.emit(undefined), null);
  assert.equal(seen.length, 1);
});

test('the last events are kept for tests and pictures, oldest first, and the list is bounded', () => {
  const bus = createGameEvents();
  for (let i = 0; i < 75; i++) bus.emit('street', { id: i });
  const recent = bus.recent();
  assert.equal(recent.length, 60);
  assert.equal(recent[0].id, 15);
  assert.equal(recent.at(-1).id, 74);
  assert.deepEqual(bus.recent(2).map((e) => e.id), [73, 74]);
});

test('the game shares one bus', () => {
  const seen = [];
  const stop = onGameEvent((e) => seen.push(e.type), 'rank');
  emitGameEvent('rank', { rank: 2 });
  stop();
  assert.deepEqual(seen, ['rank']);
  assert.equal(recentGameEvents(1)[0].rank, 2);
  assert.ok(GAME_EVENTS.includes('rank') && GAME_EVENTS.includes('fare'));
});
