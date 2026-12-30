// What the buttons of a controller do (GitHub issue 518). The owner, as he drove on 2026-12-25: A is the boost, B is the
// drift, Y gets him out of the car. And on 2026-12-28 (issue 709): "X shouldn't, you shouldn't be able to just leave the race",
// Y shoots the gun, "B should probably brake and drift". The rest is the project coordinator's pick, easy to change here:
//   in the car: X calls a rider, the left bumper fires the gun (in a race it boosts too), the right bumper drifts like B,
//   B off the gas also brakes, a click of the right stick is the horn, Y gets out, also while the car moves; in a race Y and X
//   fire the rockets on the roof, and no button leaves the race (the pause menu's "Leave race" does).
//   on foot: A jumps, Y gets in, a click of the right stick runs, the right trigger fires.
//   the D-pad: left and right pull the gun and change it, down puts it away, up puts the car back; with the ray gun out up
//   changes the kind of shot.
// start-menu.js shows the whole list to the player; key-names.mjs has the names that the labels on the screen use.
// Pure: no DOM, no clock. `pad`: a Gamepad in the standard mapping, or null.

/** The buttons by their names on an Xbox controller. */
export const PAD = Object.freeze({ a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 });
const down = (pad, i) => Boolean(pad?.buttons?.[i]?.pressed);

/** The boost button. `quiet`: a card or the menu has A, B and Y now, or the press that closed it is still held. `race`: the race's own keys drive. */
export const padBoost = (pad, { quiet = false, race = false } = {}) => (!quiet && down(pad, PAD.a)) || (race && down(pad, PAD.lb));
/** The drift button, 0 to 1: B or the right bumper. */
export const padDrift = (pad, { quiet = false } = {}) => Math.max(pad?.buttons?.[PAD.rb]?.value ?? 0, Number(!quiet && down(pad, PAD.b)));
/** How hard B brakes while it drifts (0 to 1), and the least speed (m/s, 7 mph) and the most gas at which it does. */
export const B_BRAKE = Object.freeze({ amount: .6, from: 3.1, gas: .3 });
/**
 * B brakes as well as drifts (owner, 2026-12-28): off the gas and faster than 7 mph, B is a brake of `B_BRAKE.amount`. On the
 * gas it only drifts (a slide through a corner keeps its speed), at a crawl or going backwards it never brakes, so it never becomes a reverse or a push backwards.
 * `gas`: the gas now, 0 to 1; `speed`: the car's speed, m/s. Returns the brake it adds, 0 to 1.
 */
export function padDriftBrake(pad, { quiet = false, gas = 0, speed = 0 } = {}) {
  return !quiet && down(pad, PAD.b) && gas < B_BRAKE.gas && speed > B_BRAKE.from ? B_BRAKE.amount : 0;
}
/** The horn, in the car only: on foot the same button runs. */
export const padHorn = (pad, { quiet = false, onFoot = false } = {}) => !quiet && !onFoot && down(pad, PAD.r3);

/**
 * The pedals of the street, -1 (brake) to 1 (gas). The brake wins over a gas that is still down, as in a race (race/input.mjs), and the
 * driver's input lets it win over the full gas of a boost: a bottle burns for two seconds, and nobody waits for its end to slow down.
 */
export function padPedals(pad) {
  const gas = pad?.buttons?.[PAD.rt]?.value ?? 0, brake = pad?.buttons?.[PAD.lt]?.value ?? 0;
  return brake > .05 ? -brake : gas;
}

/** The player drives on with a card up: faster than 15 mph (m/s here), or on the gas (0 to 1). */
export const drivesOn = (speed = 0, gas = 0) => Math.abs(speed) > 6.7 || gas > .3;
/**
 * A press of A or B (edges) with a card over the road: a race's result, an activity. start: A, only from a car that is slow and
 * off the gas, so that a boost never starts a thing; close: B, always; taken: the press does nothing else (else it boosts or drifts).
 */
export const cardPad = ({ a = false, b = false, driving = false }) => ({ start: a && !b && !driving, close: b, taken: (a || b) && !driving });

/**
 * What the D-pad's up does now: 'shot' (the next kind of shot of the gun in hand) or 'reset' (the car goes back on the route).
 * kinds: the gun in hand has more than one kind of shot; asked: the screen says "Press D-pad ↑ to reset", and means it;
 * gears: a smart trainer rides, so up is a harder gear ('gear', trainer/resistance.mjs) unless the prompt asks.
 */
export const padUp = ({ kinds = false, asked = false, gears = false } = {}) => asked ? 'reset' : kinds ? 'shot' : gears ? 'gear' : 'reset';

/**
 * X calls a rider only when nothing else takes it first: the gun (one is out, or X pulls one on Robot night) or an offer on the
 * street. The button on the screen names X by the same rule: "Find a fare · X" would lie while X pulls the gun.
 */
export const padXCallsRider = ({ gun = false, offer = false } = {}) => !gun && !offer;

/**
 * Y under a mission's result: 'second' presses its other button ("Again" beside "Next: ..."), from a slow car only, as A its big one;
 * 'wait' is the same press from a car that still drives: it does nothing, and nobody gets out under the card. null: there is no other
 * button (`second`), or A or B came with it, and Y is not the card's.
 */
export const cardY = ({ a = false, b = false, y = false, driving = false, second = false } = {}) => !y || a || b || !second ? null : driving ? 'wait' : 'second';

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

/**
 * The buttons of the controller that a card takes from the car while it has the focus: all of them under the run's results. Under the
 * shift's total and beside the list after a race (race-end/) only A, B and the d-pad: these go when the car drives off, when a rider is
 * called (X) or when the player gets out (Y), so the pedals, the stick, X and Y stay the car's (playthrough whole-game, 2026-12-25:
 * nothing moved until a key was pressed; the race robots, 2026-12-30: no rider came for half a mile).
 */
export const cardTakes = (kind, pressed) => !BESIDE_THE_ROAD.includes(kind) || [PAD.a, PAD.b, PAD.up, PAD.down, PAD.left, PAD.right].some((i) => pressed(i));
const BESIDE_THE_ROAD = ['sticky-shift-card', 'race-end-choice'];

/**
 * The right trigger is the gas in the car and the gun on foot. The gas that is still down when the player gets out is no shot: on foot
 * the trigger counts once it was let go. Ask at every step, also in the car: (value, onFoot) => what the gun gets, 0 to 1.
 */
export function footTrigger(rest = .06) {
  let gas = false;
  return (value, onFoot) => { if (!onFoot) gas = value > rest; else if (value <= rest) gas = false; return onFoot && !gas ? value : 0; };
}
