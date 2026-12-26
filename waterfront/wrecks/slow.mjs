// A short slow-motion moment on a big crash (owner's wish list, 2026-12-24: "if it does not get in the way"): time goes at
// a third of its speed and is back to normal in under a second. It costs less than half a second, once in ten.
// It scales the clock of the drawn frame, so the game's own steps stay as they are. Pure: no DOM, no clock.
export const SLOW = Object.freeze({ from: 17, least: .32, hold: .28, ease: .5, quiet: 10 }); // m/s; share; s

export function createSlow({ on = true } = {}) {
  let left = 0, quiet = 0;
  const all = SLOW.hold + SLOW.ease;
  return {
    /** A crash of `speed` m/s closing. */
    crash(speed) { if (on && speed >= SLOW.from && quiet <= 0) { left = all; quiet = SLOW.quiet; } },
    /** The clock's speed for this frame, 0.32 to 1. */
    scale(dt) {
      quiet = Math.max(0, quiet - dt);
      if (left <= 0) return 1;
      const u = Math.min(1, Math.max(0, 1 - left / SLOW.ease));
      left = Math.max(0, left - dt);
      return left > SLOW.ease ? SLOW.least : SLOW.least + (1 - SLOW.least) * u * u * (3 - 2 * u);
    },
    stop() { left = 0; },
  };
}
