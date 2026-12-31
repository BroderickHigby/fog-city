// The web game's promenade crowd as waterfront/main.js makes it when the game loads, for the
// people export (export-people.mjs) and for the tests that step the drive's crowd beside the
// game's own.
//
// main.js makes the crowd in its page: `createPromenade(scene, { route, world, curbs, roadside:
// street, ... })`, where `curbs` is the route's kerbs with the streamed side-street kerbs, the
// Presidio's, the decks of the south waterfront and the harbour's grade, and `street` is the
// roadside with the harbour's railing. Each of those parts builds without a page (no pictures,
// nothing drawn: a canvas that takes any drawing stands in for the page's), so the crowd made
// here is the game's own code on the game's own city. The lines of main.js and of
// promenade/index.js that this follows are looked for in their source, so a change there stops the
// export until this follows.
import { readFileSync } from 'node:fs';
import { waterfrontCurbs } from '../../waterfront/world.mjs';
import { createCrowd } from '../../waterfront/promenade/crowd.mjs';
import { runSteps } from '../../waterfront/air-perf/steps.mjs';
import { createDrivingSurface } from '../../waterfront/landscape/driving-surface.mjs';
import { AREAS, STRIP_WIDTH, makeFrame, framePoint } from '../../waterfront/promenade/places.mjs';
import { stoneTop } from '../../waterfront/streetcar/riders/platforms.mjs';
import { createForecourt } from '../../waterfront/street-fixes/forecourt.mjs';
import { meshGroundHeight, circleBlocked } from '../../src/sim/world.ts';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { CURB_BASE_LIFT, withEndRamps } from '../../waterfront/curbs.mjs';
import { createPresidioSite, curbRoads } from '../../waterfront/presidio-frontages/site.mjs';
import { spawnCab } from '../../waterfront/journey.mjs';
import { cabDoorMove } from './cab-model.mjs';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { medianTop } from '../../waterfront/marina-boulevard/median.mjs';
import { createJunctionTop, createPaving, harborTop } from '../../waterfront/street-fixes/paving-height.mjs';
import streetActs from '../../waterfront/park-life/street-acts.json' with { type: 'json' };
import { createCrosswalks } from '../../waterfront/promenade/crosswalks.mjs';

const root = new URL('../../', import.meta.url);
const squash = (text) => text.replace(/\s+/g, ' ').trim();

/** The lines of waterfront/main.js that gameCrowd follows (white space aside). */
export const CROWD_MAIN_LINES = [
  'const terrainGround = (x, z) => meshGroundHeight(world, x, z);',
  'const ground = (x, z) => roadGround(world, x, z);',
  'const { routeCurbs, northSegments } = waterfrontCurbs(northRoute, roads, world, route);',
  'const presidio = createPresidioSite({ world, roads, routeCurbs });',
  'const harborGrade = createHarborGrade(scene, { world, roads, routeCurbs, shadows: !low, streamed: true });',
  'const southWaterfront = await pieces(southWaterfrontSteps(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows: !low, benchModels: true }));',
  'const chinaBasin = createChinaBasin(scene, ground, sky.waterY);',
  'const curbTop = stoneTop(routeCurbs.segments);',
  'const drawnCurbTop = stoneTop(withEndRamps(routeCurbs.segments));',
  'const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);',
  "const pavement = await ((...given) => pieces(createCurbView(...given)))( // (in pieces; what it gets stands below as before) scene, route, routeCurbs, world, curbRoads(roads), markings, forecourt.strips, { aged: !low && params.get('roadWear') !== '0', path: trailEdge(bikeTrail, bikeSections, (x, z) => harborGrade.drawnGround(x, z) > ground(x, z) + 0.1) }, );",
  'const streetcarPlatform = platformTop(ground);',
  'function wheelDeck(x, z) { return southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? streetcarPlatform(x, z); }',
  'const curbs = harborGrade.wrapCurbs({ ...pavement, contact(x, z) { const curb = presidio.contact(x, z) || pavement.contact(x, z); const deck = wheelDeck(x, z); return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT); }, });',
  'curbs.stream.prime(car);',
  'const knocks = createKnocks({ floor: streetFloor, blocked: (x, z, r) => circleBlocked(world, x, z, r), people: (point) => peopleBy(point) });',
  'const junctionTop = createJunctionTop(markings.junctions, terrainGround);',
  'const islandTop = medianTop(terrainGround), quayTop = harborTop(harborGrade);',
  'const bedTop = plantedBedTop(terrainGround), presidioFill = stoneTop(presidio.curbFill);',
  'const paving = createPaving([drawnCurbTop, forecourt.height, curbs.stream.plannedStoneTop, junctionTop, islandTop, quayTop, bedTop, presidioFill]);',
  'const standing = (x, z) => paving(x, z) ?? terrainGround(x, z);',
  'const street = harborGrade.wrapRoadside(createRoadside(scene, route, world, curbs, roads, streetJson, knocks, standing, (x, z) => junctionTop(x, z) !== null));',
  'const crowdParts = { assets: walkingModels, route, world, curbs, assetRoot: CITY_ASSET_ROOT, roadside: street, traffic: traffic.vehicles,',
  'onRoad: surface.onRoad,',
  'standing: (at) => [...parked.nearby(at), ...(city?.streetLife?.nearby?.(at) ?? []), ...strays.filter(({ record: v }) => Math.hypot(v.state.x - at.x, v.state.z - at.z) < 11).map(({ record }) => ({ body: vehicleBody(record) }))],',
  'curbTop, apronHeight: forecourt.height, deckHeight: southWaterfront.deckHeight, doorMove: cab.doorMove, riderReady: cab.boarding.ready, initialFocus: startupFocus,',
  'density: 1, knocks, robots: crowdRobots, areas: south ? southWalks(route) : undefined, low, };',
  'const people = await pieces(promenadeCrowdSteps(crowdParts)).catch(() => undefined);',
  'const surface = createDrivingSurface(roads, lawns);',
];

/**
 * promenade/index.js gives the crowd the roadside's fixed circles (its stones and railings; a
 * lamp post has a body and is left out). Its function is not exported: this is its text, looked
 * for in the file and run as it stands.
 */
export const ROADSIDE_CIRCLES = `function roadsideCircles(route,roadside,areas){
  if(!roadside||typeof roadside.nearby!=='function')return [];
  const out=[],p={};
  for(const area of areas)for(const side of area.sides){
    const f=makeFrame(route,area.s[0],area.s[1],side);
    for(let s=f.s0;s<=f.s1;s+=14){
      framePoint(f,s,STRIP_WIDTH/2,p);
      for(const c of roadside.nearby({x:p.x,z:p.z}))if(!c.body&&!c.person&&Number.isFinite(c.r))out.push({x:c.x,z:c.z,r:c.r,kind:'fixture'});
    }
  }
  return out;
}`;
/** And the lines of promenade/index.js that make the crowd of them. */
export const CROWD_INDEX_LINES = [
  ROADSIDE_CIRCLES,
  "export function* promenadeCrowdSteps({route,world,curbs,roadside=null,doorMove=null,riderReady,density=1,low=false,traffic=[],onRoad=null,standing,curbTop,apronHeight,deckHeight,areas=AREAS,lively=true,tumble=!/[?&]tumble=0/.test(globalThis.location?.search??'')}){",
  "const busy=!low&&!/[?&]busy=0/.test(globalThis.location?.search??'');",
  "const acts=busy?streetActs.map(({x,z,radius})=>({x,z,r:radius*.92,kind:'act'})):[];",
  'const circles=roadsideCircles(route,roadside,areas);',
  'return yield* crowdSteps(route,world,curbs,{obstacles:[...circles,...acts],areas,doorMove,riderReady,density,traffic,onRoad,standing,curbTop,apronHeight,deckHeight,lively,busy,tumble});',
  "const state=options.state??runSteps(promenadeCrowdSteps(options));",
];
/**
 * The people at the crosswalks as main.js makes them, once the city has loaded: `crossings`, made
 * with the page's kerbs and roadside (whatever the page's quality). By then the
 * city has given the street's breakables their view (city.js), so a lamp, tree, sign or signal
 * the cab could topple is no obstacle to a walker's path (breakable-props.mjs obstacle gives it a
 * body, which crosswalks.mjs clearWalk passes).
 */
export const CROSSWALK_MAIN_LINES = [
  "const markings = await streetJson('street-markings.json');",
  'const crossings = promenade && createCrosswalks({ world, route, curbs, markings, intersections, roadside: street });',
];
export const CITY_BREAKABLES_LINE = 'options.breakables?.attach({topple:(p,dx,dz)=>detail.topple(p,dx,dz), reset:()=>detail.resetFallen()});';

/**
 * The game's people at the crosswalks on its loaded city (world.mjs loadWorld's result) beside the
 * crowd gameCrowd made there (its kerbs and roadside): createCrosswalks's own record { people,
 * sites, crossing, step, reset }. It gives the roadside's breakables a view that topples nothing,
 * as the city gives them its own (the crowd made before it is not touched).
 */
export async function gameCrosswalks(loaded, game) {
  followed('waterfront/main.js', CROSSWALK_MAIN_LINES);
  followed('waterfront/city.js', [CITY_BREAKABLES_LINE]);
  const { world, route, intersections } = loaded;
  const markings = await loaded.streetJson('street-markings.json');
  game.street.breakables.attach({ topple: () => false, reset() {} });
  return createCrosswalks({ world, route, curbs: game.curbs, markings, intersections, roadside: game.street });
}

export function followed(file, lines) {
  const source = squash(readFileSync(new URL(file, root), 'utf8'));
  for (const line of lines) {
    if (source.includes(squash(line))) continue;
    const message = `${file} no longer has \`${squash(line).slice(0, 140)}\`: follow it in visionos/tools/game-crowd.mjs`;
    // (FOLLOW_ALL=1: list every line the game no longer has and go on, to see them all at once; the tool's result is then not to be kept)
    if (process.env.FOLLOW_ALL) { console.error('FOLLOW ' + message); continue; }
    throw Error(message);
  }
}

/** A page that draws nothing: a canvas whose every call and property is taken and forgotten. */
export function withoutPage(build) {
  const sink = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : sink), apply: () => sink, set: () => true });
  const element = () => ({ width: 0, height: 0, style: {}, getContext: () => sink, addEventListener() {}, removeEventListener() {} });
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const warn = console.warn;
  globalThis.document = { createElement: element, createElementNS: element };
  // (a model or picture the page would fetch by URL cannot load here; nothing the crowd reads waits for one)
  console.warn = (...args) => { if (!/did not load|failed to load/.test(String(args[0]))) warn(...args); };
  const restore = () => {
    console.warn = warn;
    if (had) Object.defineProperty(globalThis, 'document', had); else delete globalThis.document;
  };
  return build().finally(restore);
}

/**
 * The game's crowd on its loaded city (world.mjs loadWorld's result). `traffic`: the game's moving
 * traffic's cars, which the crowd watches at a crossing (main.js: traffic.vehicles).
 * Returns { state: the crowd before its first tick, make(): another such state, curbs: the page's
 * kerbs (contact, stream), street: its roadside, obstacles: the circles the roadside gave,
 * wheelDeck, harbor, presidio, curbTop, forecourt, car: where the game's cab starts }.
 */
export async function gameCrowd(loaded, { traffic = [] } = {}) {
  followed('waterfront/main.js', CROWD_MAIN_LINES);
  followed('waterfront/promenade/index.js', CROWD_INDEX_LINES);
  const { world, roads, route } = loaded;
  const roadsideCircles = new Function('makeFrame', 'framePoint', 'STRIP_WIDTH', `return ${ROADSIDE_CIRCLES};`)(makeFrame, framePoint, STRIP_WIDTH);
  return withoutPage(async () => {
    const T = await import('three');
    const { createHarborGrade } = await import('../../waterfront/harbor-grade/index.js');
    const { createSouthWaterfront } = await import('../../waterfront/south-waterfront/index.js');
    const { createChinaBasin } = await import('../../waterfront/sights/china-basin.js');
    const { createCurbView, createRoadside } = await import('../../waterfront/roadside.js');
    const { plantedBedTop, platformTop } = await import('../../waterfront/pier39/site.js');
    const scene = new T.Scene();
    const terrainGround = (x, z) => meshGroundHeight(world, x, z);
    const ground = (x, z) => roadGround(world, x, z);
    // (the game's cab at its Ferry Building start; the side-street kerbs are streamed in round it)
    const car = spawnCab(world, route, 24);
    const { routeCurbs } = waterfrontCurbs(route, roads, world, route);
    const markings = await loaded.streetJson('street-markings.json');
    const presidio = createPresidioSite({ world, roads, routeCurbs });
    const harborGrade = createHarborGrade(scene, { world, roads, routeCurbs, shadows: true, streamed: true });
    // (sky.waterY is 0 when the game loads: low-sky.js, atmosphere.js)
    const southWaterfront = createSouthWaterfront(scene, { world, ground, roads, waterY: 0, quality: 'high', shadows: true, benchModels: true });
    const chinaBasin = createChinaBasin(scene, ground, 0);
    const curbTop = stoneTop(routeCurbs.segments);
    const drawnCurbTop = stoneTop(withEndRamps(routeCurbs.segments));
    const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);
    // (`aged`: the road's wear, drawn only. `path`: where the sidewalks' backs run up to the Marina
    // trail, drawn, the on-foot player's footing, and since Dec 30 the paving a body knocked over lies on
    // behind a Marina strip (crowd.mjs stoneTop, roadside.js `backTop`): left out, for the page's trail
    // sections are not had here. The drive takes the scenery's once its trail is loaded; the people
    // spec holds the two to each other without a trail on either.)
    const pavement = runSteps(createCurbView(scene, route, routeCurbs, world, curbRoads(roads), markings, forecourt.strips, { aged: true }));
    // (main.js: `const streetcarPlatform = platformTop(ground);`, Pier 39's streetcar stop)
    const streetcarPlatform = platformTop(ground);
    function wheelDeck(x, z) { return southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? streetcarPlatform(x, z); }
    const curbs = harborGrade.wrapCurbs({
      ...pavement,
      contact(x, z) {
        const curb = presidio.contact(x, z) || pavement.contact(x, z);
        const deck = wheelDeck(x, z);
        return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);
      },
    });
    curbs.stream.prime(car);
    // (main.js's knocks move a thing once the car knocks it loose: its floor and the people round it ask the page's
    // tyres and walkers. Nothing is knocked while the crowd is made, so this one has the walls alone.)
    const knocks = createKnocks({ blocked: (x, z, r) => circleBlocked(world, x, z, r) });
    // (what the objects of the survey stand on: the drawn sidewalk or junction, else the ground)
    const junctionTop = createJunctionTop(markings.junctions, terrainGround);
    const islandTop = medianTop(terrainGround), quayTop = harborTop(harborGrade);
    const bedTop = plantedBedTop(terrainGround), presidioFill = stoneTop(presidio.curbFill);
    const paving = createPaving([drawnCurbTop, forecourt.height, curbs.stream.plannedStoneTop, junctionTop, islandTop, quayTop, bedTop, presidioFill]);
    const standing = (x, z) => paving(x, z) ?? terrainGround(x, z);
    const street = harborGrade.wrapRoadside(createRoadside(scene, route, world, curbs, roads, loaded.streetJson, knocks, standing, (x, z) => junctionTop(x, z) !== null));
    await new Promise((done) => setImmediate(done));
    // (index.js: the street acts of park-life are walked round in a busy crowd, which the headset's is)
    const busy = true;
    const acts = busy ? streetActs.map(({ x, z, radius }) => ({ x, z, r: radius * .92, kind: 'act' })) : [];
    const obstacles = [...roadsideCircles(route, street, AREAS), ...acts];
    // (index.js's own defaults. The cab's open door decides `doorMove`, which only a fare's rider reads:
    // cab-model.mjs reads it of the cab the drive draws, as vehicle.js does. `riderReady` is the page's wait
    // for the rider's skinned body to load: the drive has its figures before it starts, so its rider never
    // waits for one. `standing`: the cars a rider walks round, which the drive gives its own crowd; none
    // stand while the crowd is made. `tumble`: a person the cab meets rolls over the bonnet, as the game has it.)
    const doorMove = await cabDoorMove();
    // (`onRoad`: main.js gives the crowd its driving surface's, on which a body knocked over lies on the asphalt)
    const surface = createDrivingSurface(roads, loaded.lawns);
    const options = { obstacles, areas: AREAS, doorMove, riderReady: undefined, density: 1, traffic, onRoad: surface.onRoad, standing: () => [], curbTop, apronHeight: forecourt.height, deckHeight: southWaterfront.deckHeight, lively: true, busy, tumble: true };
    const make = () => createCrowd(route, world, curbs, options);
    const state = make();
    return { state, make, curbs, street, obstacles, options, wheelDeck, harbor: harborGrade, presidio, curbTop, forecourt, southWaterfront, car, routeCurbs };
  });
}
