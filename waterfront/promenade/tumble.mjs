// A person on foot can never hold the player, in the car or on foot (owner's play notes, 2026-12-24):
//   - at a walk, and from a standstill, they step aside and go back to where they were;
//   - from a fast car they leap out of the way, with their whole body, land and roll;
//   - and if it reaches them anyway they are knocked over, tumble down the street, get up, shake a fist or laugh, and go
//     on. Slapstick: nobody is hurt (docs/design.md, decision log).
// Pure: a person `w` ({ id, x, z, heading }) carries what happens to them in `w.fall`, one step a tick. The body in the air
// is the fourteen joints of waterfront/skateboard/ragdoll.mjs; the view turns the drawn skeleton to `w.fall.points`.
// { knockable: true } marks a person of another module; `rides: true` a cyclist, who swerves by himself and only falls;
// `pointsNow()` may give the joints as drawn now (somebody who sits, rides or does push-ups).
// Whoever moves the person (crowd.mjs, neighborhood-walks.mjs, crosswalks.mjs) leaves them alone while `w.fall` is set.
import { DT } from '../../src/sim/contract.ts';
import { CAR } from '../../src/sim/car.ts';
import { boxDistance } from '../../src/sim/dodge.ts';
import { BODY, J, JOINTS, add, bend, mix } from '../skateboard/points.mjs';
import { middleOf, rise, startFall, stepFall } from '../skateboard/ragdoll.mjs';

export const TUMBLE = Object.freeze({
  /** A car this fast (m/s; 3 is 7 mph) knocks people over; a slower one they step aside for. */
  knock: 3,
  /** They leap from a car this fast (m/s), and by then it is this near (s). */
  leapFrom: 8, leapWithin: 1.05,
  /** Contact, and how near a slow car or a player on foot comes before they step aside (m). */
  touch: .12, near: .5, foot: .62,
  /** The step into a leap, lying still after a knock, getting up, and shaking a fist or laughing (s). */
  windup: .13, lie: .45, up: .95, mood: 2.2,
  aside: 2.4, back: 1.35,
});
const hash = (n) => { let h = n >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** The joints of a person who stands at (x, y, z), arms down. `lean` 0..1: thrown forward into a leap, arms ahead. */
export function standing(x, y, z, heading, lean = 0) {
  const f = [Math.sin(heading), 0, -Math.cos(heading)], r = [Math.cos(heading), 0, Math.sin(heading)], P = Array(JOINTS);
  const put = (side, up, ahead) => [x + r[0] * side + f[0] * ahead, y + up, z + r[2] * side + f[2] * ahead];
  const hipUp = BODY.ankle + (BODY.thigh + BODY.calf) * (.985 - .17 * lean), s = Math.sin(lean * .95), c = Math.cos(lean * .95), hipAhead = .3 * lean;
  const trunk = (side, up) => put(side, hipUp + up * c, hipAhead + up * s);
  P[J.hipL] = trunk(-BODY.hip, 0); P[J.hipR] = trunk(BODY.hip, 0);
  P[J.shL] = trunk(-BODY.shoulder, BODY.torso); P[J.shR] = trunk(BODY.shoulder, BODY.torso);
  P[J.neck] = trunk(0, BODY.torso + BODY.neck);
  P[J.crown] = add(P[J.neck], [f[0] * s * .7, 1 - .4 * lean, f[2] * s * .7], BODY.head);
  for (const [side, sh, el, ha, hip, kn, an] of [[-1, J.shL, J.elL, J.haL, J.hipL, J.knL, J.anL], [1, J.shR, J.elR, J.haR, J.hipR, J.knR, J.anR]]) {
    const down = add(P[sh], [r[0] * side * .1 + f[0] * .06, -.53, r[2] * side * .1 + f[2] * .06]), ahead = add(P[sh], [f[0] * .5 + r[0] * side * .05, .06, f[2] * .5 + r[2] * side * .05]);
    [P[el], P[ha]] = bend(P[sh], mix(down, ahead, lean), BODY.upperArm, BODY.foreArm, [-f[0] + r[0] * side * .4, -.3, -f[2] + r[2] * side * .4]);
    // (one leg pushes off behind, the other swings ahead)
    [P[kn], P[an]] = bend(P[hip], put(side * BODY.hip, BODY.ankle + (side > 0 ? .24 * lean : 0), lean * (side > 0 ? .34 : -.2)), BODY.thigh, BODY.calf, f);
  }
  return P;
}

/** The joints of a person on their feet during `w.fall`: walking, or shaking a fist, throwing up the hands, laughing. */
export function upright(w, y) {
  const P = standing(w.x, y, w.z, w.heading), t = w.fall?.t ?? 0, f = [Math.sin(w.heading), 0, -Math.cos(w.heading)], r = [Math.cos(w.heading), 0, Math.sin(w.heading)];
  const at = (from, side, up, ahead) => [from[0] + r[0] * side + f[0] * ahead, from[1] + up, from[2] + r[2] * side + f[2] * ahead];
  if (w.v > .1) {
    const a = (w.fall?.step ?? 0) * Math.PI * 2;
    for (const [q, sh, el, ha, hip, kn, an, side] of [[a, J.shL, J.elL, J.haL, J.hipL, J.knL, J.anL, -1], [a + Math.PI, J.shR, J.elR, J.haR, J.hipR, J.knR, J.anR, 1]]) {
      [P[kn], P[an]] = bend(P[hip], at(P[hip], 0, y + BODY.ankle + .1 * Math.max(0, Math.cos(q)) - P[hip][1], -.28 * Math.sin(q)), BODY.thigh, BODY.calf, f);
      [P[el], P[ha]] = bend(P[sh], at(P[sh], side * .06, -.52, .05 + .2 * Math.sin(q)), BODY.upperArm, BODY.foreArm, [-f[0], -.2, -f[2]]);
    }
  } else if (w.fall?.phase === 'mood') {
    const k = Math.min(1, t * 4, Math.max(0, (TUMBLE.mood - t) * 4)), mood = w.fall.mood;
    for (const [sh, el, ha, side] of [[J.shL, J.elL, J.haL, -1], [J.shR, J.elR, J.haR, 1]]) {
      const to = mood === 'laugh' ? at(P[sh], -side * .1, -.42 + Math.sin(t * 17) * .02, .2) : mood === 'fist' && side < 0 ? at(P[sh], side * .02, -.35, .12)
        : mood === 'fist' ? at(P[sh], .06, .3 + Math.sin(t * 13) * .1, .24 + Math.cos(t * 13) * .06) : at(P[sh], side * .24, .3 + Math.sin(t * 5) * .06, .16);
      [P[el], P[ha]] = bend(P[sh], mix(P[ha], to, k), BODY.upperArm, BODY.foreArm, [r[0] * side, -.5, r[2] * side]);
    }
  }
  return P;
}

/**
 * People whom another module makes anew each tick (streetcar riders): keep(list) gives lasting ones in their place, and
 * those who are in a tumble stay where it has them.
 */
export function createStandIns() {
  const kept = new Map();
  return (list) => list.map((p) => {
    let w = kept.get(p.id);
    if (!w) kept.set(p.id, w = { knockable: true });
    if (w.fall && p.visible !== false) { Object.assign(w.fall.home, { x: p.x, z: p.z, heading: p.heading }); return w; }
    w.fall = null;
    return Object.assign(w, p);
  });
}

export const clearOfCar = (w, car) => boxDistance(w.x, w.z, car.x, car.z, Math.sin(car.heading), -Math.cos(car.heading), CAR.halfLength, CAR.halfWidth);
const homeOf = (w) => w.fall?.home ?? { x: w.x, z: w.z, heading: w.heading };

/** The car has reached them: thrown ahead of it and off to their side. Returns the fall. */
export function knockOver(w, car, y) {
  const sign = car.speed < 0 ? -1 : 1, v = Math.abs(car.speed), fx = Math.sin(car.heading) * sign, fz = -Math.cos(car.heading) * sign;
  const n = (w.falls = (w.falls ?? 0) + 1), pick = hash(w.id ^ n * 7919), rx = -fz, rz = fx;
  const side = Math.sign((w.x - car.x) * rx + (w.z - car.z) * rz) || (pick < .5 ? 1 : -1);
  // (never as fast as the car: a throw of a few car lengths, whatever the speedometer says)
  const along = Math.min(8.5, 1.4 + v * .5), off = 1.6 + Math.min(2.4, v * .12);
  const body = startFall(w.fall?.points ?? w.pointsNow?.() ?? standing(w.x, y, w.z, w.heading), { vx: fx * along + rx * side * off, vy: .3 + Math.min(1.7, v * .07), vz: fz * along + rz * side * off, nx: 0, nz: 0, why: 'car' }, pick * 2 - 1);
  return w.fall = { kind: 'hit', phase: 'air', t: 0, home: homeOf(w), body, points: body.p, again: 24, push: [fx, fz], mood: pick < .4 ? 'fist' : pick < .7 ? 'hands' : 'laugh', floors: new Map(), lift: 0 };
}

/** Out of a fast car's way with a leap of `reach` metres along (dx, dz). */
export function leapAway(w, dx, dz, reach) {
  const l = Math.hypot(dx, dz) || 1, heading = Math.atan2(dx, -dz), v = Math.max(3.4, Math.min(6.2, reach / .6));
  w.falls = (w.falls ?? 0) + 1;
  return w.fall = { kind: 'leap', phase: 'windup', t: 0, home: homeOf(w), dx: dx / l, dz: dz / l, v, from: w.heading, heading, begin: w.pointsNow?.() ?? null, points: null, again: 0, mood: hash(w.id ^ w.falls * 104729) < .6 ? 'hands' : 'fist', floors: new Map(), lift: 0 };
}

/** A slow car or a player on foot at (x, z) that goes along (fx, fz) wants to pass: aside, across its way. */
export function stepAside(w, at, fx, fz, room) {
  const rx = -fz, rz = fx, off = (w.x - at.x) * rx + (w.z - at.z) * rz, side = Math.sign(off) || (w.id % 2 ? 1 : -1), more = Math.max(.35, room - Math.abs(off));
  return w.fall = { kind: 'aside', phase: 'aside', t: 0, home: homeOf(w), tx: w.x + rx * side * more, tz: w.z + rz * side * more, points: null, again: 0 };
}

function walkTo(w, x, z, pace) {
  const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz);
  if (d < .04) { w.v = 0; w.groundSpeed = undefined; return true; }
  const go = Math.min(d, pace * DT), want = Math.atan2(dx, -dz), turn = Math.atan2(Math.sin(want - w.heading), Math.cos(want - w.heading));
  w.heading += Math.max(-9 * DT, Math.min(9 * DT, turn));
  w.x += dx / d * go; w.z += dz / d * go; w.v = pace; w.groundSpeed = pace; w.fall.step = (w.fall.step ?? 0) + go / 1.15;
  return false;
}

/**
 * One tick of a person with `w.fall`. env: { height(x, z), wall(x, z) (true: nobody can be there), car, player, back (they
 * walk back to where they were: their own path goes on from there), tick }. Clears `w.fall` when they go on with their day.
 */
export function stepTumble(w, env) {
  const f = w.fall, { car, player } = env;
  f.t += DT;
  if (f.again > 0) f.again--;
  const lie = (points) => { const m = middleOf(points); w.x = m[0]; w.z = m[2]; };
  const near = (reach) => (car && clearOfCar(w, car) < reach) || (player && Math.hypot(player.x - w.x, player.z - w.z) < reach);
  /** The car stands on the place they came from. */
  const taken = () => !!car && clearOfCar(f.home, car) < .4;
  const next = (phase) => { f.phase = phase; f.t = 0; };
  switch (f.phase) {
    case 'aside': {
      const there = env.wall(w.x + Math.sign(f.tx - w.x) * .25, w.z + Math.sign(f.tz - w.z) * .25) || walkTo(w, f.tx, f.tz, TUMBLE.aside);
      if (there || f.t > 1.2) next('wait');
      break;
    }
    case 'wait':
      w.v = 0; w.groundSpeed = undefined;
      if (f.t > .5 && !near(1.4) && !taken()) next('back');
      break;
    case 'back':
      // (somebody in the way again: aside once more, from here)
      if (env.back && taken()) { next('wait'); w.v = 0; w.groundSpeed = undefined; break; }
      // (whose own place moves on, a runner or a rider, catches up)
      if (!env.back || f.t > 14 || walkTo(w, f.home.x, f.home.z, TUMBLE.back + Math.max(0, f.t - 4) * .6)) { if (env.back) { w.x = f.home.x; w.z = f.home.z; } w.v = 0; w.groundSpeed = undefined; w.heading = env.back ? f.home.heading : w.heading; w.fall = null; }
      break;
    case 'windup': {
      const k = smooth(f.t / TUMBLE.windup), turn = Math.atan2(Math.sin(f.heading - f.from), Math.cos(f.heading - f.from));
      w.heading = f.from + turn * k; w.v = 0; w.groundSpeed = undefined;
      f.points = standing(w.x, env.height(w.x, w.z), w.z, w.heading, k);
      if (f.begin) f.points = f.points.map((p, i) => mix(f.begin[i], p, k));
      if (f.t >= TUMBLE.windup) {
        f.body = startFall(f.points, { vx: f.dx * f.v, vy: .75, vz: f.dz * f.v, nx: 0, nz: 0, why: 'leap' }, hash(w.id ^ f.v * 1000) - .5);
        f.points = f.body.p; next('air');
      }
      break;
    }
    case 'air': {
      stepFall(f.body, { wall: (x, z) => env.wall(x, z), height: (x, z) => env.height(x, z), things: [] });
      f.points = f.body.p; lie(f.points); w.v = 0; w.groundSpeed = undefined;
      if (f.body.done) next('lie');
      break;
    }
    case 'lie':
      if (f.t > (f.kind === 'hit' ? TUMBLE.lie : .12) && !near(.9) || f.t > 6) {
        f.down = f.points.map((p) => [...p]);
        // Up on the spot, turned to the car that did it.
        const to = car && Math.hypot(car.x - w.x, car.z - w.z) < 80 ? car : null;
        if (to) w.heading = Math.atan2(to.x - w.x, w.z - to.z);
        f.stand = standing(w.x, env.height(w.x, w.z), w.z, w.heading);
        next('up');
      }
      break;
    case 'up':
      f.points = rise(f.down, f.stand, Math.min(1, f.t / TUMBLE.up));
      if (f.t >= TUMBLE.up) {
        f.points = null; f.body = f.down = f.stand = null; next('mood');
        const ticks = Math.round(TUMBLE.mood / DT);
        w.thrill = { kind: f.mood, start: env.tick, end: env.tick + ticks, back: 0 };
      }
      break;
    case 'mood':
      w.v = 0;
      if (car) { const want = Math.atan2(car.x - w.x, w.z - car.z), turn = Math.atan2(Math.sin(want - w.heading), Math.cos(want - w.heading)); w.heading += Math.max(-4 * DT, Math.min(4 * DT, turn)); }
      if (f.t >= TUMBLE.mood) { w.thrill = null; next('back'); }
      break;
  }
  return w.fall;
}

/** The ground and the walls for one body, read once for each quarter metre it passes over: fourteen joints ask twice a tick. */
export function bodyGround(fall, y0, height, wall) {
  const cells = fall.floors ??= new Map();
  const at = (x, z) => {
    const cx = Math.round(x * 4), cz = Math.round(z * 4), key = cx * 1000003 + cz;
    let c = cells.get(key);
    if (!c) { const y = height(cx / 4, cz / 4); cells.set(key, c = { y, solid: wall(cx / 4, cz / 4) || !Number.isFinite(y) || y < y0 - .9 || y > y0 + .9 }); }
    return c;
  };
  return { height: (x, z) => { const c = at(x, z); return c.solid ? y0 : c.y; }, wall: (x, z) => at(x, z).solid };
}
