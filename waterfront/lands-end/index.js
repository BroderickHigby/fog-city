// Draws the woods of Lands End and Lincoln Park (plan.mjs) with Golden Gate Park's tree models, and the scrub under
// them with its bushes. Nothing is made until the camera first comes near. `?landsEnd=0` leaves the hills bare.
import { createForest } from '../golden-gate-park/groves.js';
import { createUndergrowth } from '../golden-gate-park/undergrowth.js';
import { hasLandsEnd, landsEndTrees } from './forest.mjs';
import { CENTER, HALF, SCRUB_FRAME } from './plan.mjs';

const START_M = 2600, EDGE_M = 2600, LIGHT_M = 110, SCRUB_URL = new URL('./scrub.bin', import.meta.url).href;

export function createLandsEnd(scene, ground, { low = false } = {}) {
  if (!hasLandsEnd()) return { update() {}, info: () => ({ trees: 0 }) };
  const scrub = createUndergrowth(scene, ground, { low, frame: SCRUB_FRAME, file: SCRUB_URL, name: 'Lands End' });
  let forest = null;
  return {
    update(eye) {
      const out = Math.hypot(Math.max(0, Math.abs(eye.x - CENTER[0]) - HALF[0]), Math.max(0, Math.abs(eye.z - CENTER[1]) - HALF[1]));
      if (!forest && out < START_M) forest = createForest(scene, ground, landsEndTrees(), { name: 'Lands End', center: CENTER, half: HALF, edge: EDGE_M, near: LIGHT_M });
      forest?.update(eye); scrub.update(eye);
    },
    info: () => ({ ...(forest?.info() ?? { trees: 0 }), scrub: scrub.info() }),
  };
}
