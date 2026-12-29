// node waterfront/trainer/race-pace-table.mjs [course=wharf] [races=3] [ref=175] [shares=0.8,1,1.3,1.6] [honest=1]
// The trainer's race pace against the field (race-pace.mjs): the race test driver drives the player's car at the top speed
// steady watts of each share of the hard watts (ride.mjs refWatts) would give, in the balance table's seeded races (race/field-race.mjs).
// Prints one row per share: the places and their mean.
import { loadRaceCity } from '../race/field-table.mjs';
import { runFieldRace } from '../race/field-race.mjs';
import { seedOf } from '../race/rival-driver.mjs';
import { raceTop } from './race-pace.mjs';

const [courseId = 'wharf', races = '3', ftpArg = '175', sharesArg = '0.8,1,1.3,1.6', honestArg = '1'] = process.argv.slice(2);
const honest = honestArg !== '0';
const ftp = Number(ftpArg), shares = sharesArg.split(',').map(Number);
const city = await loadRaceCity();
const course = city.courses.find((c) => c.id === courseId);
if (!course) throw new Error('No course ' + courseId);
for (const share of shares) {
  const places = [];
  for (let n = 1; n <= Number(races); n++) {
    const top = raceTop(ftp * share, ftp, { pace: course.pace ?? 1 });
    places.push(runFieldRace({ world: city.world, course, cells: city.cellsOf.get(course.id), ground: city.ground, seed: seedOf('field:' + n), cruise: top, honest }).player);
  }
  console.log(JSON.stringify({ course: courseId, share, watts: Math.round(ftp * share), top: +raceTop(ftp * share, ftp, { pace: course.pace ?? 1 }).toFixed(1), places, mean: +(places.reduce((a, b) => a + b, 0) / places.length).toFixed(2) }));
}
