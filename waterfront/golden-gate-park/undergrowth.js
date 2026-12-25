// Draws the bushes under the park's trees (undergrowth.mjs has the rules): leaf mounds as in the city parks, whole
// within NEAR_M and with fewer, larger sprays out to REACH_M, where they grow out of the ground. Two draws at most.
import * as T from 'three';
import { cullInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { bushGeometry, bushMaterial } from '../landscape/bush.js';
import { GREENS, PARK_FRAME, STEP, bushOf, bushesNear } from './undergrowth.mjs';

export const NEAR_M = 42, REACH_M = 180, LOW_REACH_M = 90, MOVED_M = 8;
const NEAR_SPRAYS = 90, FAR_SPRAYS = 26, NEAR_ROOM = 640, FAR_ROOM = 3200;
/** The bush models are 1.3 m in radius and 1 m high. */
const MODEL_RADIUS = 1.3;
const fileUrl = new URL('./undergrowth.bin', import.meta.url).href;

export function createUndergrowth(scene, ground, { low = false, frame = PARK_FRAME, file = fileUrl, name = 'Golden Gate Park' } = {}) {
  const x1 = frame.x0 + frame.columns * STEP, z1 = frame.z0 + frame.rows * STEP;
  const reach = low ? LOW_REACH_M : REACH_M, root = new T.Group(), views = scene?.isScene ? passCullFor(scene) : null;
  root.name = name + ' undergrowth'; root.visible = false; scene.add(root);
  let bits = null, asked = false, meshes = null, lastX = Infinity, lastZ = Infinity;
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color(), up = new T.Vector3(0, 1, 0);
  function build() {
    const look = bushMaterial(reach, { gone: true });
    meshes = [[NEAR_SPRAYS, NEAR_ROOM], [FAR_SPRAYS, FAR_ROOM]].map(([sprays, room], level) => {
      const mesh = new T.InstancedMesh(bushGeometry(sprays, true), look, room);
      mesh.name = name + ' undergrowth ' + (level ? 'far' : 'near'); mesh.count = 0; mesh.receiveShadow = true;
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(room * 3), 3);
      root.add(mesh); if (views) cullInstances(mesh, views);
      return mesh;
    });
  }
  function list(eye) {
    const counts = [0, 0];
    bushesNear(bits, eye.x, eye.z, reach, (i, k) => {
      const b = bushOf(i, k, frame), d = Math.hypot(b.x - eye.x, b.z - eye.z);
      if (d > reach) return;
      let level = d < NEAR_M && counts[0] < NEAR_ROOM ? 0 : 1;
      if (counts[level] >= meshes[level].instanceMatrix.count) return;
      const mesh = meshes[level], n = counts[level]++, g = GREENS[b.green], w = b.wide / MODEL_RADIUS;
      mesh.setMatrixAt(n, m.compose(p.set(b.x, ground(b.x, b.z) - 0.1, b.z), q.setFromAxisAngle(up, b.turn), s.set(w, b.height, w)));
      mesh.setColorAt(n, c.setRGB(g[0] * b.light, g[1] * b.light, g[2] * b.light));
    }, frame);
    meshes.forEach((mesh, level) => { mesh.count = counts[level]; mesh.visible = counts[level] > 0; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; });
  }
  return {
    root,
    update(eye) {
      const gap = Math.hypot(Math.max(frame.x0 - eye.x, 0, eye.x - x1), Math.max(frame.z0 - eye.z, 0, eye.z - z1), Math.max(0, eye.y - 200));
      if (gap < 700 && !asked) {
        asked = true;
        fetch(file).then((r) => { if (!r.ok) throw new Error('undergrowth ' + r.status); return r.arrayBuffer(); }).then((b) => { bits = new Uint8Array(b); }).catch((e) => console.warn('[undergrowth]', name, e));
      }
      root.visible = gap < reach;
      if (!root.visible || !bits || Math.hypot(eye.x - lastX, eye.z - lastZ) < MOVED_M) return;
      if (!meshes) build();
      lastX = eye.x; lastZ = eye.z; list(eye);
    },
    info: () => ({ near: meshes?.[0].count ?? 0, far: meshes?.[1].count ?? 0 }),
  };
}
