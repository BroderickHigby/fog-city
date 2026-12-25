// Draws the parts that a big crash tears off (parts.mjs): one instanced mesh a kind, in the car's own paint, bent as
// they come off. Nothing is drawn while no part lies about.
import * as T from 'three';
import { warm } from '../load-time/warm.js';
import { knockedMatrix } from '../knockables/pose.js';
import { KINDS, PARTS } from './parts.mjs';

/** A sheet of metal standing on y = 0, bent by `bend(x, y, z)` -> [dx, dy, dz], the painted side up, dark below. */
function sheet([w, h, d], cells, bend, bare = false) {
  const g = new T.BoxGeometry(w, h * .45, d, ...cells).translate(0, h * .5, 0);
  const p = g.attributes.position, colors = new Float32Array(p.count * 3), n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), [a, b, c] = bend(x / w * 2, y, z / d * 2);
    const shade = bare || n.getY(i) > -.5 ? 1 : .13;
    p.setXYZ(i, x + a, Math.max(0, y + b), z + c);
    colors.fill(shade, i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new T.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
// (creases, not waves: a sharp fold here and there on a sheet that is nearly flat)
const crease = (v) => 1 - Math.min(1, Math.abs(v) * 2.6);
const fold = (x, z) => .75 * crease(x + .6 * z - .3) - .6 * crease(z - .5 * x + .45) + .12 * Math.sin(x * 9.3 - z * 7.9 + 1);
const SHAPES = {
  // (a bumper wraps round both corners and hangs bent on one side)
  bumper: () => sheet(KINDS.bumper.size, [16, 3, 2], (x, y, z) => [0, .05 * fold(x, y * 6) + .07 * Math.max(0, x) ** 2, .26 * Math.abs(x) ** 4 + .05 * fold(x * 1.4, y * 8)]),
  hood: () => sheet(KINDS.hood.size, [12, 1, 12], (x, y, z) => [0, .07 * fold(x, z) + .16 * Math.max(0, .35 - Math.abs(z + .1)) + .02, -.05 * x * x]),
  panel: () => sheet(KINDS.panel.size, [8, 1, 12], (x, y, z) => [.03 * fold(z, x), .07 * fold(x * .8, z) + .09 * x * x, 0]),
  cover: () => {
    const [w, h] = KINDS.cover.size, g = new T.CylinderGeometry(w / 2, w / 2 * .92, h, 24).toNonIndexed().translate(0, h / 2, 0), p = g.attributes.position;
    const colors = new Float32Array(p.count * 3);
    // (five open spokes, painted dark between)
    for (let i = 0; i < p.count; i += 3) {
      const a = Math.atan2((p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3, (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3);
      colors.fill(Math.cos(a * 5) > 0 ? 1 : .12, i * 3, i * 3 + 9);
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    return g;
  },
  mirror: () => { const [w, h, d] = KINDS.mirror.size; return sheet([w, h * 2, d], [4, 4, 3], (x, y, z) => [0, 0, z > 0 ? -.03 * (x * x) : .02]); },
};
const BARE = new T.Color('#a7adb2');

export function createPartsView(scene, parts) {
  const material = new T.MeshStandardMaterial({ vertexColors: true, metalness: .25, roughness: .38 });
  const meshes = new Map(), matrix = new T.Matrix4(), scale = new T.Matrix4(), color = new T.Color();
  for (const kind of Object.keys(KINDS)) {
    const mesh = new T.InstancedMesh(SHAPES[kind](), material, PARTS.most);
    mesh.name = 'wreck:' + kind; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true;
    mesh.setColorAt(0, BARE); mesh.count = 0; mesh.visible = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(mesh); meshes.set(kind, mesh); void warm(mesh);
  }
  let drawn = -1;
  return {
    /** Once a frame. */
    update() {
      if (drawn === parts.changes()) return;
      drawn = parts.changes();
      for (const m of meshes.values()) m.count = 0;
      parts.each((p) => {
        const m = meshes.get(p.kind), i = m.count++;
        m.setMatrixAt(i, knockedMatrix(p.body, matrix).multiply(scale.makeScale(p.size, p.size, p.size)));
        m.setColorAt(i, p.kind === 'cover' ? BARE : color.set(p.color));
      });
      for (const m of meshes.values()) { m.visible = m.count > 0; if (m.count) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
    },
  };
}
