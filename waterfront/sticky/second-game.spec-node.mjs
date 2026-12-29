import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRun, startRun, raceDone, readRecord, saveRun, resultRows } from './presidio-run.mjs';
import { SECOND, bestKey, playSecond, secondDone, wentOn } from './second-game.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const RACE = { place: 2, of: 24, seconds: 200, cents: 100_000 };
const raced = () => raceDone(startRun(0), RACE, 200, 'mission');
const got = { type: 'finish', id: 'getaway', from: 'loop', stars: 2, cents: 60_000, seconds: 150 };

test('after the race the getaway starts where the car is; without the missions the player just drives on', () => {
  const asked = [];
  assert.equal(playSecond({ play: (id, o) => { asked.push([id, o]); return true; } }), true);
  assert.deepEqual(asked, [['getaway', { from: 'loop' }]]);
  playSecond({ play: (id, o) => { asked.push([id, o]); return true; } }, true);
  assert.deepEqual(asked[1], ['getaway', { from: 'loop', retry: true }]);
  assert.equal(playSecond(undefined), false);
  assert.equal(playSecond({ play: () => false }), false);
  assert.equal(playSecond({ play: () => { throw new Error('not ready'); } }), false);
});

test('a getaway ends the run with one result: the race and the getaway together', () => {
  const run = secondDone(raced(), got);
  assert.equal(run.phase, 'done');
  assert.equal(run.result.seconds, 350);
  assert.equal(run.result.cents, 160_000);
  assert.equal(run.result.starCount, 2, 'top three, and away');
  assert.match(run.result.next, /3 stars/);
  assert.equal(secondDone(raced(), { ...got, stars: 3 }).result.starCount, 3);
});

test('caught: a card all the same, with no star for the getaway, and a retry can still win it', () => {
  const caught = secondDone(raced(), { ...got, type: 'fail', stars: 0, cents: 0 });
  assert.equal(caught.phase, 'done');
  assert.equal(caught.result.won, false);
  assert.equal(caught.result.starCount, 1);
  assert.equal(caught.result.cents, 100_000);
  const again = secondDone({ ...caught, phase: 'mission' }, got);
  assert.equal(again.result.won, true);
  assert.equal(again.result.seconds, 350, 'the race and the try that worked, not the time between');
});

test('left on the way: the run is over with no card and nothing lost', () => {
  assert.deepEqual(secondDone(raced(), { ...got, type: 'cancel' }), createRun());
});

test('only its own events count', () => {
  const run = raced();
  assert.equal(secondDone(run, { ...got, id: 'bomb' }), run);
  assert.equal(secondDone(run, { ...got, from: undefined }), run);
  assert.equal(secondDone(run, { ...got, type: 'start' }), run);
  const racing = startRun(0);
  assert.equal(secondDone(racing, { ...got, type: 'cancel' }), racing, 'a new race has begun: the old getaway says nothing about it');
});

test('the best time is kept for each start, and only for a getaway that worked', () => {
  const storage = memory(), r = secondDone(raced(), got).result;
  assert.notEqual(bestKey('ferry'), bestKey('castro'));
  assert.equal(saveRun(storage, r, bestKey('ferry')).improved, true);
  assert.equal(readRecord(storage, bestKey('ferry')).best, 350);
  assert.equal(readRecord(storage, bestKey('castro')).best, null);
  const lost = secondDone(raced(), { ...got, type: 'fail', seconds: 5 }).result;
  const after = saveRun(storage, lost, bestKey('ferry'));
  assert.equal(after.improved, false);
  assert.equal(after.record.best, 350);
});

test('the card has three short rows', () => {
  const run = secondDone(raced(), got);
  assert.deepEqual(resultRows(run, { best: 350 }), [['Race', '2nd of 24'], [SECOND.name, '+$600.00'], ['Best', '5:50.0']]);
  const caught = secondDone(raced(), { ...got, type: 'fail', cents: 0 });
  assert.deepEqual(resultRows(caught, { best: null }), [['Race', '2nd of 24'], ['Best', '—']], 'the headline says "Caught"');
});

test('a ride that is over is no ride: the result of the next opening race still comes, and goes to the board', () => {
  assert.equal(wentOn(null, 'idle'), false);
  assert.equal(wentOn({ phase: 'complete', passenger: 'gone' }, 'idle'), false);
  for (const phase of ['pickup', 'drop']) assert.equal(wentOn({ phase }, 'idle'), true, phase);
  for (const phase of ['grid', 'countdown', 'racing']) assert.equal(wentOn(null, phase), true, phase);
  assert.equal(wentOn({ phase: 'complete' }, 'offered'), false);
  // (index.js needs a page, so its line is read: who went on sees no note, and the time still goes to the board)
  assert.match(readFileSync(new URL('./index.js', import.meta.url), 'utf8'), /if \(wentOn\(get\(\)\.fare, race\.info\(\)\.phase\)\) \{ run = runOff\(run\); send\(\)\.catch\(\(\) => \{\}\); return; \}/);
});
