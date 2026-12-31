// The public art beside the opening course as the web game makes it: main.js's
// `createPublicArt(scene,{world,quality,shadows,loopGround:sculptureGround})` run in Node on the
// whole city as it stands (waterfront/public-art/index.js: the Promenade Ribbon down the bay-side
// promenade, Coralee at Pier ½ and Got Framed at Pier 7; its loop gallery, loop-gallery.js: the
// city's Big Art Loop works), with main.js's sculptureGround under the gallery's works (the south
// waterfront's decks, China Basin's banks, then roadGround), each made with its page as main.js
// makes it. The full art, as the drive draws it (not the low one).
// (main.js now makes it in two: `publicArt`, the loop gallery alone (`include: []`), and
// `herbCaenArt`, the installations, built later (startQueue.later). Each item's level goes by its
// own distance, and main.js asks the gallery first and the installations after, as one art does:
// so one art with both is the game's two.)
import { readFileSync } from 'node:fs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { followed, withoutPage } from './game-crowd.mjs';

const root = new URL('../../', import.meta.url);
export const PUBLIC_ART_FILE = 'waterfront/public-art/index.js';
export const LOOP_GALLERY_FILE = 'waterfront/public-art/loop-gallery.js';
export const publicArtText = () => readFileSync(new URL(PUBLIC_ART_FILE, root), 'utf8');
export const loopGalleryText = () => readFileSync(new URL(LOOP_GALLERY_FILE, root), 'utf8');

/** main.js's lines that make the art, its ground, and ask it what the cab meets and which models to show. */
export const PUBLIC_ART_MAIN_LINES = Object.freeze([
  'const ground = (x, z) => roadGround(world, x, z);',
  "const quality = low ? 'low' : 'high';",
  'const southWaterfront = await pieces(southWaterfrontSteps(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows: !low, benchModels: true }));',
  'const chinaBasin = createChinaBasin(scene, ground, sky.waterY);',
  "startQueue.later('herb-caen-art', LATE_SITES.herbCaen, () => publicArtSteps(scene, { world, quality, shadows: !low }), r => { herbCaenArt = r; }, r => r.setWeather(WEATHER_CHOICES[weather].lamps));",
  'const sculptureGround = (x,z) => southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z) ?? ground(x,z);',
  "const publicArt = createPublicArt(scene,{world,quality,shadows:!low,include:[],loopGround:sculptureGround});",
  '...publicArt.nearby(point), ...(herbCaenArt?.nearby(point) ?? []), ...parked.nearby(point), ...traffic.nearby(point), ...streetcars.nearby(point)',
  'for (const works of [publicArt, herbCaenArt]) works?.setWeather(lamps);',
  'publicArt.update(camera.position,seconds); herbCaenArt?.update(camera.position,seconds);',
]);

/**
 * { art, scene, budget, ground }: the game's art (createPublicArt's handle) on the loaded city
 * (world.mjs loadWorld's result), in a scene of its own. `decks` false leaves the south
 * waterfront and China Basin out: the gallery's works then stand on roadGround (what the cab
 * meets of the art and which models the game shows do not depend on where they stand).
 */
export async function gamePublicArt(loaded, { decks = true } = {}) {
  followed('waterfront/main.js', PUBLIC_ART_MAIN_LINES);
  const { world, roads } = loaded;
  const ground = (x, z) => roadGround(world, x, z);
  return withoutPage(async () => {
    const T = await import('three');
    const { createPublicArt, BUDGET } = await import('../../waterfront/public-art/index.js');
    let sculptureGround = ground;
    if (decks) {
      const { createSouthWaterfront } = await import('../../waterfront/south-waterfront/index.js');
      const { createChinaBasin } = await import('../../waterfront/sights/china-basin.js');
      // (main.js; sky.waterY is 0 as the game loads)
      const southWaterfront = createSouthWaterfront(new T.Scene(), { world, ground, roads, waterY: 0, quality: 'high', shadows: true, benchModels: true });
      const chinaBasin = createChinaBasin(new T.Scene(), ground, 0);
      sculptureGround = (x, z) => southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? ground(x, z);
    }
    const scene = new T.Scene();
    const art = createPublicArt(scene, { world, quality: 'high', shadows: true, loopGround: sculptureGround });
    return { art, scene, budget: BUDGET.high, ground: sculptureGround };
  });
}
