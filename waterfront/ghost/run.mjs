// Ghost races: recording a run, the runs kept on this device, and which ghost the player races.
// Pure but for the storage handed in: no three.js, no DOM, no clock.
import { GHOST, encodeGhost } from './codec.mjs';

/** Sim ticks a second (src/sim/contract.ts DT). */
export const HZ = 60;
const EVERY = HZ / GHOST.rate;

/**
 * Records one race. tick(ticks, car) each sim tick of the race, `ticks` counted from the green
 * light; finish(ms) at the line gives the packed run, or null when the recording does not cover
 * the whole race (it began late, lost a sample, or ran too long).
 */
export function createGhostRecorder() {
  const samples = [];
  let broken = false;
  return {
    get count() { return samples.length; },
    tick(ticks, car) {
      if (broken || ticks < 0 || ticks % EVERY !== 0) return;
      const i = ticks / EVERY;
      if (i < samples.length) return; // (a tick seen twice)
      if (i > samples.length || i >= GHOST.maxSamples) { broken = true; return; }
      samples.push({ x: car.x, z: car.z, y: car.y ?? 0, heading: car.heading });
    },
    finish(ms) {
      // (the run ends on the first sample at or after the line)
      const need = Math.ceil(ms / 1000 * GHOST.rate) + 1;
      if (broken || samples.length < need - 1 || samples.length < 2) return null;
      return encodeGhost(samples.slice(0, need));
    },
  };
}

/** Whose ghost: the next driver ahead of the player on the board, the course leader, the player's own best, or none. */
export const GHOST_CHOICES = Object.freeze([
  Object.freeze({ id: 'ahead', label: 'Next driver ahead of me' }),
  Object.freeze({ id: 'leader', label: 'Course leader' }),
  Object.freeze({ id: 'best', label: 'My best run' }),
  Object.freeze({ id: 'off', label: 'No ghost' }),
]);
export const DEFAULT_GHOST_CHOICE = 'ahead';

/** The storage key (waterfront/profile/api.mjs removes it with "Delete my data"). */
export const GHOST_KEY = 'fogcity.ghost.v1';
const KEY = GHOST_KEY;

function read(storage) {
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' && v.runs && typeof v.runs === 'object' ? v : { choice: DEFAULT_GHOST_CHOICE, runs: {} };
  } catch { return { choice: DEFAULT_GHOST_CHOICE, runs: {} }; }
}
function write(storage, value) {
  if (!storage) return false;
  try { storage.setItem(KEY, JSON.stringify(value)); return true; } catch { return false; /* private mode, or full */ }
}

/** The ghosts of this device: the player's best run per course, and the choice of ghost. Read from storage each time ("Delete my data" empties it). */
export function createGhostShelf(storage) {
  const bestOf = (kept, courseId) => {
    const r = kept.runs[courseId];
    return r && Number.isFinite(r.ms) && typeof r.data === 'string' ? r : null;
  };
  return {
    get choice() { const { choice } = read(storage); return GHOST_CHOICES.some((c) => c.id === choice) ? choice : DEFAULT_GHOST_CHOICE; },
    set choice(id) { if (GHOST_CHOICES.some((c) => c.id === id)) write(storage, { ...read(storage), choice: id }); },
    /** { ms, data } or null */
    best: (courseId) => bestOf(read(storage), courseId),
    /** Keeps the run when it beats the one kept. True when kept. */
    keep(courseId, ms, data) {
      const kept = read(storage), have = bestOf(kept, courseId);
      if (!data || (have && have.ms <= ms)) return false;
      return write(storage, { ...kept, runs: { ...kept.runs, [courseId]: { ms, data } } });
    },
  };
}
