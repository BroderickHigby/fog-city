import * as T from 'three';
import { parkedFinish, parkingShade } from './parked-detail.mjs';
import { placeVehicle } from './vehicle-ground.mjs';
import { vehicleFamilyStarter, vehicleFamilyTiers } from './family-models.js';
import { carPixels, fleetTier, tierSlots } from './fleet-tiers.mjs';
import { STREET_COLORS } from './fleet-colors.mjs';
import { parkedTint } from './sports-cars.mjs';
import { CulledSet, passCullFor } from '../src/render/pass-cull.ts';
import { warm } from './load-time/warm.js';
import { pageQuality } from './load-time/quality.js';
import { boardColor, boardRole, hasBoards, plateBoxes, plateColor, plateMaterial, plateOf, platesOn } from './car-finish/plates.js';
import { bodySize, createDistanceCars, distanceBodies, distanceCarsOn } from './car-finish/distance-cars.js';

export { STREET_COLORS as PARKED_COLORS };
/** Cars in their distance body are drawn to PARKED_END_M from the eye and dissolve before it (distance-cars.js FADE_M), as the
 *  street-life kerb cars beside them do; without that file, to PLAIN_END_M. What is drawn is chosen again every STEP_M. */
export const PARKED_END_M = 380, PLAIN_END_M = 175;
const STEP_M = 8;
export async function createParkedView(scene, parked, vehicleSurface) {
  if (!parked.cars.length) return () => {}; // (no parked cars: nothing to load or draw)
  const shade = parkingShade(scene, parked.cars.length);
  const models = new Map(),
    pose = new T.Object3D(),
    transform = new T.Matrix4(),
    color = new T.Color(),
    code = new T.Color(); // a plate's number or a board's color
  const whiteBoard = (material) => { const m = material.clone(); m.color.setRGB(1, 1, 1); return m; };
  for (const v of parked.cars) {
    if (!models.has(v.model.id)) models.set(v.model.id, []);
    models.get(v.model.id).push(v);
  }
  // Each tier set's parts share one car list, culled per car and per pass at each screen render
  // (src/render/pass-cull.ts): a car out of view costs no colour draw, one outside the sun's light box no shadow draw.
  const passCull = scene.isScene ? passCullFor(scene) : null;
  const culled = [];
  const bounds = new T.Box3(), partBox = new T.Box3(), centre = new T.Vector3();
  // Share one instanced draw for each source primitive. Preserve its local
  // transform, including quantization, pivots, and material properties.
  function instance(root, size) {
    root.updateMatrixWorld(true);
    const parts = [];
    bounds.makeEmpty();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const paint = o.material.name === 'paint';
      const plates = platesOn ? plateBoxes(o) : null, board = boardRole(o);
      const mat = plates ? plateMaterial(o.material, plates) : board === 'board' ? whiteBoard(o.material) : parkedFinish(o.material);
      const mesh = new T.InstancedMesh(o.geometry, mat, size);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      scene.add(mesh);
      parts.push({ local: o.matrixWorld.clone(), mesh, board, tint: paint ? 'paint' : plates ? 'plate' : board === 'board' ? 'board' : null });
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      bounds.union(partBox.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    });
    const sphere = bounds.isEmpty() ? new T.Sphere(new T.Vector3(), 3) : bounds.getBoundingSphere(new T.Sphere());
    // Opaque parts are culled per pass; see-through ones (glass) keep their instance order, in a set of their own.
    for (const clear of [false, true]) {
      const own = parts.filter((p) => p.mesh.material.transparent === clear);
      if (!own.length) continue;
      const set = new CulledSet(own.map((p) => p.mesh), size, own.map((p) => p.tint !== null));
      own.forEach((p, k) => { p.set = set; p.k = k; });
      culled.push(set);
    }
    return { parts, count: 0, sets: [...new Set(parts.map((p) => p.set))], sphere };
  }
  // One instanced set per distinct tier file. Without tier files all three tiers
  // share the middle set, which draws exactly as one family did before.
  const batchFor = (cars, { near, mid, far }) => {
    const { unique, slot } = tierSlots([near, mid, far]);
    const sets = unique.map((root) => instance(root, cars.length));
    return { cars, sets, tiers: slot.map((k) => sets[k]), tierOf: new Map() };
  };
  // Parked cars share the same starter meshes as traffic and the race grid.
  // The near and middle files come after the menu is playable; the family's sets are then rebuilt
  // with all three tiers (the look of before) and drawn from the next render.
  const firstRoots = await Promise.all([...models.values()].map((cars) => vehicleFamilyStarter(cars[0].model.id)));
  const batches = [...models.values()].map((cars, k) => batchFor(cars, { near: firstRoots[k], mid: firstRoots[k], far: firstRoots[k] }));
  let seenX = Infinity,
    seenZ = Infinity;
  batches.forEach((first, k) => {
    void vehicleFamilyTiers(first.cars[0].model.id).then(async (set) => {
      if (set.near === firstRoots[k] && set.mid === firstRoots[k]) return; // one file: nothing to add
      // The new sets draw nothing (count 0) until they take the old ones' place, after their shaders compiled.
      const next = batchFor(first.cars, set);
      await Promise.all(next.sets.flatMap((s) => s.parts.map(({ mesh }) => warm(mesh))));
      for (const own of first.sets.flatMap((s) => s.sets)) culled.splice(culled.indexOf(own), 1);
      for (const s of first.sets) for (const { mesh } of s.parts) { scene.remove(mesh); mesh.dispose(); }
      batches[batches.indexOf(first)] = next;
      seenX = Infinity; // draw the new sets at the next call
    }).catch((error) => console.warn('[parked] fleet tiers', first.cars[0].model.id, error));
  });
  // Far cars wear their family's distance body, all in one draw; on Low, and until the file is here, the far mesh.
  let bodies = null;
  const sizeOf = new Map();
  if (distanceCarsOn && !pageQuality.handheld) void distanceBodies().then((shapes) => {
    if (!shapes) return;
    const layer = createDistanceCars(scene, shapes, { families: [...models.keys()], capacity: parked.cars.length, end: PARKED_END_M, name: 'parked:distance' });
    layer.mesh.visible = false;
    return warm(layer.mesh).then(() => { bodies = layer; seenX = Infinity; });
  });
  if (passCull) passCull.add({ flush: (views) => { for (const set of culled) set.flush(views); } });
  return function render(car, force = false) {
    if (!force && Math.hypot(car.x - seenX, car.z - seenZ) < STEP_M && !parked.cars.some((v) => v.awake))
      return;
    seenX = car.x;
    seenZ = car.z;
    let shaded = 0;
    bodies?.begin();
    for (const { cars, sets, tiers, tierOf } of batches) {
      for (const set of sets) set.count = 0;
      for (const v of cars) {
        const c = v.state;
        if (v.taken) { tierOf.delete(v); continue; }
        const d2 = (c.x - car.x) ** 2 + (c.z - car.z) ** 2;
        // (measured from the player's car: the eye is up to some 8 m from it)
        const range = bodies?.has(v.model.id) ? PARKED_END_M + 2 * STEP_M : v.drawRange ?? PLAIN_END_M;
        if (d2 > range ** 2) {
          tierOf.delete(v);
          continue;
        }
        const tier = fleetTier(Math.sqrt(d2), tierOf.get(v));
        tierOf.set(v, tier);
        const set = tiers[tier];
        placeVehicle(pose, null, c, null, vehicleSurface, undefined, v.rock);
        pose.updateMatrix();
        if (d2 < 65 ** 2) shade.place(shaded++, pose.matrix, v.model.bodyWidthM, v.model.lengthM);
        color.set(parkedTint(v, STREET_COLORS));
        if (tier === 2 && bodies?.has(v.model.id)) {
          const size = bodySize(carPixels(Math.sqrt(d2)), sizeOf.get(v));
          sizeOf.set(v, size);
          bodies.put(v.model.id, size, pose.matrix, color);
          continue;
        }
        for (const { local, tint, board, set: own, k } of set.parts) {
          transform.multiplyMatrices(pose.matrix, local);
          if (board && !hasBoards(v.id)) transform.makeScale(0, 0, 0);
          own.setMatrix(k, set.count, transform);
          if (tint === 'paint') own.setColor(k, set.count, color);
          else if (tint === 'plate') own.setColor(k, set.count, plateColor(plateOf(v.id), code));
          else if (tint === 'board') own.setColor(k, set.count, code.setRGB(...boardColor(v.id)));
        }
        centre.copy(set.sphere.center).applyMatrix4(pose.matrix);
        for (const own of set.sets) own.setSphere(set.count, centre.x, centre.y, centre.z, set.sphere.radius);
        set.count++;
      }
      for (const set of sets) for (const own of set.sets) {
        own.count = set.count;
        own.changed();
        // Without a pass-cull registry every car in range is drawn now; with one, at the next screen render.
        if (!passCull) own.flush(null);
      }
    }
    shade.finish(shaded);
    bodies?.finish();
  };
}
