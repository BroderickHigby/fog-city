// Parked cars on Steiner Street at Postcard Row (postcard pass, 2026-11-30). The game's own parked-car records
// (waterfront/parked.mjs): same models, paint, mass and parking brake, drawn by parked-view.js and bumped like any
// other parked car. The slots are in steiner-plan.mjs. main.js adds them to parked.cars before the view is built.
import { streetVehicles as specs, sportsVehicles, vehicleCircles } from '../street-vehicles.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { propsNear } from '../../src/sim/props.ts';
import { parkedModel } from '../sports-cars.mjs';
import { parkingSlots, slotPose } from './steiner-plan.mjs';

/** Parked-car records for Steiner Street; a slot blocked by a collider or a street prop is left empty. */
export function steinerParkedCars(world) {
  const cars = [];
  for (const slot of parkingSlots()) {
    const model = parkedModel(slot.seed, specs, sportsVehicles);
    const { x, z, heading } = slotPose(slot, model.totalWidthM);
    const y = meshGroundHeight(world, x, z), state = makeCar(x, z, heading, y);
    const v = { id: slot.id, model, mass: model.mass, home: state, state, seed: slot.seed, awake: false };
    const blocked = vehicleCircles(v).some((c) => circleBlockedBand(world, c.x, c.z, c.r + 0.12, y + 0.3, y + 1.5)
      || propsNear(world, c.x, c.z, c.r + 0.6).some((o) => Math.hypot(o.x - c.x, o.z - c.z) < c.r + o.r + 0.1));
    if (!blocked) cars.push(v);
  }
  return cars;
}
