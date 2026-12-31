// Out of a car that moves. Slow: the driver steps out and jogs on. Fast: the driver dives out, tumbles with the speed of
// the car (ragdoll.mjs, moves.mjs) and gets up without help. The empty car rolls on: what
// its pedals and wheel do is here too. Pure; index.js joins it to the game.
//
// It is slapstick (docs/design.md): nobody is hurt, and a loose body stops short of everyone on foot.
import { BODY, J, JOINTS, add, bend, cross, sub, unit } from './points.mjs';
import { middleOf, settleBy, speedOf, startFall, stepFall } from './ragdoll.mjs';
import { EXIT_S, RISE_S, along, curlOf, doorOut, muscles, pull, riseKeys, trunkOf, wayOutPose } from './moves.mjs';
import { gapTo } from './things.mjs';
import { collisionDv } from '../contact-effects/jolt.mjs';
import { hitClosing } from '../race/car-step.mjs';

export const BAIL = Object.freeze({
  /** Up to this speed the car stands (m/s: the door is used, driver-door/); up to the next one the driver steps out. */
  still: 0.4, step: 4.5,
  /** The jog after a step out (s). */
  jog: 0.8,
  /** The push off the car: out to the side and up (m/s; out of the door of a car with a roof: flatter), the most speed a body tumbles with, and the time it cannot meet its own car (s). */
  out: 2.7, up: 1.5, low: 0.7, most: 32, clear: 0.5,
  /** Somebody or something in the way as the driver is about to go: this much longer on the car at most (s). */
  wait: 0.35,
  /** The tumble is over about this long after the push (s), at any speed and on any hill; a long drop may take up to `tumble`. */
  stop: 1.75, tumble: 7,
  /** After a flight the body is still about this long after it touches the street (s). */
  land: 1.7,
  /** In the air: the car has flown this long (s; a hop over a curb is not a jump). The leap: out and up (m/s, more than the car's own), and at least this much up. */
  air: 0.15, leapOut: 2.4, leapUp: 2.8, leapLeast: 3,
  /** A crash that takes this much of the car's speed (m/s, 45 mph) throws the driver out. So does a car or another heavy thing met at `met` (m/s, 54 mph) that takes `heavy` of it: it gives way, so the car keeps more. */
  thrown: 20, met: 24, heavy: 9,
  /** Thrown: this share of the speed, at most (m/s), and up. */
  keep: 0.5, fastest: 15, throwUp: 7.6,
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
  /** A bike without its rider lies on its side: it slides to a stop at once (the brake, 0 to 1). */
  slide: 1,
});

/** How the driver leaves a car at a speed (m/s): 'door' | 'step' | 'dive'. */
export function exitKind(speed, grounded = true) {
  if (!grounded) return 'dive';
  return speed <= BAIL.still ? 'door' : speed <= BAIL.step ? 'step' : 'dive';
}
/** Did this tick's hit stop the car so hard that the driver is thrown out? (A car he goes on through, `felt` in car.ts, does not.) before: the car at the start of the tick; advanced, contacts: car-step.mjs. */
export function thrownOut(before, advanced, contacts = []) {
  const lost = Math.max(hitClosing(before, advanced, contacts), Math.hypot(...collisionDv(before, advanced, contacts)));
  return lost >= BAIL.thrown || lost >= BAIL.heavy && contacts.some((k) => !k.person && k.felt === undefined && k.speed >= BAIL.met);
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

/**
 * Does the game itself put the driver back in the seat, `BAIL.back` seconds after the fall at the latest? In a race, and a rider thrown off the bike always: the legs on the trainer go on
 * and no hand is at a key. `empty`: the car without its driver (main.js), { race, bike }, or null.
 */
export const putBack = (empty) => Boolean(empty && (empty.race || empty.bike));
/** The pedals of an empty car `t` seconds after the driver left: it coasts, then slows. `pull` -1..1: the way the wheel drifts. `bike`: a bike that lost its rider. */
export function emptyInput(t, pull = 0, bike = false) {
  if (bike) return { throttle: 0, steer: 0, brake: ROLL.slide, actions: 0 };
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
 * A dive out of `car` ({ x, y, z, heading, speed, lateral, vy }), by the way `side` (wayOut): from the seat over the side or
 * through the door (moves.mjs), a push, the tumble, and up again.
 * space: { height(x, z, y), wall(x, z, y), things(point) } (things.mjs); the car itself is the thing 'taxi'.
 * how: 'dive' | 'leap' (out of a car in the air) | 'throw' (a crash; `fly`: throwWay; at once, from the seat, or from over the `roof`).
 * open: the car has no roof. sill: { top, wide } the door's top (m, over the street and from the car's middle).
 * shut: a door that cannot swing (the street's own cars): the driver is seen from outside it on, pushing off.
 * Returns { step(dt, car) -> events, joints(), at(), look(), door(), curl(), phase }; phase: 'out' | 'fall' | 'rise' | 'done'.
 */
export function createDive(car, space, { side = -1, spin = 0, how = 'dive', fly = null, open = true, roof = 1.5, sill, shut = false } = {}) {
  let things = [], own = car, tilt = null;
  const env = { height: space.height, wall: space.wall, get things() { return things; } };
  // (over the roof of a car with no room beside it: out on the driver's side all the same, and higher)
  const outOn = side || -1, high = !side;
  let phase = how === 'throw' ? 'fall' : 'out', up = null, clock = 0, down = null, begun = 0, held = 0, fall = null, curl = 0, way = car.heading;

  /** The car's own axes as it stands on the street: ahead, right, up. */
  function lie(c) {
    const s = Math.sin(c.heading), k = Math.cos(c.heading);
    if (c.grounded !== false || !tilt) {
      const h = (a, b) => space.height(c.x + s * a + k * b, c.z - k * a + s * b, c.y + 0.6), flat = c.grounded === false;
      const lim = (v) => Math.max(-0.4, Math.min(0.4, v));
      tilt = flat ? [0, 0] : [lim((h(1.3, 0) - h(-1.3, 0)) / 2.6), lim((h(0, 0.8) - h(0, -0.8)) / 1.6)];
    }
    const f = unit([s, tilt[0], -k]), r0 = [k, tilt[1], s], r = unit(add(r0, f, -(r0[0] * f[0] + r0[1] * f[1] + r0[2] * f[2])));
    return { f, r, u: cross(r, f) };
  }
  function onCar(t) {
    const { f, r, u } = lie(own), o = [own.x, own.y, own.z];
    return wayOutPose(t, outOn, { open: open || high, ...sill }).map((q) => add(add(add(o, r, q[0]), u, q[1]), f, q[2]));
  }
  if (shut && !open && !high && phase === 'out') clock = EXIT_S - 0.1;
  let last = onCar(clock);
  if (how === 'throw' && !open) last = last.map((q) => [q[0], q[1] + roof - 0.35, q[2]]); // (out over the roof)
  /** Off the car: from here the body falls. */
  function go() {
    const v = velocityOf(own), speed = Math.hypot(v.x, v.z), keep = speed > BAIL.most ? BAIL.most / speed : 1, air = how === 'leap';
    const out = beside({ x: 0, z: 0, heading: own.heading }, outOn * (air ? BAIL.leapOut : BAIL.out)), vy = own.grounded === false ? own.vy ?? 0 : tilt[0] * own.speed * keep;
    way = speed > 0.5 ? Math.atan2(v.x, -v.z) : own.heading;
    const V = how === 'throw' ? [fly.x, BAIL.throwUp, fly.z]
      : [v.x * keep + out.x, air ? Math.max(BAIL.leapLeast, vy + BAIL.leapUp) : vy + (open || high ? BAIL.up : BAIL.low), v.z * keep + out.z];
    // The head goes out ahead of the feet, and the body turns on toward the way it rolls (thrown: forward over the wheel).
    const T = trunkOf(last), ahead = [Math.sin(way), 0, -Math.cos(way)], right = [Math.cos(way), 0, Math.sin(way)];
    const w = how === 'throw' ? add([0, 0, 0], right, -2.6) : add(add([0, 0, 0], ahead, outOn * 1.1), T.s, spin * 0.8);
    const pullNow = (p, was, step) => {
      const m = middleOf(p), v3 = [0, 1, 2].map((i) => (p[J.hipL][i] - was[J.hipL][i] + p[J.hipR][i] - was[J.hipR][i]) / 2 / step), h = m[1] - space.height(m[0], m[2], m[1]);
      const left = (v3[1] + Math.sqrt(Math.max(0, v3[1] * v3[1] + 2 * 9.81 * Math.max(0, h - 0.25)))) / 9.81;
      pull(p, was, muscles(p, v3, { high: h, down: down !== null, left }), step);
    };
    fall = startFall(last, (q) => add(V, cross(w, sub(q, T.o))), { most: BAIL.tumble, pull: pullNow });
    begun = clock; phase = 'fall';
  }
  if (phase === 'fall') go();

  /** A clear spot to stand on, as near as there is one. */
  function stand(m) {
    const near = space.things({ x: m[0], y: m[1], z: m[2] });
    for (let ring = 0; ring <= 3; ring += 0.5) for (let i = 0; i < (ring ? 8 : 1); i++) {
      const x = m[0] + Math.sin(i * Math.PI / 4) * ring, z = m[2] - Math.cos(i * Math.PI / 4) * ring, h = space.height(x, z, m[1] + 0.3);
      if (!space.wall(x, z, h) && Math.abs(h - m[1]) < 1.2 && near.every((t) => gapTo(t, x, z) > 0.45)) return { x, y: h, z, heading: way };
    }
    return { x: m[0], y: space.height(m[0], m[2], m[1] + 0.3), z: m[2], heading: way };
  }
  /** Is there something but the own car where the driver is about to go? */
  function blocked() {
    const v = velocityOf(own);
    return [0.9, 1.7].some((d) => {
      const p = beside(own, outOn * d), x = p.x + v.x * 0.12, z = p.z + v.z * 0.12;
      return space.wall(x, z, own.y + 0.5) || space.things({ x, y: own.y, z }).some((t) => t.key !== 'taxi' && gapTo(t, x, z) < 0.5);
    });
  }
  function step(dt, now = null) {
    if (phase === 'done') return [];
    clock += dt;
    curl += ((phase === 'fall' ? curlOf(fall.p) : 0) - curl) * Math.min(1, dt * 12);
    const events = [];
    if (phase === 'out') {
      if (now) own = now;
      else { const v = velocityOf(own); own = { ...own, x: own.x + v.x * dt, z: own.z + v.z * dt }; }
      last = onCar(clock - held);
      if (clock - held >= EXIT_S) { if (held < BAIL.wait && blocked()) held += dt; else go(); }
      return events;
    }
    if (phase === 'fall') {
      const m = middleOf(fall.p), t = clock - begun;
      things = space.things({ x: m[0], y: m[1], z: m[2] });
      if (t < BAIL.clear) things = things.filter((o) => o.key !== 'taxi');
      stepFall(fall, env);
      if (down === null && (fall.hits || m[1] - space.height(m[0], m[2], m[1]) < 0.3)) down = t;
      settleBy(fall, how === 'dive' ? BAIL.stop : (down ?? t) + BAIL.land, space.height);
      if (fall.thud > 2) events.push({ type: 'thud', speed: fall.thud });
      if (fall.done) { const to = stand(middleOf(fall.p)); up = { t: 0, to, keys: riseKeys(fall.p, to, (x, z) => space.height(x, z, to.y + 0.3), pose(to, 'stand')) }; phase = 'rise'; }
    } else if ((up.t += dt) >= RISE_S) { phase = 'done'; events.push({ type: 'up' }); }
    return events;
  }
  const joints = () => (phase === 'out' ? last : up ? along(up.keys, Math.min(RISE_S, up.t)).map((q) => [q[0], Math.max(q[1], space.height(q[0], q[2], up.to.y + 0.3) + 0.04), q[2]]) : fall.p);
  return {
    step, joints,
    get phase() { return phase; }, get clock() { return clock; }, get fall() { return fall; },
    /** How far the door that was thrown open stands open now (0 to 1), and its side. */
    door: () => ({ side: outOn, open: open || high || how === 'throw' ? 0 : doorOut(clock) }),
    /** The way the eyes go, and the ways the shoes point, or null: with the body. */
    look: () => (phase === 'out' ? [Math.sin(own.heading) * 0.4 + Math.cos(own.heading) * outOn, -0.25, -Math.cos(own.heading) * 0.4 + Math.sin(own.heading) * outOn] : up && up.t > 0.6 ? [Math.sin(way), -0.15, -Math.cos(way)] : null),
    feet: () => (up && up.t > 0.8 ? [[Math.sin(way), 0, -Math.cos(way)], [Math.sin(way), 0, -Math.cos(way)]] : null),
    /** How round the back is (radians; body.js): the trunk of the falling body is one stiff piece. */
    curl: () => curl,
    /** Where the driver is, as a walker of the game: { x, y (the feet), z, heading, speed }. */
    at() {
      if (up && phase === 'done') return { ...up.to, speed: 0 };
      const m = middleOf(joints());
      return { x: m[0], y: Math.max(space.height(m[0], m[2], m[1]), m[1] - 0.9), z: m[2], heading: way, speed: phase === 'out' ? Math.abs(own.speed) : up ? 0 : speedOf(fall) };
    },
  };
}
