// The curbside boarding and alighting timeline: pure, deterministic numbers that the passenger's
// state machine (promenade/crowd.mjs) and the renderer (boarding/index.js) both read, so the door
// the sim gates on and the door the hand pulls are the same door. No three.js, DOM, clock,
// network or Math.random.
//
// Frame: the cab frame of cab.glb and passenger-door.mjs curbsideDoorPoint(car, local): metres,
// +x right (the curb side), +y up, +z rear, origin on the tyre plane under the cab's centre.
// Headings are relative to car.heading, compass convention (0 = the cab's forward, +PI/2 = the
// cab's right). Times are seconds on the shared animation timeline from the start of the boarding or alighting.

// ---------------------------------------------------------------- the door, from cab.glb
/**
 * cab.glb node `door_RR` (waterfront/assets/cab/README.md): the hinge on the front shut line,
 * a yaw about +y, 68 degrees open. boarding.spec-node.mjs fails if the GLB says otherwise.
 */
export const DOOR = Object.freeze({
  hinge: Object.freeze([0.945, 0.27, 0.34]),
  openAngle: 1.1868,
});

/**
 * Grip points on the door, in the door node's own frame (relative to the hinge, the door shut),
 * measured from the door's meshes in cab.glb. `p` is where the palm centre goes; `x` the hand's
 * direction (wrist to knuckles) and `y` the palm normal, both in the door frame.
 * - handle: the exterior pull bar (brightwork, 135 mm long, its outer face at x -0.010, centre
 *   y 0.515, z 0.50). The palm against its outer face, the fingers forward round it into the
 *   recess behind it (a handshake grip: the wrist stays at the bar's height).
 * - edgePush: the door's rear shut face (z 0.79) at belt height, the palm on it, fingers up: to
 *   swing the door on open from outside.
 * - edge: the same palm, the fingers round onto the door's outer skin: to pull it shut from
 *   behind the open door.
 * - armrest: the door card's armrest (upholstery, inner face x -0.209, top y 0.395, z 0.12-0.46),
 *   the palm on its inner face, the fingers over its top. From inside.
 * - lever: the inside release lever (brightwork at x -0.153, y 0.47, z 0.09). From inside.
 */
export const GRIPS = Object.freeze({
  belt: Object.freeze({ p: [-0.045, 0.665, 0.36], x: [-1, 0, 0], y: [0, -1, 0] }),
  handle: Object.freeze({ p: [0.012, 0.515, 0.5], x: [0, -0.15, -0.989], y: [-1, 0, 0] }),
  edgePush: Object.freeze({ p: [-0.075, 0.62, 0.815], x: [0, 1, 0], y: [0, 0, -1] }),
  edge: Object.freeze({ p: [-0.075, 0.62, 0.815], x: [1, 0, 0], y: [0, 0, -1] }),
  armrest: Object.freeze({ p: [-0.228, 0.385, 0.3], x: [0, 0.3, -0.954], y: [1, 0, 0] }),
  lever: Object.freeze({ p: [-0.19, 0.47, 0.11], x: [0, 0, -1], y: [1, 0, 0] }),
});

/** A point of the door frame (`p`, [x, y, z] relative to the hinge) in the cab frame, the door at `fraction`. */
export function doorPoint(p, fraction, out = [0, 0, 0]) {
  const a = DOOR.openAngle * fraction,
    c = Math.cos(a),
    s = Math.sin(a);
  // three.js rotation.y: (x, z) -> (x cos + z sin, -x sin + z cos)
  out[0] = DOOR.hinge[0] + p[0] * c + p[2] * s;
  out[1] = DOOR.hinge[1] + p[1];
  out[2] = DOOR.hinge[2] - p[0] * s + p[2] * c;
  return out;
}
/** A direction of the door frame in the cab frame, the door at `fraction`. */
export function doorDirection(d, fraction, out = [0, 0, 0]) {
  const a = DOOR.openAngle * fraction,
    c = Math.cos(a),
    s = Math.sin(a);
  out[0] = d[0] * c + d[2] * s;
  out[1] = d[1];
  out[2] = -d[0] * s + d[2] * c;
  return out;
}

// ---------------------------------------------------------------- easing
const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const EASE = {
  inOut: (x) => x * x * (3 - 2 * x),
  out: (x) => 1 - (1 - x) * (1 - x),
  in: (x) => x * x,
};
/** A door track: [[t, fraction, ease]], fraction held between points, eased into each point. */
function doorTrack(points) {
  const track = Object.freeze(points.map((p) => Object.freeze(p)));
  return (t) => {
    if (!(t > track[0][0])) return track[0][1];
    for (let i = 1; i < track.length; i++) {
      const [t1, f1, ease] = track[i],
        [t0, f0] = track[i - 1];
      if (t <= t1) return f0 + (f1 - f0) * EASE[ease ?? 'inOut'](clamp01((t - t0) / (t1 - t0)));
    }
    return track.at(-1)[1];
  };
}

// ---------------------------------------------------------------- boarding
/** The phases of the boarding, by start time (s). */
const BOARD_PHASES = Object.freeze([
  [0, 'settle'], // the walker's last step settles at the stance point
  [0.3, 'reach'], // the right hand goes down to the handle; the door is still shut
  [1.0, 'grip'], // the palm is on the handle; the fingers close
  [1.15, 'pull'], // the hand pulls: the door unlatches and opens 12 degrees
  [1.55, 'swing'], // let go: the door swings on while the rider steps back out of its way
  [2.35, 'step-in'], // round the door's edge into the gap between the body and the door, turning round
  [3.8, 'sit'], // knees bend, the head ducks, the hips sit on the cushion's edge
  [4.75, 'swing-in'], // scoot back, then a pivot: the legs lift over the sill into the footwell
  [6.0, 'slide'], // across the cushion to the seat
  [6.3, 'close'], // the right hand pulls the door shut by its armrest
  [7.13, 'settle-seat'], // let go, and settle into the occupants' seated pose
]);

export const VAULT = Object.freeze({ duration: 2.5, playbackRate: 1.18 });
export const VAULT_OUT = Object.freeze({ duration: 1.85, playbackRate: 1 });

export const BOARD = Object.freeze({
  /** Where the walker stops (feet centre, cab frame): beside the shut door, behind its handle. */
  stance: Object.freeze([1.33, 0, 1.08]),
  /** The walker's heading there, relative to car.heading: facing the door's rear, the handle at the right hand. */
  heading: -1.25,
  /** Animation seconds. The sim advances every door, audio and body key together at playbackRate. */
  duration: 7.8,
  playbackRate: 3.5,
  events: Object.freeze({
    contact: 1.0, // the palm reaches the handle
    latch: 1.15, // the door unlatches and starts to open (play a latch click)
    open: 2.9, // the door is fully open
    shut: 7.47, // the door shuts (play a door thunk)
  }),
  phases: BOARD_PHASES,
});

/** The door fraction while boarding (0 shut, 1 open 68 degrees). Exactly 0 before the hand pulls. */
export const boardDoor = doorTrack([
  [0, 0],
  [BOARD.events.latch, 0],
  [1.55, 0.18, 'inOut'], // the handle's pull: 12 degrees
  [BOARD.events.open, 1, 'inOut'], // let go: it swings on to the stop
  [6.7, 1],
  [7.13, 0.4, 'inOut'], // the armrest's pull
  [7.25, 0.4], // let go: the hand comes away
  [BOARD.events.shut, 0, 'in'], // and it swings shut
]);

// ---------------------------------------------------------------- alighting
const ALIGHT_PHASES = Object.freeze([
  [0, 'reach-lever'], // a look at the door; the right hand to the release lever
  [0.6, 'unlatch'],
  [0.75, 'push'], // the hand on the armrest pushes the door open
  [1.35, 'slide'], // to the cushion's edge
  [1.95, 'swing-out'], // a pivot: the legs over the sill, the feet on the ground
  [3.05, 'stand'], // lean, duck, stand up between the body and the door
  [4.15, 'step-out'], // two steps out behind the open door, turning to it
  [5.05, 'reach-door'], // the left hand to the door's rear edge
  [5.4, 'close'], // pull it round and let it go
  [6.15, 'turn'], // turn to walk away
]);

export const ALIGHT = Object.freeze({
  /** Where the walker reappears (feet centre, cab frame): just beyond the open door's rear edge, clear of its swing. */
  exit: Object.freeze([1.86, 0, 1.04]),
  /** The walker's heading there, relative to car.heading: away from the cab. */
  heading: Math.PI / 2,
  duration: 6.8,
  playbackRate: 3.3,
  events: Object.freeze({
    latch: 0.75, // the release lever pulled: the door unlatches
    open: 1.75,
    shut: 6.25,
  }),
  phases: ALIGHT_PHASES,
});

/** The door fraction while alighting. Exactly 0 until the lever is pulled. */
export const alightDoor = doorTrack([
  [0, 0],
  [ALIGHT.events.latch, 0],
  [1.3, 0.34, 'inOut'], // pushed by the armrest: 23 degrees
  [ALIGHT.events.open, 1, 'out'], // it swings on to the stop
  [5.4, 1],
  [5.95, 0.66, 'inOut'], // pulled round by its rear edge to 45 degrees
  [ALIGHT.events.shut, 0, 'in'], // let go: it swings shut
]);

function phaseOf(phases, t) {
  let name = phases[0][1];
  for (const [start, n] of phases) if (t >= start) name = n;
  return name;
}
/** The boarding phase at t (for the HUD, debug and tests). */
export function boardPhase(t) {
  return t >= BOARD.duration ? 'seated' : phaseOf(BOARD.phases, t);
}
/** The alighting phase at t. */
export function alightPhase(t) {
  return t >= ALIGHT.duration ? 'walking' : phaseOf(ALIGHT.phases, t);
}
/** The door fraction for a mode ('board' | 'alight') at t, or null for no mode. */
export function doorFor(mode, t) {
  return mode === 'vault' || mode === 'vault-out' ? 0 : mode === 'board' ? boardDoor(t) : mode === 'alight' ? alightDoor(t) : null;
}
/** True when the time step (t0, t1] crosses the event time `at` (for one-shot sounds). */
export function crossed(t0, t1, at) {
  return t0 < at && t1 >= at;
}
