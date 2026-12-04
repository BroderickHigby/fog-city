// Kerb cars the player can use (kerb-cars): a planned kerb car (plan.mjs planKerb) as a vehicle
// the walker can drive or jump onto. Pure helpers, no three.js or DOM.
//   kerbCar(c)   the car as { key, id, x, y, z, heading, state, modelId, model, color, body }, made once per car;
//   KERB_REACH_M how far kerbCarsNear() (index.js) may be asked to look.
// The kit car's nose is +z turned by `angle` about y; the game's heading is a compass bearing
// (clockwise from north, north is -z), so heading = pi - angle.
import { streetVehicles } from '../street-vehicles.mjs';

/** Kit body type -> fleet model id (the model real-cars.js draws and the one the player drives). */
export const REAL_CAR_MODELS = Object.freeze({
  sedan: 'sedan', hatch: 'compact-hatch', suv: 'utility-suv', pickup: 'short-pickup', van: 'cargo-van', wagon: 'surf-wagon',
});
/** The farthest kerbCarsNear() looks (m): the lookup stays a few grid cells. */
export const KERB_REACH_M = 30;

const models = new Map(streetVehicles.map((m) => [m.id, m]));
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The compass heading of a kit car turned by `angle`. */
export const kerbHeading = (angle) => turn(Math.PI - angle);

/**
 * A planned kerb car as a usable vehicle, or null when no fleet model matches its type.
 * `body` is the walker's vehicle body (waterfront/on-foot.js: a box with a top to stand on).
 * The result is kept on the car, so a car asked for every frame is made once.
 */
export function kerbCar(c) {
  if (c.use !== undefined) return c.use;
  const modelId = REAL_CAR_MODELS[c.type], model = models.get(modelId);
  if (!model) return (c.use = null);
  const heading = kerbHeading(c.angle), key = 'kerb:' + c.id;
  const d = model.dimensions;
  c.use = {
    key, id: key, planId: c.id, x: c.x, y: c.y, z: c.z, heading, modelId, model, color: c.color,
    // (the shape main.js reads a parked car by: bodyDistance, the door ring)
    state: { x: c.x, y: c.y, z: c.z, heading },
    body: { key, x: c.x, z: c.z, y: c.y, kind: modelId, height: d.bodyHeight, box: { heading, hl: c.half, hw: d.halfWidth } },
  };
  return c.use;
}

/** The taken set as the plan's filter: the cars still at the kerb. */
export function withoutTaken(cars, taken) {
  return taken.size ? cars.filter((c) => !taken.has(c.id)) : cars;
}
