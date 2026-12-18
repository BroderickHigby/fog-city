// Race Dax: the pause and the 3, 2, 1 count-in (race plan 2.1). Pure: no DOM.
// The open menu (or a hidden tab) pauses the race from the grid to the line. When the menu
// closes, or the tab shows again, the game counts 3, 2, 1 in 1.5 s before the sim runs again.
// A pause during the three-honk countdown starts that countdown again (its own 3, 2, 1).
// The count-in runs on drawn-frame time: the sim (and its tick clock) is stopped while it runs.

export const COUNT_IN = 1.5; // seconds: "3", "2", "1" for 0.5 s each
export const PAUSABLE = Object.freeze(['grid', 'countdown', 'racing']);

export function createPause() {
  return { held: false, countIn: 0 };
}

/**
 * One check per drawn frame, before the sim steps. `stop`: the menu is open or the tab was
 * hidden since the last frame; `phase`: the race phase. Returns { pause, paused, restart }:
 * `paused` holds the sim this frame, `restart` asks for the three-honk countdown to start again.
 */
export function checkPause(p, { stop = false, phase = 'idle' } = {}) {
  if (!PAUSABLE.includes(phase)) return { pause: createPause(), paused: false, restart: false };
  if (stop) return { pause: { held: true, countIn: 0 }, paused: true, restart: false };
  if (p.held) {
    // The menu just closed (or the tab came back).
    if (phase === 'racing') return { pause: { held: false, countIn: COUNT_IN }, paused: true, restart: false };
    return { pause: { held: false, countIn: 0 }, paused: false, restart: phase === 'countdown' };
  }
  return { pause: p, paused: p.countIn > 0, restart: false };
}

/** The count-in's clock: drawn-frame seconds. */
export function tickPause(p, dt) {
  if (!(p.countIn > 0)) return p;
  const left = p.countIn - Math.max(0, dt);
  return { ...p, countIn: left > 1e-6 ? left : 0 };
}

/** "3", "2" or "1" while the count-in runs, else null. */
export function countInDigit(p) {
  if (!(p.countIn > 0)) return null;
  return String(Math.max(1, Math.min(3, Math.ceil(p.countIn / (COUNT_IN / 3) - 1e-9))));
}
