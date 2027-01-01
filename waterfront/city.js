import { clearHighwayTile } from './highway/tile.js';
import { lombardRibbonDrop } from './lombard/site.mjs';
import { createBatteryRestaurant } from './embarcadero/battery-restaurant.js';
import {createPierNineteenGate} from './embarcadero/pier-nineteen-gate.js';
import {archCut,archRelief} from './embarcadero/pier-nineteen-gate-site.mjs';
import {createPierNineteenSouth} from './embarcadero/pier-nineteen-south.js';
import {pier19Cut,pier19Relief} from './embarcadero/pier-nineteen-south-site.mjs';
import {createPierSeventeenGable} from './embarcadero/pier-seventeen-gable.js';
import {gableCut,gableRelief} from './embarcadero/pier-seventeen-gable-site.mjs';
import {createPierSeventeen} from './embarcadero/pier-seventeen.js';
import {pier17Cut,pier17Relief} from './embarcadero/pier-seventeen-site.mjs';
import { gradeLincolnTile, lincolnRoadGrade } from './city-surfaces/lincoln.mjs';
import { crossingRibbonDrop } from './soma-streets/crossing.mjs';
import { gradeTelegraphTile } from './city-surfaces/telegraph.mjs';
import { gradeBenchTile } from './city-surfaces/road-bench.mjs';
import { smoothStreetTile } from './city-surfaces/street-grade.mjs';
import { gradesTile } from './highway/index.mjs';
import { isLevelled, keepSmallWhere, levelTile, tileIdAt } from './road-level/index.mjs';
import { lowerFootings } from './road-level/footings.mjs';
import { raiseWalls } from './road-level/raised-houses.mjs';
import { prepareTelegraphMesh } from './city-surfaces/telegraph-render.js';
import { gradePotreroTile, potreroRoadGrade } from './city-surfaces/potrero.mjs';
import { openWharfWater } from './marine-drive/wharf-water.js';
import { correctSomaCollider } from './soma-streets/grade.mjs';
import { createThirdCrosswalkFinish } from './soma-streets/crosswalk-finish.js';
import { installThirdStreetPaint } from './soma-streets/transit-lane.js';
import { wornJunctionPaint } from './city-surfaces/road-paint.js';
import { correctSomaTile } from './soma-streets/frontages.js';
import { correctBryantCollider } from './bay-bridge/bryant-grade.mjs';
import { correctBryantTile } from './bay-bridge/bryant-render.js';
import { trimBayApproachTile } from './bay-bridge/approach-render.js';
import {clubShopIds} from './hyde-pier/clubs-site.mjs';
import {haslettShopIds} from './hyde-pier/visitor-site.mjs';
// The real San Francisco city for the waterfront drive, drawn from the game's own world files.
//
// What it draws, all through the game's render code (src/render/):
//  - Streamed 500 m tiles (tile-streamer.ts): terrain, paved road ribbons and footprint
//    buildings with the procedural facade shader (lit windows, frames, relief) and the bounded
//    near-street building detail layer. Ground on the water plane is dropped, so the
//    atmosphere owner's sea shows through.
//  - The far skyline (far-layer.ts): one simplified 2.5 km cell per draw, masked out under
//    the streamed tiles, loaded nearest first. A GPU keeps the whole skyline, as the game
//    does; a software renderer keeps a capped budget.
//  - The placed landmark models (landmarks.json: Ferry Building, both bridges, Palace of Fine
//    Arts, Coit Tower and the rest near the route), with the baked buildings they replace
//    hidden near and far, and the placed-massing stand-in while a model loads.
//
// What it leaves to others: sky, sun, lights, fog and sea (the atmosphere owner); lane
// markings, street lamps and furniture on the route (the route owner). The road ribbons keep
// their kerbs but lose their painted dashes, and no street lamps, trees or street detail are
// placed from the road graph.
//
// Files: absolute /city-assets/ URLs (the game's public/ folder, served there). No other
// network use. Coordinates: metres, origin the Ferry Building clock tower, +x east, -z north.
import { BUSINESS_SHOPS } from './businesses/views.mjs';
import { buildUnionIronWorks, unionIronWorksParcel } from './businesses/pier-70/union-iron-works.js';
import { cutPierHalfConnector } from './south-waterfront/pier-half-passage-tile.mjs';
import { createAgricultureTile } from './embarcadero/agriculture-tile.mjs';
import { createAgricultureFront } from './embarcadero/agriculture-front.js';
import { createHotelCornerTile } from './embarcadero/hotel-corner-tile.mjs';
import { createHotelCornerFront } from './embarcadero/hotel-corner-front.js';
import { createPierEntryFront } from './embarcadero/pier-entry-front.js';
import { pierEntryTileOptions } from './embarcadero/pier-entry-relief.mjs';
import { createCanneryNorth } from './embarcadero/cannery-north.js';
import { canneryCut, canneryRelief } from './embarcadero/cannery-north-site.mjs';
import { createJeffersonDisplay } from './embarcadero/jefferson-display.js';
import { displayCut, displayRelief } from './embarcadero/jefferson-display-site.mjs';
import { createPierWingTile } from './embarcadero/pier-wing-tile.mjs';
import {createPierFifteenNorthWing} from './embarcadero/pier-fifteen-north.js';
import {cutNorthWing,northWingRelief} from './embarcadero/pier-fifteen-north-site.mjs';
import {createPierFifteenGate} from './embarcadero/pier-fifteen-gate.js';
import {gateCut,gateRelief} from './embarcadero/pier-fifteen-gate-site.mjs';
import {createPierFifteenWing} from './embarcadero/pier-fifteen.js';
import {planPierFifteenCut,mountPierFifteenRelief} from './embarcadero/pier-fifteen-site.mjs';
import {createPierNineNorth} from './embarcadero/pier-nine-north.js';
import {planPierNineNorthCut,mountPierNineNorthRelief} from './embarcadero/pier-nine-north-site.mjs';
import {createPierNineSouth} from './embarcadero/pier-nine-south.js';
import {planPierNineSouthCut,mountPierNineRelief} from './embarcadero/pier-nine-south-site.mjs';
import { createPierWingFront } from './embarcadero/pier-wing-front.js';
import { createDavisEastTile } from './embarcadero/davis-east-tile.mjs';
import { createDavisEastFront } from './embarcadero/davis-east-front.js';
import { createHarborOfficeTile } from './embarcadero/harbor-office-tile.mjs';
import { createHarborOfficeFront } from './embarcadero/harbor-office-front.js';
import { anglerRegistration, createAnglerTile } from './embarcadero/harbor-dining-tile.mjs';
import { createHarborDiningFront } from './embarcadero/harbor-dining-front.js';
import { addHillstone, hillstoneParcel, hillstoneShop } from './businesses/hillstone/exterior.js';
import hillstoneCanopies from './businesses/hillstone/fitted-canopies.json' with {type:'json'};
import { buildPowerhouse } from './businesses/pier-70/powerhouse.js';
import { splitPowerhouse, eastId as powerhouseId } from './businesses/pier-70/powerhouse-site.mjs';
import { shortenPowerhouseHull } from './businesses/pier-70/powerhouse-far.js';
import * as THREE from 'three';
import { addAudiffred, audiffredParcel, boulevardRegistration } from './city-facades/audiffred/building.js';
import { openCoffeeFloor } from './city-facades/mira/floor-ground.js';
import { addMira } from './city-facades/mira/index.js';
import { cafeId, formerBuildings as oldMiraSite } from './city-facades/mira/site.mjs';
import { createPhotoFacades, photoShopIds } from './city-facades/index.js';
import { HERO_STOREFRONT_IDS as haightShopIds } from './haight-street/sites.mjs';
import { cowellWarehouseId } from './city-facades/saigonese.js';
import { correctPresidioTile } from './presidio/pavement.js';
import { correctStreetWidthTile } from './street-fixes/street-width-ribbons.js';
import { wharfPlanePrototype, planeSprayTexture } from './pier45/skystar-planes.js';
import { StreetDetailLayer } from '../src/render/street-detail.ts';
import { TAKEN_OUT } from './street-fixes/poles-off-road.mjs';
import { setArmLettering } from '../src/render/street-furniture.ts';
import { magnoliaPrototype, magnoliaSprayTexture } from './soma-streets/magnolia.js';
import { installStreetCrowns, nearestTrees } from './street-canopy/tree-crowns.js';
import { FoliageLayer } from '../src/render/foliage.ts';
import { passCullFor } from '../src/render/pass-cull.ts';
import landmarksDoc from '../content/landmarks.json';
import { looseAssets } from '../src/io/assets.ts';
import { replaceLandmarkWorld } from '../src/io/landmark-world.ts';
import { TileStreamer } from '../src/render/tile-streamer.ts';
import { omitMarinProxy } from './city/marin-proxy.js';
import { FarLayer } from '../src/render/far-layer.ts';
import { farBudgetFor, STREET_SKYLINE, streetView } from './city/far-budget.js';
import { markLoad } from './load-time/timings.js';
import { LandmarkLayer } from '../src/render/landmark-layer.ts';
import { LandmarkFallbacks } from '../src/render/landmark-fallback.ts';
import { landmarkRenderReplacements } from '../src/render/landmark-replacements.ts';
import { filterLandmarkHulls } from '../src/render/landmark-mask.ts';
import { createPalaceGrounds, createExhibitionHall, exhibitionBuildings, palaceBasinGrade, lagoonMesh } from './palace/grounds.js';
import { addPalaceFigures } from './palace/figures.js';
import { weatherPalace } from './palace/weathering.js';
import { ModelRegistry } from '../src/render/model-registry.ts';
import { createTileLoader } from '../src/render/gltf-loader.ts';
import { loadPalmModels, palmFiles, palmTiersSeen } from '../src/render/palm-models.ts';
import { expectPalmModels, PALM_TIER_M } from '../src/render/street-trees.ts';
import { createNightMaterials } from '../src/render/props.ts';
import { waitForSurfaceMaps } from './air-perf/texture-gate.js';
import { settleShare } from './air-perf/ready.js';
import { takeOver, whenDrawn } from './air-perf/hand-over.js';
import { handheldStreetMaps } from './device-profile.mjs';
import { loadSurfaceTextures } from '../src/render/surface-textures.ts';
import { loadFacadeTextures } from '../src/render/facade-textures.ts';
import { NightLights } from '../src/render/lights.ts';
import { markParkTerrain, projectParkOverview } from './golden-gate-park/terrain-material.js';
import { parkShapes, tintParks } from '../src/render/parks.ts';
import { NORTH_PIER_BUILDINGS } from './south-waterfront/north-piers.js';
import { installSteepGround } from './landscape/steep-ground.mjs';
import { createGroundCover, installNearCover, installFarCover } from './city/ground-cover.js';
import { fcUniforms } from '../src/render/materials.ts';
import { setGpuMaterialsEnabled } from '../src/render/node-materials.ts';
import { disposeObject } from '../src/render/tile-streamer.ts';
import { createCityMaterials, weatherLook, DEFAULT_LOOK } from './city/surface.js';
import { loadWindowAtlas } from '../src/render/window-atlas.ts';
import { removeStalePierBuildings } from './world.mjs';
import { replaceBallparkCollider } from './ballpark/records.mjs';
import { replaceFortPointCollider } from './fort-point/index.mjs';
import { addJapantown } from './district-landmarks/japantown.js';
import { addPeacePlaza } from './real-halls/peace-plaza.js';
import { addBazaars, addDragonGateTablet } from './district-landmarks/chinatown.js';
import { attachFortPoint } from './fort-point/render.js';
import { finishGoldenGateSet, hillForest } from './golden-gate-set/index.js';
import { growPlantings } from './golden-gate-set/planting.js';
import { airStreamLead, hillLead } from './gg-air/stream-lead.js';
import { createHillView, onePlace } from './gg-air/hill-view.mjs';
import { correctMarineDriveCollider } from './marine-drive/index.mjs';
import { correctMarineDriveGltf, correctMarineDriveLandmark } from './marine-drive/render.js';
import { courseGradeAt } from './city-surfaces/course-grade.mjs';
import { TerrainCache, conformSteps } from './city/terrain.js';
import { deckLift, streetTerrainGrade } from './crossings/streets.mjs';
import { northWaterfrontGrade } from './landscape/north-grades.mjs';
import { openSlipTile } from './embarcadero/pier-fifteen-slip.mjs';
import { correctBayBridge } from './bay-bridge/bridge.js';
import { stabilizeTower } from './city/tower-detail.js';
import { dressCoitTower } from './coit-park/tower-detail.js';
import { dressBasilica } from './city/dolores-basilica.mjs';
import { ONE_MARKET_RECORDS, buildOneMarket } from './city/one-market.mjs';
import { dressCathedral } from './city/grace-cathedral.mjs';
import { RINCON_RESTAURANTS, addRinconRestaurants } from './bay-bridge/rincon-restaurants.js';
import { ferryArrival, loadFerryPreview } from './south-waterfront/ferry-arrival.js';
import { placeLandmark } from '../src/render/landmarks.ts';
import { LIGHT_LANDMARKS, splitLandmarks, takeNearbyLandmarks } from './city/landmarks.js';
import { createFirstLandmarks } from './city/first-landmarks.js';
import { createCityAir } from './city-air/index.js';
import { oneWayIndex, markOneWay } from './city-air/center-line.mjs';
import { createStreetLife } from './street-life/index.js';
import { kerbTableSteps } from './street-life/plan.mjs';
import { inPieces } from './load-time/early-game.mjs';
import { parkedLevel } from './parked-share.mjs';
import { createFarCity } from './far-city/index.js';

import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { deferStartAssets, nearStreetAlone, nearStreetIn, smallPicture, smallWallsFirst } from './load-time/index.js';
import { FIRST_M } from './load-time/near-first.mjs';
import { usedAt } from './load-time/used-at.mjs';
import { storefrontNames as arguelloStorefrontNames } from './arguello/site.mjs';
export { CITY_ASSET_ROOT };
const WORLD = 'sf';
const TILE_DIR = `tiles/${WORLD}/`;
const TILE_BASE = `${CITY_ASSET_ROOT}${TILE_DIR}`;

/** Full-detail tiles around the car while driving (the game uses 600 m). */
export const TILE_RADIUS_M = 700;
/** Tiles this close to the spawn load before createCity resolves. */
const STARTUP_RADIUS_M = 320;
/** A start waits for the full tiles this close and the far cells within FAR_READY_M (settledNear). */
export const READY_RADIUS_M = FIRST_M;
export const FAR_READY_M = 1500;
const LATER_LANDMARKS_WAIT_MS = 20000;
const TILE_HYSTERESIS_M = 180;
/** Renderer fallback for aerial and cinematic views. */
export { farBudgetFor };
/** createCity waits at most this long for the spawn tiles and spawn landmarks. */
const STARTUP_TIMEOUT_MS = 20000;
/** Per-frame build budgets once driving: the tiles, the street detail (signs, junction paint, mast arms, trees), and the forests on the hills. */
const BUILD_BUDGET_MS = 3, DETAIL_BUDGET_MS = 2, TREES_BUDGET_MS = 3;
const SETTLE_BUILD_BUDGET_MS = 40;
/** The same while a place is chosen on the open map: its streets are built ahead (expect). */
const EXPECT_BUILD_BUDGET_MS = 10;
/** The budget of this frame (air-perf/ready.js): wide while the game waits for the city, and in play the same share of a slow frame,
 *  as far as the frame has time left for this kind of work (null: nothing is built in this frame). */
const buildMs = (kind, drivingMs) => {
  const airPhase = globalThis.__fcAirPhase;
  if (airPhase?.settling) return airPhase.draws ? null : SETTLE_BUILD_BUDGET_MS * settleShare(airPhase); // (draws: this frame draws a picture behind the start menu)
  const ms = drivingMs * (airPhase?.stretch ?? 1);
  return airPhase?.room ? airPhase.room(kind, ms) || null : ms;
};
/** Streaming looks ahead of the car by up to this far (a position's leadMax raises it, as flight does). */
const LEAD_MAX_M = 70;
const COLLIDER_KEEP_M = TILE_RADIUS_M + 900;

const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const minuteOfDay = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };

function setShadows(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.name || o.parent?.name || '';
    o.receiveShadow = true;
    o.castShadow = !/ground|road|pool|far/.test(name);
  });
}

/**
 * Start the shared street materials and files while the simulation is loading its road network.
 * after: a promise; the larger files the city first needs when it is built (the signal poles, the Ferry Building
 * preview) are asked for once it resolves, so they do not share the line with the files the world waits for
 * (load-time/after-downloads.mjs). handheld: a phone or tablet at Low (load-time/quality.js) gets small street
 * and wall pictures. sendLayer(texture): puts a layer of the walls' full pictures on the graphics chip, one a frame.
 */
export function loadCityAppearance({ heightFog = false, ferryStart = false, handheld = false, after = null, sendLayer = null } = {}) {
  const later = load => after ? Promise.resolve(after).then(load) : load();
  setGpuMaterialsEnabled(false);
  const assets = looseAssets(CITY_ASSET_ROOT);
  // Overlap the tile directory with the world download and the city build.
  const tileIndex = assets.json(TILE_DIR + 'manifest.json').catch(() => null);
  const query = new URLSearchParams(globalThis.location?.search ?? '');
  const low = query.get('quality') === 'low';
  // Tar, repaving, oil and grit on the asphalt; not at Low (phones). ?roadWear=0 shows the plain road.
  const materials = createCityMaterials({ heightFog, streetWear: !low && query.get('roadWear') !== '0', agedRoads: query.get('roadAge') !== '0', wallLight: !low && query.get('wallLight') !== '0' });
  const crosswalkFinish = createThirdCrosswalkFinish();
  // (a small copy stands in for some pictures until the whole file is here: load-time/small-pictures.mjs)
  const bytes = path => smallPicture(path, () => assets.bytes(path)) ?? assets.bytes(path);
  const shared = materials.shared;
  // Install these patches before the scans and atlas wrap the same shared shaders.
  installNearCover(shared.ground);
  if (!low) installSteepGround(shared.ground);
  const transitPaint = installThirdStreetPaint(shared);
  // (a phone reads less for each pixel: anisotropy 2, and plain streets unless ?streetGrain=1 asks for their color
  // pictures: device-profile.mjs)
  const tier = handheld ? 'low' : 'high', anisotropy = handheld ? 2 : 8;
  const surfaces = loadSurfaceTextures(shared, bytes, { anisotropy, tier, maps: handheld ? handheldStreetMaps(query) : 'all', waitForMaps: waitForSurfaceMaps, onAsphaltAlbedo: crosswalkFinish.setScan });
  // (?wallPictures=0 leaves the painted walls: one build shows what the pictures of the walls cost a device)
  const facadeKit = loadFacadeTextures(shared, bytes, { anisotropy, tier: query.get('wallPictures') === '0' ? 'none' : tier, sendLayer: smallWallsFirst() ? sendLayer : null });
  void facadeKit.ready.then(r => { if (r.error) console.warn('[city] facade kit', r.error); });
  const windowAtlas = loadWindowAtlas(shared, bytes, { anisotropy: 8, tier: low ? 'low' : 'high' });
  const loader = createTileLoader();
  // (phones keep the name plates of the signal arms plain: no lettering pictures)
  setArmLettering(!low);
  const preview = ferryStart ? later(() => loadFerryPreview(loader)) : null;
  return { assets, tileIndex, preview, materials, crosswalkFinish, transitPaint, surfaces, facadeKit, windowAtlas, loader };
}

/**
 * Build the city around `initialPosition` ({x, z}, optional y, speed, heading) and resolve
 * once the spawn's tiles and nearest landmarks are in `scene` (or after a timeout).
 * groundHeight(x, z): the route's height in its driving corridor; nearby terrain and road
 * surfaces move to it (small mismatches only).
 * options.rest(): waited for between its parts, where given (load-time/early-game.mjs: the first page makes the city beside itself).
 * Resolves { update(position, dt), setWeather(id), info(), dispose() }.
 */
export async function createCity(scene, initialPosition, groundHeight, options = {}) {
  if (!scene || typeof scene.add !== 'function') throw new TypeError('createCity: scene must be a THREE.Scene or Object3D');
  setGpuMaterialsEnabled(false);
  const root = new THREE.Group(), rest = options.rest ?? (() => undefined);
  root.name = 'waterfront-city';
  scene.add(root);

  const { assets, tileIndex, materials, crosswalkFinish, transitPaint, surfaces, facadeKit, windowAtlas, loader } =
    options.appearance ?? loadCityAppearance({ heightFog: options.heightFog === true });
  const manifest = (await tileIndex) ?? await assets.json(`${TILE_DIR}manifest.json`);
  const spawn = { x: finite(initialPosition?.x), z: finite(initialPosition?.z) };
  const { spawn: spawnLandmarks, rest: laterLandmarks } = splitLandmarks(landmarksDoc, spawn);
  const ferry = ferryArrival(root, loader, spawnLandmarks.some(l => l.entry.id === 'ferry-building'), setShadows, options.appearance?.preview);
  if (options.appearance?.preview) options.appearance.preview = null;
  const focus = { x: spawn.x, z: spawn.z, dirX: 0, dirZ: -1, lastX: spawn.x, lastZ: spawn.z };
  // Each collider gets the world's own record replacements (replaceLandmarkWorld, as the game
  // and the route's sim world do): authored landmark parts, and footprint records cut where
  // they span a street. The streamer cuts the baked meshes to the same pieces.
  const streetSpans = [];
  const authored = new Map();
  const replaceRecords = (collider) => {
    try {
      const out = replaceLandmarkWorld([splitPowerhouse(collider, streetSpans)], WORLD);
      for (const r of out.landmarkReplacements ?? []) {
        if (r.kind === 'street-span') { if (!streetSpans.some((s) => s.id === r.id)) streetSpans.push(r); }
        else if (!authored.has(r.id)) authored.set(r.id, r);
      }
      return correctSomaCollider(correctBryantCollider(correctMarineDriveCollider(replaceFortPointCollider(replaceBallparkCollider(removeStalePierBuildings(out.tiles[0] ?? collider))))));
    } catch (err) {
      console.warn(`[city] ${collider.tileId}: records kept as surveyed (${err instanceof Error ? err.message : String(err)})`);
      return correctSomaCollider(correctBryantCollider(correctMarineDriveCollider(collider)));
    }
  };
  // A tile with level streets (road-level/) takes every street grade in the order of world.mjs, so that the
  // drawn ground is the driven one; on the others the two road grades below come on top, as before.
  const drawnTile = tile => isLevelled(tile.tileId)
    ? levelTile(gradeBenchTile(gradeLincolnTile(gradePotreroTile(gradeTelegraphTile(smoothStreetTile(tile))))), tile.ground)
    : gradeBenchTile(gradeTelegraphTile(tile));
  // (the slip beside Pier 15 last: its water is water in the drawn ground too)
  const cityTile = collider => openSlipTile(drawnTile(replaceRecords(collider)), { heights: false });
  const roadGrade = (x, z, h) => isLevelled(tileIdAt(x, z)) ? h : lincolnRoadGrade(x, z, potreroRoadGrade(x, z, h));
  const terrain = new TerrainCache({
    manifest,
    tile: options.packTile, // (from the street pack in memory; the tile's own file when that does not have it)
    load: (file) => assets.json(TILE_DIR + file),
    routeHeight: typeof groundHeight === 'function' ? (x,z)=>palaceBasinGrade(x,z,groundHeight(x,z)) : null,
    // (the race course grade last: its samples are drawn where the car drives, however far they moved)
    authoredHeight: (x, z, h) => courseGradeAt(x, z, palaceBasinGrade(x,z,roadGrade(x,z,streetTerrainGrade(x, z, northWaterfrontGrade(x, z, h))))),
    transform: cityTile,
  });
  const shared = materials.shared;
  // Roofs, wall palette, far windows, dark streets and trees as seen from the air (city-air/).
  const air = createCityAir(shared);
  // Bays, cornices, garages, stairs, shopfronts, parked cars and street trees (street-life/).
  const life = createStreetLife(root, { parkedLevel: parkedLevel(), standing: options.standingNow, seated: options.standing, groundFloors: new URLSearchParams(globalThis.location?.search ?? '').get('quality') !== 'low', roads: options.roads, clearTreeSite: options.clearTreeSite, ground: (x, z) => terrain.height(x, z), groundReady: (x, z) => terrain.map.has(terrain.idAt(x, z)), streetJson: options.streetJson, occupied: options.parkedTaken, looks: options.parkedLooks, colliders: terrain.map, water: (x, z) => terrain.water(x, z) });
  if (options.roads) await inPieces(kerbTableSteps(options.roads), rest);
  await rest();
  // Ground that is not road, sidewalk, plaza or building grows grass and scrub (city/ground-cover.js).
  const cover = createGroundCover({ roads: options.roads, cells: options.buildingCells });
  await rest();
  const foliage = options.streetJson ? new FoliageLayer('near', wharfPlanePrototype, planeSprayTexture(), {prototype:magnoliaPrototype, map:magnoliaSprayTexture()}) : null;
  await rest();
  /** Meters to the nearest street tree of each kind. */
  const nearest = foliage && options.streetJson('street-trees.json').then((table) => nearestTrees(table, spawn));
  // Street-tree crowns: generated at once, then the tree models (public/models/vegetation) when they arrive.
  if(foliage) void installStreetCrowns(foliage, CITY_ASSET_ROOT, { cards: new URLSearchParams(globalThis.location?.search ?? '').get('quality') !== 'low', nearest });
  await rest();
  // View culling at each screen render (src/render/pass-cull.ts): street detail and trees per instance and
  // per pass, and the whole scene's sub-pixel meshes and shadows that cannot reach the view.
  const passCull = scene.isScene ? passCullFor(scene, { detail: true }) : null;
  if(foliage && passCull) foliage.usePassCull(passCull);
  const grassDetail=foliage && new THREE.TextureLoader().load(new URL('./landscape/turf-detail.webp',import.meta.url).href);
  if(grassDetail){ grassDetail.wrapS=grassDetail.wrapT=THREE.RepeatWrapping; grassDetail.anisotropy=8; }
  const detail = foliage && new StreetDetailLayer({
    paintForCell: (junctions, base) => wornJunctionPaint(crosswalkFinish.materialFor(junctions, base)),
    surfaces:options.footSurfaces, grassDetail,
    foliage, base: TILE_DIR, json: options.streetJson, ground: groundHeight, standing: options.standing,
    materials:shared, roads:options.roads, signals:options.intersections.controls, takenOut:TAKEN_OUT,
    // Boudin's street face supplies its own fascia and awnings.
    extraNames:arguelloStorefrontNames(),
    customShopIds:new Set(["sf-ae62b91fc41c","sf-424e4dcb1f47",...photoShopIds,hillstoneShop,cafeId,boulevardRegistration,anglerRegistration,...BUSINESS_SHOPS,...haslettShopIds,...clubShopIds,...haightShopIds,"sf-ecae05beb27c","sf-08131d3fc07f","sf-34ec7502007b","sf-5dac04633f60","sf-1b5705ef3b24","sf-f1917c7fe94d","sf-f0731b08ff54"]),
    colliders:terrain.map,
    passCull:passCull ?? undefined,
    whenDrawn, rest,
  });
  if(detail){
    root.add(detail.group,foliage.group);
    options.breakables?.attach({topple:(p,dx,dz)=>detail.topple(p,dx,dz), reset:()=>detail.resetFallen()});
    void detail.load();
  }

  // GLB palms (public/models/vegetation/palm-*.glb): the street places its palms when their files are here; a file that
  // cannot be had brings the procedural palms. The loading picture waits for the tiers that it would show (palmTiersSeen),
  // so nobody sees a palm change, or a street without its palms.
  let palmsSettled = !detail;
  if (detail) {
    expectPalmModels();
    void nearest.catch(() => ({})).then(({ palm: feather = Infinity, 'fan-palm': fan = Infinity }) => {
      for (const [species, metres] of Object.entries({ feather, fan })) for (const tier of [0, 1, 2]) usedAt(palmFiles(species, tier), palmTiersSeen(metres).includes(tier) ? 0 : metres, { reach: PALM_TIER_M[tier], light: tier === 0 });
      return loadPalmModels((url) => loader.loadAsync(url), CITY_ASSET_ROOT, { feather, fan });
    }).then(() => { palmsSettled = true; });
  }
  const districtFile = TILE_DIR + (manifest.layers?.districts ?? 'districts.json');
  const districts = await (options.streetJson ? options.streetJson(districtFile) : assets.json(districtFile)).catch(() => null);
  const parks = parkShapes(districts);
  await rest();

  // Window light and street wetness ease toward the weather's look.
  const look = { ...DEFAULT_LOOK };
  const target = { ...DEFAULT_LOOK };
  fcUniforms.fcWet.value = look.wet;
  fcUniforms.fcNight.value = look.night;
  const lights = new NightLights();
  lights.setNight(look.night);
  // A tile's glb waits for its collider and its neighbours' (building detail, paving drape
  // and the route conform read them); all fetches run together.
  const turns = new MessageChannel(), waiting = [];
  turns.port1.onmessage = () => waiting.shift()?.();
  const nextTurn = () => new Promise((done) => { waiting.push(done); turns.port2.postMessage(0); });
  const loadTile = async (url) => {
    const id = url.slice(TILE_BASE.length).replace(/\.glb$/, '');
    const [gltf] = await Promise.all([loader.loadAsync(url), ...terrain.around(id).map((n) => terrain.ensure(n))]);
    trimBayApproachTile(id,gltf.scene);
    correctSomaTile(id,gltf.scene,terrain.map);
    correctBryantTile(id,gltf.scene,terrain.map.get(id)?.ground);
    correctMarineDriveGltf(id,gltf.scene,terrain.map.get(id)?.ground);
    // (the ground of nine tiles is laid here: one a turn, so that frames are drawn in between)
    for (const n of terrain.around(id)) if (keepSmallWhere(terrain.map.get(n)?.ground, terrain.authoredHeight)) await nextTurn();
    prepareTelegraphMesh(gltf.scene, terrain.map.get(id)?.ground, (x, z) => terrain.map.get(terrain.idAt(x, z))?.ground);
    if (gradesTile(id)) clearHighwayTile(gltf.scene);
    return gltf;
  };
  const conformed = { tiles: 0, vertices: 0 };
  const isSurface = (m) => m === shared.ground || m === shared.road || m === shared.roadUv || m === shared.freewayUv;
  const oneWay = oneWayIndex(options.roads?.edges ?? []);
  // Steps: the streamer runs them inside its frame budget, before the tile is drawn.
  const prepareTile = function* (group) {
    const fields=Array.from(terrain.map.values(),tile=>tile.ground).filter(Boolean);
    const pavement=correctPresidioTile(group,fields);
    if(pavement.removed)conformed.masonPavement=pavement;
    correctStreetWidthTile(group,fields);
    group.updateMatrixWorld(true);
    yield;
    let moved = 0;
    const surfaces = [];
    group.traverse((o) => { if (o.isMesh && !Array.isArray(o.material) && isSurface(o.material)) surfaces.push(o); });
    for (const o of surfaces) {
      const pavement = o.material !== shared.ground;
      const groundRoad = o.material === shared.road || o.material === shared.roadUv;
      moved += yield* conformSteps(o.geometry, o.matrixWorld, (x, z, y) => {
        const delta = terrain.deltaAt(x, z);
        const drop = groundRoad ? crossingRibbonDrop(x, z, y + delta, terrain.height) : 0;
        return delta + drop + (groundRoad ? lombardRibbonDrop(x, z) : 0) + (pavement ? deckLift(x, z, terrain.height) : 0);
      });
      if (o.material === shared.roadUv) markOneWay(o.geometry, o.matrixWorld, oneWay);
      if (group.name === 'tile:t0_1' && o.material === shared.ground) openCoffeeFloor(o.geometry,o.matrixWorld);
      yield;
    }
    if (moved) { conformed.tiles++; conformed.vertices += moved; }
    options.onTilePrepared?.(group);
    setShadows(group);
    for (const front of [agriculture, hotelCorner, davisEast, ...bulkhead, angler, office]) {
      yield;
      front.mount(group);
    }
  };

  let far = null;
  const softwareBudget = farBudgetFor(options.rendererName);
  const local = streetView(new URLSearchParams(globalThis.location?.search));
  const farBudget = local ? (softwareBudget ? {...STREET_SKYLINE, maxCells: softwareBudget.maxCells} : STREET_SKYLINE) : softwareBudget;
  // Past the streamed tiles: windows, tower finishes, roofs, streets, trees and shade on the far hulls (far-city/).
  const farCity = createFarCity({ software: Boolean(softwareBudget) });
  const facades = createPhotoFacades(root);
  const agriculture = createAgricultureTile(createAgricultureFront);
  agriculture.setNight(look.night);
  const hotelCorner = createHotelCornerTile(createHotelCornerFront);
  hotelCorner.setNight(look.night);
  const pierSky=scene.getObjectByName('atmosphere-sky')?.material.uniforms;
  const bulkhead=[
    createPierWingTile(()=>createPierWingFront(pierSky)),
    createPierWingTile(()=>createCanneryNorth(groundHeight),{planCut:canneryCut,deferCut:true,mountRelief:canneryRelief}),
    createPierWingTile(()=>createJeffersonDisplay(groundHeight),{planCut:displayCut,deferCut:true,mountRelief:displayRelief}),
    createPierWingTile(()=>createPierFifteenNorthWing(pierSky,terrain.height),{planCut:cutNorthWing,deferCut:true,mountRelief:northWingRelief}),
    createPierWingTile(()=>createPierFifteenGate(terrain.height),{planCut:gateCut,deferCut:true,mountRelief:gateRelief}),
    createPierWingTile(()=>createPierFifteenWing(pierSky),{planCut:planPierFifteenCut,deferCut:true,mountRelief:mountPierFifteenRelief}),
    createPierWingTile(()=>createPierNineNorth(pierSky),{planCut:planPierNineNorthCut,deferCut:true,mountRelief:mountPierNineNorthRelief}),
    createPierWingTile(createPierNineSouth,{planCut:planPierNineSouthCut,deferCut:true,mountRelief:mountPierNineRelief}),
    createPierWingTile(()=>createPierEntryFront(pierSky),pierEntryTileOptions),
    createPierWingTile(()=>createPierSeventeen(pierSky,terrain.height),{planCut:pier17Cut,deferCut:true,mountRelief:pier17Relief}),
    createPierWingTile(()=>createPierNineteenSouth(terrain.height),{planCut:pier19Cut,deferCut:true,mountRelief:pier19Relief}),
    createPierWingTile(()=>createPierNineteenGate(terrain.height),{planCut:archCut,deferCut:true,mountRelief:archRelief}),
    createPierWingTile(()=>createPierSeventeenGable(pierSky,terrain.height),{planCut:gableCut,deferCut:true,mountRelief:gableRelief}),
  ];
  for (const front of bulkhead) front.setNight(look.night);
  const davisEast = createDavisEastTile(createDavisEastFront);
  davisEast.setNight(look.night);
  const angler = createAnglerTile(createHarborDiningFront);
  angler.setNight(look.night);
  const office = createHarborOfficeTile(createHarborOfficeFront);
  office.setNight(look.night);
  const batteryRestaurant = createBatteryRestaurant(groundHeight);
  root.add(batteryRestaurant);
  batteryRestaurant.userData.setNight(look.night);
  const visibleTiles = new Set();
  const streamer = new TileStreamer({
    parent: root,
    manifest,
    base: TILE_BASE,
    colliders: terrain.map,
    // No road graph: the road ribbons come from the tile glbs, and the graph's street lamps
    // and trees would duplicate the route's own furniture.
    roads: null,
    ground: terrain.height,
    hillWindows: new URLSearchParams(globalThis.location?.search ?? '').get('quality') !== 'low',
    materials: shared,
    night: createNightMaterials(),
    radius: STARTUP_RADIUS_M,
    hysteresis: TILE_HYSTERESIS_M,
    maxConcurrent: 3,
    loadGltf: loadTile,
    readySteps: prepareTile,
    // (a tile whose glb failed is built from its houses. Its own file also says how many stories each has: load-time/house-facts.mjs leaves that out)
    fallbackCollider: id => assets.json(`${TILE_DIR}${id}.collider.json`)
      .then(({ ground, buildings }) => cityTile({ tileId: id, ground, buildings })).catch(() => null),
    onReady: (group) => { life.ready(group); },
    // Steps: the streamer runs them inside its frame budget while a tile's glb is being built.
    *prepareBuildingGeometry(id, geometry, matrix, group, detailSources) {
      yield* terrain.fitSteps(geometry, matrix);
      yield* lowerFootings(geometry, matrix, terrain.map.get(id)?.ground, terrain.height);
      raiseWalls(id, geometry, matrix);
      cutPierHalfConnector(id, geometry, matrix);
      agriculture.prepare(id, geometry, matrix, group, detailSources);
      hotelCorner.prepare(id, geometry, matrix, group);
      davisEast.prepare(id, geometry, matrix, group);
      for (const front of bulkhead) front.prepare(id, geometry, matrix, group);
      angler.prepare(id, geometry, matrix, group);
      yield;
      office.prepare(id, geometry, matrix, group, detailSources);
      yield;
      yield* air.prepareSteps(id, geometry, matrix, group, detailSources);
      yield;
      life.prepare(id, geometry, matrix, group, detailSources);
    },
    onUnload(group) {
      agriculture.unload(group);
      hotelCorner.unload(group);
      davisEast.unload(group);
      for (const front of bulkhead) front.unload(group);
      angler.unload(group);
      office.unload(group);
      air.unload(group);
      life.unload(group);
    },
    onTileVisible: (id, visible) => {
      if (visible) visibleTiles.add(id); else visibleTiles.delete(id);
      far?.setTileVisible(id, visible);
      facades.setTileVisible(id, visible);
    },
    tintGround: (geo, m) => { if (parks.length) tintParks(geo, m, parks); },
    tintSteps: (geo, m) => cover.tintNearSteps(geo, m),
    // Read at each tile load; filled as colliders arrive (no effect on a streamer without spans).
    streetSpans,
  });

  air.attach(streamer, { foliage, ground: terrain.height, roads: options.roads, streetJson: options.streetJson, clearTreeSite: options.clearTreeSite });
  life.attach(streamer, { foliage });
  // (the pier fronts bring their own trim: south-waterfront/north-piers.js)
  streamer.hideFacadeDetails([cowellWarehouseId, ...NORTH_PIER_BUILDINGS]);

  // Landmarks: one shared model cache; the spawn's first, the rest after the spawn tiles.
  const registry = new ModelRegistry({
    load: async (url) => (await loader.loadAsync(CITY_ASSET_ROOT + url)).scene,
    clone: (o) => o.clone(true),
    fallback: () => new THREE.Group(),
    available: null,
  }, {});
  const landmarkSources = [...(options.replacedBuildings ?? []), ...exhibitionBuildings, ...RINCON_RESTAURANTS,...oldMiraSite, unionIronWorksParcel, audiffredParcel, hillstoneParcel, ...hillstoneCanopies, ...ONE_MARKET_RECORDS];
  await rest();
  const powerhouse=buildPowerhouse();
  root.add(buildUnionIronWorks(),powerhouse);
  await rest();
  options.footSurfaces?.add(powerhouseId,[powerhouse.getObjectByName('580 entrance stair treads')]);
  const neighborhoodLandmarks = new THREE.Group();
  neighborhoodLandmarks.name='Chinatown and Japantown';
  const districtMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78,side:THREE.DoubleSide});
  addJapantown(neighborhoodLandmarks,groundHeight,districtMaterial);
  addPeacePlaza(neighborhoodLandmarks,groundHeight,districtMaterial);
  addBazaars(neighborhoodLandmarks,groundHeight,landmarkSources,districtMaterial);
  setShadows(neighborhoodLandmarks);root.add(neighborhoodLandmarks);
  await rest();
  const oneMarket = buildOneMarket();
  root.add(oneMarket);
  const mira=addMira(root);
  const restaurants = addRinconRestaurants(root);
  const audiffred = addAudiffred(root);
  const hillstone = addHillstone(root);
  await rest();
  let bayBridge = null;
  // The forest of Mount Sutro and Twin Peaks: at a start among its trees the first picture waits for them.
  const hillTrees = hillForest(root);
  hillTrees.look(spawn);
  const landmarkSets = [];
  const hide = (ids) => streamer.hideBuildings(ids);
  // What the first picture of a start shows of them (options.landmarksInView; ./city/first-landmarks.js).
  let viewer = null; // (the camera of the last frame)
  const firstLandmarks = createFirstLandmarks({
    sites: [...spawnLandmarks, ...laterLandmarks], inView: options.landmarksInView,
    load: async (file) => (await loader.loadAsync(CITY_ASSET_ROOT + file)).scene,
    stand(entry, model, drawn) {
      if (disposed) return;
      const at = placeLandmark(entry, terrain.height);
      model.name = 'landmark-light:' + entry.id;
      model.position.set(at.x, at.y, at.z); model.rotation.y = at.rotationY; model.scale.setScalar(at.scale);
      setShadows(model);
      lights.track(model);
      lights.setNight(look.night);
      root.add(model);
      void takeOver(model, () => { for (const s of landmarkSets) s.fallbacks.retire(entry.id); drawn(); });
    },
    drop(model) { lights.untrack(model); model.removeFromParent(); disposeObject(model); },
  });
  if (globalThis.__fcAirPhase) globalThis.__fcAirPhase.landmarks = firstLandmarks.shows; // (air-perf/look-around.js isMissed)
  /** The camera stands at a start: the landmarks that it sees are asked for now, wherever they are. */
  function lookFrom(camera) {
    camera?.updateMatrixWorld();
    const seen = new Set(firstLandmarks.look(camera)), batch = laterLandmarks.filter((site) => seen.has(site));
    if (!batch.length) return;
    laterLandmarks.splice(0, Infinity, ...laterLandmarks.filter((site) => !seen.has(site)));
    void placeLandmarks(batch).catch((err) => { console.warn('[city] landmarks in view', err); for (const { entry } of batch) firstLandmarks.done(entry.id); });
  }
  hide([...landmarkSources.map(record => record.id),powerhouseId]);
  let disposed = false;
  await rest();
  const fortPoint = attachFortPoint({parent:root,hide,farSources:landmarkSources,onModel:setShadows});
  await rest();
  const placeLandmarks = async (picked) => {
    if (!picked.length) return [];
    // Ground and the replaced buildings come from the colliders around each site.
    await Promise.all(picked.flatMap(({ x, z }) => {
      const ids = new Set([-150, 150].flatMap((dx) => [-150, 150].map((dz) => terrain.idAt(x + dx, z + dz))));
      return [...ids].map((id) => terrain.ensure(id));
    }));
    if (disposed) return [];
    const doc = { version: 1, landmarks: picked.map((l) => l.entry) };
    const own = doc.landmarks.flatMap((e) => (authored.has(e.id) ? [authored.get(e.id)] : []));
    const replacements = landmarkRenderReplacements(doc, terrain.map.values(), own);
    for (const r of replacements) landmarkSources.push(...r.sources);
    const fallbacks = new LandmarkFallbacks(replacements, hide);
    setShadows(fallbacks.group);
    root.add(fallbacks.group);
    const terminal = doc.landmarks.find(l => l.id === 'ferry-building');
    if (terminal) ferry.place(terminal, terrain.height, fallbacks);
    for (const entry of doc.landmarks) firstLandmarks.light(entry);
    const layer = new LandmarkLayer(doc, registry, terrain.height, hide, (model) => {
      const id = model.name.slice('landmark:'.length), preview = id === 'ferry-building' && ferry.stage === 'preview';
      if(model.name==='landmark:palace-of-fine-arts') {
        palaceModel=model;weatherPalace(model);
        options.lagoonReflection?.setReflectors([model,palaceGrounds,galleryHall]);
      }
      if (preview) ferry.dress(model); else if (id === 'ferry-building') ferry.detail(model);
      stabilizeTower(model);
      dressCoitTower(model);
      dressBasilica(model);
      dressCathedral(model, terrain.height);
      correctMarineDriveLandmark(model);
      const finished = finishGoldenGateSet(model, hillTrees);
      if (model.name==='landmark:dragon-gate') addDragonGateTablet(model);
      if (model.name === 'landmark:bay-bridge-west') bayBridge = correctBayBridge(model);
      setShadows(model);
      lights.track(model);
      lights.setNight(look.night);
      void takeOver(model, () => { if (disposed) return; if (preview) ferry.detail(model); fallbacks.retire(id); if (finished) void finished.ready.then(() => firstLandmarks.done(id)); else firstLandmarks.done(id); }); // (`ready`: the bridge has its lanes, the tower its trees)
    });
    layer.update(minuteOfDay());
    root.add(layer.group);
    landmarkSets.push({ layer, fallbacks });
    return doc.landmarks.map((e) => `landmark:${e.id}`);
  };
  const galleryHall=createExhibitionHall(); root.add(galleryHall);
  let palaceModel=null,palaceGrounds=null,figureLoad=false;
  // Sky, water and park assets can be inspected independently on low graphics.
  const lagoon=lagoonMesh(options.lagoonMaterial ?? new THREE.MeshStandardMaterial({color:0x52766d,roughness:.43}));
  if(manifest.world==='sf')root.add(lagoon);
  function updatePalace(x,z) {
    const distance=Math.hypot(x+4818,z+824);
    if(!palaceGrounds && distance<1250 && terrain.map.has('t-10_-2')) {
      palaceGrounds=createPalaceGrounds(terrain.height,options.roads);root.add(palaceGrounds);
      options.lagoonReflection?.setReflectors([palaceModel,palaceGrounds,galleryHall]);
    }
    if(palaceGrounds){
      palaceGrounds.visible=distance<1650;
      if(palaceGrounds.visible)palaceGrounds.userData.grove.update(x,z);
    }
    if(palaceModel && !figureLoad && distance<380) {
      figureLoad=true;
      void addPalaceFigures(palaceModel,()=>disposed).then(()=>{
        if(!disposed)options.lagoonReflection?.setReflectors([palaceModel,palaceGrounds,galleryHall]);
      }).catch(error=>console.warn('[palace] sculptures',error));
    }
    const figures=palaceModel?.getObjectByName('Panama-Pacific Palace sculptures');
    if(figures)figures.visible=distance<440;
  }

  // The far skyline. One graphics program draws all of it, and it takes a slow computer long (issue 919: 8 to 20 s). So the layer is made here, and
  // the program is asked for with the start's first ones (skylineStandIn); its cells and its mask come later (startFar).
  const farLayer = (() => {
    const far = new FarLayer({
      manifest,
      base: TILE_BASE,
      load: (url) => loader.loadAsync(url),
      ground: terrain.height,
      within: () => (nearStreetAlone() ? FAR_READY_M : Infinity), // (the skyline behind them comes once the near street is in)
      budget: farBudget,
      tint: (geo, m, onLattice) => { tintParks(geo, m, parks, onLattice); markParkTerrain(geo, m, onLattice); cover.tintFar(geo, m, onLattice); farCity.tint(geo, m); },
      filterGeometry: (geo, m) => {
        const west = shortenPowerhouseHull(geo,m);
        const hulls = filterLandmarkHulls(west??geo, m, landmarkSources)??west;
        if(west&&hulls!==west)west.dispose();
        if (!options.surveyedMarin) return hulls;
        const terrain = omitMarinProxy(hulls ?? geo, m);
        if (terrain && hulls) hulls.dispose();
        return terrain ?? hulls;
      },
    });
    projectParkOverview(far.material);
    installFarCover(far.material);
    air.installFar(far.material);
    farCity.install(far.material);
    openWharfWater(far.material);
    return far;
  })();
  const startFar = () => {
    far = farLayer;
    farCity.load();
    for (const id of visibleTiles) far.setTileVisible(id, true);
    root.add(far.group);
    farKnown = landmarkSources.length;
    far.update(focus.x, focus.z);
    far.start();
  };

  // Startup: the spawn's tiles and landmarks first, then the full radius, the far skyline and
  // the other landmarks in the background.
  const startedAt = performance.now();
  const spawnKeys = placeLandmarks(spawnLandmarks).catch((err) => { console.warn('[city] spawn landmarks', err); return []; });
  let keys = null;
  void spawnKeys.then((k) => { keys = k; });
  const landmarksSettled = () => keys !== null && keys.every((k) => registry.status(k) !== 'loading');
  // The asphalt and concrete scans recompile the surface shaders: install them before the first frame.
  const startupDone = () => streamer.settled() && (deferStartAssets('landmarks') || landmarksSettled()) && (deferStartAssets('surfaces') || surfaces.state !== 'loading') && (deferStartAssets('facades') || facadeKit.state !== 'loading') && (deferStartAssets('palms') || palmsSettled);
  while (performance.now() - startedAt < STARTUP_TIMEOUT_MS) {
    streamer.update(spawn.x, spawn.z, 12);
    if (startupDone()) break;
    // (it slept 16 ms after every 12 ms of work: 0.3 to 0.5 s of a start. A sleep is for a file that is still on its way)
    await (streamer.building() ? rest() ?? nextTurn() : sleep(16));
  }
  const startupMs = Math.round(performance.now() - startedAt);
  if (!startupDone()) console.warn(`[city] startup timed out after ${startupMs} ms; streaming continues`);
  // The window atlas recompiles the building shader: have it in before the first frame (bounded wait).
  if (windowAtlas.state === 'loading' && !deferStartAssets('windows')) await Promise.race([windowAtlas.ready, sleep(3000)]);
  let startupFrames = 0;
  // The startup radius already contains the playable block. Issue the wider tile and
  // landmark work after its first frame so distant collider parses do not delay input.
  // Use actual surveyed positions. Long-range icons stay visible across the bay,
  // while individual museums and garages wait until a driver approaches them.
  let streamLandmarks = false;
  let lastLandmarkX = Infinity, lastLandmarkZ = Infinity;
  function approachLandmarks(x, z) {
    if (!laterLandmarks.length || Math.hypot(x - lastLandmarkX, z - lastLandmarkZ) < 100) return;
    lastLandmarkX = x;
    lastLandmarkZ = z;
    const batch = takeNearbyLandmarks(laterLandmarks, x, z);
    if (batch.length) void placeLandmarks(batch).catch(err => console.warn('[city] local landmarks', err));
  }
  function expandFrom(x, z) {
    streamer.radius = TILE_RADIUS_M;
    streamer.update(x + 21, z, 0); // A 20 m movement invalidates the streamer's selection.
    markLoad('city-wider');
    // (2026-12-04) The skyline starts with the wider tiles, not after the later landmarks: their collider
    // parses took 5 to 15 s, and for that time the menu had no skyline and unbuilt tiles had no stand-in.
    // A landmark placed after its far cell was built has its old hull taken out of that cell then.
    // The later landmarks (all further than SPAWN_LANDMARK_M) wait for what is near: their collider parses
    // and models took the main thread from the near tiles, whose first one came 25 s after the menu in a
    // software-rendered run. They start when the near city is in, or after LATER_LANDMARKS_WAIT_MS.
    const nearIn = new Promise((resolve) => { const until = performance.now() + LATER_LANDMARKS_WAIT_MS; afterNear = () => { if (nearNow() || performance.now() > until) { afterNear = null; resolve(); } }; });
    void spawnKeys.then(() => {
      if (disposed) return null;
      startFar();
      return nearIn;
    }).then(() => {
      if (disposed) return null;
      if (!local) return placeLandmarks(laterLandmarks);
      streamLandmarks = true;
      approachLandmarks(focus.lastX, focus.lastZ);
    }).catch(err => console.warn('[city] landmarks', err))
      .then(() => { markLoad('landmarks-placed'); if (!disposed && !far) startFar(); });
  }

  let expected = null; // (a place chosen on the map, that the player may go to at once: expect)
  const hillView = options.handheld ? null : createHillView(); // (a phone's memory has no room for a second place)
  let clockAt = 0, trimAt = 0, time = 0;
  let afterNear = null;
  // Buildings replaced after their far cell was built (a later landmark, a district built after the start, Fort
  // Point): their old hulls are taken out of the built cells when they are named (FarLayer.refilter).
  let farKnown = 0;
  const refilterFar = () => {
    if (!far || landmarkSources.length === farKnown) return;
    const added = landmarkSources.slice(farKnown);
    farKnown = landmarkSources.length;
    far.refilter((geo, m) => filterLandmarkHulls(geo, m, added));
  };
  const nearNow = () => streamer.radius === TILE_RADIUS_M && streamer.settledWithin(focus.lastX, focus.lastZ, READY_RADIUS_M) && (far?.settledWithin(focus.lastX, focus.lastZ, FAR_READY_M) ?? false);
  /** What stands on the near tiles: the details of the houses, what stands on the streets, the landmarks in view. */
  const nearParts = () => ({ houses: streamer.detailsSettled(), street: (detail?.settled() ?? true) && palmsSettled, landmarks: !firstLandmarks.missing, trees: hillTrees.stands(viewer) });
  const marked = { tiles: false, far: false, near: false }; // (load-time/timings.js: when the wider tiles and the skyline were in)
  return {
    frontageFootObstacles: angler.footObstacles,
    roadLight: materials.roadLight,
    /** The freeways' asphalt, for the highway through the Presidio (highway/view.js). */
    freewayAsphalt: shared.freewayUv,
    /** The survey buildings' wall shader, for the blocks built since (mission-bay/view.js). */
    buildingMaterial: shared.building,
    streetLife: life,
    /** Street-tree trunks near a point, nearest first. */
    trunksNear: (x, z, reach) => foliage?.trunksNear(x, z, reach) ?? [],
    treesPlaced: () => foliage?.placedCount ?? 0,
    /** Reads the street detail layers again (main.js, once the citywide street tables are in). */
    reloadStreetDetail: () => detail?.reload(),
    /** Once per frame with the car's position ({x, z}, optional y, speed, heading, leadMax) and dt in seconds. */
    update(position, dt, camera, tick=0, walker = null, filmTime = null) {
      if (disposed || !position) return;
      viewer = camera ?? viewer;
      ferry.updateMarket(walker, camera?.position);
      const x = finite(position.x, focus.x), z = finite(position.z, focus.z);
      if (startupFrames < 2) {
        startupFrames++;
        if (startupFrames === 2) expandFrom(x, z);
      }
      afterNear?.();
      if (streamLandmarks) approachLandmarks(x, z);
      refilterFar();
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 1 / 60;
      const mx = x - focus.lastX, mz = z - focus.lastZ, moved = Math.hypot(mx, mz);
      if (Number.isFinite(position.heading)) { focus.dirX = Math.sin(position.heading); focus.dirZ = -Math.cos(position.heading); }
      else if (moved > 0.05) { focus.dirX = mx / moved; focus.dirZ = mz / moved; }
      // Signed speed with a heading: a reversing car looks ahead behind itself.
      const speed = Number.isFinite(position.speed) ? position.speed : moved / step;
      const back = speed < 0 && Number.isFinite(position.heading) ? -1 : 1;
      focus.lastX = x; focus.lastZ = z;
      const leadMax = Number.isFinite(position.leadMax) && position.leadMax > 0 ? position.leadMax : LEAD_MAX_M;
      const lead = Math.min(leadMax, Math.abs(speed) * 2.2) * back;
      const air0 = airStreamLead(camera, groundHeight); // gg-air: cameras high in the air stream what they look at
      const below = hillLead(camera, groundHeight); // (and from a hill the city below, after the streets round the player: gg-air/hill-view.mjs)
      if (hillView) streamer.look(streamer.radius === TILE_RADIUS_M ? hillView.update({ x, z }, below, step, globalThis.__fcAirPhase?.settling === true) : null);
      else { const near = onePlace(below); air0.x += near.x; air0.z += near.z; }
      focus.x = x + focus.dirX * lead + air0.x; focus.z = z + focus.dirZ * lead + air0.z;
      const buildT0 = performance.now();
      streamer.update(focus.x, focus.z, !streamer.building() ? 0 : buildMs('streets', expected ? EXPECT_BUILD_BUDGET_MS : BUILD_BUDGET_MS));
      globalThis.__fcAirPhase?.spend?.(performance.now() - buildT0);
      air.update(camera);
      life.update(camera);
      mira.update(x,z);
      far?.update(x, z);
      far?.endFrame();
      updatePalace(x,z);
      if(detail){detail.stepFallen(step,x,z); detail.setView(camera);detail.update(x,z,tick,!detail.building()?0:buildMs('street detail',DETAIL_BUDGET_MS));globalThis.__fcAirPhase?.spend?.(detail.builtMs);foliage.update(camera?.position.x??x,camera?.position.z??z,camera?.position.y);}
      globalThis.__fcAirPhase?.spend?.(growPlantings(camera, () => buildMs('trees', TREES_BUDGET_MS) ?? 0));
      time += step;
      // Streaming can take many display frames between two captured frames. Only the film clock moves the wind.
      fcUniforms.fcTime.value = filmTime ?? time;
      const k = 1 - Math.exp(-step / 1.2);
      const wet = look.wet + (target.wet - look.wet) * k, night = look.night + (target.night - look.night) * k;
      if (Math.abs(wet - look.wet) > 1e-4 || Math.abs(night - look.night) > 1e-4) {
        look.wet = wet; look.night = night;
        fcUniforms.fcWet.value = wet;
        fcUniforms.fcNight.value = night;
        lights.setNight(night);
        agriculture.setNight(night);
        hotelCorner.setNight(night);
        davisEast.setNight(night);
        for (const front of bulkhead) front.setNight(night);
        angler.setNight(night);
        office.setNight(night);
        batteryRestaurant.userData.setNight(night);
      }
      if (time >= clockAt) { clockAt = time + 1; const m = minuteOfDay(); ferry.update(m); for (const s of landmarkSets) s.layer.update(m); }
      if (time >= trimAt) { trimAt = time + 2; terrain.trim(COLLIDER_KEEP_M, x, z); }
    },
    /** Street wetness and window light for a weather id (or {wetness, night} in 0..1). */
    setWeather(id) {
      const next = weatherLook(id);
      target.wet = next.wet;
      target.night = next.night;
      // Before the first frame there is nothing to ease from.
      if (time === 0) {
        Object.assign(look, next);
        fcUniforms.fcWet.value = next.wet;
        fcUniforms.fcNight.value = next.night;
        lights.setNight(next.night);
        agriculture.setNight(next.night);
        hotelCorner.setNight(next.night);
        davisEast.setNight(next.night);
        for (const front of bulkhead) front.setNight(next.night);
        angler.setNight(next.night);
        office.setNight(next.night);
        batteryRestaurant.userData.setNight(next.night);
      }
    },
    /** Hide the DataSF buildings a part built after the start replaces (air-perf/start-queue.js); `records`
     *  are their colliders, kept with the landmarks' for the far masks built from now on. */
    hideBuildings(ids, records = []) {
      landmarkSources.push(...records);
      hide(ids);
    },
    /** The drawn city surface's height at (x, z), route conform included; 0 where no tile is cached. */
    heightAt(x, z) {
      return terrain.height(x, z);
    },
    /**
     * The player has chosen the place `at` { x, z } on the map and may go there at once: what a start there waits for
     * (settledNear) is loaded and built ahead, after what is round them now. null: not any more.
     */
    expect(at) {
      if (!at && !expected) return;
      expected = at ? { x: at.x, z: at.z } : null;
      if (globalThis.__fcAirPhase) globalThis.__fcAirPhase.expecting = expected !== null;
      streamer.expect(expected && { ...expected, radius: READY_RADIUS_M });
      far?.expect(expected && { ...expected, radius: FAR_READY_M });
      hillTrees.look(expected);
      if (!expected || !streamLandmarks) return;
      const batch = takeNearbyLandmarks(laterLandmarks, at.x, at.z);
      if (batch.length) void placeLandmarks(batch).catch(err => console.warn('[city] landmarks ahead', err));
    },
    startupSurfaceReady(x, z) {
      return streamer.startupSurfaceReady(x, z);
    },
    /** True once the streets, the houses and the skyline near the viewer stand there (settledNear asks for all that is seen on them, too). */
    standsNear: () => nearNow(),
    /** True once the tiles below the hill that the viewer looks down from are in, too (true everywhere else). */
    viewStands: () => streamer.lookSettled(),
    /** True once the tiles and far cells round the viewer are in (air-perf/ready.js asks every frame). */
    settled() {
      const tiles = streamer.settled(), skyline = far?.settled() ?? false;
      if (tiles && !marked.tiles && streamer.radius === TILE_RADIUS_M) { marked.tiles = true; markLoad('tiles-in'); }
      if (skyline && !marked.far) { marked.far = true; markLoad('skyline-in'); }
      return tiles && skyline;
    },
    /**
     * True once what is near the viewer is in: the full tiles within READY_RADIUS_M, the far cells within
     * FAR_READY_M (they stand in for the tiles still arriving), and the signs, road paint and trees on them. A start
     * waits for this, not for the whole skyline (air-perf/ready.js); the rest arrives in the menu or the first seconds
     * of the drive.
     */
    settledNear() {
      this.settled(); // (keeps the load marks)
      if (globalThis.__fcAirPhase?.settling) { lookFrom(viewer); hillTrees.look(viewer?.position); } // (at a start and after a jump, behind the loading picture)
      // (its light version stands there: ferry-arrival.js; a file that cannot be had is not waited for)
      for (const id of firstLandmarks.wanted) if ((id === 'ferry-building' && ferry.stage !== 'pending') || registry.status(`landmark:${id}`) === 'fallback') firstLandmarks.done(id);
      const near = nearNow();
      if (near && !marked.near) { marked.near = true; markLoad('near-in'); nearStreetIn(); } // (every file of it is here)
      return near && Object.values(nearParts()).every(Boolean);
    },
    lookFrom,
    /** Undrawn, in the far skyline's paint: its program is asked for with the start's first ones (FarLayer.standIn). */
    skylineStandIn: () => farLayer.standIn(),
    /** The landmarks that the way of the first half minute shows (air-perf/first-stretch.mjs), and the start does not, are asked for now. */
    lookAlong(way, camera) {
      if (!options.landmarksInView || !camera) return;
      const here = new Set(firstLandmarks.wanted), batch = [];
      for (let i = 4; i < way.length; i += 4) {
        const { x, z, heading } = way[i], sin = Math.sin(heading), cos = Math.cos(heading);
        // (the camera behind the car, level, looks along the way)
        const from = [x - sin * 7, terrain.height(x, z) + 3, z + cos * 7], view = { matrixWorld: { elements: [cos, 0, sin, 0, 0, 1, 0, 0, -sin, 0, cos, 0, ...from, 1] }, projectionMatrix: camera.projectionMatrix };
        for (const site of options.landmarksInView(view, [...spawnLandmarks, ...laterLandmarks])) {
          if (here.has(site.entry.id)) continue;
          here.add(site.entry.id);
          usedAt([LIGHT_LANDMARKS[site.entry.id] ?? site.entry.model], [[x, z]], { ahead: true });
          batch.push(site);
        }
      }
      const later = batch.filter((site) => laterLandmarks.includes(site));
      if (!later.length) return;
      laterLandmarks.splice(0, Infinity, ...laterLandmarks.filter((site) => !later.includes(site)));
      void placeLandmarks(later).catch((err) => { console.warn('[city] landmarks along the way', err); });
    },
    /** Loading and budget counters, for overlays and tests. */
    info() {
      return {
        startupMs, fortPoint:fortPoint.info(), bayBridge,
        tiles: streamer.stats(),
        settled: streamer.settled() && (far?.settled() ?? false),
        near: { tiles: streamer.settledWithin(focus.lastX, focus.lastZ, READY_RADIUS_M), skyline: far?.settledWithin(focus.lastX, focus.lastZ, FAR_READY_M) ?? false, ...nearParts() },
        buildingDetail: streamer.buildingDetailInfo(),
        far: far?.info() ?? null,
        ferryStage: ferry.stage,
        landmarks: landmarkSets.reduce((n, s) => n + s.layer.count, 0),
        landmarksMissing: landmarkSets.flatMap((s) => s.layer.missingIds), landmarksInView: firstLandmarks.wanted, landmarksLate: firstLandmarks.late,
        windowAtlas: windowAtlas.state,
        colliders: terrain.map.size,
        terrain: { ...terrain.stats },
        conformed: { ...conformed },
        streetDetail:detail?.info(),
        roadPaintRemoved: materials.roadPaintRemoved(),
        surfaceTextures: surfaces.loaded,
        facadeKit: facadeKit.loaded,
        look: { ...look },
        air: air.info(),
        streetLife: life.info(),
        farCity: farCity.info(),
      };
    },
    /** Remove the city from the scene and free its GPU and cache memory. */
    dispose() {
      if (disposed) return;
      disposed = true;
      detail?.dispose();
      windowAtlas.dispose();
      crosswalkFinish.dispose();
      grassDetail?.dispose();
      foliage?.dispose();
      mira.dispose();
      ferry.dispose();
      fortPoint.dispose();
      restaurants.dispose(); audiffred.dispose(); hillstone.dispose();
      batteryRestaurant.userData.dispose();
      disposeObject(neighborhoodLandmarks);
      disposeObject(oneMarket);
      hillTrees.dispose();
      streamer.dispose();
      air.dispose();
      life.dispose();
      facades.dispose();
      farLayer.dispose();
      farCity.dispose();
      for (const { layer, fallbacks } of landmarkSets) { fallbacks.dispose(); disposeObject(layer.group); }
      options.lagoonReflection?.setReflectors([]);
      if(palaceGrounds){palaceGrounds.userData.grove.dispose();disposeObject(palaceGrounds);}
      disposeObject(galleryHall);
      lagoon.geometry.dispose(); if(!options.lagoonMaterial)lagoon.material.dispose();
      surfaces.dispose();
      facadeKit.dispose();
      transitPaint.dispose();
      materials.dispose();
      root.removeFromParent();
      terrain.map.clear();
    },
  };
}
