// The landmarks that a start shows (2026-12-25).
//
// The poster in front of the game waits until no landmark in view is missing (../menu-starts/curtain.mjs). A few of them stand
// far away, and their files came after everything near by; some of those files are large (City Hall 3 MB, the garage at
// Pier 39 6 MB: 4 s on a 12 Mbit/s line). So at each start, and after a jump:
//   - the ones that the first camera sees (landmark-sight.mjs) are fetched with the near street;
//   - a landmark with a light version (landmarks.js LIGHT_LANDMARKS) shows that until its full model is in and can be drawn.
//     Before, the plain hull of its old building stood there.
import { usedAt } from '../load-time/used-at.mjs';
import { LIGHT_LANDMARKS } from './landmarks.js';

/** It is still the same view within this many meters, this turn (a cosine) and this part of its width and height: what counts here is far away. */
const SAME_M = 2, SAME_TURN = .999, SAME_SHAPE = .02;

/**
 * `sites`: every landmark (splitLandmarks). `inView(camera, sites)`: those that the camera sees. `load(file)`: a promise of a
 * model. `stand(entry, model, drawn)`: puts a light model in its place and calls `drawn` once it is really drawn;
 * `drop(model)` takes it away.
 */
export function createFirstLandmarks({ sites, inView, load, stand, drop }) {
  const wanted = new Set(), there = new Set(), light = new Map(), ids = new Set(sites.map(({ entry }) => entry.id));
  let from = null, shape = null;
  const sameShape = (p) => [0, 5].every((i) => Math.abs(p[i] - shape[i]) <= SAME_SHAPE * Math.abs(shape[i]));
  const same = (e, p) => from !== null && Math.hypot(e[12] - from[12], e[13] - from[13], e[14] - from[14]) < SAME_M
    && e[8] * from[8] + e[9] * from[9] + e[10] * from[10] > SAME_TURN && sameShape(p);
  return {
    /**
     * The camera at the place of a start. Returns the landmarks that it sees; none when it stands where it stood at the last call.
     * A phone that is turned has another view from the same place, and so has a window that gets smaller: what left the
     * picture is not drawn there, so it would never be ready (../air-perf/look-around.js whenDrawn), and the start would wait for ever.
     */
    look(camera) {
      if (!inView || !camera || same(camera.matrixWorld.elements, camera.projectionMatrix.elements)) return [];
      from = [...camera.matrixWorld.elements]; shape = [...camera.projectionMatrix.elements];
      wanted.clear();
      const seen = inView(camera, sites);
      for (const { entry } of seen) {
        wanted.add(entry.id);
        usedAt([LIGHT_LANDMARKS[entry.id] ?? entry.model], 0); // (used right here: the gate takes it with the near street)
      }
      return seen;
    },
    /** This landmark is about to be asked for: its light version comes first. */
    light(entry) {
      const file = LIGHT_LANDMARKS[entry.id];
      if (!file || light.has(entry.id) || there.has(entry.id)) return;
      const it = { model: null, over: false };
      light.set(entry.id, it);
      load(file).then((model) => {
        if (it.over) { drop(model); return; } // (the full one was quicker)
        it.model = model;
        stand(entry, model, () => { there.add(entry.id); });
      }).catch((error) => { console.warn(`[city] light ${entry.id}`, error); });
    },
    /** The full model is drawn, or there is none to be had. */
    done(id) {
      there.add(id);
      const it = light.get(id);
      if (!it || it.over) return;
      it.over = true;
      if (it.model) drop(it.model);
      it.model = null;
    },
    /** Does something good stand there: the full model or the light one? */
    has: (id) => there.has(id),
    /** Does the start show this landmark? undefined: nobody knows (it is none of the list, or there is no way to tell). */
    shows: (id) => (inView && ids.has(id) ? wanted.has(id) : undefined),
    /** Is a landmark of the first view still missing? */
    get missing() { for (const id of wanted) if (!there.has(id)) return true; return false; },
    /** Which ones (for runs and tests). */
    get late() { return [...wanted].filter((id) => !there.has(id)); },
    /** For tests: the ones that the start waits for. */
    get wanted() { return [...wanted]; },
  };
}
