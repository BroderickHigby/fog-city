// The bump meter's rules (rules.mjs, issue 585): what counts as a bump, and what it does to the tip and the face.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOODS, boarded, settleFare, startShift } from '../sticky/fare-run.mjs';
import { createShow, rateRide, stepShow } from '../lively-fares/show.mjs';
import { BUMPS, WILD, changeOf, countBumps, createCount, dealText, faceOf, isCar, isPleased, isWild, ratingOf, resultLine, signed, tipOf } from './rules.mjs';

/** The player drives north (z falls) at `v` m/s and touches a car ahead of the hood: the normal points back to the player. */
const ahead = (key) => ({ key, nx: 0, nz: 1, speed: 5 });
const car = (v) => ({ vx: 0, vz: -v });

test('a scrape of three seconds along one car is one bump, and the car next to it is another', () => {
  const count = createCount();
  let fresh = 0;
  for (let tick = 0; tick < 180; tick++) fresh += countBumps(count, [{ key: 'kerb-7', nx: 1, nz: 0, speed: .4 }], { vx: -.4, vz: -9 }, tick);
  assert.equal(fresh, 1);
  assert.equal(count.n, 1);
  assert.equal(countBumps(count, [{ key: 'kerb-8', nx: 1, nz: 0, speed: .4 }], { vx: -.4, vz: -9 }, 180), 1);
  assert.equal(count.n, 2);
});

test('the same car counts again after a second without a touch, not before', () => {
  const count = createCount();
  assert.equal(countBumps(count, [ahead('traffic-3')], car(8), 100), 1, 'in the tick of the hit');
  assert.equal(countBumps(count, [ahead('traffic-3')], car(4), 100 + BUMPS.again), 0, 'the cars bounced apart and touched again');
  assert.equal(countBumps(count, [ahead('traffic-3')], car(4), 100 + BUMPS.again + 30), 0, 'the second counts from the last touch');
  assert.equal(countBumps(count, [ahead('traffic-3')], car(6), 100 + 2 * BUMPS.again + 31), 1);
  assert.equal(count.n, 2);
});

test('only cars count: no cone, bin, cart, person, streetcar or blast', () => {
  for (const key of ['traffic-0', 'traffic-23', 'kerb-4', 'parked:12:left:3', 'race:dax']) assert.ok(isCar(key), key);
  for (const key of ['cone-3', 'layer:bins/4', 'patio:2', 'run-club:1', 'wreck', 'metro-2', 'tray', 'hydrant-7', undefined]) assert.ok(!isCar(key), String(key));
  const count = createCount();
  assert.equal(countBumps(count, ['cone-3', 'layer:bins/4', 'run-club:1', 'wreck'].map(ahead), car(20), 1), 0);
  assert.equal(count.n, 0);
});

test('a car that runs into the player is not the player\'s bump, whether the taxi stands or drives slower', () => {
  const count = createCount();
  // (from behind: the normal points forward, the way the player drives)
  assert.equal(countBumps(count, [{ key: 'traffic-1', nx: 0, nz: -1, speed: 6 }], car(3), 1), 0);
  assert.equal(countBumps(count, [{ key: 'traffic-2', nx: 1, nz: 0, speed: 6 }], car(0), 2), 0, 'standing');
  assert.equal(count.n, 0);
  // (still touching it, the player steers into it: now it is)
  assert.equal(countBumps(count, [{ key: 'traffic-2', nx: 1, nz: 0, speed: 1 }], { vx: -1, vz: -4 }, 20), 1);
});

test('several cars in one tick each count', () => {
  const count = createCount();
  assert.equal(countBumps(count, [ahead('traffic-1'), ahead('kerb-1'), ahead('kerb-1')], car(12), 5), 2);
});

test('a careful passenger takes $2 off the $10 for each bump, down to nothing', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 9].map((n) => tipOf(false, n)), [1000, 800, 600, 400, 200, 0, 0, 0]);
  assert.deepEqual([0, 1, 5, 6].map((n) => changeOf(false, n)), [0, -200, -200, 0]);
});

test('a passenger who loves a wild ride starts at nothing and adds $2 for each bump, up to $20', () => {
  assert.deepEqual([0, 1, 4, 9, 10, 14].map((n) => tipOf(true, n)), [0, 200, 800, 1800, 2000, 2000]);
  assert.deepEqual([0, 1, 10, 11].map((n) => changeOf(true, n)), [0, 200, 200, 0]);
});

test('about two in five passengers love a wild ride, and each of them is a mood of the taxi', () => {
  assert.ok(WILD.every((id) => MOODS.some((m) => m.id === id)));
  assert.equal(MOODS.filter((m) => isWild(m.id)).length / MOODS.length, .4);
  // (a passenger who asks for a slow or a smooth ride is never one of them)
  for (const m of MOODS) if (m.calm > 0) assert.ok(!isWild(m.id), m.id);
});

test('the face tells the two kinds apart before the first bump, and changes with the tip', () => {
  assert.notEqual(faceOf(true, 0), faceOf(false, 0));
  assert.deepEqual([0, 1, 2, 3, 4, 5, 8].map((n) => faceOf(false, n)), ['glad', 'uneasy', 'uneasy', 'upset', 'upset', 'angry', 'angry']);
  assert.deepEqual([0, 1, 3, 4, 9, 10, 12].map((n) => faceOf(true, n)), ['wild', 'grin', 'grin', 'laugh', 'laugh', 'stars', 'stars']);
});

test('the words: at most three on the meter, at most six in the result, whole dollars', () => {
  assert.equal(dealText(false), 'Bumps −$2');
  assert.equal(dealText(true), 'Bumps +$2');
  assert.equal(resultLine(4, tipOf(false, 4)), '4 bumps · Tip $2');
  assert.equal(resultLine(1, tipOf(false, 1)), '1 bump · Tip $8');
  assert.equal(resultLine(0, tipOf(false, 0)), 'No bumps · Tip $10');
  assert.equal(signed(-200), '−$2');
  const words = (t) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  for (const wild of [false, true]) for (let n = 0; n < 15; n++) {
    assert.ok(words(resultLine(n, tipOf(wild, n))) <= 6);
    assert.ok(words(dealText(wild)) <= 3);
  }
});

test('the pay of a ride is the tip on the meter, for ten rides of each kind with 0 to 9 bumps', () => {
  const words = (text) => text.split(/[\s·]+/).filter(Boolean).length;
  for (const mood of MOODS) {
    const wild = isWild(mood.id);
    for (let n = 0; n < 10; n++) {
      const trip = 't' + n, fare = 1410, tip = tipOf(wild, n);
      // (a combo of three and a late ride too: nothing multiplies the meter's tip, and nothing takes it away)
      for (const [chain, left] of [[0, 30], [9, 30], [0, 0]]) {
        const start = { ...boarded(startShift(), { tripId: trip, metres: 800, sequence: 0 }), chain };
        const shift = { ...start, current: { ...start.current, mood: mood.id, left, crashes: n, bumps: n, tip } };
        const { pay, shift: after } = settleFare(shift, trip, fare);
        assert.equal(pay.tip, tip); assert.equal(pay.bumps, n); assert.equal(pay.calm, 0);
        const plain = settleFare({ ...shift, current: { ...shift.current, bumps: undefined, tip: undefined, crashes: 1 } }, trip, fare).pay;
        assert.equal(pay.total - plain.total, tip, `${mood.id}, ${n} bumps: the meter's tip comes on top as it is`);
        assert.equal(pay.extra, pay.total - fare); assert.equal(after.cents, pay.total);
        // what is said at the drop-off
        const cues = stepShow({ ...createShow(), stage: 'ride', trip }, { tripId: trip, phase: 'complete', pay }, 1 / 60).cues, shown = cues.find((c) => c.type === 'tip');
        assert.deepEqual([shown.bumps, shown.tip, shown.total], [n, tip, pay.total]);
        assert.ok(words(resultLine(shown.bumps, shown.tip)) <= 6);
        assert.deepEqual({ stars: rateRide(pay).stars, word: rateRide(pay).word }, ratingOf(wild, n));
        assert.equal(pay.line, isPleased(wild, n) ? mood.good : mood.poor);
      }
    }
  }
});

test('the stars go by the face: a smooth ride has five, a ride without a tip one, and a wild one needs its bumps', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map((n) => ratingOf(false, n).stars), [5, 4, 4, 2, 2, 1, 1]);
  assert.deepEqual([0, 1, 3, 4, 9].map((n) => ratingOf(true, n).stars), [2, 4, 4, 5, 5]);
  assert.equal(isPleased(false, 0), true); assert.equal(isPleased(false, 3), false); assert.equal(isPleased(true, 0), false); assert.equal(isPleased(true, 1), true);
});
