// The wharf, Pier 35 to the Hyde Street Pier, as one far district (load time, 2026-12-29).
//
// main.js built these 22 places one after another before the first frame of every start: 0.3 s of the page's own work.
// Nine of the ten starts stand more than a mile and a half away from them. Now air-perf/start-queue.js builds the
// wharf: at once for a start within its NEAR_M, else in steps of a few milliseconds after the loading photo has gone,
// long before a drive or a jump gets there (LATE_SITES.wharf). Each place stays in its own folder.
//   startQueue.later('wharf', LATE_SITES.wharf, (m) => m.wharfSteps(scene, { ... }), r => { wharf = r; }, hide its replacedBuildings);
//     knocks: what a car can push away (knockables/); floor(x, z): the paving's height where it stands above the ground
//   things in the way of cars and feet:  ...(wharf?.nearby(point) ?? []), ...(wharf?.shopDoors.nearby(point) ?? [])
//   each frame:                          wharf?.update(camera, night, seconds)
// What tires and feet stand on there does not wait for it: fishermans-wharf/sites.mjs wharfHeight, pier39/site.js
// platformTop, pier39/shop-entrance.mjs shopFloor, hyde-pier/clubs-site.mjs clubFootHeight, pier45/museum.js.
import { fishermansWharfSteps } from '../fishermans-wharf/index.js';
import { addPier35Shed } from '../fishermans-wharf/pier35-shed.js';
import { addFerryArch } from '../fishermans-wharf/ferry-arch.js';
import { addBerths } from '../pier39/berths.js';
import { pier39Steps } from '../pier39/site.js';
import { attachPier39Night } from '../pier39-night/index.js';
import { addPier41Buildings } from '../pier41/buildings.js';
import { addPier41Landings } from '../pier41/landings.js';
import { addPier41Plaza } from '../pier41/plaza.js';
import { addPier41Vessels } from '../pier41/vessels.js';
import { addPier45Museum } from '../pier45/museum.js';
import { addPier45Plaza } from '../pier45/plaza.js';
import { pier45ShedsSteps } from '../pier45/sheds.js';
import { addFranciscan } from '../pier45/franciscan.js';
import { addWharfBakery } from '../pier45/bakery.js';
import { addBakeryCourt } from '../pier45/bakery-court.js';
import { addWharfWheels } from '../pier45/wharf-wheels.js';
import { addSkyStarBoarding } from '../pier45/skystar-boarding.js';
import { littleEmbarcaderoSteps } from '../pier45/little-embarcadero.js';
import { turnaroundSteps } from '../hyde-pier/turnaround.js';
import { addHydePier } from '../hyde-pier/pier.js';
import { haslettWarehouseSteps } from '../hyde-pier/visitor.js';
import { addHydeClubs } from '../hyde-pier/clubs.js';
import { wharfWestSteps } from '../wharf-west/index.js';
import { runSteps } from '../air-perf/steps.mjs';

export const createWharf = (...given) => runSteps(wharfSteps(...given));

/** A generator (air-perf/steps.mjs): a place or a part of one each step. */
export function* wharfSteps(scene, { world, ground, waterY, groundCover, assetRoot, knocks = null, floor = null }) {
  yield* fishermansWharfSteps(scene);
  yield;
  const pier35 = addPier35Shed(scene, world);
  yield;
  const ferryArch = addFerryArch(scene, world);
  yield;
  addBerths(scene, waterY);
  yield;
  addPier41Vessels(scene, waterY);
  yield;
  addPier45Museum(scene, waterY);
  yield;
  addPier45Plaza(scene, ground);
  yield;
  const sheds = yield* pier45ShedsSteps(scene, world);
  yield;
  const franciscan = addFranciscan(scene, world);
  yield;
  const bakery = addWharfBakery(scene, world);
  yield;
  // (the moving cable car line, cable-car/index.js, draws the rails, the turning table and the cars)
  const turnaround = yield* turnaroundSteps(scene, world, { line: true });
  yield;
  const hydePier = addHydePier(scene, world);
  yield;
  const west = yield* wharfWestSteps(scene, world, hydePier);
  yield;
  const warehouse = yield* haslettWarehouseSteps(scene, world);
  yield;
  const rowingClubs = addHydeClubs(scene, world);
  yield;
  const bakeryCourt = addBakeryCourt(scene, world);
  yield;
  const wheels = addWharfWheels(scene, ground);
  yield;
  const skyStar = addSkyStarBoarding(scene, ground);
  yield;
  const promenade = yield* littleEmbarcaderoSteps(scene);
  yield;
  const pier41Plaza = addPier41Plaza(scene, ground);
  yield;
  const pier41Landings = addPier41Landings(scene, world);
  yield;
  const pier41Buildings = addPier41Buildings(scene, world);
  yield;
  const pier39 = yield* pier39Steps(scene, world, ground, groundCover);
  attachPier39Night(scene, { ground, assetRoot });
  // Jefferson Street's stands give way to a car, and its walkers keep game time (page time placed them differently at each load).
  const time = { now: 0 };
  if (knocks) west.street.loosen(knocks);
  Object.assign(west.street.crowd, { clock: () => time.now, floor });
  const solid = [turnaround, hydePier, bakeryCourt, wheels, skyStar, pier41Plaza, promenade];
  const looks = [pier39, pier35, ferryArch, pier41Buildings, franciscan, warehouse, rowingClubs, sheds, promenade, skyStar, pier41Landings];
  return {
    /** The records of the buildings of the city's data that stand here in their own shape. */
    replacedBuildings: [pier39, pier35, ferryArch, pier41Buildings, franciscan, sheds, hydePier, turnaround, warehouse, rowingClubs, bakery].flatMap((part) => part.replacedBuildings),
    /** Posts, benches, rails and stands round `point`, for cars and for feet. */
    nearby: (point) => solid.flatMap((part) => part.nearby(point)),
    /** The doors of the shop at Pier 39's entrance. */
    shopDoors: pier39.shopDoors,
    /** The top of the wheel's boarding platform and its ramps at (x, z), or null. */
    footHeight: skyStar.footHeight,
    setWeather: skyStar.setWeather,
    /** `night`: how far the wheel's lamps are lit, 0 to 1; `seconds`: the game's clock. */
    update(camera, night, seconds) {
      const eye = camera.position;
      time.now = seconds;
      for (const part of looks) part.update(eye);
      wheels.update(eye, night);
      west.update(camera);
    },
  };
}
