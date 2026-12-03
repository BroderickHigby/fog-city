// Held clock for frame-stepped capture (trailer requests R7). Runs in the game page before any game code
// (Playwright: page.addInitScript({ path })), only when the URL has holdClock. It changes nothing in the game.
//
// Work the game spreads over frames by a time budget (tile and street-detail streaming, culling cells, grass)
// reads performance.now(). With real time a re-render of the same take may load a tile one frame earlier or
// later. Held, the clock reads the same at the same frame on every run (as the postcard hold does):
//
//   ?holdClock=1          performance.now() = 1000 ms + frames x 1000/60: one step for each animation frame,
//                         still within a frame.
//   ?holdClock=<ms>       the same, <ms> for each animation frame (for example 41.667 at 24 fps).
//   ?holdClock=manual     the clock moves only when the capture script calls __clockHold.step(ms).
//
// Also: Math.random from a fixed seed (?holdSeed=<n>, default 614239, as the postcard hold). The game's own film
// clock (__waterfront.film({ clock: true }) / tick) still decides the game time of each frame.
// window.__clockHold: { now(), frames, mode, step(ms) }.
(() => {
  const params = new URLSearchParams(location.search);
  const raw = params.get('holdClock');
  if (raw === null || raw === '0' || raw === 'off') return;
  const manual = raw === 'manual';
  const perFrame = !manual && Number(raw) > 1 ? Number(raw) : 1000 / 60;
  let seed = Number.parseInt(params.get('holdSeed') ?? '614239', 10) >>> 0;
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  let frames = 0, extra = 0;
  const base = 1000;
  performance.now = () => base + (manual ? 0 : frames * perFrame) + extra;
  const raf = window.requestAnimationFrame.bind(window);
  if (!manual) { const tickFrame = () => { frames++; raf(tickFrame); }; raf(tickFrame); }
  window.__clockHold = {
    now: () => performance.now(),
    get frames() { return frames; },
    mode: manual ? 'manual' : 'frame',
    perFrame,
    /** Move the clock on by ms (manual mode, or an extra step in frame mode). */
    step(ms = 1000 / 60) { extra += Math.max(0, Number(ms) || 0); return performance.now(); },
  };
})();
