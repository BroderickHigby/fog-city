// The battery packs as they are seen: a lit cell that floats, turns and bobs in a soft column of light, so that it is found
// from far away by day and at night. One draw for all; the columns go with the bolts of light (effects.js).
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PACK } from './packs.mjs';

const CASE = [.05, .06, .07], RIM = [.62, .64, .67], LIT = [.25, 1.9, 2.9], TINT = [.10, .52, .75]; // (the color of the charge in the gun and on the screen)
function part(geometry, tint, y = 0) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set(tint, i * 3);
  g.deleteAttribute('uv'); g.setAttribute('color', new T.BufferAttribute(c, 3)); return g.translate(0, y, 0);
}
const drum = (r, h, y, tint, r2 = r) => part(new T.CylinderGeometry(r2, r, h, 20), tint, y);
export function createPacksView(effects) {
  // (its light is vertex color over 1, like the guns' cells: no light of its own)
  const material = new T.MeshStandardMaterial({ vertexColors: true, metalness: .55, roughness: .34 });
  const bars = [0, 1, 2, 3].map((i) => part(new T.BoxGeometry(.045, .5, .045), RIM).translate(Math.cos(i * Math.PI / 2) * .225, 0, Math.sin(i * Math.PI / 2) * .225));
  const geometry = mergeGeometries([drum(.185, .5, 0, LIT), drum(.24, .10, -.29, CASE), drum(.24, .10, .29, CASE, .2), drum(.10, .07, .37, RIM), drum(.205, .03, .11, CASE), drum(.205, .03, -.11, CASE), ...bars]);
  const mesh = new T.InstancedMesh(geometry, material, PACK.many + 1), o = new T.Object3D(), a = new T.Vector3(), b = new T.Vector3();
  mesh.name = 'uprising:packs'; mesh.frustumCulled = false; mesh.castShadow = true; mesh.count = 0; mesh.visible = false; effects.group.add(mesh);
  return {
    frame(list, time) {
      mesh.count = list.length; mesh.visible = effects.more = list.length > 0;
      list.forEach((k, i) => {
        const grown = Math.min(1, k.t / .4), beat = .75 + .25 * Math.sin(time * 4 + k.id);
        o.position.set(k.x, k.y + PACK.up + Math.sin(time * 1.9 + k.id * 2) * .12, k.z); o.rotation.set(.22, time * 1.5 + k.id, 0); o.scale.setScalar(1.5 * grown * (2 - grown)); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
        effects.beam(a.set(k.x, k.y + .05, k.z), b.set(k.x, k.y + 9 * grown, k.z), .8, TINT[0] * beat, TINT[1] * beat, TINT[2] * beat);
      });
      if (list.length) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
