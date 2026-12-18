// node waterfront/race/duel-table.mjs [races=10] [from=1] [paceBase=1] [workers=5]
// The 10-race table (duel.mjs): seeds 'duel:1' to 'duel:10', the race test driver against Dax. One
// worker thread per few races; prints one JSON row per race, then the summary.
import fs from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';

const loadCity = async () => {
  const { prepareWorld } = await import('../world.mjs');
  const { circleBlocked } = await import('../../src/sim/world.ts');
  const { COURSE, finishMetre } = await import('./course.mjs');
  const { layoutPickups, crosswalksNear } = await import('./pickups.mjs');
  const { roadGround } = await import('../crossings/streets.mjs');
  const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
  const { world, route } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
  const finish = finishMetre(route);
  const cells = layoutPickups(route, crosswalksNear(route, JSON.parse(read('street-markings.json')).junctions, COURSE.start, finish),
    { blocked: (x, z) => circleBlocked(world, x, z, 1.2) });
  return { world, route, cells, ground: (x, z) => roadGround(world, x, z) };
};

/** Runs the races of `seeds` (numbers) in this thread. */
export async function runRaces(seeds, paceBase = 1) {
  const { runDuel } = await import('./duel.mjs');
  const { seedOf } = await import('./rival-driver.mjs');
  const city = await loadCity();
  return seeds.map((n) => ({ race: n, ...runDuel({ ...city, seed: seedOf('duel:' + n), paceBase }) }));
}

/** The races `from` to `from + count - 1` over `workers` threads; resolves to the rows in race order. */
export function runTable({ count = 10, from = 1, paceBase = 1, workers = 5 } = {}) {
  const all = Array.from({ length: count }, (_, i) => from + i);
  const groups = Array.from({ length: Math.min(workers, count) }, (_, w) => all.filter((_, i) => i % Math.min(workers, count) === w));
  return Promise.all(groups.map((seeds) => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { seeds, paceBase } });
    w.once('message', resolve); w.once('error', reject);
  }))).then((parts) => parts.flat().sort((a, b) => a.race - b.race));
}

if (!isMainThread) {
  runRaces(workerData.seeds, workerData.paceBase).then((rows) => parentPort.postMessage(rows));
} else if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  const [count = 10, from = 1, paceBase = 1, workers = 5] = process.argv.slice(2).map(Number);
  const t0 = Date.now();
  const rows = await runTable({ count, from, paceBase, workers });
  for (const r of rows) console.log(JSON.stringify(r));
  const wins = rows.filter((r) => r.winner === 'dax').length;
  console.log(JSON.stringify({ daxWins: wins, of: rows.length, noWatchReset: rows.filter((r) => !r.dax.watchResets).length, seconds: (Date.now() - t0) / 1000 }));
}
