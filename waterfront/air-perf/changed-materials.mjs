// A material that changes during a drive (air-perf, 2026-12-25).
//
// `material.needsUpdate = true` on something in view (its pictures arrive, a landmark gets its own light) makes three.js build
// the new program inside the next draw, and the page stops for it: the de Young's copper and glass took 0.4 s on his Mac.
// Here the old program goes on drawing while the new one is made beside the frame. Then the material changes over, a few a
// frame as first-draw-pace.mjs allows. The change comes some frames late; nothing blinks and nothing is left out.
//
// Works on three's own record of a material (renderer.properties): `currentProgram`, `uniformsList`, the state of the lights,
// and `__version`, the material.version that the program was made for.

import { twoPasses } from './two-sides.mjs';

/** Materials that get their new program in one frame. */
export const CHANGES_A_FRAME = 2;
/** A change does not wait for longer than this: then a draw makes it, whatever it costs, one a frame. */
export const CHANGE_WAIT_MS = 4000;

// (three.js draws the back and then the front of a see-through material and sets needsUpdate for each: not a change to wait for)

/** props(material): three's record; compile(object, material): makes the program for the material as it is now; the rest as in mirror-first-draws.mjs. */
export function createChanges({ props, compile, ready, may, first, isDrawn, now = () => performance.now(), waitMs = CHANGE_WAIT_MS }) {
  // Keep a material alive only until it has been compiled. It may leave the
  // scene before the next draw that would adopt its new program.
  const open = new WeakMap();
  const queue = new Set();
  const stats = { changed: 0, late: 0 };
  let forced = 0;
  const over = (it) => now() - it.since >= waitMs && forced++ === 0;
  return {
    stats,
    /** Before a draw of a material that has a program. */
    before(object, material) {
      if (twoPasses(material)) return;
      const p = props(material);
      let it = open.get(material);
      if (p.__version !== undefined && p.__version !== material.version && p.currentProgram) {
        if (it && over(it)) { open.delete(material); stats.late++; return; } // (three makes it in this draw)
        open.set(material, it = { object, since: it?.since ?? now(), program: null });
        queue.add(material);
        p.__version = material.version; // (three goes on with the old program)
      }
      if (!it) return;
      if (it.program && p.currentProgram === it.program) { open.delete(material); return; }
      if (it.program && (isDrawn(it.program) || (ready(it.program) && may()))) {
        if (!isDrawn(it.program)) first(it.program);
        Object.assign(p, it.record, { currentProgram: it.program, uniformsList: null });
        open.delete(material); stats.changed++;
      } else if (over(it)) { open.delete(material); p.__version = -1; stats.late++; }
    },
    /** Once a frame, outside every pass. */
    frame() {
      forced = 0;
      let left = CHANGES_A_FRAME;
      for (const material of queue) {
        if (left-- === 0) break;
        queue.delete(material);
        const it = open.get(material);
        if (!it) continue;
        // (making the new program writes the whole record, the state of the lights too. With that left in place the next draw
        // sees "other lights", asks for a program for the material as it is now, and takes the new one before it is ready)
        const p = props(material), old = p.currentProgram, record = { ...p };
        const made = old && [it.object.material].flat().includes(material) ? compile(it.object, material) : null;
        if (!made || made === old) { open.delete(material); if (!made) p.__version = -1; continue; }
        it.object = null; it.program = made; it.record = { ...p }; Object.assign(p, record);
      }
    },
  };
}
