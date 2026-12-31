import { correctRouteSignals } from './embarcadero/signal-arms.mjs';
import { sutroExterior } from './sutro-baths/site.mjs';
import { canneryWorld } from './embarcadero/cannery-north-site.mjs';
import { jeffersonDisplayWorld } from './embarcadero/jefferson-display-site.mjs';
import { addBatteryRestaurant } from './embarcadero/battery-restaurant-site.mjs';
import { addPresidioGate } from './presidio-gate/colliders.mjs';
import { fitHarborOfficeCollider } from './embarcadero/harbor-office-site.mjs';
import {correctHillstoneTile} from './businesses/hillstone/site.mjs';
import {splitPowerhouse} from './businesses/pier-70/powerhouse-site.mjs';
import { replaceMiraSite } from './city-facades/mira/site.mjs';
import { gradeLincolnTile } from './city-surfaces/lincoln.mjs';
import { surveyedThirdCrossing } from './soma-streets/crossing.mjs';
import { gradeTelegraphTile } from './city-surfaces/telegraph.mjs';
import { gradeBenchTile } from './city-surfaces/road-bench.mjs';
import { levelTile, stillLevel } from './road-level/index.mjs';
import { addHighwayWalls, highwayLevel } from './highway/index.mjs';
import { gradePotreroTile } from './city-surfaces/potrero.mjs';
import { addPlazaLawns } from './city-surfaces/neighborhoods.mjs';
import { bridgeGates, addGateColliders } from './city-surfaces/bridge-gates.mjs';
import { smoothStreetTile } from './city-surfaces/street-grade.mjs';
import { correctSomaCollider } from './soma-streets/grade.mjs';
import { correctBryantCollider } from './bay-bridge/bryant-grade.mjs';
import {addMunicipalGate} from './aquatic-park/municipal-site.mjs';
import {replaceTurnaroundTile} from './hyde-pier/turnaround-site.mjs';
import {replaceHydePierTile} from './hyde-pier/pier-site.mjs';
import {replaceHydeClubsTile} from './hyde-pier/clubs-site.mjs';
import {replaceHaslettTile,visitorTree} from './hyde-pier/visitor-site.mjs';
import { restoreMarinaHouseTiles } from './marina-houses/parcels.mjs';
import { correctEmbarcaderoRoads } from './embarcadero/junctions.mjs';
import { correctHillstoneKerb } from './street-fixes/hillstone-kerb.mjs';
import { correctStreetWidths, correctStreetWidthDetail } from './street-fixes/street-widths.mjs';
import { clearPolesSteps } from './street-fixes/poles-off-road.mjs';
import { correctEmbarcaderoStreetDetail } from './embarcadero/street-detail.mjs';
import { registerMissionPalms } from './embarcadero/mission-palms.mjs';
import { registerFerryPalms } from './embarcadero/ferry-palms.mjs';
import { registerMedianPalms } from './embarcadero/median-palms.mjs';
import { registerHillstoneTrees } from './businesses/hillstone/trees.mjs';
import { packedPropsSteps, propIndex, propIndexSteps } from '../src/sim/props.ts';
import { packJunctions } from '../src/render/junction-rows.ts';
import { replaceFortPointTiles } from './fort-point/index.mjs';
import { SUPPRESS as retiredPortFootprints, CENTRAL_BULKHEADS, CENTRAL_ROOF_BOXES, PIER_SEVEN, PIER_ONE } from './south-waterfront/sites.mjs';
import { BALLPARK_TREES, replaceBallparkTiles } from './ballpark/records.mjs';
import { gradeHarborWorld } from './harbor-grade/grade.mjs';
import { gradeCourse, otherStreets } from './city-surfaces/course-grade.mjs';
import { layGrades } from './city-surfaces/grade-pack.mjs';
import { readStreetsSteps } from './road-level/index.mjs'; // (in steps, while the photo stands. On a line of its own a change of the other one joins without a clash)
import { COURSES, START_COURSES, buildCourse } from './race/courses.mjs';
import { gradeOpeningReturn } from './sticky/opening-grade.mjs';
import { gradeHydeCrest } from './cablecar-jump/crest.mjs';
import { gradeCaliforniaCrest } from './california-jump/crest.mjs';
import { gradeNorthWaterfrontTiles } from './landscape/north-grades.mjs';
import pioneerPark from './coit-park/crowns.json' with { type: 'json' };
import { replaceCoitStair } from './coit-park/stair.mjs';
import { oldMasonTrees } from './presidio/old-mason-parking.mjs';
import { correctEastBeachStreetDetail, fromUV } from './presidio-frontages/site.mjs';
import { correctMarineDriveTiles, MARINE_DRIVE_TREES } from './marine-drive/index.mjs';
import { correctPresidioRoads, extendItinerary } from './presidio/mason.mjs';
import { correctPresidioStreetDetail } from './presidio/street-detail.mjs';
import { RAINBOW_TREES } from './public-art/pond-site.mjs';
import { inBridgeWay } from './presidio/bridge-way.mjs';
import upperFortTrees from './landscape/fort-mason/upper-trees.json' with {type:'json'};
import {replacePier45ShedsTile} from './pier45/sheds-site.mjs';
import {registerStreetCrowns} from './street-canopy/inventory.mjs';
import { createTreeClearance } from './street-canopy/clearance.mjs';
import { correctArguelloDetail, correctArguelloTrees } from './arguello/width.mjs';
import { clearStreetTree } from './street-canopy/trunks.mjs';
import {registerSkyStarTrees} from './pier45/skystar-trees.mjs';
import {PIER45_PLAZA_TREES, correctPier45PlazaStreetDetail} from './pier45/plaza-site.mjs';
import {replaceFranciscanTile} from './pier45/franciscan-site.mjs';
import {surveyPier41WaterTile} from './pier41/water.mjs';
import { slipShore } from './embarcadero/pier-fifteen-slip.mjs';
import {replacePier41BuildingTile} from './pier41/building-records.mjs';
import { replaceFerryArchTile } from './fishermans-wharf/ferry-arch-site.mjs';
import { replacePier39EntranceTile } from './pier39/entrance-colliders.mjs';
import { removeTreeTowers } from './presidio/tree-towers.mjs';
import { westBluffBoundary, replaceHutTile } from './marine-drive/west-bluff-site.mjs';
import { beachBoundary } from './aquatic-park/beach-access.mjs';
import { dryWharfDecks } from './fishermans-wharf/sites.mjs';
import parkCanopy from './golden-gate-park/trees.json' with { type: 'json' };
import { forestProps, hasForest } from './presidio/forest.mjs';
import canopy from './landscape/canopy.json' with { type: 'json' };
import { makeIntersections } from './intersections.mjs';
import { STREET_TABLES, readTablesSteps } from './load-time/street-tables.mjs';
import { decodeStreetPackSteps } from './load-time/street-pack.mjs';
import { houseFacts } from './load-time/house-facts.mjs';
import { runSteps } from './air-perf/steps.mjs';
import { inOneCopy } from './foot-building.mjs';
import { adopt, adoptSteps, inStartPack, mergeTiles, mergeTablesSteps } from './load-time/start-area.mjs';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { housesIn, openColliderPackSteps, tileAgain } from '../src/sim/pack.ts';
import { buildWalls, CORRIDOR_MARGIN_M } from '../src/sim/boundary.ts';
import { FOURTH_EDGES, FOURTH_HALF_WIDTH } from './crossings/fourth-street.mjs';
import { addMissionBayTile, correctMissionBayRoads } from './mission-bay/site.mjs';
import { addCaltrainTile } from './caltrain/yard.mjs';
import { correctStreetBoundary, correctStreetTiles, ODOUL_EDGES } from './crossings/streets.mjs';
import { buildWorldSteps, groundWater, heightOnField, meshGroundHeight } from '../src/sim/world.ts';
import { districtLandmarkTile } from './district-landmarks/sites.mjs';
import { addPresidioTerraceGate } from './presidio-heights/site.mjs';
import { PLAZA_TREES, plazaRecords } from './real-halls/peace-plaza.mjs';
import { replaceLandmarkWorldSteps } from '../src/io/landmark-world.ts';
import { buildItinerary, makeRoute } from './route.mjs';
import { makeCurbs } from './curbs.mjs';
import { trimJunctionCurbs } from './embarcadero/curbs.mjs';
import { correctLombardRoads, addLombardWalls, correctLombardMarkings } from './lombard/site.mjs';

import {addFieldBuilding} from './landscape/washington-buildings.mjs';
import {SCOTT_SHED} from './harbor-grade/scott-pier.mjs';
const retiredIds = new Set([...retiredPortFootprints.map(record => record.id), ...CENTRAL_ROOF_BOXES]);
/** Every record that removeStalePierBuildings takes away or changes. */
const staleIds = new Set([...retiredIds, SCOTT_SHED, ...CENTRAL_BULKHEADS, PIER_SEVEN.id, PIER_ONE.building]);
export function removeStalePierBuildings(tile, sources) {
  tile = correctHillstoneTile(tile);
  const removed = housesIn(tile, staleIds);
  if (!removed.length) return tile;
  sources?.push(...removed);
  const buildings = tile.buildings.filter(record => !retiredIds.has(record.id)).map(record => {
    if (record.id===SCOTT_SHED)return {...record,baseY:1.94,topY:5.60};
    if (record.id === PIER_ONE.building) return { ...record, baseY: PIER_ONE.deckY };
    if (record.id === PIER_SEVEN.id) return { ...record, topY: PIER_SEVEN.deckY, underY: PIER_SEVEN.deckY - .38 };
    return record;
  });
  return { ...tile, buildings };
}

export function prepareStreetDetail(source) {
  const detail = correctArguelloDetail(correctPier45PlazaStreetDetail(correctEastBeachStreetDetail(correctStreetWidthDetail(correctEmbarcaderoStreetDetail(correctPresidioStreetDetail({...source, markings: correctLombardMarkings(surveyedThirdCrossing(source.markings))}))))));
  // The northbound Drumm approach has a second working head and a suspended
  // Sacramento street name on the far curb. KartaView frames 4413433 and 4570115
  // bracket its position; the near-side signal retains the surveyed stop line.
  const drumm = detail.furniture?.signals?.find(s => s.id === 'sig:n24574000:c4970000');
  const farId = 'sig:n24574000:c4970000:far';
  const furniture = correctRouteSignals(drumm && !detail.furniture.signals.some(s => s.id === farId)
    ? {...detail.furniture, signals:[...detail.furniture.signals, {
        ...drumm, id:farId, approach:'c4970000', x:-248.65, z:94.73, arm:5.8, armLabel:'Sacramento',
      }]}
    : detail.furniture);
  if (!detail.signs?.corners) return {...detail,furniture};
  // Clay at Grant and Grant at Washington. Only style the photographed streets here.
  const corners = detail.signs.corners.map(corner => {
    const chinese = corner.node === 'n30770000' ? ['CLAY ST', '企李街']
      : corner.node === 'n24781000' ? ['GRANT AVE', '都板街'] : null;
    if (!chinese) return corner;
    return { ...corner, blades: corner.blades.map(blade => blade.name === chinese[0]
      ? { ...blade, chineseName: chinese[1] } : blade) };
  });
  return { ...detail, furniture, signs: { ...detail.signs, corners } };
}

/** roads.json as the game uses it. */
export const correctRoads = sourceRoads => correctMissionBayRoads(correctLombardRoads(correctStreetWidths(correctHillstoneKerb(correctEmbarcaderoRoads(correctPresidioRoads(sourceRoads))))));

// bytes: an FCWC pack, or its decoded tiles (start-area merge). `again` passes
// the roads, shore and route of an earlier pass, so the full world built after a
// start-area world keeps the same road objects (load-time/start-area.mjs).
export const prepareWorld = (bytes, sourceRoads, boundary, again = null, grades = null) => runSteps(prepareWorldSteps(bytes, sourceRoads, boundary, again, grades));

/** Tiles changed between two pauses. */
const STEP_TILES = 24;
/** `change` on every tile, a few a step. */
function* eachTile(tiles, change) {
  const out = new Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    if (i && i % STEP_TILES === 0) yield;
    out[i] = stillLevel(tiles[i], change(tiles[i]));
  }
  yield;
  return out;
}

/** Every race course, one after the other, on the ground of this world (city-surfaces/course-grade.mjs). */
function* gradeCourses(world, roads, route) {
  // The race course carriageway as smooth as the real street (city-surfaces/course-grade.mjs).
  Object.defineProperty(world, 'courseGrade', { value: gradeCourse(world, route), configurable: true, enumerable: false, writable: true });
  yield;
  // The opening sprint follows the north course exactly, so grade only its return
  // carriageway and the independent courses. Shared streets keep their first grade.
  const courseGrades = [gradeOpeningReturn(world, roads, route)];
  yield;
  for (const def of [...COURSES, ...START_COURSES]) {
    if (def.north || def.opening || def.sameRoad) continue;
    const c = buildCourse(roads, def);
    const lap = c.closed ? c.route.lap : c.route;
    // (`spare`: metres round the streets beside the course that keep their own ground)
    courseGrades.push(gradeCourse(world, lap, { from: 0, to: lap.length, keep: [], append: true, sigma: 15, slopeSigma: 20, ...c.grade,
      spare: c.grade?.spare ? otherStreets(roads, lap, c.grade.spare) : null }));
    yield;
  }
  Object.defineProperty(world, 'courseGrades', { value: courseGrades, configurable: true, enumerable: false, writable: true });
  // The Hyde St crest at Chestnut St, the cable car jump (cablecar-jump/crest.mjs), after the courses: a sample they graded keeps theirs.
  Object.defineProperty(world, 'hydeCrest', { value: gradeHydeCrest(world, roads), configurable: true, enumerable: false, writable: true });
  yield;
  // The California St crest at Powell St, the California jump (california-jump/crest.mjs).
  Object.defineProperty(world, 'californiaCrest', { value: gradeCaliforniaCrest(world, roads), configurable: true, enumerable: false, writable: true });
}

// The same steps with pauses between them, so the full world after a start-area world does not stop the
// game for the whole build: whoever runs them (air-perf/start-queue.js) does a few milliseconds of it after a frame.
// (The tiles come with their houses still packed, src/sim/pack.ts. A pass over all tiles asks with housesIn, by id, and
// changes a ground with tileWith: so only the tiles that it changes make their houses.)
function* prepareWorldSteps(bytes, sourceRoads, boundary, again = null, grades = null) {
  const roads = again?.roads ?? correctRoads(sourceRoads);
  const packTiles = bytes instanceof Uint8Array ? (yield* openColliderPackSteps(bytes)).tiles : bytes;
  let tiles = (yield* replaceLandmarkWorldSteps(packTiles, 'sf')).tiles;
  yield;
  const replacedPortBuildings = [];
  // (the records that the ballpark, a pier shed or another model stands for, in the order of these passes)
  tiles = yield* eachTile(tiles, tile => {
    const ballpark = replaceBallparkTiles([tile]);
    replacedPortBuildings.push(...ballpark.sources);
    return ballpark.tiles[0];
  });
  tiles = yield* eachTile(tiles, tile => replaceFortPointTiles([tile]).tiles[0]);
  tiles = yield* eachTile(tiles, tile => removeStalePierBuildings(tile, replacedPortBuildings));
  tiles = correctMarineDriveTiles(tiles);
  yield;
  // The drive needs static ground, buildings and shore. Traffic routing over
  // every SF lane is much more expensive and isn't used by this entry point.
  const shore = again ? again.boundary : slipShore(westBluffBoundary(beachBoundary(correctStreetBoundary(boundary))));
  tiles = yield* eachTile(tiles, tile => {
    const changed = districtLandmarkTile(replaceCoitStair(tile), replacedPortBuildings);
    return changed.tileId === 't-7_2' ? { ...changed, buildings: [...changed.buildings, ...plazaRecords()] } : changed;
  });
  // The 2010 survey classified the crown of the west palm on the glasshouse
  // approach as a narrow building. The park tree layer supplies its real trunk.
  const parkTile = tiles.find(tile => tile.tileId === 't-12_5');
  if (parkTile) {
    const index = tiles.indexOf(parkTile);
    tiles[index] = { ...parkTile, buildings:parkTile.buildings.filter(b => b.id !== '201006.0169595') };
  }
  for (const change of [addFieldBuilding, smoothStreetTile, gradeTelegraphTile, gradePotreroTile, gradeLincolnTile, gradeBenchTile]) tiles = yield* eachTile(tiles, tile => change(tile));
  // (streets level; the tiles with a place that lays its own ground below come after it)
  const LATER = new Set(['t0_2', 't-1_2', 't-2_2']);
  tiles = gradeNorthWaterfrontTiles(restoreMarinaHouseTiles(tiles));
  yield;
  yield* readStreetsSteps();
  for (const change of [tile => LATER.has(tile.tileId) ? tile : levelTile(tile), splitPowerhouse, replaceMiraSite, correctBryantCollider, correctSomaCollider, tile => LATER.has(tile.tileId) ? levelTile(tile) : tile]) tiles = yield* eachTile(tiles, tile => change(tile));
  const laid = new Map(tiles.map(tile => [tile.tileId, tile]));
  tiles = dryWharfDecks(correctStreetTiles(tiles, replacedPortBuildings)).map(tile => stillLevel(laid.get(tile.tileId), tile)).map(addMissionBayTile).map(tile => addCaltrainTile(tile, (t, x, z) => heightOnField(t.ground, x, z))); // (the blocks built since the survey: mission-bay/site.mjs)
  yield;
  for (const change of [replacePier39EntranceTile, replaceFerryArchTile, replacePier41BuildingTile, surveyPier41WaterTile, replaceFranciscanTile, replacePier45ShedsTile, replaceHydePierTile, replaceHydeClubsTile,
    replaceHaslettTile, replaceTurnaroundTile, addMunicipalGate, tile => addPresidioTerraceGate(tile, heightOnField), tile => replaceHutTile(tile, replacedPortBuildings), tile => removeTreeTowers(tile, replacedPortBuildings)]) tiles = yield* eachTile(tiles, tile => change(tile));
  const fields = new Map(tiles.map(tile=>[tile.tileId,tile.ground]));
  const gates = bridgeGates(roads,(x,z)=>{
    const field=fields.get('t'+Math.floor(x/500)+'_'+Math.floor(z/500));
    return field ? heightOnField(field,x,z) : 0;
  });
  yield;
  for (const change of [fitHarborOfficeCollider, addBatteryRestaurant, addPresidioGate]) tiles = yield* eachTile(tiles, tile => change(tile));
  const built = yield* buildWorldSteps(addHighwayWalls(addGateColliders(tiles, gates)));
  // (nobody else holds the new world yet: the sites may change its cells themselves)
  const world = inOneCopy(new WeakSet([built.cells, built.cellBoxes]), () => sutroExterior(canneryWorld(jeffersonDisplayWorld(built))));
  world.level = highwayLevel; // US 101 and Highway 1 pass over and under the streets
  yield;
  if (shore) {
    // (the two drawbridges cut the shore: Third Street's deck, and Fourth Street's widened to its walks, crossings/fourth-street.mjs)
    const edges = [...roads.edges.filter(edge => ODOUL_EDGES.includes(edge.id)),
      ...roads.edges.filter(edge => FOURTH_EDGES.includes(edge.id)).map(edge => ({ ...edge, widthM: 2 * (FOURTH_HALF_WIDTH - CORRIDOR_MARGIN_M) }))];
    world.walls = buildWalls(shore, { ...roads, edges }, { water: (x, z) => groundWater(world, x, z) });
  }
  gradeHarborWorld(world, roads);
  yield;
  addLombardWalls(world); // the kerb lines of Lombard Street's crooked block
  const route = again?.route ?? makeRoute(extendItinerary(buildItinerary(roads), roads));
  // The race courses as smooth as the real streets: as the build worked them out (city-surfaces/grade-pack.mjs), or worked out now.
  if (!grades || !layGrades(world, grades)) yield* gradeCourses(world, roads, route);
  return { world, gates, boundary: shore, replacedPortBuildings, route, roads };
}

// The Marina trail and the opening race always use the corrected north pavement,
// even when the player starts on the separate Ballpark route.
/** The drawn curbs along one route (one lap of a closed one). */
export const routeCurbsOf = (route, roads, world) => trimJunctionCurbs(makeCurbs(route.lap ?? route, roads, world), { roads, world });

export function waterfrontCurbs(northRoute, roads, world, route = northRoute) {
  const build = leg => routeCurbsOf(leg, roads, world);
  const routeCurbs = build(route);
  const northSegments = route === northRoute ? routeCurbs.segments : build(northRoute).segments;
  return { routeCurbs, northSegments };
}

// startArea (optional, load-time/start-area.mjs): openingPack then holds only
// the start-area tiles and startArea.rest() gives the other tiles. The result
// gets full(): it builds the citywide world with the same code and moves it
// into the start world's objects. Until then, only the tiles that world.startArea.has(ix, iz) names exist.
// startArea.near, nearTables: the streets of a start that lies outside that area (load-time/start-streets.mjs), promises of
// their bytes. They are there from the first frame on, too.
// pace(steps): runs the long parts, at once or (load-time/early-city.mjs) a little at a time; what comes out is the same.
// courseGrades: the race courses' heights as the build wrote them (city-surfaces/grade-pack.mjs), or a promise of them; null: they are worked out here.
export async function loadWorld(fetchAsset = fetch, openingPack = null, openingTables = null, startArea = null, pace = runSteps, params = undefined, courseGrades = null) {
  async function read(file, format) {
    const response = await fetchAsset(CITY_ASSET_ROOT + 'tiles/sf/' + file);
    if (!response.ok) throw Error(file + ' returned ' + response.status);
    return response[format]();
  }
  const cache = new Map();
  let tableArea = startArea; // (startArea turns null when the street pack comes whole)
  let startTiles = null; // the start pack's tiles, while the rest of the city is still to come
  // The tiles as the packs have them, by id, for the drawn city (packTile). Only those whose houses are in.
  const opened = new Map();
  const keepOpened = tiles => { for (const tile of tiles) opened.set(tile.tileId, tile); };
  /** A street pack that comes beside the start pack: its bytes, and the facts of its houses that stand behind it. Null: it did not come. */
  const packOf = (file, run = pace) => Promise.resolve().then(file)
    .then(async file => file && [await run(decodeStreetPackSteps(new Uint8Array(file))), houseFacts(new Uint8Array(file))]).catch(() => null);
  /** The tiles of a pack's bytes, with the facts of its houses. */
  const openPack = async (bytes, facts) => (await pace(openColliderPackSteps(await bytes, facts))).tiles;
  let restNow = startArea?.now ? packOf(startArea.rest) : startArea?.near ? packOf(() => startArea.near) : null;
  const ownTiles = new Set(); // (the start's own streets, outside the start pack)
  const has = (ix, iz) => inStartPack(ix, iz) || ownTiles.has('t' + ix + '_' + iz);
  // With startArea, the opening tables hold only the records near the start
  // (splitTables) and startArea.restTables() the others. (run: how this work runs. The rest comes in a drive: see upgrade)
  const tablesOf = (file, run = pace) => Promise.resolve().then(file).then(bytes => bytes && run(readTablesSteps(new Uint8Array(bytes)))).catch(() => null);
  const restTables = run => tablesOf(() => (startArea ?? tableArea).restTables?.(), run);
  let partTables = null; // the start's tables while the rest is still to come
  const tableParts = []; // what they are made of: the start tables, and the records of the start's own streets
  /** The citywide tables: the records that the game has already stay the same objects. */
  const allTables = (rest, run = pace) => run(mergeTablesSteps(tableParts[0], rest, ...tableParts.slice(1)));
  // The tables that the world itself does not use: citywide in the objects that the layers hold.
  const wholeShops = all => { for (const file of ['storefronts.json', 'storefront-names.json', 'hydrants.json']) adopt(partTables[file], all[file]); };
  if (openingTables) {
    const restNow = tableArea?.now ? restTables() : tableArea?.near ? tablesOf(() => tableArea.nearTables) : null;
    const tables = Promise.resolve(openingTables)
      .then(bytes => bytes && pace(readTablesSteps(new Uint8Array(bytes))))
      .catch(() => null)
      .then(async data => {
        if (!data || !tableArea) return data;
        const more = await restNow;
        if (restNow && !more) return null; // (every table from its own file)
        if (tableArea.now) return pace(mergeTablesSteps(data, more));
        tableParts.push(data, ...(more ? [more] : []));
        return (partTables = more ? await pace(mergeTablesSteps(data, more)) : data);
      });
    for (const file of STREET_TABLES)
      cache.set(file, tables.then(data => data?.[file] ?? read(file, 'json')));
  }
  function streetJson(path) {
    const file = path.split('/').at(-1);
    if (!cache.has(file)) cache.set(file, read(file, 'json'));
    return cache.get(file);
  }
  let [
    pack,
    roads,
    shore,
    signals,
    rawMarkings,
    rawFurniture,
    streetTrees,
    rawSigns,
    parking,
    rawLawns,
    districts,
  ] = await Promise.all([
    // A failed early fetch, dev build or old HTML shell uses the normal load path.
    Promise.resolve(openingPack).then(file => file && openPack(pace(decodeStreetPackSteps(new Uint8Array(file))), houseFacts(new Uint8Array(file))))
      .catch(() => null).then(async tiles => {
        if (tiles && restNow) {
          // A start outside the start area: its own streets too, or the whole city, before the first frame.
          const more = await restNow, own = more && await openPack(...more);
          for (const tile of own ?? []) ownTiles.add(tile.tileId);
          tiles = own && mergeTiles(tiles, own);
        }
        if (tiles && startArea && !startArea.now) startTiles = tiles;
        else startArea = null; // (the whole city is in)
        if (!tiles) return new Uint8Array(await read('world.colliders.bin', 'arrayBuffer')); // (it holds every tile)
        keepOpened(startTiles ? tiles.filter(tile => has(tile.ix, tile.iz)) : tiles);
        return tiles;
      }),
    streetJson('roads.json'),
    streetJson('boundary.json'),
    streetJson('signals.json'),
    streetJson('street-markings.json'),
    streetJson('street-furniture.json'),
    streetJson('street-trees.json'),
    streetJson('street-signs.json'),
    streetJson('parking.json'),
    streetJson('street-grass.json'),
    streetJson('districts.json'),
  ]);
  if (partTables && !startArea) {
    // The street pack came whole after all: so do the tables, before the start.
    const rest = await restTables();
    const all = rest ? await allTables(rest)
      : Object.fromEntries(await Promise.all(STREET_TABLES.map(async file => [file, await read(file, 'json')])));
    ({ 'street-markings.json': rawMarkings, 'street-furniture.json': rawFurniture, 'street-trees.json': streetTrees,
      'street-signs.json': rawSigns, 'street-grass.json': rawLawns } = all);
    wholeShops(all);
    partTables = null; tableParts.length = 0;
  }
  const grades = await Promise.resolve(courseGrades).catch(() => null);
  const result = await pace(prepareWorldSteps(pack, roads, shore, null, grades));
  // (the packs' bytes would stay with the functions below for as long as the game runs)
  pack = restNow = null;
  if (!startArea) tableArea = null;
  let full = null;
  const trees = { clearSite: null };
  const clearTreeSite = (...args) => trees.clearSite(...args);
  const upgrade = async () => {
    const run = startArea.run ?? (steps => runSteps(steps));
    // The files first: a download that fails here leaves the start-area world whole, and the retry begins from it.
    const rest = await packOf(startArea.rest, run);
    const file = rest ?? [new Uint8Array(await read('world.colliders.bin', 'arrayBuffer'))]; // (the rest failed: every tile again)
    let all = null;
    if (partTables) {
      const others = await restTables(run);
      all = others ? await allTables(others, run)
        : Object.fromEntries(await Promise.all(STREET_TABLES.map(async file => [file, await read(file, 'json')])));
    }
    await run(upgradeSteps(file, Boolean(rest), all));
    startTiles = tableArea = null; // (the world holds every tile now)
    return result.world;
  };
  // All the rest in steps (air-perf/steps.mjs), so the game draws on meanwhile. Nothing of the running game changes before the
  // citywide world is whole; then it moves into the objects that the game holds already.
  function* upgradeSteps([bytes, facts], isRest, all) {
    let tiles = bytes;
    if (isRest) {
      const restTiles = (yield* openColliderPackSteps(bytes, facts)).tiles;
      // (the start's tiles once more, as their pack has them: the world-level grades write into the heights of their tiles)
      tiles = mergeTiles(startTiles.map(tile => tileAgain(tile)), restTiles);
      yield;
    }
    const whole = yield* prepareWorldSteps(tiles, roads, shore, result, grades);
    yield;
    let grounds = whole.world; // (the tree clearance that the game asks later keeps this function, and so must not keep a second world)
    const next = all && (yield* prepareTablesSteps({ streetTrees: all['street-trees.json'], rawMarkings: all['street-markings.json'],
      rawFurniture: all['street-furniture.json'], rawSigns: all['street-signs.json'], rawLawns: all['street-grass.json'], signals }, result.roads, (x, z) => meshGroundHeight(grounds, x, z), params));
    // The props index is kept per world object: build the citywide one and move it into the kept one.
    const index = next && (yield* propIndexSteps(Object.assign(whole.world, { props: next.props })));
    if (next) whole.world.props = result.world.props; // (not copied name by name: the held list is filled below, with its index)
    yield* adoptSteps(result.world, whole.world);
    grounds = result.world;
    adopt(result.gates, whole.gates);
    adopt(result.replacedPortBuildings, whole.replacedPortBuildings);
    if (next) {
      for (const key of ['lawns', 'trees', 'markings', 'furniture', 'signs']) adopt(tables[key], next[key]);
      propIndex(result.world).become(index);
      Object.assign(result.world.props, next.props); // (in place: the world people walk in holds this list too, and would get the 118,000 names once more)
      tables.intersections.forRoute = next.intersections.forRoute;
      trees.clearSite = next.clearTreeSite;
      wholeShops(all);
      partTables = null; tableParts.length = 0;
    }
    if (isRest) keepOpened(tiles);
    delete result.world.startArea;
  }
  // Non-enumerable, so the full world has exactly today's keys once it is in.
  if (startArea) Object.defineProperty(result.world, 'startArea', { value: { has, own: ownTiles.size > 0 }, configurable: true, writable: true, enumerable: false });
  // (a failed upgrade is forgotten, so the next call reads the files again)
  const fullWorld = () => full ??= startArea
    ? upgrade().catch(error => { full = null; throw error; })
    : Promise.resolve(result.world);
  // A tile of the drawn city, which changes it in a way of its own: from the pack that is in memory, with what the survey says of
  // its houses (meta). Null when no pack has it, or not yet: then the tile's own file has to come.
  const packTile = id => opened.has(id) ? tileAgain(opened.get(id), true) : null;
  const raw = { streetTrees, rawMarkings, rawFurniture, rawSigns, rawLawns, signals };
  const tables = await pace(prepareTablesSteps(raw, result.roads, (x, z) => meshGroundHeight(result.world, x, z), params));
  // The tree clearance knows the junction paint it was made with: the citywide one replaces it at the upgrade.
  trees.clearSite = tables.clearTreeSite;
  const { lawns, markings, intersections } = tables;
  for (const [file, value] of Object.entries({
    'roads.json': result.roads,
    'street-grass.json': lawns,
    'street-trees.json': tables.trees,
    'street-markings.json': markings,
    'street-furniture.json': tables.furniture,
    'street-signs.json': tables.signs,
  })) {
    cache.set(file, Promise.resolve(value));
  }
  result.world.props = tables.props;
  await pace(propIndexSteps(result.world));
  return {
    ...result,
    full: fullWorld,
    clearTreeSite,
    streetJson,
    packTile,
    parking,
    lawns,
    districts,
    intersections,
  };
}

// The street tables as the game uses them: corrected, with the extra trees and
// lawns, the props and the junction rules. Run once on the start tables and
// again on the citywide tables (load-time/start-area.mjs).
/** Trees checked between two pauses. */
const STEP_TREES = 4000;
function* prepareTablesSteps({ streetTrees, rawMarkings, rawFurniture, rawSigns, rawLawns, signals }, roads, groundAt, params) {
  const lawns = addPlazaLawns(rawLawns);
  // The ballpark plazas use tall fan palms. Keep their surveyed location and the same tree IDs for collisions.
  // (Arguello's kerb trees behind its real kerb: arguello/width.mjs)
  const wharfTrees = registerSkyStarTrees(registerHillstoneTrees(registerMedianPalms(registerMissionPalms(registerFerryPalms({ ...streetTrees, trees: correctArguelloTrees(streetTrees.trees, streetTrees.classes) })))));
  const fanClass = wharfTrees.classes.length;
  const ballparkPalms = BALLPARK_TREES.map(([id, x, z, , height]) => [id, x, z, fanClass, height]);
  // Rincon Park by Harrison: crown widths from SF's 2025 8 cm orthophoto.
  // Public Works measured the trunks at 27 and 29 inches (inventory tkzw-k3nq).
  const rinconDiameters = new Map([[194375, [6.8, 27 * 0.0254]], [194373, [7.8, 29 * 0.0254]]]);
  const surveyedTrees = wharfTrees.trees.map(tree => {
    const measurements = rinconDiameters.get(tree[0]);
    return measurements ? [...tree.slice(0, 5), ...measurements] : tree;
  });
  const trees = registerStreetCrowns({ ...wharfTrees, classes: [...wharfTrees.classes, 'fan-palm'], trees: [...surveyedTrees, ...parkCanopy.filter(tree => tree[3] === 2), ...canopy, ...upperFortTrees, visitorTree, ...PIER45_PLAZA_TREES, ...PLAZA_TREES, ...RAINBOW_TREES, ...MARINE_DRIVE_TREES, ...oldMasonTrees(fromUV), ...ballparkPalms] });
  const parkForms = (pioneerPark.forms ?? ['upright-broadleaf', 'spreading-broadleaf']).map(name => trees.classes.indexOf(name));
  for (const [id, x, z, form, height, width] of pioneerPark.rows) {
    trees.trees.push([id, x, z, parkForms[form - 1], height, width, undefined, width, 0]);
  }
  yield;
  const detail = prepareStreetDetail({
    markings: rawMarkings,
    furniture: rawFurniture,
    signs: rawSigns,
  });
  yield;
  // (no signal pole or sign post on the asphalt: street-fixes/poles-off-road.mjs)
  const { markings: corrected } = detail, { furniture, signs } = yield* clearPolesSteps(detail, roads);
  yield;
  // (after the last correction: from here on the street corners are read, not changed)
  const markings = { ...corrected, junctions: packJunctions(corrected.junctions, roads.edges) };
  // Filter after local additions and corrections, before both rendering and collision indexing.
  yield;
  const clearTreeSite = createTreeClearance(roads, markings, groundAt);
  yield;
  const standing = [];
  for (const [i, row] of trees.trees.entries()) {
    if (i && i % STEP_TREES === 0) yield;
    if (clearStreetTree(clearTreeSite, row, trees.classes) && !inBridgeWay(row[1], row[2])) standing.push(row);
  }
  trees.trees = standing;
  yield;
  // The Presidio's forest is drawn by its own module (presidio/forest.js); here its trunks stop a car. (params: the address, where
  // the game is not there yet to write its level into it)
  const props = yield* packedPropsSteps({ furniture, trees: hasForest(params) ? { ...trees, trees: [...trees.trees, ...forestProps()] } : trees, signs });
  yield;
  return { lawns, trees, markings, furniture, signs, props, clearTreeSite, intersections: makeIntersections(roads, signals, markings, furniture) };
}

