// The player's car and the people it meets (issue 684). A person never holds the car, at any
// speed, from a standstill too. Someone in its path with time to react dashes out of the way;
// someone it still reaches hops aside (slow) or goes over the hood (fast). main.js calls
// watch() and pass() before the car's step, meet() after it, and step() once a tick.
// The stunts themselves: roll.mjs.
import { CAR } from '../../src/sim/car.ts';
import { inCarBody, startRoll, stepRoll, returning, KEEP_SPEED } from './roll.mjs';

const SAME = 0.03;
/** A person dashes aside when the car will reach them in this window, seconds (sooner: too late, they are hit). */
export const DASH_S = [0.35, 1.1];
/** The car must close on them faster than this to make anyone dash, m/s. */
const DASH_MPS = 1;
/** Their berth either side of the car's body, metres. */
const BERTH = 0.45;

export function createHoodRolls() {
  const rolling = new Set();
  let met = [];
  const begin = (w, roll) => { w.roll = roll; rolling.add(w); return roll; };
  const free = (w) => w && !w.roll && !w.dodge && !w.robot && w.visible !== false;
  return {
    /** Anyone in the car's path with time to react dashes out of it. */
    watch(car, people, dimensions = CAR) {
      const v = Math.abs(car.speed);
      if (v < DASH_MPS) return;
      const dir = car.speed < 0 ? -1 : 1;
      const fx = Math.sin(car.heading) * dir, fz = -Math.cos(car.heading) * dir;
      const reach = dimensions.halfLength + v * DASH_S[1] + 1;
      for (const w of people) {
        if (!free(w)) continue;
        const dx = w.x - car.x, dz = w.z - car.z;
        if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
        const ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx;
        if (Math.abs(side) > dimensions.halfWidth + BERTH) continue;
        const t = (ahead - dimensions.halfLength - 0.3) / v;
        if (t >= DASH_S[0] && t <= DASH_S[1]) begin(w, startRoll(car, w.x, w.z, dimensions.halfWidth, w.id, true));
      }
    },
    /**
     * The car's obstacles without people: no person circle ever holds the car. Those with a
     * walker behind them (`people`: their state objects) are kept to meet() for their stunt.
     */
    pass(obstacles, people) {
      met = [];
      if (!obstacles.some((o) => o.person)) return obstacles;
      return obstacles.filter((o) => {
        if (!o.person) return true;
        const w = people.find((p) => p && p.visible !== false && Math.abs(p.x - o.x) < SAME && Math.abs(p.z - o.z) < SAME);
        if (w) met.push({ o, w });
        return false;
      });
    },
    /**
     * After the step: everyone the car's body now covers who is not already out of the way starts
     * a hop or a roll off the hood. Returns the car with the little speed the hit took.
     */
    meet(before, car, dimensions = CAR) {
      let keep = 1;
      for (const { o, w } of met) {
        if (w.roll || w.robot) continue;
        if (!inCarBody(car, o.x, o.z, o.r ?? 0.3, dimensions.halfLength, dimensions.halfWidth)) continue;
        const roll = begin(w, startRoll({ x: before.x, z: before.z, heading: car.heading, speed: before.speed }, o.x, o.z, dimensions.halfWidth, w.id));
        keep = Math.min(keep, KEEP_SPEED[roll.kind]);
      }
      met = [];
      return keep < 1 ? { ...car, speed: car.speed * keep } : car;
    },
    /** One tick. Nobody walks back onto their line while the car stands on it. */
    step(dt, car = null, dimensions = CAR) {
      for (const w of rolling) {
        const hold = Boolean(car && w.roll && returning({ ...w.roll, t: w.roll.t + dt }) && inCarBody(car, w.x, w.z, BERTH, dimensions.halfLength, dimensions.halfWidth));
        if (!w.roll || !stepRoll(w.roll, dt, hold)) { w.roll = null; rolling.delete(w); }
      }
    },
    reset() { for (const w of rolling) w.roll = null; rolling.clear(); met = []; },
    count: () => rolling.size,
    list: () => [...rolling].map((w) => ({ id: w.id, x: w.x, z: w.z, kind: w.roll?.kind, t: w.roll?.t })),
  };
}
