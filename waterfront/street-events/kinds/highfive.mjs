// High five: ten small robots stand in a row along the line beside your lane, each with a big foam hand up. Drive by close enough
// and every hand gets its slap: slap, slap, slap, a note higher and a dollar each time, and the hand whirls round and round. All
// ten: a flourish and five dollars more. Whoever drives too close knocks them over; they giggle, it counts just the same.
// (The hands wave in a wave from far off and are bigger there, so that a row of robots reads from 300 ft away.)
import { CAR } from '../../../src/sim/car.ts';
import { hz } from '../../loop-sounds/score.mjs';
import { about, times, turned } from '../body.mjs';
import { createMeeting } from '../meeting.mjs';
import { cue, noteAt } from '../sounds.mjs';

export const FIVE = Object.freeze({
  robots: 10, apart: 2.5, // in a row along the street (m from one to the next)
  beside: 1.25, // from the side of a car that keeps its lane to the middle of a robot (m)
  reach: 2.15, // so near the car's side a hand reaches it: a hop to the side if need be (m)
  door: 1.1, // the slap falls when this place of the car, so far ahead of its middle, is at the robot (m)
  parked: 2.2, // a car parked at the curb takes so much of the street (m)
  size: 1.2, hand: 1.6, shoulder: 0.74, kg: 14, // the robot, its hand, the height of its shoulder (m)
  each: 100, all: 500, // cents
  near: 17, far: 4.5, // a hand keeps its size on the screen from 17 m on, up to so much bigger than it is
  readyS: 2.2, // so long before the car is there they beep and hold their hands still
  spins: 3, spinS: 1.5, hop: 0.42, // turns of a slapped hand, and how high its robot jumps (m)
  upS: 1.6, byeS: 2, goS: 4.2, tail: 5.5, // s after the last slap: the fallen get up, they roll off, and are gone
});
const SIZE = Object.freeze([0.62 * FIVE.size, 0.78 * FIVE.size, 0.72 * FIVE.size]);
const COLORS = Object.freeze(['#ff3b30', '#ff7a1a', '#ffc81e', '#a8dc2a', '#2fce6b', '#1fc3c9', '#2f8dff', '#7a63ff', '#c44dff', '#ff4f9e']), GOLD = Object.freeze([1.55, 0.92, 0.06]);

const fives = new Map();
/** The n-th slap: a clap of foam and a bell, a note higher each time. */
function five(n) {
  if (!fives.has(n)) fives.set(n, cue('five' + n, 0.19, [
    { wave: 'noise', hz: 1, attack: 0.001, hold: 0.012, release: 0.07, gain: 0.9, filter: { type: 'bandpass', hz: 1500, q: 0.8 } },
    { wave: 'sine', hz: noteAt(n), attack: 0.002, release: 0.2, at: 0.008 }, { wave: 'triangle', hz: noteAt(n) * 2, gain: 0.25, attack: 0.001, release: 0.1, at: 0.008 },
  ]));
  return fives.get(n);
}
const READY = cue('hands-up', 0.12, ['D5', 'F#5', 'A5'].map((n, i) => ({ wave: 'square', hz: hz(n), at: i * 0.09, hold: 0.04, release: 0.05, gain: 0.6, filter: { type: 'lowpass', hz: 2600 } })));
const GIGGLE = cue('giggle', 0.1, [0, 0.09, 0.18].map((at, i) => ({ wave: 'square', hz: 740 + i * 90, glide: [1050 + i * 90, 0.06], at, hold: 0.03, release: 0.04, gain: 0.55, filter: { type: 'lowpass', hz: 2600 } })));
const ALL = cue('all-ten', 0.2, ['D5', 'F#5', 'A5', 'D6', 'F#6'].map((n, i) => ({ wave: 'triangle', hz: hz(n), at: i * 0.06, hold: 0.06, release: i === 4 ? 0.6 : 0.16 })));

const ease = (k) => 1 - (1 - Math.max(0, Math.min(1, k))) ** 3;
/** How far a slapped hand has turned `t` seconds later (rad): whole turns, quick at first. */
export const spinAt = (t) => FIVE.spins * 2 * Math.PI * ease(t / FIVE.spinS);
/** How high a robot is off the ground `t` seconds after its slap: two hops, the second one smaller (m). */
export const hopAt = (t) => (t < 0 || t > 0.95 ? 0 : t < 0.5 ? FIVE.hop * Math.sin((t / 0.5) * Math.PI) : FIVE.hop * 0.45 * Math.sin(((t - 0.5) / 0.45) * Math.PI));

/**
 * How far to the right of the street's line the row stands (m), or null when there is no room for it: on the left of where the
 * player drives now (in the lane they keep, on a wide street the outer one too), clear of whoever is parked at the curb.
 */
export function lineFor(route, s, car = null) {
  const { width, oneway } = route.street(s), lane = route.lane(s), room = width / 2 - FIVE.parked, side = CAR.halfWidth + FIVE.beside;
  const here = car ? route.nearest(car.x, car.z).d : lane, mine = Math.max(oneway ? -room + CAR.halfWidth : lane, Math.min(room - CAR.halfWidth, here));
  const off = mine - side;
  return Math.abs(off) + SIZE[0] / 2 < room ? off : Math.abs(lane - side) + SIZE[0] / 2 < room ? lane - side : null;
}

let serial = 0;
export const highfive = Object.freeze({
  id: 'highfive', size: 'small', family: 'close', weight: 1.1, along: false,
  needs: Object.freeze({ width: 8, slopeMost: 0.08, clear: Object.freeze([30, 50]), room: 60, tall: 3 }),
  start(env, at) {
    const { route, s } = at, N = FIVE.robots, off = lineFor(route, s, env.car()), key = 'street-five-' + ++serial + '-';
    if (off === null) return null;
    const row = Array.from({ length: N }, (_, i) => {
      const p = route.at(s + i * FIVE.apart, off);
      return { key: key + i, kind: 'street-robot', x: p.x, z: p.z, y: env.ground(p.x, p.z), yaw: Math.PI - p.heading, kg: FIVE.kg, size: SIZE, heading: p.heading, side: 1, arm: 1, hit: null, way: 1, lunge: 0, down: false, up: null };
    });
    if (row.some((r) => env.blocked(r.x, r.z, 0.6))) return null;
    const bodies = env.actors.robots.take(N), hands = bodies && env.actors.hands.take(N);
    if (!hands) { bodies?.free(); return null; }
    const mid = { x: (row[0].x + row[N - 1].x) / 2, z: (row[0].z + row[N - 1].z) / 2 }, half = ((N - 1) / 2) * FIVE.apart;
    const items = row.map(({ key: k, kind, x, y, z, yaw, kg, size }) => ({ key: k, kind, x, y, z, yaw, kg, size }));
    row.forEach((_, i) => hands.tint(i, COLORS[i % COLORS.length]));
    const curb = Math.max(1, route.street(s).width / 2 + off - 0.9); // (so far it is to the curb on the left)
    let there = true, done = 0, fallen = 0, t = 0, last = 0, ready = false, ended = false;
    const source = env.knocks.add({ near: (p, reach) => (there && Math.hypot(p.x - mid.x, p.z - mid.z) < reach + half + 3 ? items : []) });
    env.traffic.scene(row);
    const meeting = createMeeting({ sees: () => env.places.sees(env.car(), mid, 2.5), reach: half + 5 });
    /** Robot i has had its high five. */
    function slap(i, r, car) {
      r.hit = last = t;
      hands.tint(i, GOLD);
      env.sound.play(five(done++), r);
      env.pay.add(FIVE.each);
      if (done < N) return;
      env.pay.add(FIVE.all);
      env.sound.play(ALL);
      // (over the hood, and along with the car: at 40 mph the last robot is behind the player by now)
      const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
      env.actors.confetti.burst(car.x + sin * 6, car.y + 1.8, car.z - cos * 6, { n: 60, up: 7, out: 4, along: [sin * car.speed, -cos * car.speed] });
      env.crowd.loud(r.x, r.z);
    }
    return {
      tail: FIVE.tail,
      step(dt, car) {
        t += dt;
        const how = meeting.step(dt, mid, car), sin = Math.sin(car.heading), cos = Math.cos(car.heading);
        if (!ready && meeting.ahead > 0 && meeting.distance - half < Math.max(16, Math.abs(car.speed) * FIVE.readyS)) { ready = true; env.sound.play(READY, row[0]); }
        for (let i = 0; i < N; i++) {
          const r = row[i];
          if (!r.down && env.knocks.knocked(r.key)) { // (over it goes: that counts too)
            r.down = true; fallen++;
            env.sound.play(GIGGLE, r);
            if (r.hit === null) slap(i, r, car); else last = t;
          }
          if (r.hit !== null) continue;
          const dx = r.x - car.x, dz = r.z - car.z, along = dx * sin - dz * cos, across = dx * cos + dz * sin;
          // (each holds its hand out to the side the player comes by)
          const right = -dx * Math.cos(r.heading) - dz * Math.sin(r.heading);
          if (Math.abs(right) > 0.5) r.side = Math.sign(right);
          if (along > FIVE.door || along < -CAR.halfLength || Math.abs(across) > CAR.halfWidth + FIVE.reach || Math.abs(r.y - car.y) > 3) continue;
          r.way = car.speed * Math.cos(car.heading - r.heading) < 0 ? -1 : 1;
          r.lunge = Math.max(0, Math.abs(across) - CAR.halfWidth - FIVE.beside);
          slap(i, r, car);
        }
        if (ended) return null;
        if (done && (how || (t - last > 0.7 && (done === N || (t - last > 1.6 && meeting.ahead < -half))))) { ended = true; return 'joined'; }
        if (how) { ended = true; return how; }
        return null;
      },
      draw(dt, car) {
        for (let i = 0; i < N; i++) {
          const r = row[i], since = r.hit === null ? -1 : t - r.hit, bye = ended ? t - last - FIVE.byeS - i * 0.05 : -1;
          r.arm += (r.side - r.arm) * (1 - Math.exp(-9 * dt)); // (1: out to the right of the street, -1: to the left)
          const spin = since < 0 ? 0 : -r.way * r.side * spinAt(since), knocked = env.knocks.pose(r.key), size = Math.max(0, Math.min(1, (FIVE.goS - (ended ? t - last : 0)) / 0.4));
          if (!size) { bodies.hide(i); hands.hide(i); continue; }
          if (knocked && t - last < FIVE.upS + i * 0.06) { // (it tumbles, hand and all; the shape stands on its base, the body turns about its middle)
            const [ox, oy, oz] = turned(knocked.q, 0, -knocked.cy, 0), [hx, hy, hz] = turned(knocked.q, 0, FIVE.shoulder - knocked.cy, 0);
            bodies.put(i, knocked.x + ox, knocked.y + oy, knocked.z + oz, knocked.q, FIVE.size);
            hands.put(i, knocked.x + hx, knocked.y + hy, knocked.z + hz, times(knocked.q, about('y', Math.PI + (r.side < 0 ? Math.PI : 0) - spin)), FIVE.hand);
            continue;
          }
          if (knocked && !r.up) r.up = { x: knocked.x, z: knocked.z, t };
          const x0 = r.up?.x ?? r.x, z0 = r.up?.z ?? r.z, k = r.up ? t - r.up.t : 1, off = Math.max(0, bye), away = -Math.min(curb, off * off * 2.4); // (to the curb on the left, out of the player's way)
          const jump = r.lunge * Math.max(0, 1 - since / 0.4) * (since < 0 ? 0 : r.side), side = away + jump;
          const x = x0 + Math.cos(r.heading) * side, z = z0 + Math.sin(r.heading) * side;
          const excited = ready && since < 0 ? 0.045 * Math.abs(Math.sin(t * 13 + i * 1.3)) : 0, y = (side || r.up ? env.ground(x, z) : r.y) + hopAt(since) + excited + Math.max(0, Math.sin(Math.min(1, k / 0.35) * Math.PI)) * 0.4;
          bodies.put(i, x, y, z, off > 0 ? r.heading - Math.PI / 2 : r.heading + Math.PI + (since < 0 ? 0 : spin * 0.34), FIVE.size * size);
          // (a wave runs down the row toward the player; when the car is near the hands are held still, out to the lane)
          const wave = since < 0 ? (ready ? 0.1 : 0.42 * Math.sin(t * 5.5 + i * 0.75)) : 0.25 * Math.sin(t * 9 + i) * Math.min(1, since / FIVE.spinS);
          hands.put(i, x, y + FIVE.shoulder * size, z, tilted(r.heading + (1 - r.arm) * Math.PI / 2 + spin, -wave), FIVE.hand * size * (since < 0 ? Math.max(1, Math.min(FIVE.far, Math.hypot(r.x - car.x, r.z - car.z) / FIVE.near)) : 1));
        }
      },
      end() {
        there = false;
        env.knocks.forget(row.map((r) => r.key));
        env.knocks.remove(source);
        env.traffic.scene([]);
        bodies.free(); hands.free();
      },
      info: () => ({ done, fallen, x: mid.x, z: mid.z }),
    };
  },
});
const Q = [0, 0, 0, 1];
/** A thing with this compass heading that leans over to its own right by `lean` (the same array every time: use it at once). */
function tilted(heading, lean) {
  const sy = Math.sin(-heading / 2), cy = Math.cos(-heading / 2), sz = Math.sin(lean / 2), cz = Math.cos(lean / 2);
  Q[0] = sy * sz; Q[1] = sy * cz; Q[2] = cy * sz; Q[3] = cy * cz;
  return Q;
}
