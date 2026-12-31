// LC_ALL=C node --test waterfront/race/lombard-hilltop.spec-node.mjs
// The Lombard Street race's hilltop turn (courses.mjs 'lombard'; open bug of 2026-12-15: "rivals get stuck at
// the Hyde/Lombard hilltop turn"). Hyde St climbs to the Lombard St crossing and levels out into it, so a car
// still at climbing pace goes light on the crest just as it turns right, runs on up Hyde St and is put back
// after six seconds with no progress. The drivers' speed plan now does no braking on a crest or a jump's
// flight (courses.mjs airSpans, autopilot.mjs route.air): they are at turning speed before the crest.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRaceCity } from './field-table.mjs';
import { runFieldRace } from './field-race.mjs';
import { fieldOf } from './field.mjs';
import { near, watchCourses } from './street-corners.mjs';
import { seedOf } from './rival-driver.mjs';
import { airSpans, airBetween, COURSES, AIR } from './courses.mjs';
import { lombardQueueCars } from '../lombard/queue.mjs';
import { vehicleCircles } from '../street-vehicles.mjs';
import { clearKeepOut } from './race-traffic.mjs';
import { keepOutLookup } from '../street-life/keep-out.mjs';

test('air spans: each jump\'s flight and each lip, repeated every lap on a closed course', () => {
  const def = COURSES.find((c) => c.id === 'lombard');
  const spans = airSpans(def);
  assert.deepEqual(spans, [[400, 400 + AIR.flight], [480, 480 + AIR.flight], [552, 580]]);
  assert.equal(airBetween(spans, 1000, 0, 1000), 2 * AIR.flight + 28);
  assert.equal(airBetween(spans, 1000, 1550, 1570), 18, 'the second lap\'s lip');
  assert.equal(airBetween(spans, Infinity, 1550, 1570), 0, 'a point to point course meets them once');
  assert.equal(airBetween(spans, 1000, 600, 590), 0);
});

test('the field gets round the hilltop turn: hardly a rival put back there for no progress, eight cars or the full field, the queue of cars at the top away', async () => {
  const city = await loadRaceCity();
  const course = city.courses.find((c) => c.id === 'lombard');
  // (the queue west of Hyde St waiting to drive down the bends stands on half of the turn's way out: the course keeps it
  // clear, race-traffic.mjs clearKeepOut and parked.mjs keepOut. The car on Montclair Terrace stays.)
  const kept = keepOutLookup(clearKeepOut(course)), waiting = lombardQueueCars(city.world), left = waiting.filter((car) => !kept(car.state));
  assert.ok(waiting.length >= 6 && left.length === 1 && waiting.every((car) => car.standing), left.length + ' of the queue still there');
  const queue = left.flatMap((car) => vehicleCircles(car).map((k) => ({ ...k, body: { mass: car.mass } })));
  const street = (p) => queue.filter((k) => Math.abs(k.x - p.x) < 30 && Math.abs(k.z - p.z) < 30);
  const stuckOf = (entries) => {
    const seen = [];
    for (let n = 1; n <= 6; n++) {
      const r = runFieldRace({ world: city.world, course, cells: city.cellsOf.get('lombard'), ground: city.ground, seed: seedOf('field:' + n), street, entries });
      for (const e of r.resetLog) {
        const m = ((e.best ?? e.to) - course.start) % course.lapLength;
        if (e.why === 'no progress' && m > 520 && m < 720) seen.push(n + ':' + e.key);
      }
    }
    return seen;
  };
  // Eight cars, 144 passes of the turn in six races (before the drivers' air spans: 10).
  const eight = stuckOf(fieldOf(8));
  assert.ok(eight.length <= 2, eight.length + ' of 8 cars put back at the hilltop: ' + eight.join(' '));
  // The full field, 432 passes: 61 at first (they met the turn at 20 m/s, ran 10 to 70 m wide and jammed
  // against the queue), 2 with the queue away, AUTOPILOT.lipGrip, the longer speed plan, WIDE and field.mjs JAM_PASS.
  const all = stuckOf(fieldOf());
  assert.ok(all.length <= 6, all.length + ' of ' + (fieldOf().length + 1) + ' cars put back at the hilltop: ' + all.join(' '));
});

// A post beside the top of the crooked block slipped in between two of the points at which a car is tested against a wall, and held it both ways:
// a rival stood there for 8.0 and 11.4 s in two of these races, until he was put back.
test('a rival who runs into the posts at the top of Lombard Street gets away again', async () => {
  const races = await watchCourses(['lombard'], [13, 14, 15, 16, 80, 85]);
  const posts = { x: -2280, z: -729, r: 9 }, stood = races.flatMap((r) => near(posts, r.stands).filter((s) => s.s > 3).map((s) => `race ${r.seed}: ${s.key} ${s.s} s`));
  assert.deepEqual(stood, []);
});
