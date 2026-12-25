// The robots in the crowd's own drawing (promenade/view.js calls this): the same bodies, near and far, with metal
// over them. Off a gun's use every call returns at once.
import { Vector3 } from 'three';
import { createPoser, robotPose, bonesOf } from './pose.js';
import { LOST, TUNE } from './uprising.mjs';
import { robotCrowd, robotMaterial, robotTime } from './skin.js';

/** Where a limb ends once it is gone, on a body far away: [part, to its right, up] (m; skin.js draws the limb in to there). */
const STUMPS = [['head', 0, 1.5], ['armR', .17, 1.4], ['armL', -.17, 1.4], ['legR', .1, .9], ['legL', -.1, .9]];

/** Before an attack their eyes flare, all together, faster and faster (k 0..1 through the warning). */
const glare = (k) => (k ? 1.2 + 1.3 * Math.max(0, Math.sin(26 * k * k + 6 * k)) : 0);

export function createCrowdRobots() {
  const poser = createPoser(), suits = new Map(), worn = [], at = new Vector3(), joint = new Vector3(), way = new Vector3(), none = [];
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
        const b = r.body; b.x = r.x; b.y = r.y - r.drop - (r.v > .5 && (r.lost & 48) && !r.drop ? .07 * Math.abs(Math.sin(time * 8 + r.id)) : 0); b.z = r.z; b.sunk = r.drop; b.heading = r.heading; b.v = b.groundSpeed = r.v;
        b.visible = r.phase !== 'down'; b.stare = r.phase === 'hunt' ? state.stare ?? 0 : 0; b.still = (state.t < state.quietTo || r.go > state.t) && !state.beaten && r.v < .8;
        // The gun in the arm: it opens in a third of a second and closes when the shots are done; each shot throws it up.
        const last = r.phase === 'aim' && r.fired ? r.t - TUNE.aim - (r.fired - 1) * TUNE.between : 9;
        b.open = Math.max(0, Math.min(1, (b.open ?? 0) + (r.phase === 'aim' && r.fired < TUNE.shots || last < .3 ? dt * 3.4 : -dt * 3)));
        b.recoil = Math.exp(-last * 9); b.charge = r.phase === 'aim' && r.fired < TUNE.shots ? Math.min(1, r.fired ? .6 : (r.t / TUNE.aim) ** 1.5) : b.recoil;
      }
    },
    /** A stiff walk: the clip runs in jerks. A sprint does not: its feet go by the clip. */
    pace: (r, dt) => dt * (r.v > 3.6 ? 1 : 1 + r.morph * .75 * Math.sin(time * 17 + r.id * 2.3)),
    near(root, r) {
      if (!root) return;
      let list = lists.get(root); if (!list) lists.set(root, list = meshesOf(root));
      if (r.morph > 0) for (const mesh of list) {
        const own = mesh.material, suit = suitOf(mesh);
        suit.userData.robot.value = r.morph; suit.userData.lost.value = r.lost; suit.userData.burn.value = r.fire; mesh.material = suit; worn.push([mesh, own]);
      }
      robotPose(poser, root, r, time);
      const b = bonesOf(root);
      if (r.lost) {
        root.updateWorldMatrix(true, true);
        for (const [part, bone, next] of [['head', b.neck ?? b.head, b.head], ['armR', b.upR, b.foreR], ['armL', b.upL, b.foreL], ['legR', b.legR, null], ['legL', b.legL, null]]) {
          if (!(r.lost & LOST[part]) || !bone) continue;
          joint.setFromMatrixPosition(bone.matrixWorld);
          if (next) way.setFromMatrixPosition(next.matrixWorld).sub(joint).normalize(); else way.set(0, -1, 0);
          poser.remove(bone); effects?.stump(joint, way, r.id, part);
        }
      }
      if (r.phase === 'turn' && effects?.changing) { root.updateWorldMatrix(true, true); for (const bone of [b.chest, b.head, b.foreR, b.foreL, b.spine]) if (bone) { at.setFromMatrixPosition(bone.matrixWorld); effects.changing(r, at, .2); } }
      if (r.morph < .55 || !effects) return;
      const fx = Math.sin(r.heading), fz = -Math.cos(r.heading), size = .017 * Math.min(1, (r.morph - .55) * 4) * (.9 + .1 * Math.sin(time * 9 + r.id)) * (1 + .4 * glare(r.body.stare)); // (so near they are eyes, not lamps)
      if (r.body.open > .02 && b.handR && b.foreR && !(r.lost & LOST.armR)) {
        at.setFromMatrixPosition(b.handR.matrixWorld); way.setFromMatrixPosition(b.foreR.matrixWorld).sub(at).normalize().negate();
        effects.arm(at, way, r.body.open, r.body.charge, r.body.recoil);
      }
      if (!(r.lost & LOST.head)) for (const bone of [b.eyeR, b.eyeL]) if (bone) { at.setFromMatrixPosition(bone.matrixWorld); effects.eye(at.x + fx * .012, at.y, at.z + fz * .012, size); }
    },
    far(mesh, i, r, x, y, z, height) {
      mesh.geometry.getAttribute('vatLook').setW(i, r.lost * 2 + r.morph);
      if (r.morph < .55 || !effects) return;
      const fx = Math.sin(r.heading), fz = -Math.cos(r.heading);
      for (const [part, right, up] of STUMPS) if (r.lost & LOST[part]) { way.set(-fz * right * 5, up > 1.45 ? 1 : up < 1 ? -1 : -.2, fx * right * 5).normalize(); effects.stump(joint.set(x - fz * right, y + up * height, z + fx * right), way, r.id, part); }
      if (r.body.open > .02 && !(r.lost & LOST.armR)) { way.set(fx, 0, fz); effects.arm(at.set(x + fx * .45 - fz * .18, y + 1.34 * height, z + fz * .45 + fx * .18), way, r.body.open, r.body.charge, r.body.recoil); }
      if (!(r.lost & LOST.head)) for (const s of [-.034, .034]) effects.eye(x + fx * .11 - fz * s, y + 1.64 * height, z + fz * .11 + fx * s, .026 * (1 + glare(r.body.stare)));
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
