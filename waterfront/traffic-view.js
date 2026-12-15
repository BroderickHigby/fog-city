import { placeVehicle } from './vehicle-ground.mjs';
import { vehicleFamilyFar, vehicleFamilyTiers } from './family-models.js';
import { createFleetLighting, refineFamily } from './taxi-lighting/fleet.js';
import { fleetTier, tierSlots } from './fleet-tiers.mjs';
import { electricVehicles, sportsVehicles, streetVehicles } from './street-vehicles.mjs';
import * as T from 'three';
import { STREET_COLORS } from './fleet-colors.mjs';
import { fleetPaint } from './taxi-lighting/fleet-materials.js';
import { warm } from './load-time/warm.js';
import { fleetGlass, fleetShade, followSceneLight } from './parked-detail.mjs';
import { fleetFadeUniforms, popFade, popFadeShare } from './pop-in-fade/index.js';
import { bandShare, trafficFade } from './pop-in-fade/fade.mjs';

// Moving cars within this many metres of the viewer get a soft contact shade (parked-detail.mjs footprint).
export const TRAFFIC_SHADE_M = 80;
// Moving cars are drawn within this many metres of the viewer (ground distance). They dissolve in over the last
// 40 m (pop-in-fade/: their far form's paint, and their lamp glow) instead of appearing at once.
export const TRAFFIC_DRAW_M = 310;
// Each moving car starts with its shared grid body or distant mesh.
// After the menu is playable it swaps to the normal three distance tiers.
export async function createTrafficView(scene, traffic, vehicleSurface) {
  // The contact shade under each near car: slots in the parked cars' shade draw (no draw of its own there).
  const shade = fleetShade(scene, traffic.vehicles.length);
  const panes = new Map(); // a family's glass -> the moving fleet's pane (parked-detail.mjs fleetGlass)
  const specs = new Map([...streetVehicles, ...sportsVehicles, ...electricVehicles].map((spec) => [spec.id, spec]));
  const farRoots = await Promise.all(traffic.vehicles.map((v) => vehicleFamilyFar(v.model.id)));
  const group = new T.Group();
  scene.add(group);
  // The fade's band and eye, shared by every car's copy of a far paint (none on Low or with ?popFade=off).
  const fade = popFade.on ? trafficFade(TRAFFIC_DRAW_M) : null;
  const fadeShared = fade && fleetFadeUniforms(fade.bands[0]);
  // Refines the shared family materials (parked cars too) and owns the moving cars' lamps.
  const fleet = await createFleetLighting(scene, group, traffic.vehicles.length, { wait: false });
  const env = () => scene.environment ?? null;
  // Refine the starter materials before cloning them for traffic.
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
      if (o.material.name === 'fleet_glass' && o.material.transparent) {
        if (!panes.has(o.material)) panes.set(o.material, fleetGlass(o.material));
        o.material = panes.get(o.material);
        followSceneLight(o);
        return;
      }
      if (o.material.name !== 'paint') return;
      if (!paint.has(o.material)) {
        const m = fleetPaint(o.material);
        if (fadeShared) popFadeShare(m, fadeShared); // (a far paint only: the others carry no fade)
        v.paint ??= STREET_COLORS[i % STREET_COLORS.length];
        m.color.set(v.paint);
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
  const placed = new T.Matrix4();
  function update(player, dt) {
    let shaded = 0;
    if (fadeShared) fadeShared.eye.value.set(player.x, 0, player.z);
    traffic.vehicles.forEach((v, i) => {
      const car = cars[i],
        { root, lamps, wheels } = car,
        c = v.state;
      const distance = Math.hypot(player.x - c.x, player.z - c.z);
      root.visible = distance < TRAFFIC_DRAW_M && !v.taken;
      if (!root.visible) return;
      if (fade) lamps.fade = bandShare(fade.bands[0], distance); // (taxi-lighting/fleet.js: the glow dims with it)
      if (car.shown) {
        const tier = fleetTier(distance, car.tier);
        if (tier !== car.tier) {
          car.tier = tier;
          for (const t of car.tiers) t.visible = t === car.shown[tier];
        }
      }
      lamps.update(v.braking, c.speed, dt);
      placeVehicle(root, null, c, null, vehicleSurface, undefined, v.rock);
      if (distance < TRAFFIC_SHADE_M) {
        root.updateMatrix();
        shade.place(shaded++, placed.multiplyMatrices(group.matrixWorld, root.matrix), v.model.bodyWidthM, v.model.lengthM);
      }
      wheels.forEach((w, k) => {
        if (w) {
          w.rotation.order = 'YXZ';
          w.rotation.x -= (c.speed * dt) / v.model.wheelRadiusM;
          if (k % 4 < 2) w.rotation.y = -c.steer;
        }
      });
    });
    shade.finish(shaded);
    fleet.update();
  }
  return { group, update, lighting: fleet };
}
