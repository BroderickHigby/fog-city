// The NOS outside a race, as waterfront/race/index.js runs it (its streetNos, a three.js file's
// function, mirrored here under a drift guard): the race's own meter (race/street-nos.mjs: one press,
// one bottle, a burst of two seconds; an empty meter gives nothing and the bottles flash red), filled
// again by driving, and the drift button at speed holding the race's drift (race/drift.mjs), which
// fills the meter too. The bottles a race leaves over are the player's on the street.
// Pure: no three.js, no DOM, no clock.
import { BOOST, createBoost, gainBoost, firing } from '../../waterfront/race/boost.mjs';
import { createDrift, stepDrift } from '../../waterfront/race/drift.mjs';
import { wallSinOf } from '../../waterfront/race/race-car.mjs';
import { PLAYER_TUNES, carClass } from '../../waterfront/race/tune.mjs';
import { createStreetNos, stepStreetNos } from '../../waterfront/race/street-nos.mjs';

/**
 * The street's NOS for the player's car. `step(input, car, { held, vehicle, dt })` once a car step,
 * `input` as driven by hand or null (a race tune, the assisted driver, the door): returns { nos (the
 * burst's phase for carLimits: 0, 1, 2), tune (while the car drifts: the race's held drift, or null) }.
 */
export function createStreetBoost() {
  // (race/index.js: `let street = createStreetNos(), streetOn = false, streetPhase = 0, empties = 0, streetDrift = createDrift();`)
  let street = createStreetNos(), streetOn = false, streetPhase = 0, empties = 0, streetDrift = createDrift();
  let events = [];
  /** (race/index.js dryPress: a press on an empty meter; the bottles flash red) */
  function dryPress() { empties++; events.push({ type: 'boost-empty' }); }

  /** `raceBoost` { units } and `clearRace()`: the race car's meter, whose bottles come over (race/index.js car3.boost). */
  function step(input, car, { held = false, vehicle = 'taxi', dt = 1 / 60, raceBoost = null, clearRace = () => {} } = {}) {
    streetOn = Boolean(input);
    if (!streetOn) {
      streetPhase = 0;
      if (firing(street)) street = { ...street, t: -1, reserve: 0, queued: false };
      if (streetDrift.phase !== 'off') streetDrift = createDrift();
      return { nos: 0, tune: null };
    }
    // (the bottles left over from a race are his)
    if (raceBoost && raceBoost.units > street.units && !firing(street)) street = { ...street, units: raceBoost.units };
    if (raceBoost && raceBoost.units > 0) clearRace();
    const braking = input.throttle < 0;
    const r = stepStreetNos(street, input.boost, Math.hypot(car.speed ?? 0, car.lateral ?? 0), dt, input.throttle < -.5 || (input.brake > .5 && !held));
    street = r.nos; streetPhase = r.phase;
    for (const e of r.events) {
      if (e.type === 'empty') dryPress();
      // (race/index.js boost hud: a burst fired from the street's meter)
      if (e.type === 'fire') events.push({ type: 'boost', street: true, fresh: Boolean(e.fresh) });
    }
    // The drift button at speed holds the race's drift (drift.mjs): the tail steps out and the front points along the road.
    const d = stepDrift(streetDrift, { held, steer: input.steer ?? 0, throttle: input.throttle ?? 0, brake: braking ? -input.throttle : 0, speed: car.speed ?? 0, car, wallSin: wallSinOf(car), reward: 'push' }, dt);
    streetDrift = d.drift;
    if (d.gain > 0 && street.units < BOOST.pip * BOOST.rack) street = gainBoost(street, d.gain, 'drift');
    if (!d.cmd) return { nos: streetPhase, tune: null };
    const tune = PLAYER_TUNES[carClass(vehicle)];
    const thrust = streetPhase === 2 ? BOOST.punch : streetPhase === 1 ? BOOST.thrust : 0;
    return { nos: streetPhase, tune: { ...tune, drift: d.cmd, thrust, drive: Math.max(tune.drive, thrust) } };
  }

  function takeEvents() { const out = events; events = []; return out; }

  return {
    step, takeEvents,
    /** Driving by hand with no race tune (race/index.js streetOn). */
    on: () => streetOn,
    /** The meter as race/index.js nos() reads it outside a race. */
    meter: () => ({ firing: firing(street), t: Math.max(0, street.t), fresh: street.fresh, bursts: street.bursts, empties, units: street.units }),
    drift: () => streetDrift,
    /** A new drive's meter: a full rack. */
    reset() { street = createStreetNos(); streetOn = false; streetPhase = 0; empties = 0; streetDrift = createDrift(); events = []; },
  };
}

export { createBoost };
