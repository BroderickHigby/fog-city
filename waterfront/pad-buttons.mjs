// What the buttons of a controller do (GitHub issue 518). The owner, as he drove on 2026-12-25: A is the boost, B is the
// drift, Y gets him out of the car. The rest is the project coordinator's pick, easy to change here:
//   in the car: X calls a rider, the left bumper fires the gun (in a race it boosts too), the right bumper drifts like B,
//   a click of the right stick is the horn, Y gets out, also while the car moves; in a race Y is the rocket.
//   on foot: A jumps, Y gets in, a click of the right stick runs, the right trigger fires.
//   the D-pad: left and right pull the gun and change it, down puts it away, up puts the car back.
// start-menu.js shows the whole list to the player; key-names.mjs has the names that the labels on the screen use.
// Pure: no DOM, no clock. `pad`: a Gamepad in the standard mapping, or null.

/** The buttons by their names on an Xbox controller. */
export const PAD = Object.freeze({ a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 });
const down = (pad, i) => Boolean(pad?.buttons?.[i]?.pressed);

/** The boost button. `quiet`: a card or the menu has A, B and Y now, or the press that closed it is still held. `race`: the race's own keys drive. */
export const padBoost = (pad, { quiet = false, race = false } = {}) => (!quiet && down(pad, PAD.a)) || (race && down(pad, PAD.lb));
/** The drift button, 0 to 1: B or the right bumper. */
export const padDrift = (pad, { quiet = false } = {}) => Math.max(pad?.buttons?.[PAD.rb]?.value ?? 0, Number(!quiet && down(pad, PAD.b)));
/** The horn, in the car only: on foot the same button runs. */
export const padHorn = (pad, { quiet = false, onFoot = false } = {}) => !quiet && !onFoot && down(pad, PAD.r3);

/** Under this speed (m/s, 3 mph) a race lets the player out beside a car that can be taken; faster than that Y is the rocket. */
export const RACE_DOOR = 1.35;
/**
 * What a press of Y does now: 'door' (out of the car, or in), 'rocket', or 'locked' (the notice says "Finish the race first").
 * locked: a race has the car; rockets: it is a race with rockets, under way; canLeave: the rival's car stands beside the player.
 */
export function padY({ onFoot = false, locked = false, rockets = false, canLeave = false, speed = 0 } = {}) {
  if (onFoot || !locked || (canLeave && Math.abs(speed) < RACE_DOOR)) return 'door';
  return rockets ? 'rocket' : 'locked';
}
