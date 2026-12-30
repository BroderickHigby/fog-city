// The guard at the Presidio Terrace gate: one of the game's skinned crowd bodies (park-life/near-bodies.js, the
// outfit with the light blue shirt, dark tie and dark trousers), with a navy peaked cap and a gilt cap badge. He stands
// beside the booth's door on the north curb, inside the booth's solid footprint (site.mjs BOOTH_SOLID): no car can
// reach him. He watches the road, turns to a car or a walker that comes within 35 m, and raises a hand to one that
// is within 15 m and slow. Drawn only within 140 m of the camera; the outfit loads the first time he is near.
import * as T from 'three';
import { createNearBodies } from '../park-life/near-bodies.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { guardPlan, stepGuard } from './watch.mjs';

/** The outfit: shirt and tie (models/crowd/Male_Adult_08). Its seed picks it through near-bodies' outfitOf. */
export const GUARD_OUTFIT = 'models/crowd/Male_Adult_08.glb';
const seedFor = (url) => CROWD_FILES.indexOf(url) * 8 + 8 * CROWD_FILES.length * 37;
export const DRAW_M = 140;

/** The cap, in the crowd bodies' bind frame at the ear centre (headphones.js): y up, the face toward -z, metres.
 *  An x of 0.126 is the head's half width plus 2.4 cm there (headphoneMount scales x to the head). */
function capGeometry() {
  const parts = [];
  const add = (geometry, color, matrix) => { geometry.applyMatrix4(matrix); const n = geometry.attributes.position.count; geometry.setAttribute('color', new T.Float32BufferAttribute(Array.from({ length: n }, () => color).flat(), 3)); parts.push(geometry.toNonIndexed()); };
  const navy = [0.022, 0.03, 0.06], band = [0.008, 0.008, 0.01], gilt = [0.55, 0.4, 0.14], peak = [0.006, 0.006, 0.008];
  const M = (x, y, z, sx = 1, sy = 1, sz = 1, rx = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, 0, 0)), new T.Vector3(sx, sy, sz));
  // the band round the head, the crown flaring out to a flat top a little forward, the peak over the eyes
  add(new T.CylinderGeometry(1, 1, 1, 18, 1, true), band, M(0, 0.072, 0.004, 0.128, 0.05, 0.118));
  add(new T.CylinderGeometry(1, 0.98, 1, 18, 1, true), navy, M(0, 0.128, -0.006, 0.148, 0.062, 0.14));
  add(new T.CircleGeometry(1, 18).rotateX(-Math.PI / 2), navy, M(0, 0.159, -0.01, 0.148, 1, 0.14));
  add(new T.CircleGeometry(1, 18, Math.PI, Math.PI).rotateX(Math.PI / 2), peak, M(0, 0.05, -0.1, 0.118, 1, 0.085, 0.32));
  add(new T.BoxGeometry(0.03, 0.034, 0.008), gilt, M(0, 0.104, -0.131));
  const merged = new T.BufferGeometry();
  const pos = [], nrm = [], col = [];
  for (const g of parts) { g.computeVertexNormals(); pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array); col.push(...g.attributes.color.array); }
  merged.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  merged.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  merged.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  merged.computeBoundingSphere();
  return merged;
}

export function createGuard(scene, { ground }) {
  const group = new T.Group();
  group.name = 'presidio terrace guard';
  scene.add(group);
  const near = createNearBodies(group, 1);
  const plan = guardPlan(ground);
  const member = { seed: seedFor(GUARD_OUTFIT), kind: 'adult', role: 'guard', d: bodyDims({ height: 1.8, build: 0.45 }), tone: 0.42 };
  const e = { m: member, wx: plan.feet.x, wy: plan.feet.y, wz: plan.feet.z, wh: plan.rest, pose: null };
  const cap = new T.Mesh(capGeometry(), new T.MeshStandardMaterial({ name: 'presidio-terrace:cap', vertexColors: true, roughness: 0.55, side: T.DoubleSide }));
  cap.name = 'presidio terrace guard cap';
  cap.matrixAutoUpdate = false; cap.visible = false; cap.frustumCulled = false;
  group.add(cap);
  let state = stepGuard(null, plan, null, 0), drawn = false;
  const mount = new T.Matrix4();

  return {
    group,
    /** Each frame: dt seconds, the player { x, z, speed? } (car or walker), the camera position. */
    update(dt, player, viewer) {
      near.begin();
      const dist = viewer ? Math.hypot(viewer.x - plan.feet.x, viewer.z - plan.feet.z) : Infinity, far = dist > DRAW_M;
      drawn = false;
      if (!far) {
        e.dist = dist; // (near-bodies lends another outfit only close up, by this distance)
        state = stepGuard(state, plan, player, dt);
        if (near.choose([e]).has(e)) {
          e.wh = state.heading; e.pose = state.pose;
          near.draw(e, solvePose(member.d, state.pose));
          drawn = true;
        }
      }
      near.end(dt);
      cap.visible = drawn && near.headphones(member, mount) !== null;
      if (cap.visible) cap.matrix.copy(mount);
    },
    info: () => ({ drawn, waving: state.wave > 0.5, watching: state.watching, heading: +state.heading.toFixed(3), feet: plan.feet, near: near.info() }),
    dispose() { group.removeFromParent(); cap.geometry.dispose(); cap.material.dispose(); },
  };
}
