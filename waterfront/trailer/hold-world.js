// Hold the world for a trailer take (trailer thread, cut v2: "LOD/streaming follows the player car, not the trailer
// camera"). One shared switch for every trailer preset (cablecar-jump, california-jump, trailer-race-2 ...).
//
// worldHold.set({ x, z }) centres the city's streaming and scenery focus on that point (the shot's centre or its
// camera) instead of the player's car, so tiles, trees and their tiers settle round what the lens sees and do not
// change while the cars move through the take. worldHold.set(null) gives the focus back to the game.
// main.js asks worldHold.focus(fallback) where it used the car (curbs.stream, sceneryViewer): without a hold it
// returns the fallback unchanged, so normal play is untouched.
const state = { point: null, since: 0 };

export const worldHold = Object.freeze({
  /** Hold the focus at { x, z } (null: release). */
  set(p) { state.point = p ? { x: +p.x, z: +p.z, speed: 0 } : null; state.since = typeof performance !== 'undefined' ? performance.now() : 0; },
  /** The streaming focus: the held point, or `fallback` when nothing is held. */
  focus(fallback) { return state.point ?? fallback; },
  held: () => Boolean(state.point),
  info: () => (state.point ? { x: +state.point.x.toFixed(1), z: +state.point.z.toFixed(1) } : null),
});
if (typeof globalThis !== 'undefined') globalThis.__worldHold = worldHold;

// ---------------------------------------------------------------------------------------------------------------------
// The take's camera and the preload (trailer-race-2, owner's review 2026-12-01: "when the things are rendering ... it's
// actually showing the render"). createHoldWorld() sets globalThis.__trailerHold, which main.js reads once, right after
// its own view(): aim(camera) puts the main camera on the take's pose, so every module that loads or swaps a tier by
// camera.position does it for the trailer camera. The streaming focus is worldHold above (setFocus). preload(points,
// { settled }) walks the focus over every point of the shot (the road the cars drive and the camera's eye), waits at
// each until the city has settled, and the caller then comes back to the start and waits again (settle): everything the
// take will see is loaded before its first frame.
const frames = (n = 1) => new Promise((resolve) => { let k = 0; const f = () => (++k >= n ? resolve() : requestAnimationFrame(f)); requestAnimationFrame(f); });

export function createHoldWorld() {
  let aimFn = null;
  const stats = { points: 0, waits: 0, unsettled: 0, frames: 0, phase: 'idle' };
  const hold = {
    viewer: () => worldHold.focus(null),
    aim(camera) { if (aimFn) { try { aimFn(camera); } catch {} } },
    /** Stream round (x, z) from now on (null: the game's own focus). */
    setFocus(p) { worldHold.set(p ? { x: p.x, z: p.z } : null); },
    /** fn(camera) sets the camera each frame (null: the game's own camera). */
    setAim(fn) { aimFn = fn; },
    /**
     * Load the city round every point: points [{ x, z }]; settled() true when the streaming is done. Each point gets at
     * least `least` drawn frames and at most `most` frames to settle. Returns the stats.
     */
    async preload(points, { settled = () => true, least = 12, most = 900, look = null } = {}) {
      stats.phase = 'preload';
      const before = aimFn;
      for (let i = 0; i < points.length; i++) {
        const p = points[i], q = points[Math.min(points.length - 1, i + 1)];
        hold.setFocus(p);
        // (the camera stands there too, looking along the way, for the modules that load by camera position)
        aimFn = (camera) => { camera.position.set(p.x, (look?.(p.x, p.z) ?? 0) + 2, p.z); camera.lookAt(q.x + (q === p ? 1 : 0), (look?.(q.x, q.z) ?? 0) + 2, q.z); camera.updateMatrixWorld(); };
        await frames(least); stats.frames += least;
        let n = 0;
        while (!settled() && n < most) { await frames(4); n += 4; }
        stats.frames += n; stats.waits++;
        if (n >= most) stats.unsettled++;
      }
      stats.points += points.length;
      aimFn = before;
      stats.phase = 'loaded';
      return { ...stats };
    },
    /** Wait until settled at the current focus, `least` frames at least. */
    async settle({ settled = () => true, least = 30, most = 900 } = {}) {
      await frames(least);
      let n = 0;
      while (!settled() && n < most) { await frames(4); n += 4; }
      stats.frames += least + n;
      return n < most;
    },
    info: () => ({ ...stats, focus: worldHold.info() }),
  };
  globalThis.__trailerHold = hold;
  return hold;
}
