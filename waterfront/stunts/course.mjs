// Fictional flatbed trucks in two mapped Crissy Field parking aisles.
// The same profile feeds the deck mesh and the wheel contact solver.
import { makeCar } from '../../src/sim/car.ts';
import { BEARING, fromUV } from '../presidio-frontages/site.mjs';

export const DECK = Object.freeze({ length: 9.1, width: 3.35, toe: 1.65, rise: 2.85 });
export const SITES = Object.freeze([
  { id: 'stunt-lot', name: 'Old Mason ramp truck', u: -5478, v: -1765.85, heading: BEARING.east },
  { id: 'stunt-beach', name: 'East Beach ramp truck', u: -4851, v: -1952.8, heading: BEARING.east + Math.PI },
]);

export function deckProfile(along, groundGrade = 0) {
  const bend = DECK.toe, grade = DECK.rise / (DECK.length - bend / 2);
  const rise = along < bend ? grade * along * along / (2 * bend) : grade * (along - bend / 2);
  return { height: rise + along * groundGrade, grade: grade * Math.min(1, along / bend) + groundGrade };
}

export function rampPoint(truck, along, across = 0) {
  return { x: truck.x + along * truck.fx - across * truck.fz, z: truck.z + along * truck.fz + across * truck.fx };
}

export function rampCoordinates(truck, x, z) {
  const dx = x - truck.x, dz = z - truck.z;
  return { along: dx * truck.fx + dz * truck.fz, across: -dx * truck.fz + dz * truck.fx };
}

export function createStuntCourse(ground) {
  const trucks = SITES.map(site => {
    const [x, z] = fromUV(site.u, site.v);
    const truck = { ...site, x, z, y: ground(x, z), fx: Math.sin(site.heading), fz: -Math.cos(site.heading) };
    const lip = rampPoint(truck, DECK.length);
    truck.groundGrade = (ground(lip.x, lip.z) - truck.y) / DECK.length;
    truck.chassis = [5.8, 7.4, 9].map(along => ({ ...rampPoint(truck, along), r: 1.02, person: false }));
    return truck;
  });

  // The solver requests a callback only near a truck. Everywhere else it retains its terrain plane.
  function near(car) {
    return trucks.find(t => Math.abs(car.x - t.x) < 17 && Math.abs(car.z - t.z) < 17);
  }
  function surface(truck, base, x, z, heading, feet) {
    const { along, across } = rampCoordinates(truck, x, z);
    if (along < 0 || along > DECK.length || Math.abs(across) > DECK.width / 2) return base;
    const profile = deckProfile(along, truck.groundGrade), h = truck.y + profile.height;
    // A car below the high side meets the truck's chassis. Only a reachable surface can support it.
    if (h < base.h || feet + .40 < h) return base;
    const angle = heading - truck.heading;
    return { h, slopeF: profile.grade * Math.cos(angle), slopeR: -profile.grade * Math.sin(angle) };
  }
  function obstacles(truck, car) {
    if (!truck) return [];
    const { along, across } = rampCoordinates(truck, car.x, car.z);
    const height = truck.y + deckProfile(Math.max(0, Math.min(DECK.length, along)), truck.groundGrade).height;
    if (car.y >= truck.y + 2.2 || (along >= 0 && along <= DECK.length && Math.abs(across) <= DECK.width / 2 && car.y + .40 >= height)) return [];
    return truck.chassis;
  }
  function start(id) {
    const truck = trucks.find(t => t.id === id);
    if (!truck) return null;
    const { x, z } = rampPoint(truck, -28);
    return makeCar(x, z, truck.heading, ground(x, z));
  }
  return { trucks, near, surface, obstacles, start };
}

/**
 * The game's contact with the trucks (main.js): for a car, the ride surface its step samples (the deck, near a
 * truck; undefined elsewhere, so the sim keeps its terrain plane) and the chassis circles it meets from below.
 */
export function rampContact(course) {
  return {
    rideSurface(car) {
      const truck = course.near(car);
      return truck ? (base, x, z, heading, feet) => course.surface(truck, base, x, z, heading, feet) : undefined;
    },
    obstacles(car) { return course.obstacles(course.near(car), car); },
  };
}

export function createJumpControl() {
  let queued = false, spent = false, leftGround = false;
  return {
    request() { queued = true; },
    cancel() { queued = false; },
    reset() { queued = false; spent = false; leftGround = false; },
    apply(car, allowed) {
      const pressed = queued;
      queued = false;
      if (!car.grounded) leftGround = true;
      if (car.grounded && (leftGround || car.vy <= .2)) { spent = false; leftGround = false; }
      if (!pressed || !allowed || !car.grounded || spent) return car;
      spent = true;
      return { ...car, vy: Math.max(0, car.vy) + 5.25 };
    },
  };
}

// Gravity carries the centre of mass. The nose settles towards a level landing in free flight.
export function settleAirbornePitch(car, dt) {
  if (car.grounded || car.airTicks < 2 || car.pitch === 0) return car;
  return { ...car, pitch: car.pitch * Math.exp(-2 * dt) };
}
