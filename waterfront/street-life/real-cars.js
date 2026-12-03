// Real car models for the street-life parked cars nearest the viewer (parked-cars-2).
// Within REAL_CAR_RANGE_M of the camera, the nearest REAL_CAR_MAX kerb cars are drawn from the
// game's own fleet models (public/models/waterfront-fleet/<id>.glb, the middle tier, about 6,000
// triangles: under the 15,000 near budget) instead of the kit's box car. The kit car stays beyond.
// Each model is merged once into four instanced meshes in a car frame (nose +z, wheels on y = 0):
//   paint  - the body, clear-coat paint, one colour per car (the kit plan's paint share);
//   parts  - trim, plastic, alloy rims, tyres, interior (the fleet's shared atlas, colours baked);
//   lamps  - head and tail lamps and other untextured parts (colours baked, not lit when parked);
//   glass  - dark tinted glass that mirrors the sky (scene.environment).
// Four draws per model shown, however many cars. The traffic fleet's cached roots are only read.
import * as THREE from 'three';
import { vehicleFamily, vehicleFamilyTiers } from '../family-models.js';

export const REAL_CAR_RANGE_M = 45;
export const REAL_CAR_MAX = 12;
// A showcase street can ask for more real cars while the camera is on it (marina-blvd-3: Marina Boulevard).
// Each zone: { box: [x0, z0, x1, z1], range (m), max (cars) }. The largest max sizes the instance pools.
export const REAL_CAR_ZONES = [];
export function realCarZone(x, z) {
  for (const zone of REAL_CAR_ZONES) if (x >= zone.box[0] && x <= zone.box[2] && z >= zone.box[1] && z <= zone.box[3]) return zone;
  return null;
}
// Which fleet file the real cars draw from: the middle tier (every game), or the near tier (full detail, about
// 2 MB a model) when a trailer take asks for it (california-jump/detail.mjs). Read when the layer is made.
export const REAL_CAR_SOURCE = { near: false };
const nearFamily = (id) => vehicleFamilyTiers(id).then((t) => t.near);
/** Kit body type -> fleet model id. */
export const REAL_CAR_MODELS = Object.freeze({
  sedan: 'sedan', hatch: 'compact-hatch', suv: 'utility-suv', pickup: 'short-pickup', van: 'cargo-van', wagon: 'surf-wagon',
});
const SKIP = new Set(['lamp_cover', '']);

function part() { return { pos: [], nrm: [], uv: [], col: [] }; }
function bake(mesh, toCar, colour, out) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const m = new THREE.Matrix4().multiplyMatrices(toCar, mesh.matrixWorld), nm = new THREE.Matrix3().getNormalMatrix(m);
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const index = g.index, count = index ? index.count : p.count;
  for (let i = 0; i < count; i++) {
    const k = index ? index.getX(i) : i;
    v.set(p.getX(k), p.getY(k), p.getZ(k)).applyMatrix4(m);
    out.pos.push(v.x, v.y, v.z);
    if (n) { w.set(n.getX(k), n.getY(k), n.getZ(k)).applyMatrix3(nm).normalize(); out.nrm.push(w.x, w.y, w.z); } else out.nrm.push(0, 1, 0);
    out.uv.push(uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0);
    out.col.push(colour.r, colour.g, colour.b);
  }
}
function geometryOf(a) {
  if (!a.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(a.col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Merge a fleet root into { parts: [{ key, geometry, material, shadow }], length, width, triangles }. */
export function mergeFleetModel(root) {
  root.updateMatrixWorld(true);
  // Car frame: the fleet's nose is -z; turn it a half turn so the nose is +z as the kit's.
  const toCar = new THREE.Matrix4().makeRotationY(Math.PI).multiply(new THREE.Matrix4().copy(root.matrixWorld).invert());
  const sets = { paint: part(), parts: part(), lamps: part(), glass: part() };
  let paintSrc = null, partsSrc = null;
  const white = new THREE.Color(1, 1, 1);
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const mat = o.material, name = mat?.name ?? '';
    if (SKIP.has(name)) return;
    if (name === 'paint') { paintSrc ??= mat; bake(o, toCar, white, sets.paint); return; }
    if (name === 'fleet_glass' || mat.transparent) { bake(o, toCar, white, sets.glass); return; }
    if (mat.map && o.geometry.attributes.uv) { partsSrc ??= mat; bake(o, toCar, mat.color ?? white, sets.parts); return; }
    bake(o, toCar, mat.color ?? white, sets.lamps);
  });
  const geo = Object.fromEntries(Object.entries(sets).map(([k, a]) => [k, geometryOf(a)]));
  // Ground the wheels at y = 0.
  const box = new THREE.Box3();
  for (const g of Object.values(geo)) if (g) { g.computeBoundingBox(); box.union(g.boundingBox); }
  for (const g of Object.values(geo)) if (g) { g.translate(0, -box.min.y, 0); g.computeBoundingSphere(); }

  const paint = new THREE.MeshPhysicalMaterial({
    name: 'street-life:real-paint', color: 0xffffff, roughness: 0.34, metalness: 0.45,
    map: paintSrc?.map ?? null, normalMap: paintSrc?.normalMap ?? null,
    clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.0,
  });
  if (paintSrc?.normalMap) paint.normalScale.copy(paintSrc.normalScale);
  const parts = partsSrc
    ? Object.assign(partsSrc.clone(), { name: 'street-life:real-parts', vertexColors: true })
    : new THREE.MeshStandardMaterial({ name: 'street-life:real-parts', vertexColors: true, roughness: 0.6, metalness: 0.2 });
  parts.color?.setRGB(1, 1, 1);
  if ('emissiveIntensity' in parts) parts.emissiveIntensity = 0;
  const lamps = new THREE.MeshStandardMaterial({ name: 'street-life:real-lamps', vertexColors: true, roughness: 0.2, metalness: 0.3 });
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'street-life:real-glass', color: 0x0a0d10, roughness: 0.03, metalness: 0.0, transparent: true, opacity: 0.88,
    clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, depthWrite: false,
  });
  const mats = { paint, parts, lamps, glass };
  const out = [];
  let triangles = 0;
  for (const key of ['paint', 'parts', 'lamps', 'glass']) {
    if (!geo[key]) continue;
    triangles += geo[key].attributes.position.count / 3;
    out.push({ key, geometry: geo[key], material: mats[key], shadow: key === 'paint' || key === 'parts' });
  }
  return { parts: out, length: box.max.z - box.min.z, width: box.max.x - box.min.x, triangles };
}

/**
 * The real-car layer under `parent`. show(cars) draws up to REAL_CAR_MAX of the given kerb cars
 * (nearest first) from loaded models and returns the Set of cars it drew; a car whose model is not
 * loaded yet is left to the kit (its load starts, and onReady() fires when it lands).
 */
export function createRealCars(parent, { load = REAL_CAR_SOURCE.near ? nearFamily : vehicleFamily, onReady = () => {}, max = Math.max(REAL_CAR_MAX, ...REAL_CAR_ZONES.map((zone) => zone.max)) } = {}) {
  const models = new Map(); // id -> { state: 'loading'|'ready'|'failed', meshes, length }
  const group = new THREE.Group();
  group.name = 'street-life:real-cars';
  parent.add(group);
  let shown = 0, triangles = 0, disposed = false;

  function want(id) {
    if (models.has(id)) return models.get(id);
    const rec = { state: 'loading', meshes: [], length: 4.6, triangles: 0 };
    models.set(id, rec);
    Promise.resolve(load(id)).then((root) => {
      if (disposed) return;
      const merged = mergeFleetModel(root);
      rec.length = merged.length; rec.triangles = merged.triangles;
      rec.meshes = merged.parts.map(({ key, geometry, material, shadow }) => {
        const mesh = new THREE.InstancedMesh(geometry, material, max);
        mesh.name = `street-life:real-car:${id}:${key}`;
        mesh.castShadow = shadow; mesh.receiveShadow = true;
        mesh.count = 0; mesh.visible = false;
        mesh.frustumCulled = false;
        mesh.userData.painted = key === 'paint';
        if (mesh.userData.painted) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
        group.add(mesh);
        return mesh;
      });
      rec.state = 'ready';
      onReady(id);
    }).catch((err) => { rec.state = 'failed'; console.warn('[street-life] real car', id, err); });
    return rec;
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  let showCount = 0;
  // (a struck car's rock is in the taxi's frame; the nose here is +z, so it turns the other way: kerb-cars.mjs)
  function compose(c, rec) {
    const k = Math.min(1.1, Math.max(0.9, (2 * c.half) / rec.length));
    e.set((c.pitch ?? 0) - (c.rock?.pitch ?? 0), c.angle, (c.roll ?? 0) - (c.rock?.roll ?? 0), 'YXZ');
    m4.compose(v.set(c.x, c.y + 0.01, c.z), q.setFromEuler(e), s.set(k, k, k));
  }
  return {
    group,
    /** Redraw a car the last show() drew where it now is (a struck kerb car); nothing for a car it did not draw. */
    place(c) {
      const slot = c.realSlot;
      if (!slot || slot.show !== showCount) return;
      compose(c, slot.rec);
      for (const mesh of slot.rec.meshes) { mesh.setMatrixAt(slot.i, m4); mesh.instanceMatrix.needsUpdate = true; }
    },
    show(cars, limit = REAL_CAR_MAX) {
      showCount++;
      const drawn = new Set();
      const by = new Map();
      for (const c of cars) {
        if (drawn.size >= Math.min(max, limit)) break;
        const id = REAL_CAR_MODELS[c.type];
        if (!id) continue;
        const rec = want(id);
        if (rec.state !== 'ready') continue;
        if (!by.has(rec)) by.set(rec, []);
        by.get(rec).push(c);
        drawn.add(c);
      }
      shown = drawn.size; triangles = 0;
      for (const rec of models.values()) {
        const list = by.get(rec) ?? [];
        triangles += rec.triangles * list.length;
        // Match the planned slot length (the kerb plan spaced the cars by it), within ±10 %.
        list.forEach((c, i) => {
          c.realSlot = { rec, i, show: showCount };
          compose(c, rec);
          for (const mesh of rec.meshes) {
            mesh.setMatrixAt(i, m4);
            if (mesh.userData.painted) mesh.setColorAt(i, col.setRGB(c.color[0], c.color[1], c.color[2]));
          }
        });
        for (const mesh of rec.meshes) {
          mesh.count = list.length;
          mesh.visible = list.length > 0;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
      return drawn;
    },
    info() { return { shown, triangles, models: [...models].map(([id, r]) => id + ':' + r.state) }; },
    dispose() {
      disposed = true;
      group.removeFromParent();
      for (const rec of models.values()) for (const mesh of rec.meshes) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
      models.clear();
    },
  };
}
