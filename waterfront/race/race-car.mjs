// Race Dax, milestone M3: one race car's drift and boost, composed into the tune the sim drives
// with this tick (src/sim/race-driving.ts reads tune.thrust, kick, powerScale, lateralScale and
// drift). Pure: the game (index.js) and the feel harness (feel.mjs) both step it, so they drive the
// same car. No three.js, no DOM, no clock.
import { createDrift, stepDrift } from './drift.mjs';
import { BOOST, createBoost, stepBoost, gainBoost, firing } from './boost.mjs';

export function createRaceCar(units = 0) {
  return { drift: createDrift(), boost: createBoost(units), powerScale: 1 };
}

/** Sine of this tick's hardest wall hit against the car's speed (the drift ends over 20 degrees), or 0. */
export function wallSinOf(car) {
  const v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
  return car.sinceContact === 0 && v > 1 ? Math.min(1, (car.impactSpeed ?? 0) / v) : 0;
}

/**
 * One tick. `controls`: { drift (the drift button held), boost (the boost button down), steer,
 * throttle, brake } as the car drives them; `car` is the car before the step; `extraPower` a power
 * multiple from outside (the launch wheelspin). Returns { raceCar, tune (with this tick's thrust,
 * kick, power and lateral scale and drift), events } where events are the drift's and the boost's.
 */
export function stepRaceCar(rc, tune, controls, car, dt, extraPower = 1) {
  const d = stepDrift(rc.drift, { held: controls.drift, steer: controls.steer ?? 0, throttle: controls.throttle ?? 0,
    brake: controls.brake ?? 0, speed: car.speed ?? 0, car, wallSin: wallSinOf(car), reward: tune?.driftReward ?? 'kick', stunt: tune?.stunt ?? null }, dt);
  // (two optional tune fields, waterfront/progress/upgrades.mjs: the meter's size and a share on the
  // drift's nitro; a tune without them drives exactly as before)
  let boost = tune?.boostCap && rc.boost.cap !== tune.boostCap ? { ...rc.boost, cap: tune.boostCap } : rc.boost;
  boost = gainBoost(boost, tune?.driftGainScale ? d.gain * tune.driftGainScale : d.gain, 'drift');
  const b = stepBoost(boost, Boolean(controls.boost), dt, { stop: (controls.brake ?? 0) > .5, seconds: tune?.burst ?? BOOST.rivalSeconds });
  boost = b.boost;
  const powerScale = d.powerScale * extraPower;
  const next = { drift: d.drift, boost, powerScale };
  const composed = { ...tune, thrust: b.thrust, kick: d.kick, powerScale, lateralScale: b.lateralScale, drift: d.cmd };
  // Extra drive only while the pip burns. The sim still scales it by tyre load, honours the
  // brakes and coasts down through normal drag when the burst ends.
  if (b.thrust > 0 && tune?.drive != null) {
    const share = Math.min(1, Math.max(0, car.speed) / BOOST.fullDriveSpeed);
    composed.drive += (BOOST.punch - tune.drive) * share;
  }
  return { raceCar: next, tune: composed, events: [...d.events.map((e) => ({ ...e, from: 'drift' })), ...b.events.map((e) => ({ ...e, from: 'boost' }))] };
}

/** Stop any drift or burst (the tune switched off, a respawn). The meter keeps its units, the drift its totals. */
export function settleRaceCar(rc) {
  if (rc.drift.phase === 'off' && !firing(rc.boost)) return rc;
  const { total, best, count } = rc.drift;
  return { drift: { ...createDrift(), total, best, count }, boost: { ...rc.boost, t: -1, reserve: 0, queued: false, fresh: false }, powerScale: 1 };
}
