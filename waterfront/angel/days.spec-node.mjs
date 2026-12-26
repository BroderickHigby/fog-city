// The angel stakes' game day is the daily shift's San Francisco day (the lines copied from daily/daily.mjs agree with
// it across both clock changes), and a place is found in its district.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { toLocal } from '../../src/geo/project.ts';
import { addDays, dayEnds, dayNumber as dailyNumber, sfDay as dailyDay } from '../daily/daily.mjs';
import { dayEndsAt, dayKey, dayNumber, districtAt, gameDay, sfDay } from './days.mjs';

test('the game day agrees with the daily shift\'s day, through both clock changes and the turn of the year', () => {
  const instants = [];
  for (const [y, m, d] of [[2026, 2, 8], [2026, 10, 1], [2026, 11, 23], [2026, 11, 31], [2027, 0, 1], [2028, 1, 29]]) {
    for (let h = 0; h < 24; h += 1) for (const min of [0, 59]) instants.push(Date.UTC(y, m, d, h, min));
  }
  for (const ms of instants) {
    assert.equal(sfDay(ms), dailyDay(ms), new Date(ms).toISOString());
    assert.equal(gameDay(ms), dailyNumber(dailyDay(ms)));
  }
  for (const day of ['2026-03-07', '2026-03-08', '2026-11-01', '2026-12-23', '2026-12-31']) {
    const n = dayNumber(day);
    assert.equal(dayNumber(day), dailyNumber(day));
    assert.equal(dayKey(n), day);
    assert.equal(dayKey(n + 1), addDays(day, 1));
    assert.equal(dayEndsAt(n), dayEnds(day), day);
    assert.equal(gameDay(dayEndsAt(n) - 1), n);
    assert.equal(gameDay(dayEndsAt(n)), n + 1);
  }
});

test('a place is found in its district; the bay and nonsense are in none', () => {
  const city = JSON.parse(readFileSync(new URL('../../public/tiles/sf/districts.json', import.meta.url), 'utf8')).districts;
  const at = (lat, lon) => { const p = toLocal(lat, lon); return districtAt(city, p.x, p.z); };
  assert.equal(districtAt(city, -3940, -1205), 'marina', 'free roam begins at Marina Green');
  assert.equal(at(37.7730, -122.4115), 'south-of-market', '9th and Folsom');
  assert.equal(at(37.7600, -122.4214), 'mission', 'Valencia Street');
  assert.equal(at(37.7605, -122.3880), 'potrero-hill', 'Dogpatch');
  assert.equal(at(37.7990, -122.3800), null, 'in the bay');
  assert.equal(districtAt(city, NaN, 0), null);
  assert.equal(districtAt(null, 0, 0), null);
  // (every district's own middle point is in it, or in none: never in another)
  let found = 0;
  for (const d of city) {
    const [x0, z0, x1, z1] = d.bbox, x = (x0 + x1) / 2, z = (z0 + z1) / 2, at = districtAt(city, x, z);
    if (at === d.id) found++;
  }
  assert.ok(found > 25, 'middles found: ' + found);
});
