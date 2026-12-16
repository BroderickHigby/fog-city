// The electric air taxis over the city as the web game flies them: four closed loops of six
// aircraft (waterfront/air-taxis/routes.js, the game's own module, run here as it is: `lanes` and
// `flightPose`), drawn as waterfront/air-taxis/index.js picks them each frame (within 2,300 m of
// the camera) and as model.js's fleet draws each (the near body within 440 m, with its propeller
// discs; the far body beyond; the navigation lamps within 740 m; the two liveries by the
// aircraft's place in its loop). Both views are page code (three.js); their lines are copied here
// word for word over small stand-ins for three's Object3D and Vector3, and
// visionos/tests/drift-guard.spec-node.mjs fails when either file changes them.
// tools/game-air-taxis.mjs builds the aircraft's shapes from the game's own model code for the scene.
import { lanes, flightPose } from '../../waterfront/air-taxis/routes.js';

/**
 * One row an aircraft in sight: its loop (routes.js `lanes` order), its place in the loop, where it
 * flies, its turn as three's Euler in 'YXZ' order (x the climb, y the negated compass heading, z
 * the bank), whether it is near (model.js: the detailed body and the spinning propeller discs),
 * its livery (0 the teal accent, 1 the orange), whether its lamps are drawn, and the propeller
 * discs' turn (the fleet's one rotating texture, `seconds * 6.8` radians).
 */
export const AIR_TAXI_ROW = Object.freeze(['lane', 'index', 'x', 'y', 'z', 'ex', 'ey', 'ez', 'near', 'livery', 'lit', 'spin']);

/** The views' numbers (index.js and model.js), as the drive uses them: the full fleet, not the low-graphics one. */
export const AIR_TAXIS_VIEW = Object.freeze({
  /** index.js: `if (d<(low ? 1500**2 : 2300**2))`; the drive draws the full fleet. */
  low: false,
  /** How many aircraft fly: every loop's `count`. */
  count: lanes.reduce((n, lane) => n + lane.count, 0),
  /** The loops' order and how many each has, as the rows' `lane` and `index` count them. */
  lanes: lanes.map((lane) => ({ name: lane.name, count: lane.count })),
});

// (three's Vector3 and Object3D as the lines below use them: flightPose sets the place by
// component and the turn as an 'YXZ' Euler; index.js measures the camera's distance squared)
function vector() {
  return {
    x: 0, y: 0, z: 0,
    setComponent(index, value) { if (index === 0) this.x = value; else if (index === 1) this.y = value; else if (index === 2) this.z = value; return this; },
    distanceToSquared(v) { const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z; return dx * dx + dy * dy + dz * dz; },
  };
}
function object3d() {
  return { position: vector(), rotation: { x: 0, y: 0, z: 0, order: 'XYZ', set(x, y, z, order) { this.x = x; this.y = y; this.z = z; this.order = order; return this; } } };
}

/** The fleet; `pose(seconds, camera)` flies it to the page's time (s) and picks those in sight of `camera.position`. */
export function createAirTaxis() {
  const low = AIR_TAXIS_VIEW.low, props = !low;
  const pose = object3d();
  let rows = [], spin = 0;

  // model.js buildFleet's draw(pose, d2, id): which body, lamps and discs this aircraft takes
  function draw(pose, d2, id, lane) {
    const close=d2<440**2;
    const lit = d2<740**2;
    rows.push(lane, id, pose.position.x, pose.position.y, pose.position.z, pose.rotation.x, pose.rotation.y, pose.rotation.z, close ? 1 : 0, id%2, lit ? 1 : 0, close && props ? spin : 0);
  }

  return {
    lanes,
    /** index.js's frame: every loop's aircraft flown to `seconds`, those within the view's reach of the camera drawn. */
    pose(seconds, camera) {
      rows = [];
      // (model.js begin(seconds): `if(props)props.material.map.rotation=seconds*6.8;`)
      spin = seconds*6.8;
      lanes.forEach((lane, at) => {
        for (let i=0; i<lane.count; i++) {
          flightPose(pose,lane,seconds,i);
          const d=pose.position.distanceToSquared(camera.position);
          if (d<(low ? 1500**2 : 2300**2)) draw(pose,d,i,at);
        }
      });
    },
    /** The rows of the last pose (AIR_TAXI_ROW each). */
    packed: () => rows,
  };
}
