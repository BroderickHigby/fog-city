// The map of the city as a start gets it (../world.mjs loadWorld): from the street packs and records that the page's first script asks for
// (build.mjs), the near streets first or the whole city at once.
// The game begins with it (main.js). On a computer the first page may have begun before "Play Online" (./early-city.mjs). Both come through
// here, so it is one way with one result.
import { deferStartAllowed } from '../air-perf/start-queue.js';
import { startPick } from '../menu-starts/index.js';
import { openingWanted } from '../sticky/opening-course.mjs';
import { OPENING_STARTS } from '../sticky/opening-starts.mjs';
import { loadWorld } from '../world.mjs';
import { askWhile } from './stands-still.mjs';
import { markLoad } from './timings.js';

/**
 * Do the near streets come first (./start-area.mjs)? The rest of the city then comes after the first frame. The starts outside the north shore
 * read the streets of their own race beside them (./start-streets.mjs, extras.near). Without those they wait for the whole city.
 * Not on a phone or tablet for now (2026-12-23): there the upgrade to the whole city raised the page's memory peak by about 0.4 GB over a
 * whole-city start (heap 1.0 GB against 0.67 GB, measured as an iPhone in Chromium), and an iPhone stops a page at 2 GB. `?startArea=1` asks
 * for it there all the same.
 */
export function nearFirst(extras, params) {
  const handheld = Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches) && params.get('startArea') !== '1';
  return Boolean(extras?.rest) && startPick?.opening !== false && (Boolean(extras.near) || !OPENING_STARTS[startPick?.race]?.ownStreets) && openingWanted(params) &&
    deferStartAllowed(params) && params.get('startArea') !== '0' && !handheld;
}

/** Asked for once, at the 'city' mark where the near streets come first and at once otherwise; asked again after a failure. */
const later = (load, name) => {
  let asked = null;
  return (priority) => asked ??= (() => {
    const request = Promise.resolve(load(priority));
    askWhile(request);
    request.then(bytes => { markLoad(bytes ? name + '-in' : name + '-failed'); if (!bytes && asked === request) asked = null; },
      () => { if (asked === request) asked = null; });
    return request;
  })();
};

/**
 * loadWorld's promise. openingPack, extras: what the page's first script gave (window.__fcOpeningPack, __fcOpeningExtras()). params: the
 * address as the game has it, with its level (quality.js gameParams).
 * run(steps): how the rest of the city is made ready while the game runs. pace(steps): how this map is (at once, if not given).
 */
export const openWorld = ({ openingPack = null, extras = null, params, run, pace }) => loadWorld(fetch, openingPack, extras?.tables, extras?.rest ? {
  near: extras.near, nearTables: extras.nearTables, rest: later(extras.rest, 'rest'), restTables: extras.restTables ? later(extras.restTables, 'rest-tables') : () => null, now: !nearFirst(extras, params), run,
} : null, pace, params, extras?.grades);

/** Are the nine tiles round this place there? Then the last streets are more than 500 m away. has(ix, iz): which tiles are (../world.mjs startArea). */
const streetsRound = ({ x, z }, has) => {
  const ix = Math.floor(x / 500), iz = Math.floor(z / 500);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (!has(ix + dx, iz + dz)) return false;
  return true;
};
/** So far from where it began a drive has left its start (m): two starts of the north shore stand within 500 m of streets that are not there. */
const AWAY_M = 250;
/**
 * When does the rest of the city take its turn, at a start that has only its near streets? Made with the first frame; main.js asks once a frame until it is
 * so. Its arithmetic and its files would take the time of what the photo waits for: so it comes when the near streets are built, and behind a photo
 * when that has gone and the way of the first half minute is ready. Sooner when somebody needs it: a race was picked where the city is not there yet,
 * or the player (`at`: the camera's own place) has left the start and comes near the last streets that are. `by`: in any case then.
 */
export function createRestTurn({ by, at, has = () => true }) {
  const { x, z } = at;
  return ({ now, picked, photo, built, ahead }) => now > by || picked ||
    (!photo && ((built && !ahead) || (Math.hypot(at.x - x, at.z - z) > AWAY_M && !streetsRound(at, has))));
}
