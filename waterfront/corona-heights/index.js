// Corona Heights close to: a wild hill (wild-hill/index.js) with its own ground (ground.js), which shows from
// wild-hill's FAR_M on, so the hill is dry from the streets round it. `?coronaHeights=0` turns it off.
import data from './hill.json' with { type: 'json' };
import * as rules from './plan.mjs';
import { createWildHill } from '../wild-hill/index.js';
import { readPicture } from '../wild-hill/picture.js';
import { coronaGround } from './ground.js';

const PICTURE = new URL('./ground.png', import.meta.url).href;

export function createCoronaHeights(scene, ground, { renderer, ...options } = {}) {
  return createWildHill(scene, ground, {
    name: 'Corona Heights', id: 'corona-heights', off: 'coronaHeights', outline: rules.OUTLINE, bounds: rules.BOUNDS, trails: rules.TRAILS, rocks: data.rocks, rules,
    mask: () => readPicture(PICTURE).then((image) => rules.maskReader(image.data, image.width)),
    bushes: async () => data.scrub,
    *first(root, at, wait) {
      const picture = Object.assign(new Image(), { src: PICTURE });
      yield* wait(picture.decode());
      root.add(coronaGround(picture, at, renderer));
    },
  }, options);
}
