// The web game's moving traffic on a slice. The cars, their ways, their give-way rules and their
// places round the player are the game's own module (waterfront/traffic.mjs createTraffic, made as
// main.js makes it); signals, stop lines and stop signs are the game's intersections
// (waterfront/intersections.mjs). A slice carries what those two read beyond the car's own
// corridor (visionos/tools/export-slice.mjs sliceTraffic says what, and checks that the cars come
// out as the game's). Pure: no three.js, no DOM.
import { createTraffic } from '../../waterfront/traffic.mjs';
import { makeIntersections } from '../../waterfront/intersections.mjs';

/**
 * The traffic of a slice that carries a `traffic` record, on the slice's restored world and route:
 * { traffic (createTraffic's: vehicles, reset, nearby, update), intersections (controls, forRoute) }.
 * Null for a slice without the record.
 */
/** What main.js makes its traffic with: `createTraffic(world, route, roads, intersections, { ambientCars: 8 })`, eight cars kept round the player. */
export const TRAFFIC_OPTIONS = Object.freeze({ ambientCars: 8 });

export function restoreTraffic(slice, world, route) {
  const record = slice.traffic;
  if (!record) return null;
  // (the city's own street records in the city's order: the game picks streets in that order)
  const streets = { ...slice.roads, nodes: record.roads.nodes, edges: record.roads.edges };
  const intersections = makeIntersections(
    streets,
    { signals: record.signals },
    // (the corridor's junction records are the slice's own; the record adds those further out)
    { junctions: [...(slice.markings?.junctions ?? []), ...record.junctions] },
    { stopSigns: record.stopSigns.map((id) => ({ id })) },
  );
  const traffic = createTraffic(world, route, streets, intersections, TRAFFIC_OPTIONS);
  if (traffic.vehicles.length !== record.cars) throw Error(`the slice's streets give ${traffic.vehicles.length} traffic cars, its record says ${record.cars}`);
  return { traffic, intersections };
}
