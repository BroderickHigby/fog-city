// The streets that a start outside the start area (./start-area.mjs) reads beside the start pack before its first picture: those of
// its own race, and what stands round its first corner. The build writes them as one street pack and one file of records for each
// such start (../build.mjs). The rest of the city comes after the first picture, as at the other starts.
import { buildCourse } from '../race/courses.mjs';
import { openingDef } from '../race/opening-race.mjs';
import { OPENING_STARTS } from '../sticky/opening-starts.mjs';
import { inStartPack } from './start-area.mjs';

/** Every street this near to the course is there (m): the photo of a start waits for the houses within 450 m (../city.js). */
export const BESIDE_M = 500;
/**
 * And every street this near to the start itself (m). A part of the city (a park, a district) whose middle is within 1,000 m of such a start is built
 * with it (../air-perf/start-queue.js HERE_M), and reads the houses and the ground where it stands: up to 500 m further off.
 */
export const ROUND_M = 1500;

/** start -> own(ix, iz): is this 500 m tile one of its race's that the start pack does not have? roads: the street graph (../world.mjs prepareWorld). */
export function streetsOfStarts(roads) {
  const streets = new Map();
  for (const [id, { ownStreets }] of Object.entries(OPENING_STARTS)) {
    if (!ownStreets) continue;
    const { route, start, finish } = buildCourse(roads, openingDef(id)), tiles = new Set();
    const tile = (v) => Math.floor(v / 500), off = (v, i) => Math.max(0, i * 500 - v, v - (i + 1) * 500);
    const take = ({ x, z }, m) => {
      for (let ix = tile(x - m); ix <= tile(x + m); ix++) for (let iz = tile(z - m); iz <= tile(z + m); iz++)
        if (Math.hypot(off(x, ix), off(z, iz)) <= m && !inStartPack(ix, iz)) tiles.add(ix + '_' + iz);
    };
    for (let s = Math.max(0, start - 200); s <= Math.min(route.length, finish + 200); s += 20) take(route.at(s), BESIDE_M);
    take(route.at(start), ROUND_M);
    streets.set(id, (ix, iz) => tiles.has(ix + '_' + iz));
  }
  return streets;
}
