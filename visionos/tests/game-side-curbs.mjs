// The game's stream of side-street kerbs on the whole city, for a whole-city drive core's context.
import { createNeighborhoodCurbs } from '../../waterfront/neighborhood-curbs.mjs';
import { curbRoads } from '../../waterfront/presidio-frontages/site.mjs';

/**
 * The game's stream of side-street kerbs on the whole city (waterfront/roadside.js createCurbView:
 * neighborhood-curbs.mjs over presidio-frontages' curbRoads and the corrected markings), for a drive
 * core's context (`sideCurbs`). A new stream each call. `loaded`: waterfront/world.mjs loadWorld's.
 */
export async function gameSideCurbs(loaded) {
  const { world, roads, route } = loaded;
  return createNeighborhoodCurbs(curbRoads(roads), world, { route, markings: await loaded.streetJson('street-markings.json') });
}
