// A won car in the street (the garage's "Park it by your taxi"): the record the game keeps for it and
// the spot it is set down at. Pure: main.js draws the car and makes it drivable (setDownCar).

/** The id of a won car's street record, and the key of its own driven view. */
export const wonCarId = (item) => 'parked:won:' + item.id;

/**
 * The street record of a won car: a stray (main.js), a car that came after the start, drawn by its own
 * driven view under `viewKey` and driven with F or E beside it.
 *
 * Not `rideRecord` (sports-cars.mjs): that record starts `taken` (the player is in it at the start),
 * and a taken car has no picture, no body to hit and no door prompt. And not a car of the parked fleet:
 * the parked view draws the cars of the start only.
 */
export function wonCarRecord(item, model, state) {
  const id = wonCarId(item);
  return { id, model, mass: model.mass, state, home: state, seed: 0, paint: item.paint, awake: false, stray: true, viewKey: id };
}

/**
 * The spots by the taxi, in the order tried, in meters from the taxi's center along its length (ahead is
 * positive): one car behind (as ?cab=<sports car> puts the taxi 8 m behind the car), one car ahead, then
 * one car further each way.
 */
export const WON_CAR_SPOTS = Object.freeze([
  Object.freeze({ where: 'behind', along: -8 }),
  Object.freeze({ where: 'ahead', along: 8 }),
  Object.freeze({ where: 'behind', along: -14 }),
  Object.freeze({ where: 'ahead', along: 14 }),
]);

/**
 * The plan for "Park it by your taxi": { record, where } with the record to set down and 'behind' or
 * 'ahead', or null (the street has no model for the car, or no spot by the taxi has room).
 *
 * `models`: the street's vehicle models. `taxi`: the taxi's state (a compass heading: 0 is north, -z).
 * `place(x, z, heading)`: the car state there, on the ground. `blocked(model, state)`: true where the car
 * would stand in a wall or in something solid.
 */
export function planWonCar(item, models, taxi, place, blocked = () => false) {
  const model = models.find((m) => m.id === item.model);
  if (!model) return null;
  const s = Math.sin(taxi.heading), c = Math.cos(taxi.heading);
  for (const { where, along } of WON_CAR_SPOTS) {
    const state = place(taxi.x + s * along, taxi.z - c * along, taxi.heading);
    if (!blocked(model, state)) return { record: wonCarRecord(item, model, state), where };
  }
  return null;
}

/**
 * Set a planned car down only if its spot is still free when its view is ready: true when `show(view)`
 * ran, false when the car is in use or the spot is taken.
 *
 * The plan (planWonCar) is made before the view loads. The load can take a while, and the garage can be
 * closed meanwhile, so the player can drive the taxi (or another car) into the spot. So the spot is
 * checked again after the load, with the same `blocked(model, state)` the plan used.
 *
 * `load()`: the car's view (it may throw; the caller handles that). `inUse()`: true while the player is
 * in the car or walks to its door. `show(view)`: draw the car there and make it a stray.
 */
export async function setDownWhenFree(record, { load, inUse, blocked, show }) {
  if (inUse()) return false;
  const view = await load();
  if (inUse() || blocked(record.model, record.state)) return false;
  show(view);
  return true;
}

/**
 * "Park it by your taxi", one placement at a time: `park(item)` gives 'behind' or 'ahead' when the car is
 * set down, 'driving' when the player is in it, false with no room. Only one won car is out at a time:
 * the one that is out goes back first, and comes out again if the new one finds no room.
 *
 * A placement waits for the car's view to load (setDown is async). A second placement that starts during
 * that wait (park, close the garage, open it, park another car) waits for the first to end, so it takes
 * back the car the first one set down: two won cars never stay out.
 *
 * `plan(item)`: { record, where } or null (planWonCar). `setDown(record)`: true when the car is in the
 * street. `pickUp(id)`: true when the car was in the street and is taken away. `inCar(id)`: true while
 * the player is in that car.
 */
export function createWonCarParking({ plan, setDown, pickUp, inCar }) {
  let out = null; // the record of the won car that is out
  let last = Promise.resolve();
  async function place(item) {
    if (inCar?.(wonCarId(item))) return 'driving';
    const before = out, wasOut = Boolean(before && pickUp?.(before.id));
    const p = await plan(item);
    if (!p || !(await setDown(p.record))) {
      if (wasOut) await setDown(before);
      return false;
    }
    out = p.record;
    return p.where;
  }
  return {
    park(item) {
      const run = last.then(() => place(item));
      last = run.then(() => {}, () => {});
      return run;
    },
    out: () => out,
  };
}
