// LC_ALL=C node --test waterfront/sticky/fare-run.spec-node.mjs
// S1, the fare run: the fare clock (35 to 90 s), the tips for speed and style, the combo's
// multiplier on the pay, the shift of 5 fares or 5 minutes, and a fresh shift for "Again".
import assert from 'node:assert/strict';
import test from 'node:test';
import { SHIFT, MOODS, fareClock, moodFor, startShift, createShift, tickShift, bookedFare, unbookFare, boarded, styleEvents, settleFare, dropFare, payFor, shiftDollars, clockText, mayAskRider, shiftCardFits, shiftCardLeaves } from './fare-run.mjs';
import { readFileSync } from 'node:fs';

const mood = (id) => MOODS.find((m) => m.id === id);

test('the fare clock is 35 to 90 s, longer for a longer drop, and the mood sets its share', () => {
  for (const id of MOODS.map((m) => m.id)) for (const metres of [0, 300, 700, 1200, 3000, 9000]) {
    const c = fareClock(metres, mood(id));
    assert.ok(c >= 35 && c <= 90, id + ' ' + metres + ' m: ' + c);
  }
  assert.ok(fareClock(900, mood('local')) > fareClock(500, mood('local')));
  assert.ok(fareClock(800, mood('tourist')) > fareClock(800, mood('hurry')));
});

test('every passenger has a mood and one line; the same trip always the same mood', () => {
  for (const m of MOODS) for (const k of ['line', 'good', 'poor', 'name']) assert.ok(m[k]?.length > 3, m.id + ' ' + k);
  assert.equal(moodFor('trip-a').id, moodFor('trip-a').id);
  assert.equal(new Set(Array.from({ length: 40 }, (_, i) => moodFor('t' + i).id)).size, MOODS.length);
});

test('a fast fare tips for speed; a late fare pays no tip and ends the combo', () => {
  const fast = payFor({ mood: 'local', clock: 80, left: 60, moves: 0, crashes: 0, jumps: 0 }, 2000, 0);
  assert.equal(fast.speedTip, Math.round(2000 * .5 * 60 / 80));
  assert.equal(fast.multiplier, 1);
  const late = payFor({ mood: 'local', clock: 80, left: -3, moves: 4, crashes: 0, jumps: 0 }, 2000, 9);
  assert.equal(late.speedTip, 0); assert.equal(late.multiplier, 1); assert.ok(late.late);
  let s = boarded(startShift(), { tripId: 'a', metres: 800 });
  s = styleEvents(s, [{ type: 'drift' }, { type: 'near' }, { type: 'jump' }]);
  s = { ...s, current: { ...s.current, left: -1 } };
  s = settleFare(s, 'a', 2000).shift;
  assert.equal(s.chain, 0);
});

test('style tips and the combo multiply the money: one number', () => {
  let s = boarded(startShift(), { tripId: 'b', metres: 800 });
  s = styleEvents(s, [{ type: 'drift' }, { type: 'near' }, { type: 'jump' }, { type: 'stop' }, { type: 'drift' }]);
  assert.equal(s.chain, 5);
  const r = settleFare(s, 'b', 2400);
  assert.equal(r.pay.multiplier, 3);
  assert.ok(r.pay.styleTip > 0);
  assert.equal(r.pay.total, Math.round((2400 + r.pay.speedTip + r.pay.styleTip + r.pay.calm) * 3));
  assert.equal(r.pay.extra, r.pay.total - 2400);
  assert.equal(r.shift.cents, r.pay.total);
  // a crash ends the chain
  assert.equal(styleEvents(r.shift, [{ type: 'crash' }]).chain, 0);
  assert.equal(styleEvents(r.shift, [{ type: 'scare' }]).chain, 0);
});

test('the tourist pays for a calm ride, the founder hates bumps', () => {
  const calm = payFor({ mood: 'tourist', clock: 90, left: 20, moves: 0, crashes: 0, jumps: 0 }, 2000, 0);
  const bumpy = payFor({ mood: 'tourist', clock: 90, left: 20, moves: 0, crashes: 1, jumps: 0 }, 2000, 0);
  assert.ok(calm.calm > 0 && bumpy.calm === 0 && calm.total > bumpy.total);
  assert.equal(bumpy.line, mood('tourist').poor);
  const jumped = payFor({ mood: 'founder', clock: 70, left: 30, moves: 1, crashes: 0, jumps: 1 }, 2000, 0);
  assert.equal(jumped.calm, 0);
});

test('rides in a row pay more, up to twice as much; a late or a lost ride starts again at one', () => {
  const pays = [];
  let s = startShift();
  for (let i = 0; i < 5; i++) {
    s = boarded({ ...s, chain: 0 }, { tripId: 'r' + i, metres: 400 });
    s = { ...s, current: { ...s.current, mood: 'local' } }; // (the same rider each time)
    s = { ...s, current: { ...s.current, clock: 50, left: 20 } };
    const r = settleFare(s, 'r' + i, 1750);
    s = r.shift; pays.push(r.pay);
  }
  assert.deepEqual(pays.map((p) => p.rowPay), [1, 1.25, 1.5, 1.75, 2]);
  for (let i = 1; i < 5; i++) assert.ok(pays[i].total > pays[i - 1].total);
  assert.equal(pays[4].total, 2 * pays[0].total);
  let late = boarded({ ...startShift(), row: 3 }, { tripId: 'l', metres: 400 });
  late = { ...late, current: { ...late.current, left: -1 } };
  assert.equal(settleFare(late, 'l', 1750).pay.rowPay, 1);
  assert.equal(settleFare(late, 'l', 1750).shift.row, 0);
  assert.equal(dropFare(boarded({ ...startShift(), row: 3 }, { tripId: 'd', metres: 400 }), 'd').row, 0);
});

test('a shift ends after 5 fares, or at 5 minutes once no passenger is aboard', () => {
  let s = startShift();
  for (let i = 0; i < SHIFT.fares; i++) {
    assert.equal(s.done, false);
    s = boarded(s, { tripId: 't' + i, metres: 600 });
    s = tickShift(s, 30);
    s = settleFare(s, 't' + i, 1800).shift;
  }
  assert.equal(s.done, true);
  assert.equal(s.fares.length, 5);
  assert.ok(s.cents >= 5 * 1800);
  // the clock: the last fare is always finished
  let t = boarded(tickShift(startShift(), 290), { tripId: 'x', metres: 600 });
  t = tickShift(t, 20);
  assert.equal(t.done, false);
  t = settleFare(t, 'x', 1500).shift;
  assert.equal(t.done, true);
  // a fare with no pay ends the chain and frees the passenger
  let u = styleEvents(boarded(startShift(), { tripId: 'y', metres: 600 }), [{ type: 'drift' }, { type: 'jump' }]);
  u = dropFare(u, 'y');
  assert.equal(u.current, null); assert.equal(u.chain, 0);
});

test('Again starts a fresh shift with the best carried, and a stopped shift does not tick', () => {
  const s = startShift(41200);
  assert.deepEqual({ on: s.on, t: s.t, fares: s.fares.length, cents: s.cents, best: s.best }, { on: true, t: 0, fares: 0, cents: 0, best: 41200 });
  assert.equal(tickShift(createShift(), 5).t, 0);
  assert.equal(shiftDollars(41200), '$412');
  assert.equal(shiftDollars(123456), '$1,235');
  assert.equal(clockText(54.2), '0:55'); assert.equal(clockText(90), '1:30');
});

test('a fare a minute past its clock leaves the shift unpaid, so a stuck ride never holds the shift open', () => {
  let s = styleEvents(boarded(startShift(), { tripId: 'z', metres: 600 }), [{ type: 'drift' }, { type: 'jump' }]);
  const clock = s.current.clock;
  s = tickShift(s, clock + SHIFT.giveUp - 1);
  assert.ok(s.current, 'still aboard just under the limit');
  s = tickShift(s, 2);
  assert.equal(s.current, null); assert.equal(s.chain, 0); assert.equal(s.gaveUp, 1);
  // (its late receipt pays nothing to the shift)
  assert.equal(settleFare(s, 'z', 2000).pay, null);
  // past 5 minutes the shift then ends
  assert.equal(tickShift(s, 300).done, true);
});

test('in Ride along the shift card waits until the rider is out: the game drives, a late ride is not the player\'s', () => {
  // (a playthrough bot found this: in an hour of Ride along, 3 of 9 shift cards came up over a rider aboard)
  let s = boarded(tickShift(startShift(), 250), { tripId: 'r', metres: 600 });
  s = tickShift(s, s.current.clock + SHIFT.giveUp + 120, { tour: true });
  assert.equal(s.current?.tripId, 'r', 'still aboard far past the limit');
  assert.equal(s.done, false, 'no card over the rider');
  assert.equal(s.gaveUp, 0);
  // the rider is out: the card comes (the 5 minutes are gone), and a late ride still has no tip
  const paid = settleFare(s, 'r', 1500);
  assert.equal(paid.shift.done, true);
  assert.equal(paid.pay.late, true);
  // the player takes the wheel during a late ride: the full minute from then
  let d = tickShift(boarded(startShift(), { tripId: 'd', metres: 600 }), 400, { tour: true });
  d = tickShift(d, SHIFT.giveUp - 1);
  assert.equal(d.current?.tripId, 'd', 'just under the limit after the take-over');
  d = tickShift(d, 2);
  assert.equal(d.current, null); assert.equal(d.gaveUp, 1);
  // a booked rider in Ride along: the game drives to the curb, and the shift waits for it
  let b = bookedFare(tickShift(startShift(), 250), 'curb');
  b = tickShift(b, 50 + SHIFT.giveUp + 200, { tour: true });
  assert.equal(b.booked?.tripId, 'curb'); assert.equal(b.done, false);
  // the player takes the wheel: `giveUp` s from then
  b = tickShift(b, SHIFT.giveUp - 1);
  assert.equal(b.done, false);
  assert.equal(tickShift(b, 2).done, true);
});

test('a passenger booked before the 5 minutes end is the last fare: the shift waits, and the fare counts', () => {
  // (a playthrough bot found this: the rider was booked at 4:46, the card came at 5:00 over the pick-up
  // with "3 fares", and the fourth fare was paid on the meter with no tip and no place in the shift)
  let s = tickShift(startShift(), 286);
  s = bookedFare(s, 'last');
  assert.deepEqual(s.booked, { tripId: 'last', at: 286 });
  s = tickShift(s, 20); // 5:06, the taxi pulls up
  assert.equal(s.done, false, 'no card over the pick-up');
  s = boarded(s, { tripId: 'last', metres: 600 });
  assert.equal(s.booked, null); assert.equal(s.current.tripId, 'last');
  s = tickShift(s, 40);
  assert.equal(s.done, false);
  const paid = settleFare(s, 'last', 2273);
  assert.equal(paid.shift.done, true);
  assert.equal(paid.shift.fares.length, 1, 'the fare is in the shift');
  assert.ok(paid.pay.total >= 2273);
  // the same booking again changes nothing; a passenger aboard is not booked again
  assert.equal(bookedFare(bookedFare(tickShift(startShift(), 10), 'a'), 'a').booked.at, 10);
  assert.equal(bookedFare(boarded(startShift(), { tripId: 'b', metres: 600 }), 'b').booked, null);
  // no shift, no booking
  assert.equal(bookedFare(createShift(), 'c').booked, null);
});

test('a booked passenger who is called off, or whom the player leaves at the curb, does not hold the shift open', () => {
  // called off after the 5 minutes: the shift ends at once
  let s = bookedFare(tickShift(startShift(), 295), 'gone');
  s = tickShift(s, 10);
  assert.equal(s.done, false);
  s = unbookFare(s, 'gone');
  assert.equal(s.booked, null); assert.equal(s.done, true);
  assert.equal(unbookFare(bookedFare(tickShift(startShift(), 100), 'x'), 'other').booked.tripId, 'x', 'another trip\'s end changes nothing');
  assert.equal(unbookFare(bookedFare(tickShift(startShift(), 100), 'x'), 'x').done, false, 'before the 5 minutes the shift goes on');
  // left at the curb: the card comes `giveUp` s after the 5 minutes
  let u = bookedFare(tickShift(startShift(), 250), 'left');
  u = tickShift(u, 50 + SHIFT.giveUp - 1);
  assert.equal(u.done, false, 'just under the limit');
  u = tickShift(u, 2);
  assert.equal(u.booked, null); assert.equal(u.done, true);
  // booked in the last second: the player has `giveUp` s from the booking
  let v = bookedFare(tickShift(startShift(), 299.5), 'late');
  v = tickShift(v, SHIFT.giveUp);
  assert.equal(v.done, false);
  assert.equal(tickShift(v, 1).done, true);
  // a new trip takes the place of the booked one: the shift waits for the new one
  const w = bookedFare(bookedFare(tickShift(startShift(), 290), 'first'), 'second');
  assert.equal(w.booked.tripId, 'second');
});

test('the shift asks for its next rider only from the driver seat, with nothing booked and the menu closed', () => {
  const g = { mode: 'driver', walking: false, target: null, menuOpen: false };
  assert.equal(mayAskRider(g), true);
  // (a booking closes the menu: main.js bookTrip > menu(false). The bots' pad step lost the menu so, Dec 19)
  assert.equal(mayAskRider({ ...g, menuOpen: true }), false, 'not while the menu is open');
  assert.equal(mayAskRider({ ...g, mode: 'tour' }), false, 'Ride along books its own riders');
  assert.equal(mayAskRider({ ...g, mode: 'intro' }), false);
  assert.equal(mayAskRider({ ...g, walking: true }), false, 'not on foot');
  assert.equal(mayAskRider({ ...g, target: { x: 1, z: 2 } }), false, 'not with a rider booked or aboard');
  // (both ways the shift asks go through it: at once after a fare and the 6 s ask again, which also waits while paused)
  const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  assert.match(src, /function askRider\(\) \{[^}]*if \(mayAskRider\(get\(\)\)\) act\.requestRider\(\);/);
  assert.match(src, /if \(!paused && seen\.asked && shift\.on && [^\n]*askRider\(\);/, 'and only for a player who asked for a rider');
  assert.equal((src.match(/act\.requestRider\(/g) ?? []).length, 1, 'no other way round the rule');
});

test('the shift card never covers a drive: only for a standing cab at the wheel, and it makes way for one', () => {
  const g = { mode: 'driver', car: { speed: 0 }, target: null };
  assert.equal(shiftCardFits(g), true);
  assert.equal(shiftCardFits({ ...g, mode: 'tour' }), false, 'Ride along: a short note');
  assert.equal(shiftCardFits({ ...g, car: { speed: 12 } }), false, 'on the move: a short note');
  assert.equal(shiftCardLeaves(g), false);
  assert.equal(shiftCardLeaves({ ...g, target: { x: 0, z: 0 } }), true, 'a fare is booked');
  assert.equal(shiftCardLeaves({ ...g, mode: 'tour' }), true);
  assert.equal(shiftCardLeaves({ ...g, walking: { x: 0, z: 0 } }), true, 'the player got out');
  assert.equal(shiftCardFits({ ...g, walking: { x: 0, z: 0 } }), false);
  assert.equal(shiftCardLeaves({ ...g, car: { speed: -8 } }), true);
});
