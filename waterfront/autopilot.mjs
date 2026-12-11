// Autopilot to the map's waypoint (owner, 2026-12-04: "clicking the map could make the car drive itself there").
// "Drive me there" on the L map's waypoint card hands the cab to the same self-driving as Ride Along (lights,
// stop signs, people crossing, the car in front), along a way over the fare streets (city-dispatch.mjs routeTo),
// and it pulls up in its lane at the waypoint. Any steering, throttle or brake input takes the wheel back.
// Pure: no DOM, no three.js.

/** Why the cab cannot drive itself to the waypoint now, as a line for the player, or null when it can. */
export function autopilotRefusal({ walking = false, aboardTram = false, fare = false, raceLocked = false, runActive = false } = {}) {
  if (raceLocked) return 'Not during a race';
  if (runActive) return 'Not during a challenge run';
  if (walking) return 'Get in a car first';
  if (aboardTram) return 'Not from a streetcar';
  if (fare) return 'Finish the fare first';
  return null;
}

/** The line for a way that could not be found (`routeTo`'s `error`). */
export function routeError(error) {
  return error === 'off-street' ? 'Drive onto a street first'
    : error === 'no-street' ? 'No drivable street there'
      : 'No way there by road';
}

/** The cab has pulled up at its stop. */
export function autopilotArrived(car, stop) {
  return Math.hypot(stop.x - car.x, stop.z - car.z) < 4.5 && Math.abs(car.speed) < 0.6;
}

/** The driver's own input takes the wheel back (the same thresholds that end Ride Along). */
export function takesWheel(manual) {
  return Math.abs(manual.throttle) > 0.15 || manual.brake > 0.15 || Math.abs(manual.steer) > 0.15;
}
