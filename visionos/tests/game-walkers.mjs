// The game's own walkers of the side streets and the Ferry Building's market on its whole city, as
// main.js makes them (createNeighborhoodWalkers over its kerb stream, the forecourt's apron height
// and the page's café patio and bike-share layers' footprints), for a whole-city drive core's
// context (`people.walkers`) and for the tests that hold the core's walkers to them.
import { createNeighborhoodWalkers } from '../../waterfront/promenade/neighborhood-walks.mjs';
import { stoneTop } from '../../waterfront/streetcar/riders/index.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { gameFixtureLayers, mainStreetEdges } from '../tools/game-walkers.mjs';

/**
 * The page's patio and bike-share layers over the whole city (`loaded`: world.mjs loadWorld's),
 * the side streets' kerb `stream` and the route's kerbs (`routeSegments`), with main.js's sidewalk
 * and blocked. New layers each call.
 */
export async function gameLayers(loaded, { stream, routeSegments, knocks = null }) {
  const curbTop = stoneTop(routeSegments);
  // (main.js: `sidewalk: (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z), blocked: (x, z, r) => circleBlocked(world, x, z, r)`)
  return gameFixtureLayers(loaded, { stream, routeSegments, sidewalk: (x, z) => curbTop(x, z) ?? stream.stoneTop(x, z), blocked: (x, z, r) => circleBlocked(loaded.world, x, z, r), knocks });
}

/**
 * The game's walkers made as the drive core makes its own (core/walkers.mjs createStreetWalkers's
 * shape: step(car, dt), nearby, frame(position), reset, people), for a whole-city context's
 * `people.walkers`: they walk the stream the core hands them, which must be the one given here.
 */
export async function gameWalkers(loaded, { stream, routeSegments }) {
  // (main.js hands the patio layer its `knocks`, which the layer asks whether a knocked thing still
  // moves, how many strikes and resets it has seen and whether a piece of it is loose; here the
  // drive's own, as the core hands them over: `parts.moving`, `parts.changes`, `parts.knocked`; and the layer adds its source of the
  // knockables, which the core's knocks take as `patios.near`)
  let moving = () => false, changes = () => 0, knocked = () => false, source = null;
  const knocks = { add(s) { source = s; }, moving: () => moving(), changes: () => changes(), knocked: (key) => knocked(key), pose: () => undefined };
  const { bikeShare, patio } = await gameLayers(loaded, { stream, routeSegments, knocks });
  return (parts) => {
    if (parts.stream !== stream) throw Error('the game\'s walkers are given the stream their layers were made with');
    moving = parts.moving ?? (() => false);
    changes = parts.changes ?? (() => 0);
    knocked = parts.knocked ?? (() => false);
    // (main.js: `main: ... new Set(roads.edges.filter(e => MAIN_STREETS.has(e.name)).map(e => e.id))`, more walkers on a main street)
    const walkers = createNeighborhoodWalkers(stream, loaded.world, { apronHeight: parts.apronHeight, fixtures: () => [...(bikeShare?.footprints() ?? []), ...(patio?.footprints() ?? [])], main: mainStreetEdges(loaded.roads) });
    let people = [];
    return {
      step(car, dt) { people = walkers.step(car, car, null, dt); return people; },
      get people() { return people; },
      nearby: (point) => walkers.nearby(point),
      frame(position) { bikeShare.update(position); patio.update(position); },
      reset() { walkers.reset(); people = []; },
      // (the patio layer's own source of the knockables: its placed sets, as the core's patios offer theirs)
      patios: { near: (point, reach) => (source ? source.near(point, reach) : []) },
      bikeShare, patio, walkers,
    };
  };
}
