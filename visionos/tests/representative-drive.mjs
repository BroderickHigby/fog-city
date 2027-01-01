// A representative drive on the slice, the whole opening course: every control path the app uses
// (assisted driving, the controller's stick and triggers, the digital pedals and steering of the
// gaze and pinch controls) and the events the app must draw: kerb strikes, hard hits on the
// waterfront's walls, a reverse, a hand-brake turn that swings the cab round, a dash across the
// Embarcadero Plaza that topples one of its trees and lifts a little turf of every kind (SOIL_DRIVE, below, lands on its
// lawn for a spray of it), the put-back
// after leaving the course, then the rest of the course with Ride Along's driver at the wheel (the turn into Beach St at Pier 39, Mason
// St, Bay St over the hill by Hyde St, Laguna St down to Marina Boulevard) and the finish on its line.
// Each phase is [seconds, method, input]; the same script drives the game's whole city and the
// slice (slice.spec-node.mjs) and the bundle in a bare JavaScript context (bundle.spec-node.mjs).

// (The phases are timed for the cab as the game drives it today, which pulls harder than the cab of
// 15 December: after a 14 s opening it met a streetcar and a wall and backed out to end wedged on a
// post with its nose to the course, and no part of the drive crossed grass. After 10 s it does all the
// above, and the rest of the course takes 274 s. Since main 00232d1e's street levels the cab comes off the promenade
// wall a little further along, and after 6 s back in the lane its hand-brake turn swung it into the Ferry Building's
// side instead of round; 4.5 s in the lane swings it round, and its dash over the plaza lawn, the trigger at 0.9, jumps
// off the plaza, knocks over some of the street's furniture and topples the same tree as before, by Washington St, and no
// bollard or cone of the south waterfront.)
export const DRIVE = Object.freeze([
  [10, 'stepAssist', { gas: 1 }],
  // (onto the promenade kerb on the right, into its wall)
  [2, 'stepPad', { stickX: 0.85, rt: 0.8 }],
  [1.5, 'stepPad', { stickX: 0, rt: 0, lt: 1 }],
  // (reverse out, then back to the lane by hand with the digital controls)
  [2.5, 'stepPad', { stickX: -0.5, lt: 1 }],
  [3, 'stepDigital', { gas: true, left: true }],
  [4.5, 'stepAssist', { gas: 1, lane: 1.5 }],
  // (a hand-brake turn across the carriageway, which swings the cab round)
  [1.2, 'stepPad', { stickX: -1, rt: 1, rb: 1 }],
  [2, 'stepPad', { stickX: -1, rt: 1 }],
  [4, 'stepDigital', { gas: true }],
  // (leave the course across the Embarcadero Plaza: the put-back brings the car to the route)
  [8, 'stepPad', { stickX: -0.25, rt: 0.9 }],
  // (the rest of the course, six corners and the hill)
  [274, 'stepAssist', { gas: 1 }],
  // (the finish: Ride Along's driver pulls up at the kerb past the line on Marina Boulevard)
  [25, 'stepAssist', { cruise: 9 }],
]);

/**
 * The soil's drive (tyre-marks.spec-node.mjs, the kit's soil reference): DRIVE, but after the put-back on its dash over
 * the Embarcadero Plaza (4.07 s into it) the trigger at 0.6 and the stick at -0.225, so the cab lands on the plaza's
 * lawn by Market St and tears up turf of every kind: 146 bits at once, where DRIVE's own dash (retimed since main
 * 00232d1e) flies over that lawn and lifts 22 just before its put-back. (No dash found both lands there and topples just
 * the one tree the sounds' test hears: 18 tried.)
 */
const PLAZA_DASH = DRIVE.findIndex(([, method, input]) => method === 'stepPad' && input.stickX === -0.25 && input.rt === 0.9);
export const SOIL_DRIVE = Object.freeze(DRIVE.flatMap((phase, i) => (i !== PLAZA_DASH ? [phase]
  : [[4.07, phase[1], phase[2]], [phase[0] - 4.07, 'stepPad', { stickX: -0.225, rt: 0.6 }]])));

/** The first `ticks` of a script, as a script. */
export const opening = (script, ticks, dt = 1 / 60) => {
  const out = [];
  let left = ticks;
  for (const [seconds, method, input] of script) {
    const n = Math.min(Math.round(seconds / dt), left);
    if (n > 0) out.push([n * dt, method, input]);
    left -= n;
  }
  return out;
};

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
