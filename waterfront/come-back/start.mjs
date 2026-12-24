// Where a page that goes on starts (./keep.mjs): the player's car where it stood and, when they drove another car
// than the taxi, that car with the taxi on the nearest free lane behind it. Pure: the world is passed in.
import { makeCar } from '../../src/sim/car.ts';
import { recoveryPose } from '../recovery.mjs';
import { rideRecord } from '../sports-cars.mjs';
import { sportsVehicles, streetModel } from '../street-vehicles.mjs';

const carAt = (p) => makeCar(p.x, p.z, p.heading, p.y);

/** { car, ride }: the taxi, and the record of the other car they drove or null (main.js then starts as with ?cab=). */
export function comeBackStart(kept, { roads, world, ground }) {
  const lane = kept.lane ? recoveryPose(kept, roads, world, ground, () => []) : null;
  const here = carAt(lane ?? kept);
  const model = kept.ride && (sportsVehicles.find((m) => m.id === kept.ride.id) ?? streetModel(kept.ride.id));
  // (a car that a later version no longer has: the taxi stands there instead)
  if (!model) return { car: here, ride: null };
  const ride = { ...rideRecord(model, here), tint: kept.ride.tint, ...(kept.ride.paint === null ? {} : { paint: kept.ride.paint }) };
  const back = { x: here.x - Math.sin(here.heading) * 8, z: here.z + Math.cos(here.heading) * 8 };
  const taxi = recoveryPose(back, roads, world, ground, () => [{ x: here.x, z: here.z, r: model.dimensions.halfLength + 2 }]);
  return { car: carAt(taxi ?? { ...back, heading: here.heading, y: ground(back.x, back.z) }), ride };
}
