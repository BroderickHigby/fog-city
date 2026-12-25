// node waterfront/race/street-corners.mjs [seeds=1,2,3,4,5] [course ...] [--list] [--traffic=160: a street car every 160 m each way]
// Street corners where cars flipped or stood (the owner's task board, 2026-12-24: "Cars flip or get boxed in at known street
// corners"). Whole races of 24 cars without a browser (field-race.mjs, no rockets), and for every rival: each flip with what
// it hit, and each time it stood. The rules it is held to are in street-corners.spec-node.mjs.
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { loadRaceCity } from './field-table.mjs';
import { runFieldRace } from './field-race.mjs';
import { fieldOf } from './field.mjs';
import { streetCarsOn } from './street-cars.mjs';
import { seedOf, movedSpeed } from './rival-driver.mjs';

/** The places, from the notes of the test robots: { id, name, course, x, z, r (m) }. */
export const PLACES = Object.freeze([
  Object.freeze({ id: 'polk-bay', name: 'Polk St at Bay St', course: 'hills', x: -2550, z: -1005, r: 90 }),
  Object.freeze({ id: 'jfk', name: 'John F. Kennedy Dr', course: 'ggp', x: -6301, z: 2546, r: 90 }),
  Object.freeze({ id: 'wharf', name: 'Beach St at Polk St', course: 'wharf', x: -2500, z: -1217, r: 90 }),
  Object.freeze({ id: 'lombard-top', name: 'Hyde St at Lombard St', course: 'lombard', x: -2285, z: -735, r: 90 }),
]);
/** A hit within this long before a flip caused it (s); a car under `slow` m/s stands until it is `spot` m from there. */
export const RULES = Object.freeze({ hit: 1, slow: .5, spot: 3, near: 6.5 });

/** One race: { finished, cars, flips: [{ key, t, m, x, z, cause: 'car' | 'street' | 'wall' | 'none' }], stands: [{ key, t, m, x, z, s }], lost: [{ key, t, m, x, z, v }], mean (s, the rivals' mean time) }. */
export function watchCorners(city, courseId, n, size, traffic = 0) {
  const course = city.courses.find((c) => c.id === courseId), lap = course.closed ? course.lapLength : Infinity;
  const seen = new Map(), flips = [], stands = [];
  const street = traffic ? streetCarsOn(course, traffic) : null;
  const result = runFieldRace({ world: city.world, course, cells: city.cellsOf.get(courseId), ground: city.ground, seed: seedOf('field:' + n), entries: fieldOf(size), seconds: 420, after: 105, street: street?.near ?? null,
    // (with street traffic the test driver holds 90 mph, as an average player: at race speed he leads and meets no field)
    ...(street ? { cruise: 40, boost: false } : {}),
    onTick: ({ t, rivals, car }) => {
      street?.step(t, [car, ...rivals.map((o) => o.d.car)]);
      for (const it of rivals) {
        const c = it.d.car, s = seen.get(it.key) ?? { flipped: false, still: 0, hits: 0, hitAt: -Infinity };
        seen.set(it.key, s);
        if (it.d.progress.best >= course.finish) continue;
        if (it.d.hits !== s.hits || (c.sinceContact === 0 && (c.impactSpeed ?? 0) > 1)) s.hitAt = t;
        s.hits = it.d.hits;
        const flipped = Boolean(it.d.susp.tumble), at = { key: it.key, t: +t.toFixed(1), m: Math.round((it.d.progress.s - course.start) % lap + course.start), x: Math.round(c.x), z: Math.round(c.z) };
        if (flipped && !s.flipped) {
          const others = [car, ...rivals.filter((o) => o !== it).map((o) => o.d.car)];
          const beside = others.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < RULES.near);
          flips.push({ ...at, cause: t - s.hitAt > RULES.hit ? 'none' : street?.hit(c.x, c.z, 5.2) ? 'street' : beside ? 'car' : 'wall' });
        }
        s.flipped = flipped;
        const v = movedSpeed(it.d, 1 / 60);
        Object.assign(s, { at, v });
        // (a car that rocks to and fro against a post has not gone on: it stands until it is RULES.spot m further)
        if (v < RULES.slow && !s.spot) s.spot = { x: c.x, z: c.z };
        const on = !s.spot || Math.hypot(c.x - s.spot.x, c.z - s.spot.z) > RULES.spot;
        if (!on) s.still += 1 / 60;
        else { if (s.still > 1) stands.push({ ...at, s: +s.still.toFixed(1) }); s.still = 0; s.spot = null; }
      }
    } });
  // (a car that stands when the race ends has stood too; `lost`: the rivals that did not finish, where they were at the end)
  const out = new Set(result.order.filter((o) => o.at === null).map((o) => o.key)), lost = [];
  for (const [key, s] of seen) if (out.has(key)) { lost.push({ ...s.at, v: +(s.v ?? 0).toFixed(1), put: result.resetLog.filter((r) => r.key === key).length }); if (s.still > 1) stands.push({ ...s.at, s: +s.still.toFixed(1) }); }
  const times = result.order.filter((o) => o.key !== 'player' && o.at !== null).map((o) => o.at);
  return { course: courseId, seed: n, finished: result.order.filter((o) => o.at !== null).length, cars: result.order.length, player: result.player, resets: result.resetLog.length,
    mean: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1), flips, stands, lost };
}

/** Races `seeds` of each course, `workers` at once. */
export async function watchCourses(courses, seeds, { workers = 4, size, traffic = 0 } = {}) {
  const jobs = courses.flatMap((course) => seeds.map((seed) => ({ course, seed }))), n = Math.min(workers, jobs.length);
  const parts = await Promise.all(Array.from({ length: n }, (_, k) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { corners: jobs.filter((_, i) => i % n === k), size, traffic } });
    worker.once('message', resolve); worker.once('error', reject);
  })));
  return parts.flat().sort((a, b) => a.course.localeCompare(b.course) || a.seed - b.seed);
}
export const near = (place, list) => list.filter((e) => Math.hypot(e.x - place.x, e.z - place.z) < place.r);

if (!isMainThread) {
  if (workerData?.corners) {
    const city = await loadRaceCity();
    parentPort.postMessage(workerData.corners.map((j) => watchCorners(city, j.course, j.seed, workerData.size, workerData.traffic)));
  }
} else if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--')), traffic = Number(process.argv.find((a) => a.startsWith('--traffic='))?.slice(10) ?? 0), seeds = (args[0] ?? '1,2,3,4,5').split(',').map(Number);
  const courses = args.length > 1 ? args.slice(1) : [...new Set(PLACES.map((p) => p.course))];
  const races = await watchCourses(courses, seeds, { traffic });
  for (const course of courses) {
    const rows = races.filter((r) => r.course === course), flips = rows.flatMap((r) => r.flips), stands = rows.flatMap((r) => r.stands);
    const count = (cause) => flips.filter((f) => f.cause === cause).length;
    console.log(`${course}: ${flips.length} flips in ${rows.length} races (car ${count('car')}, street car ${count('street')}, wall ${count('wall')}, no hit ${count('none')}), ${rows.reduce((a, r) => a + r.resets, 0)} put back, ${stands.filter((s) => s.s > 5).length} stood over 5 s, ${stands.filter((s) => s.s > 3).length} over 3 s, ${stands.reduce((a, s) => a + s.s, 0).toFixed(0)} car-seconds stood, finished ${rows.map((r) => r.finished)} of ${rows[0].cars}, test driver ${rows.map((r) => r.player)}, rivals' mean time ${(rows.reduce((a, r) => a + r.mean, 0) / rows.length).toFixed(1)} s`);
    for (const p of PLACES.filter((q) => q.course === course)) console.log(`  ${p.name}: ${near(p, flips).length} flips, longest stand ${Math.max(0, ...near(p, stands).map((s) => s.s))} s`);
    if (process.argv.includes('--list')) for (const r of rows) for (const e of [...r.flips.map((f) => ({ ...f, what: 'flip, ' + f.cause })), ...r.lost.map((s) => ({ ...s, what: `did not finish, ${s.v} m/s, put back ${s.put} times` })), ...r.stands.filter((s) => s.s > 3).map((s) => ({ ...s, what: 'stood ' + s.s + ' s' }))]) console.log(`    ${r.seed} ${e.t} s ${e.key} metre ${e.m} (${e.x}, ${e.z}) ${e.what}`);
  }
}
