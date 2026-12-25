// New programs of the water and road mirrors, a few a frame (air-perf, 2026-12-25).
//
// A mirror draws the city into a picture of its own, in linear light and with no tone curve. three.js takes another program
// for that than for the screen, and builds it at the first draw into the mirror. The shader gate knew the material's program
// for the screen and let the draw through: at the Marina harbor nine came in one frame (his Mac, 1.4 s). Here an object that
// a mirror has not drawn yet stays out of the mirror until its program is made beside the frame, and then the first draws
// come as first-draw-pace.mjs allows. The reflection of a pier comes some frames late; the pier itself does not wait.
import { casterKind } from './shadow-first-draws.mjs';

/** Objects that get their mirror program in one frame. */
export const MIRROR_COMPILES = 2;
/** An object is not left out of the mirror for longer than this. Of those over the limit, one is drawn in a frame. */
export const MIRROR_WAIT_MS = 4000;

/**
 * compile(object, target) makes the program for that render target and returns it, undefined when the object has none for the
 * screen yet (it is asked again), or null when it cannot; ready(program) asks if it is linked; may() asks the pace for one first
 * draw; first(program) runs before that draw; isDrawn(program): the gate's own list.
 */
export function createMirrorGate({ compile, ready, may, first, isDrawn, now = () => performance.now(), waitMs = MIRROR_WAIT_MS }) {
  const known = new WeakMap(); // material -> Map(kind of object -> { version, program, since, done })
  const queue = new Map(); // entry -> { object, target }
  const stats = { made: 0, held: 0 };
  let forced = 0;
  const entryOf = (object, material) => {
    let kinds = known.get(material);
    if (!kinds) known.set(material, kinds = new Map());
    const kind = casterKind(object, material);
    let entry = kinds.get(kind);
    if (!entry || entry.version !== material.version) kinds.set(kind, entry = { version: material.version, program: null, since: now(), done: false });
    return entry;
  };
  return {
    stats,
    /** Drawn into a mirror outside a drive: nothing is left to wait for. */
    drew(object, material) { entryOf(object, material).done = true; },
    /** May this object be drawn into the mirror `target` now? */
    lets(object, material, target) {
      const entry = entryOf(object, material);
      if (entry.done) return true;
      if (now() - entry.since < waitMs) {
        if (!entry.program) { queue.set(entry, { object, target }); stats.held++; return false; }
        if (!isDrawn(entry.program) && (!ready(entry.program) || !may())) { stats.held++; return false; }
      }
      else if (forced++ > 0) { stats.held++; return false; }
      if (entry.program && !isDrawn(entry.program)) { first(entry.program); stats.made++; }
      return entry.done = true;
    },
    /** Once a frame, outside every pass. */
    frame() {
      forced = 0;
      let left = MIRROR_COMPILES;
      for (const [entry, { object, target }] of queue) {
        if (left-- === 0) break;
        queue.delete(entry);
        const program = compile(object, target);
        if (program) entry.program = program;
        else if (program === null) entry.done = true; // (nothing to wait for: its first draw makes it)
      }
    },
  };
}
