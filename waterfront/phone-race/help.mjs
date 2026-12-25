// The car helps a thumb. The gas is automatic, so somebody who only steers came into each corner of the route at 100 mph, stood
// at the wall, and that was even the fastest way to drive. Now the car slows for a corner by itself, as late as good brakes
// allow, to a speed at which a thumb can steer through it. A held Drift lets the car go in quicker, and Brake is always the
// player's. Pure: no DOM, no clock.
//
//   const input = helpHands(controls.read(speed, DT), race.course.route, race.car, near.s);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const HELP = Object.freeze({
  grip: 13,       // m/s²: the side grip it plans a corner with (the car holds 19)
  slide: 17,      // and with Drift held
  brakes: 13,     // m/s²: how hard it plans to brake (the car can 17)
  window: 24,     // m: the bend is measured over this (the route's line cuts a corner)
  room: 5,        // m before the corner at which its speed is reached
  far: 200,       // m ahead it looks at most
  soft: 2.5,      // m/s over the plan: the full brake
  // cornerAt, for the brake button: how far it looks (the way that brakes of `hard` m/s² need, and `more` metres), how far
  // behind the car a corner still counts, and how far from its middle the streets before and behind it are straight.
  hard: 16, more: 75, behind: 24, around: 24,
  // brakeNow: the brakes it counts on (m/s²; the button brakes with 26), and the seconds that a thumb needs to get there.
  late: 20, sees: .35,
});
const bendAt = (route, s, H) => Math.abs(wrap(route.at(s + H.window / 2).heading - route.at(s - H.window / 2).heading)) / H.window;

/** The most speed for the metre `s` of the route, driving at `v`: what the bends ahead allow. */
export function speedFor(route, s, v, grip = HELP.grip, H = HELP) {
  const far = Math.min(H.far, 30 + v * v / (2 * H.brakes));
  let most = Infinity;
  for (let d = -4; d <= far; d += 4) {
    const bend = bendAt(route, s + d, H);
    if (bend < .004) continue;
    most = Math.min(most, Math.sqrt(grip / bend + 2 * H.brakes * Math.max(0, d - H.room)));
  }
  return most;
}

/**
 * The corner ahead of a car at metre `s`, for the brake button (pedals.mjs): `at`, the metres to its middle; `end`, to its last tight
 * place (the same metre in a square corner, up to 24 m farther in a long bend); `angle`, how far the street turns there (rad, to the right
 * more than 0; 0: no corner within reach that the car has to slow down for); `most`, the speed at which it can slide round it; `street` and
 * `aim`, the directions of the street here and of the next one; `way`, the direction the car goes in now. `top`: the speed at which the
 * finger came down. A long bend is a corner for a car that comes in at 125 mph, and it still is one when the car has slowed down for it.
 */
export function cornerAt(route, s, car, top = 0, H = HELP) {
  const v = Math.hypot(car.speed, car.lateral ?? 0), far = v * v / (2 * H.hard) + H.more, way = car.heading + Math.atan2(car.lateral ?? 0, car.speed), street = route.at(s + 4).heading;
  let bend = H.slide / Math.max(24, v, top) ** 2, from = Infinity, to = 0; // (the tightest place, and where it begins and ends)
  for (let d = -H.behind; d <= Math.min(far, from + 2 * H.window); d += 3) {
    const b = bendAt(route, s + d, H);
    if (b > bend * 1.05) { bend = b; from = to = d; } else if (from < Infinity && b > bend * .95) to = d;
  }
  if (from === Infinity) return { at: Infinity, end: Infinity, angle: 0, most: Infinity, aim: way, way, street };
  const at = (from + to) / 2, aim = route.at(s + at + H.around).heading;
  return { at, end: Math.max(at, to - H.window / 2), angle: wrap(aim - route.at(s + at - H.around).heading), most: Math.sqrt(H.slide / bend), aim, way, street };
}

/** Is it time for the brake button? (The control lights it up. The player is the one who brakes.) */
export const brakeNow = (route, s, v, H = HELP) => v > speedFor(route, s + v * H.sees, v, H.slide, { ...H, brakes: H.late });

/** The player's controls with the help: the same object where there is nothing to do. */
export function helpHands(input, route, car, s, H = HELP) {
  if (input.brake >= 1 || input.throttle < 0) return input;
  const v = Math.hypot(car.speed, car.lateral ?? 0), over = v - speedFor(route, s, v, input.drift ? H.slide : H.grip, H);
  if (over < -1) return input;
  const brake = Math.max(input.brake, clamp(over / H.soft, 0, 1));
  return { ...input, brake, throttle: brake > 0 ? 0 : Math.min(input.throttle, clamp(-over, .25, 1)), helped: brake > .15 };
}
