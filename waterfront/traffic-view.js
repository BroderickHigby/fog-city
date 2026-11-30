import { fleetDrawLift, vehicleFamilyTiers } from './family-models.js';
import { createFleetLighting, refineFamily } from './taxi-lighting/fleet.js';
import { fleetTier, tierSlots } from './fleet-tiers.mjs';
import { streetVehicles } from './street-vehicles.mjs';
import * as T from 'three';
export async function createTrafficView(scene, traffic) {
  const models = await Promise.all(traffic.vehicles.map((v) => vehicleFamilyTiers(v.model.id)));
  const group = new T.Group();
  scene.add(group);
  // Refines the shared family materials (parked cars too) and owns the moving cars' lamps.
  const fleet = await createFleetLighting(scene, group, traffic.vehicles.length);
  // The near and far tier files share materials with nobody, so refine them the same way.
  await Promise.all(
    streetVehicles.map(async (spec) => {
      const set = await vehicleFamilyTiers(spec.id).catch(() => null);
      if (set) for (const r of [set.near, set.far]) if (r !== set.mid) refineFamily(r, spec, scene.environment ?? null);
    }),
  );
  const palette = ['#657983', '#864b41', '#788175', '#b8aea2', '#475560', '#dce2e4', '#344e6b', '#943d31', '#b4af95'];
  const cars = traffic.vehicles.map((v, i) => {
    const { near, mid, far } = models[i];
    // One clone per distinct tier file; with no tier files this is the single clone of before.
    const { unique, slot } = tierSlots([near, mid, far]);
    const tiers = unique.map((source) => source.clone(true));
    const root = tiers.length > 1 ? new T.Group() : tiers[0];
    if (tiers.length > 1) {
      root.add(...tiers);
      root.userData.fcLamps = tiers[slot[1]].userData.fcLamps;
    }
    const paint = new Map(),
      tail = [];
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !o.material.transparent;
      o.receiveShadow = true;
      if (o.material.name.startsWith('light_taillight')) {
        o.material = o.material.clone();
        o.material.emissive.setHex(0xde180a);
        tail.push(o.material);
        return;
      }
      if (o.material.name !== 'paint') return;
      if (!paint.has(o.material)) {
        const m = o.material.clone();
        m.color.set(palette[i % palette.length]);
        v.paint = palette[i % palette.length];
        m.roughness = 0.31;
        paint.set(o.material, m);
      }
      o.material = paint.get(o.material);
    });
    root.visible = false;
    group.add(root);
    return {
      root,
      tail,
      lamps: fleet.adopt(root, tail),
      // Every tier's wheels turn, so a tier swap shows no jump in wheel angle.
      wheels: tiers.flatMap((t) => ['FL', 'FR', 'RL', 'RR'].map((n) => t.getObjectByName('wheel_' + n))),
      shown: tiers.length > 1 ? slot.map((k) => tiers[k]) : null,
      tiers,
      tier: undefined,
    };
  });
  function update(player, dt) {
    traffic.vehicles.forEach((v, i) => {
      const car = cars[i],
        { root, lamps, wheels } = car,
        c = v.state;
      const distance = Math.hypot(player.x - c.x, player.z - c.z);
      root.visible = distance < 310 && !v.taken;
      if (!root.visible) return;
      if (car.shown) {
        const tier = fleetTier(distance, car.tier);
        if (tier !== car.tier) {
          car.tier = tier;
          for (const t of car.tiers) t.visible = t === car.shown[tier];
        }
      }
      lamps.update(v.braking, c.speed, dt);
      root.position.set(c.x, c.y + fleetDrawLift(c.x,c.z), c.z);
      root.rotation.set(c.pitch, -c.heading, -c.roll, 'YXZ');
      wheels.forEach((w, k) => {
        if (w) {
          w.rotation.order = 'YXZ';
          w.rotation.x -= (c.speed * dt) / v.model.wheelRadiusM;
          if (k % 4 < 2) w.rotation.y = -c.steer;
        }
      });
    });
    fleet.update();
  }
  return { group, update, lighting: fleet };
}
