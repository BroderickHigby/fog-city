// The game's Marina harbour grade as main.js makes it (waterfront/harbor-grade/index.js
// createHarborGrade), on the game's loaded city, built in Node with no page. visionos/tools/export-slice.mjs
// checks the core's (visionos/core/harbor.mjs) against it along the drive's ways, and the tests hold
// the core's tyres and obstacles to main.js's with it.
import { followed, withoutPage } from './game-crowd.mjs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';

/** The lines of waterfront/main.js that gameHarbor and the core follow (white space aside). */
export const HARBOR_MAIN_LINES = [
  'const harborGrade = createHarborGrade(scene, { world, roads, routeCurbs, shadows: !low, streamed: true });',
  'const curbs = harborGrade.wrapCurbs({',
  'const street = harborGrade.wrapRoadside(createRoadside(scene, route, world, curbs, roads, streetJson, knocks, standing, (x, z) => junctionTop(x, z) !== null));',
  '?? pier39.platformHeight(x,z) ?? wharfHeight(x,z) ?? harborGrade.model.deckAt(x,z) ?? fourthDeckHeight(x,z);',
];

/** The game's own harbour grade on its loaded city (world.mjs loadWorld's result), made once a city. */
const made = new WeakMap();
export function gameHarbor(loaded) {
  if (!made.has(loaded)) made.set(loaded, makeHarbor(loaded));
  return made.get(loaded);
}
async function makeHarbor(loaded) {
  followed('waterfront/main.js', HARBOR_MAIN_LINES);
  const { world, roads, route } = loaded;
  const { routeCurbs } = waterfrontCurbs(route, roads, world, route);
  return withoutPage(async () => {
    const T = await import('three');
    const { createHarborGrade } = await import('../../waterfront/harbor-grade/index.js');
    return createHarborGrade(new T.Scene(), { world, roads, routeCurbs, shadows: true, streamed: true });
  });
}
