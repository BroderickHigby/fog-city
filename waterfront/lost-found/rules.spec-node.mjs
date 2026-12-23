// The lost-and-found rules: when a rider leaves something, which thing, the terms, the return judge and the clock.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ITEM_IDS } from './items.mjs';
import {
  AFTER_TICKS, CLOCK_S, DROP_M, HOLD_TICKS, LEAVE, PAY_CENTS, REACH_M, RING, SLOW_MPS, XP,
  clockText, distanceText, gateOf, leaveVerdict, nearDrop, pickItem, roll, stepCarry, termsFor, whereText,
} from './rules.mjs';

const seeded = (seed) => { const rec = { rng: seed }; return () => roll(rec); };
const ok = { mode: 'drive', cents: 2400, claimed: false, drop: true, carried: false, fares: 5, lastLeft: 2, left: 1, dry: 0 };
const never = () => { throw new Error('the dice were not to be rolled'); };

test('a fare leaves nothing after a ride-along, a $0 fare, a claimed rider, with no drop point or with an item carried', () => {
  for (const [f, why] of [
    [{ ...ok, mode: 'ride_along' }, 'ride-along'], [{ ...ok, cents: 0 }, 'unpaid'], [{ ...ok, cents: -500 }, 'unpaid'],
    [{ ...ok, claimed: true }, 'claimed'], [{ ...ok, drop: false }, 'nowhere'], [{ ...ok, carried: true }, 'carrying'],
  ]) {
    const v = leaveVerdict(f, never);
    assert.deepEqual([v.leave, v.eligible, v.why], [false, false, why]);
  }
  assert.equal(leaveVerdict(null, never).leave, false);
});

test('never on the first fare, never two fares in a row; the first item by the third fare; never eight dry fares', () => {
  assert.equal(leaveVerdict({ ...ok, fares: 1, left: 0, lastLeft: 0 }, never).why, 'first fare');
  // the fare right after one that left an item
  assert.equal(leaveVerdict({ ...ok, fares: 6, lastLeft: 5 }, never).why, 'in a row');
  assert.equal(leaveVerdict({ ...ok, fares: 7, lastLeft: 5 }, () => 0.99).why, 'odds');
  // a new player: the second fare rolls the dice, the third leaves one for sure
  assert.deepEqual(leaveVerdict({ ...ok, fares: 2, left: 0, lastLeft: 0 }, () => 0.5), { leave: false, eligible: true, why: 'odds' });
  assert.deepEqual(leaveVerdict({ ...ok, fares: 3, left: 0, lastLeft: 0 }, never), { leave: true, eligible: true, why: 'first' });
  // seven dry fares: the eighth leaves one
  assert.deepEqual(leaveVerdict({ ...ok, dry: LEAVE.pity - 1 }, never), { leave: true, eligible: true, why: 'pity' });
  assert.equal(leaveVerdict({ ...ok, dry: LEAVE.pity - 2 }, () => 0.99).leave, false);
});

test('the odds are one in five over many fares, counting the rules that hold an item back', () => {
  const rand = seeded(42);
  let fares = 0, lastLeft = 0, left = 0, dry = 0, items = 0, carried = 0, longest = 0;
  for (let i = 0; i < 20_000; i++) {
    fares++;
    // (an item is carried for two fares, then given back: the player meets the "carrying" rule too)
    const v = leaveVerdict({ mode: 'drive', cents: 2000, claimed: false, drop: true, carried: carried > 0, fares, lastLeft, left, dry }, rand);
    if (carried > 0) carried--;
    if (v.leave) { items++; left++; lastLeft = fares; dry = 0; carried = 2; } else if (v.eligible) { dry++; longest = Math.max(longest, dry); }
  }
  const rate = items / 20_000;
  // (one in five of the fares that may leave one, and never eight dry ones: 4.2 such fares a time on average; the two
  // fares that carry each item come on top: about one fare in six)
  assert.ok(rate > 0.14 && rate < 0.19, 'rate ' + rate);
  assert.ok(longest < LEAVE.pity, 'never ' + LEAVE.pity + ' dry fares: ' + longest);
});

test('the picker: no item twice until all thirty came, never the same twice in a row across rounds', () => {
  const deck = { seen: [], last: null }, rand = seeded(7);
  const first = [];
  for (let i = 0; i < 30; i++) first.push(pickItem(deck, ITEM_IDS, rand));
  assert.equal(new Set(first).size, 30, 'one of each in the first round');
  let prev = first.at(-1);
  for (let round = 0; round < 20; round++) {
    const got = [];
    for (let i = 0; i < 30; i++) {
      const id = pickItem(deck, ITEM_IDS, rand);
      assert.notEqual(id, prev, 'never twice in a row');
      prev = id;
      got.push(id);
    }
    assert.equal(new Set(got).size, 30, 'round ' + round + ' has one of each');
  }
  // a test's choice is taken and counted as seen
  const d2 = { seen: [], last: null };
  assert.equal(pickItem(d2, ITEM_IDS, rand, 'rubber-duck'), 'rubber-duck');
  assert.deepEqual(d2.seen, ['rubber-duck']);
  assert.notEqual(pickItem(d2, ITEM_IDS, () => 0), 'rubber-duck');
  // an unknown choice is ignored; a full deck from an old record starts a new round
  const d3 = { seen: [...ITEM_IDS], last: 'vibe-ring' };
  const next = pickItem(d3, ITEM_IDS, () => 0, 'not-an-item');
  assert.notEqual(next, 'vibe-ring');
  assert.deepEqual(d3.seen, [next]);
});

test('the terms: $8 to $30, five to eight minutes, more XP the first time, all by the distance', () => {
  const near = termsFor(RING.min), far = termsFor(RING.max), mid = termsFor((RING.min + RING.max) / 2);
  assert.deepEqual(near, { cents: PAY_CENTS.min, total: CLOCK_S.min * 60, xpFirst: XP.first.min, xpAgain: XP.again.min });
  assert.deepEqual(far, { cents: PAY_CENTS.max, total: CLOCK_S.max * 60, xpFirst: XP.first.max, xpAgain: XP.again.max });
  assert.deepEqual(termsFor(50), near, 'nearer than the ring: the near terms');
  assert.deepEqual(termsFor(9000), far, 'farther: the far terms');
  assert.equal(mid.cents % 100, 0, 'whole dollars');
  assert.ok(mid.cents > near.cents && mid.cents < far.cents && mid.total > near.total && mid.xpFirst > mid.xpAgain);
  for (const t of [near, mid, far]) {
    assert.ok(t.cents >= 800 && t.cents <= 3000 && t.total >= 300 * 60 && t.total <= 480 * 60);
    assert.ok(t.xpFirst >= 30 && t.xpFirst <= 200 && t.xpAgain >= 30 && t.xpAgain <= 200, 'within the career range for lost');
  }
});

test('the gate: the clock runs at the wheel, on foot and riding along; it stops in a hold and in a shift (the judge works in a shift)', () => {
  const g = { mode: 'driver', car: {}, walking: null };
  const at = (s, game = g) => ({ ...gateOf(s, game) });
  assert.deepEqual(at({ driving: true }), { clock: true, judge: true, foot: false });
  assert.deepEqual(at({ onFoot: true }, { ...g, walking: {} }), { clock: true, judge: false, foot: true });
  assert.deepEqual(at({}, { mode: 'tour', car: {}, walking: null }), { clock: true, judge: true, foot: false }, 'riding along: the game drives');
  for (const s of [{ driving: true, hold: true }, { driving: true, menu: true }, { onFoot: true, intro: true }]) {
    assert.deepEqual(at(s), { clock: false, judge: false, foot: false }, JSON.stringify(s));
  }
  // a fare shift: its own clock runs, ours waits; a stop by the owner (or a walk to them) still gives it back
  assert.deepEqual(at({ driving: true, shift: true }), { clock: false, judge: true, foot: false }, 'a shift at the wheel');
  assert.deepEqual(at({ onFoot: true, shift: true }, { ...g, walking: {} }), { clock: false, judge: false, foot: true }, 'a shift on foot');
  assert.deepEqual(at({}), { clock: false, judge: false, foot: false }, 'on a streetcar or flying: nothing runs');
  const out = {};
  assert.equal(gateOf({ driving: true }, g, out), out, 'fills the object handed in');
});

test('the judge: within 15 m below 2.5 m/s for half a second hands it over; too fast, too far or a pass does not', () => {
  const c = { x: 100, z: 200, left: 9000, hold: 0 };
  const look = (x, z, speed, more = {}) => ({ clock: true, judge: true, foot: false, car: { x, z, speed }, walker: null, ...more });
  // too far, and too fast
  assert.equal(stepCarry(c, look(100 + REACH_M + 1, 200, 0), 60), null);
  assert.equal(stepCarry(c, look(100, 205, SLOW_MPS + 0.1), 60), null);
  assert.equal(c.hold, 0);
  // slow and near, but only for a moment: then a pass at speed starts the hold again
  assert.equal(stepCarry(c, look(105, 200, 1), HOLD_TICKS - 10), null);
  assert.equal(stepCarry(c, look(105, 200, 9), 1), null);
  assert.equal(c.hold, 0, 'a pass starts it again');
  assert.equal(stepCarry(c, look(105, 200, -1), HOLD_TICKS - 1), null, 'reverse counts by speed, not sign');
  assert.equal(stepCarry(c, look(104, 199, 0.5), 1), 'car');
  // on foot: walk up to them
  const d = { x: 0, z: 0, left: 600, hold: 0 };
  assert.equal(stepCarry(d, { clock: true, judge: false, foot: true, car: null, walker: { x: 20, z: 0 } }, 5), null);
  assert.equal(stepCarry(d, { clock: true, judge: false, foot: true, car: null, walker: { x: 9, z: 9 } }, 5), 'foot');
  // not judged in a hold, even at the spot
  const e = { x: 0, z: 0, left: 600, hold: 0 };
  assert.equal(stepCarry(e, { clock: false, judge: false, foot: false, car: { x: 0, z: 0, speed: 0 }, walker: null }, 120), null);
  assert.equal(e.left, 600, 'and the clock stood still');
});

test('the clock: runs in sim ticks, stops in a hold, runs out to "clock"; a return in the last tick still counts', () => {
  const c = { x: 0, z: 0, left: 100, hold: 0 };
  const run = { clock: true, judge: true, foot: false, car: { x: 500, z: 0, speed: 10 }, walker: null };
  assert.equal(stepCarry(c, run, 60), null);
  assert.equal(c.left, 40);
  assert.equal(stepCarry(c, { ...run, clock: false }, 600), null, 'a hold: the clock stands still');
  assert.equal(c.left, 40);
  assert.equal(stepCarry(c, run, 0), null, 'no ticks, no time');
  assert.equal(stepCarry(c, run, 41), 'clock');
  assert.equal(c.left, 0);
  // in the frame the clock runs out, a car already holding at the spot hands it over first
  const last = { x: 0, z: 0, left: 5, hold: HOLD_TICKS - 5 };
  assert.equal(stepCarry(last, { ...run, car: { x: 3, z: 0, speed: 0 } }, 10), 'car');
});

test('a fare that ends within 150 m of the owner hands it over, while the clock still runs', () => {
  const c = { x: 1000, z: -400, left: 500 };
  assert.equal(nearDrop(c, { x: 1000 + DROP_M - 1, z: -400 }), true);
  assert.equal(nearDrop(c, { x: 1000 + DROP_M + 1, z: -400 }), false);
  assert.equal(nearDrop({ ...c, left: 0 }, { x: 1000, z: -400 }), false);
  assert.equal(nearDrop(c, null), false);
  assert.equal(nearDrop(null, { x: 0, z: 0 }), false);
});

test('words: the clock, the distance, the owner\'s place', () => {
  assert.equal(clockText(250 * 60), '4:10');
  assert.equal(clockText(59), '0:01');
  assert.equal(clockText(-5), '0:00');
  assert.equal(distanceText(1130), '1.1 km');
  assert.equal(distanceText(344), '340 m');
  assert.equal(whereText({ place: 'a demo night', street: 'Fillmore St' }), 'a demo night on Fillmore St');
  assert.equal(whereText({ place: 'a demo night', street: '' }), 'a demo night');
  assert.ok(AFTER_TICKS > 0);
});
