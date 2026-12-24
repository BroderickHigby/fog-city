// Robot bowling: ten small delivery robots stand across your lane in a bowling triangle. They see you come ("uh-oh"), you go
// through them, each one that falls plays a note and pays; they giggle, get up again, salute and roll off. All ten: a strike.
// Nobody is hurt: they are robots, they are built for it, and they think it is the best thing that happened all day.
import { createMeeting } from '../meeting.mjs';
import { coin, cue } from '../sounds.mjs';

export const BOWL = Object.freeze({
  rows: 4, apart: 1.12, // ten in a triangle, its point toward the player (m between two of a row)
  kg: 14, size: Object.freeze([0.62, 0.78, 0.72]),
  each: 100, strike: 1000, // cents
  warnS: 2.4, // so long before the car is there they beep
  upS: 1.6, goS: 3.2, tail: 6.5, // s after the last one fell: they get up, they roll off, all is gone
});
/** The pins' places round the point of the triangle: [{ a (m further on), u (m to the right) }]. */
export const PINS = Object.freeze(Array.from({ length: BOWL.rows }, (_, r) => Array.from({ length: r + 1 }, (__, i) => ({ a: r * BOWL.apart * 0.95, u: (i - r / 2) * BOWL.apart }))).flat());

const UH_OH = cue('uh-oh', 0.13, [{ wave: 'triangle', hz: 880, release: 0.09, hold: 0.05 }, { wave: 'triangle', hz: 622, at: 0.17, hold: 0.07, release: 0.12 }]);
const STRIKE = cue('strike', 0.2, [587.33, 739.99, 880, 1174.66].map((hz, i) => ({ wave: 'triangle', hz, at: i * 0.07, hold: 0.06, release: i === 3 ? 0.6 : 0.16 })));
const HEY = cue('hey', 0.1, [{ wave: 'square', hz: 740, glide: [1108, 0.08], hold: 0.05, release: 0.05, gain: 0.5, filter: { type: 'lowpass', hz: 2400 } }]);

let serial = 0;
export const bowling = Object.freeze({
  id: 'bowling', size: 'small', family: 'smash', weight: 1.2, along: false,
  needs: Object.freeze({ width: 9, slopeMost: 0.07, clear: Object.freeze([40, 30]), room: 45, tall: 2, wide: 4, long: 4 }),
  start(env, at) {
    const { route, s } = at, lane = at.lane ?? route.lane(s), key = 'street-robot-' + ++serial + '-';
    const block = env.actors.robots.take(PINS.length);
    if (!block) return null;
    const pins = PINS.map(({ a, u }, i) => {
      const p = route.at(s + a, lane + u);
      return { key: key + i, kind: 'street-robot', x: p.x, z: p.z, y: env.ground(p.x, p.z), yaw: Math.PI - p.heading, kg: BOWL.kg, size: BOWL.size, heading: p.heading + Math.PI, down: null, up: null };
    });
    const items = pins.map(({ key: k, kind, x, y, z, yaw, kg, size }) => ({ key: k, kind, x, y, z, yaw, kg, size }));
    let there = true, fallen = 0, warned = false, t = 0, lastFall = null, ended = false;
    const source = env.knocks.add({ near: (p, reach) => (there && Math.hypot(p.x - at.x, p.z - at.z) < reach + 6 ? items : []) });
    env.traffic.scene(pins);
    const meeting = createMeeting({ sees: () => env.places.sees(env.car(), at, 2), reach: 12 });
    return {
      tail: BOWL.tail,
      step(dt, car) {
        t += dt;
        const how = meeting.step(dt, at, car);
        if (!warned && meeting.ahead > 0 && meeting.distance < Math.max(18, Math.abs(car.speed) * BOWL.warnS)) { warned = true; env.sound.play(UH_OH, at); }
        for (const pin of pins) {
          if (pin.down !== null || !env.knocks.knocked(pin.key)) continue;
          pin.down = t; lastFall = t;
          env.sound.play(coin(fallen++), pin);
          env.pay.add(BOWL.each);
          if (fallen === pins.length) {
            env.pay.add(BOWL.strike);
            env.sound.play(STRIKE);
            const p = env.knocks.pose(pin.key) ?? pin;
            env.actors.confetti.burst(p.x, p.y + 1, p.z, { n: 60, up: 8, out: 4 });
            env.crowd.loud(at.x, at.z);
          }
        }
        if (ended) return null;
        if (fallen && (t - lastFall > 1.1 || how)) { ended = true; return 'joined'; }
        if (how) { ended = true; return how; }
        return null;
      },
      draw() {
        pins.forEach((pin, i) => {
          const s = env.knocks.pose(pin.key);
          if (!s) { // (it stands and trembles a little as the car comes)
            const shake = warned ? 0.05 * Math.sin(t * 40 + i) : 0;
            block.put(i, pin.x, pin.y, pin.z, pin.heading + shake);
            return;
          }
          const since = t - lastFall;
          if (since < BOWL.upS + i * 0.06) { // (its body's own turn; the shape stands on its base, the body turns about its center of mass)
            const [ox, oy, oz] = turned(s.q, 0, -s.cy, 0);
            block.put(i, s.x + ox, s.y + oy, s.z + oz, s.q);
            pin.up = null;
            return;
          }
          // (up again with a hop, a little bow, and off to the side of the street)
          pin.up ??= { x: s.x, z: s.z, t }, void (pin.up.said || (pin.up.said = true, i % 3 === 0 && env.sound.play(HEY, s)));
          const k = t - pin.up.t, off = Math.max(0, k - 1.1), side = pin.side ??= Math.sign((s.x - at.x) * Math.cos(at.heading) + (s.z - at.z) * Math.sin(at.heading)) || 1;
          const x = pin.up.x + Math.cos(at.heading) * side * off * off * 2.2, z = pin.up.z + Math.sin(at.heading) * side * off * off * 2.2;
          const size = Math.max(0, Math.min(1, (BOWL.goS - k) / 0.4));
          if (!size) block.hide(i); else block.put(i, x, env.ground(x, z) + Math.max(0, Math.sin(Math.min(1, k / 0.35) * Math.PI)) * 0.5, z, off > 0 ? at.heading + side * Math.PI / 2 : pin.heading, size);
        });
      },
      end() {
        there = false;
        env.knocks.forget(pins.map((p) => p.key));
        env.knocks.remove(source);
        env.traffic.scene([]);
        block.free();
      },
      info: () => ({ fallen, x: at.x, z: at.z }),
    };
  },
});
/** v turned by the quaternion q (knockables/body.mjs turn, without its import of the whole engine). */
function turned([a, b, c, w], x, y, z) {
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
}
