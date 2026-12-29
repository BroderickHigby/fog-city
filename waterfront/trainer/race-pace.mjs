// Racing on the trainer: how fast the car races for the legs. Pure.
//
// Owner, 2026-12-29: a rider with no controller is steered round the course, and "make them race based on their speed
// ... relative to the other speed of the other car. So if their average is like 300 watts or 400 watts, they're able to
// get ahead of the other cars. If they're pushing really really hard." And: "ask the user what their FTP is or like what
// their average watts are. Or ... have them warm up".
//
// The game's speed by effort (ride.mjs effortSpeed: 100 mph at the rider's hard watts, 150 mph at twice them) is the
// car's top speed in a race too, times the course's pace, so the rivals (near 130 mph on a straight) are matched to the
// rider: at the hard watts the car races in the pack, 30 % over them at its front, half as much again ahead of it. The race
// driver (race/autopilot.mjs) brakes for the bends as for every car, so the legs decide the straights and the exits.
// `node waterfront/trainer/race-pace-table.mjs` measures it against the field (the balance table, race/field-race.mjs).
import { effortSpeed, RIDER } from './ride.mjs';

export const RACE_PACE = Object.freeze({
  most: 66,       // m/s: never past this (148 mph)
  push: 1.15,     // the share of the hard watts over which the race driver fires the NOS on a straight (pushing hard)
});

/** The car's top speed in a race (m/s) for `watts` (smoothed) against the rider's hard watts `ref` on `grade`; `pace`: the course's (courses.mjs). */
export function raceTop(watts, ref, { grade = 0, pace = 1, rider = RIDER } = {}) {
  return Math.min(RACE_PACE.most, effortSpeed(watts, ref, grade, rider) * pace);
}
