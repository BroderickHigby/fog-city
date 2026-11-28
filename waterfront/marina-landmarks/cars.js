// Parked cars for the grocery lot, from the game's vehicle models (public/models/vehicles/*.glb).
// Each model's many primitives are merged into two instanced meshes: the body paint (one colour per
// car) and everything else (glass, trim, wheels, lamps) with the source materials' colours baked
// into vertex colours. Five models cost ten draw calls however many cars are parked.
import * as T from 'three';

/** Float32 world-space copy of a mesh's triangles: positions, normals, one colour. */
function bake(mesh, colour, pos, nor, col) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal;
  const m = mesh.matrixWorld, nm = new T.Matrix3().getNormalMatrix(m);
  const v = new T.Vector3(), w = new T.Vector3();
  const index = g.index;
  const count = index ? index.count : p.count;
  for (let i = 0; i < count; i++) {
    const k = index ? index.getX(i) : i;
    v.set(p.getX(k), p.getY(k), p.getZ(k)).applyMatrix4(m);
    pos.push(v.x, v.y, v.z);
    if (n) { w.set(n.getX(k), n.getY(k), n.getZ(k)).applyMatrix3(nm).normalize(); nor.push(w.x, w.y, w.z); }
    else nor.push(0, 1, 0);
    col.push(colour.r, colour.g, colour.b);
  }
}

function geometry(pos, nor, col) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Split a loaded vehicle into { paint, rest } geometries in the model's own frame, and its lift. */
export function mergeVehicle(root) {
  root.updateMatrixWorld(true);
  const paint = [[], [], []], rest = [[], [], []];
  const white = new T.Color(1, 1, 1);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material?.name ?? '';
    if (name === 'paint') bake(o, white, ...paint);
    else bake(o, o.material?.color ?? white, ...rest);
  });
  const all = new T.Box3().setFromObject(root);
  return { paint: geometry(...paint), rest: geometry(...rest), lift: -all.min.y };
}

/**
 * Instanced parked cars under `parent`. `cars`: [{ x, z, heading, nudge, model, colour }].
 * `load(id)` resolves a vehicle root. Returns { meshes, count, error }.
 */
export async function parkCars(parent, cars, { load, ground, shadows, disposed }) {
  const byModel = new Map();
  for (const c of cars) { if (!byModel.has(c.model)) byModel.set(c.model, []); byModel.get(c.model).push(c); }
  const out = { meshes: [], count: 0, error: null };
  const paintMat = new T.MeshStandardMaterial({ roughness: 0.36, metalness: 0.2, envMapIntensity: 0.9 });
  paintMat.name = 'marina:car-paint';
  const restMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25, envMapIntensity: 0.8 });
  restMat.name = 'marina:car-parts';
  out.materials = [paintMat, restMat];
  const pose = new T.Object3D(), col = new T.Color();
  for (const [id, list] of byModel) {
    let root;
    try { root = await load(id); } catch (error) { out.error = String(error?.message ?? error); continue; }
    if (disposed()) return out;
    const merged = mergeVehicle(root);
    for (const [part, mat] of [['paint', paintMat], ['rest', restMat]]) {
      const mesh = new T.InstancedMesh(merged[part], mat, list.length);
      mesh.name = `marina:car:${id}:${part}`;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      list.forEach((c, i) => {
        pose.position.set(c.x + Math.sin(c.heading) * c.nudge, ground(c.x, c.z) + merged.lift + 0.06, c.z - Math.cos(c.heading) * c.nudge);
        pose.rotation.set(0, -c.heading, 0);
        pose.updateMatrix();
        mesh.setMatrixAt(i, pose.matrix);
        if (part === 'paint') mesh.setColorAt(i, col.set(c.colour));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      parent.add(mesh);
      out.meshes.push(mesh);
    }
    out.count += list.length;
  }
  return out;
}
