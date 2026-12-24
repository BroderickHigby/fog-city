// How many pixels the game draws: as many as the device can show 60 times a second. An iPad from 2018 draws 2.4 million at
// 47 to 50 frames a second and 1.5 million at 60, so the size of the picture is what decides there. Pure: no DOM, no clock.
//
//   const governor = createGovernor({ most: 3.2e6, first: 2.4e6, saved }); // saved: what it found the last time, or nothing;
//                                                    // first: where a new device begins. A strong one grows from there to `most`.
//   if (governor.frame(ms)) view.setPixels(governor.pixels);      // once a drawn frame, with the time since the one before
export const GOVERN = Object.freeze({
  least: 1.1e6,     // pixels: never fewer
  window: 120,      // frames it judges together
  settle: 24,       // frames it leaves out after a change, a pause or a start
  stall: 200,       // ms: a longer frame is a pause of something else
  slow: 56,         // frames a second: fewer, and the picture gets smaller
  fine: 58.8,       // as many, `calm` windows in a row, and it tries a larger one
  calm: 6,
  up: 1.12,
  close: 1.06,      // nearer than this to a size that was too slow, it stays
  later: 1.25,      // at the next start a size that was too slow counts this much larger: the device may be cool again
});

export function createGovernor({ most, first = most, least = GOVERN.least, saved = null } = {}) {
  const G = GOVERN, size = (n) => Math.min(most, Math.max(Math.min(least, most), n));
  let pixels = size(saved?.pixels > 0 ? saved.pixels : first), limit = saved?.limit > 0 ? saved.limit * G.later : Infinity; // (limit: the smallest size that was too slow)
  let skip = G.settle, frames = 0, time = 0, calm = 0, trial = null, capped = false, last = 0;
  function change(next) {
    skip = G.settle; frames = time = calm = 0;
    if (Math.abs(next - pixels) < 1) return false;
    pixels = next;
    return true;
  }
  function judge(fps) {
    last = fps;
    // It made the picture smaller: did that help? If not, something else holds the frames back (an iPhone in Low Power Mode
    // shows 30 a second, whatever it draws): it takes the old size again and leaves it.
    if (trial) {
      const { from, was } = trial;
      trial = null;
      if (fps < was * 1.06 && was < 34) { capped = true; limit = Infinity; return change(from); }
    }
    if (fps < G.slow) {
      calm = 0; limit = Math.min(limit, pixels);
      const next = size(pixels * Math.max(.62, Math.min(.92, (fps / 60) ** 1.25)));
      if (next >= pixels - 1) return false;
      trial = { from: pixels, was: fps };
      return change(next);
    }
    calm = fps >= G.fine ? calm + 1 : 0;
    if (calm < G.calm || pixels >= most) return false;
    calm = 0;
    const next = size(Math.min(pixels * G.up, Number.isFinite(limit) ? (pixels + limit) / 2 : Infinity));
    return next > pixels * 1.01 && next * G.close < limit ? change(next) : false;
  }
  return {
    get pixels() { return pixels; },
    /** The window has another size: a picture that was whole stays whole. */
    set most(n) { const whole = pixels >= most - 1; most = n; pixels = size(whole ? n : pixels); },
    /** A drawn frame, `ms` after the one before. True: the picture's size changes now. */
    frame(ms) {
      if (capped) return false;
      if (skip > 0) { skip--; return false; }
      if (!(ms > 0) || ms > G.stall) return false;
      frames++; time += ms;
      if (frames < G.window) return false;
      const fps = 1000 * frames / time;
      frames = time = 0;
      return judge(fps);
    },
    /** The frames that come now say nothing (a pause ends, a race starts). */
    rest() { skip = G.settle; frames = time = 0; },
    /** What to keep for the next start of the game. */
    get saved() { return { pixels: Math.round(pixels), limit: Number.isFinite(limit) ? Math.round(limit) : 0 }; },
    info: () => ({ pixels: Math.round(pixels), limit, capped, fps: +last.toFixed(1) }),
  };
}
