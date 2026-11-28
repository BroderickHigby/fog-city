import * as T from 'three';
import { fleetDrawLift, vehicleFamilyTiers } from './family-models.js';
import { fleetTier, tierSlots } from './fleet-tiers.mjs';
import { parkedTint } from './sports-cars.mjs';

const colors = ['#d1cdc2', '#31383b', '#415965', '#82483c', '#7d827d', '#b1a499', '#f0e7d8', '#3c4852'];
export async function createParkedView(scene, parked) {
  const models = new Map(),
    pose = new T.Object3D(),
    transform = new T.Matrix4(),
    color = new T.Color();
  for (const v of parked.cars) {
    if (!models.has(v.model.id)) models.set(v.model.id, []);
    models.get(v.model.id).push(v);
  }
  // Share one instanced draw for each source primitive. Preserve its local
  // transform, including quantization, pivots, and material properties.
  function instance(root, size) {
    root.updateMatrixWorld(true);
    const parts = [];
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
    });
    return { parts, count: 0 };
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
        for (const { local, mesh, paint } of set.parts) {
          transform.multiplyMatrices(pose.matrix, local);
          mesh.setMatrixAt(set.count, transform);
          if (paint) mesh.setColorAt(set.count, color);
        }
        set.count++;
      }
      for (const { parts, count } of sets)
        for (const { mesh, paint } of parts) {
          mesh.count = count;
          mesh.visible = count > 0;
          mesh.instanceMatrix.needsUpdate = true;
          if (paint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
    }
  };
}
