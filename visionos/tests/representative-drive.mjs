// A representative drive on the slice, the whole opening course: every control path the app uses
// (assisted driving, the controller's stick and triggers, the digital pedals and steering of the
// gaze and pinch controls) and the events the app must draw: kerb strikes, hard hits on the
// waterfront's walls, a reverse, a hand-brake turn that swings the cab round, a dash across the
// Embarcadero Plaza's lawn that tears up turf of every kind and topples one of its trees, the put-back
// after leaving the course, then the rest of the course with Ride Along's driver at the wheel (the turn into Beach St at Pier 39, Mason
// St, Bay St over the hill by Hyde St, Laguna St down to Marina Boulevard) and the finish on its line.
// Each phase is [seconds, method, input]; the same script drives the game's whole city and the
// slice (slice.spec-node.mjs) and the bundle in a bare JavaScript context (bundle.spec-node.mjs).

// (The phases are timed for the cab as the game drives it today, which pulls harder than the cab of
// 15 December: after a 14 s opening it met a streetcar and a wall and backed out to end wedged on a
// post with its nose to the course, and no part of the drive crossed grass. After 10 s it does all the
// above, and the rest of the course takes 274 s.)
export const DRIVE = Object.freeze([
  [10, 'stepAssist', { gas: 1 }],
  // (onto the promenade kerb on the right, into its wall)
  [2, 'stepPad', { stickX: 0.85, rt: 0.8 }],
  [1.5, 'stepPad', { stickX: 0, rt: 0, lt: 1 }],
  // (reverse out, then back to the lane by hand with the digital controls)
  [2.5, 'stepPad', { stickX: -0.5, lt: 1 }],
  [3, 'stepDigital', { gas: true, left: true }],
  [6, 'stepAssist', { gas: 1, lane: 1.5 }],
  // (a hand-brake turn across the carriageway, which swings the cab round)
  [1.2, 'stepPad', { stickX: -1, rt: 1, rb: 1 }],
  [2, 'stepPad', { stickX: -1, rt: 1 }],
  [4, 'stepDigital', { gas: true }],
  // (leave the course across the Embarcadero Plaza's lawn: the put-back brings the car to the route)
  [8, 'stepPad', { stickX: -0.25, rt: 1 }],
  // (the rest of the course, six corners and the hill)
  [274, 'stepAssist', { gas: 1 }],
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
