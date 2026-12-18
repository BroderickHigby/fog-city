// The stunt layer's wreck dressing, pure part (trailer only, &stunt=1; stunt test 1 verdict, wreck items 3, 5 and 6).
// No three.js. The render side is wreck-dress.js.
//  - damage: scrapes, dirt and dents on the body grow hit by hit, by zone (left side, right side, top, front), and while
//    the body slides on its roof;
//  - Dax's climb-out for the stunt take: he starts to move 0.3 s after the car stops, stands 2.2 s after it, then throws
//    up his hands and shakes his fist at the taxi;
//  - the sidewalks near the wreck: no people and no street furniture for 20 m round the roll path.
import { CLIMB } from '../wreck-driver.mjs';
import { faceOf } from '../wreck.mjs';

const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** The climb for the stunt take (wreck-driver.mjs CLIMB overrides): hang, drop, crawl and rise short; the gesture longer. */
// (toW: he comes out by the car's nose, 2.4 m along it, so the Dax camera on the median sees him past the nose)
export const STUNT_CLIMB = Object.freeze({ hang: 0.1, drop: 0.2, crawl: 1.1, rise: 0.55, angry: 2.4, hands: 0.5, toW: 2.4 });

/** Clear ground round the wreck: no walkers and no street furniture within `radius` m of the roll path. */
export const CLEAR = Object.freeze({ radius: 20, margin: 25 });

/** The zones a hit marks (the face the body lands on). */
const ZONES = { left: 'left', right: 'right', roof: 'top', wheels: 'under' };

/**
 * The body's damage over the shot. Returns { at(t) -> { left, right, top, front, dirt, glass } (0..1 each) }.
 * Each hit adds by its speed; the slide on the roof scrapes the top more the further it slides; the kerb clip marks
 * the front. Dirt grows with every hit and the slides.
 */
export function damageSchedule(sim, { glassAt = null } = {}) {
  const marks = [];
  for (const e of sim.events) {
    if (e.kind === 'clip') marks.push({ t: e.t, zone: 'front', add: 0.25 });
    if (e.kind === 'trip') marks.push({ t: e.t, zone: 'left', add: 0.1 });
    if (e.kind === 'hit') {
      const z = ZONES[e.face] ?? 'under';
      const add = Math.min(0.6, 0.12 + e.speed * 0.07);
      if (z !== 'under') marks.push({ t: e.t, zone: z, add });
      marks.push({ t: e.t, zone: 'dirt', add: 0.12 + e.speed * 0.02 });
      // (a hit on a side also catches the top edge and the front corner)
      if (z === 'left' || z === 'right') { marks.push({ t: e.t, zone: 'top', add: add * 0.35 }); marks.push({ t: e.t, zone: 'front', add: add * 0.15 }); }
    }
  }
  // the slides: a little each 0.05 s while a face scrapes the road
  for (const f of sim.frames) {
    if (f.phase !== 'roll' || f.scrape < 0.15) continue;
    const zone = ZONES[faceOf(f.theta)];
    if (zone === 'under') continue;
    marks.push({ t: f.t, zone, add: f.scrape * 0.012 });
    marks.push({ t: f.t, zone: 'dirt', add: f.scrape * 0.006 });
  }
  marks.sort((a, b) => a.t - b.t);
  return {
    marks: marks.length,
    at(t) {
      const out = { left: 0, right: 0, top: 0, front: 0, dirt: 0, glass: glassAt !== null && t >= glassAt ? 1 : 0 };
      for (const m of marks) { if (m.t > t) break; out[m.zone] += m.add; }
      for (const k of Object.keys(out)) out[k] = clamp01(out[k]);
      return out;
    },
  };
}

/** Dax's climb (wreck-driver.mjs climbPlan) checked against the verdict: start in 0.5 s, stand in 2.5 s from the stop. */
export function climbTimes(sim, plan) {
  // (the car stops moving before sim.restAt: restAt waits 0.25 s of stillness)
  const stop = sim.frames.find((f) => f.t > (sim.tripAt ?? 0) && f.v < 0.05)?.t ?? sim.restAt;
  return { stop, start: plan.t0 - stop, stand: plan.tStand - stop };
}

export { CLIMB };
