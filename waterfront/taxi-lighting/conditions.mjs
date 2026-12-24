// Lamp logic for the waterfront cab and the street fleet. Pure: no three.js, no DOM, no clock.
// The render side (index.js, fleet.js) turns these levels into emissive intensities and glows.

/** What each weather preset lights. Clear day: tail lamps off, the lenses show their daytime colour. */
export const WEATHER_LAMPS = Object.freeze({
  dusk: Object.freeze({ tail: 1.35, head: 1, sign: 1, glow: 1.3, spread: 1.2 }),
  fog: Object.freeze({ tail: 1, head: 1, sign: 1, glow: 1.15, spread: 1.55 }),
  // (the tail lamps of a car ahead are what the eye follows at night)
  night: Object.freeze({ tail: 1.7, head: 1.5, sign: 1, glow: 1.3, spread: 1.45 }),
  clear: Object.freeze({ tail: 0, head: 0.1, sign: 0.16, glow: 0.42, spread: 0.8 }),
});
export function weatherLamps(id) {
  return WEATHER_LAMPS[id] ?? WEATHER_LAMPS.dusk;
}

/**
 * The weather the lamps were last set for. vehicle.js forwards cab.setWeather here, and the
 * traffic fleet reads it each frame, so main.js needs no new call.
 */
export const lampWeather = { id: 'dusk', ...WEATHER_LAMPS.dusk };
export function setLampWeather(id) {
  Object.assign(lampWeather, weatherLamps(id), { id: WEATHER_LAMPS[id] ? id : 'dusk' });
  return lampWeather;
}

/** Incandescent filament time constants (s): a brake lamp lights in about 0.1 s and fades in about 0.3 s. */
export const RISE_S = 0.035;
export const FALL_S = 0.1;
export function filament(level, target, dt) {
  if (!(dt > 0)) return level;
  const tau = target > level ? RISE_S : FALL_S;
  return target + (level - target) * Math.exp(-dt / tau);
}

/** Rolling backwards faster than this lights the reverse lamps (the threshold vehicle.js used). */
export const REVERSE_SPEED = 0.12;
/** Below this speed a driver holds the car on the foot brake, so the stop lamps stay lit. */
export const HOLD_SPEED = 0.2;

/** Target levels (0..1) for the cab: tail, stop, reverse and the roof sign. */
export function cabTargets({ speed = 0, brake = false, weather = lampWeather, hired = false }) {
  const w = typeof weather === 'string' ? weatherLamps(weather) : weather;
  const reversing = speed < -REVERSE_SPEED;
  return {
    tail: w.tail,
    brake: brake || (!reversing && Math.abs(speed) < HOLD_SPEED) ? 1 : 0,
    reverse: reversing ? 1 : 0,
    sign: hired ? 0 : w.sign,
    head: w.head,
  };
}

/** Target levels for a moving street car (parked cars stay dark). */
export function fleetTargets({ speed = 0, braking = false, weather = lampWeather }) {
  const w = typeof weather === 'string' ? weatherLamps(weather) : weather;
  return {
    tail: w.tail,
    brake: braking || Math.abs(speed) < HOLD_SPEED ? 1 : 0,
    head: w.head,
  };
}

/** Emissive intensity for each lens, from the smoothed levels. The stop filament overrides the tail. */
export const CAB_EMISSIVE = Object.freeze({ tail: 0.42, brake: 2.6, chmsl: 2.4, reverse: 2.4 });
export const FLEET_EMISSIVE = Object.freeze({ tail: 0.32, brake: 2.2, head: 1.15 });
export function stopTail(tail, brake, tailIntensity, brakeIntensity) {
  const t = tail * tailIntensity;
  return t + (brakeIntensity - t) * brake;
}
