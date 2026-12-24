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
});

/** The most speed for the metre `s` of the route, driving at `v`: what the bends ahead allow. */
export function speedFor(route, s, v, grip = HELP.grip, H = HELP) {
  const far = Math.min(H.far, 30 + v * v / (2 * H.brakes));
  let most = Infinity;
  for (let d = -4; d <= far; d += 4) {
    const bend = Math.abs(wrap(route.at(s + d + H.window / 2).heading - route.at(s + d - H.window / 2).heading)) / H.window;
    if (bend < .004) continue;
    most = Math.min(most, Math.sqrt(grip / bend + 2 * H.brakes * Math.max(0, d - H.room)));
  }
  return most;
}

/** The player's controls with the help: the same object where there is nothing to do. */
export function helpHands(input, route, car, s, H = HELP) {
  if (input.brake >= 1 || input.throttle < 0) return input;
  const v = Math.hypot(car.speed, car.lateral ?? 0), over = v - speedFor(route, s, v, input.drift ? H.slide : H.grip, H);
  if (over < -1) return input;
  const brake = Math.max(input.brake, clamp(over / H.soft, 0, 1));
  return { ...input, brake, throttle: brake > 0 ? 0 : Math.min(input.throttle, clamp(-over, .25, 1)), helped: brake > .15 };
}
