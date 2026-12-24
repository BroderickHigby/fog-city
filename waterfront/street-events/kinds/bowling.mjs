// Robot bowling: ten delivery robots in bowling pin costumes, 7 ft tall, stand in a triangle at the end of a wooden lane that
// they have rolled out on the asphalt, and one holds a pin-shaped balloon, 23 ft tall, on a string: that is what you see from
// 300 ft, over the roof of your own car. They hop in a wave while they wait, shiver when they see you come ("uh-oh"), and fly
// when you go through them: each one that falls is a note higher and a dollar. They giggle, get up, bow and roll off along the
// curb; the balloon gets away. All ten: a strike, the balloon bursts into confetti that flies along with the car, a fanfare.
// Nobody is hurt: they are robots, the costume is foam, and it is the best thing that happened to them all day.
//
// The lane lies a little to the side of the way the player drives (aside, toward the middle of the street: the curb has parked
// cars). Who just keeps to their lane takes some pins, and a strike about four times in ten; who steers for the arrows, mostly.
//
// The traffic drives on and they jump over it, one after another. (Held short of them by traffic.scene(), the car ahead of the
// player stood in the player's own lane, and the player behind it, in one drive of six.) Only pins that lie on the road stop it.
import { createMeeting } from '../meeting.mjs';
import { turnOf, turned } from '../body.mjs';
import { coin, cue } from '../sounds.mjs';

export const BOWL = Object.freeze({
  rows: 4, apart: 1.3, // ten in a triangle, its point toward the player (m between two of a row)
  kg: 16, size: Object.freeze([0.8, 2.13, 0.8]), // (as in knockables/weights.mjs 'street-pin' and actors/pins.js)
  each: 100, strike: 1000, // cents
  aside: Object.freeze([0.95, 2.2]), // the lane's middle is so far beside the player's (m): up to 1.3 the car takes all ten
  parked: 2.2, // the cars parked along a curb take so much of the street (m)
  before: 17, after: 1.3, segments: 5, strips: 4, // the wooden lane: so far before the first pin and past the last (m), its boards
  warnS: 2.2, // so long before the car is there they see it
  fanfareS: 0.26, // the fanfare comes a beat after the last note (ten cues at once are all that sound.js plays)
  lieS: 1, lieMost: 2.4, riseS: 0.4, bowS: 0.8, goS: 3, speed: 5, // they lie and giggle, get up, bow, and are gone (s, m/s)
  balloon: Object.freeze({ size: 3.3, up: 4.4, growS: 1, holder: 4 }), // (times a pin; over the road, m; who holds it)
  jump: Object.freeze({ near: 3.4, over: 0.45, reach: 45 }), // a car this near (m) and they are in the air, this far over its roof
  waitS: 50, // nobody comes: they pack up
  tail: 6.8,
});
/** The pins' places round the point of the triangle: [{ a (m further on), u (m to the right) }]. */
export const PINS = Object.freeze(Array.from({ length: BOWL.rows }, (_, r) => Array.from({ length: r + 1 }, (__, i) => ({ a: r * BOWL.apart * 0.87, u: (i - r / 2) * BOWL.apart }))).flat());
/** Half the width of the ten (m), and how deep they stand. */
export const HALF = (BOWL.rows - 1) * BOWL.apart / 2 + BOWL.size[0] / 2, DEEP = (BOWL.rows - 1) * BOWL.apart * 0.87;

/** Where the triangle's middle stands on a street this wide (m to the right of its line): `aside` of the player's `lane`, clear of the parked cars. */
export function middleOf({ width, oneway }, lane, aside, left = true) {
  const most = Math.max(0, width / 2 - BOWL.parked - HALF), side = !oneway || left ? -1 : 1;
  return Math.max(-most, Math.min(most, lane + side * aside));
}

const UH_OH = cue('uh-oh', 0.13, [{ wave: 'triangle', hz: 880, release: 0.09, hold: 0.05 }, { wave: 'triangle', hz: 622, at: 0.17, hold: 0.07, release: 0.12 }]);
// (the crash of the pins: wood on wood, a few of them close together)
const CRASH = cue('crash', 0.24, [0, 0.035, 0.08, 0.15, 0.24].flatMap((at, i) => [
  { wave: 'noise', hz: 0, at, gain: 0.8 - i * 0.12, attack: 0.001, release: 0.07, filter: { type: 'bandpass', hz: [1700, 2300, 1400, 2000, 1500][i], q: 1.4 } },
  { wave: 'triangle', hz: [540, 720, 480, 640, 430][i], at, gain: 0.55 - i * 0.08, attack: 0.001, release: 0.06 },
]));
const brass = (at, hold, release, hz) => ({ wave: 'sawtooth', hz, at, attack: 0.012, hold, release, unison: 14, gain: 0.5, filter: { type: 'lowpass', hz: 1500, to: 3400, q: 0.8 } });
/** Ta-ta-ta-taaa, up to a D major chord, and a cymbal. */
export const STRIKE = cue('strike', 0.2, [brass(0, 0.05, 0.07, [440, 587.33]), brass(0.12, 0.05, 0.07, [440, 587.33]), brass(0.24, 0.05, 0.07, [587.33, 739.99]), brass(0.36, 0.34, 0.55, [587.33, 739.99, 880, 1174.66]),
  { wave: 'noise', hz: 0, at: 0.36, gain: 0.3, attack: 0.002, hold: 0.04, release: 0.7, filter: { type: 'highpass', hz: 6500 } }]);
const GIGGLE = cue('giggle', 0.09, [0, 0.09, 0.18, 0.29].map((at, i) => ({ wave: 'triangle', hz: 1046 + i * 90, at, glide: [1318 + i * 90, 0.05], hold: 0.03, release: 0.04 })));
const TADA = cue('tada', 0.09, [{ wave: 'triangle', hz: 880, hold: 0.03, release: 0.05 }, { wave: 'triangle', hz: 1174.66, at: 0.09, hold: 0.06, release: 0.12 }]);

const POP = cue('pop', 0.26, [{ wave: 'noise', hz: 0, attack: 0.001, release: 0.09, filter: { type: 'lowpass', hz: 4200 } }, { wave: 'sine', hz: 190, glide: [70, 0.08], gain: 0.9, attack: 0.001, release: 0.12 }]);

const WOOD = Object.freeze(['#e8b768', '#f3ca83']), GUTTER = '#23282d', MARK = '#d3202f';
const STANDS = 0, DOWN = 1, UP = 2, GONE = 3;
const Q = [0, 0, 0, 1], POSE = { heading: 0, pitch: 0, roll: 0 };
const leaning = (heading, pitch, roll) => { POSE.heading = heading; POSE.pitch = pitch; POSE.roll = roll; return turnOf(POSE, Q); };
const nearer = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const ease = (k) => k * k * (3 - 2 * k);

/** The wooden lane on the road, from `s` metres before the pins to just past them: boards, two gutters, arrows. Null: no boxes are free. */
function layLane(env, route, s, u) {
  const { before, after, segments, strips } = BOWL, half = HALF + 0.15, marks = 5, n = segments * (strips + 2) + marks;
  const block = env.actors.boxes.take(n);
  if (!block) return null;
  const from = s - before, long = (before + DEEP + after) / segments, wide = (2 * half) / strips;
  const plank = (i, a, b, across, w, up, thick, color) => {
    const p = route.at(a, across), q = route.at(b, across), y0 = env.ground(p.x, p.z), y1 = env.ground(q.x, q.z), l = Math.hypot(q.x - p.x, q.z - p.z);
    block.put(i, (p.x + q.x) / 2, (y0 + y1) / 2 + up, (p.z + q.z) / 2, leaning(Math.atan2(q.x - p.x, p.z - q.z), Math.atan2(y1 - y0, l), 0), [w, thick, l + 0.02]);
    block.tint(i, color);
  };
  let i = 0;
  for (let g = 0; g < segments; g++) {
    for (let k = 0; k < strips; k++) plank(i++, from + g * long, from + (g + 1) * long, u - half + (k + 0.5) * wide, wide, 0.06, 0.1, WOOD[k % 2]);
    for (const side of [-1, 1]) plank(i++, from + g * long, from + (g + 1) * long, u + side * (half + 0.14), 0.28, 0.07, 0.12, GUTTER);
  }
  for (let k = 0; k < marks; k++) { // (the arrows of a bowling lane: five in a V that points at the pins)
    const across = (k - (marks - 1) / 2) * 0.8, p = route.at(s - 8.5 - Math.abs(across) * 1.5, u + across);
    block.put(i, p.x, env.ground(p.x, p.z) + 0.115, p.z, leaning(p.heading + Math.PI / 4, 0, 0), [0.42, 0.02, 0.42]);
    block.tint(i++, MARK);
  }
  return { block, per: strips + 2, n };
}

let serial = 0;
export const bowling = Object.freeze({
  id: 'bowling', size: 'small', family: 'smash', weight: 1.2, along: false,
  needs: Object.freeze({ width: 9, slopeMost: 0.07, clear: Object.freeze([40, 30]), room: 45, tall: 2, wide: 0 }), // (wide 0: middleOf finds the place across the street, `aside` of the player's own lane)
  start(env, at) {
    const { route, s } = at, [least, most] = BOWL.aside, middle = middleOf(at, route.lane(s), least + (most - least) * env.rand(), env.rand() < 0.5);
    const block = env.actors.pins.take(PINS.length + 1);
    if (!block) return null;
    const string = env.actors.boxes.take(1), lane = layLane(env, route, s, middle), key = 'street-pin-' + ++serial + '-', head = route.at(s, middle);
    const pins = PINS.map(({ a, u }, i) => {
      const p = route.at(s + a, middle + u);
      return { i, key: key + i, kind: 'street-pin', x: p.x, z: p.z, y: env.ground(p.x, p.z), floor: env.ground(p.x, p.z), yaw: Math.PI - p.heading, kg: BOWL.kg, size: BOWL.size, heading: p.heading + Math.PI, state: STANDS, t: 0, s: s + a, d: middle + u, side: 1, dir: 1, v: 0, rest: false, from: null, up: 0 };
    });
    let items = pins, fallen = 0, warned = null, t = 0, lastFall = null, struck = null, played = false, over = null, free = null, pops = 0, giggles = 0;
    const above = route.at(s + DEEP * 0.66, middle), balloon = { x: above.x, y: env.ground(above.x, above.z) + BOWL.balloon.up, z: above.z, vx: 0, vz: 0, size: 0 };
    const source = env.knocks.add({ near: (p, reach) => (items.length && Math.hypot(p.x - at.x, p.z - at.z) < reach + 9 ? items : []) });
    const meeting = createMeeting({ sees: () => env.places.sees(env.car(), at, 2), reach: 12 });

    const cars = [];
    let look = 0;
    /** How high pin is in the air: over the cars of the traffic that go through between them, and in the wave of hops. */
    function jump(pin) {
      let up = 0;
      if (warned === null) { const w = Math.max(0, Math.sin((t * 0.75 - (pin.i % 4) * 0.09 - Math.floor(pin.i / 4) * 0.05) * 2 * Math.PI)); up = 0.42 * w * w; }
      for (const v of cars) {
        const { x, z, heading } = v.state, f = Math.sin(heading), g = -Math.cos(heading), dx = pin.x - x, dz = pin.z - z;
        const off = Math.hypot(Math.max(0, Math.abs(dx * f + dz * g) - v.model.lengthM / 2), Math.max(0, Math.abs(dz * f - dx * g) - 0.95) * 2);
        if (off < BOWL.jump.near) up = Math.max(up, ((v.model.heightM ?? 1.6) + BOWL.jump.over) * ease(Math.min(1, (1 - off / BOWL.jump.near) * 1.6)));
      }
      return up;
    }
    /** Up again: the pin is out of the car's reach from now on (it hops up, bows, and rolls off by itself). */
    function rise(pin) {
      const pose = env.knocks.pose(pin.key);
      pin.up = 0; pin.y = pin.floor;
      if (pose) {
        const [ox, oy, oz] = turned(pose.q, 0, -pose.cy, 0), n = route.nearest(pose.x, pose.z);
        pin.from = { x: pose.x + ox, y: pose.y + oy, z: pose.z + oz, q: pose.q.slice() };
        pin.x = pose.x; pin.z = pose.z; pin.s = n.s; pin.d = n.d;
      }
      const c = env.car(), off = (pin.x - c.x) * Math.sin(pin.heading) - (pin.z - c.z) * Math.cos(pin.heading);
      pin.dir = off > 0 ? -1 : 1; // (away from the car)
      pin.side = pin.d >= 0 ? 1 : -1;
      pin.state = UP; pin.t = t; pin.v = 0;
      items = items.filter((o) => o !== pin);
      env.knocks.forget([pin.key]);
      if (pin.i % 4 === 0) env.sound.play(TADA, pin, { after: BOWL.riseS });
    }
    /** Along the curb and away, short of a wall and of anyone on foot. */
    function roll(pin, dt) {
      const k = t - pin.t - BOWL.riseS - BOWL.bowS;
      if (k < 0) return;
      if (k > BOWL.goS) { pin.state = GONE; return; }
      if (pin.rest) return;
      pin.v = Math.min(BOWL.speed, pin.v + 6 * dt);
      const goal = pin.side * Math.max(0, at.width / 2 - BOWL.parked - 0.6), across = Math.max(-1, Math.min(1, goal - pin.d)) * Math.min(pin.v, 2.6) * dt;
      const p = route.at(pin.s + pin.dir * pin.v * dt, pin.d + across);
      if (((t * 60 + pin.i) | 0) % 8 === 0 && (env.blocked(p.x, p.z, 0.4) || env.people(p).some((o) => Math.hypot(o.x - p.x, o.z - p.z) < (o.r ?? 0.35) + 1.6))) { pin.rest = true; return; }
      pin.heading = nearer(pin.heading, Math.atan2(p.x - pin.x, pin.z - p.z), Math.min(1, 9 * dt));
      pin.s += pin.dir * pin.v * dt; pin.d += across; pin.x = p.x; pin.z = p.z;
    }

    /** The balloon bursts, and what was in it goes on with the car. */
    function burst(car) {
      const v = Math.max(0, car.speed), f = Math.sin(car.heading) * v, g = -Math.cos(car.heading) * v;
      env.actors.confetti.burst(balloon.x + f * 0.25, balloon.y + 2.2, balloon.z + g * 0.25, { n: 45, up: 2, out: 6, along: [f * 1.1, g * 1.1], size: 0.18 });
      env.sound.play(POP, at);
      balloon.size = 0; free = null;
    }
    /** Held on its string it grows, bobs and turns its face to and fro; let go, it tumbles up and away. */
    function drawBalloon(dt) {
      const b = BOWL.balloon, i = PINS.length, holder = pins[b.holder];
      if (struck !== null || (free !== null && t - free > 4)) { block.hide(i); string?.hide(0); return; }
      if (free === null) {
        const k = Math.min(1, t / b.growS), bob = 0.35 * Math.sin(t * 1.3);
        balloon.size = b.size * (ease(k) + 0.18 * Math.sin(Math.PI * k));
        block.put(i, balloon.x, balloon.y + bob, balloon.z, leaning(holder.heading + 0.45 * Math.sin(t * 0.9), 0.07 * Math.sin(t * 1.7), 0.13 * Math.sin(t * 1.15)), balloon.size);
        const low = holder.floor + holder.up + 2.05, high = balloon.y + bob + 0.4 * balloon.size;
        string?.put(0, (holder.x + balloon.x) / 2, (low + high) / 2, (holder.z + balloon.z) / 2, 0, [0.05, high - low, 0.05]);
        return;
      }
      const k = t - free;
      balloon.x += balloon.vx * dt; balloon.z += balloon.vz * dt; balloon.y += Math.min(9, 1.5 + 5 * k) * dt;
      block.put(i, balloon.x, balloon.y, balloon.z, leaning(holder.heading + k * 1.6, 0.5 * Math.sin(k * 3), 0.7 * Math.sin(k * 2.3)), balloon.size * Math.min(1, (4 - k) / 0.6));
      string?.hide(0);
    }

    return {
      tail: BOWL.tail,
      step(dt, car) {
        t += dt;
        const how = meeting.step(dt, at, car);
        if (warned === null && meeting.ahead > 0 && meeting.distance < Math.max(18, Math.abs(car.speed) * BOWL.warnS)) { warned = t; env.sound.play(UH_OH, at); }
        if ((look -= dt) <= 0) {
          look = 0.2; cars.length = 0;
          for (const v of env.traffic.vehicles) if (!v.taken && !v.gone && Math.abs(v.state.x - at.x) < BOWL.jump.reach && Math.abs(v.state.z - at.z) < BOWL.jump.reach) cars.push(v);
          if (fallen) env.traffic.scene(pins.filter((p) => p.state === DOWN)); // (nobody drives over who lies in the road)
        }
        for (const pin of pins) {
          if (pin.state === STANDS) {
            pin.up = jump(pin); pin.y = pin.floor + pin.up;
            if (env.knocks.knocked(pin.key)) {
              pin.state = DOWN; pin.t = lastFall = t;
              if (!fallen) { env.sound.play(CRASH, pin); free = t; balloon.vx = Math.sin(car.heading) * car.speed * 0.45; balloon.vz = -Math.cos(car.heading) * car.speed * 0.45; }
              env.sound.play(coin(fallen++), pin);
              env.pay.add(BOWL.each);
              if (fallen === pins.length) { env.pay.add(BOWL.strike); struck = t; env.crowd.loud(at.x, at.z); burst(car); }
            } else if (over !== null && t > over + 0.7 + pin.i * 0.08) rise(pin); // (not struck: they had fun all the same)
          } else if (pin.state === DOWN) {
            const lain = t - pin.t, pose = env.knocks.pose(pin.key);
            if (lain > BOWL.lieS + pin.i * 0.05 && (!pose || pose.rest || lain > BOWL.lieMost || Math.hypot(pose.vx, pose.vy, pose.vz) < 0.8)) rise(pin);
          } else if (pin.state === UP) roll(pin, dt);
        }
        if (struck !== null) { // (three more pops of confetti round the car, as fast as it goes, and the fanfare)
          if (pops < 3 && t > struck + 0.1 + pops * 0.17) {
            const f = Math.sin(car.heading), g = -Math.cos(car.heading), v = Math.max(0, car.speed), on = 3 + v * 0.06;
            env.actors.confetti.burst(car.x + f * on, car.y + 1.4, car.z + g * on, { n: 25, up: 5.5, out: 5, along: [f * v * 1.1, g * v * 1.1], size: 0.12 });
            pops++;
          }
          if (!played && t > struck + BOWL.fanfareS) { played = true; env.sound.play(STRIKE); }
        }
        if (fallen && giggles < 2 && t > lastFall + 0.55 + giggles * 0.5) env.sound.play(GIGGLE, pins[(giggles++ * 5 + 2) % pins.length], { gain: 1 });
        if (over !== null) { if (free === null && struck === null && t > over + 0.7) free = t; return null; }
        if (fallen && (t - lastFall > 1.1 || how)) { over = t; return 'joined'; }
        if (how || t > BOWL.waitS && car.speed < 2) { over = t; return how ?? 'left'; }
        return null;
      },
      draw(dt) {
        drawBalloon(dt);
        for (const pin of pins) {
          const { i } = pin;
          if (pin.state === STANDS) {
            if (warned === null) block.put(i, pin.x, pin.y, pin.z, leaning(pin.heading, 0, 0.09 * Math.sin(t * 4.7 + i * 1.3)));
            else block.put(i, pin.x, pin.y, pin.z, leaning(pin.heading, 0.1 * ease(Math.min(1, (t - warned) / 0.3)), 0.055 * Math.sin(t * 43 + i * 2))); // (they lean back and shiver)
          } else if (pin.state === DOWN) { // (the shape stands on its base, the body turns about its center of mass)
            const s = env.knocks.pose(pin.key);
            if (!s) continue;
            const [ox, oy, oz] = turned(s.q, 0, -s.cy, 0);
            block.put(i, s.x + ox, s.y + oy, s.z + oz, s.q);
          } else if (pin.state === UP) {
            const k = t - pin.t, floor = env.ground(pin.x, pin.z), bow = (k - BOWL.riseS) / BOWL.bowS;
            if (k < BOWL.riseS) {
              const e = ease(k / BOWL.riseS), hop = 0.5 * Math.sin(Math.PI * e), q = leaning(pin.heading, 0, 0), o = pin.from;
              if (!o) { block.put(i, pin.x, floor + hop, pin.z, q); continue; }
              const sign = o.q[0] * q[0] + o.q[1] * q[1] + o.q[2] * q[2] + o.q[3] * q[3] < 0 ? -1 : 1;
              let l = 0;
              for (let j = 0; j < 4; j++) { q[j] = o.q[j] * (1 - e) + sign * q[j] * e; l += q[j] * q[j]; }
              l = Math.sqrt(l) || 1;
              for (let j = 0; j < 4; j++) q[j] /= l;
              block.put(i, o.x + (pin.x - o.x) * e, o.y + (floor - o.y) * e + hop, o.z + (pin.z - o.z) * e, q);
            } else if (bow < 1) block.put(i, pin.x, floor, pin.z, leaning(pin.heading, -0.55 * Math.sin(Math.PI * bow), 0));
            else {
              const left = BOWL.goS - (k - BOWL.riseS - BOWL.bowS);
              block.put(i, pin.x, floor, pin.z, leaning(pin.heading, pin.rest ? 0 : 0.05, pin.rest ? 0 : 0.1 * Math.sin(t * 13 + i)), Math.max(0, Math.min(1, left / 0.35)));
            }
          } else block.hide(i);
        }
        // (they take their lane with them: it rolls up from the far end)
        if (lane && over !== null) { const gone = Math.floor((1 - (over + BOWL.tail - 0.3 - t) / 0.8) * lane.n); for (let i = Math.max(0, lane.n - gone); i < lane.n; i++) lane.block.hide(i); }
      },
      end() {
        items = [];
        env.knocks.forget(pins.map((p) => p.key));
        env.knocks.remove(source);
        env.traffic.scene([]);
        block.free(); string?.free(); lane?.block.free();
      },
      info: () => ({ fallen, x: at.x, z: at.z, off: +(middle - route.lane(s)).toFixed(2), standing: pins.filter((p) => p.state === STANDS).length, aim: { x: head.x, z: head.z, mph: 35 } }),
    };
  },
});
