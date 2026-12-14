// Shader warm-up for objects that join the scene after the menu is playable (the built copy).
// warm(object) compiles the object's shader programs in the background with the renderer's
// KHR_parallel_shader_compile (three's renderer.compileAsync) and resolves when they are ready, so the
// first frame that draws the object does not stop to compile them (2026-11-30: 1.9 s of compile stalls
// in the first 9 s of driving, Ferry Building and car tiers). Objects asked for in the same 50 ms
// are compiled together (one pass over the scene's lights). Without a target (the dev server, tests)
// it resolves at once and nothing changes.

let target = null;
let batch = null;
/** load-time/index.js: the renderer, camera and scene to compile against (built copy only). */
export function setWarmTarget(next) { target = next; }

/** Before the first playable frame the normal scene render compiles the grid. */
export function canWarm() { return Boolean(target?.renderer?.compileAsync); }

/** Resolves when the object's programs are compiled (at once when there is nothing to do). */
export function warm(object) {
  if (!canWarm() || !object) return Promise.resolve(object);
  if (!batch) {
    const items = [];
    batch = { items, done: new Promise((resolve) => setTimeout(() => {
      batch = null;
      // Every object stays where it is: compileAsync walks this stand-in for one root (three r186 calls
      // only traverse and traverseVisible on it).
      const all = { traverse: (f) => items.forEach((o) => o.traverse(f)), traverseVisible: (f) => items.forEach((o) => o.traverseVisible(f)) };
      let compiled;
      try { compiled = target.renderer.compileAsync(all, target.camera, target.scene); } catch { compiled = null; }
      Promise.resolve(compiled).catch(() => {}).then(() => resolve());
    }, 50)) };
  }
  batch.items.push(object);
  return batch.done.then(() => object);
}
