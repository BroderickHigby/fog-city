import { fleetDrawLift, vehicleFamilyFar, vehicleFamilyTiers } from './family-models.js';
import { createFleetLighting, refineFamily } from './taxi-lighting/fleet.js';
import { fleetTier, tierSlots } from './fleet-tiers.mjs';
import { electricVehicles, sportsVehicles, streetVehicles } from './street-vehicles.mjs';
import * as T from 'three';
import { fleetPaint } from './taxi-lighting/fleet-materials.js';
import { warm } from './load-time/warm.js';
// The start waits only for each family's far tier file (about 130 KB): every moving car is drawn with it
// at first. The near and middle files (about 15 MB for the fleet) come after the menu is playable; each
// car then swaps to its three tiers (the look of before). The swap happens out of view or in a frame.
export async function createTrafficView(scene, traffic) {
  const specs = new Map([...streetVehicles, ...sportsVehicles, ...electricVehicles].map((spec) => [spec.id, spec]));
  const farRoots = await Promise.all(traffic.vehicles.map((v) => vehicleFamilyFar(v.model.id)));
  const group = new T.Group();
  scene.add(group);
  // Refines the shared family materials (parked cars too) and owns the moving cars' lamps.
  const fleet = await createFleetLighting(scene, group, traffic.vehicles.length, { wait: false });
  const env = () => scene.environment ?? null;
  // The far files share materials with nobody: refine them as the near and far files were refined before.
  await Promise.all(streetVehicles.map(async (spec) => {
    const root = await vehicleFamilyFar(spec.id).catch(() => null);
    if (root) refineFamily(root, spec, env());
  }));
  traffic.vehicles.forEach((v, i) => { const spec = specs.get(v.model.id); if (spec) refineFamily(farRoots[i], spec, env()); });
  // After the start: every street family's three tiers, refined (the middle files by the fleet lighting).
  const allTiers = Promise.all([
    fleet.refined,
    ...streetVehicles.map(async (spec) => {
      const set = await vehicleFamilyTiers(spec.id).catch(() => null);
      if (set) for (const r of [set.near, set.far]) if (r !== set.mid) refineFamily(r, spec, env());
    }),
  ]);
  const palette = ['#657983', '#864b41', '#788175', '#b8aea2', '#475560', '#dce2e4', '#344e6b', '#943d31', '#b4af95'];
  const buildCar = (v, i, { near, mid, far }) => {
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
        const m = fleetPaint(o.material);
        m.color.set(palette[i % palette.length]);
        v.paint = palette[i % palette.length];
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
  };
  const cars = traffic.vehicles.map((v, i) => buildCar(v, i, { near: farRoots[i], mid: farRoots[i], far: farRoots[i] }));
  // The near and middle tiers, after the start: once every family is refined, swap each car's root.
  traffic.vehicles.forEach((v, i) => {
    void Promise.all([vehicleFamilyTiers(v.model.id), allTiers]).then(([set]) => {
      if (set.near === farRoots[i] && set.mid === farRoots[i]) return; // a family with one file: nothing to add
      // EV mids load independently so the rest of the fleet never waits for them.
      if (!set.mid.userData.fcLamps) refineFamily(set.mid, v.model, env());
      const next = buildCar(v, i, set);
      return warm(next.root).then(() => swap(i, next));
    }).catch((error) => console.warn('[traffic] fleet tiers', v.model.id, error));
  });
  // The new root (built hidden, its shaders compiled) takes the old one's place.
  function swap(i, next) {
    const old = cars[i];
    next.root.position.copy(old.root.position);
    next.root.quaternion.copy(old.root.quaternion);
    next.root.visible = old.root.visible;
    next.wheels.forEach((w, k) => { const was = old.wheels[k % 4]; if (w && was) w.rotation.copy(was.rotation); });
    group.remove(old.root);
    fleet.drop(old.lamps);
    cars[i] = next;
  }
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
      root.rotation.set(c.pitch + (v.rock?.pitch ?? 0), -c.heading, -c.roll + (v.rock?.roll ?? 0), 'YXZ'); // (v.rock: a struck car rocks, street-vehicles.mjs)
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
