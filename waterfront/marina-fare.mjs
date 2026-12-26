// The first fare after the opening race: from Marina Blvd through the Presidio to Fort Point under the
// Golden Gate Bridge (owner, 2026-12-24: "Drive through the waterfront and Marina to the Presidio", one
// ten-minute loop from the Ferry Building). The ride goes through the Marina Gate onto Mason St past
// Crissy Field (presidio/mason.mjs, the NPS-corrected line) and on along Marine Dr, the road the Presidio
// chase uses (race/chase-course.mjs). It uses the city's directed street graph and the usual fare checks.
// Before 2026-12-24 this ride went to Golden Gate Park (8.8 km, more than ten minutes on its own).
import { createCityDispatch } from './city-dispatch.mjs';
import { startFare } from './journey.mjs';

/** The drop: Marine Dr short of the Fort Point gate (node n51483000), in the Presidio. */
export const PRESIDIO_DROP = Object.freeze({ x: -7230, z: -1640, street: 'Marine Dr', label: 'Fort Point · Golden Gate Bridge', short: 'Fort Point' });
/** The countdown: the dispatch clock, but never less than this pace (m/s) from pickup to drop. */
// (9 m/s: the novice bot, 13 m/s top speed with the Marina's lights and the Presidio bends, gets there in time;
// the average bot has about 2.5 minutes to spare)
export const PRESIDIO_PACE = 9;

export function makeMarinaFare({ roads, world, parked, kerb, dispatch = createCityDispatch(roads, world, parked, kerb),
  car, viewer = car, sequence, canLoad, manual = true }) {
  const { route, start, stop } = dispatch.routeTo(car, PRESIDIO_DROP);
  if (!route || route.street(start).name !== 'Marina Blvd' || route.street(stop.s).name !== PRESIDIO_DROP.street) return null;
  const origin = route.nearest(car.x, car.z);
  if (origin.dist > route.street(start).width / 2 + 1 || Math.cos(car.heading - route.at(start).heading) <= 0) return null;

  const loading = dispatch.loadingAt(route, viewer, canLoad, manual);
  const dropFrom = stop.s - 160;
  const available = p => {
    const street = route.street(p.s);
    const pickup = street.name === 'Marina Blvd' && p.s - start >= 100 && p.s - start <= 140;
    // The route planner checks the travel lane up to the waypoint.
    const drop = street.name === PRESIDIO_DROP.street && p.s >= dropFrom && p.s <= stop.s;
    return (pickup || drop) && loading(p);
  };
  const fare = startFare(route, start, available, null, manual, sequence, stop.s, true);
  if (!fare || route.street(fare.drop.s).name !== PRESIDIO_DROP.street) return null;
  fare.allowance = Math.max(fare.allowance, Math.ceil((fare.drop.s - fare.pickup.s) / PRESIDIO_PACE));
  fare.parkRide = true;
  fare.pickup.label = 'Marina Boulevard';
  fare.drop.label = PRESIDIO_DROP.label;
  return { route, fare };
}
