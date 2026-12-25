// Out of a car that moves. Slow: the driver steps out and jogs on. Fast: the driver dives out, tumbles with the speed of
// the car (the skateboard's falling body, skateboard/ragdoll.mjs) and gets up without help. The empty car rolls on: what
// its pedals and wheel do is here too. Pure; index.js joins it to the game.
//
// It is slapstick (docs/design.md): nobody is hurt, and a loose body stops short of everyone on foot.
import { BODY, JOINTS, add, bend, unit } from '../skateboard/points.mjs';
import { middleOf, rise, settleBy, speedOf, startFall, stepFall } from '../skateboard/ragdoll.mjs';
import { gapTo } from '../skateboard/ride.mjs';
import { collisionDv } from '../contact-effects/jolt.mjs';
import { hitClosing } from '../race/car-step.mjs';

export const BAIL = Object.freeze({
  /** Up to this speed the car stands (m/s: the door is used, driver-door/); up to the next one the driver steps out. */
  still: 0.4, step: 4.5,
  /** The jog after a step out (s). */
  jog: 0.8,
  /** The dive: out to the side and up (m/s), the most speed a body tumbles with, and the time it cannot meet its own car (s). */
  out: 3.4, up: -0.6, most: 32, clear: 0.45,
  /** The tumble is over about this long after the dive (s), at any speed and on any hill; a long drop may take up to `tumble`. Then getting up (s). */
  stop: 2.5, tumble: 7, rise: 0.95,
  /** After a flight the body is still about this long after it touches the street (s). */
  land: 2,
  /** In the air: the car has flown this long (s; a hop over a curb is not a jump). The leap: out and up (m/s, more than the car's own), and at least this much up. */
  air: 0.15, leapOut: 2.6, leapUp: 1.6, leapLeast: 1.8,
  /** A crash that takes this much of the car's speed (m/s, 45 mph) throws the driver out. So does a car or another heavy thing met at `met` (m/s, 54 mph) that takes `heavy` of it: it gives way, so the car keeps more. */
  thrown: 20, met: 24, heavy: 9,
  /** Thrown: this share of the speed, at most (m/s), and up. */
  keep: 0.5, fastest: 15, throwUp: 3.4,
  /** In a race the driver is back in the seat this long after coming out at the latest (s). */
  back: 3.6,
});
export const ROLL = Object.freeze({
  /** The empty car: the brake after `coast` seconds, how fast it grows and its most (0 to 1). */
  coast: 1.5, bite: 0.045, brake: 0.45,
  /** At rest under this speed (m/s) for this long (s). It never rolls longer than `longest` (s) or farther than `far` from the player (m). */
  still: 0.35, rest: 0.35, longest: 25, far: 260,
  /** The driver can hop back in under this speed (m/s). */
  board: 3,
});

/** How the driver leaves a car at a speed (m/s): 'door' | 'step' | 'dive'. */
export function exitKind(speed, grounded = true) {
  if (!grounded) return 'dive';
  return speed <= BAIL.still ? 'door' : speed <= BAIL.step ? 'step' : 'dive';
}
/** Did this tick's hit stop the car so hard that the driver is thrown out? before: the car at the start of the tick; advanced, contacts: car-step.mjs. */
export function thrownOut(before, advanced, contacts = []) {
  const lost = Math.max(hitClosing(before, advanced, contacts), Math.hypot(...collisionDv(before, advanced, contacts)));
  return lost >= BAIL.thrown || lost >= BAIL.heavy && contacts.some((k) => !k.person && k.speed >= BAIL.met);
}
/**
 * The way a thrown driver flies ({ x, z }, m/s): on with the car's speed `v`, or past what stands there, on the clearest
 * side; straight up when nothing is clear. free(x, z): a body fits there, high over the street.
 */
export function throwWay(car, v, free) {
  const speed = Math.hypot(v.x, v.z), pace = Math.min(BAIL.fastest, speed * BAIL.keep), way = speed > 0.5 ? Math.atan2(v.x, -v.z) : car.heading;
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3]) {
    const x = Math.sin(way + turn), z = -Math.cos(way + turn), p = pace * (1 - Math.abs(turn) / 3.6);
    let clear = true;
    for (let d = 1; d <= 7 && clear; d += 0.75) clear = free(car.x + x * d, car.z + z * d);
    if (clear) return { x: x * p, z: z * p };
  }
  return { x: 0, z: 0 };
}
/** The car's velocity over the ground ({ x, z }, m/s) from its speed and its slide to the side. */
export function velocityOf(car) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading), side = car.lateral ?? 0;
  return { x: car.speed * s + side * c, z: -car.speed * c + side * s };
}
/** A point beside a car: `side` metres to its right, `ahead` metres forward. */
export function beside(car, side, ahead = 0) {
  const s = Math.sin(car.heading), c = Math.cos(car.heading);
  return { x: car.x + c * side + s * ahead, z: car.z + s * side - c * ahead };
}

/** The pedals of an empty car `t` seconds after the driver left: it coasts, then slows. `pull` -1..1: the way the wheel drifts. */
export function emptyInput(t, pull = 0) {
  return { throttle: 0, steer: pull * 0.05, brake: Math.min(ROLL.brake, Math.max(0, t - ROLL.coast) * ROLL.bite), actions: 0 };
}
/** One step of an empty car's clock: { t, still, pull }. Returns true when the ride is over. */
export function rollOn(empty, car, upright, away, dt) {
  empty.t += dt;
  empty.still = upright && car.grounded && Math.hypot(car.speed, car.lateral ?? 0) < ROLL.still ? empty.still + dt : 0;
  return empty.still >= ROLL.rest || empty.t >= ROLL.longest || away > ROLL.far;
}

/** The joints of a driver who sits ('seat': knees up, hands ahead) or stands ('stand') at { x, y (the feet), z, heading }. */
export function pose(at, how) {
  const f = [Math.sin(at.heading), 0, -Math.cos(at.heading)], r = [Math.cos(at.heading), 0, Math.sin(at.heading)], up = [0, 1, 0];
  const sit = how === 'seat', P = Array(JOINTS), base = [at.x, at.y, at.z];
  const hips = add(base, up, sit ? 0.42 : BODY.ankle + (BODY.thigh + BODY.calf) * 0.985), spine = unit(add(up, f, sit ? 0.35 : 0.03));
  const chest = add(hips, spine, BODY.torso);
  P[1] = add(chest, spine, BODY.neck); P[0] = add(P[1], up, BODY.head);
  for (const [sh, hip, elbow, knee, k] of [[2, 4, 6, 10, -1], [3, 5, 8, 12, 1]]) {
    P[sh] = add(chest, r, k * BODY.shoulder); P[hip] = add(hips, r, k * BODY.hip);
    const hand = sit ? add(add(P[sh], f, 0.42), up, -0.05) : add(add(add(P[sh], up, -0.53), r, k * 0.08), f, 0.06);
    const foot = sit ? add(add(P[hip], f, 0.5), up, -0.26) : add(add(base, r, k * 0.11), up, BODY.ankle);
    [P[elbow], P[elbow + 1]] = bend(P[sh], hand, BODY.upperArm, BODY.foreArm, sit ? add([0, -1, 0], r, k * 0.6) : add([0, 0, 0], f, -1));
    [P[knee], P[knee + 1]] = bend(P[hip], foot, BODY.thigh, BODY.calf, add(f, up, sit ? 0.8 : 0));
  }
  return P;
}

/**
 * Where the driver goes out of a car, or null when there is no room at all. free(x, z) says that a body fits there.
 * { side: -1 the driver's own door, 1 the far one, 0 over the roof }.
 */
export function wayOut(car, halfWidth, free) {
  for (const side of [-1, 1]) if (free(beside(car, side * (halfWidth + 0.55)), side) && free(beside(car, side * (halfWidth + 1.4)), side)) return { side };
  return { side: 0 };
}

/**
 * A dive out of `car` ({ x, y, z, heading, speed, lateral, vy }), by the way `side` (wayOut).
 * space: { height(x, z, y), wall(x, z, y), things(point) } (skateboard/ride.mjs env); the car itself is the thing 'taxi'.
 * how: 'dive' | 'leap' (out of a car in the air) | 'throw' (a crash; `fly`: throwWay).
 * Returns { step(dt) -> events, joints(), at(), phase }; phase: 'fall' | 'rise' | 'done'.
 */
export function createDive(car, space, { side = -1, halfWidth = 0.95, roof = 1.5, spin = 0, how = 'dive', fly = null } = {}) {
  let things = [];
  const env = { height: space.height, wall: space.wall, get things() { return things; } };
  const v = velocityOf(car), speed = Math.hypot(v.x, v.z), keep = speed > BAIL.most ? BAIL.most / speed : 1;
  const out = beside({ x: 0, z: 0, heading: car.heading }, side * (how === 'leap' ? BAIL.leapOut : BAIL.out));
  const seat = beside(car, side * halfWidth * 0.62), y = side ? car.y + 0.18 : car.y + roof + 0.1;
  const hit = { vx: v.x * keep + out.x, vy: Math.max(0, car.vy ?? 0) + (side ? BAIL.up : 2.4), vz: v.z * keep + out.z, nx: 0, nz: 0, why: 'dive' };
  if (how === 'leap') hit.vy = Math.max(BAIL.leapLeast, (car.vy ?? 0) + BAIL.leapUp);
  if (how === 'throw') Object.assign(hit, { vx: fly.x, vy: BAIL.throwUp, vz: fly.z });
  const way = speed > 0.5 ? Math.atan2(v.x, -v.z) : car.heading;
  const fall = startFall(pose({ ...seat, y, heading: car.heading }, 'seat'), hit, spin, BAIL.tumble);
  let phase = 'fall', up = null, clock = 0, down = null;

  /** A clear spot to stand on, as near as there is one. */
  function stand(m) {
    const near = space.things({ x: m[0], y: m[1], z: m[2] });
    for (let ring = 0; ring <= 3; ring += 0.5) for (let i = 0; i < (ring ? 8 : 1); i++) {
      const x = m[0] + Math.sin(i * Math.PI / 4) * ring, z = m[2] - Math.cos(i * Math.PI / 4) * ring, h = space.height(x, z, m[1] + 0.3);
      if (!space.wall(x, z, h) && Math.abs(h - m[1]) < 1.2 && near.every((t) => gapTo(t, x, z) > 0.45)) return { x, y: h, z, heading: way };
    }
    return { x: m[0], y: space.height(m[0], m[2], m[1] + 0.3), z: m[2], heading: way };
  }
  function step(dt) {
    if (phase === 'done') return [];
    clock += dt;
    const events = [], m = middleOf(fall.p);
    if (phase === 'fall') {
      things = space.things({ x: m[0], y: m[1], z: m[2] });
      if ((side || how === 'throw') && clock < BAIL.clear) things = things.filter((t) => t.key !== 'taxi');
      stepFall(fall, env);
      if (down === null && m[1] - space.height(m[0], m[2], m[1]) < 0.6 && (fall.hits || how === 'dive')) down = clock;
      settleBy(fall, how === 'dive' ? BAIL.stop : (down ?? clock) + BAIL.land, space.height);
      if (fall.thud > 2) events.push({ type: 'thud', speed: fall.thud });
      if (fall.done) { up = { t: 0, from: fall.p.map((q) => [...q]), to: stand(middleOf(fall.p)) }; phase = 'rise'; }
    } else if ((up.t += dt) >= BAIL.rise) { phase = 'done'; events.push({ type: 'up' }); }
    return events;
  }
  const joints = () => (up ? rise(up.from, pose(up.to, 'stand'), Math.min(1, up.t / BAIL.rise)) : fall.p);
  return {
    step, joints,
    get phase() { return phase; }, get clock() { return clock; }, get fall() { return fall; },
    /** Where the driver is, as a walker of the game: { x, y (the feet), z, heading, speed }. */
    at() {
      if (up && phase === 'done') return { ...up.to, speed: 0 };
      const m = middleOf(joints());
      return { x: m[0], y: Math.max(space.height(m[0], m[2], m[1]), m[1] - 0.9), z: m[2], heading: way, speed: up ? 0 : speedOf(fall) };
    },
  };
}
