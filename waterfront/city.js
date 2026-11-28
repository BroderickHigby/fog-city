import { lincolnRoadGrade } from './city-surfaces/lincoln.mjs';
import { crossingRibbonDrop } from './soma-streets/crossing.mjs';
import { potreroRoadGrade } from './city-surfaces/potrero.mjs';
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
//    the streamed tiles, loaded nearest first within a capped budget.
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
import { cowellWarehouseId } from './city-facades/saigonese.js';
import { correctPresidioTile } from './presidio/pavement.js';
import { wharfPlanePrototype, planeSprayTexture } from './pier45/skystar-planes.js';
import { StreetDetailLayer } from '../src/render/street-detail.ts';
import { magnoliaPrototype, magnoliaSprayTexture } from './soma-streets/magnolia.js';
import { installStreetCrowns } from './street-canopy/tree-crowns.js';
import { FoliageLayer } from '../src/render/foliage.ts';
import landmarksDoc from '../content/landmarks.json';
import { looseAssets } from '../src/io/assets.ts';
import { replaceLandmarkWorld } from '../src/io/landmark-world.ts';
import { TileStreamer } from '../src/render/tile-streamer.ts';
import { omitMarinProxy } from './city/marin-proxy.js';
import { FarLayer } from '../src/render/far-layer.ts';
import { LandmarkLayer } from '../src/render/landmark-layer.ts';
import { LandmarkFallbacks } from '../src/render/landmark-fallback.ts';
import { landmarkRenderReplacements } from '../src/render/landmark-replacements.ts';
import { filterLandmarkHulls } from '../src/render/landmark-mask.ts';
import { createPalaceGrounds, createExhibitionHall, exhibitionBuildings, palaceBasinGrade, lagoonMesh } from './palace/grounds.js';
import { addPalaceFigures } from './palace/figures.js';
import { ModelRegistry } from '../src/render/model-registry.ts';
import { createTileLoader } from '../src/render/gltf-loader.ts';
import { loadPalmModels } from '../src/render/palm-models.ts';
import { createNightMaterials } from '../src/render/props.ts';
import { loadSurfaceTextures } from '../src/render/surface-textures.ts';
import { loadFacadeTextures } from '../src/render/facade-textures.ts';
import { NightLights } from '../src/render/lights.ts';
import { markParkTerrain, projectParkOverview } from './golden-gate-park/terrain-material.js';
import { parkShapes, tintParks } from '../src/render/parks.ts';
import { fcUniforms } from '../src/render/materials.ts';
import { setGpuMaterialsEnabled } from '../src/render/node-materials.ts';
import { disposeObject } from '../src/render/tile-streamer.ts';
import { createCityMaterials, weatherLook, DEFAULT_LOOK } from './city/surface.js';
import { loadWindowAtlas } from '../src/render/window-atlas.ts';
import { removeStalePierBuildings } from './world.mjs';
import { replaceBallparkCollider } from './ballpark/records.mjs';
import { replaceFortPointCollider } from './fort-point/index.mjs';
import { addJapantown } from './district-landmarks/japantown.js';
import { addBazaars, addDragonGateTablet } from './district-landmarks/chinatown.js';
import { attachFortPoint } from './fort-point/render.js';
import { correctMarineDriveCollider } from './marine-drive/index.mjs';
import { correctMarineDriveGltf, correctMarineDriveLandmark } from './marine-drive/render.js';
import { TerrainCache, conformGeometry } from './city/terrain.js';
import { deckLift, streetTerrainGrade } from './crossings/streets.mjs';
import { northWaterfrontGrade } from './landscape/north-grades.mjs';
import { correctBayBridge } from './bay-bridge/bridge.js';
import { stabilizeTower } from './city/tower-detail.js';
import { RINCON_RESTAURANTS, addRinconRestaurants } from './bay-bridge/rincon-restaurants.js';
import { splitLandmarks } from './city/landmarks.js';

import { CITY_ASSET_ROOT } from './asset-root.mjs';
export { CITY_ASSET_ROOT };
const WORLD = 'sf';
const TILE_DIR = `tiles/${WORLD}/`;
const TILE_BASE = `${CITY_ASSET_ROOT}${TILE_DIR}`;

/** Full-detail tiles around the car while driving (the game uses 600 m). */
export const TILE_RADIUS_M = 700;
/** Tiles this close to the spawn load before createCity resolves. */
const STARTUP_RADIUS_M = 320;
const TILE_HYSTERESIS_M = 180;
/** Far cells: nearest first, at most this many, dropped past the retain radius. */
const FAR_BUDGET = Object.freeze({ radius: 9000, retainRadius: 11000, maxCells: 16 });
/** createCity waits at most this long for the spawn tiles and spawn landmarks. */
const STARTUP_TIMEOUT_MS = 20000;
/** Per-frame tile build budget once driving. */
const BUILD_BUDGET_MS = 3;
/** Streaming looks ahead of the car by up to this far. */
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
 * Build the city around `initialPosition` ({x, z}, optional y, speed, heading) and resolve
 * once the spawn's tiles and nearest landmarks are in `scene` (or after a timeout).
 * groundHeight(x, z): the route's height in its driving corridor; nearby terrain and road
 * surfaces move to it (small mismatches only).
 * Resolves { update(position, dt), setWeather(id), info(), dispose() }.
 */
export async function createCity(scene, initialPosition, groundHeight, options = {}) {
  if (!scene || typeof scene.add !== 'function') throw new TypeError('createCity: scene must be a THREE.Scene or Object3D');
  setGpuMaterialsEnabled(false);
  const root = new THREE.Group();
  root.name = 'waterfront-city';
  scene.add(root);

  const assets = looseAssets(CITY_ASSET_ROOT);
  const manifest = await assets.json(`${TILE_DIR}manifest.json`);
  const spawn = { x: finite(initialPosition?.x), z: finite(initialPosition?.z) };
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
  const terrain = new TerrainCache({
    manifest,
    load: (file) => assets.json(TILE_DIR + file),
    routeHeight: typeof groundHeight === 'function' ? (x,z)=>palaceBasinGrade(x,z,groundHeight(x,z)) : null,
    authoredHeight: (x, z, h) => palaceBasinGrade(x,z,lincolnRoadGrade(x,z,potreroRoadGrade(x,z,streetTerrainGrade(x, z, northWaterfrontGrade(x, z, h))))),
    transform: replaceRecords,
  });
  const materials = createCityMaterials({ heightFog: options.heightFog === true });
  const shared = materials.shared;
  const transitPaint = installThirdStreetPaint(shared);
  const foliage = options.streetJson ? new FoliageLayer('near', wharfPlanePrototype, planeSprayTexture(), {prototype:magnoliaPrototype, map:magnoliaSprayTexture()}) : null;
  // Street-tree crowns: generated at once, then the tree models (public/models/vegetation) when they arrive.
  if(foliage) void installStreetCrowns(foliage, CITY_ASSET_ROOT);
  const grassDetail=foliage && new THREE.TextureLoader().load(new URL('./landscape/turf-detail.webp',import.meta.url).href);
  if(grassDetail){ grassDetail.wrapS=grassDetail.wrapT=THREE.RepeatWrapping; grassDetail.anisotropy=8; }
  const crosswalkFinish = createThirdCrosswalkFinish();
  const detail = foliage && new StreetDetailLayer({
    paintForCell: (junctions, base) => wornJunctionPaint(crosswalkFinish.materialFor(junctions, base)),
    surfaces:options.footSurfaces, grassDetail,
    foliage, base: TILE_DIR, json: options.streetJson, ground: groundHeight,
    materials:shared, roads:options.roads, signals:options.intersections.controls,
    // Boudin's street face supplies its own fascia and awnings.
    customShopIds:new Set(["sf-424e4dcb1f47",...photoShopIds,hillstoneShop,cafeId,boulevardRegistration,...BUSINESS_SHOPS,...haslettShopIds,...clubShopIds,"sf-ecae05beb27c","sf-08131d3fc07f","sf-34ec7502007b","sf-5dac04633f60","sf-1b5705ef3b24","sf-f1917c7fe94d","sf-f0731b08ff54"]),
    colliders:terrain.map,
  });
  if(detail){
    root.add(detail.group,foliage.group);
    options.breakables?.attach({topple:(p,dx,dz)=>detail.topple(p,dx,dz), reset:()=>detail.resetFallen()});
    void detail.load();
  }

  const surfaces = loadSurfaceTextures(shared, (path) => assets.bytes(path), { anisotropy: 8, onAsphaltAlbedo: crosswalkFinish.setScan });
  // Optional wall sets and window rooms for the generic buildings (public/textures/facades/).
  const facadeKit = loadFacadeTextures(shared, (path) => assets.bytes(path), { anisotropy: 8 });
  void facadeKit.ready.then((r) => { if (r.error) console.warn('[city] facade kit', r.error); });
  const loader = createTileLoader();
  // GLB palms (public/models/vegetation/palm-*.glb): the street palms switch from the procedural
  // ones when all files have loaded; a missing file keeps the procedural palms. Startup waits for
  // them (inside its usual timeout) so the first frame does not show the palms changing.
  let palmsSettled = !detail;
  if (detail) void loadPalmModels((url) => loader.loadAsync(url), CITY_ASSET_ROOT).then(() => { palmsSettled = true; });
  const districts = await assets.json(`${TILE_DIR}${manifest.layers?.districts ?? 'districts.json'}`).catch(() => null);
  const parks = parkShapes(districts);

  // Window light and street wetness ease toward the weather's look.
  const look = { ...DEFAULT_LOOK };
  const target = { ...DEFAULT_LOOK };
  fcUniforms.fcWet.value = look.wet;
  fcUniforms.fcNight.value = look.night;
  const lights = new NightLights();
  lights.setNight(look.night);
  // Rendered rooms behind generic building windows (public/textures/facades/window-atlas-*.webp); optional.
  // ?quality=low (the same switch main.js reads) loads the 1024 px sheets and skips the depth reveal.
  const windowAtlasTier = typeof location !== 'undefined' && new URLSearchParams(location.search).get('quality') === 'low' ? 'low' : 'high';
  const windowAtlas = loadWindowAtlas(shared, (path) => assets.bytes(path), { anisotropy: 8, tier: windowAtlasTier });

  // A tile's glb waits for its collider and its neighbours' (building detail, paving drape
  // and the route conform read them); all fetches run together.
  const loadTile = async (url) => {
    const id = url.slice(TILE_BASE.length).replace(/\.glb$/, '');
    const [gltf] = await Promise.all([loader.loadAsync(url), ...terrain.around(id).map((n) => terrain.ensure(n))]);
    trimBayApproachTile(id,gltf.scene);
    correctSomaTile(id,gltf.scene,terrain.map);
    correctBryantTile(id,gltf.scene,terrain.map.get(id)?.ground);
    correctMarineDriveGltf(id,gltf.scene,terrain.map.get(id)?.ground);
    return gltf;
  };
  const conformed = { tiles: 0, vertices: 0 };
  const isSurface = (m) => m === shared.ground || m === shared.road || m === shared.roadUv || m === shared.freewayUv;
  const prepareTile = (group) => {
    const pavement=correctPresidioTile(group,Array.from(terrain.map.values(),tile=>tile.ground).filter(Boolean));
    if(pavement.removed)conformed.masonPavement=pavement;
    group.updateMatrixWorld(true);
    let moved = 0;
    group.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material) || !isSurface(o.material)) return;
      const pavement = o.material !== shared.ground;
      const groundRoad = o.material === shared.road || o.material === shared.roadUv;
      moved += conformGeometry(o.geometry, o.matrixWorld, (x, z, y) => {
        const delta = terrain.deltaAt(x, z);
        const drop = groundRoad ? crossingRibbonDrop(x, z, y + delta, terrain.height) : 0;
        return delta + drop + (pavement ? deckLift(x, z, terrain.height) : 0);
      });
      if (group.name === 'tile:t0_1' && o.material === shared.ground) openCoffeeFloor(o.geometry,o.matrixWorld);
    });
    if (moved) { conformed.tiles++; conformed.vertices += moved; }
    options.onTilePrepared?.(group);
    setShadows(group);
  };

  let far = null;
  const facades = createPhotoFacades(root);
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
    materials: shared,
    night: createNightMaterials(),
    radius: STARTUP_RADIUS_M,
    hysteresis: TILE_HYSTERESIS_M,
    maxConcurrent: 3,
    loadGltf: loadTile,
    onReady: prepareTile,
    onTileVisible: (id, visible) => {
      if (visible) visibleTiles.add(id); else visibleTiles.delete(id);
      far?.setTileVisible(id, visible);
      facades.setTileVisible(id, visible);
    },
    tintGround: parks.length ? (geo, m) => tintParks(geo, m, parks) : undefined,
    // Read at each tile load; filled as colliders arrive (no effect on a streamer without spans).
    streetSpans,
  });

  streamer.hideFacadeDetails([cowellWarehouseId]);

  // Landmarks: one shared model cache; the spawn's first, the rest after the spawn tiles.
  const registry = new ModelRegistry({
    load: async (url) => (await loader.loadAsync(CITY_ASSET_ROOT + url)).scene,
    clone: (o) => o.clone(true),
    fallback: () => new THREE.Group(),
    available: null,
  }, {});
  const landmarkSources = [...(options.replacedBuildings ?? []), ...exhibitionBuildings, ...RINCON_RESTAURANTS,...oldMiraSite, unionIronWorksParcel, audiffredParcel, hillstoneParcel, ...hillstoneCanopies];
  const powerhouse=buildPowerhouse();
  root.add(buildUnionIronWorks(),powerhouse);
  options.footSurfaces?.add(powerhouseId,[powerhouse.getObjectByName('580 entrance stair treads')]);
  const neighborhoodLandmarks = new THREE.Group();
  neighborhoodLandmarks.name='Chinatown and Japantown';
  const districtMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.78,side:THREE.DoubleSide});
  addJapantown(neighborhoodLandmarks,groundHeight,districtMaterial);
  addBazaars(neighborhoodLandmarks,groundHeight,landmarkSources,districtMaterial);
  setShadows(neighborhoodLandmarks);root.add(neighborhoodLandmarks);
  const mira=addMira(root);
  const restaurants = addRinconRestaurants(root);
  const audiffred = addAudiffred(root);
  const hillstone = addHillstone(root);
  let bayBridge = null;
  const landmarkSets = [];
  const hide = (ids) => streamer.hideBuildings(ids);
  hide([...landmarkSources.map(record => record.id),powerhouseId]);
  const fortPoint = attachFortPoint({parent:root,hide,farSources:landmarkSources,onModel:setShadows});
  const placeLandmarks = async (picked) => {
    if (!picked.length) return [];
    // Ground and the replaced buildings come from the colliders around each site.
    await Promise.all(picked.flatMap(({ x, z }) => {
      const ids = new Set([-150, 150].flatMap((dx) => [-150, 150].map((dz) => terrain.idAt(x + dx, z + dz))));
      return [...ids].map((id) => terrain.ensure(id));
    }));
    const doc = { version: 1, landmarks: picked.map((l) => l.entry) };
    const own = doc.landmarks.flatMap((e) => (authored.has(e.id) ? [authored.get(e.id)] : []));
    const replacements = landmarkRenderReplacements(doc, terrain.map.values(), own);
    for (const r of replacements) landmarkSources.push(...r.sources);
    const fallbacks = new LandmarkFallbacks(replacements, hide);
    setShadows(fallbacks.group);
    root.add(fallbacks.group);
    const layer = new LandmarkLayer(doc, registry, terrain.height, hide, (model) => {
      fallbacks.retire(model.name.slice('landmark:'.length));
      if(model.name==='landmark:palace-of-fine-arts') {
        palaceModel=model;
        options.lagoonReflection?.setReflectors([model,palaceGrounds,galleryHall]);
      }
      stabilizeTower(model);
      correctMarineDriveLandmark(model);
      if (model.name==='landmark:dragon-gate') addDragonGateTablet(model);
      if (model.name === 'landmark:bay-bridge-west') bayBridge = correctBayBridge(model);
      setShadows(model);
      lights.track(model);
      lights.setNight(look.night);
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
      palaceGrounds=createPalaceGrounds(terrain.height);root.add(palaceGrounds);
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

  const startFar = () => {
    far = new FarLayer({
      manifest,
      base: TILE_BASE,
      load: (url) => loader.loadAsync(url),
      ground: terrain.height,
      budget: FAR_BUDGET,
      tint: (geo, m, onLattice) => { tintParks(geo, m, parks, onLattice); markParkTerrain(geo, m, onLattice); },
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
    openWharfWater(far.material);
    for (const id of visibleTiles) far.setTileVisible(id, true);
    root.add(far.group);
    far.update(focus.x, focus.z);
    far.start();
  };

  // Startup: the spawn's tiles and landmarks first, then the full radius, the far skyline and
  // the other landmarks in the background.
  const { spawn: spawnLandmarks, rest: laterLandmarks } = splitLandmarks(landmarksDoc, spawn);
  const startedAt = performance.now();
  const spawnKeys = placeLandmarks(spawnLandmarks).catch((err) => { console.warn('[city] spawn landmarks', err); return []; });
  let keys = null;
  void spawnKeys.then((k) => { keys = k; });
  const landmarksSettled = () => keys !== null && keys.every((k) => registry.status(k) !== 'loading');
  // The asphalt and concrete scans recompile the surface shaders: install them before the first frame.
  const startupDone = () => streamer.settled() && landmarksSettled() && surfaces.state !== 'loading' && facadeKit.state !== 'loading' && palmsSettled;
  while (performance.now() - startedAt < STARTUP_TIMEOUT_MS) {
    streamer.update(spawn.x, spawn.z, 12);
    if (startupDone()) break;
    await sleep(16);
  }
  const startupMs = Math.round(performance.now() - startedAt);
  if (!startupDone()) console.warn(`[city] startup timed out after ${startupMs} ms; streaming continues`);
  // The window atlas recompiles the building shader: have it in before the first frame (bounded wait).
  if (windowAtlas.state === 'loading') await Promise.race([windowAtlas.ready, sleep(3000)]);
  // The streamer reselects after 20 m of travel; a selection from a point 21 m off makes the
  // wider radius apply at once, even for a car that has not moved yet.
  streamer.radius = TILE_RADIUS_M;
  streamer.update(spawn.x + 21, spawn.z, 0);
  let disposed = false;
  void spawnKeys.then(() => (disposed ? null : placeLandmarks(laterLandmarks)))
    .catch((err) => console.warn('[city] landmarks', err))
    .then(() => { if (!disposed) startFar(); });

  let clockAt = 0, trimAt = 0, time = 0;
  return {
    /** Once per frame with the car's position ({x, z}, optional y, speed, heading) and dt in seconds. */
    update(position, dt, camera, tick=0) {
      if (disposed || !position) return;
      const x = finite(position.x, focus.x), z = finite(position.z, focus.z);
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 1 / 60;
      const mx = x - focus.lastX, mz = z - focus.lastZ, moved = Math.hypot(mx, mz);
      if (Number.isFinite(position.heading)) { focus.dirX = Math.sin(position.heading); focus.dirZ = -Math.cos(position.heading); }
      else if (moved > 0.05) { focus.dirX = mx / moved; focus.dirZ = mz / moved; }
      // Signed speed with a heading: a reversing car looks ahead behind itself.
      const speed = Number.isFinite(position.speed) ? position.speed : moved / step;
      const back = speed < 0 && Number.isFinite(position.heading) ? -1 : 1;
      focus.lastX = x; focus.lastZ = z;
      const lead = Math.min(LEAD_MAX_M, Math.abs(speed) * 2.2) * back;
      focus.x = x + focus.dirX * lead; focus.z = z + focus.dirZ * lead;
      streamer.update(focus.x, focus.z, BUILD_BUDGET_MS);
      mira.update(x,z);
      far?.update(x, z);
      far?.endFrame();
      updatePalace(x,z);
      if(detail){detail.stepFallen(step,x,z); detail.setView(camera);detail.update(x,z,tick,2);foliage.update(x,z);}
      time += step;
      fcUniforms.fcTime.value = time;
      const k = 1 - Math.exp(-step / 1.2);
      const wet = look.wet + (target.wet - look.wet) * k, night = look.night + (target.night - look.night) * k;
      if (Math.abs(wet - look.wet) > 1e-4 || Math.abs(night - look.night) > 1e-4) {
        look.wet = wet; look.night = night;
        fcUniforms.fcWet.value = wet;
        fcUniforms.fcNight.value = night;
        lights.setNight(night);
      }
      if (time >= clockAt) { clockAt = time + 1; const m = minuteOfDay(); for (const s of landmarkSets) s.layer.update(m); }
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
      }
    },
    /** The drawn city surface's height at (x, z), route conform included; 0 where no tile is cached. */
    heightAt(x, z) {
      return terrain.height(x, z);
    },
    /** Loading and budget counters, for overlays and tests. */
    info() {
      return {
        startupMs, fortPoint:fortPoint.info(), bayBridge,
        tiles: streamer.stats(),
        settled: streamer.settled() && (far?.settled() ?? false),
        buildingDetail: streamer.buildingDetailInfo(),
        far: far?.info() ?? null,
        landmarks: landmarkSets.reduce((n, s) => n + s.layer.count, 0),
        landmarksMissing: landmarkSets.flatMap((s) => s.layer.missingIds),
        windowAtlas: windowAtlas.state,
        colliders: terrain.map.size,
        terrain: { ...terrain.stats },
        conformed: { ...conformed },
        streetDetail:detail?.info(),
        roadPaintRemoved: materials.roadPaintRemoved(),
        surfaceTextures: surfaces.loaded,
        facadeKit: facadeKit.loaded,
        look: { ...look },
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
      fortPoint.dispose();
      restaurants.dispose(); audiffred.dispose(); hillstone.dispose();
      disposeObject(neighborhoodLandmarks);
      streamer.dispose();
      facades.dispose();
      far?.dispose();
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
