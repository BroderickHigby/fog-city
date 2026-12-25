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
import { fleetDrawLift } from '../vehicle-ground.mjs';
import { rockLift } from '../street-vehicles.mjs';
import * as THREE from 'three';
import { ALLOY, fleetPaint } from '../taxi-lighting/fleet-materials.js';
import { parkingShade } from '../parked-detail.mjs';
import { vehicleFamilyTiers } from '../family-models.js';
import { REAL_CAR_MODELS } from './kerb-cars.mjs';
import { createStandIns } from '../air-perf/hand-over.js';
import { pageQuality } from '../load-time/quality.js';
import { boardColor, boardRole, hasBoards, plateBoxes, plateColor, plateMaterial, plateOf, platesOn } from '../car-finish/plates.js';

const NONE = new THREE.Matrix4().makeScale(0, 0, 0); // (an instance that is not drawn)

export const REAL_CAR_RANGE_M = 45;
export const REAL_CAR_MAX = 12;
// The cars right beside the viewer get the family's near file (full detail, round wheel arches and window frames):
// it is loaded already for their lamps and glass. High and up; a car keeps it until it is CLOSE_LEAVE_M away.
export const CLOSE_M = 13, CLOSE_LEAVE_M = 16, CLOSE_MAX = 4;
const CLOSE_ON = pageQuality.level !== 'low' && pageQuality.level !== 'medium';
// A showcase street can ask for more real cars while the camera is on it (marina-blvd-3: Marina Boulevard).
// Each zone: { box: [x0, z0, x1, z1], range (m), max (cars) }. The largest max sizes the instance pools.
export const REAL_CAR_ZONES = [];
export function realCarZone(x, z) {
  for (const zone of REAL_CAR_ZONES) if (x >= zone.box[0] && x <= zone.box[2] && z >= zone.box[1] && z <= zone.box[3]) return zone;
  return null;
}
// Which fleet file the real cars draw from: the middle tier with near optics, or the near tier (full detail, about
// 2 MB a model) when a trailer take asks for it (california-jump/detail.mjs). Read when the layer is made.
export const REAL_CAR_SOURCE = { near: false };
// Reuse the street fleet's shared tier request. No new model files or draw calls.
// Only untextured components can be mixed: the two atlases have different UVs.
const optical = new Set(['fleet_glass', 'light_headlight', 'light_taillight']);
// (kit body type -> fleet model id: kerb-cars.mjs, shared with the cars the player takes)
export { REAL_CAR_MODELS };

function part() { return { pos: [], nrm: [], uv: [], col: [], metal: [] }; }
function bake(mesh, toCar, colour, out) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  const m = new THREE.Matrix4().multiplyMatrices(toCar, mesh.matrixWorld), nm = new THREE.Matrix3().getNormalMatrix(m);
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  const tint = g.attributes.color;
  const index = g.index, count = index ? index.count : p.count;
  for (let i = 0; i < count; i++) {
    const k = index ? index.getX(i) : i;
    v.set(p.getX(k), p.getY(k), p.getZ(k)).applyMatrix4(m);
    out.pos.push(v.x, v.y, v.z);
    if (n) { w.set(n.getX(k), n.getY(k), n.getZ(k)).applyMatrix3(nm).normalize(); out.nrm.push(w.x, w.y, w.z); } else out.nrm.push(0, 1, 0);
    out.uv.push(uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0);
    if (tint) out.col.push(colour.r * tint.getX(k), colour.g * tint.getY(k), colour.b * tint.getZ(k));
    else out.col.push(colour.r, colour.g, colour.b);
  }
}
// The wheels share the lamps' draw. The fourth part of their color is 0, which the lamps' shader reads as bare
// metal; faces turned away from the side and those deep in the wheel are darker, as light hardly gets in there.
function bakeAlloy(mesh, toCar, out) {
  const from = out.pos.length / 3;
  bake(mesh, toCar, new THREE.Color(...ALLOY.color), out);
  let rim = 0;
  for (let i = from; i < out.pos.length / 3; i++) rim = Math.max(rim, Math.abs(out.pos[3 * i]));
  for (let i = from; i < out.pos.length / 3; i++) {
    const deep = Math.min(1, (rim - Math.abs(out.pos[3 * i])) / .1), side = Math.abs(out.nrm[3 * i]);
    for (let k = 0; k < 3; k++) out.col[3 * i + k] *= (1 - .6 * deep) * (.45 + .55 * side);
    out.metal[i] = 1;
  }
}
function geometryOf(a) {
  if (!a.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  if (a.metal.length) {
    const rgba = new Float32Array(a.pos.length / 3 * 4);
    for (let i = 0; i < rgba.length / 4; i++) rgba.set([a.col[3 * i], a.col[3 * i + 1], a.col[3 * i + 2], a.metal[i] ? 0 : 1], 4 * i);
    g.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  } else g.setAttribute('color', new THREE.Float32BufferAttribute(a.col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Merge a fleet root into { parts: [{ key, geometry, material, shadow }], length, width, triangles }. */
export function mergeFleetModel(root, detail = root) {
  root.updateMatrixWorld(true);
  // Car frame: the fleet's nose is -z; turn it a half turn so the nose is +z as the kit's.
  const toCar = new THREE.Matrix4().makeRotationY(Math.PI).multiply(new THREE.Matrix4().copy(root.matrixWorld).invert());
  const sets = { paint: part(), parts: part(), lamps: part(), glass: part(), board: part(), rack: part() };
  let paintSrc = null, partsSrc = null, plates = null;
  const white = new THREE.Color(1, 1, 1);
  const upgrades = new Set();
  if (detail !== root) {
    detail.updateMatrixWorld(true);
    const frame = new THREE.Matrix4().makeRotationY(Math.PI).multiply(new THREE.Matrix4().copy(detail.matrixWorld).invert());
    detail.traverse((o) => {
      if (!o.isMesh || !optical.has(o.material?.name) || o.material.map) return;
      upgrades.add(o.material.name);
      if (o.material.name === 'fleet_glass') bake(o, frame, white, sets.glass);
      else bake(o, frame, o.material.color, sets.lamps);
    });
  }
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const mat = o.material, name = mat?.name ?? '';
    const board = boardRole(o); // (drawn apart: few wagons carry them)
    if (board) { bake(o, toCar, board === 'board' ? white : mat.color, sets[board]); return; }
    if (!name || name === 'lamp_cover' || upgrades.has(name)) return;
    if (name === 'paint') { paintSrc ??= mat; bake(o, toCar, white, sets.paint); return; }
    if (name === 'fleet_glass' || mat.transparent) { bake(o, toCar, white, sets.glass); return; }
    if (mat.map && o.geometry.attributes.uv) { partsSrc ??= mat; plates ??= plateBoxes(o); bake(o, toCar, mat.color ?? white, sets.parts); return; }
    if (name === 'alloy') bakeAlloy(o, toCar, sets.lamps);
    else bake(o, toCar, mat.color ?? white, sets.lamps);
  });
  const geo = Object.fromEntries(Object.entries(sets).map(([k, a]) => [k, geometryOf(a)]));
  // Ground the wheels at y = 0.
  const box = new THREE.Box3();
  for (const g of Object.values(geo)) if (g) { g.computeBoundingBox(); box.union(g.boundingBox); }
  for (const g of Object.values(geo)) if (g) { g.translate(0, -box.min.y, 0); g.computeBoundingSphere(); }

  const paint = paintSrc ? fleetPaint(paintSrc) : new THREE.MeshStandardMaterial();
  paint.name = 'street-life:real-paint';
  paint.vertexColors = true;
  paint.color.setScalar(1);
  const parts = partsSrc
    ? Object.assign(plates && platesOn ? plateMaterial(partsSrc, plates) : partsSrc.clone(), { name: 'street-life:real-parts', vertexColors: true })
    : new THREE.MeshStandardMaterial({ name: 'street-life:real-parts', vertexColors: true, roughness: 0.6, metalness: 0.2 });
  parts.color?.setRGB(1, 1, 1);
  if ('emissiveIntensity' in parts) parts.emissiveIntensity = 0;
  const lamps = new THREE.MeshStandardMaterial({ name: 'street-life:real-lamps', vertexColors: true, roughness: 0.2, metalness: 0.3 });
  lamps.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n#ifdef USE_COLOR_ALPHA\ndiffuseColor.a = opacity;\n#endif')
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      #ifdef USE_COLOR_ALPHA
        metalnessFactor = mix(${ALLOY.metalness}, metalnessFactor, vColor.a);
        roughnessFactor = mix(${ALLOY.roughness}, roughnessFactor, vColor.a);
      #endif`);
  };
  lamps.customProgramCacheKey = () => 'real-lamps-alloy-1';
  const glass = new THREE.MeshPhysicalMaterial({
    name: 'street-life:real-glass', color: 0x0a0d10, roughness: 0.105, metalness: 0.0, transparent: true, opacity: 0.48,
    clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.85, depthWrite: false,
  });
  const mats = { paint, parts, lamps, glass, board: lamps, rack: lamps };
  const out = [];
  let triangles = 0;
  for (const key of ['paint', 'parts', 'lamps', 'glass', 'board', 'rack']) {
    if (!geo[key]) continue;
    triangles += geo[key].attributes.position.count / 3;
    out.push({ key, geometry: geo[key], material: mats[key], shadow: key !== 'lamps' && key !== 'glass' });
    if (key === 'parts') out.at(-1).plates = Boolean(plates && platesOn);
  }
  return { parts: out, length: box.max.z - box.min.z, width: box.max.x - box.min.x, triangles };
}

const idle = () => new Promise((done) => (globalThis.requestIdleCallback ? requestIdleCallback(() => done(), { timeout: 2000 }) : setTimeout(done, 0)));

/**
 * The real-car layer under `parent`. show(cars) draws up to REAL_CAR_MAX of the given kerb cars
 * (nearest first) from loaded models and returns the Set of cars it drew; a car whose model is not
 * loaded yet is left to the kit (its load starts, and onReady() fires when it lands, and again when it was seen).
 */
export function createRealCars(parent, { load = vehicleFamilyTiers, onReady = () => {}, closeUp = CLOSE_ON, whenIdle = idle, max = Math.max(REAL_CAR_MAX, ...REAL_CAR_ZONES.map((zone) => zone.max)) } = {}) {
  const fullDetail = REAL_CAR_SOURCE.near;
  // (id + ':close' holds the near file's body)
  const models = new Map(); // id -> { state: 'loading'|'ready'|'failed', meshes, length }
  const group = new THREE.Group();
  group.name = 'street-life:real-cars';
  parent.add(group);
  const shade = parkingShade(group, max);
  let shown = 0, triangles = 0, disposed = false;

  function want(id, close = false) {
    const key = close ? id + ':close' : id;
    if (models.has(key)) return models.get(key);
    const rec = { state: 'loading', root: null, meshes: [], length: 4.6, triangles: 0 };
    models.set(key, rec);
    const room = close ? CLOSE_MAX : max;
    // (one near body takes the main thread some 20 ms to merge: once a family, when the page is idle)
    (close ? Promise.resolve(load(id)).then((root) => whenIdle().then(() => root)) : Promise.resolve(load(id))).then((root) => {
      if (disposed) return;
      if (close && (root.isObject3D || root.near === root.mid)) { rec.state = 'failed'; return; } // a family with one file
      const merged = root.isObject3D ? mergeFleetModel(root) : close ? mergeFleetModel(root.near) : mergeFleetModel(fullDetail ? root.near : root.mid, root.near);
      rec.width = merged.width; rec.length = merged.length; rec.triangles = merged.triangles;
      rec.root = new THREE.Group();
      rec.root.name = 'street-life:real-car:' + key;
      group.add(rec.root);
      rec.meshes = merged.parts.map(({ key: part, geometry, material, shadow, plates }) => {
        const mesh = new THREE.InstancedMesh(geometry, material, room);
        mesh.name = `street-life:real-car:${id}:${part}`;
        mesh.castShadow = shadow; mesh.receiveShadow = true;
        mesh.count = 0; mesh.visible = false;
        mesh.frustumCulled = false;
        mesh.userData.painted = part === 'paint';
        // (what an instance's color holds: its paint, its plate's number, its board's color)
        mesh.userData.tint = part === 'paint' ? 'paint' : plates ? 'plate' : part === 'board' ? 'board' : null;
        mesh.userData.board = part === 'board' || part === 'rack';
        if (mesh.userData.tint) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
        rec.root.add(mesh);
        return mesh;
      });
      rec.state = 'ready';
      onReady(id);
    }).catch((err) => { rec.state = 'failed'; console.warn('[street-life] real car', id, err); });
    return rec;
  }

  // (a body that is new to the screen: the car keeps its old one as well, until two pictures showed all of the new one)
  const standsIn = createStandIns(() => { if (!disposed) onReady(); });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  let showCount = 0;
  // (a struck car's rock is in the taxi's frame; the nose here is +z, so it turns the other way: kerb-cars.mjs)
  function compose(c, rec) {
    const k = Math.min(1.1, Math.max(0.9, (2 * c.half) / rec.length));
    e.set((c.pitch ?? 0) - (c.rock?.pitch ?? 0), c.angle, (c.roll ?? 0) - (c.rock?.roll ?? 0), 'YXZ');
    // Fit the parking space in plan only. The pedestrian roof stays at the authored height.
    m4.compose(v.set(c.x, c.y + fleetDrawLift(c.x, c.z) + rockLift(c.rock), c.z), q.setFromEuler(e), s.set(k, 1, k));
  }
  return {
    group,
    /** Redraw a car the last show() drew where it now is (a struck kerb car); nothing for a car it did not draw. */
    place(c) {
      const slot = c.realSlot;
      if (!slot || slot.show !== showCount) return;
      compose(c, slot.rec);
      shade.place(slot.shadow, m4, slot.rec.width, slot.rec.length);
      for (const { rec, i } of [slot, ...slot.under]) {
        compose(c, rec);
        for (const mesh of rec.meshes) { mesh.setMatrixAt(i, mesh.userData.board && !hasBoards(c.id) ? NONE : m4); mesh.instanceMatrix.needsUpdate = true; }
      }
    },
    /** distance(car): metres from the viewer, for the near bodies. Returns the cars that need no other body. */
    show(cars, limit = REAL_CAR_MAX, distance = () => Infinity) {
      showCount++;
      const drawn = new Set(), by = new Map();
      const most = Math.min(max, limit);
      let closeCount = 0;
      shown = 0;
      for (const c of cars) {
        if (shown >= most) break;
        const id = REAL_CAR_MODELS[c.type];
        if (!id) continue;
        const rec = want(id), bodies = [rec];
        if (rec.state !== 'ready') continue;
        const near = closeUp && !fullDetail && closeCount < CLOSE_MAX && distance(c) < (c.realClose ? CLOSE_LEAVE_M : CLOSE_M) ? want(id, true) : null;
        c.realClose = near?.state === 'ready';
        if (c.realClose) { bodies.unshift(near); closeCount++; }
        shown++;
        c.realSlot = { rec: bodies[0], i: -1, show: showCount, shadow: -1, under: [] };
        // (the best body, and under it the next ones down to the first that is on the screen already)
        for (const body of bodies) {
          if (!by.has(body)) by.set(body, []);
          by.get(body).push(c);
          if (!standsIn(body.root)) { drawn.add(c); break; }
        }
      }
      triangles = 0;
      let shaded = 0;
      for (const rec of models.values()) {
        const list = by.get(rec) ?? [];
        triangles += rec.triangles * list.length;
        // Match the planned slot length (the kerb plan spaced the cars by it), within ±10 %.
        list.forEach((c, i) => {
          const slot = c.realSlot;
          compose(c, rec);
          if (slot.rec === rec) { slot.i = i; slot.shadow = shaded; shade.place(shaded++, m4, rec.width, rec.length); }
          else slot.under.push({ rec, i });
          for (const mesh of rec.meshes) {
            mesh.setMatrixAt(i, mesh.userData.board && !hasBoards(c.id) ? NONE : m4);
            const { tint } = mesh.userData;
            if (tint === 'paint') mesh.setColorAt(i, col.setRGB(c.color[0], c.color[1], c.color[2]));
            else if (tint === 'plate') mesh.setColorAt(i, plateColor(plateOf(c.id), col));
            else if (tint === 'board') mesh.setColorAt(i, col.setRGB(...boardColor(c.id)));
          }
        });
        for (const mesh of rec.meshes) {
          mesh.count = list.length;
          mesh.visible = mesh.userData.board ? list.some((c) => hasBoards(c.id)) : list.length > 0;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
      shade.finish(shaded);
      return drawn;
    },
    info() { return { shown, triangles, models: [...models].map(([id, r]) => id + ':' + r.state) }; },
    dispose() {
      disposed = true;
      shade.dispose();
      group.removeFromParent();
      for (const rec of models.values()) {
        rec.root?.removeFromParent();
        for (const mesh of rec.meshes) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose(); }
      }
      models.clear();
    },
  };
}
