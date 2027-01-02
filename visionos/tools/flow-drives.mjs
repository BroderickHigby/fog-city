// Drives for the free-roam flow's tests (tests/flow.spec-node.mjs) and the kit's reference (export-reference.mjs):
//  - FLOW_DRIVE, a drive on the headset's core by hand: the guided cab to the Embarcadero, then flat out in the
//    traffic with a hand-brake slide and back to the guided cab (60 mph, flat out and a drift, banked as the
//    guided cab takes over), flat out again until the cab hits something (the chain lost), the guided cab once
//    more (the wallet's lines, a best and a chain that is not), and flat out on the controller and braked to a
//    stand (a chain banked at the stop while the controller drives: the loops' sounds pulse it);
//  - madeUpRun(), the game's states frame by frame on Marina Green Dr's straight, made so that every move and
//    every end happens at least once: the traffic cars beside the cab (a near miss, a close shave, a threading,
//    a Drift-by, a Fly-by), a slide, air and a soft landing, 60 and 80 mph, and the chain banked by its clock, a
//    stop, the guided cab and a menu's travel, and lost to a crash, a person touched (and flow off for 20 s) and
//    a reset; with a shift's panel standing where the card is, and a race that holds the flow.
// No drive on the slice's streets leaves the ground on a street (its one flight is over the Embarcadero Plaza,
// where people walk), and its traffic gives the hand-driven cab no near miss it keeps clear of: those moves are
// the made-up run's.

/**
 * [seconds, kind, input]: 'stepAssist' as the core takes it; 'steer', the guided cab's own steering (the core's
 * assistInput) with the stick moved by `bias` and the controller's triggers and hand brake as given.
 */
export const FLOW_DRIVE = Object.freeze([
  [10, 'stepAssist', { gas: 1 }],
  [4, 'steer', { rt: 1 }],
  [1.2, 'steer', { rt: 1, rb: 1, bias: -0.9 }],
  [2, 'steer', { rt: 0.6 }],
  [4, 'stepAssist', { gas: 1 }],
  [40, 'steer', { rt: 1 }],
  [6, 'stepAssist', { gas: 1 }],
  [4, 'steer', { rt: 1 }],
  [2.2, 'steer', { lt: 1 }],
  [4, 'steer', {}],
]);

/** The controller input of a 'steer' phase now: the guided cab's steering on the stick, moved by `bias`. */
export function steerInput(core, input) {
  const a = core.assistInput({ gas: 1 });
  return { stickX: Math.max(-1, Math.min(1, a.steer + (input.bias ?? 0))), rt: input.rt ?? 0, lt: input.lt ?? 0, rb: input.rb ?? 0 };
}

/** Run FLOW_DRIVE on a drive core; `record(frame, events, tick, method, input)` sees every tick, with the call it made. */
export async function runFlowDrive(core, record, dt = 1 / 60) {
  let tick = 0;
  for (const [seconds, kind, input] of FLOW_DRIVE) {
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) {
      const method = kind === 'steer' ? 'stepPad' : kind;
      const given = kind === 'steer' ? steerInput(core, input) : input;
      const frame = core[method](given);
      await record(frame, core.takeEvents(), tick++, method, given);
    }
  }
  return tick;
}

// ------------------------------------------------------------------ the made-up run
/** Marina Green Dr's long straight in the slice's streets (x, z, m), which the made-up run drives along. */
export const MADE_UP_STREET = Object.freeze({ from: Object.freeze([-3727.39, -1312.89]), to: Object.freeze([-4284.99, -1223.44]) });

/**
 * The game's states for the flow, frame by frame (one sim tick a frame): yields { g, look } as main.js's get() and
 * the loops' look give them (loops/state.mjs loopState(g, look) makes the flow's state). The cab is one object
 * that changes in place, as the sim's car; the traffic, moving cars that stand still, as main.js's traffic list.
 */
export function* madeUpRun() {
  const [ax, az] = MADE_UP_STREET.from, [bx, bz] = MADE_UP_STREET.to;
  const len = Math.hypot(bx - ax, bz - az), fx = (bx - ax) / len, fz = (bz - az) / len;
  const heading = Math.atan2(fx, -fz);
  // (right of a heading h is (cos h, sin h))
  const rx = Math.cos(heading), rz = Math.sin(heading);
  const car = {
    x: ax, z: az, y: 0, heading, speed: 0, lateral: 0, grounded: true, airTicks: 0, landingSpeed: 0, sinceContact: 9999, hits: 0,
    impactSpeed: 0, personBumps: 0, steer: 0, yawRate: 0, vy: 0, grip: 1,
  };
  const vehicles = [];
  // (the street is 565 m long: the cab is put back to its start where no chain is alive, which costs nothing)
  let s = 20, tick = 0, mode = 'driver', menuOpen = false, shift = false, racing = false;
  const place = () => { car.x = ax + fx * s; car.z = az + fz * s; };
  /** A traffic car standing `ahead` m along the street from the cab, `side` m to its right (left below 0). */
  const standing = (ahead, side) => {
    const at = s + ahead;
    vehicles.push({ id: 'made-up-' + vehicles.length, active: true, taken: false, model: { dimensions: { halfLength: 2.3, halfWidth: 0.95 } },
      state: { x: ax + fx * at + rx * side, z: az + fz * at + rz * side, heading, speed: 0 } });
  };
  const frame = () => {
    tick++;
    // (a menu holds the game: the cab stands where it is)
    if (!menuOpen) s += car.speed / 60;
    place();
    if (car.sinceContact < 9999) car.sinceContact++;
    return { g: { mode, car, walking: null, riding: null, fare: null, menuOpen, autopilot: null, vehicles, simTick: tick },
      look: { racing, run: null, mission: false, paid: false, shift, daily: false, card: false, map: false, quiet: false, calm: false } };
  };
  /** `n` frames, `each(k)` first in each. */
  function* frames(n, each = null) { for (let k = 0; k < n; k++) { if (each) each(k); yield frame(); } }
  const toward = (v, step) => () => { car.speed = car.speed < v ? Math.min(v, car.speed + step) : Math.max(v, car.speed - step); };

  place();
  yield* frames(1);
  // 60 and 80 mph held, the clock held by the speed
  yield* frames(260, toward(37, 0.25));
  // a near miss on the right, then a close shave on the left 40 ticks on: a threading
  standing(60, 2.5); standing(85, -2.25);
  yield* frames(150);
  // a slide at 20 m/s, with a car passed on the right as it goes: a Drift-by
  yield* frames(40, toward(20, 0.5));
  standing(24, 2.6);
  yield* frames(90, () => { car.lateral = 3; });
  car.lateral = 0;
  yield* frames(20);
  // air over 60 ticks at 25 m/s, with a car passed on the left in it (a Fly-by), and a soft, straight landing
  yield* frames(20, toward(25, 0.5));
  standing(14, -2.6);
  yield* frames(60, (k) => { car.grounded = false; car.airTicks = k + 1; });
  car.grounded = true; car.airTicks = 0; car.landingSpeed = 2;
  yield* frames(30);
  // cruising under 60 mph: the clock runs out and the chain is banked (and the wallet's line sent)
  vehicles.length = 0;
  yield* frames(700, toward(15, 0.5));
  s = 20;
  // a chain, then a crash at 8 m/s: lost
  yield* frames(160, toward(30, 0.5));
  car.hits += 1; car.impactSpeed = 8; car.sinceContact = 0; car.speed = 20;
  // a chain, then a person touched: lost, and flow off for FLOW.off (1,200 ticks) as the cab rolls on
  yield* frames(320, toward(30, 0.5));
  car.personBumps += 1;
  yield* frames(1300, toward(8, 0.5));
  s = 20;
  // a chain after flow is back, then the cab put 400 m on: lost to the reset
  yield* frames(160, toward(30, 0.5));
  s += 400;
  yield* frames(60);
  s = 20;
  // a chain, then the cab slows to a stand: banked at the stop
  yield* frames(160, toward(30, 0.5));
  yield* frames(200, toward(0, 0.25));
  // a chain under a shift's panel (the card gives way to it), then the guided cab takes over: banked as free roam ends
  yield* frames(160, toward(30, 0.5));
  shift = true;
  yield* frames(60);
  shift = false;
  yield* frames(30);
  mode = 'tour';
  yield* frames(30);
  mode = 'driver';
  // a chain, then a race holds the flow (free roam ends: banked), and after it one more chain
  yield* frames(140);
  racing = true;
  yield* frames(60);
  racing = false;
  yield* frames(140);
  // the menu open over the chain, and the cab somewhere else when it closes (a map's travel): banked
  menuOpen = true;
  yield* frames(30);
  menuOpen = false;
  s -= 200;
  yield* frames(200, toward(15, 0.5));
}
