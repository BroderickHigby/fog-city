// Draws the trees of hill-trees.mjs with Golden Gate Park's models, and tells planting.js where to leave
// its simple shapes out. Nothing loads until the camera first comes near the hill.
import { createForest } from '../golden-gate-park/groves.js';
import { hillTrees, hasHillTrees, HILL_EYE, CLEAR_M, EDGE_M } from './hill-trees.mjs';

const CENTER = [-5217, 4481], HALF = [943, 844], START_M = 900;
// The hill's woods are dense (400 trees within 150 m): the light model stops sooner than in the park.
const LIGHT_M = 95;

export function createHillTrees(scene, ground) {
  if (!hasHillTrees()) return { update() {}, info: () => ({ trees: 0 }) };
  let forest = null, asked = false;
  return {
    update(eye) {
      const out = Math.hypot(Math.max(0, Math.abs(eye.x - CENTER[0]) - HALF[0]), Math.max(0, Math.abs(eye.z - CENTER[1]) - HALF[1]));
      if (!asked && out < START_M) {
        asked = true;
        import('./sutro-forest-data.mjs').then((m) => {
          forest = createForest(scene, ground, hillTrees(m.default), { name: 'Hill', center: CENTER, half: HALF, edge: EDGE_M, near: LIGHT_M });
        }).catch((error) => { asked = false; console.warn('[hill trees]', error); });
      }
      forest?.update(eye);
      HILL_EYE.value.set(eye.x, eye.y, eye.z, forest?.info().bucketedModels ? CLEAR_M : 0);
    },
    info: () => forest?.info() ?? { trees: 0 },
  };
}
