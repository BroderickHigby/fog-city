// When is a block driven? (waterfront/streets-driven) The rule, in one sentence: the car drove through the
// middle of the block, along the street. Pure: no DOM, no clock; the caller gives the sim ticks.
//
// Every block has a gate: a line across it at the middle of its length (blocks.mjs). About five times a second
// the detector takes the straight step the car made since its last look and counts each gate that step crossed,
// when all of this holds:
//   - the step runs along the street (within 35 degrees of the block's direction at the gate, either way: driving
//     a one-way block against the arrow still drives it). A street the car only crosses at an intersection is
//     never counted: its gates are half a block away, and the step runs across it.
//   - the crossing is on the gate: on the roadway, or up to a sidewalk's width beside it.
//   - the block is the one under the car there (blocks.ownsRoadway): of two parallel streets 20 m apart only one
//     counts, and of the two carriageways of a boulevard the one for the car's direction. Where two roadways lie
//     on each other (a street under a freeway: the game has no decks) both count.
//   - the step is one the car could have driven: a longer one is a move at once (act.travel, a restart, a race
//     grid, a rescue), and the count starts fresh from the new place.
// A block of any length works the same way: a long freeway piece counts at its middle, a 5 m piece inside a
// junction counts when the car drives through it along its direction. Half a block driven and a U-turn before the
// middle is not a block driven.
import { CELL } from './blocks.mjs';

export const DETECT = Object.freeze({
  /** Sim ticks between two looks (60 ticks a second). */
  sampleTicks: 12,
  /** The step must run along the street: within 35 degrees. */
  along: Math.cos((35 * Math.PI) / 180),
  /** A long step (slow frames, a stepped sim) is a rough line, so it must follow the street closely: 20 degrees. */
  alongLong: Math.cos((20 * Math.PI) / 180),
  longStepM: 20,
  /** A step may be this long, m: slackM + fast x the higher speed at its two ends x its time, never over maxStepM. */
  slackM: 8, fast: 1.5, maxStepM: 150,
  /** Whose block is it (blocks.ownsRoadway)? A one-way block driven against its arrow gives way to a block beside it that
   * is up to againstM farther off; a block that runs across the car's way is up to turnM worse. */
  againstM: 6, turnM: 20,
});

/**
 * blocks: createBlocks(...) with ready true; flags: per block, 0 while it can still be driven for the first time
 * (the tally's array: the detector reads it and never writes it).
 */
export function createDetector(blocks, flags, rules = DETECT) {
  const hits = new Int32Array(16);
  let px = 0, pz = 0, pv = 0, has = false, wait = 0, found = 0;

  function cross(x0, z0, x1, z1, d) {
    const g = blocks.gates, B = blocks;
    const mx = (x1 - x0) / d, mz = (z1 - z0) / d, need = d > rules.longStepM ? rules.alongLong : rules.along;
    const cx0 = Math.max(0, Math.floor((Math.min(x0, x1) - g.x0) / CELL)), cx1 = Math.min(g.nx - 1, Math.floor((Math.max(x0, x1) - g.x0) / CELL));
    const cz0 = Math.max(0, Math.floor((Math.min(z0, z1) - g.z0) / CELL)), cz1 = Math.min(g.nz - 1, Math.floor((Math.max(z0, z1) - g.z0) / CELL));
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      for (let k = g.head[cz * g.nx + cx]; k >= 0; k = g.next[k]) {
        const i = g.item[k];
        if (flags[i] !== 0) continue;
        const tx = B.tx[i], tz = B.tz[i], dot = mx * tx + mz * tz;
        if (dot < need && dot > -need) continue;
        // (how far along the street each end of the step is from the gate: the step crosses it when the signs differ)
        const a0 = (x0 - B.gx[i]) * tx + (z0 - B.gz[i]) * tz, a1 = (x1 - B.gx[i]) * tx + (z1 - B.gz[i]) * tz;
        if (a0 > 0 === a1 > 0) continue;
        const t = a0 / (a0 - a1), x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
        const side = (z - B.gz[i]) * tx - (x - B.gx[i]) * tz;
        if (side > B.gh[i] || side < -B.gh[i]) continue;
        if (!B.ownsRoadway(i, x, z, mx, mz, rules.againstM, rules.turnM)) continue;
        let seen = false;
        for (let q = 0; q < found; q++) if (hits[q] === i) seen = true;
        if (!seen && found < hits.length) hits[found++] = i;
      }
    }
  }

  return {
    /**
     * Call once a frame. ticks: sim ticks since the last call; driving: the player drives a car themselves now
     * (not the autopilot, not on foot, not riding along); x, z, speed: the car. Returns how many blocks the car
     * drove through for the first time; hit(k) gives each block's index.
     */
    step(ticks, driving, x, z, speed) {
      found = 0;
      if (!driving) { has = false; wait = 0; return 0; }
      if (!has) { px = x; pz = z; pv = speed; has = true; wait = 0; return 0; }
      wait += ticks;
      if (wait < rules.sampleTicks) return 0;
      const seconds = wait / 60, x0 = px, z0 = pz, fastest = Math.max(Math.abs(pv), Math.abs(speed));
      wait = 0; px = x; pz = z; pv = speed;
      const d = Math.hypot(x - x0, z - z0);
      if (!(d > 1e-6) || !blocks.ready) return 0;
      if (d > Math.min(rules.maxStepM, rules.slackM + rules.fast * fastest * seconds)) return 0;
      cross(x0, z0, x, z, d);
      return found;
    },
    hit: (k) => hits[k],
    /** Forget the last look (the next step starts fresh). */
    reset() { has = false; wait = 0; found = 0; },
  };
}
