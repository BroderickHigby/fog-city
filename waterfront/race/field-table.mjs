// node waterfront/race/field-table.mjs [races=10] [from=1] [course=north] [workers=5] [paceBase=1]
// The balance table (field-race.mjs): seeds 'field:1' to 'field:10', the race test driver against the
// seven rivals. One worker thread per few races; prints one JSON row per race, then the summary.
import fs from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';

/** The city as the specs load it, the courses, and each course's cells. */
export async function loadRaceCity() {
  const { prepareWorld } = await import('../world.mjs');
  const { FITS_FILE, applyStreetFits } = await import('../street-fixes/street-fits.mjs');
  const { circleBlocked } = await import('../../src/sim/world.ts');
  const { buildCourses, courseCells } = await import('./courses.mjs');
  const { layoutPickups, crosswalksNear } = await import('./pickups.mjs');
  const { roadGround } = await import('../crossings/streets.mjs');
  const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
  const { world, route, roads } = prepareWorld(read('world.colliders.bin'), applyStreetFits('roads.json', JSON.parse(read('roads.json')), JSON.parse(read(FITS_FILE))), JSON.parse(read('boundary.json')));
  const junctions = JSON.parse(read('street-markings.json')).junctions;
  const courses = buildCourses(roads, route);
  const cellsOf = new Map(courses.map((c) => {
    const { rows, gold } = courseCells(c);
    const to = c.closed ? c.start + c.lapLength : c.finish;
    return [c.id, layoutPickups(c.route, crosswalksNear(c.route, junctions, c.start, to), { rows, gold, blocked: (x, z) => circleBlocked(world, x, z, 1.2) })];
  }));
  return { world, route, roads, courses, cellsOf, ground: (x, z) => roadGround(world, x, z) };
}

export async function runRaces(seeds, courseId = 'north', paceBase = 1) {
  const { runFieldRace } = await import('./field-race.mjs');
  const { seedOf } = await import('./rival-driver.mjs');
  const city = await loadRaceCity();
  const course = city.courses.find((c) => c.id === courseId);
  return seeds.map((n) => ({ race: n, ...runFieldRace({ world: city.world, course, cells: city.cellsOf.get(course.id), ground: city.ground, seed: seedOf('field:' + n), paceBase }) }));
}

export function runTable({ count = 10, from = 1, course = 'north', workers = 5, paceBase = 1 } = {}) {
  const all = Array.from({ length: count }, (_, i) => from + i), w = Math.min(workers, count);
  const groups = Array.from({ length: w }, (_, k) => all.filter((_, i) => i % w === k));
  return Promise.all(groups.map((seeds) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { seeds, course, paceBase } });
    worker.once('message', resolve); worker.once('error', reject);
  }))).then((parts) => parts.flat().sort((a, b) => a.race - b.race));
}

/** The balance summary of a table: the test driver's mean position, wins, and the rivals that beat him at least once. */
export function balance(rows) {
  const mean = rows.reduce((a, r) => a + r.player, 0) / rows.length;
  const wins = rows.filter((r) => r.player === 1).length;
  const beat = new Map();
  for (const r of rows) for (const o of r.order) { if (o.key === 'player') break; beat.set(o.key, (beat.get(o.key) ?? 0) + 1); }
  return { mean: +mean.toFixed(2), wins, beat: Object.fromEntries(beat) };
}

if (!isMainThread) {
  // (a worker of another tool that takes loadRaceCity from here has no seeds for this table)
  if (workerData?.seeds) runRaces(workerData.seeds, workerData.course, workerData.paceBase).then((rows) => parentPort.postMessage(rows));
} else if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  const [count = 10, from = 1, course = 'north', workers = 5, paceBase = 1] = process.argv.slice(2).map((v, i) => (i === 2 ? v : Number(v)));
  const t0 = Date.now();
  const rows = await runTable({ count, from, course, workers, paceBase });
  for (const r of rows) console.log(JSON.stringify(r));
  console.log(JSON.stringify({ ...balance(rows), seconds: (Date.now() - t0) / 1000 }));
}
