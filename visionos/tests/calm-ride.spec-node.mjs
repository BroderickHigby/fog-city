// The calm ride after the opening race (issue 911, owner 2026-12-30: "I have them pick someone up at Crissy field and drop them off
// in the presidio as a chill game"): sticky/index.js offerAfterOpening's row "Passenger at Crissy Field", under the getaway, books
// waterfront/marina-fare.mjs makeMarinaFare at 'crissy' (Mason St at Crissy Field, CRISSY_PICKUP), and sticky/pickup-card.mjs's
// card says who waits, where, how far, where they go and how to stop, from then to Fort Point. Held to the game:
//   the card     fare-session.mjs calmCard is pickupCard in the words of the hands on the wheel: the controller's LT, the keyboard's
//                S, and the headset's look and pinch ("Pinch Brake"); the gold circle near the drop; the leg it is on
//   the row      the list after the line has it second, under the getaway; picked, the finish's note goes ('park-off') and the
//                game's ride is booked, picked up on Mason St within CRISSY_PICKUP.within of the game's point; at the wheel the
//                card and the arrow say "Passenger at Crissy Field"; the guided cab drives it to Fort Point and is paid, with no
//                "Hold the brake" and no put-back on the way
// The way (the slice's streets give the whole city's calm ride, its stops and quote) is export-slice.mjs's checkParkRide, run with
// every export and `--check`. (A trainer rider's calm cruise, calm-ride.mjs, is not carried: the headset has no trainer.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore, nearestWay } from '../core/drive-core.mjs';
import { FARE_WORDS, calmCard, HEADSET_STOP } from '../core/fare-session.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { CRISSY_PICKUP, PRESIDIO_DROP } from '../../waterfront/marina-fare.mjs';
import { STOP_WORDS, pickupCard, afterOpening } from '../../waterfront/sticky/pickup-card.mjs';

const CALM_ROW = { id: 'crissy', label: 'Passenger at Crissy Field', note: 'A calm ride to Fort Point · the Presidio' };

test('the calm ride\'s card is pickup-card.mjs\'s in the words of the hands on the wheel, the headset\'s look and pinch too', () => {
  const fare = (phase) => ({ phase, calm: true, pickup: { label: CRISSY_PICKUP.label }, drop: { label: PRESIDIO_DROP.label } });
  for (const phase of ['pickup', 'drop']) {
    for (const left of [1873, 420, 149, 90, 3]) {
      for (const hands of ['pad', 'keys']) {
        assert.deepEqual(calmCard(fare(phase), left, hands), { ...pickupCard({ fare: fare(phase), left, device: hands }), pickup: phase === 'pickup' });
      }
      const game = pickupCard({ fare: fare(phase), left, device: 'keys' }), mine = calmCard(fare(phase), left, 'gaze');
      assert.deepEqual({ ...mine, how: '' }, { ...game, how: '', pickup: phase === 'pickup' });
      const want = phase === 'pickup' || left < 150 ? HEADSET_STOP.replace('green', phase === 'pickup' ? 'green' : 'gold') : '';
      assert.equal(mine.how, want, `${phase} at ${left} m`);
    }
  }
  assert.equal(calmCard(fare('pickup'), 340, 'pad').how, STOP_WORDS.pad);
  assert.equal(calmCard({ ...fare('pickup'), calm: false }, 340, 'pad'), null, 'no card on any other ride');
  assert.equal(calmCard(fare('complete'), 340, 'pad'), null);
  assert.equal(HEADSET_STOP, 'Pinch Brake to stop in the green circle');
  // (after the Ferry Building's opening race a player with no trainer gets the row, and no ride at once; with ?loopFare=1 the Marina rider)
  assert.deepEqual(afterOpening({ ferry: true, loopFare: false, rider: false }), { book: null, row: true });
  assert.deepEqual(afterOpening({ ferry: true, loopFare: true, rider: false }), { book: 'marina', row: false });
  assert.equal(FARE_WORDS.calmArrow(CRISSY_PICKUP.label), 'Passenger at Crissy Field');
});

test('the list\'s calm ride books the game\'s rider at Crissy Field, the card says how to stop, and the guided cab drives it to Fort Point and is paid', { timeout: 900_000 }, () => {
  const text = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const core = createDriveCore(text, { traffic: true });
  core.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  core.startRace({ rivals: 3, seed: 1 });
  const park = core.ways.find((way) => way.id === 'park');
  assert.ok(park, 'the slice carries the park ride\'s way');

  let finished = false, list = null, booked = null, parkOff = false, atWheel = null, paidAt = -1, paid = null;
  const phases = [], recovers = [], notes = new Set(), dirs = new Set(), tourCards = [];
  for (let t = 0; t < 60 * 60 * 25; t++) {
    // (the race's test driver to the line; then nobody at the wheel while the list is up; then the guided cab)
    const frame = finished && !booked ? core.step({}) : core.stepRaceDriver();
    for (const e of core.takeEvents()) {
      if (e.type === 'finish') finished = true;
      if (e.type === 'race-end' && e.go === 'list' && !list) {
        list = core.raceEndList();
        assert.equal(core.raceEndPick('crissy'), true, 'the list takes the pick');
      }
      if (e.type === 'park-off') parkOff = true;
      if (e.type === 'recover' && booked) recovers.push(t);
      if (e.type === 'fare') {
        phases.push(e.phase);
        if (e.phase === 'booked') booked = e;
        if (e.phase === 'paid') { paidAt = t; paid = e; }
      }
    }
    if (booked && !atWheel) {
      // (one tick with the controller in hand, one with look and pinch: the card's words for each, and the arrow's)
      core.stepPad({}); core.takeEvents();
      const pad = core.fareText();
      core.stepDigital({}); core.takeEvents();
      atWheel = { pad, gaze: core.fareText() };
    }
    if (booked && paidAt < 0 && t % 30 === 0) {
      const words = core.fareText();
      if (words?.note) notes.add(words.note.replace(/Green in \d+ s/, 'Green in N s'));
      if (words?.direction) dirs.add(words.direction);
      if (words?.card) tourCards.push(t);
    }
    if (paidAt >= 0 && Math.abs(frame.speed) < 0.5) break;
  }

  // the row: second, under the getaway, lit the getaway
  assert.ok(list, 'the list came after the line');
  assert.deepEqual(list.rows.slice(0, 2).map(({ id, label, note }) => ({ id, label, note })), [{ id: 'getaway', label: 'Getaway', note: 'Right here' }, CALM_ROW]);
  assert.equal(list.lit, 'getaway');
  assert.ok(parkOff, 'the finish\'s note goes with the pick (sticky: finishNote?.remove())');
  // the ride: the game's, picked up on Mason St at Crissy Field
  assert.ok(booked?.park, 'the park ride\'s fare');
  assert.equal(booked.pickup.label, CRISSY_PICKUP.label);
  assert.equal(booked.drop.label, PRESIDIO_DROP.label);
  assert.ok(Math.hypot(booked.pickup.x - CRISSY_PICKUP.x, booked.pickup.z - CRISSY_PICKUP.z) <= CRISSY_PICKUP.within + 10, 'picked up by the game\'s point');
  const way = park.route;
  assert.equal(way.street(way.nearest(booked.pickup.x, booked.pickup.z).s).name, CRISSY_PICKUP.street);
  assert.equal(way.street(way.nearest(booked.drop.x, booked.drop.z).s).name, PRESIDIO_DROP.street);
  assert.equal(nearestWay(core.ways, booked.drop.x, booked.drop.z).way.id, 'park', 'the stop is on the park ride\'s way');
  // at the wheel: the card, in each hand's words, and the arrow's words
  for (const [hands, how] of [['pad', STOP_WORDS.pad], ['gaze', HEADSET_STOP]]) {
    const card = atWheel[hands].card;
    assert.equal(card.kicker, 'Your passenger', hands);
    assert.equal(card.title, 'Passenger at Crissy Field');
    assert.match(card.line, /^\d+(\.\d)? k?m · to Fort Point · the Presidio$/);
    assert.equal(card.how, how);
    assert.equal(card.pickup, true);
    assert.ok(atWheel[hands].goal.words.startsWith('Passenger at Crissy Field · '), atWheel[hands].goal.words);
  }
  // the drive: the guided cab (Ride Along, the game's tour: no card, as calmCardFrame's `g.mode === 'driver'`) to Fort Point, paid
  assert.deepEqual(tourCards, [], 'no card while riding along');
  assert.deepEqual(recovers, [], 'the guided cab is never put back on the ride');
  assert.deepEqual(phases.filter((p) => ['booked', 'aboard', 'arrived', 'paid'].includes(p)), ['booked', 'aboard', 'arrived', 'paid']);
  assert.equal(paid.amount, booked.quoteCents, 'the ride paid in full');
  assert.ok(![...dirs].includes(FARE_WORDS.holdBrake), 'no "Hold the brake": the card says how to stop');
  for (const note of notes) assert.ok([FARE_WORDS.boardingDir, FARE_WORDS.gettingOut, 'Green in N s', FARE_WORDS.ridingAlong].includes(note) || note.startsWith('Green in'), note);
  console.log(JSON.stringify({ list: list.rows.map((r) => r.id), pickup: [booked.pickup.x, booked.pickup.z].map((v) => +v.toFixed(1)), quote: booked.quoteCents, paidAt, pad: atWheel.pad.card, notes: [...notes] }));
});
