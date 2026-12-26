// A stage for the specs of the street events: one straight street without a city, a car that drives along it, and stand-ins for
// what an event is given (env, index.js) that count what is taken and what is given back. Not part of the game.
//
//   const stage = createStage({ slope: 0.08, width: 11, people: [{ x, z, r }] });
//   const run = kind.start(stage.env, stage.at(120));                   the street goes north (-z), uphill where `slope` > 0
//   const how = stage.drive(run, { mph: 35, seconds: 60, u, each });     `u`: m to the right of the middle, a number or (t, car) => number
//   stage.cents, stage.sounds, stage.used()                             paid, heard, and how many instances are still taken
import { makeRoute } from '../route.mjs';

export const DT = 1 / 60, MPH = 0.44704;
export function createStage({ slope = 0, width = 11, length = 1600, people = [], vehicles = [], seed = 1, room = 1 } = {}) {
  const street = (points) => makeRoute({ edges: [{ id: 'test', name: 'Test St', points, width, lanes: 2, oneway: false }], districts: [] });
  const route = street([[0, 0], [0, -length]]), ground = (x, z) => -z * slope;
  let s = seed, taken = 0;
  const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pool = () => ({ take(n) {
    if (!room) return null;
    let free = false;
    taken += n;
    return { n, put(i, x, y, z) { if (![x, y, z].every(Number.isFinite)) throw Error('put at no place'); }, hide() {}, tint() {}, free() { if (!free) { free = true; taken -= n; } } };
  } });
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0, grounded: true };
  const stage = { car, route, street, ground, cents: 0, sounds: [], bursts: 0, cheers: 0, used: () => taken, t: 0,
    env: {
      rand, ground, blocked: () => false, people: (p) => people.filter((o) => Math.hypot(o.x - p.x, o.z - p.z) < 20), car: () => car, time: () => stage.t,
      places: { ahead: () => ({ route, s0: -car.z }), sees: () => true },
      actors: { unicorn: pool(), balls: pool(), spots: pool(), coins: pool(), robots: pool(), boxes: pool(), confetti: { burst() { stage.bursts++; } } },
      sound: { play(score) { stage.sounds.push(score.id); } }, pay: { add(cents) { stage.cents += cents; } },
      crowd: { gather: () => null, cheer() {}, leave() {}, loud() { stage.cheers++; } }, traffic: { vehicles },
    },
    at(m) { const p = route.at(m); return { x: p.x, z: p.z, heading: p.heading, s: m, route, s0: 0, width, slope, street: 'Test St', oneway: false }; },
    /** One tick of the car: along the street (or `to` another heading), `u` m to the right of its middle. */
    move(mph, u) {
      const v = (typeof mph === 'function' ? mph(stage.t, car) : mph) * MPH, side = (typeof u === 'function' ? u(stage.t, car) : u) - car.x;
      car.speed += Math.max(-9 * DT, Math.min(5 * DT, v - car.speed));
      car.z -= car.speed * DT; car.x += Math.max(-4 * DT, Math.min(4 * DT, side)); car.y = ground(car.x, car.z);
    },
    /** Drives and plays until the event is over or the time is up. Returns how it ended (null: it still goes on). */
    drive(run, { mph = 35, seconds = 60, u = 2, each = null } = {}) {
      if (typeof mph === 'number' && !car.speed) car.speed = mph * MPH;
      for (let i = 0; i < seconds * 60; i++) {
        stage.t += DT;
        stage.move(mph, u);
        const how = run.step(DT, car);
        if (i % 2) run.draw(DT * 2, car);
        each?.(run.info(), stage.t);
        if (how) return how;
      }
      return null;
    },
  };
  return stage;
}
