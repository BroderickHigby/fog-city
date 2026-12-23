// The Bay's boats as the web game moves and poses them: the ferries, container ships, sloops and
// motor launches on their fixed lanes (waterfront/bay-water/lanes.mjs, the game's own module, run
// here as it is), posed as waterfront/bay-water/boats.js poses them each frame, and the catamaran
// lying at the Ferry Building's downtown float, rocked as waterfront/ferries/index.js rocks it.
// Both views are page code (three.js); their pose lines are copied here word for word over small
// stand-ins for three's Euler and Vector3, and visionos/tests/drift-guard.spec-node.mjs fails when
// either file changes them. tools/game-boats.mjs builds the boats' shapes from the game's own
// model code for the scene.
import { LANES, SIZE, laneTrack, boatState } from '../../waterfront/bay-water/lanes.mjs';

/** The boats' kinds, as the rows name them. */
export const BOAT_KINDS = Object.freeze({ ferry: 0, ship: 1, sail: 2, motor: 3 });

/**
 * One row a boat: its kind, which boat of the lanes it is (LANES order; the catamaran at the float
 * is DOCKED_LANE), where it floats, its turn as three's Euler in 'YXZ' order (x, y, z: pitch, the
 * negated compass heading, heel and roll), its scale (the view grows a far sloop or launch so it
 * stays a few pixels long from the air), for a sloop the tack its sails stand on (+1 the wind
 * over the starboard side, the sails to port; -1 the other; 0 for other boats), and its speed in
 * m/s as lanes.mjs boatState gives it (a pingpong lane's boat turns at its ends at 0.15 of its
 * lane's speed; 0 for the catamaran lying at its float). The speed is what the bay's water reads
 * to draw the boat's wake (bay-water/index.js wakesFrom: `B[n].set(s.length, s.speed, s.beam,
 * s.wake)`, the rest from the kind's SIZE and the row's place and heading).
 */
export const BOAT_ROW = Object.freeze(['kind', 'lane', 'x', 'y', 'z', 'ex', 'ey', 'ez', 'scale', 'tack', 'speed']);

/** The catamaran at the downtown float (ferries/index.js `downtown`), after the lanes' boats. */
export const DOCKED_LANE = LANES.length;

/**
 * The views' numbers. boats.js draws every lane's boat at all distances (its meshes are not
 * frustum-culled); ferries/index.js shows the catamaran within `dockedM` of the scenery's viewer.
 * The game also has a second catamaran on the Giants Promenade float, seen within 1,750 m of its
 * channel off Mission Bay: the drive's course comes no nearer than about 1.8 km (route metre 0).
 */
export const BOATS_VIEW = Object.freeze({
  /** ferries/index.js: `downtown.visible=Math.hypot(car.x-182,car.z-29)<1750;` */
  dockedM: 1750,
  /** The game's navigation lights are lit only when the sun is down; the drive is by day. */
  lit: false,
});

// (three's Euler and Vector3 as the lines below use them: set, and for the catamaran its fields)
function euler() { return { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }; }
function vector() { return { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }; }

/** The boats on their lanes and the catamaran at its float; `pose(t, eye)` poses them at the page's time t (s). */
export function createBoats() {
  const lanes = LANES.map((lane) => ({ lane, track: lane.mode === 'pingpong' ? laneTrack(lane) : null }));
  const e = euler(), v = vector(), s = vector();
  // (ferries/index.js: the catamaran's place and turn at its float, set once)
  const downtown = { position: vector(), rotation: euler(), visible: true };
  downtown.position.set(182,.09,29); downtown.rotation.y=-.92;
  let rows = [];

  /** boats.js update(t, night, eye): every lane's boat; eye is the camera's place. */
  function lanesAt(t, eye) {
    const next = { ferry: 0, ship: 0, sail: 0, motor: 0 };
    lanes.forEach(({ lane, track }, index) => {
      const st = boatState(lane, t, track);
      const kind = lane.kind, size = SIZE[kind], i = next[kind]++;
      const phase = i * 1.7 + lane.id.length;
      const heel = kind === 'sail' ? 0.2 * st.tack : 0;
      e.set(0.006 * Math.sin(t * 0.8 + phase) * (kind === 'ship' ? 0.3 : 1), -st.heading, heel + 0.01 * Math.sin(t * 0.63 + phase));
      const bob = kind === 'ship' ? 0 : 0.05 * Math.sin(t * 1.1 + phase);
      v.set(st.x, bob + (kind === 'ferry' ? 0.09 : 0), st.z);
      const grow = eye && (kind === 'sail' || kind === 'motor') ? Math.min(1.8, Math.max(1, Math.hypot(st.x - eye.x, st.z - eye.z, eye.y) / 1400)) : 1;
      s.set(grow, grow, grow);
      rows.push(BOAT_KINDS[kind], index, v.x, v.y, v.z, e.x, e.y, e.z, s.x, kind === 'sail' ? st.tack : 0, st.speed);
    });
  }

  /** ferries/index.js update(car, seconds): the catamaran at the downtown float. */
  function dockedAt(car, seconds) {
    downtown.visible=Math.hypot(car.x-182,car.z-29)<1750;
    downtown.position.y=.10+.055*Math.sin(seconds*1.03);
    downtown.rotation.z=.005*Math.sin(seconds*.86);
    // (an Object3D turns in 'XYZ' order; with no turn about x that is the rows' 'YXZ')
    if (downtown.visible) rows.push(BOAT_KINDS.ferry, DOCKED_LANE, downtown.position.x, downtown.position.y, downtown.position.z,
      downtown.rotation.x, downtown.rotation.y, downtown.rotation.z, 1, 0, 0);
  }

  return {
    /**
     * Pose them all at the page's time `t` (seconds: main.js's `seconds` for the catamaran, the bay's
     * own clock for the others; both run from the page's start). `eye` is the camera's place, `car`
     * the scenery's viewer.
     */
    pose(t, eye, car) {
      rows = [];
      lanesAt(t, eye);
      dockedAt(car, t);
    },
    /** BOAT_ROW rows, one a boat in sight. */
    packed: () => rows,
    lanes: LANES.length,
  };
}
