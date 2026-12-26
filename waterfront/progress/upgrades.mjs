// Progress S5: the taxi upgrades as race-tune parameters (pure). The race tunes themselves
// (waterfront/race/tune.mjs) are never edited: an upgrade makes a copy of the tune the race already
// drives with, and race-car.mjs reads two optional fields with defaults that change nothing:
//  - `boostCap` (units): the nitro meter's size; BOOST.max (100, four pips) without it;
//  - `driftGainScale`: a share on the nitro a drift pays; 1 without it.
// Better brakes raise `brake` so the stop from 100 km/h is about 5 % shorter (a stop is v^2 / 2a,
// so the limit grows by 1 / 0.95). The people caps of src/sim/race-driving.ts (path turn 22 m/s^2,
// 1.2 rad/s) are applied after the tune inside the sim, so no upgrade can pass them.
import { BOOST } from '../race/boost.mjs';

export const UPGRADE_EFFECT = Object.freeze({
  'nitro-tank': Object.freeze({ boostCap: BOOST.max + BOOST.pip }),
  'drift-refill': Object.freeze({ driftGainScale: 1.25 }),
  brakes: Object.freeze({ brakeScale: 1 / 0.95 }),
});

/**
 * The tune with the upgrades in `owned` (ids), or `tune` itself (the same object) with none, with no
 * tune, or when `stock` (a board run or the daily shift: the stock car).
 */
export function upgradedTune(tune, owned = [], { stock = false } = {}) {
  if (!tune || stock) return tune;
  const ids = owned.filter((id) => Object.hasOwn(UPGRADE_EFFECT, id));
  if (!ids.length) return tune;
  const out = { ...tune };
  if (ids.includes('nitro-tank')) out.boostCap = UPGRADE_EFFECT['nitro-tank'].boostCap;
  if (ids.includes('drift-refill')) out.driftGainScale = UPGRADE_EFFECT['drift-refill'].driftGainScale;
  if (ids.includes('brakes')) {
    out.brake = tune.brake * UPGRADE_EFFECT.brakes.brakeScale;
    if (tune.stop) out.stop = tune.stop * UPGRADE_EFFECT.brakes.brakeScale; // (the player's own full pedal)
  }
  return out;
}

/** Is this run a board run (the stock car)? `?board=1` in the address, or a daily shift that says so. */
export function isBoardRun(params, daily = globalThis.__fogCityDaily) {
  if (params?.get?.('board') === '1') return true;
  try { return Boolean(daily?.active?.()); } catch { return false; }
}
