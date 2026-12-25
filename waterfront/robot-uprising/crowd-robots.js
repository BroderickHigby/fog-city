// The robots in the crowd's own drawing (promenade/view.js calls this): the same bodies, near and far, with metal
// over them. Off a gun's use every call returns at once.
import { Vector3 } from 'three';
import { createPoser, robotPose, bonesOf } from './pose.js';
import { TUNE } from './uprising.mjs';
import { robotCrowd, robotMaterial, robotTime } from './skin.js';

export function createCrowdRobots() {
  const poser = createPoser(), suits = new Map(), worn = [], at = new Vector3(), way = new Vector3(), none = [];
  let state = null, effects = null, time = 0;
  /** A robot's material for a mesh: one copy a body, made again when the crowd has dressed the body otherwise. */
  function suitOf(mesh) {
    let suit = suits.get(mesh);
    if (suit && suit.userData.from === mesh.material) return suit;
    suit?.dispose();
    suits.set(mesh, suit = robotMaterial(mesh.material));
    return suit;
  }
  const meshesOf = (root) => { const out = []; root.traverse((o) => { if (o.isMesh && o.material?.isMeshStandardMaterial) out.push(o); }); return out; };
  const lists = new WeakMap();
  return {
    attach(uprising, fx) { state = uprising; effects = fx; },
    farMaterial: robotCrowd,
    has: (id) => Boolean(state?.robots.size) && state.robots.has(id),
    list: () => (state?.robots.size ? state.robots.values() : none),
    /** Before the crowd poses its bodies: last frame's bones and clothes back, and where every robot is now. */
    begin(dt) {
      if (worn.length) { for (const [mesh, own] of worn) mesh.material = own; worn.length = 0; }
      poser.begin();
      if (!state?.robots.size) return;
      time += dt; robotTime.value = time % 1000;
      effects?.beginEyes();
      for (const r of state.robots.values()) {
        const b = r.body; b.x = r.x; b.y = r.y; b.z = r.z; b.heading = r.heading; b.v = b.groundSpeed = r.v;
        b.visible = r.phase !== 'down';
        // The gun in the arm: it opens in a third of a second and closes when the shots are done; each shot throws it up.
        const last = r.phase === 'aim' && r.fired ? r.t - TUNE.aim - (r.fired - 1) * TUNE.between : 9;
        b.open = Math.max(0, Math.min(1, (b.open ?? 0) + (r.phase === 'aim' && r.fired < TUNE.shots || last < .3 ? dt * 3.4 : -dt * 3)));
        b.recoil = Math.exp(-last * 9); b.charge = r.phase === 'aim' && r.fired < TUNE.shots ? Math.min(1, r.fired ? .6 : (r.t / TUNE.aim) ** 1.5) : b.recoil;
      }
    },
    /** A stiff walk: the clip runs in jerks. */
    pace: (r, dt) => dt * (1 + r.morph * .75 * Math.sin(time * 17 + r.id * 2.3)),
    near(root, r) {
      if (!root) return;
      let list = lists.get(root); if (!list) lists.set(root, list = meshesOf(root));
      if (r.morph > 0) for (const mesh of list) {
        const own = mesh.material, suit = suitOf(mesh);
        suit.userData.robot.value = r.morph; mesh.material = suit; worn.push([mesh, own]);
      }
      robotPose(poser, root, r, time);
      if (r.morph < .55 || !effects) return;
      const b = bonesOf(root), fx = Math.sin(r.heading), fz = -Math.cos(r.heading), size = .017 * Math.min(1, (r.morph - .55) * 4) * (.9 + .1 * Math.sin(time * 9 + r.id));
      if (r.body.open > .02 && b.handR && b.foreR) {
        at.setFromMatrixPosition(b.handR.matrixWorld); way.setFromMatrixPosition(b.foreR.matrixWorld).sub(at).normalize().negate();
        effects.arm(at, way, r.body.open, r.body.charge, r.body.recoil);
      }
      for (const bone of [b.eyeR, b.eyeL]) if (bone) { at.setFromMatrixPosition(bone.matrixWorld); effects.eye(at.x + fx * .012, at.y, at.z + fz * .012, size); }
    },
    far(mesh, i, r, x, y, z, height) {
      mesh.geometry.getAttribute('vatLook').setW(i, r.morph);
      if (r.morph < .55 || !effects) return;
      const fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
      if (r.body.open > .02) { way.set(fx, 0, fz); effects.arm(at.set(x + fx * .45 - fz * .18, y + 1.34 * height, z + fz * .45 + fx * .18), way, r.body.open, r.body.charge, r.body.recoil); }
      for (const s of [-.034, .034]) effects.eye(x + fx * .11 - fz * s, y + 1.64 * height, z + fz * .11 + fx * s, .026);
    },
    /** Compiles ahead, one body a call: returns whether there is more to do. `compile(objects)` starts the work. */
    warm(groups, compile) {
      for (const group of groups) for (const root of group.children) {
        let todo = null;
        root.traverse((o) => { if (!todo && o.isSkinnedMesh && o.material?.isMeshStandardMaterial && !suits.has(o)) todo = o; });
        if (!todo) continue;
        const own = todo.material; todo.material = suitOf(todo);
        try { compile([todo]); } finally { todo.material = own; }
        return true;
      }
      return false;
    },
    dispose() { for (const m of suits.values()) m.dispose(); suits.clear(); },
  };
}
