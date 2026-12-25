// The Presidio run: the ten-minute loop's result (presidio-run.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { againText, RUN, createRun, startRun, raceDone, runOff, fareDone, readRecord, saveRun, clock, resultRows } from './presidio-run.mjs';
import { COURSES } from '../../server/leaderboard/courses.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const receipt = { amount: 6406, quote: 6406, late: 0, damage: 0 };

test('a run counts the race, then the fare from the line to the drop-off', () => {
  let run = startRun(10);
  assert.equal(run.phase, 'race');
  assert.deepEqual(fareDone(run, receipt, { seconds: 300, allowance: 413 }, 900), run, 'no result before the race line');
  run = raceDone(run, { place: 2, of: 8, seconds: 205.4 }, 220);
  assert.equal(run.phase, 'fare');
  run = fareDone(run, receipt, { seconds: 250, allowance: 413 }, 480);
  assert.equal(run.phase, 'done');
  assert.equal(run.result.seconds, 205.4 + 260);
  assert.equal(run.result.cents, 100000 + 6406);
  assert.equal(run.fare.leftSeconds, 163);
  assert.deepEqual(run.result.stars.map((s) => s.got), [true, true, true]);
  assert.equal(run.result.starCount, 3);
  assert.equal(run.result.next, null);
});

test('the stars: a podium, an on-time fare (a dent is allowed), a loop under the target', () => {
  const base = raceDone(startRun(0), { place: 6, of: 8, seconds: 230 }, 230);
  const late = fareDone(base, { ...receipt, late: 120 }, { seconds: 500, allowance: 413 }, 230 + 520);
  assert.deepEqual(late.result.stars.map((s) => s.got), [false, false, false]);
  assert.equal(late.fare.leftSeconds, 0);
  const dented = fareDone(base, { ...receipt, damage: 300 }, { seconds: 230, allowance: 413 }, 230 + 240);
  assert.deepEqual(dented.result.stars.map((s) => s.got), [false, true, true]);
  assert.equal(dented.result.next, 'Next star: top three in the race', 'one missing goal, named for a phone');
  assert.ok(dented.result.stars.every((s) => s.next.length <= 40));
  const bailed = fareDone(base, { ...receipt, depleted: true }, { seconds: 230, allowance: 413 }, 230 + 240);
  assert.equal(bailed.phase, 'off', 'a rider who got out early is no finished loop');
  assert.equal(bailed.result, undefined);
});

test('an unfinished race or a lost ride ends the run with no result', () => {
  assert.deepEqual(runOff(startRun(0)), createRun());
  assert.deepEqual(raceDone(createRun(), { place: 1, of: 8, seconds: 200 }, 200), createRun());
});

test('the best loop is kept on this device', () => {
  const storage = memory();
  assert.deepEqual(readRecord(storage), { best: null, bestStars: 0, runs: 0 });
  const a = saveRun(storage, { seconds: 560, starCount: 1 });
  assert.equal(a.improved, true); assert.equal(a.first, true);
  const b = saveRun(storage, { seconds: 600, starCount: 3 });
  assert.equal(b.improved, false);
  assert.deepEqual(b.record, { best: 560, bestStars: 3, runs: 2 });
  assert.equal(saveRun(storage, { seconds: 500, starCount: 2 }).record.best, 500);
  assert.deepEqual(readRecord({ getItem: () => '{bad' }), { best: null, bestStars: 0, runs: 0 });
  assert.equal(saveRun(null, { seconds: 1, starCount: 0 }).improved, true, 'no storage still shows a result');
});

test('the card rows and the board course', () => {
  const run = fareDone(raceDone(startRun(0), { place: 1, of: 8, seconds: 201.25 }, 201), receipt, { seconds: 290, allowance: 413 }, 501);
  const rows = resultRows(run, { best: 490.1 }, { rank: 4, of: 37 });
  assert.deepEqual(rows, [['Race', '1st of 8'], ['Fare', '$64.06'], ['Best', '8:10.1 · #4 online']]);
  assert.equal(resultRows({ ...run, fare: { ...run.fare, cents: 106406, late: 30 } }, { best: null })[1][1], '$1,064.06 · late');
  assert.equal(resultRows(run, { best: null })[2][1], '—');
  assert.equal(clock(59.96), '1:00.0');
  assert.equal(clock(523.4), '8:43.4');
  assert.equal(COURSES[RUN.id].name, RUN.name);
  assert.ok(run.result.ms > COURSES[RUN.id].floorMs, 'an honest loop is over the board floor');
});

test('the note after an early end names the control in use', () => {
  assert.equal(againText('touch'), 'Tap Race again');
  assert.equal(againText('pad'), 'View · Race again');
  assert.equal(againText('keys'), 'T · Race again');
});

test('the race note goes at the boarding, and the "rider got out" note stays (the fare is then complete)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(src, /finishNote && g\.fare\?\.parkRide && g\.fare\.phase === 'drop'/);
});
