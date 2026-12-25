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
  if (!batch) { batch = []; setTimeout(compileBatch, 50); }
  return new Promise((resolve) => batch.push({ object, done: () => resolve(object) }));
}

function compileBatch() {
  const items = batch;
  batch = null;
  // Every object stays where it is: compileAsync walks this stand-in for one root (three r186 calls
  // only traverse and traverseVisible on it).
  const all = { traverse: (f) => items.forEach(({ object }) => object.traverse(f)), traverseVisible: (f) => items.forEach(({ object }) => object.traverseVisible(f)) };
  let compiled;
  try { compiled = target.renderer.compileAsync(all, target.camera, target.scene); } catch { compiled = null; }
  Promise.resolve(compiled).catch(() => {}).then(() => { for (const { done } of items) done(); });
  if (items.length > 1 && target?.renderer.properties) eachByItself(items, target.renderer.properties);
}

/** Each of them is ready as soon as its own programs are: a landmark at the start waited for the cars that came with it (2026-12-25). */
const LOOK_MS = 40;
function eachByItself(items, properties) {
  let left = items.map(({ object, done }) => {
    const programs = new Set();
    object.traverse((o) => { for (const m of [o.material].flat()) { const p = m && properties.get(m).currentProgram; if (p) programs.add(p); } });
    return { programs, done };
  });
  const look = () => {
    left = left.filter(({ programs, done }) => {
      for (const p of programs) { if (p.program !== undefined && !p.isReady()) return true; programs.delete(p); }
      done();
      return false;
    });
    if (left.length) setTimeout(look, LOOK_MS);
  };
  look();
}
