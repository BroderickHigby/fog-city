// The opening race's finish as the web game's sticky/index.js has it since 2026-12-24 (showFinish:
// the race left at once, the place first for finish/'s SHOW_S, then the note), and the ride to Fort
// Point it books only with ?loopFare=1 (main.js reserveParkRide at the race's start, startParkRide
// with the note; the ride itself is waterfront/marina-fare.mjs makeMarinaFare). Held to the game:
//   the line     a race won at its line pays and the race ends there; SHOW_S later the note ("You
//                earned $1,000", the place and the loop's clock, no kicker) and, by default, no ride:
//                the taxi drives on (the getaway the game starts there is not carried)
//   the ride     with loopFare: the game's own trip, picked up on Marina Blvd 100 to 140 m past the
//                line, set down on Marine Dr short of the Fort Point gate, the allowance at least
//                the ride's 9 m/s pace, the note's "Brake · Marina Blvd pickup"
//   the drive    the guided cab takes it there among the slice's traffic and people with no
//                put-back, the dashboard words and the arrow's as the game's, the ride paid, and
//                the drive's course done only at the stop
// The way itself (the slice's streets give the game's whole city's ride) is export-slice.mjs's
// checkParkRide, run with every export and `--check`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore, PARK_NOTE, nearestWay, PEOPLE_ROW } from '../core/drive-core.mjs';
import { FARE_WORDS } from '../core/fare-session.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { SCENE_DIR, TRAIL_LIFE_CORE } from '../tools/export-scene.mjs';
import { TRAIL_KITE_PART, TRAIL_KITE_KINDS } from '../core/trail-life.mjs';
import { PRESIDIO_DROP, PRESIDIO_PACE } from '../../waterfront/marina-fare.mjs';
import { clock as runClock } from '../../waterfront/sticky/presidio-run.mjs';
import { SHOW_S } from '../../waterfront/finish/look.mjs';

const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

test('a paid opening run ends at its line, the note comes after the place, and with no ride asked for the taxi drives on', { timeout: 600_000 }, () => {
  const text = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const core = createDriveCore(text, { traffic: true });
  core.startRace({ rivals: 3, seed: 1 });
  assert.equal(core.parkTrip, null, 'no ride reserved at the start (main.js reserveParkRide only with ?loopFare=1)');
  let finish = null, leftAt = -1, noteAt = -1, note = null, frame = null;
  const after = [];
  for (let t = 0; t < 60 * 60 * 6; t++) {
    frame = core.stepRaceDriver();
    for (const e of core.takeEvents()) {
      if (e.type === 'finish') finish = e;
      if (e.type === 'leave') { assert.equal(leftAt, -1, 'one leave'); leftAt = t; assert.equal(core.raceInfo(), null, 'the race is left at its line'); }
      if (e.type === 'park') { assert.equal(note, null, 'one note'); note = e; noteAt = t; }
      assert.notEqual(e.type === 'fare' && e.phase, 'booked', 'no ride is booked');
    }
    if (noteAt >= 0) after.push(frame.finished);
    if (noteAt >= 0 && t - noteAt > 60 * 20) break;
  }
  assert.ok(finish && finish.cents > 0 && finish.how === 'line', 'the race was won at its line and paid');
  assert.ok(leftAt >= 0, 'the race was left');
  assert.equal(noteAt - leftAt, Math.round(SHOW_S * 60), 'the note comes once the place has had the screen (finish/ SHOW_S)');
  assert.deepEqual({ name: note.name, title: note.title, line: note.line, instruction: note.instruction, seconds: note.seconds, booked: note.booked },
    { name: '', title: 'You earned $1,000', line: ordinal(finish.place) + ' of ' + finish.of + ' · ' + runClock(finish.seconds), instruction: '', seconds: 7, booked: false });
  assert.equal(core.shiftInfo(), null, 'no shift: no ride');
  assert.ok(after.length > 60 * 20 && after.every((f) => f === 0), 'the drive goes on after the note: no end');
});

const MAX_TICKS = 60 * 60 * 25;

test('with the loop fare asked for, the note books the game\'s ride and the guided cab drives it to Fort Point and is paid', { timeout: 600_000 }, () => {
  const text = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const core = createDriveCore(text, { traffic: true, loopFare: true });
  core.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  // (the Marina trail's riders and kite fliers, from the scene's record: the ride passes the fliers)
  assert.equal(core.trailRiders(readFileSync(new URL(TRAIL_LIFE_CORE, SCENE_DIR('embarcadero')), 'utf8')), 26);
  assert.equal(core.trailFliers.length, 2);
  // (the looks end with the fliers', then the places' own people's: the lagoon walk's ten and West Bluff's shop visitor)
  const visitorsFrom = core.peopleInfo().looks.length - 11, fliersFrom = visitorsFrom - core.trailFliers.length, W = PEOPLE_ROW.length;
  const fliersSeen = new Set(), kitesSeen = new Set(), visitorsSeen = new Set();
  core.startRace({ rivals: 3, seed: 1 });
  assert.ok(core.parkTrip, 'the ride is reserved as the race starts (main.js reserveParkRide)');
  const park = core.ways.find((way) => way.id === 'park');
  assert.ok(park, 'the slice carries the park ride\'s way');

  let frame = null, finish = null, parkEvent = null, booked = null, parkAt = -1, paidAt = -1, wallet = 0, leftAt = -1;
  const phases = [], recovers = [], notes = new Set(), arrows = [];
  for (let t = 0; t < MAX_TICKS; t++) {
    frame = core.stepRaceDriver();
    for (const e of core.takeEvents()) {
      if (e.type === 'finish') finish = e;
      if (e.type === 'leave') leftAt = t;
      if (e.type === 'park') { assert.equal(parkEvent, null, 'one park event'); parkEvent = e; parkAt = t; wallet = frame.shiftCents; }
      if (e.type === 'recover' && parkAt >= 0) recovers.push(t);
      if (e.type === 'fare') {
        phases.push(e.phase);
        if (e.phase === 'booked') booked = e;
        if (e.phase === 'paid') { paidAt = t; assert.equal(e.amount, booked.quoteCents, 'the ride is paid in full'); }
      }
    }
    if (parkAt >= 0 && paidAt < 0) {
      // (the frame says the course is done once the stop is reached; the app's loop holds the end
      // card while the rider gets out and pays, as for any shift's ride: DriveLoop shiftBusy)
      if (!phases.includes('arrived')) assert.equal(frame.finished, 0, `the drive is not over while the ride is on (tick ${t})`);
      if ((t - parkAt) % 15 === 0) {
        // (the kite fliers among those drawn, each in their own look, and their kites and lines)
        const rows = core.peoplePacked();
        for (let i = 0; i < rows.length; i += W) if (rows[i] >= visitorsFrom) visitorsSeen.add(rows[i] - visitorsFrom); else if (rows[i] >= fliersFrom) fliersSeen.add(rows[i] - fliersFrom);
        const kites = core.trailKitesPacked();
        for (let i = 0; i < kites.length; i += TRAIL_KITE_PART) kitesSeen.add(TRAIL_KITE_KINDS[kites[i]]);
      }
      if ((t - parkAt) % 60 === 0) {
        const text = core.fareText();
        if (text?.note) notes.add(text.note);
        if (text?.goal) arrows.push(text.goal);
      }
    }
    if (paidAt >= 0 && Math.abs(frame.speed) < 0.5) break;
  }

  // the line: paid, the race over, the ride booked, the game's note
  assert.ok(finish && finish.cents > 0 && finish.how === 'line', 'the race was won at its line and paid');
  assert.ok(parkEvent, 'the ride was booked with the note');
  assert.equal(parkAt - leftAt, Math.round(SHOW_S * 60), 'booked once the place has had the screen');
  assert.equal(core.raceInfo(), null, 'the race is over');
  assert.deepEqual({ name: parkEvent.name, title: parkEvent.title, line: parkEvent.line, instruction: parkEvent.instruction, seconds: parkEvent.seconds, booked: parkEvent.booked },
    { name: '', title: 'You earned $1,000', line: ordinal(finish.place) + ' of ' + finish.of + ' · ' + runClock(finish.seconds), instruction: PARK_NOTE.booked, seconds: 7, booked: true });

  // the ride: the game's own trip
  assert.ok(booked?.park, 'the fare booked is the park ride');
  assert.equal(booked.pickup.label, 'Marina Boulevard');
  assert.equal(booked.drop.label, PRESIDIO_DROP.label);
  // (marina-fare.mjs measures the pickup from where the cab stood on the ride's way when it was
  // routed: main.js reserveParkRide's origin, the course's line in its lane)
  const line = core.ways.find((w) => w.id === 'course').route, finishS = JSON.parse(text).race.finish;
  const origin = line.at(finishS, line.lane(finishS));
  const way = park.route, start = way.nearest(origin.x, origin.z).s;
  const pickupS = way.nearest(booked.pickup.x, booked.pickup.z).s - start;
  assert.ok(pickupS >= 99 && pickupS <= 141, `picked up ${pickupS.toFixed(1)} m past the line (the game's 100 to 140 m)`);
  assert.equal(way.street(way.nearest(booked.pickup.x, booked.pickup.z).s).name, 'Marina Blvd');
  assert.equal(way.street(way.nearest(booked.drop.x, booked.drop.z).s).name, PRESIDIO_DROP.street, 'set down on Marine Dr short of the Fort Point gate');
  assert.ok(booked.allowance >= Math.ceil((booked.drop.s - booked.pickup.s) / PRESIDIO_PACE), 'the allowance at least the ride\'s 9 m/s pace');
  const end = nearestWay(core.ways, booked.drop.x, booked.drop.z);
  assert.equal(end.way.id, 'park', 'the stop is on the park ride\'s way');

  // the drive: there with no put-back, paid, and only then over
  assert.deepEqual(recovers, [], 'the guided cab is never put back on the ride');
  // (the ride passes the Marina trail's two kite fliers: drawn in their looks, their kites over them)
  assert.deepEqual([...fliersSeen].sort(), [0, 1], 'both kite fliers drawn on the way');
  // (and the Warming Hut's shop visitor, 23 m off Marine Drive, the last of the looks)
  assert.deepEqual([...visitorsSeen], [10], 'West Bluff\'s shop visitor drawn on the way');
  assert.deepEqual([...kitesSeen].sort(), ['kite-0', 'kite-1', 'line'], 'both kites and their lines drawn on the way');
  for (const phase of ['booked', 'aboard', 'arrived', 'paid']) assert.ok(phases.includes(phase), `the ride went through ${phase} (${phases.join(', ')})`);
  assert.ok(paidAt > parkAt, 'the ride was paid');
  assert.equal(frame.shiftCents - wallet, booked.quoteCents, 'the wallet took the fare on top of the race\'s $1,000');
  assert.equal(frame.finished, 1, 'the drive is over once the ride is paid');
  // (instruments.js: `fare.parkRide ? parkDrop + ' · ' + Math.ceil(fare.left) + ' s'`, the seconds left on the ride's clock)
  const dropNotes = [...notes].filter((n) => n.startsWith(FARE_WORDS.parkDrop + ' · '));
  assert.ok(notes.has(FARE_WORDS.marinaPickup) && dropNotes.length > 10, `the dashboard's words are the game's (${[...notes].slice(0, 6).join(' / ')} ...)`);
  assert.ok(dropNotes.some((n) => /^Drop off at Fort Point · \d+ s$/.test(n)), 'the drop counts the seconds down as the game does');
  const words = arrows.map((a) => a.words.replace(/ · .*/, ''));
  // (sticky/index.js: the arrow is up only with the player's own hands on the wheel, `g.mode === 'driver'`, for a ride's
  // drop or the park ride: the way to the Marina pickup has it; with the rider aboard the guided cab drives, and shows none)
  assert.ok(words.includes('Marina Blvd pickup') && words.every((w) => w === 'Marina Blvd pickup' || w === 'Fort Point'), `the arrow's words are the game's (${[...new Set(words)].join(' / ')})`);
  for (const a of arrows) {
    assert.match(a.words, /· (\d+ ft|\d+\.\d mi)$/);
    assert.equal(a.hidden, a.metres < 8);
  }
});
