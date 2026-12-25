// The street fleet (the five CC0 family models in public/models/vehicles/): truer materials
// and lamps for moving and parked cars, with no new mesh.
//
// fleet-materials.js gives each family material a role (glass, rim, tyre, trim, tail, head).
// Roles change the shared family materials in place, so parked-view.js's instanced cars get
// the same glass, wheels, trim and dark (switched-off) lamp lenses with no change to that
// file. Moving cars get their own lit lamps here.
import * as T from 'three';
import { vehicleFamily } from '../family-models.js';
import { streetVehicles, sportsVehicles } from '../street-vehicles.mjs';
import { patchLens, relens, lensBulbs } from './lens.js';
import { createGlow, GLOW_COLORS } from './glow.js';
import { headPools, setStreetPools } from '../night-lights/head-pools.mjs';
import { raceBeams } from '../night-lights/race-beams.mjs';
import { FLEET_EMISSIVE, fleetTargets, filament, lampWeather, stopTail } from './conditions.mjs';
import { classifyFamily, refineMaterial, isRefined } from './fleet-materials.js';

// Left and right anchors for one lamp role, in the family model frame.
function anchors(root, roles, role) {
  const toRoot = new T.Matrix4().copy(root.matrixWorld).invert();
  const sides = { L: [], R: [] };
  root.traverse((o) => {
    if (!o.isMesh || roles.get(o.material) !== role) return;
    const toModel = new T.Matrix4().multiplyMatrices(toRoot, o.matrixWorld);
    for (const b of lensBulbs(o.geometry, toModel)) sides[b.centre.x < 0 ? 'L' : 'R'].push({ ...b, toModel, mesh: o });
  });
  return Object.values(sides)
    .filter((list) => list.length)
    .map((list) => {
      const area = list.reduce((s, b) => s + b.area, 0);
      const centre = new T.Vector3(),
        normal = new T.Vector3();
      let half = 0;
      for (const b of list) {
        centre.addScaledVector(b.centre, b.area / area);
        normal.addScaledVector(b.normal, b.area);
        half = Math.max(half, b.half);
      }
      return { centre, normal: normal.normalize(), half };
    });
}

/** Refine one family model in place. Idempotent. Lamp anchors go to root.userData.fcLamps. */
export function refineFamily(root, spec, env = null) {
  if (root.userData.fcLamps) return root.userData.fcLamps;
  const roles = classifyFamily(root, spec.heightM);
  const lamps = { tail: anchors(root, roles, 'tail'), head: anchors(root, roles, 'head') };
  const bulbs = (list) => list.map((a) => new T.Vector4(a.centre.x, a.centre.y, a.centre.z, Math.max(0.05, a.half)));
  const toRoot = new T.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const role = roles.get(o.material);
    const fresh = !isRefined(o.material);
    refineMaterial(o.material, role, env);
    if (fresh && (role === 'tail' || role === 'head'))
      patchLens(o.material, role, {
        toModel: new T.Matrix4().multiplyMatrices(toRoot, o.matrixWorld),
        bulbs: bulbs(lamps[role]),
      });
  });
  const plain = (list) => list.map((a) => ({ centre: a.centre.toArray(), normal: a.normal.toArray(), half: a.half }));
  root.userData.fcLamps = { tail: plain(lamps.tail), head: plain(lamps.head) };
  return root.userData.fcLamps;
}

/** Refine every street family (the parked view draws all five) and the parked sports cars. */
export async function refineFleet(env = null) {
  const families = [...streetVehicles, ...sportsVehicles];
  const roots = await Promise.all(families.map((spec) => vehicleFamily(spec.id).catch(() => null)));
  roots.forEach((root, i) => root && refineFamily(root, families[i], env));
  return roots;
}

/**
 * Lamps for the moving fleet. `group` is traffic-view.js's group (at the scene origin).
 * Call adopt() once per car after its materials are set, then update() each frame after the
 * cars are posed.
 */
export async function createFleetLighting(scene, group, cars = 32, { wait = true } = {}) {
  // wait: false starts without the family files (the moving fleet starts on its far tier files, which
  // traffic-view.js refines itself); `refined` says when every family is refined.
  const refined = refineFleet(scene.environment ?? null);
  if (wait) await refined;
  const glow = createGlow(cars * 4);
  group.add(glow.points);
  const heads = new Map(); // shared source headlamp -> the moving fleet's lit clone
  const adopted = [];
  const beams = [];
  const m = new T.Matrix4(),
    nm = new T.Matrix3(),
    p = new T.Vector3(),
    n = new T.Vector3();
  let headLevel = lampWeather.head;
  return {
    refined,
    /** Stop lighting a car adopt() returned (its root was swapped for one with more tiers). */
    drop(car) {
      const i = adopted.indexOf(car);
      if (i >= 0) adopted.splice(i, 1);
    },
    adopt(root, tail = []) {
      root.traverse((o) => {
        if (!o.isMesh || o.material.userData.fcRole !== 'head' || o.material.userData.fcMoving) return;
        if (!heads.has(o.material)) {
          const lit = o.material.clone();
          lit.userData.fcMoving = true;
          relens(lit);
          heads.set(o.material, lit);
        }
        o.material = heads.get(o.material);
      });
      const lenses = tail.map((mat) => ({ mat, uniforms: relens(mat) }));
      const lamps = root.userData.fcLamps ?? { tail: [], head: [] };
      const car = {
        root,
        tail,
        level: { tail: lampWeather.tail, brake: 0 },
        anchors: [
          ...lamps.tail.map((a) => ({ ...a, role: 'tail', size: 0.3 })),
          ...lamps.head.map((a) => ({ ...a, role: 'head', size: 0.42 })),
        ].map((a) => ({ ...a, centre: new T.Vector3().fromArray(a.centre), normal: new T.Vector3().fromArray(a.normal) })),
        /** braking: the car's brake flag; speed: m/s; dt: frame seconds (0 while paused). */
        update(braking, speed, dt) {
          const step = dt > 0 ? dt : 1 / 30;
          const target = fleetTargets({ speed, braking, weather: lampWeather });
          car.level.tail = filament(car.level.tail, target.tail, step);
          car.level.brake = filament(car.level.brake, target.brake, step);
          const e = stopTail(car.level.tail, car.level.brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);
          for (const { mat, uniforms } of lenses) {
            mat.emissiveIntensity = e;
            if (uniforms) uniforms.uCore.value = car.level.brake;
          }
        },
      };
      const front = car.anchors.filter((a) => a.role === 'head');
      if (front.length) {
        // the point between the headlamps, for the light they put on the road
        const centre = front.reduce((v, a) => v.add(a.centre), new T.Vector3()).divideScalar(front.length);
        car.beam = { centre, p: new T.Vector3(), d: new T.Vector3() };
      }
      adopted.push(car);
      return car;
    },
    /** After every car is posed: refresh headlamps and write the glow buffer. */
    update() {
      headLevel = filament(headLevel, lampWeather.head, 1 / 30);
      for (const lit of heads.values()) lit.emissiveIntensity = FLEET_EMISSIVE.head * headLevel;
      glow.setWeather(lampWeather);
      glow.clear();
      // (only the group's own world matrix is read here: air-perf 3, the subtree is brought up to date by the render)
      group.updateWorldMatrix(true, false);
      beams.length = 0;
      for (const car of adopted) {
        if (!car.root.visible) continue;
        car.root.updateMatrix();
        m.multiplyMatrices(group.matrixWorld, car.root.matrix);
        nm.getNormalMatrix(m);
        if (car.beam && headPools.level) {
          car.beam.p.copy(car.beam.centre).applyMatrix4(m);
          car.beam.d.set(0, 0, -1).transformDirection(m);
          beams.push(car.beam);
        }
        const stop = 0.2 * car.level.tail * (1 - car.level.brake) + car.level.brake;
        for (const a of car.anchors) {
          const lvl = a.role === 'tail' ? stop : 0.55 * headLevel;
          if (lvl < 0.01) continue;
          p.copy(a.centre).addScaledVector(a.normal, 0.03).applyMatrix4(m);
          n.copy(a.normal).applyMatrix3(nm).normalize();
          glow.push(p, n, a.role === 'tail' ? GLOW_COLORS.red : GLOW_COLORS.white, a.size, lvl);
        }
      }
      glow.commit();
      setStreetPools(raceBeams.length ? beams.concat(raceBeams) : beams);
    },
    info() {
      return { cars: adopted.length, glows: glow.count, headLevel, sharedHeadlamps: heads.size };
    },
  };
}
