// The drawn cars of the pack (field.mjs PACK): the sixteen drivers a big field adds behind the seven with a story.
//
// Sixteen more cars drawn as the seven are would add about 250 draws a frame, and a copy of the paint of three models
// per car. Here every car of one model is drawn together: one instanced draw per part of the model, with the car's paint
// as the instance's colour. The shapes and pictures are the street fleet's own (family-models.js), never copied.
// The cabins are empty behind dark glass, so the pack has only closed cars.
//
// createPackView({ scene, vehicleSurface, light }): { prepare(list), frame(list, viewer, springs), root(key), waiting(), dispose(), info() }.
import * as T from 'three';
import { fleetPaint } from '../taxi-lighting/fleet-materials.js';
import { placeVehicle } from '../vehicle-ground.mjs';
import { plateBoxes, plateColor, plateMaterial, plateOf, platesOn } from '../car-finish/plates.js';
import { EV_BASES } from '../fleet-tiers.mjs';
import { liveriesOn, liveryColor, liveryPaint } from '../car-finish/livery.js';
import { loadedFamily, vehicleFamily, vehicleFamilyFar, vehicleFamilyTiers } from '../family-models.js';

/**
 * Where each tier of a pack car ends (m from the camera). A phone (`light`) never draws the full model. A car further than
 * `behind` m behind the camera, or `hide` m away, is not drawn. `most`: the cars one model's draws hold.
 */
export const PACK_VIEW = Object.freeze({ near: 14, mid: 75, midLight: 45, hide: 420, behind: 30, most: 24 });
const GLASS = Object.freeze({ color: '#0d1014', opacity: .92 });

/** The tier of a pack car `d` m away: 'near', 'mid' or 'far'. */
export const packTier = (d, light = false, V = PACK_VIEW) => (!light && d < V.near ? 'near' : d < (light ? V.midLight : V.mid) ? 'mid' : 'far');

/** The parts of a model: [{ geometry, material, at: [matrix in the model] }], a shape used four times (a wheel) once. */
export function partsOf(source) {
  source.updateMatrixWorld(true);
  const inverse = source.matrixWorld.clone().invert(), parts = new Map();
  source.traverse((o) => {
    if (!o.isMesh) return;
    const key = o.geometry.uuid + '|' + o.material.uuid;
    if (!parts.has(key)) parts.set(key, { geometry: o.geometry, material: o.material, at: [], plates: platesOn ? plateBoxes(o) : null });
    parts.get(key).at.push(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
  });
  return [...parts.values()];
}

/** The instanced draws of one model file. `materials`: the pack's paint and dark glass, by the source material. */
function createBatch(source, materials, shadows, model) {
  const group = new T.Group(), m = new T.Matrix4();
  group.name = 'race-pack:' + source.name;
  const meshes = partsOf(source).map(({ geometry, material, at, plates }) => {
    const paint = material.name === 'paint', glass = /glass/.test(material.name), code = Boolean(plates);
    if (code && !materials.has(material)) materials.set(material, plateMaterial(material, plates));
    // (the drivers' numbers and stripes need the place of the part on its car, so each painted part has a material of its own)
    const slot = paint && liveriesOn ? geometry : material;
    if ((paint || glass) && !materials.has(slot)) {
      const own = paint ? fleetPaint(material) : Object.assign(material.clone(), { transparent: true, opacity: GLASS.opacity });
      own.color.set(paint ? '#ffffff' : GLASS.color);
      materials.set(slot, paint ? liveryPaint(own, { model, toCar: at[0] }) : own);
    }
    const mesh = new T.InstancedMesh(geometry, materials.get(slot) ?? material, PACK_VIEW.most * at.length);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    if (paint || code) mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(PACK_VIEW.most * at.length * 3), 3).setUsage(T.DynamicDrawUsage);
    mesh.count = 0; mesh.frustumCulled = false;
    mesh.castShadow = shadows && !mesh.material.transparent; mesh.receiveShadow = shadows;
    group.add(mesh);
    return { mesh, at, paint, code };
  });
  let n = 0;
  return {
    group, shadows,
    castShadows() { this.shadows = true; for (const { mesh } of meshes) { mesh.castShadow = !mesh.material.transparent; mesh.receiveShadow = true; } },
    begin() { n = 0; },
    add(world, color, plate) {
      if (n >= PACK_VIEW.most) return;
      for (const { mesh, at, paint, code } of meshes) for (let k = 0; k < at.length; k++) {
        mesh.setMatrixAt(n * at.length + k, m.multiplyMatrices(world, at[k]));
        if (paint || code) mesh.setColorAt(n * at.length + k, paint ? color : plate);
      }
      n++;
    },
    end() {
      for (const { mesh, at, paint, code } of meshes) {
        mesh.count = n * at.length; mesh.visible = n > 0;
        if (!n) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (paint || code) mesh.instanceColor.needsUpdate = true;
      }
    },
    dispose() { group.removeFromParent(); for (const { mesh } of meshes) mesh.dispose(); },
    get count() { return n; }, draws: meshes.length,
  };
}

/** The street fleet's files (`families` in the specs). */
const FLEET = Object.freeze({ loaded: loadedFamily, tiers: vehicleFamilyTiers, mid: vehicleFamily, far: vehicleFamilyFar });

export function createPackView({ scene, vehicleSurface, light = false, prepareBody = null, families = FLEET }) {
  const cars = new Map();    // key -> { chassis, body, color, model, tier, shown }
  const files = new Map();   // model -> { near, mid, far } (a file still loading is absent)
  const batches = new Map(); // model file -> batch (null while its shaders and pictures are made ready)
  const last = new Map();    // model -> the batch its cars were last drawn in
  const materials = new Map();
  let bare = false; // a car in view had no model to be drawn in, in the last frame
  let raceNo = 0; // counts the races, so a batch still being made ready knows that its race is over
  function load(model) {
    if (files.has(model)) return;
    const set = {};
    files.set(model, set);
    const got = (k) => (root) => { set[k] = root; };
    const failed = (error) => { console.warn('Pack car unavailable', model, error); files.delete(model); };
    // (a phone leaves the full model alone: 2 MB a file for a car seen for a moment)
    if (light) { families.mid(model).then(got('mid')).catch(failed); families.far(model).then(got('far')).catch(failed); }
    else families.tiers(model).then((t) => Object.assign(set, t)).catch(failed);
  }
  function batchOf(source, shadows, model) {
    if (batches.has(source)) {
      // (first drawn in the place of a far body, when it was the only file here: a near or middle car casts its shadow)
      const had = batches.get(source);
      if (shadows && had && !had.shadows) had.castShadows();
      return had;
    }
    batches.set(source, null);
    const batch = createBatch(source, materials, shadows, model), race = raceNo;
    // (made ready after its race was over: it goes, also when the next race has already asked for its own)
    const show = () => { if (race === raceNo) { scene.add(batch.group); batches.set(source, batch); } else batch.dispose(); };
    const wait = prepareBody?.(batch.group);
    if (wait) wait.then(show); else show();
    return batches.get(source);
  }
  function carOf(it) {
    let c = cars.get(it.key);
    if (!c) {
      const chassis = new T.Group(), body = new T.Group();
      chassis.name = 'race-rival:' + it.key;
      chassis.add(body); scene.add(chassis);
      c = { chassis, body, color: liveryColor(it.entry.paint, it.key), plate: plateColor(plateOf(it.key)), model: it.entry.model, tier: null, shown: false };
      cars.set(it.key, c);
    }
    return c;
  }
  /** The best file ready for a tier: the tier's own, else any the street has already loaded, else the one the car is drawn in
   *  now: a file that has just come in is not ready to be drawn for some frames, and no car may be away for them. */
  function drawable(model, tier) {
    const set = files.get(model) ?? {};
    for (const [k, source] of [[tier, set[tier]], ['mid', set.mid], ['far', set.far], ['far', families.loaded(model) ?? families.loaded(EV_BASES.get(model))]]) {
      const batch = source && batchOf(source, k !== 'far', model);
      if (batch) { last.set(model, batch); return batch; }
    }
    return last.get(model) ?? null;
  }
  return {
    /** The models of a race's pack: they load in the background. */
    prepare(list) { for (const it of list) { carOf(it); load(it.entry.model); } },
    /** Each frame: list [{ key, entry, pose, susp, placed }]; viewer { x, z, dx, dz }: the camera and, if known, which way it looks. */
    frame(list, viewer, springs) {
      for (const b of batches.values()) b?.begin();
      const seen = new Set();
      bare = false;
      for (const it of list) {
        const c = carOf(it), p = it.pose, ox = p.x - (viewer?.x ?? p.x), oz = p.z - (viewer?.z ?? p.z), d = Math.hypot(ox, oz);
        seen.add(it.key);
        // (a loose car is placed by whoever let it loose: loose-cars.mjs)
        if (!it.placed) { c.chassis.visible = true; placeVehicle(c.chassis, c.body, p, it.susp ?? springs?.(p), vehicleSurface); }
        c.shown = c.chassis.visible && d < PACK_VIEW.hide && !(viewer?.dx !== undefined && ox * viewer.dx + oz * viewer.dz < -PACK_VIEW.behind);
        if (!c.shown) continue;
        c.tier = packTier(d, light);
        c.chassis.updateMatrixWorld(true);
        const batch = drawable(c.model, c.tier);
        if (batch) batch.add(c.body.matrixWorld, c.color, c.plate); else { c.shown = false; bare = true; }
      }
      for (const [key, c] of cars) if (!seen.has(key)) c.shown = c.chassis.visible = false;
      for (const b of batches.values()) b?.end();
    },
    root: (key) => cars.get(key)?.chassis ?? null,
    body: (key) => cars.get(key)?.body ?? null,
    shown: (key) => Boolean(cars.get(key)?.shown),
    /** A car in view could not be drawn in the last frame. */
    waiting: () => bare,
    /** The race is over: every draw list and material of the pack goes; the fleet's shapes stay with the street. */
    dispose() {
      raceNo++;
      for (const b of batches.values()) b?.dispose();
      for (const m of materials.values()) m.dispose();
      for (const c of cars.values()) c.chassis.removeFromParent();
      batches.clear(); last.clear(); materials.clear(); cars.clear(); files.clear(); bare = false;
    },
    info: () => ({ cars: [...cars].map(([key, c]) => ({ key, model: c.model, tier: c.tier, shown: c.shown })), draws: [...batches.values()].reduce((n, b) => n + (b?.count ? b.draws : 0), 0) }),
  };
}
