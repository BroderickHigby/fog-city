// The post-race ride uses the city's directed street graph and the usual fare
// checks. The central MLK block lies inside the park, east of Crossover Drive.
import { createCityDispatch } from './city-dispatch.mjs';
import { startFare } from './journey.mjs';

const park = { x: -7640, z: 3220, edge: 'c11991000' };
// The shortest path via 8th Ave would drive down the car-free JFK Promenade.
// https://www.sfrecpark.org/1618/Getting-to-Golden-Gate-Park-by-Car
const avoidPromenade = edge => edge.name === 'John F Kennedy Dr';

export function makeMarinaFare({ roads, world, parked, kerb, dispatch = createCityDispatch(roads, world, parked, kerb),
  car, viewer = car, sequence, canLoad, manual = true }) {
  const { route, start, stop } = dispatch.routeTo(car, park, avoidPromenade);
  if (!route || route.street(start).name !== 'Marina Blvd' || route.street(stop.s).id !== park.edge) return null;
  const origin = route.nearest(car.x, car.z);
  if (origin.dist > route.street(start).width / 2 + 1 || Math.cos(car.heading - route.at(start).heading) <= 0) return null;

  const loading = dispatch.loadingAt(route, viewer, canLoad, manual);
  const available = p => {
    const street = route.street(p.s);
    const pickup = street.name === 'Marina Blvd' && p.s - start >= 100 && p.s - start <= 140;
    // The route planner checks the travel lane up to the waypoint.
    const drop = street.id === park.edge && p.s <= stop.s;
    return (pickup || drop) && loading(p);
  };
  const fare = startFare(route, start, available, null, manual, sequence, stop.s, true);
  if (!fare || route.street(fare.drop.s).id !== park.edge) return null;
  // Allow an exploratory city pace (8 m/s) on this long ride. In traffic
  // the ordinary dispatch clock can run out before the park entrance.
  fare.allowance = Math.max(fare.allowance, Math.ceil((fare.drop.s - fare.pickup.s) / 8));
  fare.parkRide = true;
  fare.pickup.label = 'Marina Boulevard';
  fare.drop.label = 'Golden Gate Park · Martin Luther King Jr Drive';
  return { route, fare };
}
