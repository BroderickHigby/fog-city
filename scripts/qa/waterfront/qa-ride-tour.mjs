// Build the QA ride's tour (waterfront/qa-ride/tour.json) from the game's own road graph.
//
//   node scripts/qa/waterfront/qa-ride-tour.mjs            # write the tour and print its numbers
//   node scripts/qa/waterfront/qa-ride-tour.mjs --check    # exit 1 when the stored tour is stale
//
// The roads are the ones the game drives on: public/tiles/sf/roads.json after the game's own
// corrections (waterfront/world.mjs prepareWorld). Run it again after a road change; the node
// spec waterfront/qa-ride/tour.spec-node.mjs fails while the stored tour misses a street.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { planTour, encodeSteps, drivableEdge } from '../../../waterfront/qa-ride/tour-plan.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tiles = path.join(root, 'public/tiles/sf');
const out = path.join(root, 'waterfront/qa-ride/tour.json');

/** The game's roads after its own corrections, and the districts. */
export async function gameRoads() {
  const { prepareWorld } = await import('../../../waterfront/world.mjs');
  const pack = readFileSync(path.join(tiles, 'world.colliders.bin'));
  const roads = JSON.parse(readFileSync(path.join(tiles, 'roads.json'), 'utf8'));
  const shore = JSON.parse(readFileSync(path.join(tiles, 'boundary.json'), 'utf8'));
  const districts = JSON.parse(readFileSync(path.join(tiles, 'districts.json'), 'utf8')).districts;
  return { roads: prepareWorld(new Uint8Array(pack), roads, shore).roads, districts };
}

/** A fingerprint of the drivable edges (ids and end nodes), so a stale tour is easy to see. */
export function roadsKey(roads) {
  const h = createHash('sha256');
  for (const e of roads.edges) if (drivableEdge(e)) h.update(e.id + ':' + e.a + ':' + e.b + ';');
  return h.digest('hex').slice(0, 16);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t0 = Date.now();
  const { roads, districts } = await gameRoads();
  const key = roadsKey(roads);
  if (process.argv.includes('--check')) {
    const stored = JSON.parse(readFileSync(out, 'utf8'));
    const fresh = stored.roadsKey === key;
    console.log(fresh ? 'tour.json matches the roads' : `tour.json is stale (stored ${stored.roadsKey}, roads ${key})`);
    process.exit(fresh ? 0 : 1);
  }
  const plan = planTour(roads, districts);
  const doc = {
    version: plan.version,
    roadsKey: key,
    about: 'QA ride tour over every drivable street (scripts/qa/waterfront/qa-ride-tour.mjs). Steps: "id" forward, "-id" reverse, "+id"/"~id" repeat forward/reverse, ">node" cut.',
    stats: { ...plan.stats, districts: undefined, missing: plan.stats.missing.length },
    districts: plan.districts.map((d, i) => ({ id: d.id, name: d.name, ...plan.stats.districts[i], id_: undefined, steps: encodeSteps(d.steps) })),
  };
  writeFileSync(out, JSON.stringify(doc) + '\n');
  const s = plan.stats;
  console.log(JSON.stringify({ file: path.relative(root, out), ms: Date.now() - t0, streets: s.streets, streetKm: +(s.streetM / 1000).toFixed(1),
    repeatKm: +(s.repeatM / 1000).toFixed(1), repeatShare: s.repeatShare, jumps: s.jumps, missing: s.missing.length, districts: plan.districts.length }));
}
