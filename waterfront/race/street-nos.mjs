// The NOS outside a race (owner, 2026-12-24: "if I press shift and I don't have any [NOS], it still goes"). Shift was a
// kickdown with no end to it there, and gas as well. Now it is the race's own meter (boost.mjs): one press, one bottle,
// one burst of two seconds; an empty meter gives nothing. The bottles fill again as the car drives. Pure: no DOM, no clock.
import { BOOST, createBoost, firing, gainBoost, stepBoost } from './boost.mjs';

/** Refill: a bottle in `bottleSeconds` of driving faster than `moving` m/s, and not during a burst. */
export const STREET_NOS = Object.freeze({ bottleSeconds: 9, moving: 6 });

/** A full rack: four bottles. More come over from a race. */
const RACK = BOOST.rack * BOOST.pip;
export const createStreetNos = () => createBoost(RACK);

/** One tick. `pressed`: the boost button is down; `stop`: the brake is. Returns { nos, phase (0: none, 1: the burst, 2: its first hard push), events }. */
export function stepStreetNos(before, pressed, speed, dt, stop = false) {
  const r = stepBoost(before, pressed, dt, { stop });
  const phase = r.thrust > BOOST.thrust ? 2 : r.thrust > 0 ? 1 : 0;
  const nos = !firing(r.boost) && Math.abs(speed) > STREET_NOS.moving && r.boost.units < RACK ? gainBoost(r.boost, Math.min(RACK - r.boost.units, BOOST.pip / STREET_NOS.bottleSeconds * dt), 'street') : r.boost;
  return { nos, phase, events: r.events };
}
