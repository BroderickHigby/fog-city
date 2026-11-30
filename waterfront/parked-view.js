import * as T from 'three';
import { fleetDrawLift, vehicleFamilyTiers } from './family-models.js';
import { fleetTier, tierSlots } from './fleet-tiers.mjs';
import { parkedTint } from './sports-cars.mjs';
import { CulledSet, passCullFor } from '../src/render/pass-cull.ts';

export const PARKED_COLORS = ['#d1cdc2', '#31383b', '#415965', '#82483c', '#7d827d', '#b1a499', '#f0e7d8', '#3c4852'];
const colors = PARKED_COLORS;
export async function createParkedView(scene, parked) {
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
  // Share one instanced draw for each source primitive. Preserve its local
  // transform, including quantization, pivots, and material properties.
  function instance(root, size) {
    root.updateMatrixWorld(true);
    const parts = [];
    bounds.makeEmpty();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const paint = o.material.name === 'paint';
      const mat = paint ? o.material.clone() : o.material;
      if (paint) {
        mat.color.setScalar(1);
        mat.roughness = 0.36;
      }
      const mesh = new T.InstancedMesh(o.geometry, mat, size);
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
  const batches = await Promise.all(
    [...models.values()].map(async (cars) => {
      const model = cars[0].model;
      const { near, mid, far } = await vehicleFamilyTiers(model.id);
      // One instanced set per distinct tier file. Without tier files all three tiers
      // share the middle set, which draws exactly as one family did before.
      const { unique, slot } = tierSlots([near, mid, far]);
      const sets = unique.map((root) => instance(root, cars.length));
      return { cars, sets, tiers: slot.map((k) => sets[k]), tierOf: new Map() };
    }),
  );
  if (passCull) passCull.add({ flush: (views) => { for (const set of culled) set.flush(views); } });
  let seenX = Infinity,
    seenZ = Infinity;
  return function render(car, force = false) {
    if (!force && Math.hypot(car.x - seenX, car.z - seenZ) < 8 && !parked.cars.some((v) => v.awake))
      return;
    seenX = car.x;
    seenZ = car.z;
    for (const { cars, sets, tiers, tierOf } of batches) {
      for (const set of sets) set.count = 0;
      for (const v of cars) {
        const c = v.state;
        if (v.taken) { tierOf.delete(v); continue; }
        const d2 = (c.x - car.x) ** 2 + (c.z - car.z) ** 2;
        if (d2 > (v.drawRange ?? 175) ** 2) {
          tierOf.delete(v);
          continue;
        }
        const tier = fleetTier(Math.sqrt(d2), tierOf.get(v));
        tierOf.set(v, tier);
        const set = tiers[tier];
        pose.position.set(c.x, c.y + fleetDrawLift(c.x,c.z), c.z);
        pose.rotation.set(c.pitch, -c.heading, -c.roll, 'YXZ');
        pose.updateMatrix();
        color.set(parkedTint(v, colors));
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
  };
}
