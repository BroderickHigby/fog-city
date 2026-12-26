// How far the drawn car sinks into the road, and how it lands: the real step and the real drawing math over the
// real hills (and a flat lot). `node waterfront/physics-eval/sink.mjs`
// Per run: wheels and floor = the deepest any tire's bottom or underside point is drawn below the road (cm).
import * as T from 'three';
import { createRig, startAt, DT, HZ, MPH, mph, profileWorld } from './rig.mjs';
import { drivingPose, createBodyFilter, wheelTravel } from '../driving-pose.mjs';
import { placeVehicle } from '../vehicle-ground.mjs';
import { wheelOffsets } from '../suspension.mjs';
import { FLOOR } from '../kerb-physics.mjs';
import { sampleGround, makeCar } from '../../src/sim/car.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';

/** Draws a car state as vehicle.js does: its tire bottoms' and underside's heights over the road, m. */
/** `touch`: the body's own motion in a jump (touchdown.mjs), as the game draws the player's car. */
export function createDrawn(world, touch = null) {
  const chassis = new T.Object3D(), body = new T.Object3D(), filter = createBodyFilter(), v = new T.Vector3();
  chassis.add(body);
  const surface = { deckAt: () => null, drawLift: () => 0, ground: (x, z) => meshGroundHeight(world, x, z), plane: (c) => sampleGround(world, c.x, c.z, c.heading, c.y) };
  const over = (x, y, z) => { v.set(x, y, z).applyMatrix4(body.matrixWorld); return v.y - meshGroundHeight(world, v.x, v.z); };
  return (before, car, s0, s1, dt = DT) => {
    const r = drivingPose(before, car, s0, s1, 1, surface);
    touch?.tick(car, dt, Boolean(s1.tumble), s1.flight); touch?.frame(dt);
    const drawn = filter.apply(r.car, r.suspension, dt), springs = touch ? touch.press(drawn) : drawn, pose = placeVehicle(chassis, body, r.car, springs, surface);
    body.updateMatrix(); chassis.updateMatrixWorld(true);
    const wheels = wheelOffsets.map(([x, z], i) => {
      const arch = v.set(x, 0, z).applyMatrix4(body.matrix).y;
      return over(x, wheelTravel(pose.wheels[i], arch, body.matrix.elements[5]), z);
    });
    const floor = FLOOR.map(([x, z, h]) => over(x, h, z));
    const up = v.set(0, 1, 0).transformDirection(body.matrixWorld);
    return { wheels, floor, pitch: Math.asin(-new T.Vector3(0, 0, 1).transformDirection(body.matrixWorld).y), up: up.y, springs };
  };
}

/** One straight run: the car set off at `v` m/s from (x, z, heading), rolling at `throttle`. */
export function sinkRun(world, { x, z, heading, v, seconds = 6, setup = 'street', throttle = .4, trace = null, touch = null }) {
  const rig = createRig({ setup, world, car: { ...makeCar(x, z, heading, meshGroundHeight(world, x, z)), speed: v } });
  const draw = createDrawn(world, touch);
  const out = { wheels: 0, floor: 0, air: 0, longest: 0, landing: 0, jerk: 0, tumbled: false };
  let air = 0, last = null;
  for (let i = 0; i < seconds * HZ; i++) {
    const before = rig.car, s0 = rig.suspension;
    rig.step({ throttle });
    if (rig.suspension.tumble) { out.tumbled = true; break; }
    const d = draw(before, rig.car, s0, rig.suspension);
    out.wheels = Math.max(out.wheels, -Math.min(...d.wheels)); out.floor = Math.max(out.floor, -Math.min(...d.floor));
    if (rig.car.grounded === false) { air++; out.longest = Math.max(out.longest, air / HZ); } else { if (air > 6) out.landing = Math.max(out.landing, rig.car.landingSpeed); air = 0; }
    if (last !== null) out.jerk = Math.max(out.jerk, Math.abs(d.pitch - last) * HZ);
    last = d.pitch;
    trace?.push({ t: i / HZ, car: rig.car, s: rig.suspension, ...d });
  }
  return out;
}

/** Straight stretches of real streets whose grade changes enough to throw a fast car: [{ name, x, z, heading, length, bend }]. */
export function crests(roads, world, { most = 40, least = 110 } = {}) {
  const out = [];
  for (const e of roads.edges) for (const way of e.oneway ? [1] : [1, -1]) {
    const p = way > 0 ? e.points : [...e.points].reverse(), [ax, az] = p[0], [bx, bz] = p.at(-1), length = Math.hypot(bx - ax, bz - az);
    if (length < least || p.some(([x, z]) => Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / length > 1)) continue;
    const dx = (bx - ax) / length, dz = (bz - az) / length, h = (s) => meshGroundHeight(world, ax + dx * s, az + dz * s);
    // (from the block before, over the crossing, and on past the end)
    let bend = 0;
    for (let s = 20; s < length + 60; s += 5) bend = Math.max(bend, (h(s) - h(s - 12)) / 12 - (h(s + 12) - h(s)) / 12);
    out.push({ name: e.name, x: ax, z: az, heading: Math.atan2(dx, -dz), length, bend });
  }
  const seen = new Set();
  return out.sort((a, b) => b.bend - a.bend).filter((c) => { const k = c.name + Math.sign(Math.sin(c.heading + .1)); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, most);
}

if (import.meta.url === new URL(process.argv[1], 'file://').href) {
  const { loadRaceCity } = await import('../race/field-table.mjs');
  const city = await loadRaceCity(), rows = [];
  for (const c of crests(city.roads, city.world)) for (const v of [22, 34, 48]) {
    const r = sinkRun(city.world, { ...c, v, seconds: Math.min(6, (c.length + 60) / v) });
    rows.push({ street: c.name, mph: Math.round(v * MPH), wheels: r.wheels * 100, floor: r.floor * 100, air: r.longest, landing: r.landing, jerk: r.jerk, tumbled: r.tumbled });
  }
  rows.sort((a, b) => b.wheels - a.wheels);
  const f = (x) => (typeof x === 'number' ? +x.toFixed(1) : x);
  console.table(rows.slice(0, 14).map((r) => Object.fromEntries(Object.entries(r).map(([k, x]) => [k, f(x)]))));
  const mid = (k, q) => f([...rows].map((r) => r[k]).sort((a, b) => a - b)[Math.floor(rows.length * q)]);
  console.log(JSON.stringify({ runs: rows.length, wheels: [.5, .9, .99].map((q) => mid('wheels', q)), floor: [.5, .9, .99].map((q) => mid('floor', q)), jumps: rows.filter((r) => r.air > .3).length }));
}
