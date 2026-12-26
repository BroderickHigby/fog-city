// The cars waiting on Lombard Street west of Hyde to drive down the bends (the queue of every photograph), and
// one car on the Montclair Terrace mouth. The game's own parked-car records (waterfront/parked.mjs): same models,
// paint, mass and parking brake, drawn by parked-view.js. main.js adds them to parked.cars before the view is built.
import { streetVehicles as specs, sportsVehicles, vehicleCircles } from '../street-vehicles.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { parkedModel } from '../sports-cars.mjs';
import { fromUV, headingOf, MONTCLAIR } from './site.mjs';

/** Where they stand: [u, v, du, dv] (street frame). The queue is in the eastbound lane, nose to tail. */
export const QUEUE_SLOTS = Object.freeze([
  [-13.2, -1.9, 1, 0], [-19.6, -1.95, 1, 0], [-26.3, -1.85, 1, 0], [-32.5, -2.0, 1, 0], [-39.4, -1.9, 1, 0], [-46.0, -1.95, 1, 0],
  [MONTCLAIR.gap[0] + 2.2, MONTCLAIR.v - 1.6, 0.25, 1],
]);

export function lombardQueueCars(world) {
  const cars = [];
  QUEUE_SLOTS.forEach(([u, v, du, dv], i) => {
    const seed = Math.imul(i + 11, 2654435761) >>> 0, model = parkedModel(seed | 0x10000, specs, sportsVehicles);
    const [x, z] = fromUV(u, v), heading = headingOf(du, dv);
    const y = meshGroundHeight(world, x, z), state = makeCar(x, z, heading, y);
    const car = { id: 'lombard-queue:' + i, model, mass: model.mass, home: state, state, seed, awake: false, standing: true };
    if (!vehicleCircles(car).some((c) => circleBlockedBand(world, c.x, c.z, c.r + 0.1, y + 0.3, y + 1.5))) cars.push(car);
  });
  return cars;
}
