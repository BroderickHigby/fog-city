// Race Dax, milestone M2: the race tune per car (race plan 2.4 and the targets of section 4).
// src/sim/race-driving.ts reads one of these from tireContact.race; car-step.mjs fills it in race
// states only. Outside a race the taxi drives as today (no `race` field: today's code path).
//
// The owner's switch (race plan 4.8): ?tune=today | current | race | hot. `today` drives today's
// handling everywhere, also in a race; `current` drives the race tune as it was before the physics
// pass of 2026-11-30 everywhere; `race` drives the race tune everywhere (also outside a race); `hot`
// is a sharper tune to compare against. Without ?tune the race tune runs in race states only.

import { BOOST } from './boost.mjs';

/** One tune: see the fields of RaceTune in src/sim/race-driving.ts. */
// (M3: steer 2.6 to 3.2, yaw 3.0 to 3.6, yawAccel 9 to 11, tire 4.2 to 5.2: the lane change at 30 m/s
// from 1.20 to 1.15 s; the lateral limit stays today's 17)
const base = Object.freeze({
  power: 1.72, brake: 10.4, lateral: 17.0, steer: 3.2, yaw: 3.6, yawAccel: 11, tire: 5.2,
  trail: .55, overdrive: 1.15, maxYaw: 1.2, maxSpeed: 54,
  // M3: the boost ceiling (race plan 2.4 per-car table): boost thrust fades over the last 2 m/s under it.
  boostCeiling: 48,
});
/**
 * ?tune=current: the race tunes as they were before the physics pass (2026-11-30), kept so the owner
 * can drive them beside the new ones: brakes at 10.4 to 12.3 m/s^2, a flat side grip above 24 m/s,
 * and the short drift exit kick (+1.5 to +4.5 m/s in 0.5 s, then power x1.25).
 */
export const CURRENT_TUNES = Object.freeze({
  taxi: base,
  longshore: Object.freeze({ ...base, power: 1.95, brake: 11.4, lateral: 18.0, steer: 3.35, yaw: 3.8, yawAccel: 12, boostCeiling: 51 }),
  riptide: Object.freeze({ ...base, power: 2.15, brake: 12.3, lateral: 19.0, steer: 3.5, yaw: 4.0, yawAccel: 13, boostCeiling: 52 }),
});
// The physics pass (2026-11-30, work/race-physics/REFERENCE.md). Three changes on every race car:
//  - Brakes that match the grip (the friction circle): a tyre that corners at 1.7 g brakes at about
//    1.7 g, so the brake limit goes from 10.4 to 16.5 m/s^2 (100 km/h to 0 in about 24 m, was 35 m).
//    Ordinary drive stays where it was. A paid NOS burst raises it for that burst (race-car.mjs).
//  - A side grip that rises a little with speed above 25 m/s (`aero`, a share per m/s: an invented
//    downforce, +6% at 35 m/s and +12% at 45 m/s), so fast corners feel different from slow ones.
//    Never past the people-safety caps (race-driving.ts holds the path under 22 m/s^2).
//  - The drift pays a push in place of the short kick (`driftReward: 'push'`, drift.mjs): +4 to
//    +6.5 m/s paid over 1.5 to 2.5 s by the drift's length (+3 to +5 m/s kept on full gas), as a kart
//    racer pays its skid bonus.
// Very quick (owner, 2026-12-24: "it should go 0 to 60 in like 1.5 seconds or 2 seconds"): 1.6 g off the line, 120 mph on the
// gas alone. The drive spends little of the side grip (driveUse), so full gas does not take the steering away.
// (top: 139 mph on gas since the owner's play of 2026-12-24, "I really can't go above 99", then "I should be able to go
// faster than 134"; it was 105)
export const QUICK_RACE = Object.freeze({ power: 5.6, drive: 16.4, driveUse: .35, steerCut: .2, top: 62 });
/**
 * The same for the player's car outside a race (TireContact.quick, src/sim/reference-driving.ts): 150 mph on gas.
 * `grip`: it steers as in a race. The opening race comes first and the fare after it, and the fare's old street grip
 * (0.77 g at 60 mph against 1.75 g, half the turn in twice the time) felt like a broken car (owner, 2026-12-24: "the
 * left-right turning is not great ... like it was when I first started driving").
 * `brake`, `brakeRise`, `brakeTurn`: over-braked on purpose, and the brake turns the car in (owner, 2026-12-25: "it's better to
 * overbrake it so it's easier to play", "if I hit the brake, I should be able to turn quickly"): 100 mph to a stop in about 100 ft.
 */
export const QUICK_ROAD = Object.freeze({ pull: 17, full: 38, top: 67, kickdownTop: 67, brake: 17, brakeRise: .42, brakeTurn: 1, grip: 3.1, gripRise: .012, slide: 2.2, turnIn: 1.9, follow: true });
/** With a NOS burst outside a race (street-nos.mjs), up to 179 mph: [the burst, its first hard push]. */
export const QUICK_NOS = Object.freeze([
  Object.freeze({ ...QUICK_ROAD, pull: 24, full: 66, top: 80, kickdownTop: 80 }),
  Object.freeze({ ...QUICK_ROAD, pull: 36, full: 66, top: 80, kickdownTop: 80 }),
]);
/** Ride along's driver (owner, 2026-12-24: the cab crawled at 13 to 18 mph): brisk away from a stop, 0 to 30 mph in about 1.7 s. */
export const BRISK_TOUR = Object.freeze({ pull: 8, full: 16, top: 30, kickdownTop: 30, brake: 0, grip: 1 });
const physics = Object.freeze({ aero: .006, driftReward: 'push', maxSpeed: BOOST.ceiling.riptide });
export const RACE_TUNES = Object.freeze({
  taxi: Object.freeze({ ...CURRENT_TUNES.taxi, ...physics, brake: 16.5, ...QUICK_RACE, boostCeiling: BOOST.ceiling.taxi }),
  longshore: Object.freeze({ ...CURRENT_TUNES.longshore, ...physics, brake: 16.8, ...QUICK_RACE, power: 5.8, drive: 16.8, top: 63, boostCeiling: BOOST.ceiling.longshore }),
  riptide: Object.freeze({ ...CURRENT_TUNES.riptide, ...physics, brake: 17.0, ...QUICK_RACE, power: 6, drive: 17.2, top: 64, boostCeiling: BOOST.ceiling.riptide }),
});
/**
 * The car the player drives turns much harder than its rivals (owner, 2026-12-24: "you need to be able to turn right and
 * left faster ... it doesn't need to be as realistic"): about 3 g at road speed, where a real tire holds 1 g and the race
 * tunes 1.75 g, and it answers in two thirds of the time. QUICK_ROAD gives the same turn outside a race.
 * It brakes harder too, the more so at speed (the same day: "I'm going 100 miles per hour ... it should brake a little bit faster").
 * `stop`, `brakeTurn`: the race's side of the same wish of 2026-12-25 (QUICK_ROAD above). `brake` stays the measure of the
 * friction ellipse, so a turn without the brake is as it was.
 */
export const SHARP = Object.freeze({ brake: 23, stop: 36, brakeTurn: .8, trail: .7, lateral: 29.3, turnCap: 34, maxYaw: 2.2, steer: 4.6, yaw: 5.4, yawAccel: 26, tire: 8, driftIn: 1.9, driftPivot: 1.35 });
export const PLAYER_TUNES = Object.freeze(Object.fromEntries(Object.entries(RACE_TUNES).map(([key, tune]) => [key, Object.freeze({ ...tune, ...SHARP, burst: BOOST.burstSeconds })])));
/** The race test driver (autopilot.mjs) in that car: he trusts two thirds of its grip. */
export const PLAYER_DRIVE = Object.freeze({ lateral: 20, turn: 1.7 });
/**
 * ?tune=hot: a sharper tune on any car (more grip, harder brakes, quicker turn-in). Inside the 22 m/s^2
 * cap: its side grip is already near the cap, so the speed rise gives it at most +3.8% (to 20.75 m/s^2).
 */
export const HOT_TUNE = Object.freeze({ ...base, ...physics, ...QUICK_RACE, power: 5.4, drive: 18, brake: 19.5, lateral: 20.0, steer: 3.6, yaw: 4.2, yawAccel: 14, tire: 5.6, boostCeiling: BOOST.ceiling.riptide });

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

export const TUNE_NAMES = Object.freeze(['today', 'current', 'race', 'hot']);
/** ?tune=... from the page address, or null. */
export function tuneParam(params) {
  const value = params?.get?.('tune');
  return TUNE_NAMES.includes(value) ? value : null;
}
/** The car class of a vehicle id: 'riptide' or 'longshore' for the sports cars, else 'taxi'. */
export function carClass(vehicleId) {
  if (vehicleId === 'riptide-spider' || vehicleId === 'foschia-spider') return 'riptide';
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
  if (switchValue === 'current') return CURRENT_TUNES[carClass(vehicleId)];
  if (switchValue === 'race' || raceState) return PLAYER_TUNES[carClass(vehicleId)];
  return null;
}

/**
 * The ?tune start: on the north route before the Beach St to Mason St and Mason St to Bay St
 * corner pair (route metres 2,615 and 2,825), on Jefferson St at the end of the one-lane pinch,
 * so the car is up to speed at the first corner.
 */
export const TUNE_START_METRE = 2217;
