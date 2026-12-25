// The parks, forests, hills, planted strips, gardens and paintings away from the Ferry Building, in one file of their own.
//
// Nothing of it can be seen from the first start, so its code (some 140 KB on the line) stays out of the start's script:
// main.js asks for it after the first frame, or at once when the game starts elsewhere (PLACES_FAR_M). Each part still
// builds what is near the viewer only.
import { createGoldenGatePark } from './golden-gate-park/index.js';
import { createPresidioForest } from './presidio/forest.js';
import { createCityParks } from './city-parks/index.js';
import { createPaintedWalls } from './painted-walls/index.js';
import { createSidewalkGardens } from './sidewalk-gardens/index.js';
import { createPlantedMedians } from './planted-medians/index.js';
import { createTwinPeaks } from './twin-peaks/index.js';
import { createCoronaHeights } from './corona-heights/index.js';
import { createOceanBeach } from './ocean-beach/index.js';
import { createLandsEnd } from './lands-end/index.js';
import { createHillTrees } from './golden-gate-set/hill-trees.js';

/**
 * In steps (air-perf/steps.mjs), one for each part. `ground`: height of the land. `medians`, `gardens`: the options of those
 * two, or null to leave them out; `paint` false: no painted walls. The result's update(viewer, eye) runs once a frame:
 * `viewer` for what stands on the streets, `eye` the camera.
 */
export function* cityPlacesSteps(scene, ground, { roads, quality, renderer, clearTreeSite, low = false, addCover, radioRing, medians = null, gardens = null, paint = true } = {}) {
  const onStreets = [], inView = [];
  onStreets.push(createCityParks(scene, ground, { quality, renderer, addCover })); yield;
  if (medians) { onStreets.push(createPlantedMedians(scene, roads, ground, { renderer, low: quality === 'low', ...medians })); yield; }
  if (gardens) { onStreets.push(createSidewalkGardens(scene, roads, gardens)); yield; }
  onStreets.push(createTwinPeaks(scene, ground, { quality, addCover, radioRing })); yield;
  onStreets.push(createCoronaHeights(scene, ground, { quality, renderer, addCover }), createOceanBeach(scene, ground, { quality })); yield;
  inView.push(createGoldenGatePark(scene, ground, renderer, clearTreeSite)); yield;
  inView.push(createPresidioForest(scene, ground)); yield;
  inView.push(createLandsEnd(scene, ground, { low })); yield;
  if (paint) { inView.push(createPaintedWalls(scene)); yield; }
  inView.push(createHillTrees(scene, ground));
  return {
    update(viewer, eye) {
      for (const part of onStreets) part.update(viewer);
      for (const part of inView) part.update(eye);
    },
  };
}
