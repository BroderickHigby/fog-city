import { addMuseumParc } from './soma-streets/museum-parc.js';
import {clubFootHeight} from './hyde-pier/clubs-site.mjs';
import {addTurnaround} from './hyde-pier/turnaround.js';
import { makeMarinaTrail } from './marina-trail/alignment.mjs';
import { createRunClub } from './marina-trail/run-club.js';
import { createStreetFurniture } from './street-furniture-kit/index.js';
import { benchSites, LAYER_KINDS } from './street-furniture-kit/placements.mjs';
import { createTrailLife } from './marina-trail/view.js';
import * as T from 'three';
import './style.css';
import { cityStarts, neighborhoodStart, createCityDispatch } from './city-dispatch.mjs';
import { makeBallparkRoute, makeRoute } from './route.mjs';
import { drivingRule } from './intersections.mjs';
import { secondsToGreen } from '../src/sim/traffic-signals.ts';
import radioCredits from './assets/radio/credits.html?url&no-inline';
import {createCabRadio} from './radio.js';
import { createStreetAudio } from './street-audio.js';
import { VehicleSynth } from '../src/audio/vehicle-synth.ts';
import { ROOF_STEP_M, meshGroundHeight } from '../src/sim/world.ts';
import { carCircles, makeCar } from '../src/sim/car.ts';
import { createWaterCrash, dryCabPose, respawnNearWater, waterEntry, waterLevel } from './water-crash.mjs';
import { createWaterCrashView } from './water-crash-view.js';
import { recoveryPose, clearTourLane, createTourStallMonitor } from './recovery.mjs';
import { cabAudio, createCabBody } from './cab-audio.mjs';
import { loadWorld } from './world.mjs';
import {
  advanceCab,
  spawnCab, randomStart,
  startFare,
  clearFareStop,
  updateFare,
  fareTarget,
  tourInput,
  DT,
} from './journey.mjs';
import { trimJunctionCurbs } from './embarcadero/curbs.mjs';
import { clipStripes } from './embarcadero/markings.js';
import { CURB_BASE_LIFT, makeCurbs } from './curbs.mjs';
import { stepCurb, wheelSupports, restingSuspension } from './suspension.mjs';
import { createCab, addReflection, SPORTS_RIDES } from './vehicle.js';
import { setGltfRenderer } from '../src/render/gltf-loader.ts';
import { impactFeedback } from './gamepad-feedback.mjs';
import { createTaximeter, priceFare, scoreRide, dollars } from './taximeter.mjs';
import { drivingPose, createBodyFilter } from './driving-pose.mjs';
import { createPassengerDoor } from './passenger-door.mjs';
import { keyboardSteering } from './keyboard-steering.mjs';
import { bindTouchDriving } from './touch-driving.mjs';
import { createStuntCourse, SITES as stuntSites } from './stunts/course.mjs';
import {drawPlaza} from './city-surfaces/plaza.js';
import {drawBridgeGates} from './city-surfaces/bridge-gates.js';
import { createCameraInput } from './camera-input.js';
import { addLagoonWalk } from './fishermans-wharf/lagoon-walk.js';
import { createOnFoot } from './on-foot.js';
import { TIMING as DRIVER_DOOR, walkToward, turnToward, worldXZ } from './driver-door/script.mjs';
import { createWestBluff } from './marine-drive/west-bluff.js';
import { addRestaurantDoors } from './soma-streets/golden-eye.js';
import { coffeeFloor,coffeeFootWorld } from './city-facades/mira/entry.mjs';
import { restaurantFloor, restaurantFootWorld } from './soma-streets/restaurant-entry.mjs';
import { createFootPavement } from './foot-pavement.js';
import { tireFeedback } from './tire-feedback.mjs';
import { createTireTrails } from './tire-trails.js';
import { collisionJolt } from './contact-effects/jolt.mjs';
import { createWetPavement } from './wet-pavement/wet-pavement.js';
import { createHarborGrade } from './harbor-grade/index.js';
import { createFreeFlight } from './free-flight.js';
import { toLocal, toLatLon } from '../src/geo/project.ts';
import { createMarinaRestaurants } from './marina-restaurants/index.js';
import { createMarinaHouses } from './marina-houses/index.js';
import { createPradoFrontages } from './prado-frontages/index.js';
import { createMarinaLandmarks, REPLACED_BUILDINGS as marinaReplacements } from './marina-landmarks/index.js';
import { beachWalkingGround, beachCarBarrier, beachRescuePose } from './aquatic-park/beach-access.mjs';
import { shoreSurface } from './aquatic-park/site.mjs';
import { aquaticParkStart } from './aquatic-park/spawns.mjs';
import { createPresidioSite, curbRoads, REPLACED_BUILDINGS as presidioReplacements } from './presidio-frontages/site.mjs';
import { createPresidioFrontagesView } from './presidio-frontages/view.js';
import { createHarbor } from './harbor/index.js';
import { wharfHeight } from './fishermans-wharf/sites.mjs';
import { addBerths } from './pier39/berths.js';
import { createPier39 } from './pier39/site.js';
import { addFerryArch } from './fishermans-wharf/ferry-arch.js';
import { addPier41Buildings } from './pier41/buildings.js';
import { addPier41Landings } from './pier41/landings.js';
import {addLittleEmbarcadero} from './pier45/little-embarcadero.js';
import { addPier41Plaza } from './pier41/plaza.js';
import { addPier45Museum, museumFootHeight, museumFootObstacles, museumFootWorld } from './pier45/museum.js';
import {addPier45Plaza} from './pier45/plaza.js';
import { addPier45Sheds } from './pier45/sheds.js';
import { addFranciscan } from './pier45/franciscan.js';
import { addWharfBakery } from './pier45/bakery.js';
import {addHydePier} from './hyde-pier/pier.js';
import {addHaslettWarehouse} from './hyde-pier/visitor.js';
import {addHydeClubs} from './hyde-pier/clubs.js';
import {addBakeryCourt} from './pier45/bakery-court.js';
import { addSkyStarBoarding } from './pier45/skystar-boarding.js';
import { addWharfWheels } from './pier45/wharf-wheels.js';
import { addPier41Vessels } from './pier41/vessels.js';
import { addPier35Shed } from './fishermans-wharf/pier35-shed.js';
import { addFishermansWharf } from './fishermans-wharf/index.js';
import { createSouthWaterfront } from './south-waterfront/index.js';
import { landingParkedCars } from './south-waterfront/landing-parking.mjs';
import { crossingStart, roadGround } from './crossings/streets.mjs';
import { createStreetCrossings } from './crossings/view.js';
import { createBallpark } from './ballpark/index.js';
import { trimBallparkQuay } from './ballpark/quay.mjs';
import { createChinaBasin } from './sights/china-basin.js';
import { createFerries } from './ferries/index.js';
import { LOOP_WORKS } from './public-art/loop-catalog.mjs';
import { RIBBON_LINE } from './public-art/ribbon-trace.mjs';
import { createRinconArt, CUPIDS_SPAN_CENTER } from './sights/rincon.js';
import photoFacades from './city-facades/catalog.json';
import { WATERFRONT_VIEWS } from './sights/views.mjs';
import { addNorthBeachFronts } from './north-beach/fronts.js';
import { addCastroTheatre } from './landmark-studies/castro-sign.js';
import { panoLink } from './landmark-studies/street-view/links.mjs';
import { photoSight } from './landmark-studies/photo-sight.mjs';
import { artStreetStart } from './public-art/loop-views.mjs';
import { createPublicArt } from './public-art/index.js';
import { fortMasonStart } from './landscape/fort-mason/spawns.mjs';
import { createGoldenGatePark } from './golden-gate-park/index.js';
import {pierFloor,pierCut} from './harbor-grade/scott-pier.mjs';
import { createCoastalGround } from './landscape/ground.js';
import {
  createDrivingSurface,
  rollingResistance,
  tireContactLimits,
} from './landscape/driving-surface.mjs';
import { createChase } from './chase.js';
import { createBusinessFronts } from './businesses/index.js';
import businessSites from './businesses/sites.json';
import { createCity } from './city.js';
import { createLowSky } from './low-sky.js';
import { DEFAULT_WEATHER, PRESETS, WEATHER_CHOICES } from './art/presets.js';

import { createCurbView, createRoadside } from './roadside.js';
import { createInstruments } from './instruments.js';
import { southWalks } from './promenade/places.mjs';
import { createPromenade } from './promenade/index.js';
import { createNeighborhoodWalkers } from './promenade/neighborhood-walks.mjs';
import { createCrosswalks, pedestrianSpeedLimit } from './promenade/crosswalks.mjs';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { createMarkers } from './markers.js';
import { addRoadMarkings, createNeighborhoodMarkings } from './markings.js';
import { createTraffic, curbMergeBlocked, followingSpeed } from './traffic.mjs';
import { createTourPassing } from './tour-traffic.mjs';
import { createParked } from './parked.mjs';
import { createParkedView } from './parked-view.js';
import { sportsVehicles } from './street-vehicles.mjs';
import { parkedTint, placeShowCars, rideRecord, sportsNear } from './sports-cars.mjs';
import { createEmbarcaderoMetro } from './metro/index.js';
import { createStreetcars } from './streetcar/index.js';
import { createStreetcarRiders, stoneTop } from './streetcar/riders/index.mjs';
import { createTrafficView } from './traffic-view.js';
import { createStreetFurnitureLayer } from './street-furniture-layer.js';
import { createBikeShareLayer } from './bike-share-layer.js';
import { createPatioLayer } from './patio-layer.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const weatherIds = Object.keys(WEATHER_CHOICES);
const weatherPickers = [$('intro-weather'), $('weather')];
for (const picker of weatherPickers) {
  picker.replaceChildren(...weatherIds.map(id => new Option(WEATHER_CHOICES[id].label,id)));
}
const wetResponse = -Math.expm1(-DT / 1.2);
const openTop = params.get('cab') !== 'sedan';
$('cab-style').textContent = openTop ? 'Choose sedan' : 'Choose convertible';
$('cab-style').onclick = () => {
  const styleUrl = new URL(location.href);
  if (openTop) styleUrl.searchParams.set('cab','sedan');
  else styleUrl.searchParams.set('cab','convertible');
  location.assign(styleUrl.href);
};
async function start() {
  const low = params.get('quality') === 'low';
  const renderer = new T.WebGLRenderer({ antialias: !low, powerPreference: 'high-performance' });
  setGltfRenderer(renderer);
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1 : 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  $('world').append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(56, innerWidth / innerHeight, 0.15, 14000);
  const fullSky = low ? null : await import('./atmosphere.js');
  const sky = (fullSky?.createAtmosphere ?? createLowSky)(scene, renderer, {
    surveyedIsland: true,
    environment: false,
    shadows: !low,
  });
  const reflection = addReflection(renderer).catch((e) => console.warn('Cab reflection', e.message));
  const [
    { world, gates, roads, replacedPortBuildings, route: northRoute, intersections, streetJson, parking, lawns, districts, boundary },
    cab,
    env,
  ] = await Promise.all([loadWorld(), createCab(scene, renderer, openTop), reflection]);
  const sightId=params.get('sight');
  const photoId = params.get('photo');
  let photoView = null;
  if (/^\d+$/.test(photoId || '')) {
    try {
      const response = await fetch(CITY_ASSET_ROOT + 'landmark-studies/city/street-sites.json');
      if (response.ok) photoView = photoSight((await response.json())[photoId], roads, (x,z)=>roadGround(world,x,z));
    } catch (error) { console.warn('Photo location could not be loaded', error); }
  }
  const sight=photoView ?? (Object.hasOwn(WATERFRONT_VIEWS,sightId) ? WATERFRONT_VIEWS[sightId] : null);
  let reviewCamera = sight;
  if (params.has('perf') && params.has('reviewCamera')) {
    const values = params.get('reviewCamera').split(',').map(Number);
    if (values.length === 7 && values.every(Number.isFinite) && values[6] >= 10 && values[6] <= 110) {
      reviewCamera = { eye: values.slice(0,3), target: values.slice(3,6), fov: values[6] };
    }
  }
  const surveyId = reviewCamera !== sight ? params.get('buildingId') : null;
  const surveyViewer = surveyId || sight?.streamFromEye ? { x: reviewCamera.eye[0], z: reviewCamera.eye[2], speed: 0 } : null;
  const viewName=sight?.start ?? params.get('view');
  const randomEntry = !viewName && !sightId;
  const inlandIds=Object.keys(cityStarts);
  const startId=randomEntry && Math.random()<.5 ? inlandIds[Math.floor(Math.random()*inlandIds.length)] : viewName;
  const shorelineStarts={'palace-lagoon-bank':{xz:[-4698,-855],streetEdge:'c2641000',station:98},
    'ocean-beach-shore':{xz:[-10520,3420],streetEdge:'c6435201',station:650}};
  const bank=Object.hasOwn(shorelineStarts,viewName) && shorelineStarts[viewName];
  const streetCrossing = crossingStart(roads,startId);
  const cityStart=artStreetStart(roads,sight ?? bank) ?? streetCrossing ?? neighborhoodStart(roads,startId);
  const south=(!cityStart && randomEntry && Math.random() < .28) || ['embarcadero-south','rincon','south-beach','ballpark'].includes(viewName);
  const route=south ? makeBallparkRoute(roads) : northRoute;
  const door = createPassengerDoor();
  cab.setReflection(env);
  if (env) {
    scene.environment = env.texture;
  }
  const terrainGround = (x, z) => meshGroundHeight(world, x, z);
  const ground = (x, z) => roadGround(world, x, z);
  drawBridgeGates(scene,gates);
  drawPlaza(scene,ground);
  addCastroTheatre(scene, ground);
  addNorthBeachFronts(scene);
  const stunts = createStuntCourse(ground);
  let jumpPadHeld = false;
  const startPositions = {
    ferry: 24,
    'embarcadero-south':24,
    rincon: south ? route.districts[1].s-80 : 24,
    'south-beach':south ? route.districts[2].s-90 : 24,
    ballpark:route.length-210,
    coralee:325,
    framed:630,
    market: 115,
    streetcar: 145,
    crosswalk: 2634,
    piers: 638.27,
    wharf: 2157.65,
    bay: 3627.65,
    'aquatic-park': 3751,
    fort: 4527.65,
    'lower-fort-mason': 4702,
    marina: 5267.65,
    gate: route.districts.at(-2).s + 5,
    crissy: route.length - 100,
  };
  const marine = roads.edges.find(edge => edge.id === 'c19507000');
  const fortView = params.get('view') === 'fort-point' && marine;
  const approach = fortView && makeRoute({edges:[{...marine,width:marine.widthM}],districts:[]});
  const traffic = createTraffic(world, route, roads, intersections),
    parked = createParked(world, roads, route, parking);
  const occupied = (x,z) => !parked.open(x,z,9) || traffic.vehicles.some(v=>Math.hypot(v.state.x-x,v.state.z-z)<12);
  const initial = cityStart ? cityStart.s : randomEntry ? randomStart(world,route,occupied) : fortView ? approach.length - 155 : startPositions[viewName] ?? 24;
  const shoreStart=bank ? makeCar(bank.xz[0],bank.xz[1],-Math.PI/2,ground(...bank.xz)) : null;
  const localStart=shoreStart ?? (cityStart ? spawnCab(world,cityStart.route,cityStart.s) : stunts.start(viewName) ?? fortMasonStart(viewName,world,route) ?? aquaticParkStart(viewName,world));
  let car = localStart ?? spawnCab(world, approach || route, initial),
    pos = route.nearest(car.x, car.z);
  // ?cab=<sports id> starts in that sports car; the taxi waits 8 m behind it.
  const startModel = sportsVehicles.find(model => model.id === params.get('cab'));
  const startRide = startModel && rideRecord(startModel, makeCar(car.x, car.z, car.heading, ground(car.x, car.z)));
  if (startRide) {
    parked.cars.push(startRide);
    const bx = car.x - Math.sin(car.heading) * 8, bz = car.z + Math.cos(car.heading) * 8;
    car = makeCar(bx, bz, car.heading, ground(bx, bz));
  }
  const routeCurbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
  const markings = await streetJson('street-markings.json');
  const presidio = createPresidioSite({ world, roads, routeCurbs });
  const quality = low ? 'low' : 'high';
  const harborGrade = createHarborGrade(scene, { world, roads, routeCurbs, shadows: !low, streamed: true });
  addFishermansWharf(scene);
  const pier35 = addPier35Shed(scene, world);
  const ferryArch = addFerryArch(scene, world);
  addBerths(scene, sky.waterY);
  addPier41Vessels(scene, sky.waterY);
  addPier45Museum(scene, sky.waterY);
  addPier45Plaza(scene, ground);
  const sheds = addPier45Sheds(scene,world);
  const franciscan = addFranciscan(scene,world);
  const bakery = addWharfBakery(scene,world);
  const turnaround = addTurnaround(scene,world);
  const hydePier = addHydePier(scene,world);
  const warehouse = addHaslettWarehouse(scene,world);
  const rowingClubs = addHydeClubs(scene,world);
  const bakeryCourt = addBakeryCourt(scene,world);
  const wharfWheels = addWharfWheels(scene, ground);
  const skyStarBoarding = addSkyStarBoarding(scene, ground);
  const littleEmbarcadero = addLittleEmbarcadero(scene);
  const pier41Plaza = addPier41Plaza(scene, ground);
  const pier41Landings = addPier41Landings(scene, world);
  const pier41Buildings = addPier41Buildings(scene, world);
  const bikeTrail = makeMarinaTrail(northRoute, roads);
  const groundCover = createCoastalGround(scene, (x,z)=>pierCut(x,z)||harborGrade.model.bankAt(x,z) ? harborGrade.drawnGround(x,z) : ground(x,z), renderer, bikeTrail.clearance);
  const pier39 = createPier39(scene, world, ground, groundCover);
  const southWaterfront = createSouthWaterfront(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows: !low, benchModels: true });
  const chinaBasin = createChinaBasin(scene, ground, sky.waterY);
  const pavement = createCurbView(
    scene,
    route,
    routeCurbs,
    world,
    curbRoads(roads),
    markings,
  );
  const curbs = harborGrade.wrapCurbs({
    ...pavement,
    contact(x, z) {
      const curb = presidio.contact(x, z) || pavement.contact(x, z);
      const deck = southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? pier39.platformHeight(x, z);
      return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);
    },
  });
  curbs.stream.prime(car);
  // Benches, bins, hydrants, news and bike racks on the streamed sidewalks; ?furniture=0 turns them off.
  const furniture = params.get('furniture') === '0' ? null : createStreetFurnitureLayer(scene, {
    routeSegments: routeCurbs.segments, stream: curbs.stream, roads, streetJson, assetRoot: CITY_ASSET_ROOT, shadows: !low,
    obstacles: () => streetFurniture.footprints(),   // the kit's hand-placed and kit-only props keep their spots
  });
  // Bike-share stations from models/bike-share/stations.json on the same sidewalks; ?bikeshare=0 turns them off.
  const bikeShare = params.get('bikeshare') === '0' ? null : createBikeShareLayer(scene, {
    routeSegments: routeCurbs.segments, stream: curbs.stream, assetRoot: CITY_ASSET_ROOT, shadows: !low,
  });
  const surface = createDrivingSurface(roads, lawns);
  const goldenGatePark=createGoldenGatePark(scene,terrainGround,renderer);
  southWaterfront.registerGrass(groundCover);
  const muni = await streetJson('muni.json');
  const metro = createEmbarcaderoMetro(scene, muni, ground);
  const streetcars = createStreetcars(scene, {
    world,
    roads,
    muni,
    assetRoot: CITY_ASSET_ROOT, renderer,
    quality: low ? 'low' : 'high',
  });
  const westBluff=createWestBluff(scene,ground);
  const tireHeight = (x, z) => {
    const westDeck=westBluff.deckAt(x,z);
    if(westDeck!=null)return westDeck-ground(x,z)-CURB_BASE_LIFT;
    const shore = shoreSurface(x, z);
    return shore ? shore.y - ground(x, z) - CURB_BASE_LIFT : curbs.contact(x, z) || streetcars.contact(x, z) || surface.height(x, z);
  };
  const curbTop = stoneTop(routeCurbs.segments);
  const lagoonWalk = addLagoonWalk(scene,(x,z) => curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? ground(x,z));
  const trailCurbTop = south ? stoneTop(makeCurbs(northRoute, roads, world).segments) : curbTop;
  const marinaSeed=params.has('perf')&&params.has('marinaSeed')?Number(params.get('marinaSeed')):undefined;
  const runClub = createRunClub(scene,ground,marinaSeed);
  const streetFurniture = createStreetFurniture(scene,{ground,surface:(x,z)=>curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? southWaterfront.deckHeight(x,z),segments:routeCurbs.segments,sites:benchSites(southWaterfront.plan.benches),junctions:markings.junctions,shadows:!low,leave:furniture?LAYER_KINDS:[]});
  // Patio tables beside real cafe, restaurant and bar doors on the played streets; ?patio=0 turns them off.
  const patio = params.get('patio') === '0' ? null : createPatioLayer(scene, { roads, streetJson, sidewalk: (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z), assetRoot: CITY_ASSET_ROOT, shadows: !low });
  const trailLife = createTrailLife(scene,{trail:bikeTrail,ground,curbTop:trailCurbTop,harborGrade,low});
  const transit = createStreetcarRiders(streetcars,{ground,stripTop:curbTop});
  const cameraDirection = new T.Vector3();
  const streetViewer = {x:car.x,z:car.z,fx:Math.sin(car.heading),fz:-Math.cos(car.heading)};
  let transitPeople = transit.people(), guests = trailLife.fliers;
  let roadFeel = { grip: 1, drag: 0, soft: 0 };
  let suspension = restingSuspension(wheelSupports(car, tireHeight));
  let previousCar = car, previousSprings = suspension;
  const bodyFilter = createBodyFilter();
  let rendered = drivingPose(car, car, suspension, suspension, 1);
  const trails = createTireTrails(scene, ground, curbs);
  let tireSound = 0;
  const street = harborGrade.wrapRoadside(createRoadside(scene, route, world, curbs, roads));
  parked.cars.push(...bakeryCourt.parkedCars, ...presidio.parkedCars(), ...presidio.terminusParkedCars(), ...landingParkedCars(southWaterfront.deckHeight));
  // Sports cars: one of each parks near the Marina Boulevard start. The Embarcadero has no street
  // parking near the Ferry Building start; that pair takes the Pier 3 lot ahead on the right.
  placeShowCars(parked.cars, [{...spawnCab(world, northRoute, startPositions.ferry), reach: 520}, spawnCab(world, northRoute, startPositions.marina)], sportsVehicles);
  const frontages = createPresidioFrontagesView(scene, presidio, { ground, renderer, quality });
  const [trafficView, showParked, promenade] = await Promise.all([
    createTrafficView(scene, traffic),
    createParkedView(scene, parked),
    createPromenade(scene, {
      route,
      world,
      curbs,
      assetRoot: CITY_ASSET_ROOT,
      roadside: street,
      traffic: traffic.vehicles,
      curbTop,
      convertible: cab.vaultEntry,
      vaultExit: cab.vaultExit,
      riderReady: cab.boarding.ready,
      density: low ? 0.62 : 1,
      areas: south ? southWalks(route) : undefined,
      low,
    }).catch((error) => {
      console.warn('Promenade unavailable', error);
      return null;
    }),
  ]);
  clipStripes(addRoadMarkings(scene, route, roads, ground));
  const updateNeighborhoodPaint = createNeighborhoodMarkings(scene,route,roads,ground);
  const crossings = promenade && createCrosswalks({ world, route, curbs, markings, intersections, roadside: street, low });
  const neighborhoodWalkers = promenade && createNeighborhoodWalkers(curbs.stream,world);
  const marinaRestaurants = createMarinaRestaurants(scene, world, { quality });
  const marinaHouses = createMarinaHouses(scene, world, { quality });
  const pradoFrontages = createPradoFrontages(scene, world, { quality });
  const replacedIds = new Set([...marinaReplacements, ...presidioReplacements, ...marinaHouses.replacedIds, ...marinaRestaurants.replacedIds, ...pradoFrontages.replacedIds]);
  const replacedBuildings = world.tiles.flatMap(tile => (tile.buildings ?? []).filter(building => replacedIds.has(building.id)));
  const museumParc=addMuseumParc(scene,world);
  const footPavement=createFootPavement();
  const city = await createCity(scene, car, terrainGround, {
    footSurfaces:footPavement.surfaces,
    lagoonMaterial:sky.lagoonMaterial, lagoonReflection:sky.lagoonReflection,
    surveyedMarin: !!scene.getObjectByName('atmosphere-landforms'),
    streetJson, roads, intersections, breakables:street.breakables, replacedBuildings: replacedBuildings.concat(museumParc, replacedPortBuildings, pier39.replacedBuildings, pier35.replacedBuildings, ferryArch.replacedBuildings, pier41Buildings.replacedBuildings, franciscan.replacedBuildings, sheds.replacedBuildings, hydePier.replacedBuildings, turnaround.replacedBuildings, warehouse.replacedBuildings, rowingClubs.replacedBuildings, bakery.replacedBuildings),
    onTilePrepared(root) {
      harborGrade.trimCityGround(root);
      trimBallparkQuay(root);
      footPavement.register(root);
    },
  });
  createStreetCrossings(scene, ground, !low);
  const ballpark = createBallpark(scene, { ground, quality, shadows: !low });
  const ferries = createFerries(scene);
  const sculptureGround = (x,z) => southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z) ?? ground(x,z);
  const rincon = createRinconArt(scene,sculptureGround);
  const publicArt = createPublicArt(scene,{world,quality:low?'low':'high',shadows:!low,loopGround:sculptureGround});
  const harbor = createHarbor(scene, {
    world,
    surveyedFuelDock:true,
    ground: harborGrade.drawnGround,
    roads,
    waterY: sky.waterY,
    quality: low ? 'low' : 'high',
  });
  const marinaLandmarks = createMarinaLandmarks(scene, {
    groceryName: 'Safeway',
    world, roads, ground, quality, waterY: sky.waterY, harborPlan: harbor.plan,
  });
  sky.harborReflection?.setReflectors([harbor.group,marinaLandmarks.sites['fort-mason']?.main,marinaLandmarks.sites.harbor?.main,harborGrade.group]);
  const wetPavement = createWetPavement({
    renderer,
    scene,
    camera,
    heightAt: city.heightAt,
    roads,
    exclude: [
      ...cab.reflectionExclusions,
      trafficView.group,
      scene.getObjectByName('atmosphere-landforms'),
    ],
    keep: mesh => {
      for (let p = mesh; p; p = p.parent) if (p === cab.reflectionExclusions[0]) return false;
      return /light|lamp/i.test(mesh.material?.name ?? '');
    },
    quality: low ? 'off' : 'auto',
  });
  const waterCrash=createWaterCrash(), drawWaterCrash=createWaterCrashView(scene);
  function deckAt(x,z) {
    return pierFloor(x,z) ?? westBluff.deckAt(x,z) ?? southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z)
      ?? pier39.platformHeight(x,z) ?? wharfHeight(x,z) ?? harborGrade.model.deckAt(x,z);
  }
  const levelAt=(x,z)=>waterLevel(world,x,z,deckAt);
  const clearSpawn=(x,z,heading)=>dryCabPose(world,ground,levelAt,nearbyObjects,x,z,heading);
  const updateBusinesses=createBusinessFronts(scene);
  const passing = createTourPassing();
  const tourStall = createTourStallMonitor();
  const dispatch=createCityDispatch(roads,world,parked), recentDropStreets=[];
  const dispatchCurbs={contact:(x,z)=>curbs.contact(x,z) || curbs.stream.plannedContact(x,z)};
  let navigation=cityStart?.route ?? route, leg=0;
  let rules = intersections.forRoute(navigation);
  let simTick = 0,
    ruleState = {},
    waitingFor = null, signalWait = null,
    lastContact = null;
  const footWorld = coffeeFootWorld(restaurantFootWorld(museumFootWorld(world)));
  const footChase = createChase(camera, footWorld);
  const chase = createChase(camera, world),
    markers = createMarkers(scene, ground, !promenade),
    instruments = createInstruments(route, { world, roads, districts, boundary });
  if (streetCrossing) {
    pos = navigation.nearest(car.x,car.z);
    instruments.setRoute(navigation);
  }
  let weather = Object.hasOwn(WEATHER_CHOICES, params.get('weather')) ? params.get('weather') : DEFAULT_WEATHER;
  let wetness = WEATHER_CHOICES[weather].roadFilm;
  let reflectionIntensity = 0.34;
  let rideLight = 0, rideLightTarget = 0;
  let mode = 'intro',
    fare = null,
    previous = performance.now(),
    accumulator = 0,
    seconds = 0,
    lastHud = -1,
    finished = false;
  let cameraMode = 'chase',
    audioContext,
    bus,
    synth,
    bodyTone,
    streetAudio,
    radio,
    engine,
    muted = false,
    lastInput = {},
    braking = false, hornHeld = false;
  let lastStat = 0,
    intervals = [],
    recentP95 = 0,
    recentFps = 0;
  const cameraInput = createCameraInput(
    renderer.domElement,
    () => mode !== 'intro' && mode !== 'flight',
  );
  const flightPanel = $('flight');
  const flight = createFreeFlight({ camera, canvas: renderer.domElement, panel: flightPanel, world, districts: districts.districts, roads });
  let returnMode = 'intro', returnFov = camera.fov;

  function clearMotion() {
    keys.clear(); touch.clear(); cameraInput.clear(); flight.clear();
    touchDriving = false; parkedTapAt = null; keySteer = 0; keyPedal = 0;
    streetAudio?.horn(false);
  }
  function startFlight(at = walking.player ?? car, districtId = null) {
    returnMode = mode;
    returnFov = camera.fov;
    clearMotion();
    menu(false);
    mode = 'flight';
    flight.moveTo(at.x, at.z, at.heading ?? 0);
    if (districtId) flight.visit(districtId);
    camera.fov = 62; camera.updateProjectionMatrix();
    flight.update(0);
    $('intro').hidden = $('hud').hidden = true;
    flightPanel.hidden = false;
    $('flight-return').textContent = returnMode === 'intro' ? 'Back to start' : walking.player ? 'Return to walking' : returnMode === 'tour' ? 'Resume ride along' : 'Return to taxi';
    document.body.classList.add('playing');
    if (bus) bus.gain.setTargetAtTime(0, audioContext.currentTime, .05);
    $('world').focus({ preventScroll:true });
    lastHud = -1;
  }
  function leaveFlight() {
    clearMotion();
    mode = returnMode;
    flightPanel.hidden = true;
    $('intro').hidden = mode !== 'intro';
    $('hud').hidden = mode === 'intro';
    document.body.classList.toggle('playing', mode !== 'intro');
    camera.fov = returnFov; camera.updateProjectionMatrix();
    if (walking.player) footChase(walking.player, 0, true);
    else chase(car, 0, true);
    curbs.stream.update(mode==='intro' && surveyViewer ? surveyViewer : walking.player ?? car);
    if (bus) bus.gain.setTargetAtTime(muted ? 0 : .48, audioContext.currentTime, .05);
    (mode === 'intro' ? $('fly-start') : $('world')).focus({ preventScroll:true });
    lastHud = -1;
  }
  const steering = $('steering');
  let touchDriving = false,
    keySteer = 0,
    keyPedal = 0,
    gamepadDriving = false,
    nextPulse = 0;
  const touch = bindTouchDriving(steering, document.querySelectorAll('#touch [data-key]'), () => {
    if (mode === 'tour') chooseMode('driver');
    touchDriving = true;
    gamepadDriving = false;
  });
  function requestJump() {
    if (mode === 'driver' && walking.player && $('options').hidden) walking.jump();
  }
  $('jump').onclick = requestJump;
  const currentPad = () => Array.from(navigator.getGamepads?.() ?? []).find((pad) => pad?.connected);
  const keys = new Set(),
    controls = new Set(['shift','w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ']);
  const foot = (...names) => names.some((key) => keys.has(key));
  function nearbyObjects(point) {
    const shopLeaves = pier39.shopDoors.nearby(point);
    return [...runClub.nearby(point), ...streetFurniture.nearby(point), ...shopLeaves, ...(neighborhoodWalkers?.nearby(point) ?? []), ...westBluff.nearby(point), ...lagoonWalk.nearby(point), ...turnaround.nearby(point), ...hydePier.nearby(point), ...bakeryCourt.nearby(point), ...wharfWheels.nearby(point), ...skyStarBoarding.nearby(point), ...pier41Plaza.nearby(point), ...littleEmbarcadero.nearby(point), ...street.nearby(point), ...presidio.nearby(point), ...southWaterfront.nearby(point), ...rincon.nearby(point),
      ...publicArt.nearby(point), ...parked.nearby(point), ...traffic.nearby(point), ...streetcars.nearby(point), ...metro.nearby(point)];
  }
  function footSupportHeight(x,z,feetY) {
    const diningFloor=restaurantFloor(x,z);
    if (diningFloor!==null && Math.abs(feetY-diningFloor)<1.5) return diningFloor;
    const raised=pierFloor(x,z) ?? westBluff.deckAt(x,z) ?? skyStarBoarding.footHeight(x,z) ?? shoreSurface(x,z)?.y ?? clubFootHeight(x,z)
      ?? museumFootHeight(x,z) ?? southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z)
      ?? pier39.shopFloor(x,z) ?? pier39.platformHeight(x,z) ?? wharfHeight(x,z);
    const floor=footPavement.height(x,z,feetY);
    const stone=curbTop(x,z) ?? curbs.stream.stoneTop(x,z);
    const island=streetcars.contact(x,z) || presidio.contact(x,z);
    const harbor=harborGrade.model.deckAt(x,z) || harborGrade.model.lotAt(x,z);
    // A reachable curb stays available beneath an overhead deck.
    const reachable = y => y != null && y <= feetY + ROOF_STEP_M ? y : -Infinity;
    const contact = Math.max(floor ?? -Infinity, reachable(raised), reachable(stone),
      island > 0 ? reachable(ground(x,z) + CURB_BASE_LIFT + island) : -Infinity,
      harbor ? reachable(harborGrade.drawnGround(x,z)) : -Infinity);
    return Number.isFinite(contact) ? contact : null;
  }
  const restaurant = addRestaurantDoors(scene);
  const walking = createOnFoot(scene, {...footWorld,walkableGround:(x,z)=>pierFloor(x,z) ?? coffeeFloor(x,z) ?? restaurantFloor(x,z) ?? westBluff.deckAt(x,z) ?? beachWalkingGround(x,z)}, !low, point => [
    ...restaurant.nearby(point), ...nearbyObjects(point), ...museumFootObstacles(point),
    ...(promenade?.state.people ?? []).filter(p => Math.hypot(p.x-point.x, p.z-point.z) < 4).map(p => ({x:p.x, z:p.z, r:.32, person:true})),
  ], footPavement, footSupportHeight);
  let parkedTapAt = null, walkPadHeld = false;
  const tapWindow = 220;
  // Driving a parked sports car: it becomes `car` until the player parks it again. The taxi stays
  // parked where the player left it (taxiPark) and its fares pause.
  let riding = null, taxiPark = null, parkedDirty = false, rideLoading = false;
  const taxiRig = { ...chase.rig };
  const rideViews = new Map();
  function rideView(id) {
    if (!rideViews.has(id)) {
      const pending = createCab(scene, renderer, true, id).then(view => {
        view.setVisible(false);
        view.setReflection(env);
        view.setWeather(WEATHER_CHOICES[weather].lamps, weather, { instant: true });
        return view;
      });
      rideViews.set(id, pending);
      pending.catch(() => rideViews.delete(id));
    }
    return rideViews.get(id);
  }
  function nearbyRide() {
    return walking.player ? sportsNear(parked.cars, walking.player, 2.5, v => walking.canEnter(v.state)) : null;
  }
  async function enterRide(v, startup = false) {
    if (rideLoading || riding) return;
    rideLoading = true;
    let view;
    try { view = await rideView(v.model.id); }
    catch (error) { console.warn('Sports car unavailable', error); return; }
    finally { rideLoading = false; }
    if (!startup && (!walking.player || v.taken)) return;
    taxiPark = { car, springs: startup ? suspension : rendered.suspension };
    v.taken = true;
    parkedDirty = true;
    view.setPaint(parkedTint(v, []));
    view.setVisible(true);
    riding = { record: v, view };
    if (!startup) walking.enter();
    car = makeCar(v.state.x, v.state.z, v.state.heading, ground(v.state.x, v.state.z));
    suspension = restingSuspension(wheelSupports(car, tireHeight));
    previousCar = car;
    previousSprings = suspension;
    bodyFilter.reset();
    engine = undefined;
    Object.assign(chase.rig, view.ride.chase);
    if (cameraMode === 'cabin') cameraMode = 'chase';
    if (mode === 'tour') chooseMode('driver');
    syncWalkingControls();
  }
  function parkRide() {
    const v = riding.record;
    v.state = v.home = makeCar(car.x, car.z, car.heading, ground(car.x, car.z));
    v.taken = false;
    v.awake = false;
    v.body = null;
    parkedDirty = true;
    riding.view.setVisible(false);
    riding = null;
    car = taxiPark.car;
    taxiPark = null;
    suspension = restingSuspension(wheelSupports(car, tireHeight));
    previousCar = car;
    previousSprings = suspension;
    bodyFilter.reset();
    engine = undefined;
    Object.assign(chase.rig, taxiRig);
  }
  function leaveRide() {
    if (!walking.leave(car)) return;
    parkRide();
    syncWalkingControls();
  }
  /** E: get into a parked sports car next to the walker, or out of the one being driven. */
  function driveKey() {
    if (mode === 'intro' || mode === 'flight') return false;
    if (riding) { leaveRide(); return true; }
    const v = nearbyRide();
    if (v) enterRide(v);
    return Boolean(v);
  }
  function syncWalkingControls(clearKeys = true, keepCamera = false) {
    const outside = Boolean(walking.player);
    $('walk').textContent = outside ? 'Get back in · F' : riding ? 'Get out · E' : 'Get out · F';
    $('ride').disabled = outside || Boolean(riding);
    $('meter').hidden = outside || Boolean(riding);
    $('jump').hidden = !outside;
    for (const [key, driving, onFoot] of [['w','Gas','Walk'],['s','R','Back'],['shift','Boost','Run']]) {
      const button = document.querySelector('#touch [data-key="'+key+'"]');
      button.textContent = outside ? onFoot : driving;
      button.setAttribute('aria-label', outside ? onFoot : {w:'Throttle',s:'Reverse',shift:'Boost'}[key]);
    }
    document.querySelector('#touch [data-key="brake"]').hidden = outside;
    parkedTapAt = null;
    // A move key held to hurry the door sequence stays held when walking begins.
    if (clearKeys) { keys.clear(); touch.clear(); }
    keySteer = 0; keyPedal = 0;
    // The door sequence has already brought the camera round: no reset, so no cut.
    if (!keepCamera) {
      cameraInput.clear();
      if (walking.player) footChase(walking.player, 0, true);
      else chase(car, 0, true);
    }
    menu(false);
    lastHud = -1;
  }
  // The driver's door (waterfront/driver-door): getting out and back in is a short sequence on
  // the driver's own body. `doorWalk` is the walk to the door before getting in; `doorSettle`
  // lets the springs finish settling after the walker has taken over.
  let doorWalk = null, doorPlan = null, doorSettle = 0;
  const forcedDoor = params.get('driverDoor');
  function cancelDriverDoor() {
    doorWalk = null;
    if (cab.driverDoor.active) cab.driverDoor.cancel(car.steer);
  }
  function endDriverDoor() {
    if (cab.driverDoor.kind === 'exit') {
      walking.begin(doorPlan.end);
      cab.driverDoor.finish(walking.handoff);
      doorSettle = 72;
      syncWalkingControls(false, true);
    } else {
      cab.driverDoor.finish(null, car.steer);
      // The driving camera starts where the door sequence left the view (a long first step
      // settles it at once on the car and on the player's own orbit): no cut.
      chase(car, 1, true, suspension.offset, cameraInput.sample(0, currentPad()));
    }
  }
  function toggleWalking() {
    if (mode === 'intro') return;
    // Mid-sequence the player has control again in under three seconds; a second press
    // during the walk to the door calls it off.
    if (cab.driverDoor.active) return;
    if (riding) { leaveRide(); return; }
    if (doorWalk) { doorWalk = null; return; }
    if (walking.player) {
      if (!walking.canEnter(car)) {
        const v = nearbyRide();
        if (v) enterRide(v);
        return;
      }
      const plan = cab.driverDoor.plan('enter', car, walking, {from:walking.player, prefer:forcedDoor});
      if (plan) { doorWalk = {plan, at:0, time:0}; keys.clear(); touch.clear(); return; }
      walking.enter();
    } else {
      if (promenade?.holdCab() || door.fraction > 0) return;
      const stopped = car.grounded && Math.hypot(car.speed, car.lateral) <= 0.4;
      const plan = stopped ? cab.driverDoor.plan('exit', car, walking, {prefer:forcedDoor}) : null;
      if (plan && cab.driverDoor.start('exit', plan, {car})) {
        doorPlan = plan;
        if (mode === 'tour') chooseMode('driver');
        car = {...car, speed:0, lateral:0, yawRate:0};
        previousCar = car;
        walking.preload();
        parkedTapAt = null;
        keys.clear(); touch.clear(); keySteer = 0; keyPedal = 0;
        // The on-foot camera takes over on the car's own pose and moves with the driver: no cut.
        const subject = cab.driverDoor.camera(car, suspension.offset);
        footChase(subject.pose, 1, true, subject.lift, cameraInput.sample(0, currentPad()));
        menu(false);
        return;
      }
      if (!walking.leave(car)) return;
      if (mode === 'tour') chooseMode('driver');
      car = {...car, speed:0, lateral:0, yawRate:0};
      previousCar = car;
    }
    syncWalkingControls();
  }
  // The walk to the door: the walking simulation steers the player to the stance behind the
  // door's sweep, then the sequence starts from the very point the walker stands on.
  function stepDoorWalk(pad) {
    const walk = doorWalk, player = walking.player;
    const taken = foot('w','a','s','d','arrowup','arrowdown','arrowleft','arrowright') || Math.hypot(pad?.axes[0] ?? 0, pad?.axes[1] ?? 0) > .3 || touch.active;
    walk.time += DT;
    if (taken || !walking.canEnter(car)) { doorWalk = null; return; }
    // The stance cannot be reached in time (something is in the way): get in as before.
    if (walk.time > DRIVER_DOOR.approachLimit) { doorWalk = null; walking.enter(); syncWalkingControls(); return; }
    const last = walk.at === walk.plan.path.length - 1;
    const target = worldXZ(car, ...walk.plan.path[walk.at]);
    // The motion starts from the very point the walker stops on, so a loose arrival is exact
    // enough, as long as that point is outside the door's sweep.
    const go = walkToward(player, target.x, target.z, {last, dt:DT, reach:cab.driverDoor.outsideSweep(walk.plan, car, player) ? DRIVER_DOOR.arrive : .08});
    if (go.arrived && !last) { walk.at++; return; }
    if (!go.arrived) { walking.step({steer:go.steer, throttle:go.throttle, brake:0, actions:0}, car, 1); return; }
    const turn = turnToward(player, walk.plan.end.heading, DT);
    if (Math.abs(turn.err) > DRIVER_DOOR.facing || Math.abs(player.speed) > .5) {
      walking.step({steer:turn.steer, throttle:0, brake:0, actions:0}, car, 1);
      return;
    }
    doorWalk = null;
    if (!cab.driverDoor.start('enter', walk.plan, {car, foot:player, handoff:walking.handoff})) { walking.enter(); syncWalkingControls(); return; }
    doorPlan = walk.plan;
    walking.enter();
    syncWalkingControls(true, true);
  }
  $('walk').onclick = toggleWalking;
  if (matchMedia('(pointer:coarse)').matches)
    $('help').textContent = 'Drag to steer · Gas to cruise · Brake to stop · Menu to get out or back in';
  const perf = params.has('perf') ? $('perf') : null;
  if (perf) perf.hidden = false;
  function applyWeather(instant = false) {
    const { lamps, pavement } = WEATHER_CHOICES[weather];
    rideLightTarget = weather === 'dusk' ? .43 : Number(lamps === 'dusk');
    if (instant) rideLight = rideLightTarget;
    cab.setWeather(lamps, weather, {instant});
    for (const pending of rideViews.values()) pending.then(view => view.setWeather(lamps, weather, {instant}));
    // The route uses a sunset HDR. Reduce its fill as the sky fades to night.
    reflectionIntensity = weather === 'night' ? PRESETS.night.envIntensity : 0.34;
    if (instant) scene.environmentIntensity = reflectionIntensity;
    sky.setWeather(weather, { instant });
    city.setWeather(weather);
    bikeShare?.setWeather(weather);
    marinaHouses.setWeather(weather);
    marinaRestaurants.setWeather(weather);
    pradoFrontages.setWeather(weather);
    street.setWeather(lamps);
    harbor.setWeather(weather);
    skyStarBoarding.setWeather(weather);
    harborGrade.setWeather(pavement);
    patio?.setWeather(lamps, weather);
    curbs.setWet(WEATHER_CHOICES[weather].roadFilm);
    trailLife.setWeather(WEATHER_CHOICES[weather].roadFilm);
    marinaLandmarks.setWeather(lamps);
    frontages.setWeather(pavement);
    southWaterfront.setWeather(lamps);
    publicArt.setWeather(lamps);
    streetcars.setWeather(lamps);
    for (const picker of weatherPickers) {
      picker.value = weather;
      picker.disabled = false;
    }
  }
  function chooseWeather(id) {
    if (!Object.hasOwn(WEATHER_CHOICES, id) || weather === id) return;
    weather = id;
    const url = new URL(location.href);
    url.searchParams.set('weather', weather);
    history.replaceState(history.state, '', url);
    applyWeather();
  }
  function cycleWeather() {
    chooseWeather(weatherIds[(weatherIds.indexOf(weather) + 1) % weatherIds.length]);
  }
  function sound() {
    if (audioContext) {
      audioContext.resume().catch(() => {});
      return;
    }
    try {
      audioContext = new AudioContext();
      bus = audioContext.createGain();
      bus.gain.value = muted ? 0 : 0.48;
      bus.connect(audioContext.destination);
      synth = new VehicleSynth(audioContext, bus);
      bodyTone = createCabBody(audioContext, bus);
      streetAudio = createStreetAudio(audioContext, bus, () => !muted);
      radio = createCabRadio(audioContext,bus,state=>{
        $('radio').textContent = state.blocked ? 'Play Bay FM' : state.enabled ? 'Bay FM · '+state.title : 'Radio off';
        $('radio').setAttribute('aria-pressed',String(state.enabled));
        $('next-track').disabled=!state.enabled;
      }, [{id:'bench-warmup',x:-4263,z:-1183,radius:83},{id:'grade',x:-8561,z:2158,radius:80},
        {id:'bridge-paint',x:-7100,z:-1760,radius:440},{id:'wharf-seal',x:-1600,z:-1550,radius:175},
        ...businessSites.map(site=>({id:site.id,x:site.center[0],z:site.center[2],radius:48})),
        ...LOOP_WORKS, {id:'cupids-span', ...CUPIDS_SPAN_CENTER},
        ...RIBBON_LINE.filter((_,i) => i % 4 === 0).map(([x,z]) => ({id:'promenade-ribbon',x,z,radius:50}))], () => muted);
      audioContext.resume().catch(() => {});
    } catch {
      /* Keyboard driving remains available on devices without a sound context. */
    }
  }
  function changeMute() {
    muted = !muted;
    if (muted) { radio?.cancelBreak(); streetAudio?.silenceSpeech(); }
    if (bus) bus.gain.setTargetAtTime(muted ? 0 : 0.48, audioContext.currentTime, 0.05);
    $('mute').textContent = muted ? 'Sound off' : 'Sound on';
    $('mute').setAttribute('aria-pressed', String(!muted));
  }
  function streetViewUrl(x, z, forwardX, forwardZ) {
    const { lat, lon } = toLatLon(x, z);
    const heading = (Math.atan2(forwardX, -forwardZ) * 180 / Math.PI + 360) % 360;
    return panoLink(lat,lon,heading);
  }
  function updateStreetView() {
    const viewer = walking.player ?? car;
    camera.getWorldDirection(cameraDirection);
    $('street-view').href = streetViewUrl(viewer.x, viewer.z, cameraDirection.x, cameraDirection.z);
  }
  function menu(open) {
    if (open) updateStreetView();
    $('options').hidden = !open;
    $('menu').setAttribute('aria-expanded', String(open));
    if (!open && mode !== 'intro') $('world').focus({ preventScroll: true });
  }
  function chooseMode(next) {
    tourStall.reset();
    const entering = mode === 'intro';
    if (next === 'tour') {
      touch.clear(); touchDriving = false;
      // The stunt start faces down a parking aisle. A guided fare starts on its mapped street.
      if(entering && bank && cityStart)reset(cityStart.s,cityStart.route);
      else if (entering && stuntSites.some(site=>site.id===viewName)) {
        const streetStart = navigation.nearest(car.x,car.z);
        reset(Math.min(streetStart.s,startPositions.crissy),navigation);
      }
    }
    passing.reset();
    mode = next;
    $('intro').hidden = true;
    $('hud').hidden = false;
    document.body.classList.add('playing');
    $('ride').textContent = mode === 'tour' ? 'Take the wheel' : 'Ride along';
    if (entering) {
      chase(car, 0, true);
      sound();
    }
    menu(false);
    lastHud = -1;
  }
  function changeLeg(next) {
    tourStall.reset();
    passing.reset();
    navigation=next;
    rules=intersections.forRoute(next);
    ruleState={};
    waitingFor=null;
    pos=next.nearest(car.x, car.z);
    instruments.setRoute(next);
  }
  function recoverCab(safePose) {
    const p = safePose ?? recoveryPose(car, roads, world, ground, nearbyObjects);
    if (!p) { menu(false); return false; }
    cancelDriverDoor();
    if (walking.player) { walking.enter(); syncWalkingControls(); }
    tourStall.reset();
    passing.reset();
    car = makeCar(p.x,p.z,p.heading,p.y);
    curbs.stream.reset(car);
    pos = navigation.nearest(car.x, car.z);
    bodyFilter.reset();
    suspension = restingSuspension(wheelSupports(car,tireHeight));
    previousCar = car;
    previousSprings = suspension;
    trails.reset();
    lastContact = null;
    tireSound = 0;
    engine = undefined;
    ruleState = {};
    waitingFor = null;
    keys.clear();
    touch.clear();
    keySteer = 0;
    keyPedal = 0;
    cameraInput.clear();
    chase(car,0,true);
    menu(false);
    lastHud = -1;
    return true;
  }
  function reset(s, targetRoute=route) {
    cancelDriverDoor();
    if (riding) parkRide();
    waterCrash.reset();
    if (walking.player) { walking.enter(); syncWalkingControls(); }
    changeLeg(targetRoute);
    bodyFilter.reset();
    leg=0;
    car = spawnCab(world, navigation, s);
    curbs.stream.reset(car);
    pos = navigation.nearest(car.x, car.z);
    suspension = restingSuspension(wheelSupports(car, tireHeight));
    previousCar = car;
    previousSprings = suspension;
    lastContact = null;
    trails.reset();
    door.reset();
    promenade?.resetRide();
    tireSound = 0;
    fare = null;
    engine = undefined;
    finished = false;
    nextDispatchTick = simTick + 18;
    recentDropStreets.length=0;
    lastReceipt=null;
    nearbyHail = null; pullOverArmed = false; curbDwell = 0;
    ruleState = {};
    waitingFor = null;
    lastInput = {};
    braking = false;
    gamepadDriving = false;
    nextPulse = 0;
    keys.clear();
    keySteer = 0;
    keyPedal = 0;
    touch.clear(); touchDriving = false;
    cameraInput.clear();
    chase(car, 0, true);
    accumulator = 0;
    $('fare').textContent = 'Start taxi fare';
    menu(false);
    lastHud = -1;
  }
  let store;
  try { store=localStorage; } catch { store=null; }
  const meter=createTaximeter(store);
  let lastReceipt=null, nextDispatchTick = 0, nearbyHail = null, pullOverArmed = false, curbDwell = 0, farePadHeld = false;
  const canLoad = target => clearFareStop(world, curbs, parked, target);
  const canPlanLoad = target => clearFareStop(world, dispatchCurbs, parked, target);
  function lettingRiderOut() {
    const state = promenade?.passenger()?.state;
    return !fareTarget(fare) && (state === 'boarded' || state === 'exiting' || state === 'alighting');
  }
  function acceptHail(hail) {
    if (fareTarget(fare) || lettingRiderOut()) return;
    const sequence=meter.read().rides+1;
    const manual=mode==='driver';
    let trip=dispatch.booking(car,sequence,canPlanLoad,hail,manual,recentDropStreets);
    if(!trip && hail)trip=dispatch.booking(car,sequence,canPlanLoad,null,manual,recentDropStreets);
    // A wharf apron can connect to the original approach outside the street graph.
    if(!trip && navigation===route && pos.dist<20){
      const next=startFare(route,pos.s,canLoad,null,manual,sequence);
      if(next)trip={route,fare:next};
    }
    if(!trip)return;
    changeLeg(trip.route);
    leg++;
    fare = { ...trip.fare, streetRoute:navigation, tripId:meter.newTrip() };
    recentDropStreets.push(navigation.street(fare.drop.s).name);
    if(recentDropStreets.length>4)recentDropStreets.shift();
    lastReceipt=null;
    nearbyHail = null;
    pullOverArmed = false;
    curbDwell = 0;
    menu(false);
    lastHud = -1;
  }
  function requestRider() {
    if (walking.player || riding || cab.driverDoor.active || fareTarget(fare) || lettingRiderOut()) return;
    acceptHail(nearbyHail ?? promenade?.localHail(car, canLoad));
  }
  function toggleFare() {
    if (lettingRiderOut()) return;
    if (fareTarget(fare)) {
      fare = null;
      pullOverArmed = false;
      curbDwell = 0;
      menu(false);
      lastHud = -1;
    } else {
      // The guided shift uses a forward dispatch so it can drive the whole route.
      acceptHail(null);
    }
  }
  document.querySelector('.itinerary').textContent = cityStart ? cityStart.name : 'City fares · ' + route.street(initial).name;
  if(sight){
    $('intro').classList.add('scenic');
    const { eye, target } = reviewCamera;
    const pano = $('sight-street-view');
    pano.href = streetViewUrl(eye[0], eye[2], target[0] - eye[0], target[2] - eye[2]);
    pano.hidden = false;
    $('title').textContent=surveyId ? 'Building ' + surveyId : sight.name;
    document.querySelector('.itinerary').textContent=surveyId ? 'Street frontage' : sight.place;
    const nextSight=$('next-sight'), all=Object.keys(WATERFRONT_VIEWS);
    nextSight.hidden=Boolean(surveyId || photoView);
    nextSight.onclick=()=>{
      const url=new URL(location.href);
      url.searchParams.set('sight',all[(all.indexOf(sightId)+1)%all.length]);
      location.assign(url);
    };
  }
  const locations=$('waterfront-route');
  const startChoices={'palace-lagoon-bank':'Palace of Fine Arts · lagoon bank','ocean-beach-shore':'Ocean Beach · shoreline',marina:'Marina Green', fort:'Fort Mason', crissy:'Crissy Field', ferry:'Ferry Building',
    'south-beach':'South Beach', ballpark:'Oracle Park', 'third-street-south':"Lefty O’Doul Bridge", 'rincon-road-south':'Rincon Park', ...Object.fromEntries(stuntSites.map(site=>[site.id,site.name])), ...Object.fromEntries(Object.entries(cityStarts).map(([id,[name]])=>[id,name]))};
  for(const [id,name] of Object.entries(startChoices))locations.add(new Option(name,id));
  const sightGroups = {
    Embarcadero:['rincon','rincon-lawn','pier14'],
    'North Beach':['city-lights-booksellers','vesuvio-cafe'],
    Chinatown:['chinatown-gate','grant-california','sing-chong','sing-fat'],
    Japantown:['peace-pagoda','osaka-way','osaka-way-gate'],
  };
  for(const site of businessSites)(sightGroups[site.area] ??= []).push(site.id);
  for(const facade of photoFacades) {
    const district=facade.sight.place.split(' · ').at(-1);
    (sightGroups[district] ??= []).push(facade.key);
  }
  const listed=new Set(Object.values(sightGroups).flat());
  sightGroups['More city landmarks']=Object.keys(WATERFRONT_VIEWS).filter(id=>!listed.has(id))
    .sort((a,b)=>WATERFRONT_VIEWS[a].name.localeCompare(WATERFRONT_VIEWS[b].name));
  for(const [district,ids] of Object.entries(sightGroups)){
    const group=document.createElement('optgroup');group.label=district;
    for(const id of ids){
      const option=new Option(WATERFRONT_VIEWS[id].name,id);option.dataset.sight=id;group.append(option);
    }
    locations.append(group);
  }
  locations.onchange=()=>{
    if(!locations.value)return;
    const next=new URL(location.href);
    for(const param of ['sight','reviewCamera','buildingId','photo'])next.searchParams.delete(param);
    const scenic=locations.selectedOptions[0]?.dataset.sight;
    if(scenic){next.searchParams.delete('view');next.searchParams.set('sight',scenic);}
    else next.searchParams.set('view',locations.value);
    next.searchParams.set('weather',weather);
    location.assign(next);
  };
  $('fly-start').disabled = false;
  $('fly-start').onclick = () => startFlight();
  $('fly-drive').onclick = () => startFlight();
  $('flight-return').onclick = leaveFlight;
  $('drive').textContent = 'Take the wheel';
  $('drive').disabled = $('tour').disabled = false;
  $('drive').onclick = () => chooseMode('driver');
  $('tour').onclick = () => chooseMode('tour');
  $('ride').onclick = () => chooseMode(mode === 'tour' ? 'driver' : 'tour');
  for (const picker of weatherPickers) picker.onchange = () => chooseWeather(picker.value);
  if (photoView || sight?.sourcePhoto) {
    const sourceLink=$('location-photo-source');
    sourceLink.href='https://commons.wikimedia.org/?curid='+(photoId || sight.sourcePhoto);
    sourceLink.hidden=false;
  }
  $('radio-credits').href = radioCredits;
  $('radio').onclick = () => radio?.toggle();
  $('next-track').onclick = () => radio?.next();
  $('mute').onclick = changeMute;
  $('menu').onclick = () => menu($('options').hidden);
  $('restart').onclick = () => {
    street.reset();
    southWaterfront.resetLamps();
    streetcars.reset();
    metro.reset();
    transit.reset();
    crossings?.reset();
    neighborhoodWalkers?.reset();
    traffic.reset();
    parked.reset();
    if(cityStart)reset(cityStart.s,cityStart.route);
    else reset(randomStart(world,route,occupied));
    showParked(car, true);
  };
  $('recover').onclick = () => recoverCab();
  $('fare').onclick = toggleFare;
  $('hail').onclick = requestRider;
  function handleKey(key, pressed) {
    if (pressed) {
      gamepadDriving = false;
      if (touchDriving) { touch.clear(); touchDriving = false; }
      if (mode === 'tour') chooseMode('driver');
      keys.add(key);
    } else keys.delete(key);
  }
  addEventListener('keydown', (event) => {
    const k = event.key.toLowerCase();
    if (mode === 'intro' || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.target instanceof HTMLSelectElement && ['arrowup','arrowdown','arrowleft','arrowright',' ','enter','home','end'].includes(k)) return;
    if (mode === 'flight') {
      if (k === 'escape' && !event.repeat) { event.preventDefault(); leaveFlight(); }
      else if (flight.key(k,true)) event.preventDefault();
      return;
    }
    if (event.target === steering && ['arrowleft', 'arrowright', 'home', 'end'].includes(k)) return;
    if (k === 'q') {
      cameraInput.setRear(true);
      return;
    }
    if (k === 'h') {
      event.preventDefault();
      keys.add(k);
      return;
    }
    if (controls.has(k)) {
      if (
        k === ' ' &&
        event.target instanceof HTMLButtonElement &&
        event.target.matches(':focus-visible')
      )
        return;
      event.preventDefault();
      if (k === ' ' && walking.player) {
        if (!event.repeat) requestJump();
        return;
      }
      if (k !== 's') parkedTapAt = null;
      if (k === 's' && !event.repeat && !walking.player && !keys.size && car.grounded && Math.hypot(car.speed,car.lateral) < .15)
        parkedTapAt = performance.now();
      handleKey(k, true);
      return;
    }
    if (event.repeat) return;
    if (k === 'f') { event.preventDefault(); toggleWalking(); }
    if (k === 'j') { event.preventDefault(); requestJump(); }
    if (k === 'e') { event.preventDefault(); if (!driveKey()) requestRider(); }
    if (k === 'r') recoverCab();
    if (k === 'v') cycleWeather();
    if (k === 'm') changeMute();
    if (k === 'c' && !walking.player) {
      cameraMode = cameraMode === 'chase' ? 'bonnet' : cameraMode === 'bonnet' && !riding ? 'cabin' : 'chase';
      cameraInput.clear();
      chase(car, 0, true);
    }
    if (k === 'escape') menu($('options').hidden);
  });
  addEventListener('keyup', (e) => {
    if (mode === 'flight') { flight.key(e.key.toLowerCase(), false); return; }
    if (e.key.toLowerCase() === 's' && parkedTapAt !== null) {
      const tapped = performance.now() - parkedTapAt < tapWindow && keys.size === 1;
      parkedTapAt = null;
      if (tapped && !e.altKey && !e.metaKey && !e.ctrlKey) toggleWalking();
    }
    if (e.key.toLowerCase() === 'q') cameraInput.setRear(false);
    handleKey(e.key.toLowerCase(), false);
  });
  addEventListener('blur', () => {
    parkedTapAt = null;

    keys.clear();
    streetAudio?.horn(false);
    keySteer = 0;
    keyPedal = 0;
    touch.clear(); touchDriving = false;
  });
  function manualInput(pad) {
    const axis = pad?.axes[0] ?? 0;
    const wheel = Math.abs(axis) > 0.1 ? (Math.sign(axis) * (Math.abs(axis) - 0.1)) / 0.9 : 0;
    if (!pad || keys.size || touch.active) gamepadDriving = false;
    else if (wheel || (walking.player && Math.abs(pad.axes[1] ?? 0) > .14) || [5, 6, 7].some((i) => pad.buttons[i]?.value > 0.05)) {
      gamepadDriving = true;
      if(touchDriving){touch.clear();touchDriving=false;}
    }
    if (touchDriving) return { ...touch.sample(car.speed, DT), actions:0 };
    const keyTurn = Number(foot('d', 'arrowright')) - Number(foot('a', 'arrowleft'));
    keySteer = keyboardSteering(keySteer, keyTurn, car.speed, DT);
    const reverse = foot('s') && (parkedTapAt === null || performance.now()-parkedTapAt >= tapWindow);
    const pedalTarget=reverse ? -1 : Number(foot('w','arrowup','shift','arrowdown'));
    if(keyPedal*pedalTarget<0 || pedalTarget===0)keyPedal=0;
    keyPedal+=Math.sign(pedalTarget-keyPedal)*Math.min(Math.abs(pedalTarget-keyPedal),DT*5.5);
    const easedSteer=keySteer*(.62+.38*Math.abs(keySteer));
    return {
      kickdown: foot('shift','arrowdown') || !!pad?.buttons[11]?.pressed,
      throttle: pedalTarget ? keyPedal : (pad?.buttons[7]?.value ?? 0) - (pad?.buttons[6]?.value ?? 0),
      steer: wheel || easedSteer,
      brake: foot(' ') ? 1 : (pad?.buttons[5]?.value ?? 0),
      actions: 0,
    };
  }
  function step() {
    const safe=waterCrash.advance(DT);
    if(safe)recoverCab(safe);
    const crashPhase=waterCrash.info().phase;
    if(crashPhase==='burst')return;
    if(crashPhase==='driving' && !walking.player) {
      const entry=waterEntry(car,DT,levelAt);
      if(entry) {
        const spawn=respawnNearWater(entry,clearSpawn) ?? recoveryPose(car,roads,world,ground,nearbyObjects);
        if(waterCrash.begin(entry,spawn)) {
          streetAudio?.horn(false);
          streetAudio?.waterBurst();
          return;
        }
      }
    }
    if(mode==='driver' && !walking.player) {
      const rescue=beachRescuePose(car,roads,ground,world,nearbyObjects);
      if(rescue)recoverCab(rescue);
    }
    curbs.stream.update(mode==='intro' && surveyViewer ? surveyViewer : walking.player ?? car);
    pos = navigation.nearest(car.x, car.z);
    const pad = currentPad(),
      manual = manualInput(pad);
    const walkPad = Boolean(pad?.buttons[1]?.pressed);
    if (walkPad && !walkPadHeld) toggleWalking();
    walkPadHeld = walkPad;
    if (doorWalk) stepDoorWalk(pad);
    else if (walking.player) {
      const forward = Number(foot('w','arrowup')) - Number(foot('s','arrowdown'));
      const stickY = pad?.axes[1] ?? 0;
      walking.step(touchDriving ? touch.walkInput() : {
        steer: Number(foot('d','arrowright')) - Number(foot('a','arrowleft')) || manual.steer,
        throttle: forward || (Math.abs(stickY) > .14 ? -stickY : 0),
        brake: Number(foot('shift') || pad?.buttons[11]?.pressed), actions:0,
      },car);
    }
    const jumpPad = !!pad?.buttons[3]?.pressed;
    if (jumpPad && !jumpPadHeld) requestJump();
    jumpPadHeld = jumpPad;
    const farePad = !!pad?.buttons[2]?.pressed;
    if (farePad && !farePadHeld) requestRider();
    farePadHeld = farePad;
    if (mode === 'driver' && !walking.player && !riding && !cab.driverDoor.active && !fareTarget(fare) && !lettingRiderOut()) {
      if (Math.abs(car.speed) > 2.2) pullOverArmed = true;
      const stop = nearbyHail?.stop;
      const close = stop && Math.hypot(car.x-stop.x, car.z-stop.z) < 5.4;
      curbDwell = pullOverArmed && close && Math.abs(car.speed)<.45 && !waitingFor ? curbDwell+DT : 0;
      if (curbDwell > .85) acceptHail(nearbyHail);
    }
    const horn = foot('h') || !!pad?.buttons[0]?.pressed;
    streetAudio?.horn(horn);
    if(horn&&!hornHeld)promenade?.horn(car);
    hornHeld=horn;
    if (mode === 'tour' && (Math.abs(manual.throttle) > .15 || manual.brake > .15 || Math.abs(manual.steer) > .15)) chooseMode('driver');
    simTick++;
    const rule = drivingRule(rules, ruleState, intersections.controls, pos.s, car.speed, simTick);
    if (fare?.phase==='complete' && !fare.settled
        && (!promenade || ['alighting','walking-off','gone'].includes(promenade.passenger()?.state))) {
      fare.settled=true;
      nextDispatchTick=simTick+120;
      lastReceipt={amount:priceFare(fare),quote:fare.quoteCents,metres:Math.round(fare.metres),depleted:!!fare.depleted};
      meter.settle(fare).then(()=>{lastHud=-1;});
    }
    if (mode === 'tour' && !fareTarget(fare) && !lettingRiderOut() && simTick>=nextDispatchTick) {
      nextDispatchTick=simTick+60;
      acceptHail(promenade?.localHail(car,canLoad,true));
    }
    const passenger = fareTarget(fare);
    const stopping = rule && (!passenger || rule.s < passenger.s) ? rule : null;
    waitingFor =
      stopping && Math.abs(stopping.s - pos.s) < 4 && Math.abs(car.speed) < 1 ? stopping.kind : null;
    signalWait=waitingFor==='signal' ? secondsToGreen(intersections.controls,stopping.node,stopping.edge,simTick) : null;
    const rider = promenade?.passenger();
    if (fare?.phase==='pickup' && rider && rider.tripId===fare.tripId && cab.occupants.riderFailed(rider.id)) {
      // A missing character cannot board. End this pickup at the curb so dispatch can recover.
      fare=null;
      lastHud=-1;
    }
    const doorEvent = door.step(rider);
    if (doorEvent) streetAudio?.passenger(doorEvent);
    const standStill = lettingRiderOut() || promenade?.holdCab() || door.fraction > 0;
    const movingPeople = crossings ? crossings.crossing.concat(promenade.state.crossing) : [];
    if (walking.player) movingPeople.push(walking.player);
    const stop = stopping ?? passenger;
    const lane = mode === 'tour'
      ? passing.update(navigation, pos, car, traffic.vehicles, parked.cars, movingPeople, stop, DT)
      : navigation.lane(pos.s);
    let pedestrianLimit = pedestrianSpeedLimit(car, movingPeople, 23.8);
    if (movingPeople.length && mode === 'tour' && Math.abs(lane - pos.d) > .25)
      pedestrianLimit = pedestrianSpeedLimit({...navigation.at(pos.s, lane), speed: car.speed}, movingPeople, pedestrianLimit);
    const mergingAtCurb = mode === 'tour' && curbMergeBlocked(navigation, pos, car, lane, stop, traffic.vehicles);
    const cruise = mode === 'tour' ? (standStill || mergingAtCurb ? 0 : followingSpeed(car, traffic.vehicles, pedestrianLimit)) : 17;
    if (mode === 'tour' && !standStill && cruise < 0.8 && Math.abs(car.speed) < 1 && !waitingFor)
      waitingFor = pedestrianLimit < .8 ? 'crosswalk' : 'traffic';
    // The driver's own door: the car holds still while it plays. A held move key hurries it.
    let driverDoorEvents = [];
    if (cab.driverDoor.active) {
      const hurry = foot('w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','shift') || Math.hypot(pad?.axes[0] ?? 0, pad?.axes[1] ?? 0) > .5 || [6, 7].some(i => pad?.buttons[i]?.value > .3) || touch.active;
      const played = cab.driverDoor.tick(DT, hurry);
      driverDoorEvents = played.events;
      if (driverDoorEvents.includes('latch')) streetAudio?.passenger('unlatch');
      if (driverDoorEvents.includes('shut')) streetAudio?.passenger('shut');
      // Getting out ends when the walking body is there to take over (or the time limit passes).
      if (played.done && (cab.driverDoor.kind === 'enter' || walking.ready || played.overdue)) {
        suspension = cab.driverDoor.kick(suspension, driverDoorEvents);
        driverDoorEvents = [];
        endDriverDoor();
      }
    }
    const handlingDoor = rider?.state === 'boarding' || rider?.state === 'exiting' || cab.driverDoor.active ||
      (rider?.state === 'boarded' && !fareTarget(fare));
    const input = walking.player || handlingDoor ? {throttle:0,steer:0,brake:1,actions:0} : mode === 'tour' ? tourInput(navigation, car, pos, stop, cruise, lane) : manual;
    const tryingToDrive = mode === 'tour' && !walking.player && !handlingDoor && !standStill
      && !waitingFor && cruise > 1.5 && Math.abs(input.throttle) > .3 && input.brake < .05;
    if (tourStall.step(car, tryingToDrive, DT)) {
      const people = [...(crossings?.crossing ?? []), ...(promenade?.state.people ?? [])]
        .map(person => ({x:person.x, z:person.z, r:.35}));
      const open = clearTourLane(navigation, pos.s, stop, world, ground,
        point => [...nearbyObjects(point), ...beachCarBarrier(point), ...people]);
      if (open && recoverCab(open)) return;
    }
    const before = car,
      previousSuspension = suspension,
      previousPhase = fare?.phase;
    wetness += (WEATHER_CHOICES[weather].roadFilm - wetness) * wetResponse;
    roadFeel = surface.sample(car, suspension, curbs.contact);
    const limits = tireContactLimits(car, suspension, roadFeel.wheels, wetness);
    limits.serviceBrake = !(mode === 'driver' && !handlingDoor && !touchDriving && (foot(' ') || (pad?.buttons[5]?.value ?? 0) > .5));
    limits.quickReverse = mode === 'driver' && !handlingDoor;
    limits.arcadeCab = limits.quickReverse;
    if (mode==='driver' && input.kickdown) limits.kickdown = true;
    if (riding) {
      // A sports car runs the taxi's handling with the kickdown tune always on and its tyres'
      // capacity scaled by extras.drive.grip (the sim still caps the sum at REFERENCE_DRIVE.grip).
      limits.kickdown = true;
      limits.capacity = limits.capacity.map(n => n * (riding.view.drive?.grip ?? 1));
    }
    // Let the automatic gearbox ease torque during the same upshift heard in the engine.
    if (mode==='driver' && engine?.cut>0 && input.throttle>0)
      input.throttle *= 1-.40*Math.sin(Math.PI*Math.min(1,engine.cut/.12));
    const contacts = [];
    const parkedTaxi = taxiPark && Math.hypot(taxiPark.car.x - car.x, taxiPark.car.z - car.z) < 12 ? carCircles(taxiPark.car) : [];
    const obstacles = walking.player ? [] : [...nearbyObjects(car), ...beachCarBarrier(car), ...parkedTaxi];
    let advanced = walking.player ? car : advanceCab(
      world,
      car,
      input,
      obstacles,
      contacts,
      Math.min(1, suspension.traction),
      undefined,
      limits,
    );
    if (!walking.player) ({ car, suspension } = stepCurb(
      rollingResistance(advanced, roadFeel, DT),
      suspension,
      tireHeight,
      DT,
      before,
    ));
    else if (doorSettle > 0) {
      // The body is still settling from the driver's weight and the door: let the springs finish.
      doorSettle--;
      suspension = stepCurb(car, suspension, tireHeight, DT, car).suspension;
    }
    if (driverDoorEvents.length) suspension = cab.driverDoor.kick(suspension, driverDoorEvents);
    suspension = collisionJolt(suspension, before, advanced, contacts, DT);
    const tires = tireFeedback(car, suspension, input.brake, wetness, roadFeel.wheels, { ...limits, throttle: input.throttle });
    trails.tick(tires, DT);
    const actuator = pad?.vibrationActuator;
    if (
      mode === 'driver' &&
      gamepadDriving &&
      simTick >= nextPulse &&
      actuator?.playEffect &&
      (!actuator.effects || actuator.effects.includes('dual-rumble'))
    ) {
      const pulse = impactFeedback(suspension, previousSuspension, car, before);
      if (pulse) {
        nextPulse = simTick + 6;
        actuator.playEffect('dual-rumble', pulse).catch(() => {});
      }
    }
    tireSound = Math.max(...tires.map((t) => t.sound));
    street.update(DT, contacts);
    southWaterfront.impact(DT,contacts);
    parked.update(contacts);
    traffic.update(contacts, car, simTick, movingPeople);
    crossings?.step(car, traffic.vehicles, simTick);
    streetcars.update(contacts, car, traffic.vehicles);
    metro.step(DT, car, traffic.vehicles);
    transit.step(car,streetViewer);
    transitPeople=transit.people();
    const lagoonVisitors=lagoonWalk.tick(walking.player ?? car,car,walking.player,DT);
    const shopVisitors=westBluff.tick(walking.player ?? car,car,walking.player,DT);
    const doorwayUsers=[walking.player, promenade?.state.passenger?.visible ? promenade.state.passenger : null];
    pier39.shopDoors.step(DT,doorwayUsers);
    restaurant.step(DT,doorwayUsers);
    const residents=neighborhoodWalkers?.step(walking.player ?? car,car,walking.player,DT) ?? [];
    guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents);
    // While the player drives a sports car the fare's rider holds still and the fare is frozen;
    // on foot its clock pauses.
    promenade?.step(car,riding && fare ? {...fare, phase:'paused'} : fare,door.fraction,cab.boardPoint,guests);
    if (!riding) fare = updateFare(
      scoreRide(fare, before, advanced),
      car,
      DT,
      waitingFor !== null || Boolean(walking.player),
      !promenade || promenade.passenger()?.state === 'boarded',
      promenade?.passenger()?.state === 'boarded',
    );
    if (perf && contacts.length) lastContact = { ...contacts[contacts.length - 1], tick: simTick };
    streetAudio?.contact(before, car, previousSuspension, suspension, contacts, obstacles, streetViewer);
    if (
      !promenade &&
      ((previousPhase === 'pickup' && fare?.phase === 'drop') ||
        (previousPhase === 'drop' && fare?.phase === 'complete'))
    )
      streetAudio?.passenger();
    // The signed pedal brakes against travel before it can drive in reverse.
    braking =
      input.brake > 0.03 || (Math.abs(before.speed) >= 0.05 && before.speed * input.throttle < 0);
    engine = cabAudio(engine, car.speed, braking ? 0 : input.throttle, DT, {
      wetness,
      soft: roadFeel.soft,
      load: car.grounded ? suspension.normalLoad.reduce((sum, n) => sum + Math.min(1, n), 0) / 4 : 0,
    });
    lastInput = input;
    finished = navigation.length - pos.s < 12 && pos.dist < 10 && Math.abs(car.speed) < 0.7;

  }
  const bonnetAim = new T.Vector3(), bonnetRight = new T.Vector3();
  function view(dt, car, suspension) {
    camera.up.set(0, 1, 0);
    if (mode === 'flight') { flight.update(dt); return; }
    if (cab.driverDoor.active) {
      // One camera from the seat to the street: its subject moves from the car to the walker.
      const subject = cab.driverDoor.camera(car, suspension.offset);
      footChase(subject.pose, dt, false, subject.lift, cameraInput.sample(dt,currentPad()));
    } else if (walking.player) {
      const player = walking.player;
      const look = cameraInput.sample(dt,currentPad());
      if (walking.visible) footChase(player,dt,false,.25,look);
      else {
        camera.position.set(player.x,player.y+1.7,player.z);
        const angle = player.heading+look.yaw;
        camera.lookAt(player.x+Math.sin(angle),camera.position.y+Math.tan(look.pitch),player.z-Math.cos(angle));
      }
    } else if(mode==='intro' && reviewCamera){
      camera.position.fromArray(reviewCamera.eye);
      camera.lookAt(...reviewCamera.target);
      if(camera.fov!==reviewCamera.fov){camera.fov=reviewCamera.fov;camera.updateProjectionMatrix();}
    } else if (mode === 'intro' && initial === 24 && !localStart && !south) {
      camera.position.set(-89, 10.4, 124);
      camera.lookAt(-5, 19, 0);
    } else if (cameraMode === 'chase' || mode === 'intro') {
      const look=cameraInput.sample(dt,currentPad());
      const film=mode!=='intro' && !look.userLooking && !riding ? cab.boarding.cameraHint(promenade?.passenger(),
        fare?.phase === 'drop' && Math.abs(car.speed) < 3 && Math.hypot(car.x-fare.drop.x,car.z-fare.drop.z) < 8) : null;
      chase(car, dt, false, suspension.offset, film ?? look);
    } else if (cameraMode === 'cabin') {
      cab.interior.view(camera, cameraInput.sample(dt,currentPad()));
    } else {
      if (camera.fov !== 56) { camera.fov = 56; camera.updateProjectionMatrix(); }
      const sx = Math.sin(car.heading),
        cz = -Math.cos(car.heading);
      const pitch = car.pitch + suspension.pitch,
        bank = suspension.roll - car.roll;
      const eye = car.y + (riding?.view.ride.eye ?? 1.53) + suspension.offset + Math.sin(pitch) * 0.53;
      camera.position.set(car.x + sx * 0.53, eye, car.z + cz * 0.53);
      camera.up.set(cz * Math.sin(bank), Math.cos(bank), -sx * Math.sin(bank));
      const look = cameraInput.sample(dt,currentPad());
      bonnetAim.set(sx,Math.tan(pitch)-.38/24.47,cz).normalize().applyAxisAngle(camera.up,-look.yaw);
      bonnetRight.crossVectors(bonnetAim,camera.up).normalize();
      bonnetAim.applyAxisAngle(bonnetRight,-look.pitch).add(camera.position);
      camera.lookAt(bonnetAim);
    }
  }
  function frame(ms) {
    const raw = Math.max(0, (ms - previous) / 1000);
    previous = ms;
    const dt = Math.min(raw, 0.16);
    seconds += dt;
    if (mode !== 'intro' && mode !== 'flight') {
      accumulator += dt;
      while (accumulator >= DT) {
        previousCar = car;
        previousSprings = suspension;
        step();
        accumulator -= DT;
      }
    }
    rendered = drivingPose(previousCar, car, previousSprings, suspension, accumulator / DT);
    rendered.suspension = bodyFilter.apply(rendered.car, rendered.suspension, dt);
    cab.driverDoor.setAlpha(accumulator / DT);
    if (riding) {
      riding.view.update(rendered.car, rendered.suspension, dt, braking, 0);
      cab.update(taxiPark.car, taxiPark.springs, dt, false, door.fraction);
    } else cab.update(rendered.car, rendered.suspension, dt, braking, door.fraction);
    const crash=waterCrash.info();
    (riding ? riding.view : cab).setVisible(crash.visible);
    drawWaterCrash(crash);
    walking.draw(dt);
    view(dt, rendered.car, rendered.suspension);
    const sceneFocus = mode === 'flight' ? flight.pose : walking.player ?? car;
    const sceneryViewer = mode === 'intro' && surveyViewer ? surveyViewer : sceneFocus;
    trafficView.update(sceneFocus, mode === 'intro' || mode === 'flight' ? 0 : dt);
    showParked(sceneryViewer, parkedDirty);
    parkedDirty = false;
    if (mode !== 'intro' && mode !== 'flight') radio?.update(car);
    streetcars.view(car);
    streetcars.passengers(transitPeople, camera);
    if (engine && mode !== 'flight') {
      streetAudio?.environment(
        car,
        traffic.vehicles,
        promenade?.state.people ?? [],
        weather,
        cameraMode,
        seconds,
        dt,streetViewer,promenade?.state.passenger?.visible?guests.concat(promenade.state.passenger):guests,
      );
      synth?.set({ ...engine.params, squealGain: tireSound * 0.08 });
      bodyTone?.(engine);
    }
    camera.getWorldDirection(cameraDirection);
    Object.assign(streetViewer,{x:camera.position.x,z:camera.position.z,fx:cameraDirection.x,fz:cameraDirection.z});
    if (mode === 'flight' || (mode === 'intro' && surveyViewer)) curbs.stream.update(sceneryViewer);
    groundCover.update(sceneryViewer,camera.position.y);
    goldenGatePark.update(camera.position);
    pier39.update(camera.position);
    furniture?.update(camera.position);
    bikeShare?.update(camera.position);
    patio?.update(camera.position);
    pier35.update(camera.position);
    ferryArch.update(camera.position);
    pier41Buildings.update(camera.position);
    franciscan.update(camera.position);
    warehouse.update(camera.position);
    rowingClubs.update(camera.position);
    sheds.update(camera.position);
    rideLight = T.MathUtils.damp(rideLight, rideLightTarget, 2.4, dt);
    wharfWheels.update(camera.position, rideLight);
    littleEmbarcadero.update(camera.position);
    skyStarBoarding.update(camera.position);
    street.hydrants?.update(camera.position);
    pier41Landings.update(camera.position);
    curbs.updateWet(dt);
    runClub.update(dt,camera.position);
    streetFurniture.update(dt,camera.position);
    trailLife.update(dt,car,camera.position,promenade?.state.people ?? []);
    city.update(sceneryViewer, dt, camera, simTick);
    updateBusinesses(sceneryViewer);
    updateNeighborhoodPaint(sceneryViewer);
    harbor.update(sceneryViewer, seconds);
    harborGrade.update(sceneryViewer, dt);
    westBluff.update(camera.position);
    marinaLandmarks.update(camera.position);
    marinaHouses.update(camera.position);
    marinaRestaurants.update(camera.position);
    pradoFrontages.update(camera.position);
    frontages.update(camera.position);
    ballpark.update(camera);
    southWaterfront.update(sceneryViewer, seconds, camera);
    ferries.update(sceneryViewer, seconds);
    chinaBasin.update(camera.position,seconds);
    rincon.update(camera.position);
    publicArt.update(camera.position,seconds);
    metro.view(camera.position);
    sky.update(dt, camera, seconds);
    scene.environmentIntensity = T.MathUtils.damp(scene.environmentIntensity, reflectionIntensity, 2.4, dt);
    markers(fare, fareTarget(fare), seconds, car);
    promenade?.draw(rendered.car,dt,camera,guests);
    const rider = promenade?.passenger();
    cab.boarding.update(dt, {
      id:rider?.id, mode:rider?.state==='boarding'?rider.entryMode:rider?.state==='exiting'?rider.exitMode:null,
      t:rider?.t ?? 0, groundY:rider?.y, handoff:promenade?.group.userData.passengerHandoff,
    });
    cab.driverDoor.update();
    cab.occupants.update(dt, {
      driverSeated: !walking.player && !riding,
      steer: rendered.car.steer,
      riderId: rider?.state==='leaving'||rider?.state==='gone' ? null : rider?.id,
      riderSeated: rider?.state === 'boarded',
    });
    riding?.view.occupants.update(dt, { driverSeated: true, steer: rendered.car.steer });
    if (mode === 'flight' && seconds-lastHud > .15) {
      $('flight-place').textContent = instruments.placeAt(flight.pose);
      lastHud = seconds;
    } else if (mode !== 'intro' && mode !== 'flight' && seconds - lastHud > 0.1) {
      if (!$('options').hidden) updateStreetView();
      const canHail = mode === 'driver' && !walking.player && !riding && !fareTarget(fare) && !lettingRiderOut();
      if (!canHail) promenade?.clearHail();
      nearbyHail = canHail ? promenade?.streetHail(car, canLoad) : null;
      const hailButton = $('hail');
      hailButton.hidden = !canHail;
      hailButton.textContent = nearbyHail?.distance < 28 ? 'Hailing rider' : 'Find a fare';
      if (!matchMedia('(pointer:coarse)').matches) hailButton.textContent += '  ·  E';
      const nearRide = nearbyRide();
      if (walking.player) {
        instruments.walking(walking.player, car, walking.canEnter(car));
        if (nearRide) $('notice').textContent = 'Drive the ' + SPORTS_RIDES[nearRide.model.id].name + ' · E' + (walking.canEnter(car) ? '  ·  Taxi · F' : '');
      } else instruments.paint(
        car,
        pos,
        engine?.gear ?? 0,
        engine?.rpm ?? 850,
        mode,
        fare,
        fareTarget(fare),
        finished,
        rider?.state, lastReceipt, signalWait,
      );
      cab.interior.update(car.speed, fare?.phase === 'drop' ? dollars(priceFare(fare)) : 'VACANT');
      const onboard = fare?.phase === 'drop';
      const quoted = onboard || fare?.phase === 'pickup';
      $('trip-meter').hidden = !quoted;
      if (quoted) {
        const left = Math.ceil(onboard ? fare.left : fare.allowance);
        $('trip-label').textContent = onboard ? 'Fare remaining' : 'Fare offered';
        const deduction = fare.quoteCents - priceFare(fare);
        $('trip-loss').hidden = deduction <= 0;
        if (deduction > 0) $('trip-loss').textContent = (fare.overdue > 0 ? 'Late' : fare.lastFault) + ' · −' + dollars(deduction) + ' total';
        $('trip-price').textContent = dollars(priceFare(fare));
        $('trip-time').textContent = left ? Math.floor(left/60) + ':' + String(left%60).padStart(2,'0') : 'Late';
        $('trip-meter').classList.toggle('urgent', left <= 12);
      }
      const shift=meter.read();
      $('earnings').textContent=dollars(shift.cents);
      $('ride-count').textContent=shift.rides+(shift.rides===1?' ride':' rides');
      $('walk').disabled = cab.driverDoor.active || (walking.player ? !walking.canEnter(car) && !nearRide : !car.grounded || Math.hypot(car.speed,car.lateral) > .4 || (!riding && (promenade?.holdCab() || door.fraction > 0)));
      $('fare').disabled = Boolean(walking.player) || Boolean(riding) || lettingRiderOut();
      $('fare').textContent = lettingRiderOut()
        ? 'Passenger exiting'
        : fareTarget(fare)
          ? 'Cancel fare'
          : 'Start taxi fare';
      lastHud = seconds;
    }
    renderer.render(scene, camera);
    if (perf) {
      intervals.push(raw * 1000);
      if (ms - lastStat >= 1400) {
        const sorted = intervals.slice().sort((a, b) => a - b);
        recentP95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
        recentFps = (1000 * intervals.length) / intervals.reduce((a, b) => a + b, 0);
        perf.textContent =
          Math.round(recentFps) +
          ' fps  ·  ' +
          recentP95.toFixed(1) +
          ' ms p95  ·  ' +
          renderer.info.render.calls +
          ' draws';
        perf.title = renderer.getContext().getParameter(renderer.getContext().RENDERER);
        lastStat = ms;
        intervals = [];
      }
    }
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => {
    parkedTapAt = null;

    keys.clear();
    keySteer = 0;
    keyPedal = 0;
    touch.clear(); touchDriving = false;
    accumulator = 0;
    previous = performance.now();
    previousCar = car;
    previousSprings = suspension;
    intervals = [];
    lastStat = previous;
  });
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  if (perf)
    window.__waterfront = Object.freeze({
      info: () => ({
        mode,
        onFoot: walking.player && {...walking.player, avatarVisible:walking.visible},
        vehicle: riding?.record.model.id ?? 'taxi',
        taxiParked: taxiPark ? { ...taxiPark.car } : null,
        nearRide: nearbyRide()?.id ?? null,
        rideOccupants: riding?.view.occupants.info(),
        sportsCars: parked.cars.filter(v => v.model.sports).map(v => ({ id: v.id, model: v.model.id, x: v.state.x, y: v.state.y, z: v.state.z, heading: v.state.heading, taken: Boolean(v.taken), show: Boolean(v.show) })),
        cameraMode,
        fallenProps: street.breakables.count()+southWaterfront.fallenLamps(),
        weather,
        car: { ...car },
        rendered,
        waterCrash: waterCrash.info(),
        controls: { ...lastInput },
        braking,
        suspension: { ...suspension },
        routeMetres: pos.s,
        routeLength: navigation.length,
        tourLeg:leg,
        crossTrack: pos.dist,
        phase: fare?.phase,
        earnings: meter.read(), lastReceipt,
        fareQuote:fare?.quoteCents, fareValue:fare ? priceFare(fare) : undefined, fareAllowance:fare?.allowance,
        hold: fare?.hold,
        hail: nearbyHail,
        remaining: fare?.left,
        target: fareTarget(fare),
        booking: fare ? {pickup: navigation.street(fare.pickup.s).name, drop: navigation.street(fare.drop.s).name,
          streets: [...new Set(navigation.streets.map(s=>s.name))], pickupPoint: fare.pickup, dropPoint: fare.drop} : null,
        finished,
        waitingFor,
        overtaking: passing.info(),
        simTick,
        p95: recentP95,
        fps: recentFps,
        draws: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        memory: { ...renderer.info.memory },
        camera: camera.position.toArray(),
        map: instruments.info(),
        lastContact,
        cones: street.cones(),
        trails: trails.info(),
        signalWait,
        rearDoor: door.fraction,
        boarding: cab.boarding?.info(),
        driverDoor: {...cab.driverDoor.info(), walkingToDoor:Boolean(doorWalk), steer:car.steer, suspension:{offset:suspension.offset, roll:suspension.roll, pitch:suspension.pitch}},
        cabLighting: cab.lighting.info(),
        occupants: cab.occupants.info(),
        roadFeel,
        wetness,
        coastalGround: groundCover.info(),
        marinaTrail: trailLife.info(), runClub:runClub.info(), streetFurniture:streetFurniture.info(),
        ballpark: ballpark.info(),
        southWaterfront: southWaterfront.info(),
        publicArt: publicArt.info(),
        radio: radio?.status(),
        harbor: harbor.info(),
        harborReflection: sky.harborReflection?.info(),
        harborGrade: harborGrade.info(),
        marinaLandmarks: marinaLandmarks.info(),
        marinaHouses: marinaHouses.info(),
        restaurants: marinaRestaurants.info(),
        pradoFrontages: pradoFrontages.info(),
        presidio: frontages.info(),
        streetcars: streetcars.info(),
        metro: metro.info(),
        transitPeople,
        pavement: wetPavement.info(),
        curbStream: curbs.stream.stats(),
        furniture: furniture?.stats(),
        bikeShare: bikeShare?.stats(),
        patio: patio?.stats(),
        passenger: promenade?.passenger(),
        crowd: promenade?.info().people,
        pedestrians: promenade?.visiblePeople(),
        footsteps: streetAudio?.footsteps(),
        impacts: streetAudio?.impacts(),
        crosswalks: crossings?.sites.map(site => ({
          node: site.node, metres: site.s,
          completed: crossings.people.filter(w => w.site === site).reduce((n,w) => n + w.completed, 0),
        })),
        streetDetail: city.info().streetDetail,
        masonPavement: city.info().conformed.masonPavement,
      }),
    });
  if (startRide) await enterRide(startRide, true);
  applyWeather(true);
  if (params.get('fly') === '1') {
    const lat = parseFloat(params.get('lat')), lon = parseFloat(params.get('lon'));
    const at = toLocal(lat,lon);
    startFlight(flight.contains(at.x,at.z) ? at : car, params.get('district'));
  }
  previous = performance.now();
  requestAnimationFrame(frame);
}
start().catch((error) => {
  console.error(error);
  $('drive').textContent = 'Retry loading';
  $('drive').disabled = false;
  $('drive').onclick = () => location.reload();
  $('help').textContent = 'The waterfront could not load. Check the local server and retry.';
});
