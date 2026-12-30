// A person on foot can never hold the player, in the car or on foot (owner's play notes, 2026-12-24):
//   - at a walk, and from a standstill, they step aside and go back to where they were;
//   - from a fast car they leap out of the way: they see it, bend the knees, push off, and land with a stumble, a hop or a
//     roll, each in a way and at a moment of their own;
//   - and if it reaches them anyway they are knocked over: a slow car makes them stagger and topple, a fast one (over
//     14 mph) throws them up over its hood in a somersault, and it passes beneath them (issue 684). Hands out, a slide, a rest, up by hands and knees; then they shake a fist or laugh, and go on. Slapstick:
//     nobody is hurt (docs/design.md, decision log).
// Pure: a person `w` ({ id, x, z, heading }) carries what happens to them in `w.fall`, one step a tick. The body in the air
// is the fourteen joints of waterfront/skateboard/ragdoll.mjs, on its feet an actor of fall-moves.mjs; the view turns the drawn skeleton to `w.fall.points`.
// { knockable: true } marks a person of another module; `rides: true` a cyclist, who swerves by himself and only falls;
// `pointsNow()` may give the joints as drawn now (somebody who sits, rides or does push-ups).
// Whoever moves the person (crowd.mjs, neighborhood-walks.mjs, crosswalks.mjs) leaves them alone while `w.fall` is set.
import { DT } from '../../src/sim/contract.ts';
import { CAR } from '../../src/sim/car.ts';
import { boxDistance } from '../../src/sim/dodge.ts';
import { BODY, J, JOINTS, add, bend, mix } from '../skateboard/points.mjs';
import { middleOf, stepFall } from '../skateboard/ragdoll.mjs';
import { ARMS, GRAVITY, brace, carry, clamp, createActor, drawActor, facing, fly, follow, gettingUp, letGo, settle, smooth, stepFeet, takeOff, thrown, turnActor, wheel } from './fall-moves.mjs';

export const TUMBLE = Object.freeze({
  /** A car this fast (m/s; 3 is 7 mph) knocks people over; a slower one they step aside for. */
  knock: 3,
  /** They leap from a car this fast (m/s), and by then it is this near (s). */
  leapFrom: 8, leapWithin: 1.05,
  /** Contact, and how near a slow car or a player on foot comes before they step aside (m). */
  touch: .12, near: .5, foot: .62,
  /** How long before a player who runs is there they step out of his line (s). */
  runner: .55,
  /** From this speed (m/s; 14 mph) the car throws them; below it, as fast as they can run, they stagger ahead of it first. */
  thrown: 6.2,
  /** From that speed they go over the hood: up this fast (m/s), and along at this share of the car's speed, so it passes beneath. */
  hoodUp: 4.9, hoodKeep: .45,
  /** Bending the knees and pushing off for a leap; at most this long before that, to see the car (s). */
  crouch: .2, push: .14, see: .32,
  /** Lying still after a knock and after a dive (at least, and up to so much more), getting up, and shaking a fist or laughing (s). */
  lie: .85, dazed: .8, roll: .2, up: 2.4, mood: 2.2,
  aside: 2.4, back: 1.35,
});
const hash = (n) => { let h = n >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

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
/** The hips of a person who stands (m over the ground). */
const STANDS = BODY.ankle + (BODY.thigh + BODY.calf) * .985;
const homeOf = (w) => w.fall?.home ?? { x: w.x, z: w.z, heading: w.heading };

/** The car has reached them: thrown ahead of it and off to their side. Returns the fall. */
export function knockOver(w, car, y) {
  const sign = car.speed < 0 ? -1 : 1, v = Math.abs(car.speed), fx = Math.sin(car.heading) * sign, fz = -Math.cos(car.heading) * sign;
  const n = (w.falls = (w.falls ?? 0) + 1), pick = hash(w.id ^ n * 7919), rx = -fz, rz = fx;
  const side = Math.sign((w.x - car.x) * rx + (w.z - car.z) * rz) || (pick < .5 ? 1 : -1);
  const begin = w.fall?.points ?? w.pointsNow?.() ?? null, hipsUp = begin ? middleOf(begin)[1] - y : 1, more = hash(w.id ^ n * 31337);
  const falls = !!w.fall?.body;
  const f = w.fall = { kind: 'hit', phase: 'air', t: 0, home: homeOf(w), points: null, again: 24, push: [fx, fz], mood: pick < .4 ? 'fist' : pick < .7 ? 'hands' : 'laugh', dazed: more, floors: new Map(), lift: 0 };
  if (v < TUMBLE.thrown && !w.rides && hipsUp > .6 && !falls) {
    // Shoved off balance: a few steps with the push, then over.
    const go = 1.25 + v * .2, dx = fx + rx * side * .5, dz = fz + rz * side * .5, l = Math.hypot(dx, dz);
    Object.assign(f, { phase: 'stagger', begin, dx: dx / l, dz: dz / l, side: [rx * side, rz * side], go, topple: .85 + more * .4, again: 90 });
    return f;
  }
  const P = begin ?? standing(w.x, y, w.z, w.heading);
  if (!w.rides && hipsUp > .6 && v >= TUMBLE.thrown) {
    // Over the hood (owner, 2026-12-28: "bounces off the hood of the car ... in a very funny or very realistic manner"):
    // the bumper takes the legs, they go up slower than the car, which passes beneath them, and they turn one
    // somersault about its side axis, head back over the hood first, to come down beside or behind it.
    const along = Math.min(5.5, v * TUMBLE.hoodKeep), off = 1.8 + Math.min(.8, v * .04), up = TUMBLE.hoodUp + Math.min(1.4, (v - TUMBLE.thrown) * .07);
    const vx = fx * along + rx * side * off, vz = fz * along + rz * side * off;
    const time = (up + Math.sqrt(up * up + 2 * GRAVITY * Math.max(.1, hipsUp - .25))) / GRAVITY, turns = 2 * Math.PI * (1.33 + more * .05) / time;
    // (a turn about the car's right: the head goes back toward the car first)
    f.body = thrown(P, [vx, up, vz], [rx * turns, (pick * 2 - 1) * .3, rz * turns], -.6); f.points = f.body.p; f.hood = true;
    return f;
  }
  // (never as fast as the car: a throw of a few car lengths, whatever the speedometer says)
  const along = Math.min(8, Math.max(1.4 + v * .42, v * 1.05)), off = 1.6 + Math.min(1.9, v * .1), up = w.rides && v < TUMBLE.thrown ? 1.2 : 2.2 + Math.min(1.4, (v - 6) * .08);
  const vx = fx * along + rx * side * off, vz = fz * along + rz * side * off, l = Math.hypot(vx, vz);
  // Turned just so far, as it flies, that it comes down on the front (or, one in four, on the back).
  const time = (up + Math.sqrt(up * up + 2 * GRAVITY * Math.max(.1, hipsUp - .25))) / GRAVITY, turns = (more < .25 ? -1.15 : 1.3 + pick * .5) / time;
  f.body = thrown(P, [vx, up, vz], [vz / l * turns, (pick * 2 - 1) * 1.1, -vx / l * turns]); f.points = f.body.p;
  return f;
}

/** Out of a fast car's way with a leap of `reach` metres along (dx, dz); the car is there in `left` s. */
export function leapAway(w, dx, dz, reach, left = .9) {
  const l = Math.hypot(dx, dz) || 1, n = w.falls = (w.falls ?? 0) + 1, pick = hash(w.id ^ n * 104729), when = hash(w.id ^ n * 7907);
  const move = left < .5 ? (pick < .6 ? 'dive' : 'leap') : pick < .5 ? 'leap' : pick < .75 && reach < 2.7 ? 'hop' : 'dive';
  return w.fall = { kind: 'leap', move, phase: 'windup', t: 0, home: homeOf(w), dx: dx / l, dz: dz / l, reach, begin: w.pointsNow?.() ?? null, points: null, again: 0,
    see: clamp(left - .66, 0, TUMBLE.see) * when, lead: when < .5 ? 0 : 1, dazed: when, mood: hash(w.id ^ n * 6971) < .6 ? 'hands' : 'fist', floors: new Map(), lift: 0 };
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

/** What is over the car stays over it: legs and arms go up onto the hood, not through it. (A very fast car is gone in a moment.) */
function overHood(p, was, car, y) {
  const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
  for (let i = 0; i < JOINTS; i++) {
    const dx = p[i][0] - car.x, dz = p[i][2] - car.z, along = dx * fx + dz * fz, side = Math.abs(-dx * fz + dz * fx);
    if (Math.abs(along) > CAR.halfLength || side > CAR.halfWidth) continue;
    // (low at the nose, as high as the seats from the windshield back)
    const up = y + .62 + .5 * smooth((CAR.halfLength - along) / 2) - p[i][1];
    if (up > 0) { const k = Math.min(up, 3.6 * DT); p[i][1] += k; was[i][1] += k; }
  }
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
  /** The actor's joints for this tick; the pose they were in before all this fades out of it. */
  const draw = () => {
    f.before = f.points; f.points = drawActor(f.actor); w.x = f.actor.H[0]; w.z = f.actor.H[2]; w.heading = f.actor.heading; w.v = 0; w.groundSpeed = undefined;
    if (f.begin) { const k = smooth((f.age = (f.age ?? 0) + DT) / .18); if (k < 1) f.points = f.points.map((p, i) => mix(f.begin[i], p, k)); else f.begin = null; }
    if (f.before) f.points = follow(f.before, f.points, .15);
  };
  const actor = () => f.actor ??= createActor(w.x, w.z, w.heading, env.height);
  /** The eyes go to the car, `k` of the way. */
  const watch = (k) => {
    if (!car || k <= 0) { f.look = null; return; }
    const F = facing(w.heading), dx = car.x - w.x, dz = car.z - w.z, d = Math.hypot(dx, dz) || 1;
    f.look = [F[0] + (dx / d - F[0]) * k, -.04, F[2] + (dz / d - F[2]) * k];
  };
  /** On their feet: a fist, the hands, a laugh. */
  const cheer = () => {
    next('mood');
    w.thrill = { kind: f.mood, start: env.tick, end: env.tick + Math.round(TUMBLE.mood / DT), back: 0 };
  };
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
    case 'stagger': {
      // The push takes the hips, the shoulders come after; then they are ahead of the feet, and no step is quick enough.
      const a = actor(), k = f.t / f.topple, touching = car && clearOfCar(w, car) < .32, most = 11 * DT;
      // (as long as the bumper is at their legs they go as fast as it does, and off to the side)
      const go = Math.max(f.go * (1 - .35 * k), touching ? Math.abs(car.speed) + .5 : 0), was = f.now ?? 0, now = f.now = go > was ? Math.min(go, was + 90 * DT) : Math.max(go, was - most);
      const under = f.under = (f.under ?? 0) + ((touching ? 2.4 : 0) - (f.under ?? 0)) * (touching ? .2 : .06);
      const [px, pz] = f.push, turn = smooth(f.t / .5), hx = px + (f.dx - px) * turn, hz = pz + (f.dz - pz) * turn;
      a.V = [hx * now + f.side[0] * under, hz * now + f.side[1] * under];
      const lean = -.3 * Math.sin(Math.PI * Math.min(1, f.t / .3)) + .74 * Math.max(0, k - .18) ** 2 / .67;
      turnActor(a, Math.atan2(f.dx, -f.dz), Math.abs(Math.cos(a.heading - Math.atan2(f.dx, -f.dz)) + 1) < .6 ? 0 : 2.2);
      carry(a, k < .65 ? wheel(a, ARMS.out, 1) : ARMS.ahead, [f.dx * lean, f.dz * lean], 14);
      stepFeet(a, env, .84 - .16 * k * k, 1.35);
      draw();
      if (k >= 1 && f.before) { f.body = letGo(f.points, f.before); f.points = f.body.p; f.actor = null; next('air'); }
      break;
    }
    case 'windup': {
      const a = actor(), t = f.t - f.see, on = Math.atan2(f.dx, -f.dz), { crouch, push } = TUMBLE, speed = f.move === 'dive' ? clamp(f.reach / .62, 3, 4.6) : f.move === 'hop' ? clamp(f.reach / .72, 2.2, 3.4) : clamp(f.reach / .66, 2.6, 4.2);
      const rise = f.move === 'dive' ? 1.7 : f.move === 'hop' ? 2.3 : 2.1;
      f.at ??= [...a.H];
      if (t < crouch) {
        // Sees it (a start, the hands come up), then down in the knees, the weight to the side it goes.
        const k = smooth(t / crouch);
        if (f.move !== 'hop') turnActor(a, on, t < 0 ? 0 : 5.5);
        carry(a, t < 0 ? ARMS.guard : ARMS.back, t < 0 ? [-f.dx * .1, -f.dz * .1] : [f.dx * .42 * k, f.dz * .42 * k], t < 0 ? 12 : 16);
        a.H = [f.at[0] + f.dx * .1 * k, f.at[1] - .035 * smooth((f.t) / .12) - .19 * k, f.at[2] + f.dz * .1 * k];
        watch(smooth(f.t / .12) * (1 - k));
      } else {
        // The push: from still to the speed of the leap, off the far leg.
        const s = Math.min(push, t - crouch), k = s * s / (2 * push), far = f.move === 'hop' ? null : f.lead;
        a.H = [f.at[0] + f.dx * (.1 + speed * k), f.at[1] - .225 + rise * k, f.at[2] + f.dz * (.1 + speed * k)];
        if (far !== null) { const foot = a.home ??= [...a.feet[far]], u = smooth(s / push); a.feet[far] = [foot[0] + f.dx * .3 * u, foot[1] + .24 * u, foot[2] + f.dz * .3 * u]; }
        carry(a, f.move === 'dive' ? ARMS.ahead : f.move === 'hop' ? ARMS.up : f.lead ? [ARMS.drive[1], ARMS.drive[0]] : ARMS.drive, [f.dx * (f.move === 'dive' ? .75 : .3), f.dz * (f.move === 'dive' ? .75 : .3)], 16);
        watch(0);
      }
      draw();
      if (t >= crouch + push) {
        if (f.move === 'dive') {
          const turns = 1.5; // (over the hands, onto the shoulder)
          f.body = thrown(f.points, [f.dx * speed, rise, f.dz * speed], [f.dz * turns, (f.dazed - .5) * 2, -f.dx * turns]); f.points = f.body.p; f.actor = null;
        } else takeOff(a, [f.dx * speed, f.dz * speed], rise, f.lead, env.height, f.move === 'hop');
        next('air');
      }
      break;
    }
    case 'air': {
      if (f.actor) {
        const a = f.actor, u = a.fly.t / a.fly.time, x = a.H[0] + a.V[0] * .08, z = a.H[2] + a.V[1] * .08;
        if (env.wall(x, z)) { a.fly.at[0] -= a.V[0] * DT; a.fly.at[2] -= a.V[1] * DT; }
        carry(a, f.move === 'hop' ? (u < .6 ? ARMS.up : ARMS.out) : u < .45 ? (f.lead ? [ARMS.drive[1], ARMS.drive[0]] : ARMS.drive) : ARMS.out, [f.dx * .22, f.dz * .22], 9);
        const down = fly(a); draw();
        if (down) { a.V = a.V.map((v) => v * (f.move === 'hop' ? .45 : .8)); next('land'); }
        break;
      }
      brace(f.body, env.height, f.kind === 'hit' && !f.dx ? smooth((f.t - .12) / .25) * (f.t < 1.6 ? 1 : 0) : f.t < 1.4 ? 1 : 0);
      stepFall(f.body, { wall: (x, z) => env.wall(x, z), height: (x, z) => env.height(x, z), things: [] });
      if (car && f.kind === 'hit' && f.t < 1 && Math.abs(car.speed) < 16) overHood(f.body.p, f.body.was, car, env.height(car.x, car.z));
      f.points = f.body.p; lie(f.points); w.v = 0; w.groundSpeed = undefined;
      if (f.body.done) next('lie');
      break;
    }
    case 'land': {
      // The knees take the weight, a few steps take the speed, and they turn round to look at that car.
      const a = f.actor, speed = Math.hypot(...a.V), slow = Math.max(0, speed - (f.move === 'hop' ? 4 : 3.6) * DT), k = smooth(f.t / .5), to = car ? Math.atan2(car.x - a.H[0], a.H[2] - car.z) : a.heading;
      a.V = speed > .02 ? a.V.map((v) => v * slow / speed) : [0, 0];
      const left = f.t > .22 ? turnActor(a, to, 3.2) : 9, much = Math.min(1, speed / 2);
      carry(a, f.t < .7 && speed > .3 ? wheel(a, ARMS.out, much) : ARMS.down, [f.dx * .34 * (1 - k) + f.dx * speed * .05, f.dz * .34 * (1 - k) + f.dz * speed * .05], 8);
      stepFeet(a, env, .72 + (STANDS - .72) * smooth((f.t - .15) / .5));
      watch(smooth((f.t - .1) / .3));
      draw();
      if ((left < .35 && !a.swing && speed < .05 && f.t > .8) || f.t > 2.6) { f.points = f.actor = f.look = null; cheer(); }
      break;
    }
    case 'lie':
      // (a car that stands beside them: they wait a moment for it to go, and longer only if it is over them)
      if (f.t < .5 && f.body) { settle(f.body); stepFall(f.body, { wall: (x, z) => env.wall(x, z), height: (x, z) => env.height(x, z), things: [] }); f.points = f.body.p; lie(f.points); }
      // (a car that stands on top of them: they crawl out to the side, one arm and leg and then the other)
      if (car && f.t > .6 && Math.abs(car.speed) < .5 && f.points && (f.out || near(.35))) crawlOut(f, w, car, env, lie);
      if (f.t > (f.kind === 'hit' ? TUMBLE.lie + TUMBLE.dazed * f.dazed : TUMBLE.roll + .3 * f.dazed) && !near(f.out ? .3 : f.t < 3.5 ? .9 : .15) || f.t > 8) { f.rise = gettingUp(f.points.map((p) => [...p]), env.height); f.room = clearOfWall(f.rise.x, f.rise.z, env.wall); f.heading0 = w.heading; next('up'); }
      break;
    case 'up': {
      const time = f.kind === 'hit' ? TUMBLE.up : TUMBLE.up * .85, u = Math.min(1, f.t / time);
      const rise = f.rise.at(u), k = smooth(u / .8);
      f.points = follow(f.points, f.room ? rise.map(([x, y, z]) => [x + f.room[0] * k, y, z + f.room[1] * k]) : rise, .048, 1); lie(f.points); w.heading = f.rise.heading;
      f.shoes = smooth((u - .55) / .3);
      if (f.t >= time) { f.points = null; f.body = f.rise = null; cheer(); }
      break;
    }
    case 'mood':
      w.v = 0;
      if (car) { const want = Math.atan2(car.x - w.x, w.z - car.z), turn = Math.atan2(Math.sin(want - w.heading), Math.cos(want - w.heading)); w.heading += Math.max(-4 * DT, Math.min(4 * DT, turn)); }
      if (f.t >= TUMBLE.mood) { w.thrill = null; next('back'); }
      break;
  }
  return w.fall;
}

/** The shortest way [dx, dz] from a place in a wall, or right at one, to where a person can stand; null: they can stand there. */
function clearOfWall(x, z, wall) {
  if (!wall(x, z)) return null;
  for (let r = .15; r < 1.3; r += .15) for (let i = 0; i < 12; i++) {
    const dx = Math.sin(i * Math.PI / 6) * r, dz = Math.cos(i * Math.PI / 6) * r;
    if (!wall(x + dx, z + dz)) return [dx, dz];
  }
  return null;
}

/** Elbow and hand of one side go with the knee and foot of the other; the trunk goes on evenly. */
const LIMBS = { [J.elL]: .5, [J.haL]: .8, [J.knR]: .5, [J.anR]: .8, [J.elR]: -.5, [J.haR]: -.8, [J.knL]: -.5, [J.anL]: -.8 };
/** One tick of the way out from under a car that stands: to the nearer side, or to the other one if a wall is there. */
function crawlOut(f, w, car, env, lie) {
  const rx = Math.cos(car.heading), rz = Math.sin(car.heading), side = (w.x - car.x) * rx + (w.z - car.z) * rz, way = CAR.halfWidth + .4;
  if (!f.out) {
    const free = (s) => !env.wall(w.x + rx * (s * way - side), w.z + rz * (s * way - side)), near = side < 0 ? -1 : 1;
    f.out = free(near) ? near : free(-near) ? -near : 0;
  }
  if (!f.out || side * f.out >= way) return;
  f.points = f.points.map(([x, y, z], i) => {
    const step = f.out * 1.4 * DT * (1 + (LIMBS[i] ?? 0) * Math.sin(f.t * 9)), nx = x + rx * step, nz = z + rz * step;
    return [nx, y + env.height(nx, nz) - env.height(x, z), nz];
  });
  lie(f.points);
}

/** The ground and the walls for one body, read once for each quarter metre it passes over: fourteen joints ask twice a tick. */
export function bodyGround(fall, y0, height, wall) {
  const cells = fall.floors ??= new Map();
  const at = (x, z) => {
    const cx = Math.round(x * 4), cz = Math.round(z * 4), key = cx * 1000003 + cz;
    let c = cells.get(key);
    // (the highest of the cell's middle and its four corners: a joint over the curb side of a cell that straddles the
    // curb's edge lies on the curb, not 15 cm down in it at the road's height)
    if (!c) { const x0 = cx / 4, z0 = cz / 4, y = Math.max(height(x0, z0), height(x0 - .125, z0 - .125), height(x0 + .125, z0 - .125), height(x0 - .125, z0 + .125), height(x0 + .125, z0 + .125)); cells.set(key, c = { y, solid: wall(x0, z0) || !Number.isFinite(y) || y < y0 - .9 || y > y0 + .9 }); }
    return c;
  };
  return { height: (x, z) => { const c = at(x, z); return c.solid ? y0 : c.y; }, wall: (x, z) => at(x, z).solid };
}
