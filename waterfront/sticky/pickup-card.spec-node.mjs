import assert from 'node:assert/strict';
import test from 'node:test';
import { STOP_WORDS, pickupCard, way } from './pickup-card.mjs';

const fare = (phase) => ({ phase, calm: true, pickup: { label: 'Crissy Field' }, drop: { label: 'Fort Point · Golden Gate Bridge' } });

test('the pickup leg names who, where, how far, where they go and the stop control of each device', () => {
  assert.deepEqual(pickupCard({ fare: fare('pickup'), left: 1873, device: 'keys' }),
    { kicker: 'Your passenger', title: 'Passenger at Crissy Field', line: '1.9 km · to Fort Point · the Presidio', how: 'S to stop in the green circle' });
  assert.equal(pickupCard({ fare: fare('pickup'), left: 340, device: 'pad' }).how, 'LT to stop in the green circle');
  assert.equal(pickupCard({ fare: fare('pickup'), left: 340, device: 'touch' }).how, 'Pull the right stick to stop in the green circle');
  assert.equal(pickupCard({ fare: fare('pickup'), left: 340, device: 'trainer' }).how, 'Stop pedalling in the green circle');
  assert.equal(pickupCard({ fare: fare('pickup'), left: 340, device: 'joystick?' }).how, STOP_WORDS.keys);
  assert.equal(pickupCard({ fare: fare('pickup'), left: 340 }).line, '340 m · to Fort Point · the Presidio');
});

test('once the passenger is in, the card is the drop: where, how far, and the stop control only near it', () => {
  assert.deepEqual(pickupCard({ fare: fare('drop'), left: 2400, device: 'trainer' }), { kicker: 'Taking them to', title: 'Fort Point · the Presidio', line: '2.4 km', how: '' });
  assert.equal(pickupCard({ fare: fare('drop'), left: 120, device: 'trainer' }).how, 'Stop pedalling in the gold circle');
});

test('no card without the calm ride: another fare, no fare, a fare that ended', () => {
  assert.equal(pickupCard({}), null);
  assert.equal(pickupCard({ fare: { ...fare('pickup'), calm: false }, left: 300 }), null);
  assert.equal(pickupCard({ fare: { ...fare('done') }, left: 0 }), null);
});

test('meters read the way a player reads them', () => {
  assert.deepEqual([0, 4, 344, 949, 994, 996, 1873, 2412].map(way), ['10 m', '10 m', '340 m', '950 m', '990 m', '1.0 km', '1.9 km', '2.4 km']);
});

test('after the opening race: a trainer rider is booked the calm ride, anyone else keeps the list with its row', async () => {
  const { afterOpening } = await import('./pickup-card.mjs');
  assert.deepEqual(afterOpening({ ferry: true, rider: true }), { book: 'crissy', row: false });
  assert.deepEqual(afterOpening({ ferry: true, rider: false }), { book: null, row: true });
  assert.deepEqual(afterOpening({ ferry: true, loopFare: true, rider: true }), { book: 'marina', row: false });
  // (another start's line is not on Marina Blvd: no Crissy Field ride from there)
  assert.deepEqual(afterOpening({ ferry: false, rider: true }), { book: null, row: false });
});

test('hands off on a trainer: the card says the car stops by itself, one instruction (MacBook test of 577ad66c)', () => {
  const fare = { calm: true, phase: 'pickup', pickup: { label: 'Crissy Field' }, drop: { label: 'Fort Point · Golden Gate Bridge' } };
  assert.equal(pickupCard({ fare, left: 900, device: 'auto' }).how, 'The car stops for you at the green circle');
  assert.equal(pickupCard({ fare: { ...fare, phase: 'drop' }, left: 100, device: 'auto' }).how, 'The car stops for you at the gold circle');
});
