// Light street objects a car knocks over (drive notes 2026-11-29, item 3: "I should be able to knock
// over trash cans and stuff like that"). Pure and deterministic: no three.js, no clock.
//
// Before: signs and lamp posts toppled (breakable-props.mjs), three work-zone cones slid
// (roadside.js); the street furniture kit's litter bins, benches, bike racks and news racks stopped
// a car like a wall, and the furniture layer's bins, benches, news racks and bike racks and the cafe
// patio sets were not in the car's way at all (it drove through them).
// Now each of those light objects is a knockable: when the car's body reaches one, the object is
// thrown off along the car's path and to the side it was struck on, hops, tumbles and slides to rest
// on its side; the car keeps its grip and loses (1 + e) m / (M + m) of its speed (2 to 5%, at most
// KNOCK.most). Heavy street objects stay as they were: concrete planters, cabinets, bus shelters,
// hydrants, signal posts, bollards. People are never knocked: this is objects only.
//
// Sources (the furniture kit, the furniture layer, the patio layer) register a `near(point, reach)`
// that lists their knockable items { key, x, z, y, r, mass, yaw }, and draw a knocked item at
// pose(key) instead of its place.
import { CAR } from '../../src/sim/car.ts';

export const KNOCK = Object.freeze({
  /** Restitution of the hit and the most of its speed a car loses to one object. */
  restitution: 0.3, most: 0.08,
  /** An object leaves at 0.8 of the car's speed, steered out to the side so the car does not run it down again, at least
   * `least` and at most `fastest` m/s, and out to the side (`side`, at least `sideLeast` of it). */
  launch: 0.8, least: 1.5, fastest: 18,
  side: 1, sideLeast: 0.75,
  /** Hop: vertical speed per m/s of the hit, and its cap (m/s). */
  hop: 0.08, hopBase: 0.8, hopMost: 2.8,
  /** Tumble rate per m/s of the hit (rad/s), its cap, and the tilt it comes to rest at (on its side). */
  spin: 0.3, spinBase: 3, spinMost: 10, rest: Math.PI / 2,
  /** Sliding and tumbling friction on the ground (m/s^2) and the speed it stops under. */
  friction: 12, stop: 0.25,
  gravity: 9.81,
  /** Masses (kg) by kind; an unknown kind is 40 kg. */
  mass: Object.freeze({ 'litter-bin': 45, bench: 70, 'bench-city': 65, 'bench-promenade': 90, 'news-rack': 35, 'news-rack-row': 120, 'bike-rack': 25, 'bike-rack-u': 30, 'bike-rack-ring': 15, cone: 4, patio: 45 }),
});
/** The kinds the knockables take over (from the furniture kit and the furniture layer). */
export const KNOCKABLE_KINDS = Object.freeze(Object.keys(KNOCK.mass));
export const knockMass = (kind) => KNOCK.mass[kind] ?? 40;

export function createKnocks() {
  const sources = [];
  const loose = new Map();
  let knocked = 0;
  /** An item in the car's box (its body rectangle, CAR.halfLength x CAR.halfWidth) grown by the item's radius. */
  const inBox = (car, it) => {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    const dx = it.x - car.x, dz = it.z - car.z;
    const along = dx * fx + dz * fz, across = dx * -fz + dz * fx;
    return Math.abs(along) <= CAR.halfLength + it.r && Math.abs(across) <= CAR.halfWidth + it.r ? { along, across } : null;
  };
  return {
    /** A source: { near(point, reach) => items }. */
    add(source) { sources.push(source); return source; },
    knocked: (key) => loose.has(key),
    /** The knocked item's state, or null: { x, z, y (lift over its base), base, yaw, tilt, ax, az (tilt axis), rest }. */
    pose: (key) => loose.get(key) ?? null,
    moving() { for (const s of loose.values()) if (!s.rest) return true; return false; },
    /** The car's obstacles without the knockable objects (the step below meets those). */
    filter: (obstacles) => obstacles.filter((o) => !o.knock),
    /**
     * One tick after the car step: the objects the car's body reached are knocked, the loose ones
     * move. Returns the car with the speed the hits cost (the car itself, when nothing was hit).
     */
    step(car, dt) {
      for (const s of loose.values()) if (!s.rest) move(s, dt);
      const v = Math.hypot(car.speed, car.lateral ?? 0);
      if (v < 0.3) return car;
      let keep = 1;
      // (the body sweeps up to 0.8 m a tick at race speed: also check half a tick back)
      const back = { ...car, x: car.x - (Math.sin(car.heading) * car.speed + Math.cos(car.heading) * (car.lateral ?? 0)) * dt * .5,
        z: car.z - (-Math.cos(car.heading) * car.speed + Math.sin(car.heading) * (car.lateral ?? 0)) * dt * .5 };
      // An object the car's body reaches is thrown off along its path and to the side it was struck on.
      const strike = (key, it, at, base, lying = false) => {
        const m = it.mass ?? knockMass(it.kind), share = (1 + KNOCK.restitution) * m / (CAR.mass + m);
        keep *= 1 - Math.min(KNOCK.most, share);
        const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), rx = -fz, rz = fx;
        const vx = fx * car.speed + rx * (car.lateral ?? 0), vz = fz * car.speed + rz * (car.lateral ?? 0);
        const off = Math.max(-1, Math.min(1, at.across / CAR.halfWidth));
        const side = (off < 0 ? -1 : 1) * Math.max(KNOCK.sideLeast, Math.abs(off) * KNOCK.side);
        let dx = vx / v + rx * side, dz = vz / v + rz * side;
        const l = Math.hypot(dx, dz); dx /= l; dz /= l;
        const u = Math.max(KNOCK.least, Math.min(KNOCK.fastest, KNOCK.launch * v));
        loose.set(key, {
          ...base, vx: dx * u, vz: dz * u,
          vy: Math.min(KNOCK.hopMost, KNOCK.hopBase + KNOCK.hop * v),
          spin: Math.min(KNOCK.spinMost, KNOCK.spinBase + KNOCK.spin * v), ax: lying ? base.ax : dz, az: lying ? base.az : -dx, rest: false, kind: it.kind,
        });
        knocked++;
      };
      for (const source of sources) for (const it of source.near(car, CAR.halfLength + 2)) {
        if (loose.has(it.key)) continue;
        const at = inBox(car, it) ?? inBox(back, it);
        if (at) strike(it.key, it, at, { x: it.x, z: it.z, base: it.y ?? 0, y: 0, yaw: it.yaw ?? 0, tilt: 0, mass: it.mass, r: it.r });
      }
      // A knocked object lying in the road is knocked on again (owner, 2026-12-03: "the physics on the
      // other objects"): it tumbles on from where it lay, not from where it stood.
      for (const [key, it] of loose) {
        if (!it.rest || Math.abs(it.x - car.x) > CAR.halfLength + 2 || Math.abs(it.z - car.z) > CAR.halfLength + 2) continue;
        const lying = { ...it, r: it.r ?? 0.35 };
        const at = inBox(car, lying) ?? inBox(back, lying);
        // (it keeps its tilt axis, so it rolls on from how it lay rather than snapping to a new one)
        if (at) { strike(key, lying, at, { ...it, y: 0, tilt: it.tilt }, true); knocked--; }
      }
      return keep < 1 ? { ...car, speed: car.speed * keep, lateral: (car.lateral ?? 0) * keep } : car;
    },
    /** Counts and the last knocked objects; with a point, also the standing knockables within 40 m of it. */
    info(point = null) {
      let moving = 0;
      for (const s of loose.values()) if (!s.rest) moving++;
      const standing = point ? sources.flatMap((source) => source.near(point, 40)).filter((it) => !loose.has(it.key))
        .map((it) => ({ key: it.key, kind: it.kind, x: +it.x.toFixed(2), z: +it.z.toFixed(2), d: +Math.hypot(it.x - point.x, it.z - point.z).toFixed(1) }))
        .sort((a, b) => a.d - b.d).slice(0, 12) : undefined;
      return { knocked, moving, standing, loose: [...loose].slice(-8).map(([key, s]) => ({ key, kind: s.kind, x: +s.x.toFixed(2), z: +s.z.toFixed(2), y: +s.y.toFixed(2), tilt: +s.tilt.toFixed(2), rest: s.rest })) };
    },
    reset() { loose.clear(); knocked = 0; },
  };
}

/** One tick of a loose object: hop, tumble, slide, settle on its side. */
function move(s, dt) {
  s.x += s.vx * dt; s.z += s.vz * dt;
  s.vy -= KNOCK.gravity * dt;
  s.y += s.vy * dt;
  const v = Math.hypot(s.vx, s.vz);
  if (s.y <= 0) {
    s.y = 0;
    // (a landing hop dies away; on the ground it slides)
    s.vy = s.vy < -1.5 ? -s.vy * 0.25 : 0;
    const k = v > 1e-9 ? Math.max(0, 1 - KNOCK.friction * dt / v) : 0;
    s.vx *= k; s.vz *= k;
    s.spin *= Math.exp(-6 * dt);
  }
  // Tumbling while it flies or slides fast; it comes to rest lying on its side.
  if (s.y > 0 || v > 2) s.tilt += s.spin * dt;
  else s.tilt += (nearestSide(s.tilt) - s.tilt) * Math.min(1, 8 * dt);
  if (s.y === 0 && s.vy === 0 && Math.hypot(s.vx, s.vz) < KNOCK.stop && Math.abs(s.tilt - nearestSide(s.tilt)) < 0.01) {
    s.vx = s.vz = 0; s.tilt = nearestSide(s.tilt); s.rest = true;
  }
}
/** The resting tilt nearest a tumble angle: on its side (pi/2 plus a whole number of half turns). */
function nearestSide(t) {
  return KNOCK.rest + Math.round((t - KNOCK.rest) / Math.PI) * Math.PI;
}
