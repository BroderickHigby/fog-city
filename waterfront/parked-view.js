import * as T from 'three';
import { parkedFinish, fleetShade, followSceneLight } from './parked-detail.mjs';
import { placeVehicle } from './vehicle-ground.mjs';
import { vehicleFamilyFar, vehicleFamilyTiers } from './family-models.js';
import { fleetTier, tierSlots } from './fleet-tiers.mjs';
import { STREET_COLORS } from './fleet-colors.mjs';
import { parkedTint } from './sports-cars.mjs';
import { CulledSet, passCullFor } from '../src/render/pass-cull.ts';
import { warm } from './load-time/warm.js';
import { fleetFadeUniforms, popFade, popFadeShare } from './pop-in-fade/index.js';
import { keepBoxes, parkedFade } from './pop-in-fade/fade.mjs';

export { STREET_COLORS as PARKED_COLORS };
// A parked car is drawn within its drawRange (this, unless its record says otherwise) of the viewer as it stood at
// the last refresh, made each time the viewer has moved REFRESH_M metres (or every frame while a car is awake).
export const PARKED_DRAW_M = 175;
export const PARKED_REFRESH_M = 8;
export async function createParkedView(scene, parked, vehicleSurface) {
  const shade = fleetShade(scene, parked.cars.length); // (shared with the traffic's: one draw)
  const models = new Map(),
    pose = new T.Object3D(),
    transform = new T.Matrix4(),
    color = new T.Color();
  for (const v of parked.cars) {
    if (!models.has(v.model.id)) models.set(v.model.id, []);
    models.get(v.model.id).push(v);
  }
  // Each tier set's parts share one car list, culled per car and per pass at each screen render
  // (src/render/pass-cull.ts): a car out of view costs no colour draw, one outside the sun's light box no shadow draw.
  const passCull = scene.isScene ? passCullFor(scene) : null;
  const culled = [];
  const bounds = new T.Box3(), partBox = new T.Box3(), centre = new T.Vector3();
  // Cars dissolve in over the last 40 m before the cut (pop-in-fade/: their far form's paint); the lots drawn
  // farther (a record's own drawRange) sit in keep boxes and keep their cut. None on Low or with ?popFade=off.
  const fade = popFade.on ? parkedFade(PARKED_DRAW_M, PARKED_REFRESH_M) : null;
  const fadeShared = fade && fleetFadeUniforms(fade.bands[0], keepBoxes(parked.cars, { range: PARKED_DRAW_M }));
  // Share one instanced draw for each source primitive. Preserve its local
  // transform, including quantization, pivots, and material properties.
  function instance(root, size) {
    root.updateMatrixWorld(true);
    const parts = [];
    bounds.makeEmpty();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const paint = o.material.name === 'paint';
      const mat = parkedFinish(o.material);
      if (fadeShared) popFadeShare(mat, fadeShared); // (a far paint only: the others carry no fade)
      const mesh = new T.InstancedMesh(o.geometry, mat, size);
      if (mat.userData.fcPaneMirror) followSceneLight(mesh);
      mesh.castShadow = !mat.transparent;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      scene.add(mesh);
      parts.push({ local: o.matrixWorld.clone(), mesh, paint });
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      bounds.union(partBox.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    });
    const sphere = bounds.isEmpty() ? new T.Sphere(new T.Vector3(), 3) : bounds.getBoundingSphere(new T.Sphere());
    // Opaque parts are culled per pass; see-through ones (glass) keep their instance order, in a set of their own.
    for (const clear of [false, true]) {
      const own = parts.filter((p) => p.mesh.material.transparent === clear);
      if (!own.length) continue;
      const set = new CulledSet(own.map((p) => p.mesh), size, own.map((p) => p.paint));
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
  const firstRoots = await Promise.all([...models.values()].map((cars) => vehicleFamilyFar(cars[0].model.id)));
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
  if (passCull) passCull.add({ flush: (views) => { for (const set of culled) set.flush(views); } });
  return function render(car, force = false) {
    if (fadeShared) fadeShared.eye.value.set(car.x, 0, car.z); // (every frame: the fade follows the viewer between refreshes)
    if (!force && Math.hypot(car.x - seenX, car.z - seenZ) < PARKED_REFRESH_M && !parked.cars.some((v) => v.awake))
      return;
    seenX = car.x;
    seenZ = car.z;
    let shaded = 0;
    for (const { cars, sets, tiers, tierOf } of batches) {
      for (const set of sets) set.count = 0;
      for (const v of cars) {
        const c = v.state;
        if (v.taken) { tierOf.delete(v); continue; }
        const d2 = (c.x - car.x) ** 2 + (c.z - car.z) ** 2;
        if (d2 > (v.drawRange ?? PARKED_DRAW_M) ** 2) {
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
        for (const { local, paint, set: own, k } of set.parts) {
          transform.multiplyMatrices(pose.matrix, local);
          own.setMatrix(k, set.count, transform);
          if (paint) own.setColor(k, set.count, color);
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
  };
}
