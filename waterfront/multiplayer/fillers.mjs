// Live multiplayer: computer drivers that fill the grid of a race with few people in it. Where one is comes
// only from the course, the race's id and the room's clock, so every browser in the race draws the same cars
// at the same places and gets the same times, and nothing about them is sent. Pure: no three.js, DOM or clock.
// They keep to their line: they cannot be pushed, and they push nobody (a car that cannot give way must not ram).
import { FIELD, gridSlots } from '../race/field.mjs';
import { DAX_TUNE, buildProfile } from '../race/rival-rail.mjs';
import { seeded, seedOf } from '../race/rival-driver.mjs';
import { CAR } from '../../src/sim/car.ts';

export const FILL = Object.freeze({
  /** A race has at least this many cars. */
  cars: 4,
  /** Each one's pace, a share of the full race pace: one to chase, one to fight, one to beat. */
  pace: Object.freeze([.9, .82, .74]),
  /** ... give or take this much from race to race. */
  vary: .025,
  /** They drive on this far past the line (m), then leave the street. */
  runOut: 90,
  /** The grid of an online race: the one live-race.mjs puts the people on. */
  grid: 8,
  /** Their slots start here, clear of the room's own (protocol.mjs capacity). */
  slot: 100,
});
/** Who they are: the field's invented rivals, without Dax (he has his own races). */
const WHO = FIELD.filter((r) => r.id !== 'dax');
const SHIFT = .06; // (m sideways per m driven: a car's change of line)

/**
 * The computer drivers of a race: raceId; course (race/courses.mjs); taken: the grid slots people stand on.
 * Returns [{ slot, name, car, finishMs, metreAt(ms), poseAt(ms, ground) -> a car state, or null once it has left }];
 * ms: since the green light, negative before it.
 */
export function createFillers({ raceId, course, taken }) {
  const n = Math.max(0, FILL.cars - taken.length);
  if (!n) return [];
  const { route } = course, r = seeded(seedOf('fill:' + course.id + ':' + raceId));
  const used = new Set(taken), free = gridSlots(course, FILL.grid).filter((s) => !used.has(s.i)).slice(0, n);
  const who = [...WHO], paces = FILL.pace.slice(0, n);
  return free.map((slot, k) => {
    const driver = who.splice(Math.floor(r() * who.length), 1)[0];
    const pace = paces.splice(Math.floor(r() * paces.length), 1)[0] + (r() * 2 - 1) * FILL.vary;
    const end = Math.min(route.length, course.finish + FILL.runOut);
    const profile = buildProfile(route, slot.s, end, { ...DAX_TUNE, top: DAX_TUNE.top * pace, lateral: DAX_TUNE.lateral * pace * pace, accel: DAX_TUNE.accel * pace });
    const { v, step } = profile, at = new Float64Array(v.length), side = new Float64Array(v.length);
    // (the time at each metre step, and the line: from the grid slot to the lane, a little to one side of the others)
    const lean = (k - (n - 1) / 2) * 1.1;
    side[0] = slot.offset;
    for (let i = 1; i < v.length; i++) {
      at[i] = at[i - 1] + step / Math.max(.5, (v[i - 1] + v[i]) / 2) * 1000;
      const s = slot.s + i * step, most = Math.max(0, route.street(s).width / 2 - CAR.halfWidth - .3);
      const want = Math.max(-most, Math.min(most, route.lane(s) + lean));
      side[i] = side[i - 1] + Math.max(-SHIFT * step, Math.min(SHIFT * step, want - side[i - 1]));
    }
    /** The step a moment falls in: { i, f (0..1 through it) }. */
    function stepAt(ms) {
      if (ms <= 0) return { i: 0, f: 0 };
      let lo = 0, hi = at.length - 1;
      if (ms >= at[hi]) return { i: hi - 1, f: 1 };
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (at[mid] <= ms) lo = mid; else hi = mid; }
      // (from one speed to the next at an even pull: the distance through a step goes with the square of the time at a start)
      const u = (ms - at[lo]) / (at[hi] - at[lo]), sum = v[lo] + v[hi];
      return { i: lo, f: sum > 0 ? (2 * v[lo] * u + (v[hi] - v[lo]) * u * u) / sum : u };
    }
    const metreAt = (ms) => { const { i, f } = stepAt(ms); return Math.min(end, slot.s + (i + f) * step); };
    const offsetAt = (s) => { const x = Math.max(0, Math.min(side.length - 1.001, (s - slot.s) / step)), i = Math.floor(x); return side[i] + (side[i + 1] - side[i]) * (x - i); };
    let a = 0, b = at.at(-1);
    while (b - a > .5) { const mid = (a + b) / 2; if (metreAt(mid) < course.finish) a = mid; else b = mid; }
    return {
      slot: FILL.slot + k, name: driver.name.split(' ')[0] + ' (computer)', car: driver.model, finishMs: Math.round(b), metreAt,
      poseAt(ms, ground = () => 0) {
        if (ms >= at.at(-1)) return null;
        const { i, f } = stepAt(ms), s = slot.s + (i + f) * step;
        const p = route.at(s, offsetAt(s)), q = route.at(s + 2, offsetAt(s + 2)), o = route.at(Math.max(slot.s, s - 2), offsetAt(Math.max(slot.s, s - 2)));
        const heading = ms <= 0 ? slot.heading : Math.atan2(q.x - o.x, -(q.z - o.z));
        const run = Math.hypot(q.x - o.x, q.z - o.z), pitch = run > .1 ? Math.atan((ground(q.x, q.z) - ground(o.x, o.z)) / run) : 0;
        return { x: p.x, z: p.z, y: ground(p.x, p.z), heading, pitch, speed: ms <= 0 ? 0 : v[i] + (v[i + 1] - v[i]) * f, lateral: 0, yawRate: 0, roll: 0, steer: 0, grounded: true };
      },
      braking: (ms) => { if (ms <= 0) return true; const { i } = stepAt(ms); return v[i + 1] < v[i] - .15; },
    };
  });
}

/**
 * The race's rows with the computer drivers among them: rows [{ i, name, ms (null: not over the line), ... }] in the room's
 * order, fillers as above. Finished cars by time, the rest after them; places counted again.
 */
export function withFillers(rows, fillers) {
  const done = [...rows.filter((r) => r.ms !== null), ...fillers.map((f) => ({ i: f.slot, name: f.name, ms: f.finishMs, computer: true }))].sort((a, b) => a.ms - b.ms);
  return [...done, ...rows.filter((r) => r.ms === null)].map((r, k) => ({ ...r, place: k + 1 }));
}
