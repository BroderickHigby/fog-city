// The physics evaluation's test car: the game's own per-car step (race/car-step.mjs, src/sim/car.ts,
// the springs, the collision jolt) in the order main.js runs it, at the game's fixed 60 Hz. No browser.
import { CAR, makeCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { carLimits, stepCarBody } from '../race/car-step.mjs';
import { PLAYER_TUNES } from '../race/tune.mjs';
import { DAX_DRIVE } from '../race/rival-driver.mjs';
import { restingSuspension, wheelSupports } from '../suspension.mjs';
import { collisionJolt } from '../contact-effects/jolt.mjs';

export { CAR, DT, makeCar, buildWorld };
export const HZ = 60, G = 9.81, MPH = 2.23694, FT = 3.28084;
export const mph = (v) => v / MPH;
const ROAD = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: ['pavement', 'pavement', 'pavement', 'pavement'] });
export const flatWorld = buildWorld([{ tileId: 'flat', buildings: [], ground: null }]);

/** The cars of the game: the taxi in free driving, the player's race car, and a race rival. */
export const SETUPS = Object.freeze({
  street: { tune: null, player: true },
  race: { tune: PLAYER_TUNES.taxi, player: true },
  rival: { tune: DAX_DRIVE.tune, player: false },
});

/** The velocity of a car over the ground (m/s). */
export function velocity(c) {
  const s = Math.sin(c.heading), k = Math.cos(c.heading);
  return { x: s * c.speed + k * c.lateral, z: -k * c.speed + s * c.lateral };
}
export const speedOf = (c) => Math.hypot(c.speed, c.lateral);
export const startAt = (speed, extra = {}) => ({ ...makeCar(0, 0, 0), speed, ...extra });

export function createRig({ setup = 'street', world = flatWorld, tireHeight = () => 0, car = startAt(0), knocks = null, wetness = 0, tune: extra = null, nos = 0 } = {}) {
  const { tune, player } = SETUPS[setup];
  let c = car, suspension = restingSuspension(wheelSupports(c, tireHeight));
  return {
    get car() { return c; },
    get suspension() { return suspension; },
    set suspension(s) { suspension = s; },
    /** Put on the road again (main.js recoverCab). */
    reset(at) { c = at; suspension = restingSuspension(wheelSupports(c, tireHeight)); },
    step({ throttle = 0, steer = 0, brake = 0, handbrake = false, kickdown = false } = {}, { obstacles = [], contacts = [], wrecked = false, after = null } = {}) {
      const before = c;
      const limits = carLimits(c, suspension, ROAD.wheels, wetness, { manual: player, nos: Number(nos), handbrake, kickdown, tune: tune && extra ? { ...tune, ...extra } : tune });
      const next = stepCarBody({ world, car: c, input: { throttle, steer, brake, actions: 0 }, obstacles, contacts, suspension, limits, roadFeel: ROAD, tireHeight, dt: DT, player, wrecked });
      suspension = next.suspension;
      c = knocks ? knocks.step(next.car, DT) : next.car;
      after?.({ before, advanced: next.advanced, contacts, suspension }); // (main.js: wrecks.step)
      suspension = collisionJolt(suspension, before, next.advanced, contacts, DT);
      return c;
    },
  };
}

/** A street whose height depends only on the way north: height(z), sampled every `cell` m. */
export function profileWorld(height, { from = -400, to = 60, cell = 1 } = {}) {
  const nz = Math.round((to - from) / cell) + 1, nx = Math.round(40 / cell) + 1, heights = [];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) heights.push(height(from + iz * cell));
  return buildWorld([{ tileId: 'profile', buildings: [], ground: { x0: -20, z0: from, cellSizeM: cell, nx, nz, heights } }]);
}
/** A throttle or brake that holds speed v. */
export const hold = (v, now) => (now < v ? { throttle: Math.min(1, .15 + 2 * (v - now)) } : { throttle: 0 });
export const round = (x, n = 2) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10 ** n) / 10 ** n : x ?? null);
