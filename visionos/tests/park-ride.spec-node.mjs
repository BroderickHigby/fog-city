// The Golden Gate Park fare after the opening race (the web game's sticky/index.js showFinish:
// main.js reserveParkRide at the race's start, startParkRide at a paid line; the ride itself is
// waterfront/marina-fare.mjs makeMarinaFare). Here the drive core's hand-off is held to the game:
//   the line     a race won at its line pays, the race ends, and the park ride is booked with the
//                game's note ("You earned $1,000", the place and time, "Brake · Marina Blvd pickup")
//   the ride     the game's own trip: picked up on Marina Blvd 100 to 140 m past the line, set down
//                on Martin Luther King Jr Drive in the park, the allowance at the ride's 8 m/s pace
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
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';

const MAX_TICKS = 60 * 60 * 25;

test('a paid opening run books the game\'s park ride, and the guided cab drives it to Golden Gate Park and is paid', { timeout: 600_000 }, () => {
  const text = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const core = createDriveCore(text, { traffic: true });
  core.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  // (the Marina trail's riders and kite fliers, from the scene's record: the ride passes the fliers)
  assert.equal(core.trailRiders(readFileSync(new URL(TRAIL_LIFE_CORE, SCENE_DIR('embarcadero')), 'utf8')), 26);
  assert.equal(core.trailFliers.length, 2);
  const fliersFrom = core.peopleInfo().looks.length - core.trailFliers.length, W = PEOPLE_ROW.length;
  const fliersSeen = new Set(), kitesSeen = new Set();
  core.startRace({ rivals: 3, seed: 1 });
  const park = core.ways.find((way) => way.id === 'park');
  assert.ok(park, 'the slice carries the park ride\'s way');

  let frame = null, finish = null, parkEvent = null, booked = null, parkAt = -1, paidAt = -1, wallet = 0;
  const phases = [], recovers = [], notes = new Set(), arrows = [];
  for (let t = 0; t < MAX_TICKS; t++) {
    frame = core.stepRaceDriver();
    for (const e of core.takeEvents()) {
      if (e.type === 'finish') finish = e;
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
        for (let i = 0; i < rows.length; i += W) if (rows[i] >= fliersFrom) fliersSeen.add(rows[i] - fliersFrom);
        const kites = core.trailKitesPacked();
        for (let i = 0; i < kites.length; i += TRAIL_KITE_PART) kitesSeen.add(TRAIL_KITE_KINDS[kites[i]]);
      }
      if ((t - parkAt) % 60 === 0) {
        const text = core.fareText();
        if (text?.note) notes.add(text.note);
        if (text?.park) arrows.push(text.park);
      }
    }
    if (paidAt >= 0 && Math.abs(frame.speed) < 0.5) break;
  }

  // the line: paid, the race over, the ride booked, the game's note
  assert.ok(finish && finish.cents > 0 && finish.how === 'line', 'the race was won at its line and paid');
  assert.ok(parkEvent, 'the park ride was booked at the paid line');
  assert.equal(core.raceInfo(), null, 'the race is over');
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  const clock = Math.floor(finish.seconds / 60) + ':' + (finish.seconds % 60).toFixed(1).padStart(4, '0');
  assert.deepEqual({ name: parkEvent.name, title: parkEvent.title, line: parkEvent.line, instruction: parkEvent.instruction, seconds: parkEvent.seconds, booked: parkEvent.booked },
    { name: OPENING_COURSE.name, title: 'You earned $1,000', line: ordinal(finish.place) + ' of ' + finish.of + ' · ' + clock, instruction: PARK_NOTE.booked, seconds: 7, booked: true });

  // the ride: the game's own trip
  assert.ok(booked?.park, 'the fare booked is the park ride');
  assert.equal(booked.pickup.label, 'Marina Boulevard');
  assert.equal(booked.drop.label, 'Golden Gate Park · Martin Luther King Jr Drive');
  // (marina-fare.mjs measures the pickup from where the cab stood on the ride's way when it was
  // routed: main.js reserveParkRide's origin, the course's line in its lane)
  const line = core.ways.find((w) => w.id === 'course').route, finishS = JSON.parse(text).race.finish;
  const origin = line.at(finishS, line.lane(finishS));
  const way = park.route, start = way.nearest(origin.x, origin.z).s;
  const pickupS = way.nearest(booked.pickup.x, booked.pickup.z).s - start;
  assert.ok(pickupS >= 99 && pickupS <= 141, `picked up ${pickupS.toFixed(1)} m past the line (the game's 100 to 140 m)`);
  assert.equal(way.street(way.nearest(booked.pickup.x, booked.pickup.z).s).name, 'Marina Blvd');
  assert.equal(way.street(way.nearest(booked.drop.x, booked.drop.z).s).id, 'c11991000', 'set down on the park\'s MLK Drive block');
  assert.ok(booked.allowance >= Math.ceil((booked.drop.s - booked.pickup.s) / 8), 'the allowance at the ride\'s 8 m/s pace');
  const end = nearestWay(core.ways, booked.drop.x, booked.drop.z);
  assert.equal(end.way.id, 'park', 'the stop is on the park ride\'s way');

  // the drive: there with no put-back, paid, and only then over
  assert.deepEqual(recovers, [], 'the guided cab is never put back on the ride');
  // (the ride passes the Marina trail's two kite fliers: drawn in their looks, their kites over them)
  assert.deepEqual([...fliersSeen].sort(), [0, 1], 'both kite fliers drawn on the way');
  assert.deepEqual([...kitesSeen].sort(), ['kite-0', 'kite-1', 'line'], 'both kites and their lines drawn on the way');
  for (const phase of ['booked', 'aboard', 'arrived', 'paid']) assert.ok(phases.includes(phase), `the ride went through ${phase} (${phases.join(', ')})`);
  assert.ok(paidAt > parkAt, 'the ride was paid');
  assert.equal(frame.shiftCents - wallet, booked.quoteCents, 'the wallet took the fare on top of the race\'s $1,000');
  assert.equal(frame.finished, 1, 'the drive is over once the ride is paid');
  assert.ok(notes.has(FARE_WORDS.marinaPickup) && notes.has(FARE_WORDS.parkDrop), `the dashboard's words are the game's (${[...notes].join(' / ')})`);
  const words = arrows.map((a) => a.words.replace(/ · .*/, ''));
  assert.ok(words.includes('Marina Blvd pickup') && words.includes('Golden Gate Park'), 'the arrow\'s words are the game\'s');
  for (const a of arrows) {
    assert.match(a.words, a.metres < 1000 ? /· \d+ m$/ : /· \d+\.\d km$/);
    assert.equal(a.hidden, a.metres < 8);
  }
});
