// The game's tyre height on its whole city, put together as waterfront/main.js puts it (its
// tireHeight, and the `curbs.contact` the car steps on), for the tests that hold the core's to it.
// The page modules among its parts (the south waterfront, China Basin, Pier 39, the west bluff,
// the harbour's grade) are built in Node with no page, as visionos/tools/game-crowd.mjs builds them.
import { meshGroundHeight } from '../../src/sim/world.ts';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';
import { createForecourt } from '../../waterfront/street-fixes/forecourt.mjs';
import { stoneTop } from '../../waterfront/streetcar/riders/index.mjs';
import { createPresidioSite } from '../../waterfront/presidio-frontages/site.mjs';
import { shoreContact } from '../../waterfront/aquatic-park/site.mjs';
import { buildAlignment } from '../../waterfront/streetcar/alignment.mjs';
import { createDrivingSurface } from '../../waterfront/landscape/driving-surface.mjs';
import { pier19ArchFloor } from '../../waterfront/embarcadero/pier-nineteen-gate-site.mjs';
import { pier19Floor } from '../../waterfront/embarcadero/pier-nineteen-south-site.mjs';
import { gableFloor } from '../../waterfront/embarcadero/pier-seventeen-gable-site.mjs';
import { pier17Floor } from '../../waterfront/embarcadero/pier-seventeen-site.mjs';
import { northApronFloor } from '../../waterfront/embarcadero/pier-fifteen-north-site.mjs';
import { gateFloor } from '../../waterfront/embarcadero/pier-fifteen-gate-site.mjs';
import { pierFifteenFloor } from '../../waterfront/embarcadero/pier-fifteen-site.mjs';
import { northFloor } from '../../waterfront/embarcadero/pier-nine-north-site.mjs';
import { pierFloor } from '../../waterfront/harbor-grade/scott-pier.mjs';
import { wharfHeight } from '../../waterfront/fishermans-wharf/sites.mjs';
import { waterLevel } from '../../waterfront/water-crash.mjs';
import { fourthDeckHeight } from '../../waterfront/crossings/fourth-street.mjs';
import { withoutPage } from '../tools/game-crowd.mjs';

/** The game's south waterfront's deck height on the whole city (main.js createSouthWaterfront, as it calls it). Made once a city: it keeps no state. */
const southDecks = new WeakMap();
export function gameSouthDeck(loaded) {
  if (!southDecks.has(loaded)) southDecks.set(loaded, makeSouthDeck(loaded));
  return southDecks.get(loaded);
}
async function makeSouthDeck(loaded) {
  const { world, roads } = loaded;
  const ground = (x, z) => roadGround(world, x, z);
  const sw = await withoutPage(async () => {
    const T = await import('three');
    const { createSouthWaterfront } = await import('../../waterfront/south-waterfront/index.js');
    return createSouthWaterfront(new T.Scene(), { world, ground, roads, waterY: 0, quality: 'high', shadows: true, benchModels: true });
  });
  return (x, z) => sw.deckHeight(x, z);
}

/**
 * main.js's tyre height on the loaded city (world.mjs loadWorld's result). `stream`: the side
 * streets' kerbs (tests/game-side-curbs.mjs gameSideCurbs), streamed by the caller. Returns
 * { tireHeight, contact: main.js `curbs.contact`, parts: each part's own answer, for counting; deckAt and
 * levelAt: main.js's, for the water's edge; decks: each of deckAt's parts' own answer }.
 */
export async function gameTyre(loaded, { stream }) {
  const { world, roads, route, lawns } = loaded;
  const terrainGround = (x, z) => meshGroundHeight(world, x, z);
  const ground = (x, z) => roadGround(world, x, z);
  const { routeCurbs } = waterfrontCurbs(route, roads, world, route);
  const curbTop = stoneTop(routeCurbs.segments);
  const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);
  const presidio = createPresidioSite({ world, roads, routeCurbs });
  const surface = createDrivingSurface(roads, lawns);
  const alignment = buildAlignment(roads, null, terrainGround);
  const built = await withoutPage(async () => {
    const T = await import('three');
    const { createHarborGrade } = await import('../../waterfront/harbor-grade/index.js');
    const { createSouthWaterfront } = await import('../../waterfront/south-waterfront/index.js');
    const { createChinaBasin } = await import('../../waterfront/sights/china-basin.js');
    const { platformTop } = await import('../../waterfront/pier39/site.js');
    const { createWestBluff } = await import('../../waterfront/marine-drive/west-bluff.js');
    const { islandContact } = await import('../../waterfront/streetcar/index.js');
    const scene = new T.Scene();
    return {
      harborGrade: createHarborGrade(scene, { world, roads, routeCurbs, shadows: true, streamed: true }),
      southWaterfront: createSouthWaterfront(scene, { world, ground, roads, waterY: 0, quality: 'high', shadows: true, benchModels: true }),
      chinaBasin: createChinaBasin(scene, ground, 0),
      // (main.js: `const streetcarPlatform = platformTop(ground);`, Pier 39's streetcar stop: the plaza itself comes with the wharf)
      pier39: { platformHeight: platformTop(ground) },
      westBluff: createWestBluff(scene, ground),
      streetcars: { contact: (x, z) => islandContact(alignment, x, z) },
    };
  });
  const { harborGrade, southWaterfront, chinaBasin, pier39, westBluff, streetcars } = built;
  // (main.js, as it stands: the curb view, the wheel's decks, the harbour's grade over them)
  const pavement = { contact: stream.contactWith(routeCurbs.contact) };
  function wheelDeck(x, z) {
    return southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? pier39.platformHeight(x, z);
  }
  const curbs = harborGrade.wrapCurbs({
    ...pavement,
    contact(x, z) {
      const curb = presidio.contact(x, z) || pavement.contact(x, z);
      const deck = wheelDeck(x, z);
      return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);
    },
  });
  const northPierHeight = (x,z) =>
    pier19ArchFloor(x,z,terrainGround) ?? pier19Floor(x,z,terrainGround) ??
    gableFloor(x,z,terrainGround) ?? pier17Floor(x,z,terrainGround) ??
    northApronFloor(x,z,terrainGround) ?? gateFloor(x,z,terrainGround) ??
    pierFifteenFloor(x,z) ?? northFloor(x,z);
  const tireHeight = (x, z) => {
    const apron = forecourt.tireHeight(x, z);
    if (apron != null) return apron;
    const deck=northPierHeight(x,z) ?? westBluff.deckAt(x,z);
    if(deck!=null)return deck-ground(x,z)-CURB_BASE_LIFT;
    const shore = shoreContact(x, z, ground(x, z), CURB_BASE_LIFT);
    return shore === null ? curbs.contact(x, z) || streetcars.contact(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, curbs.contact(x, z)) : shore.h;
  };
  const harbor = harborGrade.wrapCurbs({ contact: () => 0 });
  const parts = {
    apron: (x, z) => forecourt.tireHeight(x, z),
    pierFloor: northPierHeight,
    southDeck: (x, z) => southWaterfront.deckHeight(x, z),
    pier39: (x, z) => pier39.platformHeight(x, z),
    china: (x, z) => chinaBasin.deckHeight(x, z),
    bluff: (x, z) => westBluff.deckAt(x, z) ?? null,
    shore: (x, z) => shoreContact(x, z, ground(x, z), CURB_BASE_LIFT),
    presidio: (x, z) => presidio.contact(x, z) || null,
    harbor: (x, z) => harbor.contact(x, z) || null,
  };
  // (main.js deckAt and levelAt: the decks over the water, and where the cab's nose meets it)
  function deckAt(x,z) {
    return northPierHeight(x,z) ?? pierFloor(x,z) ?? westBluff.deckAt(x,z) ?? southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z)
      ?? pier39.platformHeight(x,z) ?? wharfHeight(x,z) ?? harborGrade.model.deckAt(x,z) ?? fourthDeckHeight(x,z); // (main.js: streetcarPlatform, the same platformTop)
  }
  const levelAt=(x,z)=>waterLevel(world,x,z,deckAt);
  const decks = {
    pierFloor: northPierHeight, scott: (x, z) => pierFloor(x, z), bluff: (x, z) => westBluff.deckAt(x, z) ?? null,
    southDeck: (x, z) => southWaterfront.deckHeight(x, z), china: (x, z) => chinaBasin.deckHeight(x, z),
    pier39: (x, z) => pier39.platformHeight(x, z), wharf: (x, z) => wharfHeight(x, z), harbor: (x, z) => harborGrade.model.deckAt(x, z) ?? null,
    fourth: (x, z) => fourthDeckHeight(x, z) ?? null,
  };
  return { tireHeight, contact: (x, z) => curbs.contact(x, z), parts, deckAt, levelAt, decks };
}
