// Draws the trash that spills from a struck bin (knocks.mjs SPILL): a tied bag, paper cups, crumpled paper and a
// takeout box, one instanced mesh a kind. Nothing is made until the first bin is struck.
import * as T from 'three';
import { SPILL } from './knocks.mjs';
import { knockedMatrix } from './pose.js';

function crumple(geometry, amount) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // (by place, so the corners that triangles share stay together)
    const n = Math.sin(p.getX(i) * 91 + p.getY(i) * 57 + p.getZ(i) * 133) * amount;
    p.setXYZ(i, p.getX(i) * (1 + n), p.getY(i) * (1 + n), p.getZ(i) * (1 + n));
  }
  geometry.computeVertexNormals();
  return geometry;
}
const SHAPES = {
  'spill-bag': () => [crumple(new T.IcosahedronGeometry(0.17, 2).scale(1, 0.78, 0.9), 0.12).translate(0, 0.13, 0), { color: 0x16181a, roughness: 0.42 }],
  'spill-cup': () => [new T.CylinderGeometry(0.045, 0.032, 0.13, 12).translate(0, 0.065, 0), { color: 0xe9e4d8, roughness: 0.8 }],
  'spill-paper': () => [crumple(new T.IcosahedronGeometry(0.066, 1), 0.3).translate(0, 0.055, 0), { color: 0xd9d4c4, roughness: 0.95 }],
  'spill-box': () => [new T.BoxGeometry(0.3, 0.055, 0.3).translate(0, 0.03, 0), { color: 0xa9825a, roughness: 0.9 }],
};

export function createSpillView(scene, knocks) {
  const meshes = new Map(), matrix = new T.Matrix4();
  let drawn = -1, shown = 0;
  function make() {
    for (const kind of new Set(SPILL.kinds)) {
      const [geometry, look] = SHAPES[kind]();
      const mesh = new T.InstancedMesh(geometry, new T.MeshStandardMaterial(look), SPILL.most);
      // (from none: the frame that makes them counts its pieces up from 0, else all SPILL.most stand at the origin)
      mesh.count = 0;
      mesh.name = kind; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
      scene.add(mesh); meshes.set(kind, mesh);
    }
  }
  return {
    /** Once a frame. */
    update() {
      if (drawn === knocks.changes() && !(shown && knocks.moving())) return;
      drawn = knocks.changes(); shown = 0;
      for (const m of meshes.values()) m.count = 0;
      knocks.spilled((kind, body) => {
        if (!meshes.size) make();
        const m = meshes.get(kind);
        if (m.count < SPILL.most) { m.setMatrixAt(m.count++, knockedMatrix(body, matrix)); shown++; }
      });
      for (const m of meshes.values()) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; }
    },
    count: () => shown,
  };
}
