// One run down a hill: ride, fall, get up, ride on, to the bottom. Joins ride.mjs, ragdoll.mjs and score.mjs, and knows
// nothing of the screen. Pure (the caller's env reads the street).
import { pose } from '../bail/bail.mjs';
import { KICKER, hillOf, makeCourse } from './hills.mjs';
import { boardAxes, smooth, stance } from './poses.mjs';
import { middleOf, rise, settleBy, speedOf, startFall, stepFall } from './ragdoll.mjs';
import { G, gapTo } from '../bail/things.mjs';
import { makeRide, stepRide } from './ride.mjs';
import { finishScore, makeScore, scoreEvent, scoreSpeed } from './score.mjs';

export const RUN = Object.freeze({
  /** The run begins this far down the course (m): the car the player came in stands behind it. */
  from: 7,
  /** A fall on the street is over about this long after it began (s). Getting up (s), the speed after it (m/s), and how long after it a contact is only a bump (s). */
  stop: 2.5, rise: 0.95, after: 3.5, grace: 1.2,
  /** Past the end the rider drags a foot (m/s^2) for at most this long (s). */
  drag: 6, rollOut: 2.4,
  /** Up to this speed the rider steps off the board; faster is a tumble, as out of a car (m/s). */
  step: 4.5,
  /** This far from the street's middle the rider is put back on the hill (m). */
  lost: 16,
  /** A run ends by itself after this long (s). */
  most: 240,
});

/**
 * space: { height(x, z, y), wall(x, z, y), things(point), vehicles?(point) } (see ride.mjs env; `things` is asked once a
 * step, `vehicles` for the cars at a kicker ahead).
 * Returns { step(input, dt) -> events, ... }; phase: 'ride' | 'fall' | 'rise' | 'out' (past the end) | 'done' | 'left' (off the board for good: leave()).
 */
export function createRun(hill, space, { seed = 1 } = {}) {
  const course = makeCourse(typeof hill === 'string' ? hillOf(hill) : hill);
  const height = (x, z, y) => space.height(x, z, y) + course.kicker(x, z);
  let things = [];
  const env = { height, along: course.along, wall: space.wall, get things() { return things; } };
  /** On the board at a point of the course ({ x, z, heading, y? }), wheels along the street's slope there. */
  const mounted = (p, speed) => {
    const y = p.y ?? height(p.x, p.z, Infinity), sx = Math.sin(p.heading) * 0.6, sz = -Math.cos(p.heading) * 0.6;
    return makeRide(p.x, y, p.z, p.heading, speed, Math.max(-0.7, Math.min(0.7, (height(p.x + sx, p.z + sz, y) - y) / 0.6)));
  };
  let ride = mounted(course.at(RUN.from, 1.6), RUN.after), before = ride;
  let phase = 'ride', fall = null, up = null, loose = null, clock = 0, out = 0, grace = 0, falls = 0, crouch = 0, airy = 0, random = seed, leaving = false;
  const score = makeScore();
  const next = () => (random = (random * 16807 + 11) % 2147483647) / 2147483647;

  /** A clear spot on the street near `s` metres down: no car, post, person or wall within a step of it. */
  function clearSpot(s, d) {
    const tries = [d, 1.6, 0, -1.6, 2.8, -2.8];
    for (let ahead = 0; ahead < 24; ahead += 3) for (const t of tries) {
      const p = course.at(Math.min(course.length - 2, Math.max(1, s + ahead)), Math.max(-3.2, Math.min(3.2, t)));
      const y = height(p.x, p.z, Infinity);
      if (course.kicker(p.x, p.z) || space.wall(p.x, p.z, y)) continue;
      if (space.things({ x: p.x, z: p.z, y }).every((o) => gapTo(o, p.x, p.z) > 1.1)) return { ...p, y };
    }
    const p = course.at(s, 0);
    return { ...p, y: height(p.x, p.z, Infinity) };
  }
  const board = (r) => ({ x: r.x, y: r.y, z: r.z, heading: r.heading, pitch: Math.atan(r.grounded ? r.slope : r.speed > 1 ? Math.max(-0.5, Math.min(0.35, (r.vy / r.speed) * 0.6)) : 0) });
  const how = (r, t = clock) => ({ lean: r.lean, tuck: r.tuck, crouch, air: airy, push: r.pushing, t });
  const joints = () => stance(board(ride), how(ride));

  function begin(hit) {
    falls++;
    fall = startFall(joints(), hit, next() * 2 - 1);
    // The board goes on by itself: a point that rolls and spins until it lies still.
    loose = { x: ride.x, y: ride.y, z: ride.z, vx: hit.vx * 0.45 + hit.nx * 2, vy: Math.max(0, hit.vy) + 1.8, vz: hit.vz * 0.45 + hit.nz * 2, heading: ride.heading, roll: 0, spin: (next() - 0.5) * 9, tumble: 4 + next() * 5, still: false };
    phase = 'fall';
  }
  function roll(dt) {
    const b = loose;
    if (!b || b.still) return;
    b.vy -= G * dt;
    const nx = b.x + b.vx * dt, nz = b.z + b.vz * dt;
    if (env.wall(nx, nz, b.y) || things.some((t) => !t.person && gapTo(t, nx, nz) < 0.2 && b.y < (t.top ?? 1.5))) { b.vx *= -0.3; b.vz *= -0.3; } else { b.x = nx; b.z = nz; }
    b.y += b.vy * dt; b.heading += b.spin * dt; b.roll += b.tumble * dt;
    const h = height(b.x, b.z, b.y);
    if (b.y > h) return;
    b.y = h;
    b.vy = b.vy < -1.2 ? -b.vy * 0.3 : 0;
    const k = Math.exp(-2.6 * dt); b.vx *= k; b.vz *= k; b.spin *= k;
    b.tumble *= Math.exp(-9 * dt);
    if (!b.vy) b.roll += (Math.round(b.roll / Math.PI) * Math.PI - b.roll) * Math.min(1, dt * 14);
    if (Math.hypot(b.vx, b.vz) < 0.15 && !b.vy) b.still = true;
  }

  function step(input, dt) {
    if (phase === 'done' || phase === 'left') return [];
    clock += dt; before = ride;
    const middle = fall ? middleOf(fall.p) : [ride.x, ride.y, ride.z];
    things = space.things({ x: middle[0], z: middle[2], y: middle[1] });
    const events = [];
    for (const k of course.kickers) {
      if (Math.abs(k.x - middle[0]) > 45 || Math.abs(k.z - middle[2]) > 45) continue;
      const u = KICKER.length / 2, cx = k.x + Math.sin(k.heading) * u, cz = k.z - Math.cos(k.heading) * u;
      const taken = (space.vehicles?.({ x: cx, z: cz, y: middle[1] }) ?? things).some((t) => t.box && gapTo(t, cx, cz) < 2.6);
      k.up = Math.max(0, Math.min(1, k.up + (taken ? -4 : 2.5) * dt));
    }
    if (phase === 'ride' || phase === 'out') {
      const o = stepRide(ride, phase === 'out' ? { steer: input.steer * 0.4 } : input, env, dt);
      ride = o.ride;
      if (phase === 'out') ride.speed = Math.max(0, ride.speed - RUN.drag * dt);
      grace = Math.max(0, grace - dt);
      crouch += ((ride.grounded ? 0 : 0.1) - crouch) * Math.min(1, dt * 5);
      airy += ((ride.grounded ? 0 : Math.min(1, ride.high * 1.6)) - airy) * Math.min(1, dt * 9);
      for (const e of o.events) {
        if (e.type === 'land') crouch = Math.min(1, crouch + Math.max(0, e.impact) * 0.14);
        if (e.type === 'bail') {
          if (grace > 0 || phase === 'out') { ride = { ...ride, speed: Math.min(ride.speed, 2), x: before.x + e.nx * 0.05, z: before.z + e.nz * 0.05 }; continue; }
          begin(e);
        }
        const shown = phase === 'out' ? null : scoreEvent(score, e);
        events.push(shown ? { ...e, ...shown } : e);
      }
      if (phase === 'ride') {
        scoreSpeed(score, ride.speed, dt);
        const at = course.along(ride.x, ride.z);
        if (at.s >= course.length - 0.5 || clock > RUN.most) { phase = 'out'; finishScore(score); events.push({ type: 'finish', text: score.clean ? 'No falls!' : 'Finish!', points: score.clean }); }
        else if (Math.abs(at.d) > RUN.lost) { const p = clearSpot(at.s, 0); ride = mounted(p, RUN.after); before = ride; grace = RUN.grace; events.push({ type: 'back' }); }
      } else if (phase === 'out' && ((out += dt) > RUN.rollOut || ride.speed < 0.2)) phase = 'done';
    } else if (phase === 'fall') {
      stepFall(fall, env); settleBy(fall, RUN.stop, height); roll(dt);
      if (fall.thud > 2) events.push({ type: 'thud', speed: fall.thud });
      if (fall.done) {
        const at = course.along(middle[0], middle[2]), p = clearSpot(at.s, at.d);
        up = { t: 0, from: fall.p.map((q) => [...q]), to: mounted(p, 0) };
        phase = 'rise';
      }
    } else if (phase === 'rise') {
      up.t += dt; roll(dt);
      if (up.t >= RUN.rise && leaving) phase = 'left';
      else if (up.t >= RUN.rise) { ride = { ...up.to, speed: RUN.after }; before = ride; fall = up = loose = null; crouch = 0.5; airy = 0; grace = RUN.grace; phase = 'ride'; events.push({ type: 'up' }); }
    }
    return events;
  }

  /** What is drawn `alpha` (0..1) between the last two steps: { joints, look, feet, board: { x, y, z, heading, pitch, roll }, at }. */
  function drawn(alpha = 1) {
    if (phase === 'fall' || phase === 'rise' || (phase === 'left' && up)) {
      const u = up ? Math.min(1, up.t / RUN.rise) : 0, P = up ? rise(up.from, leaving ? pose(up.to, 'stand') : stance(board(up.to), { crouch: 0.6 * (1 - u) }), u) : fall.p;
      const m = middleOf(P), target = up && !leaving ? up.to : null, k = up ? smooth((u - 0.45) / 0.5) : 0;
      // (the board comes back under the feet while the rider gets up; it lies where it is after leave())
      const mixTurn = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
      const b = { x: loose.x, y: loose.y, z: loose.z, heading: loose.heading, pitch: 0, roll: loose.roll };
      if (target) { b.x += (target.x - b.x) * k; b.y += (target.y - b.y) * k + Math.sin(Math.PI * k) * 0.5; b.z += (target.z - b.z) * k; b.heading = mixTurn(b.heading, target.heading, k); b.roll = mixTurn(b.roll, 0, k); }
      const heading = course.along(m[0], m[2]).heading;
      return { joints: P, look: u > 0.65 ? [Math.sin(heading), -0.1, -Math.cos(heading)] : null, feet: null, board: b,
        at: { x: m[0], y: Math.max(height(m[0], m[2], m[1]), m[1] - 0.9), z: m[2], heading, speed: phase === 'fall' ? speedOf(fall) : 0 } };
    }
    const mix = (k) => before[k] + (ride[k] - before[k]) * alpha, turned = before.heading + Math.atan2(Math.sin(ride.heading - before.heading), Math.cos(ride.heading - before.heading)) * alpha;
    const r = { ...ride, x: mix('x'), y: mix('y'), z: mix('z'), lean: mix('lean'), slope: mix('slope'), heading: turned };
    const at = board(r), { f } = boardAxes(r.heading, at.pitch), side = [Math.cos(r.heading), 0, Math.sin(r.heading)];
    const ways = [[side[0] * 0.85 + f[0] * 0.5, f[1] * 0.5, side[2] * 0.85 + f[2] * 0.5], r.pushing ? [f[0], f[1], f[2]] : [side[0], 0, side[2]]];
    return { joints: stance(at, how(r)), look: [f[0], f[1] - 0.05, f[2]], feet: ways, board: { ...at, roll: r.grounded ? r.lean * 0.4 : 0 }, at: { x: r.x, y: r.y, z: r.z, heading: r.heading, speed: r.speed } };
  }

  /** The rider gets off for good: a step at a walking pace, a tumble when faster or in the air. False past the end. */
  function leave() {
    if (leaving || phase === 'out' || phase === 'done' || phase === 'left') return false;
    leaving = true;
    if (phase !== 'ride') return true; // (already falling or getting up: up again, and then on foot)
    if (ride.grounded && ride.speed <= RUN.step) { phase = 'left'; return true; }
    const s = Math.sin(ride.heading), c = Math.cos(ride.heading);
    begin({ vx: ride.speed * s, vy: ride.grounded ? ride.slope * ride.speed : ride.vy, vz: -ride.speed * c, nx: 0, nz: 0, why: 'leave' });
    return true;
  }

  return {
    step, leave, drawn, course, score,
    get phase() { return phase; }, get clock() { return clock; }, get falls() { return falls; }, get ride() { return ride; },
    /** Metres down the hill, 0 to its length. */
    get s() { return Math.max(0, Math.min(course.length, course.along(...(fall ? [middleOf(fall.p)[0], middleOf(fall.p)[2]] : [ride.x, ride.z])).s)); },
    /** The rider as a walker of the game (src/sim/foot.ts): people, traffic and streaming go by it. */
    walker() {
      const m = fall ? middleOf(up ? up.from : fall.p) : null;
      if (phase === 'left' && up) return { x: up.to.x, y: up.to.y, z: up.to.z, heading: up.to.heading, speed: 0 };
      return { x: m ? m[0] : ride.x, y: m ? m[1] - 0.1 : ride.y, z: m ? m[2] : ride.z, heading: m ? course.along(m[0], m[2]).heading : ride.heading, speed: m ? (up ? 0 : speedOf(fall)) : ride.speed };
    },
  };
}
