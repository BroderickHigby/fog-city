// The robots that count the surprises in the street (scenarios/surprises.mjs): how the waits are counted, and what is a fault.
import test from 'node:test';
import assert from 'node:assert/strict';
import { driveFaults, middle, rowFaults, scenarios, waits } from './scenarios/surprises.mjs';

const thing = (began, over, more = {}) => ({ id: 'van', began, over, wrong: null, words: 0, ...more });

test('a wait goes from the end of one thing to the beginning of the next, and the end of the drive counts', () => {
  assert.deepEqual(waits([thing(10, 20), thing(50, 60)], 100), [10, 30, 40]);
  // (in any order; two at once are no wait; one that is still there at the end)
  assert.deepEqual(waits([thing(50, 60), thing(10, 55)], 60), [10]);
  assert.deepEqual(waits([thing(0, null)], 100), []);
  assert.deepEqual(waits([], 100), [100]);
});

test('the middle one of a list', () => {
  assert.equal(middle([5, 1, 9]), 5);
  assert.equal(middle([]), null);
});

test('a drive is good when something new comes at least every minute and half of the waits are under 40 seconds', () => {
  const rows = [thing(20, 30), thing(55, 65), thing(90, 100)];
  assert.deepEqual(driveFaults({ rows, others: [], end: 120 }), []);
  assert.match(driveFaults({ rows, others: [], end: 170 }).join(), /longest wait for something new was 70 s/);
  // (a silly thing beside the road or a mission that calls is something new too)
  assert.deepEqual(driveFaults({ rows, others: [thing(130, 133)], end: 170 }), []);
  assert.match(driveFaults({ rows: [thing(45, 46), thing(95, 96)], others: [], end: 140 }).join(), /half of the waits/);
});

test('a quiet minute after a game is no wait: nothing may start in it, and the wait begins at its end', () => {
  const rows = [thing(20, 30), thing(125, 135)];
  assert.match(driveFaults({ rows, others: [], end: 140 }).join(), /longest wait for something new was 95 s/);
  assert.deepEqual(driveFaults({ rows, others: [], rests: [thing(40, 100)], end: 140 }), []);
  assert.match(rowFaults([thing(50, 60, { wrong: { 'the quiet minute': true } })])[0], /van came at a wrong time \(the quiet minute: true\)/);
});

test('a drive without one surprise in the street fails, whatever else is new', () => {
  assert.match(driveFaults({ rows: [], others: [thing(10, 13), thing(30, 33)], end: 50 }).join(), /no surprise came in the street/);
});

test('one at a wrong time and one that writes a sentence are faults', () => {
  assert.deepEqual(rowFaults([thing(0, 9)]), []);
  assert.match(rowFaults([thing(0, 9, { wrong: { fare: 'drop', foot: false, race: 'idle', mission: null } })])[0], /van came at a wrong time \(fare: drop, race: idle\)/);
  assert.match(rowFaults([thing(0, 9, { words: 6 })])[0], /van wrote 6 words/);
});

test('they play every night, at both speeds and with riders', () => {
  assert.deepEqual(scenarios.map((s) => s.id), ['surprises-35', 'surprises-60', 'surprises-fares']);
  for (const s of scenarios) { assert.equal(s.task, '#559'); assert.ok(!s.onRequest); }
});
