// One instanced mesh for everything of one shape: an event takes a block of it, puts its things where they are now, and
// gives the block back. One draw call a shape, and none while nobody uses it. All shapes share one material (colors baked in
// the vertices, tinted per instance), so the graphics chip compiles one program for all of them, once, before the first event.
import * as T from 'three';
import { speedState } from '../../look/speed-state.mjs';

const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3(), up = new T.Vector3(0, 1, 0), c = new T.Color(), ZERO = new T.Matrix4().makeScale(0, 0, 0);

/**
 * The speed blur of the high quality (look/speed-blur.js) smears what was elsewhere on the screen a frame ago, as it reckons from
 * the depth, and would take what hangs on the camera for things that fly past it. It leaves the cars alone: so for as long as
 * something hangs there, the place right in front of the camera is one of them (the list is made anew each frame).
 */
const front = { x: 0, y: 0, z: 0, heading: 0 };
function keepSharp(e) {
  front.x = e[12]; front.y = e[13] - 1.2; front.z = e[14]; front.heading = Math.atan2(-e[8], e[10]);
  if (speedState.cars.length && !speedState.cars.includes(front)) speedState.cars.splice(1, 0, front);
}

export function createPool({ scene, geometry, material, size, name, shadows = false }) {
  const mesh = new T.InstancedMesh(geometry, material, size);
  mesh.name = 'street:' + name;
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = shadows; // (in the shade of a house too: white things there shone as if the sun came through it)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  for (let i = 0; i < size; i++) { mesh.setMatrixAt(i, ZERO); mesh.setColorAt(i, c.setRGB(1, 1, 1)); }
  mesh.count = 0; mesh.visible = false;
  scene.add(mesh);
  const used = new Array(size).fill(false);
  let moved = false, tinted = false, hung = null;

  /** `n` instances of this shape in a row, all hidden, or null when so many are not free. (`from`: where they begin, for a shape
   *  whose instances have more to say than place and color: smoke.js.) */
  function take(n) {
    let from = -1;
    for (let i = 0, run = 0; i < size; i++) { run = used[i] ? 0 : run + 1; if (run === n) { from = i - n + 1; break; } }
    if (from < 0) return null;
    for (let i = from; i < from + n; i++) { used[i] = true; mesh.setColorAt(i, c.setRGB(1, 1, 1)); }
    moved = tinted = true;
    count();
    let free = false;
    return {
      n, from,
      /** Instance i at (x, y, z), turned (`turn`: a compass heading, or a quaternion [x, y, z, w]), sized (a number, or [x, y, z]). */
      put(i, x, y, z, turn = 0, size = 1) {
        if (free) return;
        if (typeof turn === 'number') q.setFromAxisAngle(up, -turn); else q.set(turn[0], turn[1], turn[2], turn[3]);
        if (typeof size === 'number') s.set(size, size, size); else s.set(size[0], size[1], size[2]);
        mesh.setMatrixAt(from + i, m.compose(p.set(x, y, z), q, s)); moved = true;
      },
      hide(i) { if (!free) { mesh.setMatrixAt(from + i, ZERO); moved = true; } },
      /** Tints instance i (its baked colors times this one): a name, a number, or [r, g, b], where more than 1 is brighter than its own color. */
      tint(i, color) { if (!free) { mesh.setColorAt(from + i, Array.isArray(color) ? c.setRGB(color[0], color[1], color[2]) : c.set(color)); tinted = true; } },
      free() {
        if (free) return;
        free = true;
        for (let i = from; i < from + n; i++) { used[i] = false; mesh.setMatrixAt(i, ZERO); }
        moved = true;
        count();
      },
    };
  }
  function count() { mesh.count = used.lastIndexOf(true) + 1; mesh.visible = mesh.count > 0; }
  return {
    mesh, take,
    /**
     * From now on this shape hangs on the camera: its things are put in the camera's own space (x right, y up, -z ahead, m) and
     * keep their place on the screen. (The events are stepped after the picture was drawn, so what flies along with the car in the
     * world would lag it by a frame.) No other camera sees them, and they cast no shadow.
     */
    hang(camera) {
      if (hung === camera) return;
      hung = camera;
      mesh.castShadow = false;
      mesh.onBeforeRender = (_renderer, _scene, eye) => {
        if (eye !== hung) { mesh.matrixWorld.copy(ZERO); return; }
        mesh.matrixWorld.copy(eye.matrixWorld);
        keepSharp(eye.matrixWorld.elements);
      };
    },
    /** Once a frame, after the events have put their things: what changed goes to the graphics chip. */
    flush() {
      if (moved) mesh.instanceMatrix.needsUpdate = true;
      if (tinted) mesh.instanceColor.needsUpdate = true;
      moved = tinted = false;
    },
    info: () => ({ used: used.filter(Boolean).length, size, draws: mesh.visible ? 1 : 0 }),
  };
}
