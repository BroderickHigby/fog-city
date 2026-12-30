// fares.mjs: the end of a shift, which the game says on a card or in a short note.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StepFailed } from '../session.mjs';
import { HAND } from '../bot-core.mjs';
import { answerCard, askOnce, askRider, bookFare, closeChoice, dropOff, raceOver, receiptOf, rollOn, shiftCard, shiftEnd, shiftEnded } from './fares.mjs';

const view = ({ card = null, total = null, shift = {}, fare = null, speed = 0, mode = 'driver', cents = 0, rides = 0 } = {}) => ({
  mode, car: { speed }, fare: { target: fare }, earnings: { cents, rides },
  sticky: { card, total, gaveUp: 0, shift: { on: false, t: 301, fares: 3, cents: 4320, ...shift } } });
/** A session that shows `looks` one after the other (the last one stays), and `press` is what the page says to a click. */
function session(looks, press = true) {
  const s = { last: null, pressed: 0, goals: [],
    view: async () => (s.last = looks.length > 1 ? looks.shift() : looks[0]),
    until: async (what, done) => { for (let k = 0; k < 9; k++) { const v = await s.view(); if (done(v)) return v; } throw new StepFailed(what + ': not in time'); },
    eval: async () => { s.pressed++; return press; },
    goal: async (g) => { s.goals.push(g.kind); },
    step: async (name, fn) => { try { return { ok: true, result: await fn() }; } catch (error) { return { ok: false, error: error.message, detail: error.detail }; } } };
  return s;
}
const CARD = 'sticky-shift-card', NOTE = { n: 1, cents: 4320, fares: 3, t: 300.5, gaveUp: 0, meterCents: 4320, rides: 3 };

test('a shift is over with its card or with its note, and not with the card of a race', () => {
  assert.equal(shiftEnded(view()), false);
  assert.equal(shiftEnded(view({ card: 'sticky-finish' })), false);
  assert.equal(shiftEnded(view({ card: CARD })), true);
  assert.equal(shiftEnded(view({ total: NOTE })), true);
  assert.equal(shiftEnded({ sticky: null }), false);
});

test('the card: "Drive free" is pressed once, and the card closes', async () => {
  const s = session([view(), view({ card: CARD, cents: 5320, rides: 3 }), view()]);
  assert.deepEqual(await shiftEnd(s), { how: 'card', fares: 3, cents: 4320, seconds: 301, gaveUp: 0, meterCents: 5320, meterRides: 3 });
  assert.equal(s.pressed, 1);
});

test('the note: nothing to press, and the meter is the one at the note', async () => {
  // (the next fare, in the new shift, has paid since)
  const s = session([view({ total: NOTE, shift: { on: true, t: 40, fares: 1, cents: 900 }, cents: 5220, rides: 4 })]);
  assert.deepEqual(await shiftEnd(s), { how: 'note', fares: 3, cents: 4320, seconds: 300.5, gaveUp: 0, meterCents: 4320, meterRides: 3 });
  assert.equal(s.pressed, 0);
});

test('the total must be the money that the meter got in the shift', async () => {
  const good = await shiftCard(session([view({ card: CARD, cents: 5320, rides: 3 }), view({ cents: 5320, rides: 3 })]), 1000, { paid: 3 });
  assert.equal(good.ok, true);
  assert.deepEqual([good.result.meterCents, good.result.paid], [4320, 3]);
  const note = await shiftCard(session([view({ total: { ...NOTE, meterCents: 5000 } })]), 1000);
  assert.equal(note.ok, false);
  assert.match(note.error, /^The shift note says 3 fares and \$43\.20, but the meter got \$40\.00 for 3 fares/);
  // (the note says whole dollars: $43.20 on the meter is "$43", and not "$44")
  assert.equal((await shiftCard(session([view({ total: { ...NOTE, cents: 4300 } })]), 0)).ok, true);
  assert.equal((await shiftCard(session([view({ total: { ...NOTE, cents: 4400 } })]), 0)).ok, false);
  // (a late fare that the shift gave up is the meter's alone)
  assert.equal((await shiftCard(session([view({ total: { ...NOTE, meterCents: 5000, gaveUp: 1 } })]), 1000)).ok, true);
});

test('a card that makes way for a booked rider is no fault; one with no button, or that goes for no reason, is', async () => {
  await answerCard(session([view({ fare: { x: 1, z: 2 } }), view()], false));
  await answerCard(session([view({ speed: 7 }), view()], false));
  await answerCard(session([view({ mode: 'tour' }), view()], false));
  await assert.rejects(answerCard(session([view({ card: CARD })], false)), /has no "Drive free" button/);
  await assert.rejects(answerCard(session([view()], false)), /went away by itself/);
  // (a press that fails with its own words, such as a tap on a covered button)
  const covered = async () => { throw new StepFailed('The tap lands on #radio'); };
  await assert.rejects(answerCard(session([view({ card: CARD })]), covered), /lands on #radio/);
  await answerCard(session([view({ fare: { x: 1, z: 2 } }), view()]), covered);
});

/** A page with the two lines that offer something (null: not there; `seen` false: the caption of somebody who talks hides their column; `behind`: the other line
 *  stands in its place, waterfront/loops/front.mjs; `gone`: out of reach), and a pad. */
function pad(lines) {
  const s = { taps: [], seconds: 0, eval: async (fn) => fn(), tap: async (button) => { s.taps.push(button); }, pass: async (n) => { s.seconds += n; } };
  const node = (o) => o && { hidden: Boolean(o.gone), getClientRects: () => (o.gone || o.behind ? [] : [{}]), checkVisibility: () => o.seen && !o.behind };
  globalThis.document = { getElementById: (id) => node(lines(s.seconds)[id] ?? null) };
  return s;
}
const MISSION = 'mission-offer', CHALLENGE = 'pg-offer';

test('X calls a rider while a mission waits unseen behind a caption, and is the mission\'s while the player can read it', async (t) => {
  t.after(() => { delete globalThis.document; });
  for (const [what, lines, presses] of [
    ['nothing is on offer', {}, true],
    ['a mission stands there', { [MISSION]: { seen: true } }, false],
    // (a narrow window, 480 x 300 on the robots' machines: its seconds stand still, and no press came in 20 s of waiting)
    ['a mission waits behind a caption', { [MISSION]: { seen: false } }, true],
    ['a challenge has X from its first moment on, seen or not', { [CHALLENGE]: { seen: false } }, false],
    ['a challenge in the moment in which a mission takes its place on the screen', { [CHALLENGE]: { seen: true, behind: true }, [MISSION]: { seen: false } }, false],
    ['a challenge that the car has left behind', { [CHALLENGE]: { gone: true } }, true],
  ]) {
    const s = pad(() => lines);
    assert.equal(await askRider(s), presses, what);
    assert.deepEqual(s.taps, presses ? [HAND.fare] : [], what);
  }
});

test('who wants a rider rolls on until the marker lies behind the car, for 20 seconds at most', async (t) => {
  t.after(() => { delete globalThis.document; });
  // (a mission's line takes the place of the marker's: the car is at the marker all the same)
  const s = pad((now) => ({ [CHALLENGE]: { seen: true, behind: now >= 8, gone: now >= 14 }, ...(now >= 8 ? { [MISSION]: { seen: true } } : {}) }));
  s.goals = []; s.goal = async (g) => { s.goals.push(g.kind); };
  assert.equal(await rollOn(s), true);
  assert.equal(s.seconds, 14, 'clear of the marker');
  assert.deepEqual(s.goals, ['route', 'brake']);
  const held = pad(() => ({ [CHALLENGE]: { seen: true } })); held.goal = async () => {};
  assert.equal(await rollOn(held), true);
  assert.equal(held.seconds, 20, 'a red light');
  const free = pad(() => ({ [CHALLENGE]: { gone: true } })); free.goal = async () => { throw new Error('nothing to roll away from'); };
  assert.equal(await rollOn(free), false);
});

test('one press for a rider: it waits until the offer has gone, 20 seconds at most, and says when it gave up', async (t) => {
  t.after(() => { delete globalThis.document; });
  const late = pad((now) => (now < 14 ? { [MISSION]: { seen: true } } : {}));
  assert.equal(await askOnce(late), true);
  assert.deepEqual([late.taps, late.seconds], [[HAND.fare], 14]);
  const never = pad(() => ({ [CHALLENGE]: { seen: true } }));
  assert.equal(await askOnce(never), false, 'no press');
  assert.deepEqual([never.taps, never.seconds], [[], 20]);
});

/** A street, second by second, with the lines that offer something (as `pad` has them). A rider comes `wait` seconds after the first press. */
function street(lines, wait) {
  const s = Object.assign(pad(() => lines(s.t, s)), { t: 0, last: null, pressed: null, goals: [], goal: async (g) => { s.goals.push(g.kind); },
    tap: async (button) => { s.taps.push(button); s.pressed ??= s.t; },
    view: async () => {
      const come = s.pressed !== null && s.t >= s.pressed + wait;
      return (s.last = { t: s.t, sticky: null, route: { s: 0, length: 900 }, fare: come ? { phase: 'pickup', target: { s: 80 }, tripId: 1, quote: 900, booking: { pickup: 'Hyde St', drop: 'Bay St' } } : { phase: null, target: null } });
    },
    pass: async (n) => { s.t += n; await s.view(); },
    until: async (what, done, { sim, fail }) => {
      for (const end = s.t + sim; s.t <= end; s.t++) {
        const v = await s.view(), why = done(v) ? null : fail(v);
        if (done(v)) return v;
        if (why) throw new StepFailed(what + ': ' + why);
        await new Promise(setImmediate); // (the press is on its way beside the look)
      }
      throw new StepFailed(`${what}: not within ${sim} s of game time`);
    },
    step: async (name, fn) => { try { return { ok: true, result: await fn() }; } catch (error) { return { ok: false, error: error.message }; } } });
  return s;
}

test('a rider is asked for as soon as X is free, and the ride has 45 seconds as ever', async (t) => {
  t.after(() => { delete globalThis.document; });
  // (Filbert Street and Clement Street, a novice, in the night of 2026-12-30: the start stands beside a challenge, and a mission is called
  //  out after 20 s. The tries came every eight seconds, each one into a line, and the ride failed before anybody was asked)
  const both = (now) => (now < 15 ? { [CHALLENGE]: { seen: true } } : now >= 20 && now < 34 ? { [MISSION]: { seen: true } } : {});
  const between = street(both, 3), first = await bookFare(between, 1);
  assert.equal(first.ok, true, first.error);
  assert.ok(between.pressed < 20, 'asked between the two lines: ' + between.pressed + ' s');
  // (a mission that comes the moment the marker's line goes)
  const long = (now) => (now < 20 ? { [CHALLENGE]: { seen: true } } : now < 34 ? { [MISSION]: { seen: true } } : {});
  const after = street(long, 20), second = await bookFare(after, 1);
  assert.equal(second.ok, true, second.error);
  assert.ok(after.pressed <= 36, 'asked as soon as the mission had gone: ' + after.pressed + ' s');
  // (nobody comes: a fault of the game, and said after 45 s)
  const nobody = street(() => ({}), 1000), third = await bookFare(nobody, 1);
  assert.equal(third.ok, false);
  assert.match(third.error, /not within 45 s of game time$/);
  assert.ok(nobody.t - nobody.pressed <= 46, `${nobody.t - nobody.pressed} s`);
  assert.ok(nobody.taps.length >= 5, 'and asked again every eight seconds: ' + nobody.taps.length);
});

test('at a red light beside a challenge\'s marker the car rolls on as soon as it can, and a ride that nobody could be asked for says who had X', async (t) => {
  t.after(() => { delete globalThis.document; });
  // (Clement Street at 7th Avenue, a novice, 2026-12-30: the light was red for 21 s. The robot gave up rolling after 20, in the moment in which a
  //  mission's line took the place of the marker's, and stood beside the marker for good)
  const red = street((now, s) => {
    if (now >= 22 && s.goals.at(-1) === 'route') s.free ??= now + 3; // (the light is green, and in 3 s the car is clear of the marker)
    return { [CHALLENGE]: { seen: true, behind: now >= 19 && now < 33, gone: now >= (s.free ?? Infinity) }, ...(now >= 19 && now < 33 ? { [MISSION]: { seen: true } } : {}) };
  }, 8), ride = await bookFare(red, 1);
  assert.equal(ride.ok, true, ride.error);
  assert.ok(red.pressed <= 35, 'asked as soon as the mission had gone: ' + red.pressed + ' s');
  assert.equal(red.goals.at(-1), 'brake', 'and the car stands again, clear of the marker');
  const stuck = street(() => ({ [CHALLENGE]: { seen: true } }), 5), none = await bookFare(stuck, 1);
  assert.equal(none.ok, false);
  assert.match(none.error, /not within 45 s of game time \(X belonged to a challenge's or a mission's line at \d+ of \d+ tries\)$/);
  assert.deepEqual(stuck.taps, []);
});

test('a ride counts as paid also when somebody else at the stop is booked at once, which takes the receipt out of the game', async () => {
  const paid = { tripId: 7, amount: 1290, quote: 1300 }, at = { car: { speed: 0 }, route: { s: 500 }, receipt: null };
  assert.equal(receiptOf({ receipt: null, fare: { tripId: 8 }, paid }, 7), paid);
  assert.equal(receiptOf({ receipt: null, fare: { tripId: 8 }, paid }, 8), null, 'the ride before says nothing about this one');
  assert.equal(receiptOf({ receipt: { amount: 5 }, fare: { tripId: 7 }, paid: null }, 7).amount, 5, 'a page that keeps no list of its own');
  const s = session([{ ...at, fare: { tripId: 7, phase: 'complete', left: 12 }, paid: null }, { ...at, fare: { tripId: 8, phase: 'pickup' }, paid }]);
  s.last = { fare: { tripId: 7, target: { x: 0, z: 0, heading: 0, s: 500 } }, route: { s: 100 } };
  s.drive = async () => s.view();
  const r = await dropOff(s, 1);
  assert.deepEqual([r.ok, r.result?.amount, r.result?.quote], [true, 1290, 1300], r.error);
});

/** A page with the list after a race, which comes `late` seconds later and goes with the `n`-th press of B. */
function withList(late, n) {
  const s = { taps: [], seconds: 0, eval: async (fn) => fn(), pass: async (d) => { s.seconds += d; }, tap: async (button) => { s.taps.push(button); },
    until: async () => ({ race: { phase: 'idle' } }), view: async () => ({ race: { phase: 'idle' }, after: true }) };
  globalThis.document = { getElementById: () => null };
  globalThis.__fogRaceEnd = { up: () => s.seconds >= late && s.taps.length < n };
  return s;
}

test('the list after a race is closed with B before the street has its buttons back', async (t) => {
  t.after(() => { delete globalThis.__fogRaceEnd; delete globalThis.document; });
  const soon = withList(1.5, 1);
  assert.equal(await closeChoice(soon), true);
  assert.deepEqual(soon.taps, [HAND.close]);
  // (with the menu open the first B closes the menu)
  const menu = withList(0, 2);
  assert.equal(await closeChoice(menu), true);
  assert.deepEqual(menu.taps, [HAND.close, HAND.close]);
  const none = withList(99, 1);
  assert.equal(await closeChoice(none), false);
  assert.deepEqual(none.taps, [], 'no press when there is no list: B is the drift');
  await assert.rejects(closeChoice(withList(0, 99)), /B does not close the list after the race/);
  // (on a phone it lies over the thumbs' controls: a tap on its × closes it, and no button of a controller)
  const thumbs = withList(1, 1);
  thumbs.hands = { tap: async (what) => { thumbs.taps.push(what); } };
  assert.equal(await closeChoice(thumbs), true);
  assert.deepEqual(thumbs.taps, ['#race-end-choice .head button']);
  // (a race that was left brings the list too)
  const left = withList(1, 1);
  assert.equal((await raceOver(left)).after, true);
  assert.deepEqual(left.taps, [HAND.close]);
  // (a version of the game without that list)
  delete globalThis.__fogRaceEnd;
  assert.equal(await closeChoice({ ...left, eval: async (fn) => fn() }), false);
});
