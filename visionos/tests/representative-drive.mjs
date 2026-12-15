// A representative drive on the slice, the whole opening course: every control path the app uses
// (assisted driving, the controller's stick and triggers, the digital pedals and steering of the
// gaze and pinch controls) and the events the app must draw: a kerb strike, hits on the
// waterfront's palms, lamps and walls, a reverse, the put-back after leaving the course, then the
// rest of the course with Ride Along's driver at the wheel (the turn into Beach St at Pier 39, Mason
// St, Bay St over the hill by Hyde St, Laguna St down to Marina Boulevard) and the finish on its line.
// Each phase is [seconds, method, input]; the same script drives the game's whole city and the
// slice (slice.spec-node.mjs) and the bundle in a bare JavaScript context (bundle.spec-node.mjs).

export const DRIVE = Object.freeze([
  [14, 'stepAssist', { gas: 1 }],
  // (onto the promenade kerb on the right, into the palms)
  [2, 'stepPad', { stickX: 0.85, rt: 0.8 }],
  [1.5, 'stepPad', { stickX: 0, rt: 0, lt: 1 }],
  // (reverse out, then back to the lane by hand with the digital controls)
  [2.5, 'stepPad', { stickX: -0.5, lt: 1 }],
  [3, 'stepDigital', { gas: true, left: true }],
  [6, 'stepAssist', { gas: 1, lane: 1.5 }],
  // (a hand-brake turn across the carriageway)
  [1.2, 'stepPad', { stickX: -1, rt: 1, rb: 1 }],
  [2, 'stepPad', { stickX: -1, rt: 1 }],
  [4, 'stepDigital', { gas: true }],
  // (leave the course: the put-back brings the car to the route)
  [8, 'stepPad', { stickX: -0.25, rt: 1 }],
  // (the rest of the course, six corners and the hill)
  [268, 'stepAssist', { gas: 1 }],
  // (the finish: Ride Along's driver pulls up at the kerb past the line on Marina Boulevard)
  [25, 'stepAssist', { cruise: 9 }],
]);

/** Run DRIVE on a drive core; `record(frame, events, tick)` sees every tick. Returns the tick count. */
export function runDrive(core, record, dt = 1 / 60) {
  let tick = 0;
  for (const [seconds, method, input] of DRIVE) {
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) {
      const frame = core[method](input);
      record(frame, core.takeEvents(), tick++);
    }
  }
  return tick;
}
