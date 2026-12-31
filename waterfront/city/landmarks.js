// Which landmarks the waterfront drive places, in load order. content/landmarks.json is the
// game's placement list (real positions and headings). Every entry is placed, nearest the
// spawn first: fly mode and the city-wide drive reach the whole city, so a corridor filter
// would drop the park and western landmarks (the de Young, the Academy) from the scene.
import { parseLandmarks } from '../../src/render/landmarks.ts';
import { toLocal } from '../../src/geo/project.ts';
import { ADOBE_MISSION_RECORD } from './dolores-basilica.mjs';

/**
 * Rough drive line (local metres), sampled from waterfront/route.mjs: Ferry plaza, the
 * Embarcadero, the Wharf, Fort Mason, the Marina, then on toward Crissy Field.
 */
export const ROUTE_HINT = Object.freeze([
  [100, 169], [-70, -49], [-268, -323], [-573, -755], [-1293, -1380], [-1858, -1109],
  [-3350, -905], [-3882, -1215], [-4576, -1097], [-5600, -1100],
]);
/** Tall enough to read on the skyline from the whole route. */
export const SKYLINE_LANDMARKS = new Set(['golden-gate-bridge', 'bay-bridge-west', 'sutro-tower', '415-mission', '600-montgomery']);
/**
 * Light versions of the landmarks with the largest files: some 100 kB on the line, in the same place. At a start they stand there
 * until the full models are in (first-landmarks.js). Four of them, with at most 1,200 triangles, also replace the full models past
 * 700 to 900 m (../city-hall/, ../coit-park/, ../ggp-concourse/, ../pier39-garage/). The Academy's has 3,600 and is made from its
 * model by scripts/assets/light-landmarks.mjs. (Oracle Park's is a stand-in for the whole ballpark, so it is not here.)
 */
export const LIGHT_LANDMARKS = Object.freeze({
  'city-hall': 'models/city-hall_far.glb', 'coit-tower': 'models/coit-telegraph-hill_far.glb',
  'de-young': 'models/de-young_far.glb', 'pier39-garage': 'models/pier39-garage_far.glb',
  'california-academy-of-sciences': 'models/academy-of-sciences_far.glb',
});
/** The old route corridor width (kept for callers; splitLandmarks no longer filters by it). */
export const ROUTE_LANDMARK_M = 2600;
/** Landmarks this close to the spawn load before the city reports ready. */
export const SPAWN_LANDMARK_M = 700;

function segmentDistance(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz;
  const t = len > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len)) : 0;
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

export function routeDistance(x, z, route = ROUTE_HINT) {
  let best = Infinity;
  for (let i = 1; i < route.length; i++) best = Math.min(best, segmentDistance(x, z, route[i - 1], route[i]));
  return best;
}

/** { spawn, rest }: every landmarks.json entry, those near the spawn first, then the others, nearest first. */
export function splitLandmarks(doc, spawn) {
  const picked = parseLandmarks(doc).entries.map((entry) => {
    const { x, z } = toLocal(entry.lat, entry.lon);
    if (entry.id === 'coit-tower') entry = { ...entry, model:'models/coit-telegraph-hill.glb' };
    const conservatory = entry.id === 'conservatory-of-flowers';
    // The narrow 2010 LiDAR extrusion on the south lawn is a date palm in the
    // park photograph. The replacement uses the mapped palm at this position.
    if (conservatory) entry = { ...entry, model:'models/conservatory-valley.glb',
      replacesBuildingIds:[...entry.replacesBuildingIds, '201006.0169595', '201006.0008407', '201006.0019437',
        '201006.0157915', '201006.0165372', '201006.0166878', '201006.0168654'] };
    // The adobe mission beside the basilica is drawn with it (dolores-basilica.mjs).
    if (entry.id === 'mission-dolores') entry = { ...entry, replacesBuildingIds: [...entry.replacesBuildingIds, ADOBE_MISSION_RECORD] };
    return { entry, x, z, d: Math.hypot(x - spawn.x, z - spawn.z) };
  }).sort((a, b) => a.d - b.d || a.entry.id.localeCompare(b.entry.id));
  return {
    spawn: picked.filter((l) => l.d <= SPAWN_LANDMARK_M),
    rest: picked.filter((l) => l.d > SPAWN_LANDMARK_M),
  };
}

/** Remove a batch from the pending list before any async terrain or model work. */
export function takeNearbyLandmarks(pending, x, z) {
  const batch = [];
  for (let i = pending.length - 1; i >= 0; i--) {
    const site = pending[i];
    if (SKYLINE_LANDMARKS.has(site.entry.id) || Math.hypot(site.x - x, site.z - z) <= 1700) {
      batch.push(site);
      pending.splice(i, 1);
    }
  }
  return batch.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
}
