// The solid pieces of the city's own places along the drive as the web game makes them: main.js's
// nearbyObjects asks each place what a car meets near a point (`...westBluff.nearby(point),
// ...lagoonWalk.nearby(point), ...turnaround.nearby(point), ...hydePier.nearby(point),
// ...bakeryCourt.nearby(point), ...wharfWheels.nearby(point), ...skyStarBoarding.nearby(point),
// ...pier41Plaza.nearby(point), ...littleEmbarcadero.nearby(point)`): West Bluff's warming hut and
// shore on the Fort Point ride, Fisherman's Wharf's inner lagoon guardrails, the Hyde and Beach
// turnaround's fences, posts and park sign, Hyde Street Pier's landing, the bakery court's tables,
// the wharf's sign post, the SkyStar wheel's boarding queue, Pier 41's plaza benches and Little
// Embarcadero's slats and planters. Each is built here in Node as main.js builds it, on the whole
// city, with its page drawing nothing (game-crowd.mjs withoutPage).
//
// Each keeps the circles its nearby hands out inside its own closure. So that the drive core can
// hand out the same lists (core/place-contacts.mjs, which mirrors each nearby word for word under
// the drift guard), the place's module is loaded through a Node module hook that adds one key to the
// object its maker returns, `__contacts`, naming those lists (PLACE_HOOKS: the game's own return
// line and the same line with the key; the hook throws unless the line is there once, word for
// word). Nothing else of the game's text changes, and the files on disk are not touched.
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { followed, withoutPage } from './game-crowd.mjs';

const root = new URL('../../', import.meta.url);

/**
 * main.js's lines that make the places and ask them what a car meets, in its order. Since Dec 30 the game
 * builds West Bluff and the wharf in steps behind the start menu, as far parts (air-perf/start-queue.js
 * LATE_SITES): the wharf's places are made, in the old order, by wharf/index.js (PLACES_WHARF_LINES).
 */
export const PLACES_MAIN_LINES = Object.freeze([
  'const ground = (x, z) => roadGround(world, x, z);',
  'const lagoonWalk = addLagoonWalk(scene,(x,z) => curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? ground(x,z));',
  "startQueue.later('wharf', LATE_SITES.wharf, (m) => m.wharfSteps(scene, { world, ground, waterY: sky.waterY, groundCover, assetRoot: CITY_ASSET_ROOT, knocks, floor: sidewalk }), r => { wharf = r; },",
  "startQueue.later('west-bluff', LATE_SITES.bluff, (m) => m.westBluffSteps(scene, ground), r => { westBluff = r; });",
  '...(westBluff?.nearby(point) ?? []), ...lagoonWalk.nearby(point), ...(wharf?.nearby(point) ?? []), ...street.nearby(point),',
]);
/** wharf/index.js's lines that make the wharf's places on main.js's ground and ask them, in its order. */
export const PLACES_WHARF_LINES = Object.freeze([
  'export function* wharfSteps(scene, { world, ground, waterY, groundCover, assetRoot, knocks = null, floor = null }) {',
  'const turnaround = yield* turnaroundSteps(scene, world, { line: true });',
  'const hydePier = addHydePier(scene, world);',
  'const bakeryCourt = addBakeryCourt(scene, world);',
  'const wheels = addWharfWheels(scene, ground);',
  'const skyStar = addSkyStarBoarding(scene, ground);',
  'const promenade = yield* littleEmbarcaderoSteps(scene);',
  'const pier41Plaza = addPier41Plaza(scene, ground);',
  'const solid = [turnaround, hydePier, bakeryCourt, wheels, skyStar, pier41Plaza, promenade];',
  'nearby: (point) => solid.flatMap((part) => part.nearby(point)),',
]);

/** The places in main.js nearbyObjects' order: each one's file and the return line the hook widens. */
export const PLACE_HOOKS = Object.freeze({
  westBluff: {
    file: 'waterfront/marine-drive/west-bluff.js',
    from: 'return {group,deckAt,nearby,update,tick:shop.step,shopInfo:shop.info};',
    to: 'return {__contacts:{obstacles,shop,hutFloor:hut.floor,deckY,floors:floors.triangles??[]},group,deckAt,nearby,update,tick:shop.step,shopInfo:shop.info};',
    // (and each floor triangle as supportTri holds it, kept on its grid: deckAt's last word)
    also: [{ from: 'const xs=[ax,b[0],c[0]],zs=[az,b[2],c[2]];', to: '(floors.triangles??=[]).push([a,b,c]);const xs=[ax,b[0],c[0]],zs=[az,b[2],c[2]];' }],
  },
  lagoonWalk: {
    file: 'waterfront/fishermans-wharf/lagoon-walk.js',
    from: 'return {mesh,people,tick,nearby};',
    to: 'return {__contacts:{envelope,routes,LANE},mesh,people,tick,nearby};',
  },
  turnaround: {
    file: 'waterfront/hyde-pier/turnaround.js',
    from: 'return {group,nearby,riders:waiting,replacedBuildings:world.tiles.flatMap(t=>t.turnaroundSources??[])};',
    to: 'return {__contacts:{fixed,fence,entrance},group,nearby,riders:waiting,replacedBuildings:world.tiles.flatMap(t=>t.turnaroundSources??[])};',
  },
  hydePier: {
    file: 'waterfront/hyde-pier/pier.js',
    from: 'return {group,nearby,replacedBuildings:world.tiles.flatMap(t=>t.hydePierSources??housesIn(t,ids))};',
    to: 'return {__contacts:{obstacles,barriers},group,nearby,replacedBuildings:world.tiles.flatMap(t=>t.hydePierSources??housesIn(t,ids))};',
  },
  bakeryCourt: {
    file: 'waterfront/pier45/bakery-court.js',
    // (since Dec 30 the court's stall cars are bakeryParkedCars(world), which main.js parks before the court is built: export-slice.mjs)
    from: 'return {group,nearby};',
    to: 'return {__contacts:{fixed},group,nearby};',
  },
  wharfWheels: {
    file: 'waterfront/pier45/wharf-wheels.js',
    from: 'return {sign,wheel,update(eye,night=0){',
    to: 'return {__contacts:{signPost,SIGN},sign,wheel,update(eye,night=0){',
  },
  skyStarBoarding: {
    file: 'waterfront/pier45/skystar-boarding.js',
    from: 'return {group,footHeight,',
    to: 'return {__contacts:{circles,WHEEL},group,footHeight,',
  },
  pier41Plaza: {
    file: 'waterfront/pier41/plaza.js',
    from: 'return {nearby(point){',
    to: 'return {__contacts:{obstacles},nearby(point){',
  },
  littleEmbarcadero: {
    file: 'waterfront/pier45/little-embarcadero.js',
    from: 'return {group,update(eye){slats.visible=',
    to: 'return {__contacts:{obstacles},group,update(eye){slats.visible=',
  },
});

export const PLACE_NAMES = Object.freeze(Object.keys(PLACE_HOOKS));

// (the hook: on loading one of the places' files, its return line widened once; any other file as it is)
const HOOK = `
let edits = new Map();
export async function initialize(data) { edits = new Map(data.map((e) => [e.url, e])); }
export async function load(url, context, nextLoad) {
  const loaded = await nextLoad(url, context);
  const edit = edits.get(url);
  if (!edit) return loaded;
  const text = String(loaded.source);
  let source = text;
  for (const { from, to } of [edit, ...(edit.also ?? [])]) {
    if (source.split(from).length !== 2) throw Error('game-places.mjs: ' + url + ' no longer has ' + from);
    source = source.replace(from, () => to);
  }
  return { ...loaded, source };
}`;
let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  for (const { file, from, also = [] } of Object.values(PLACE_HOOKS)) {
    for (const line of [from, ...also.map((e) => e.from)]) if (readFileSync(new URL(file, root), 'utf8').split(line).length !== 2) throw Error(`game-places.mjs: ${file} no longer has ${line}`);
  }
  register(`data:text/javascript,${encodeURIComponent(HOOK)}`, { data: Object.values(PLACE_HOOKS).map(({ file, from, to, also }) => ({ url: new URL(file, root).href, from, to, also })) });
}

/**
 * The game's places on the loaded city (world.mjs loadWorld's result), each made as main.js makes
 * it in a scene of its own: { places: { name: the maker's handle, its `__contacts` too }, ground }.
 * The lagoon walk's ground is main.js's kerb tops before the road; its circles do not depend on it,
 * so the road's ground stands for it here.
 */
export async function gamePlaces(loaded) {
  followed('waterfront/main.js', PLACES_MAIN_LINES);
  followed('waterfront/wharf/index.js', PLACES_WHARF_LINES);
  hook();
  const { world } = loaded;
  const ground = (x, z) => roadGround(world, x, z);
  return withoutPage(async () => {
    const T = await import('three');
    const at = (file) => import(new URL(file, root).href);
    const scene = () => new T.Scene();
    const places = {
      westBluff: (await at(PLACE_HOOKS.westBluff.file)).createWestBluff(scene(), ground),
      lagoonWalk: (await at(PLACE_HOOKS.lagoonWalk.file)).addLagoonWalk(scene(), ground),
      turnaround: (await at(PLACE_HOOKS.turnaround.file)).addTurnaround(scene(), world, { line: true }),
      hydePier: (await at(PLACE_HOOKS.hydePier.file)).addHydePier(scene(), world),
      bakeryCourt: (await at(PLACE_HOOKS.bakeryCourt.file)).addBakeryCourt(scene(), world),
      wharfWheels: (await at(PLACE_HOOKS.wharfWheels.file)).addWharfWheels(scene(), ground),
      skyStarBoarding: (await at(PLACE_HOOKS.skyStarBoarding.file)).addSkyStarBoarding(scene(), ground),
      pier41Plaza: (await at(PLACE_HOOKS.pier41Plaza.file)).addPier41Plaza(scene(), ground),
      littleEmbarcadero: (await at(PLACE_HOOKS.littleEmbarcadero.file)).addLittleEmbarcadero(scene()),
    };
    for (const [name, place] of Object.entries(places)) if (!place.__contacts) throw Error(`game-places.mjs: ${name} was made without its contacts (loaded before the hook?)`);
    return { places, ground };
  });
}

/** main.js nearbyObjects' part of the places, in its order. */
export const gamePlacesNearby = (places, point) => PLACE_NAMES.flatMap((name) => places[name].nearby(point));
