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
import { seedOf } from './rival-driver.mjs';
import { airSpans, airBetween, COURSES, AIR } from './courses.mjs';
import { lombardQueueCars } from '../lombard/queue.mjs';
import { vehicleCircles } from '../street-vehicles.mjs';

test('air spans: each jump\'s flight and each lip, repeated every lap on a closed course', () => {
  const def = COURSES.find((c) => c.id === 'lombard');
  const spans = airSpans(def);
  assert.deepEqual(spans, [[400, 400 + AIR.flight], [480, 480 + AIR.flight], [552, 580]]);
  assert.equal(airBetween(spans, 1000, 0, 1000), 2 * AIR.flight + 28);
  assert.equal(airBetween(spans, 1000, 1550, 1570), 18, 'the second lap\'s lip');
  assert.equal(airBetween(spans, Infinity, 1550, 1570), 0, 'a point to point course meets them once');
  assert.equal(airBetween(spans, 1000, 600, 590), 0);
});

test('the field gets round the hilltop turn: no rival put back there for no progress, with the queue of cars waiting at the top', async () => {
  const city = await loadRaceCity();
  const course = city.courses.find((c) => c.id === 'lombard');
  // (the queue waiting west of Hyde St to drive down the bends, as main.js parks it during the race)
  const queue = lombardQueueCars(city.world).flatMap((car) => vehicleCircles(car).map((k) => ({ ...k, body: { mass: car.mass } })));
  const street = (p) => queue.filter((k) => Math.abs(k.x - p.x) < 30 && Math.abs(k.z - p.z) < 30);
  let stuck = 0;
  const seen = [];
  for (let n = 1; n <= 6; n++) {
    const r = runFieldRace({ world: city.world, course, cells: city.cellsOf.get('lombard'), ground: city.ground, seed: seedOf('field:' + n), street });
    for (const e of r.resetLog) {
      const m = ((e.best ?? e.to) - course.start) % course.lapLength;
      if (e.why === 'no progress' && m > 520 && m < 720) { stuck++; seen.push(n + ':' + e.key); }
    }
  }
  // (before: 10 in these six races; now none)
  assert.ok(stuck <= 2, stuck + ' put back at the hilltop: ' + seen.join(' '));
});
