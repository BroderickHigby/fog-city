// Race Dax, milestone M2: the race tune per car (race plan 2.4 and the targets of section 4).
// src/sim/race-driving.ts reads one of these from tireContact.race; car-step.mjs fills it in race
// states only. Outside a race the taxi drives as today (no `race` field: today's code path).
//
// The owner's switch (race plan 4.8): ?tune=today | race | hot. `today` drives today's handling
// everywhere, also in a race; `race` drives the race tune everywhere (also outside a race);
// `hot` is a sharper tune to compare against. Without ?tune the race tune runs in race states only.

/** One tune: see the fields of RaceTune in src/sim/race-driving.ts. */
// (M3: steer 2.6 to 3.2, yaw 3.0 to 3.6, yawAccel 9 to 11, tire 4.2 to 5.2: the lane change at 30 m/s
// from 1.20 to 1.15 s; the lateral limit stays today's 17)
const base = Object.freeze({
  power: 1.72, brake: 10.4, lateral: 17.0, steer: 3.2, yaw: 3.6, yawAccel: 11, tire: 5.2,
  trail: .55, overdrive: 1.15, maxYaw: 1.2, maxSpeed: 54,
  // M3: the boost ceiling (race plan 2.4 per-car table): boost thrust fades over the last 2 m/s under it.
  boostCeiling: 48,
});
export const RACE_TUNES = Object.freeze({
  // The taxi keeps today's lateral limit; it gets a brake limit, crisper response, the
  // trail-brake assist and a little more pull (0 to 100 km/h measured 5.8 s on today's power).
  taxi: base,
  longshore: Object.freeze({ ...base, power: 1.95, brake: 11.4, lateral: 18.0, steer: 3.35, yaw: 3.8, yawAccel: 12, boostCeiling: 51 }),
  riptide: Object.freeze({ ...base, power: 2.15, brake: 12.3, lateral: 19.0, steer: 3.5, yaw: 4.0, yawAccel: 13, boostCeiling: 52 }),
});
/** ?tune=hot: a sharper tune on any car (more grip, harder brakes, quicker turn-in). Inside the 22 m/s^2 cap. */
export const HOT_TUNE = Object.freeze({ ...base, power: 2.15, brake: 12.8, lateral: 20.0, steer: 3.6, yaw: 4.2, yawAccel: 14, tire: 5.6, boostCeiling: 52 });

/** The race key map (race plan 2.4): pedal and keyboard steering rates in race states. */
// (drive notes 2026-11-29, item 4, "not able to turn quickly or brake quickly": the brake key reaches
// full pedal in 0.05 s, was 0.083 s; the keys wind the wheel to full lock in 0.10 s at any speed, was
// 0.15 to 0.17 s, and back through centre at 16/s, was 11/s)
export const RACE_KEYS = Object.freeze({
  brakeRamp: 20, // S and Down arrow: 0 to full brake in 0.05 s (today the pedal ramps at 5.5/s)
  throttleRamp: 5.5, // unchanged, so launches do not get twitchy
  reverseAfter: .3, // s held at a standstill before S reverses
  standstill: .5, // m/s
  wind: 10.5, windDrop: .5, // keyboard wind rate 10.5 - 0.5 x min(1, v/25) per s (today 6.3 - 1.45)
  unwind: 16, // per s (today 8)
});

export const TUNE_NAMES = Object.freeze(['today', 'race', 'hot']);
/** ?tune=... from the page address, or null. */
export function tuneParam(params) {
  const value = params?.get?.('tune');
  return TUNE_NAMES.includes(value) ? value : null;
}
/** The car class of a vehicle id: 'riptide' or 'longshore' for the two sports cars, else 'taxi'. */
export function carClass(vehicleId) {
  if (vehicleId === 'riptide-spider') return 'riptide';
  if (vehicleId === 'longshore-roadster') return 'longshore';
  return 'taxi';
}
/**
 * The race tune for this tick, or null for today's handling.
 * `switch`: the ?tune value (or null); `raceState`: the race is between the grid and the line.
 */
export function activeTune(switchValue, raceState, vehicleId) {
  if (switchValue === 'today') return null;
  if (switchValue === 'hot') return HOT_TUNE;
  if (switchValue === 'race' || raceState) return RACE_TUNES[carClass(vehicleId)];
  return null;
}

/**
 * The ?tune start: on the north route before the Beach St to Mason St and Mason St to Bay St
 * corner pair (route metres 2,615 and 2,825), on Jefferson St at the end of the one-lane pinch,
 * so the car is up to speed at the first corner.
 */
export const TUNE_START_METRE = 2217;
