// S1, the combo: style on the drive raises a multiplier (x2, x3, x4); a crash or a scared pedestrian
// resets it. People are never hurt (the game's rule): a "scare" is the car's gentle push on a
// person (src/sim/car.ts personBumps), which the person shrugs off. Pure: the car state per frame in,
// events out. No three.js, no DOM.
import { boxGap } from '../race/boost.mjs';

export const STYLE = Object.freeze({
  // a drift: this much sideways speed (m/s) at this speed or more, held this long (s)
  driftSlip: 2.6, driftSpeed: 7, driftHold: .6, driftEnd: 1.2,
  // a jump: this long in the air (s)
  air: .35,
  // a near miss: passing a vehicle with 0 < gap <= clearance (m), at speed and closing speed (m/s), once per vehicle per `every` s
  clearance: 1, nearSpeed: 9, nearRel: 5, every: 4, quiet: 1,
  // a crash: a hit at this closing speed (m/s) or more
  crash: 2.5,
});
/** The multiplier for a chain of style moves: x2 from 2, x3 from 5, x4 from 9. */
export const STEPS = Object.freeze([[9, 4], [5, 3], [2, 2]]);
export const multiplier = (chain) => (STEPS.find(([n]) => chain >= n)?.[1] ?? 1);
export const LABELS = Object.freeze({ drift: 'Drift', near: 'Near miss', jump: 'Jump', stop: 'Clean stop', crash: 'Crash', scare: 'Startled a walker', late: 'Late' });

export function createStyle() {
  return { slip: 0, drifting: false, air: 0, hits: null, people: null, sinceHit: 99, near: new Map(), t: 0 };
}

/**
 * One frame. car: { x, z, heading, speed, lateral, grounded, hits, personBumps, impactSpeed };
 * bodies: [{ key, x, z, heading, vx, vz, hl, hw }] (traffic near the car). Returns { style, events }:
 * events are { type: 'drift' | 'near' | 'jump' | 'crash' | 'scare', key? }.
 */
export function stepStyle(style, car, dt, bodies = []) {
  const s = { ...style, t: style.t + dt, sinceHit: style.sinceHit + dt };
  const events = [];
  const v = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
  // (the counters start at the first frame: nothing before it counts)
  if (s.hits === null) { s.hits = car.hits ?? 0; s.people = car.personBumps ?? 0; }
  if ((car.personBumps ?? 0) > s.people) { events.push({ type: 'scare' }); s.sinceHit = 0; }
  else if ((car.hits ?? 0) > s.hits && (car.impactSpeed ?? 0) >= STYLE.crash) { events.push({ type: 'crash' }); s.sinceHit = 0; }
  else if ((car.hits ?? 0) > s.hits) s.sinceHit = 0;
  s.hits = car.hits ?? 0; s.people = car.personBumps ?? 0;
  if (s.sinceHit === 0) { s.slip = 0; s.drifting = false; }
  // drift
  const slip = Math.abs(car.lateral ?? 0);
  if (slip >= STYLE.driftSlip && Math.abs(car.speed ?? 0) >= STYLE.driftSpeed) {
    s.slip += dt;
    if (s.slip >= STYLE.driftHold) s.drifting = true;
  } else if (slip < STYLE.driftEnd) {
    if (s.drifting) events.push({ type: 'drift', seconds: +s.slip.toFixed(2) });
    s.slip = 0; s.drifting = false;
  }
  // jump
  if (car.grounded === false) s.air += dt;
  else {
    if (s.air >= STYLE.air && s.sinceHit > STYLE.quiet) events.push({ type: 'jump', seconds: +s.air.toFixed(2) });
    s.air = 0;
  }
  // near miss
  if (v >= STYLE.nearSpeed && s.sinceHit > STYLE.quiet && bodies.length) {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    const vx = fx * car.speed + Math.cos(car.heading) * (car.lateral ?? 0), vz = fz * car.speed + Math.sin(car.heading) * (car.lateral ?? 0);
    for (const b of bodies) {
      if ((s.near.get(b.key) ?? -Infinity) > s.t - STYLE.every) continue;
      if (Math.hypot(vx - (b.vx ?? 0), vz - (b.vz ?? 0)) < STYLE.nearRel) continue;
      const gap = boxGap(car.x, car.z, car.heading, 2.36, .95, b.x, b.z, b.heading ?? 0, b.hl ?? 2.3, b.hw ?? .95);
      if (gap <= 0 || gap > STYLE.clearance) continue;
      if ((b.x - car.x) * fx + (b.z - car.z) * fz > 2.36) continue; // (still ahead of the nose)
      if (s.near === style.near) s.near = new Map(style.near);
      s.near.set(b.key, s.t);
      events.push({ type: 'near', key: b.key });
    }
  }
  return { style: s, events };
}

/** The chain after events: style moves add one, a crash or a scare (or a late fare) ends it. */
export function chainAfter(chain, events) {
  let c = chain;
  for (const e of events) c = e.type === 'crash' || e.type === 'scare' || e.type === 'late' ? 0 : c + 1;
  return c;
}
