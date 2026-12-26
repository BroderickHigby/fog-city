// Lively fares, the body side (owner, 2026-11-30: the pick-up and drop-off were "very mild and tame").
// The passenger waves hard while the cab comes, runs to it once it stops, jumps in, and hops out
// at the drop. Pure numbers for promenade/crowd.mjs (pace, start, boarding rates) and
// promenade/view.js (the wave's tempo). Only the fare's own passenger is lively; the crowd is not.

export const LIVELY = Object.freeze({
  run: 3.3, // m/s: the run to the cab (the Rocketbox run clip plays from 2.4 m/s)
  jog: 2.6, // m/s: the run's last metres
  walk: 1.25, // m/s: the plain pace (crowd.mjs), and the floor of the run
  slowFrom: 3.2, // m from the door where the run eases to the jog
  stopFrom: 1.1, // m from the door where the jog eases to a walk for the hand plant
  accel: 4.8, // m/s^2: off the mark like someone late for a meeting (the crowd's own is 1.6)
  startAfter: .2, // s the cab stands before the rider sets off (the plain wait is .55)
  door: 1.12, // in and out through an open car's door: a little brisker than real time, never a fast-forward
  board: 1.45, // the sedan's boarding plays this much faster than the plain one
  exit: 1.35, // and its alighting
  hopAway: 1.7, // m/s: the walk away after the hop (plain 1.2)
  wave: 1.9, // the hail's wave plays this much faster ...
  // ... and never rests: the wave clip is one 0.53 s cycle played at 0.62 (crowd-activities.ts
  // HAIL_WAVE_SCALE), 0.855 s of hail time a cycle; three cycles fit in the 2.6 s wave window, so a
  // hail time folded into them loops without a jump.
  waveLoop: 3 * .53 / .62,
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The run's pace (m/s) with `d` metres still to go to the door: a run, a jog, then a slow step at the door. */
export function eagerPace(d) {
  if (!(d > 0)) return 0;
  if (d >= LIVELY.slowFrom) return LIVELY.run;
  if (d >= LIVELY.stopFrom) return LIVELY.jog + (LIVELY.run - LIVELY.jog) * (d - LIVELY.stopFrom) / (LIVELY.slowFrom - LIVELY.stopFrom);
  const k = d / LIVELY.stopFrom; // (a smooth ease from the jog to a slow step at the door)
  return clamp(.9 + (LIVELY.jog - .9) * k * k, .9, LIVELY.jog); // (the convertible's rail plant slows it further: crowd.mjs)
}

/** The metres left along an approach path (waypoints [{x,z}]) from (x, z). */
export function pathLeft(x, z, path) {
  let d = 0, px = x, pz = z;
  for (const p of path ?? []) { d += Math.hypot(p.x - px, p.z - pz); px = p.x; pz = p.z; }
  return d;
}

/**
 * The hail request for the fare's passenger: the same 'hail' activity, its time sped up and folded
 * into the wave window so the arm never comes down while the cab is coming. Anything else passes.
 */
export function eagerHail(activity) {
  if (!activity || activity.activity !== 'hail' || !Number.isFinite(activity.t)) return activity;
  return { activity: 'hail', t: (activity.t * LIVELY.wave) % LIVELY.waveLoop };
}
