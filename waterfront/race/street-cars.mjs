// Cars of the street for a race without a browser (street-corners.mjs `traffic`): the rivals of a big field flipped at street
// cars in the running game (2026-12-25), and a race without them did not show it. Simple cars on the course: one every `apart` m each way,
// two in three of them on the move, and as in the game each one stops for a racer who comes near. Pure.
import { turnsKept } from './meet-traffic.mjs';
import { CAR } from '../../src/sim/car.ts';

export const STREET_CARS = Object.freeze({ after: 340, speed: 9, holds: 22, stop: 6, go: 2.5, see: 95, mass: 1600 });

/** { step(t, racers), near(point) -> circles with a body, as the street gives them, hit(x, z, r) }. */
export function streetCarsOn(course, apart) {
  const K = STREET_CARS, from = course.start + K.after, span = course.finish - 100 - course.start, r = CAR.halfWidth, cars = [];
  for (let s = from, i = 0; s < from + span; s += apart / 2, i++) cars.push({ key: 'street' + i, s, way: i % 2 ? -1 : 1, top: i % 3 ? K.speed : 0, v: i % 3 ? K.speed : 0 });
  // (none on the blocks the game keeps clear of them, nor one that comes against a one-way street)
  const turns = turnsKept(course.route, course.start, course.finish);
  // (the opening race has a closed street)
  const away = (c) => Boolean(course.opening) || [...(course.keepClear ?? []), ...turns].some(([a, b]) => c.s > a && c.s < b) || (c.way < 0 && course.route.street(c.s).oneway);
  const place = (c) => {
    const w = course.route.street(c.s).width / 2, p = course.route.at(c.s, c.way * Math.min(w - 1.2, Math.max(1.4, w / 2)));
    const heading = p.heading + (c.way < 0 ? Math.PI : 0), fx = Math.sin(heading), fz = -Math.cos(heading), along = CAR.halfLength - r;
    const body = { key: c.key, mass: K.mass, x: p.x, z: p.z, vx: fx * c.v, vz: fz * c.v, box: { heading, hl: CAR.halfLength, hw: r }, y: 0, kind: 'sedan', height: 1.45 };
    return Object.assign(c, { x: p.x, z: p.z, circles: [-along, 0, along].map((a) => ({ x: p.x + fx * a, z: p.z + fz * a, r, person: false, body })) });
  };
  cars.forEach(place);
  let last = 0;
  const within = (p, m) => (c) => (c.x - p.x) ** 2 + (c.z - p.z) ** 2 < m * m;
  return {
    step(t, racers) {
      const dt = t - last; last = t;
      for (const c of cars) {
        const held = racers.some((o) => within(o, K.holds)(c));
        c.v = held ? Math.max(0, c.v - K.stop * dt) : Math.min(c.top, c.v + K.go * dt);
        c.s = from + ((((c.s + c.way * c.v * dt - from) % span) + span) % span);
        place(c);
      }
    },
    near: (p) => cars.filter((c) => !away(c) && within(p, K.see)(c)).flatMap((c) => c.circles),
    hit: (x, z, m) => cars.some((c) => !away(c) && within({ x, z }, m)(c)),
  };
}
