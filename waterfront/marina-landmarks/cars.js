// Parked cars for the grocery lot and Coit Tower, from the game's vehicle models.
// Each model's many primitives are merged into two instanced meshes: the body paint (one colour per
// car) and everything else (glass, trim, wheels, lamps) with the source materials' colours baked
// into vertex colours. Five models cost ten draw calls however many cars are parked.
// Far tier: where the fleet ships a far file (<id>.lod2.glb, about 850 triangles against 6,000), a
// car more than the fleet's far edge (fleet-tiers.mjs, 90 m) from the viewer is drawn from it, as a
// traffic car at that distance is: one more instanced mesh per model, the lot's cars split between
// the two by setViewer(x, z, dy).
import * as T from 'three';
import { PLAIN_FINISH } from '../taxi-lighting/fleet-materials.js';
import { FLEET_TIER_EDGES_M, FLEET_TIER_HYSTERESIS_M } from '../fleet-tiers.mjs';
import { fleetFarFade } from '../pop-in-fade/index.js';

/** Float32 world-space copy of a mesh's triangles: positions, normals and baked colours. */
function bake(mesh, colour, pos, nor, col) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal;
  const m = mesh.matrixWorld, nm = new T.Matrix3().getNormalMatrix(m);
  const v = new T.Vector3(), w = new T.Vector3();
  const index = g.index, tint = mesh.material?.vertexColors && g.attributes.color;
  const count = index ? index.count : p.count;
  for (let i = 0; i < count; i++) {
    const k = index ? index.getX(i) : i;
    v.set(p.getX(k), p.getY(k), p.getZ(k)).applyMatrix4(m);
    pos.push(v.x, v.y, v.z);
    if (n) { w.set(n.getX(k), n.getY(k), n.getZ(k)).applyMatrix3(nm).normalize(); nor.push(w.x, w.y, w.z); }
    else nor.push(0, 1, 0);
    if (tint) col.push(colour.r * tint.getX(k), colour.g * tint.getY(k), colour.b * tint.getZ(k));
    else col.push(colour.r, colour.g, colour.b);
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

/** The far file's one textured mesh in the model's own frame (uv kept), its material and its lift; null otherwise. */
export function farVehicle(root) {
  if (!root) return null;
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (meshes.length !== 1) return null;
  const [mesh] = meshes;
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingSphere();
  const material = mesh.material.clone();
  material.color?.setRGB(1, 1, 1);
  material.name = 'marina:car-far';
  fleetFarFade(material); // (no band here: the fleet's far paint keeps one program with the parked cars' copies)
  const all = new T.Box3().setFromObject(root);
  return { geometry, material, lift: -all.min.y };
}

/** Far tier for a car `d` m from the viewer, given its last tier (hysteresis as the street fleet). */
export function lotTier(d, far) {
  const edge = FLEET_TIER_EDGES_M[1], pad = FLEET_TIER_HYSTERESIS_M[1];
  return far ? d > edge - pad : d > edge + pad;
}

// Use the fleet's actual single-mesh far file. The opening grid's starter
// can be a multi-part model. A custom loader opts in to its own far tier.
async function loadModel(id) {
  return (await import('../family-models.js')).vehicleFamily(id);
}
async function loadDistant(id) {
  const tiers = await (await import('../family-models.js')).vehicleFamilyTiers(id);
  return tiers.far !== tiers.mid ? tiers.far : null;
}

/**
 * Instanced parked cars under `parent`. `cars`: [{ x, z, heading, nudge, model, colour }].
 * An optional car.pose is the road-level matrix shared by all parts and tiers.
 * `load(id)` resolves a vehicle root; `loadFar(id)` (optional) its far-tier root or null.
 * Returns { meshes, count, models, error, refresh(), setViewer(x, z, dy = 0) }.
 */
export async function parkCars(parent, cars, { load = loadModel, loadFar = load === loadModel ? loadDistant : null, ground, shadows, disposed }) {
  const byModel = new Map();
  for (const c of cars) { if (!byModel.has(c.model)) byModel.set(c.model, []); byModel.get(c.model).push(c); }
  const out = { meshes: [], count: 0, error: null, models: new Set() };
  const paintMat = new T.MeshStandardMaterial({ ...PLAIN_FINISH, envMapIntensity: 0.9 });
  paintMat.name = 'marina:car-paint';
  const restMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25, envMapIntensity: 0.8 });
  restMat.name = 'marina:car-parts';
  out.materials = [paintMat, restMat];
  const pose = new T.Object3D(), col = new T.Color();
  const sets = [];
  const place = (mesh, i, c, lift) => {
    if (c.pose) {
      // Normalize each model's tyre bottoms in its own frame before tilting it.
      pose.matrix.makeTranslation(0, lift, 0).premultiply(c.pose);
    } else {
      pose.position.set(c.x + Math.sin(c.heading) * c.nudge, ground(c.x, c.z) + lift + 0.06, c.z - Math.cos(c.heading) * c.nudge);
      pose.rotation.set(0, -c.heading, 0);
      pose.updateMatrix();
    }
    mesh.setMatrixAt(i, pose.matrix);
    if (mesh.instanceColor || mesh.userData.painted) mesh.setColorAt(i, col.set(c.colour));
  };
  const write = (set) => {
    let n = 0, f = 0;
    set.list.forEach((c, k) => {
      if (c.hidden) return;
      if (set.far && set.isFar[k]) place(set.far, f++, c, set.farLift);
      else { for (const m of set.near) place(m, n, c, set.lift); n++; }
    });
    for (const m of [...set.near, ...(set.far ? [set.far] : [])]) {
      m.count = m === set.far ? f : n;
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  };
  for (const [id, list] of byModel) {
    let root;
    try { root = await load(id); } catch (error) { out.error = String(error?.message ?? error); continue; }
    if (disposed()) return out;
    let far = null;
    if (loadFar) { try { far = farVehicle(await loadFar(id)); } catch { far = null; } }
    if (disposed()) return out;
    const merged = mergeVehicle(root);
    const set = { list, near: [], far: null, lift: merged.lift, farLift: far?.lift ?? 0, isFar: list.map(() => false) };
    for (const [part, mat] of [['paint', paintMat], ['rest', restMat]]) {
      const mesh = new T.InstancedMesh(merged[part], mat, list.length);
      mesh.name = `marina:car:${id}:${part}`;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      mesh.userData.painted = part === 'paint';
      set.near.push(mesh);
    }
    if (far) {
      const mesh = new T.InstancedMesh(far.geometry, far.material, list.length);
      mesh.name = `marina:car:${id}:far`;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      mesh.userData.painted = true;
      set.far = mesh;
      out.materials.push(far.material);
    }
    write(set);
    for (const m of [...set.near, ...(set.far ? [set.far] : [])]) { parent.add(m); out.meshes.push(m); }
    sets.push(set);
    out.models.add(id);
    out.count += list.length;
  }
  // A lot can share these records with the kerb simulation. Compact both
  // tiers together after a car moves or leaves, even for a stationary viewer.
  out.refresh = () => sets.forEach(write);
  /** dy is the viewer's height relative to the lot, when known. */
  out.setViewer = (x, z, dy = 0) => {
    for (const set of sets) {
      if (!set.far) continue;
      let changed = false;
      set.list.forEach((c, k) => {
        const t = lotTier(Math.hypot(c.x - x, dy, c.z - z), set.isFar[k]);
        if (t !== set.isFar[k]) { set.isFar[k] = t; changed = true; }
      });
      if (changed) write(set);
    }
  };
  return out;
}
