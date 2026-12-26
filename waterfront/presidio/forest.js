// The forest of the Presidio: eucalyptus, cypress and pine on the ridges and slopes above Crissy Field and up to
// the bridge (forest.json, baked by make-forest.mjs), drawn with Golden Gate Park's tree models and cards.
import { createForest } from '../golden-gate-park/groves.js';
import { forestTrees, hasForest } from './forest.mjs';

export function createPresidioForest(scene, ground) {
  if (!hasForest()) return { group: null, update() {}, info: () => ({ trees: 0 }) };
  return createForest(scene, ground, forestTrees(), { name: 'Presidio', center: [-6120, -300], half: [1600, 1250], edge: 4500 });
}
