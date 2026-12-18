// The driver lifting in his seat in big air (owner's trailer storyboard, 2026-11-30: "the taxi driver guy
// comes up out of the car a bit and then the car lands"). Pure: no three.js.
//
// A car that leaves the road over a crest drops away under its driver for a moment: the seat stops pushing
// him up and his body floats up against the belt. The lift is a sprung offset of the seated body (head,
// shoulders, hips together) toward a target: nothing on the ground or in a short hop; in the air it builds
// after AIR_LIFT.after s to AIR_LIFT.rise over AIR_LIFT.build s; on landing the seat takes him down a little
// (AIR_LIFT.settle) for AIR_LIFT.hold s, then back to rest. The spring is a little under-damped, so he
// bobs once as he settles.
export const AIR_LIFT = Object.freeze({
  /** Highest lift (m) in a long flight. */
  rise: 0.16,
  /** Seconds in the air before he starts to float (a hop over a kerb or a crease lifts nothing). */
  after: 0.15,
  /** Seconds over which the lift builds to `rise`. */
  build: 0.45,
  /** The seat squashed on landing (m, negative) and for how long (s), after a flight of at least `after`. */
  settle: -0.045, hold: 0.12,
  /** Spring stiffness (1/s^2) and damping (1/s): about 11 rad/s, damping ratio 0.6. */
  k: 125, c: 13.5,
});

export function restingLift() { return { y: 0, v: 0, air: 0, land: 0 }; }

/** One step: grounded (the car's wheels on the road), dt (s). Returns the next state; y is the lift (m). */
export function stepAirLift(state, grounded, dt, P = AIR_LIFT) {
  let { y, v, air, land } = state ?? restingLift();
  if (!(dt > 0)) return { y, v, air, land };
  if (!grounded) air += dt;
  else {
    if (air >= P.after) land = P.hold;
    air = 0;
  }
  const u = Math.max(0, Math.min(1, (air - P.after) / P.build)), ease = u * u * (3 - 2 * u);
  const target = !grounded ? P.rise * ease : land > 0 ? P.settle : 0;
  if (grounded && land > 0) land = Math.max(0, land - dt);
  // (substeps of at most 1/120 s: a frame can hand it up to 0.16 s)
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  for (let i = 0; i < n; i++) {
    v += (P.k * (target - y) - P.c * v) * h;
    y += v * h;
  }
  if (Math.abs(y) < 1e-5 && Math.abs(v) < 1e-4) { y = 0; v = 0; }
  return { y, v, air, land };
}
