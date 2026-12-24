// The M1 race course: the north route (waterfront/route.mjs) from the Ferry Building start at
// route metre 24 to the finish gate at Marina Green (the route's 'Marina Green' district, metre
// 5,954; 5,977 before the Embarcadero's median jogs were joined, 2026-11-29). Pure: no three.js, no DOM.

export const COURSE = Object.freeze({
  start: 24,
  finish: 5954,
  // Gates in order (race plan 2.2): a car counts the finish only after it has passed all six.
  // (route metres after the median joins of embarcadero/junctions.mjs MEDIAN_JOGS: 22.5 m shorter)
  gates: Object.freeze([992, 2200, 2848, 3435, 4462, 4679]),
  gateNames: Object.freeze(['The Embarcadero', 'Beach St', 'Bay St', 'Bay St crest', 'Laguna St', 'Marina Blvd']),
  // The two grid slots: right and left of the start lane's centre.
  slot: 1.8,
  // Progress counts only this close to the route (m), and in steps no longer than `jump` (m):
  // a shortcut or a snap to another part of the route does not count.
  onRoute: 25,
  jump: 60,
  // "Wrong way" after this much backward travel (m).
  wrongWay: 60,
});

/** The district metre the finish gate stands at, read from the route itself when it has one. */
export function finishMetre(route) {
  return route?.districts?.find((d) => d.name === 'Marina Green')?.s ?? COURSE.finish;
}

/** The grid: both cars side by side at the start, facing along the route. */
export function gridPoses(route, start = COURSE.start, slot = COURSE.slot) {
  const lane = route.lane(start);
  return { player: route.at(start, lane + slot), dax: route.at(start, lane - slot), lane };
}

export function createProgress(start = COURSE.start) {
  return { s: start, best: start, gate: 0, back: 0, dist: 0 };
}

/**
 * One tick of a car's progress. `near` is route.nearest(x, z): { s, dist }.
 * Returns the new progress. `best` is the counted progress; `gate` the next gate to pass.
 */
export function advanceProgress(p, near, gates = COURSE.gates) {
  const counts = near.dist <= COURSE.onRoute && Math.abs(near.s - p.s) <= COURSE.jump;
  if (!counts) return { ...p, dist: near.dist };
  const back = near.s < p.s ? p.back + (p.s - near.s) : Math.max(0, p.back - (near.s - p.s));
  let best = Math.max(p.best, near.s), gate = p.gate;
  // A gate counts when the car reaches it in order; a car cannot count past a gate it skipped.
  while (gate < gates.length && best >= gates[gate]) gate++;
  if (gate < gates.length) best = Math.min(best, gates[gate] + COURSE.jump);
  return { s: near.s, best, gate, back, dist: near.dist };
}
export const wrongWay = (p) => p.back > COURSE.wrongWay;
/** True once the car has passed every gate and the finish metre. */
export const crossed = (p, finish = COURSE.finish, gates = COURSE.gates) => p.gate >= gates.length && p.best >= finish;

/**
 * Who leads and by how much. Gap in seconds = route metres between the cars / the speed of the
 * car behind (at least 8 m/s), as the race HUD shows it.
 */
export function standings(player, dax, playerSpeed, daxSpeed) {
  const gapM = Math.abs(player - dax);
  const leader = player >= dax ? 'player' : 'dax';
  const behind = leader === 'player' ? daxSpeed : playerSpeed;
  return { leader, gapM, gapS: gapM / Math.max(8, Math.abs(behind)), place: leader === 'player' ? 1 : 2 };
}

/**
 * The race R key: the last counted metre less 15 m, in the start lane's line, facing along the route.
 * Never in a sharp turn: a car put back rolling at a street corner's apex faces the street it came
 * from and runs into the corner (the Alamo course's Oak St to Scott St, field balance 2026-11-29), so
 * the point steps back (5 m at a time, at most RESPAWN_TURN.back m) to where the route turns less than
 * RESPAWN_TURN.turn rad over the next RESPAWN_TURN.ahead m.
 */
export const RESPAWN_TURN = Object.freeze({ ahead: 30, turn: .35, back: 60 });
export function respawnPose(route, progress) {
  const s0 = Math.max(COURSE.start, progress.best - 15), R = RESPAWN_TURN;
  const turnAt = (s) => { const a = route.at(s).heading, b = route.at(s + R.ahead).heading; return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))); };
  let s = s0;
  while (s > Math.max(COURSE.start, s0 - R.back) && turnAt(s) > R.turn) s -= 5;
  if (turnAt(s) > R.turn) s = s0;
  return route.at(s, route.lane(s));
}

// A corner can move a recovery up to 75 m back, outside the nearest-point window.
// Search from the actual lane position without losing gates or awarding progress.
export function rejoinProgress(progress, pose) {
  return { ...progress, s: pose.s, back: 0, dist: 0 };
}
/**
 * M3, the rolling respawn (race plan 2.2): the car comes back at the larger of 12 m/s and 60% of
 * its speed one second before the respawn, and has no car-to-car contact for 1.5 s.
 */
export const RESPAWN = Object.freeze({ least: 12, share: .6, graceTicks: 90 });
export const respawnSpeed = (speedOneSecondBefore) => Math.max(RESPAWN.least, RESPAWN.share * Math.abs(speedOneSecondBefore ?? 0));

/**
 * Help for a car in a race that cannot carry on (drive notes 2026-11-29, item 1): far off the course
 * (more than COURSE.onRoute from the route, where progress stops counting) the race says so at once;
 * stuck (under HELP.slow m/s, or tipped past HELP.tipped) for HELP.stuck seconds it offers the way back.
 * The offer is one key, R (or the Recover button): respawn() puts the car back on the course rolling.
 */
// (owner, 2026-12-03: "make it so it's not like if I crash, it's the end": the offer comes sooner, and HELP.auto s
// after it (HELP.offAuto s off the course) the race puts the car back by itself, as R would: `auto`.)
export const HELP = Object.freeze({ slow: 1, stuck: 2, tipped: 0.7, auto: 1.5, offAuto: 3 });
export const createHelp = () => ({ stuck: 0, off: 0, offer: null, rejoinIn: null, auto: false });
/** One tick: { speed (m/s), dist (m from the route), upright (true unless on its side or roof) }. */
export function stepHelp(h, { speed, dist, upright: up = true }, dt) {
  const stuck = speed < HELP.slow || !up ? h.stuck + dt : 0;
  const off = dist > COURSE.onRoute ? h.off + dt : 0;
  const left = off > 0 ? HELP.offAuto - off : stuck >= HELP.stuck ? HELP.stuck + HELP.auto - stuck : null;
  return { stuck, off, offer: off > 0 ? 'off' : stuck >= HELP.stuck ? 'stuck' : null, rejoinIn: left === null ? null : Math.max(0, left), auto: left !== null && left <= 0 };
}
/** True unless the car's roll or pitch is past HELP.tipped (rad). */
export const upright = (car) => Math.abs(car.roll ?? 0) < HELP.tipped && Math.abs(car.pitch ?? 0) < HELP.tipped;

/** "1:02.4". Rounded to a tenth first: 119.96 seconds are "2:00.0", not "1:60.0". */
export function raceClock(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10), rest = tenths % 600;
  return (tenths - rest) / 600 + ':' + (rest / 10).toFixed(1).padStart(4, '0');
}
