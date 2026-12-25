import { placeVehicle } from './vehicle-ground.mjs';
import { starterFamily, vehicleFamilyStarter, vehicleFamilyTiers } from './family-models.js';
import { createFleetLighting, refineFamily } from './taxi-lighting/fleet.js';
import { carPixels, fleetTier, tierSlots } from './fleet-tiers.mjs';
import { electricVehicles, sportsVehicles, streetVehicles } from './street-vehicles.mjs';
import * as T from 'three';
import { STREET_COLORS } from './fleet-colors.mjs';
import { fleetPaint } from './taxi-lighting/fleet-materials.js';
import { parkingShade } from './parked-detail.mjs';
import { skyShadeOn } from './car-finish/sky-shade.mjs';
import { warm } from './load-time/warm.js';
import { pageQuality } from './load-time/quality.js';
import { wasDrawn } from './air-perf/look-around.js';
import { dressCar } from './car-finish/plates.js';
import { bodySize, createDistanceCars, distanceBodies, distanceCarsOn } from './car-finish/distance-cars.js';
/**
 * A moving car is drawn to DRAWN_M from the player, and its distance body dissolves before TRAFFIC_END_M from the eye
 * (distance-cars.js FADE_M). The eye is up to some 8 m behind the player's car, so nothing is left of a car where the
 * drawing stops; and a car joins a street only past RESPAWN_HIDDEN (traffic.mjs), further off still.
 */
export const DRAWN_M = 328, TRAFFIC_END_M = 318;
/** The parts a car can not be without: its paint and its pictures. A body they were all drawn of is `whole`. */
export function createWhole(drawn = wasDrawn) {
  const parts = new Map(), done = new WeakSet();
  return (body) => {
    if (done.has(body)) return true;
    if (!parts.has(body)) {
      const list = [];
      const read = (o) => {
        if (o !== body && !o.visible) return; // (a board this car does not carry)
        if (o.isMesh && (o.material.name === 'paint' || o.material.map)) list.push(o);
        o.children.forEach(read);
      };
      read(body);
      parts.set(body, list);
    }
    if (!parts.get(body).every(drawn)) return false;
    parts.delete(body); done.add(body);
    return true;
  };
}
// Each moving car starts with its shared grid body or distant mesh.
// After the menu is playable it swaps to the normal three distance tiers.
export async function createTrafficView(scene, traffic, vehicleSurface) {
  const specs = new Map([...streetVehicles, ...sportsVehicles, ...electricVehicles].map((spec) => [spec.id, spec]));
  const farRoots = await Promise.all(traffic.vehicles.map((v) => vehicleFamilyStarter(v.model.id)));
  const group = new T.Group();
  group.name = 'traffic';
  scene.add(group);
  // Refines the shared family materials (parked cars too) and owns the moving cars' lamps.
  const fleet = await createFleetLighting(scene, group, traffic.vehicles.length, { wait: false });
  const env = () => scene.environment ?? null;
  // Refine the starter materials before cloning them for traffic.
  await Promise.all(streetVehicles.map(async (spec) => {
    if (starterFamily(spec.id) !== spec.id) return; // (starts as another family, which is refined by its own measures)
    const root = await vehicleFamilyStarter(spec.id).catch(() => null);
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
      if (o.material.name !== 'paint') return;
      if (!paint.has(o.material)) {
        const m = fleetPaint(o.material);
        v.paint ??= STREET_COLORS[i % STREET_COLORS.length];
        m.color.set(v.paint);
        paint.set(o.material, m);
      }
      o.material = paint.get(o.material);
    });
    dressCar(root, v.id);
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
      paints: [...paint.values()],
      painted: v.paint,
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
  // Far cars wear their family's distance body, all in one draw (car-finish/distance-cars.js). On a phone, and until the
  // file is here, they keep the family's far mesh.
  let bodies = null;
  if (distanceCarsOn && !pageQuality.handheld) void distanceBodies().then((shapes) => {
    if (!shapes) return;
    const layer = createDistanceCars(group, shapes, { families: [...new Set(traffic.vehicles.map((v) => v.model.id))], capacity: traffic.vehicles.length, end: TRAFFIC_END_M, name: 'traffic:distance' });
    layer.mesh.visible = false;
    return warm(layer.mesh).then(() => { bodies = layer; });
  });
  const tint = new T.Color(), whole = createWhole();
  const shade = skyShadeOn ? parkingShade(scene, traffic.vehicles.length) : null;
  function update(player, dt) {
    let shaded = 0;
    bodies?.begin();
    traffic.vehicles.forEach((v, i) => {
      const car = cars[i],
        { root, lamps, wheels } = car,
        c = v.state;
      const distance = Math.hypot(player.x - c.x, player.z - c.z);
      root.visible = distance < (car.body ? DRAWN_M : 310) && !v.taken;
      if (!root.visible) return;
      if (car.shown) {
        const tier = fleetTier(distance, car.tier), body = tier === 2 && Boolean(bodies?.has(v.model.id));
        if (tier !== car.tier || body !== car.body) {
          // The gates hold a body that was never drawn back until it is ready (up to seconds): the one before stays till then.
          const was = car.body || (car.tier === undefined && bodies?.has(v.model.id)) ? 'body' : car.shown[car.tier] ?? null;
          car.tier = tier;
          car.body = body;
          car.keep = body || !was || whole(car.shown[tier]) ? null : was;
          for (const t of car.tiers) t.visible = !body && (t === car.shown[tier] || t === car.keep);
        } else if (car.keep && whole(car.shown[tier])) {
          car.keep = null;
          for (const t of car.tiers) t.visible = t === car.shown[tier];
        }
      } else car.body = fleetTier(distance, car.body ? 2 : undefined) === 2 && Boolean(bodies?.has(v.model.id)); // (its files are not here yet)
      // (a car lent to a street event may wear another paint for a while)
      const paint = v.paint ?? STREET_COLORS[i % STREET_COLORS.length];
      if (paint !== car.painted) { car.painted = paint; for (const m of car.paints) m.color.set(paint); }
      lamps.update(v.braking, c.speed, dt);
      placeVehicle(root, null, c, null, vehicleSurface, undefined, v.rock);
      if (car.body || car.keep === 'body') {
        root.updateMatrix();
        car.size = bodySize(carPixels(distance), car.size);
        bodies.put(v.model.id, car.size, root.matrix, tint.set(paint));
        if (car.body) { if (!car.shown) root.visible = false; return; }
      }
      if (shade && distance < 65 && c.grounded !== false) {
        root.updateMatrix();
        shade.place(shaded++, root.matrix, v.model.bodyWidthM, v.model.lengthM);
      }
      wheels.forEach((w, k) => {
        if (w) {
          w.rotation.order = 'YXZ';
          w.rotation.x -= (c.speed * dt) / v.model.wheelRadiusM;
          if (k % 4 < 2) w.rotation.y = -c.steer;
        }
      });
    });
    shade?.finish(shaded);
    bodies?.finish();
    fleet.update();
  }
  return { group, update, lighting: fleet };
}
