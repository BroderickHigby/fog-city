// S6: the ride along must never stand still in a fare for minutes (coordinator, 2026-11-30: "5 minutes in
// drop-off at load 70"). Traced (work/sticky-s0-s1/stall/): after a pick-up on Mission St the taxi stood
// 3.6 m off its lane, wheel at full lock, no throttle, the game's hold "traffic", with no drawn traffic car
// within 45 m. The likely cause (not proven): the tour's merge-from-the-curb hold (traffic.mjs
// curbMergeBlocked) and its following speed read every traffic record, drawn or not. The game's own stall
// monitor (recovery.mjs) only acts while the tour is trying to drive, so a held tour never recovers.
// Seen in 3 of 9 ride-along shifts after the opening race, each time at the same place.
// The rule here: a ride along with a passenger target that stands still for STALL.seconds while no light,
// crossing or curb holds it and no drawn traffic car stands within STALL.clear m ahead is put back on its
// lane further along its route (STALL.steps m, one more step each time it stalls again). Pure.
export const STALL = Object.freeze({ seconds: 8, speed: .3, curb: 12, clear: 25, steps: Object.freeze([12, 25, 45]) });

export const createStall = () => ({ t: 0, nudges: 0 });

/**
 * One frame. s: { mode, target (or null), car, walking, waiting (the game's hold: 'signal' | 'stop' |
 * 'crosswalk' | 'traffic' | null), rider (the passenger's state), paused, vehicles ([{ x, z, heading?, active }]) }.
 * Returns { stall, nudge (metres along the route to put the taxi, or null) }.
 */
export function stepStall(stall, s, dt) {
  const v = Math.hypot(s.car.speed ?? 0, s.car.lateral ?? 0);
  const atCurb = s.target && Math.hypot(s.target.x - s.car.x, s.target.z - s.car.z) < STALL.curb;
  const held = s.waiting === 'signal' || s.waiting === 'stop' || s.waiting === 'crosswalk'
    || ['approaching', 'boarding', 'exiting', 'alighting'].includes(s.rider);
  const fx = Math.sin(s.car.heading), fz = -Math.cos(s.car.heading);
  // (a drawn car in front: a real queue, which the tour waits out)
  const queue = (s.vehicles ?? []).some((o) => o.active !== false && !o.taken && (() => {
    const dx = o.x - s.car.x, dz = o.z - s.car.z, ahead = dx * fx + dz * fz;
    return ahead > 0 && ahead < STALL.clear && Math.abs(dx * -fz + dz * fx) < 4;
  })());
  const stuck = s.mode === 'tour' && s.target && !s.paused && !s.walking && v < STALL.speed && !atCurb && !held && !queue;
  const t = stuck ? stall.t + dt : 0;
  if (t < STALL.seconds) return { stall: { ...stall, t }, nudge: null };
  return { stall: { t: 0, nudges: stall.nudges + 1 }, nudge: STALL.steps[Math.min(stall.nudges, STALL.steps.length - 1)] };
}
