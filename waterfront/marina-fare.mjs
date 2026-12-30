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
/** The calm ride's pickup (owner, 2026-12-30: "I have them pick someone up at Crissy field and drop them off in the presidio as a chill
 * game"): Mason St at Crissy Field (the Crissy Field node, n51233000, the time trial's stop), with this much room each way (m). */
export const CRISSY_PICKUP = Object.freeze({ x: -5338, z: -863.4, street: 'Mason St', label: 'Crissy Field', within: 150 });

/** `at`: 'marina' (the old loop's pickup on Marina Blvd, 100 to 140 m on) or 'crissy' (Mason St at Crissy Field, CRISSY_PICKUP). */
export function makeMarinaFare({ roads, world, parked, kerb, dispatch = createCityDispatch(roads, world, parked, kerb),
  car, viewer = car, sequence, canLoad, manual = true, at = 'marina' }) {
  const { route, start, stop } = dispatch.routeTo(car, PRESIDIO_DROP);
  if (!route || route.street(start).name !== 'Marina Blvd' || route.street(stop.s).name !== PRESIDIO_DROP.street) return null;
  const origin = route.nearest(car.x, car.z);
  if (origin.dist > route.street(start).width / 2 + 1 || Math.cos(car.heading - route.at(start).heading) <= 0) return null;

  const loading = dispatch.loadingAt(route, viewer, canLoad, manual);
  const dropFrom = stop.s - 160;
  const crissy = at === 'crissy' ? route.nearest(CRISSY_PICKUP.x, CRISSY_PICKUP.z) : null;
  if (crissy && (crissy.dist > CRISSY_PICKUP.within || route.street(crissy.s).name !== CRISSY_PICKUP.street)) return null;
  const available = p => {
    const street = route.street(p.s);
    const pickup = crissy ? street.name === CRISSY_PICKUP.street && Math.abs(p.s - crissy.s) <= CRISSY_PICKUP.within
      : street.name === 'Marina Blvd' && p.s - start >= 100 && p.s - start <= 140;
    // The route planner checks the travel lane up to the waypoint.
    const drop = street.name === PRESIDIO_DROP.street && p.s >= dropFrom && p.s <= stop.s;
    return (pickup || drop) && loading(p);
  };
  // (startFare looks for the pickup about 126 m on from where it is asked: from Crissy Field itself for the calm ride)
  const fare = startFare(route, crissy ? crissy.s - 126 : start, available, null, manual, sequence, stop.s, true);
  if (!fare || route.street(fare.drop.s).name !== PRESIDIO_DROP.street) return null;
  fare.allowance = Math.max(fare.allowance, Math.ceil((fare.drop.s - fare.pickup.s) / PRESIDIO_PACE));
  fare.parkRide = true;
  fare.pickup.label = crissy ? CRISSY_PICKUP.label : 'Marina Boulevard';
  if (crissy) fare.calm = true; // (the calm ride: sticky/pickup-card.mjs says who, where and how to stop)
  fare.drop.label = PRESIDIO_DROP.label;
  return { route, fare };
}
