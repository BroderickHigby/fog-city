// The waypoint in the world: a light column with a ring where the player wants to go, seen over the roofs. Nothing on the road
// leads there: one arrow at the top of the screen points straight at it (../goal-arrow.mjs). Purple: no other marker in the
// game is (fares are green and gold, the playground's own kinds have their colours).
import * as T from 'three';
import { AIR_LITE } from '../air-perf/lite.js';
import { beamGeometry, createBeam, updateBeam } from '../light-beam.js';

const COLOUR = '#a56bff', COLUMN_H = 80;

export function createGoalColumn(scene, ground) {
  const root = new T.Group();
  root.name = 'playground-waypoint';
  root.visible = false;
  scene.add(root);
  const beam = createBeam(beamGeometry(COLUMN_H), COLOUR);
  const ring = new T.Mesh(new T.RingGeometry(4.2, 5.4, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: COLOUR, transparent: true, opacity: 0.85, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, fog: false, forceSinglePass: AIR_LITE }));
  ring.position.y = 0.15; ring.renderOrder = 5;
  root.add(beam, ring);
  let clock = 0, placed = false;

  /** `at` { x, z }: where the column stands. */
  function set(at) { root.position.set(at.x, ground(at.x, at.z), at.z); placed = true; }
  function clear() { placed = root.visible = false; }
  /** Each frame: `eye` the camera; `shown` false hides it (a run, a race, a fare). */
  function update(dt, eye, shown = true) {
    clock += dt;
    root.visible = shown && placed;
    if (!root.visible) return;
    updateBeam(beam, root.position.distanceTo(eye));
    ring.material.opacity = 0.6 + 0.3 * Math.sin(clock * 4);
  }

  return { set, clear, update, root, info: () => ({ shown: root.visible }) };
}
