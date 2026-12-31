import { createStreetCapture } from './car-finish/street-capture.js';
import { createAirTaxis } from './air-taxis/index.js';
import { bathhouse, touringBaths } from './sutro-baths/entry.js';
import { sutroWorld, sutroFloor, cliffFloor, SUTRO_VIEW, CLIFF_VIEW, CLIFF, X as bathsX, Y as bathsY, Z as bathsZ } from './sutro-baths/site.mjs';
import { makeFoot } from '../src/sim/foot.ts';
import {pier19ArchFloor,pier19ArchFootWorld} from './embarcadero/pier-nineteen-gate-site.mjs';
import {pier19Floor,pier19FootWorld,pier19Racks} from './embarcadero/pier-nineteen-south-site.mjs';
import {gableFloor,gableFootWorld} from './embarcadero/pier-seventeen-gable-site.mjs';
import {paintPier17Seats,pier17BenchSites,pier17Floor,pier17FootWorld} from './embarcadero/pier-seventeen-site.mjs';
import {clubFootHeight} from './hyde-pier/clubs-site.mjs';
import { makeMarinaTrail } from './marina-trail/alignment.mjs';
import { crossingCircles } from './marina-trail/crossings.mjs';
import { makeSections } from './marina-trail/sections.mjs';
import { trailEdge } from './marina-trail/edge.mjs';
import { createRunClub } from './marina-trail/run-club.js';
import { createStreetFurniture } from './street-furniture-kit/index.js';
import { benchSites, LAYER_KINDS } from './street-furniture-kit/placements.mjs';
import { createTrailLife } from './marina-trail/view.js';
import { makeBikeLane } from './marina-trail/lane.mjs';
import * as T from 'three';
import { afterNearStreet, firstFrameFilesIn, nearCityBuilt, pictureStands, slowLine, trackLoads, withoutShaderLogs } from './load-time/index.js';
import { NEAR_ALONE_MS } from './load-time/near-first.mjs';
import { signalLeft } from './load-time/signals.mjs';
import { markLoad, lastLoadMark } from './load-time/timings.js'; // (what the wait before the menu is made of, measured in the player's browser)
import { earlyGrid, earlySound, gridAudio } from './menu-starts/grid.js';
import { bindStartMenu, fillControlGuide, gunControlsAvailable, keepControlGuide } from './start-menu.js';
import { EASE_S, easeOff, followStreet } from './finish/look.mjs';
import { deviceInHand, holding, inHand, withKey, withName } from './key-names.mjs';
import { PAD, cardTakes, drivesOn, padBoost, padDrift, padDriftBrake, padHorn, padPedals, padY, padXCallsRider } from './pad-buttons.mjs';
import { stepPickup } from './pickup-left.mjs';
import { createDistrictName } from './district-name/index.js';
import { NAME_WAITS_FOR } from './district-name/rules.mjs';
import { makeMarinaFare } from './marina-fare.mjs';
import { CALM, calmCruise } from './calm-ride.mjs';
import { raceAutopilot } from './race/autopilot.mjs';
import { PLAYER_DRIVE } from './race/tune.mjs';
import { cityStarts, neighborhoodStart, createCityDispatch } from './city-dispatch.mjs';
import { createFareClearways, kerbFree, boxDistance, UNPLANNED_STOP_M } from './fare-kerb.mjs';
import { hailDwell, HAIL_DWELL } from './hail-dwell.mjs';
import { makeBallparkRoute, makeRoute } from './route.mjs';
import { drivingRule, renewRules } from './intersections.mjs';
import { secondsToGreen, signalAspect } from '../src/sim/traffic-signals.ts';
import radioCredits from './assets/radio/credits.html?url&no-inline';
import {BAY_FM_HOSTS, savedBayFmHost} from './radio.js';
import { createStreetAudio } from './street-audio.js';
import { createNosSound } from './nos-sound.mjs';
import { busLevel } from './mix.mjs';
import { ROOF_STEP_M, circleBlocked, circleBlockedBand, groundWater, meshGroundHeight, segmentBlocked, surfaceHeight } from '../src/sim/world.ts';
import { carCircles, makeCar, sampleGround, CAR } from '../src/sim/car.ts';
import { createWaterCrash, crashSpawn, dryCabPose, waterEntry, waterLevel } from './water-crash.mjs';
import { createWaterCrashView } from './water-crash-view.js';
import { recoveryPose, clearTourLane, createTourStallMonitor, createStandoffMonitor, facedByTraffic } from './recovery.mjs';
import { carSoundSteps, createCarSound, powertrainFor, stepPowertrain, stepPull } from './car-sound.mjs';
import { waterfrontCurbs, routeCurbsOf } from './world.mjs';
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
import { clipStripes } from './embarcadero/markings.js';
import { CURB_BASE_LIFT, withEndRamps } from './curbs.mjs';
import { boardingPose, parkedCarState, stepCurb, wheelSupports, restingSuspension } from './suspension.mjs';
import { createLiveReflection } from './look/live-reflection.js';
import { createCab, addReflection, REFLECTION_URL, SPORTS_RIDES } from './vehicle.js';
import { setGltfRenderer } from '../src/render/gltf-loader.ts';
import { impactFeedback } from './gamepad-feedback.mjs';
import { trackRoute } from './route-progress.mjs';
import { createTaximeter, priceFare, scoreRide, chargeWaterCrash, controlSeconds, creditTrafficStop, creditNewStops, dollars, signedDollars, LATE_CENTS_PER_S } from './taximeter.mjs';
import { createRockets } from './race/rockets/index.js';
import { createRace, carLimits, stepCarBody, standStill as restingCar, wholeCar, activeTune, tuneParam, TUNE_START_METRE, raceKeys, createRaceKeysState, RACE_KEYS } from './race/index.js';
import { attachProfile } from './profile/index.js';
import { voicesOn, setVoicesOn, voicesLabel } from './voices/switch.mjs';
import { attachMenuLayers } from './menu-layers/index.js';
import { attachGhosts } from './ghost/index.js';
import { startMultiplayer } from './multiplayer/setup.mjs';
import { createKnocks } from './knockables/knocks.mjs';
import { applyKick, pushContacts } from './wild/kick.mjs';
import { createSpillView } from './knockables/spill-view.js';
import { createWrecks } from './wrecks/index.js';
import { staysWithCar } from './wrecks/view.mjs';
import { drivingPose, createBodyFilter } from './driving-pose.mjs';
import { createTouchdown } from './touchdown.mjs';
import { createPassengerDoor, curbsideDoorPoint } from './passenger-door.mjs';
import { MISSIONS, ringRoom } from './missions/table.mjs';
import { robotNight } from './story/robot-night.mjs';
import { BOARD, doorFor } from './boarding/script.mjs';
import { DOOR_IN } from './boarding/door-times.mjs';
import { keyboardSteering } from './keyboard-steering.mjs';
import { bindTouchDriving } from './touch-driving.mjs';
import { createStuntCourse, SITES as stuntSites } from './stunts/course.mjs';
import { attachRampTrucks } from './stunts/trucks.js';
import {drawPlaza} from './city-surfaces/plaza.js';
import {drawBridgeGates} from './city-surfaces/bridge-gates.js';
import { createCameraInput } from './camera-input.js';
import { createRightStick } from './right-stick.mjs';
import { createUnusedWindow } from './air-perf/unused-window.mjs';
import { addLagoonWalk } from './fishermans-wharf/lagoon-walk.js';
import { createOnFoot } from './on-foot.js';
import { createBail } from './bail/index.js';
import { ROLL, emptyInput, putBack, rollOn, thrownOut } from './bail/bail.mjs';
import { TIMING as DRIVER_DOOR, walkToward, turnToward, worldXZ } from './driver-door/script.mjs';
import { addRestaurantDoors } from './soma-streets/golden-eye.js';
import { ferryArcadeFootWorld, ferryMarketAt } from './south-waterfront/ferry-arcade-foot.mjs';
import { pierHalfPassageFootWorld } from './south-waterfront/pier-half-passage-foot.mjs';
import { pierFiveNorthFootWorld } from './south-waterfront/pier-five-north-foot.mjs';
import { pierEntryFootWorld } from './embarcadero/pier-entry-foot.mjs';
import { pierWingFootWorld } from './embarcadero/pier-wing-foot.mjs';
import {northApronFloor,northWingFootWorld} from './embarcadero/pier-fifteen-north-site.mjs';
import {gateFloor,gateFootWorld} from './embarcadero/pier-fifteen-gate-site.mjs';
import {pierFifteenFloor,pierFifteenFootWorld} from './embarcadero/pier-fifteen-site.mjs';
import {northFloor,pierNineNorthFootWorld} from './embarcadero/pier-nine-north-site.mjs';
import {pierNineSouthFootWorld} from './embarcadero/pier-nine-south-site.mjs';
import { davisEastFootWorld } from './embarcadero/davis-east-foot.mjs';
import { pierFiveLoadingFootWorld } from './south-waterfront/pier-five-south-foot.mjs';
import { pierThreeNorthFootWorld } from './south-waterfront/pier-three-north-foot.mjs';
import { coffeeFloor,coffeeFootWorld } from './city-facades/mira/entry.mjs';
import { restaurantFloor, restaurantFootWorld } from './soma-streets/restaurant-entry.mjs';
import { createFootPavement } from './foot-pavement.js';
import { addStreetFixes } from './street-fixes/index.js';
import { highwayLevel, onLevel } from './highway/index.mjs';
import { PLAZA_HOUSES } from './highway/plaza-houses.mjs';
import { createForecourt } from './street-fixes/forecourt.mjs';
import { medianContact } from './street-fixes/great-highway-median.mjs';
import { medianTop } from './marina-boulevard/median.mjs';
import { createJunctionTop, createPaving, harborTop } from './street-fixes/paving-height.mjs';
import { addStreetRepairs } from './street-repairs/index.js';
import { tireFeedback } from './tire-feedback.mjs';
import { createTireTrails } from './tire-trails.js';
import { collisionJolt } from './contact-effects/jolt.mjs';
import { crashReset, resetIn } from './race/crash-view.js';
import { createFocusHint } from './reset-hint/focus-hint.js';
import { createResetHintView } from './reset-hint/reset-hint-view.js';
import { createControlHints } from './control-hints/view.js';
import { createControlBar } from './control-hints/bar.js';
import { nextCorner, onRouteAt } from './control-hints/hints.mjs';
import { realTurns } from './turn-ahead.mjs';
import { createWetPavement } from './wet-pavement/wet-pavement.js';
import { createHarborGrade } from './harbor-grade/index.js';
import { createFreeFlight } from './free-flight.js';
import { attachQaRide } from './qa-ride/index.js';
import { attachSticky, openingGrid } from './sticky/index.js';
import { riderNear } from './sticky/next-tip.mjs';
import { openingWanted } from './sticky/opening-course.mjs';
import { FERRY_START, OPENING_STARTS } from './sticky/opening-starts.mjs';
import { auditStartWorld, routeInStartArea } from './load-time/start-area.mjs';
import { afterDownloads } from './load-time/after-downloads.mjs';
import { walkingWorld, walkingWorldSteps } from './walking-world.mjs';
import { attachLivelyFares } from './lively-fares/index.js';
import { attachBumps } from './bumps/index.js';
import { attachDaily } from './daily/index.js';
import { toLocal, toLatLon } from '../src/geo/project.ts';
import { steinerParkedCars } from './alamo-square/steiner-parked.mjs';
import { lombardQueueCars } from './lombard/queue.mjs';
import { attachCablecarJump } from './cablecar-jump/index.js';
import { worldHold } from './trailer/hold-world.js';
import { REPLACED_BUILDINGS as marinaReplacements } from './marina-landmarks/replaced.mjs';
import { beachWalkingGround, beachCarBarrier, beachRescuePose } from './aquatic-park/beach-access.mjs';
import { shoreSurface, shoreContact } from './aquatic-park/site.mjs';
import { aquaticParkStart } from './aquatic-park/spawns.mjs';
import { createPresidioSite, curbRoads, REPLACED_BUILDINGS as presidioReplacements } from './presidio-frontages/site.mjs';
import { wharfHeight } from './fishermans-wharf/sites.mjs';
import { createYard, yardParkedCars } from './marina-landmarks/fort-mason-yard.mjs';
import { createPlazaTop } from './real-halls/peace-plaza.mjs';
import { plantedBedTop, platformTop } from './pier39/site.js';
import { shopFloor } from './pier39/shop-entrance.mjs';
import { pier39Garage } from './pier39-garage/index.js';
import { startProgress } from './progress/index.js';
import { setDownWhenFree } from './progress/won-car.mjs';
import { cityHall } from './city-hall/index.js';
import { crowdFolks, stepCrowds } from './park-life/near-crowd.js';
import { oraclePark } from './oracle-park/index.js';
import { museumFootHeight, museumFootObstacles, museumFootWorld } from './pier45/museum.js';
import {addCoitPlaza} from './coit-park/plaza.js';
import {bakeryDrawLift,bakeryParkedCars} from './pier45/bakery-court.js';
import { southWaterfrontSteps } from './south-waterfront/index.js';
import { landingParkedCars } from './south-waterfront/landing-parking.mjs';
import { crossingStart, roadGround } from './crossings/streets.mjs';
import { createStreetCrossings } from './crossings/view.js';
import { fourthDeckHeight } from './crossings/fourth-street.mjs';
import { createFourthStreetBridge } from './crossings/fourth-view.js';
import { createExploratorium } from './embarcadero/exploratorium.js';
import { createMissionBay } from './mission-bay/view.js';
import { createCaltrainYard } from './caltrain/view.js';
import { trimBallparkQuay } from './ballpark/quay.mjs';
import { createChinaBasin } from './sights/china-basin.js';
import { createFerries } from './ferries/index.js';
import { createRinconArt } from './sights/rincon.js';
import photoFacades from './city-facades/catalog.json';
import { WATERFRONT_VIEWS } from './sights/views.mjs';
import { menuPan } from './menu-postcards/pan.js';
import { startPick, startPicture } from './menu-starts/index.js';
import { WATERFRONT_STARTS, DEFAULT_START } from './menu-starts/pick.mjs';
import { attachAlbum } from './album/index.js';
import { addNorthBeachFronts } from './north-beach/fronts.js';
import { addCastroTheatre } from './landmark-studies/castro-sign.js';
import { panoLink } from './landmark-studies/street-view/links.mjs';
import { photoSight } from './landmark-studies/photo-sight.mjs';
import { artStreetStart } from './public-art/loop-views.mjs';
import { createPublicArt, publicArtSteps } from './public-art/index.js';
import { fortMasonStart } from './landscape/fort-mason/spawns.mjs';
import { createGoldenGatePark } from './golden-gate-park/index.js';
import { createPresidioForest } from './presidio/forest.js';
// (load-time T2: park life and the Panhandle load their code at the first frame, not with the start's script.
// Its groups are asleep while the camera is far from every park; it starts on the frame after its code arrives.)
let parkLifeCode = null, parkLifeLoad = null;
function parkLife(...args) {
  if (parkLifeCode) return parkLifeCode.parkLife(...args);
  parkLifeLoad ??= import('./park-life/index.js').then((m) => { m.findPlaces(); parkLifeCode = m; }).catch((error) => console.warn('Park life unavailable', error));
  return null;
}
// The Mission's awnings, taco signs and papel picado (mission/, issue #725): code loads at the first frame like park
// life's, and nothing is built until the camera comes within 700 m of the Mission.
let missionCode = null, missionLoad = null;
function missionLife(...args) {
  if (missionCode) return missionCode.missionLife(...args);
  missionLoad ??= import('./mission/index.js').then((m) => { missionCode = m; }, (error) => console.warn('Mission colour unavailable', error));
  return null;
}
// The Presidio's Lombard Gate (presidio-gate/, issue #725): built when the camera comes within 650 m of it.
let gateCode = null, gateLoad = null;
function presidioGate(...args) {
  if (gateCode) return gateCode.presidioGate(...args);
  gateLoad ??= import('./presidio-gate/index.js').then((m) => { gateCode = m; }, (error) => console.warn('Presidio gate unavailable', error));
  return null;
}
import {pierFloor,pierCut} from './harbor-grade/scott-pier.mjs';
import { createPierFifteenSlip } from './embarcadero/pier-fifteen-slip.js';
import { createCoastalGround } from './landscape/ground.js';
import {
  createDrivingSurface,
  rollingResistance,
  tireContactLimits,
} from './landscape/driving-surface.mjs';
import { fallFloor } from './promenade/crowd.mjs';
import { createChase } from './chase.js';
import { carsAmong } from './chase-room.mjs';
import { createBusinessFronts } from './businesses/index.js';
import businessSites from './businesses/sites.json';
import { createCity, loadCityAppearance } from './city.js';
import { buildingRecords } from './city/building-records.mjs';
import { attachNightLights } from './night-lights/index.js';
import { createCityLamps } from './city-lamps/index.js';
import { createLowSky } from './low-sky.js';
import { createLook } from './look/index.js';
import { installAirPerf, airWetPavement } from './air-perf/governor.js';
import { createPictureRest, installPictureLine } from './air-perf/picture-line.mjs';
import { createFrameOnce } from './air-perf/frame-once.mjs';
import { warmTreePictures } from './landscape/tree-cards.js';
import { openReadyMade } from './air-perf/open-ready-made.mjs';
import { madeAhead, takeEarly } from './load-time/early-programs.mjs';
import { ownMap, takeEarlyCity } from './load-time/early-city.mjs';
import { createRest, inPieces } from './load-time/early-game.mjs';
import { nearFirst, openWorld } from './load-time/start-world.mjs';
import { openShaderGate } from './air-perf/shader-gate.js'; // (Air frame-rate watch, Medium wet mirror)
import { MENU_SHARE, phase as airPhase, canDriveFromGrid, createReadiness, createStartHold, readyHoldAllowed } from './air-perf/ready.js'; // (air-perf 4: a start waits for the city)
import { AHEAD_MS, MADE_BY_MS, staysForPrograms, wayBehindPoster, wayOf } from './air-perf/first-stretch.mjs';
import { landmarksInView } from './city/landmark-sight.mjs';
import { createSight } from './air-perf/in-sight.mjs';
import { createCurtain, CURTAIN, photoForStart, QUIET, saysLoading } from './menu-starts/curtain.mjs'; // (the picture in front of the game goes when the game is ready to be seen)
import { coverGame, photoGone, photoHides } from './menu-starts/loading-photo.mjs';
import { installLightBalance, lightBalanceAllowed } from './air-perf/light-balance.js'; // (air-perf 4: a fixed count of spot lights)
import { createStartQueue, inView, warmPrograms, deferStartAllowed, HERE_M, LATE_SITES } from './air-perf/start-queue.js'; // (air-perf 3: far districts after the first frame)
import { createHeightRest } from './air-perf/rest-heights.mjs'; // (ground heights that nobody asks for leave the page)
import { cityStands, isAnswered, isAsked, startBegins, startIsThrough, whenAnswered, whenAsked, whenStands } from './menu-starts/asked.mjs';
import { onlineStartMs, pressedMs } from './menu-starts/online.js';
import { pageQuality, startLighter } from './load-time/quality.js';
import { HANDHELD_CANVAS_PX, handheldTexturePx } from './device-profile.mjs';
import { sizeHandheld } from './air-perf/handheld-frame.js';
import { browserFrame, frameRatio, websiteVisit } from './air-perf/browser-frame.js';
import { lookLevelFromParams, lookSettings } from './look/settings.js';
import { PRESETS, WEATHER_CHOICES, startingWeatherFor } from './art/presets.js';

import { createCurbView, createRoadside } from './roadside.js';
import { createTreeWells } from './street-fixes/tree-wells.mjs';
import { createInstruments } from './instruments.js';
import { southWalks } from './promenade/places.mjs';
import { createPromenade, loadPromenadeAssets, promenadeCrowdSteps } from './promenade/index.js';
import { createCrowdRobots, createGunplay } from './robot-uprising/index.js';
import { createStreetSpots } from './robot-uprising/street-spots.mjs';
import { ferryStallContacts } from './promenade/ferry-stalls.js';
import { MAIN_STREETS } from './promenade/main-streets.mjs';
import { createNeighborhoodWalkers } from './promenade/neighborhood-walks.mjs';
import { keepApart } from './promenade/personal-space.mjs';
import { createCrosswalks, pedestrianSpeedLimit } from './promenade/crosswalks.mjs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { createMarkers } from './markers.js';
import { attachPlayground } from './playground/index.js';
import { holdToStop } from './loops/hold-stop.js';
import { autopilotArrived, takesWheel } from './autopilot.mjs';
import { addRoadMarkings, createNeighborhoodMarkings } from './markings.js';
import { createJunctionPaint } from './junction-paint.mjs';
import { junctionLegs } from './junction-legs.mjs';
import { curbMergeBlocked, followingSpeed, trafficSteps } from './traffic.mjs';
import { createTourPassing } from './tour-traffic.mjs';
import { createParked } from './parked.mjs';
import { parkedLevel, thinParked } from './parked-share.mjs';
import { createParkedView, PARKED_COLORS } from './parked-view.js';
import { electricVehicles, sportsVehicles, streetModel, streetVariant, vehicleBody, vehicleCircles } from './street-vehicles.mjs';
import { parkedTint, placeShowCars, rideRecord, sportsNear, bodyDistance } from './sports-cars.mjs';
import { RIVAL_COLORS, STREET_COLORS } from './fleet-colors.mjs';
import { createFamilyRideView, createTramView, createTargetMarker, createPrompt, createWalkOffs, pickTarget, promptFor, footGuide, tramSetting, familyName, TAKE_SPEED, REACH, GUIDE_RANGE } from './any-car/index.js';
import { SERVICE as STREETCAR_SERVICE } from './streetcar/layout.mjs';
import { createDriverTakeover, markOccupied, takeRate } from './driver-takeover/index.js';
import { createEmbarcaderoMetro } from './metro/index.js';
import startTransit from './load-time/start-transit.json' with { type: 'json' }; // (load-time/start-transit.mjs)
import { createStreetcars } from './streetcar/index.js';
import { createWharfStreetcars } from './wharf-streetcar/index.js';
import { addStreetRow2 } from './street-row-2/index.js';
import { addTrackBed } from './embarcadero/track-bed.js';
import { MEDIAN_PALMS } from './embarcadero/median-palms.mjs';
import { createCablecars, PLAYER_SPOT } from './cable-car/index.js';
import { createCableAudio } from './cable-car/audio.js';
import * as turnaroundSite from './hyde-pier/turnaround-site.mjs';
import { createStandIns } from './promenade/tumble.mjs';
import { createStreetcarRiders, stoneTop } from './streetcar/riders/index.mjs';
import { createFilmScenery } from './trailer/film-scenery.mjs';
import { createTrafficView } from './traffic-view.js';
import { carScreen } from './fleet-tiers.mjs';
import { loadGridFleet } from './family-models.js';
import { createStreetFurnitureLayer } from './street-furniture-layer.js';
import { createBikeShareLayer } from './bike-share-layer.js';
import { createPatioLayer } from './patio-layer.js';
import { arrowMovesMenuFocus, menuItems, stepMenuFocus } from './menu-nav.mjs';
import { track, startAnalytics } from './analytics.mjs';
import { emitGameEvent } from './game-events.mjs';
import { failureReport, MAX_ERROR_REPORTS, startFailureMessage, GRAPHICS_LOST, NO_WEBGL } from './failure-report.mjs';
import { browserFamily, findContext, openGraphics } from './graphics-check/check.mjs';
import { showGraphicsHelp } from './graphics-check/screen.js';
import { graphicsStopped, nobodySees, noteStopped, stoppedHere } from './graphics-check/stopped.mjs';
import { CRASH_REPORT, takeLastRun, restartReport, createRunRecord } from './crash-report.mjs';
import { keepDrivingKeys } from './input-hold/held-keys.mjs';
import { menuPadThisFrame } from './input-hold/menu-pad.mjs';
import { walletLabel } from './wallet-label.mjs';
import { createCashCounter } from './cash-counter.mjs';
import { viewHeading } from './goal-arrow.mjs';
import { playerCar } from './player-car.mjs';
import { createTrainer, BIKE_RIG } from './trainer/index.js';
import { attachRaceEnd } from './race-end/view.js';
import { endOffer } from './race-end/offer.mjs';
import { feedbackSettings, mountFeedbackButton } from './feedback/button.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const weatherIds = Object.keys(WEATHER_CHOICES);
const weatherPicker = $('weather');
weatherPicker.replaceChildren(...weatherIds.map(id => new Option(WEATHER_CHOICES[id].label,id)));
const wetResponse = -Math.expm1(-DT / 1.2);
const openTop = params.get('cab') !== 'sedan';
// The car the player drives and fares ride in: the taxi or the sports car chosen in the garage (player-car.mjs).
const ownCar = playerCar(params), ownRide = Object.hasOwn(SPORTS_RIDES, ownCar) ? ownCar : null;
// (first-race polish, owner 2026-12-03: "make the race start in the daytime": the game opens in golden
// hour, presets.js OPENING_WEATHER, whatever the hour in San Francisco; ?weather=auto follows the city's clock as before)
const startingWeather = startingWeatherFor(params);
const introMenu = bindStartMenu({ cityStarts, params, sights: WATERFRONT_VIEWS });
// (crash-report.mjs: a run the browser killed is reported once, then this run keeps its own record)
let runStore = null;
try { runStore = sessionStorage; } catch { runStore = null; }
const lastRun = restartReport(takeLastRun(runStore));
if (lastRun) track('unexpected_restart', lastRun);
const runRecord = createRunRecord(runStore);
// The renderer's tier is fixed for this page, even when the menu shows Auto.
const runQuality = pageQuality.cinema ? 'cinema' : pageQuality.level;
runRecord.begin({ mode: 'loading', weather: startingWeather, quality: runQuality }); // (from the first moment: a loss of graphics or a restart while the city loads is on the record too)
addEventListener('pagehide', () => runRecord.end());
const recovery = $('game-recovery');
let needsReload = false;
function showRecovery(message) {
  // (nobody has pressed yet, and the game loads behind the start menu (load-time/early-game.mjs): it is said at the press)
  whenAsked(() => {
    earlyGrid?.cancel();
    window.__fcShowFailure(message); // (index.html)
  });
}
// (2026-12-05: a failed start used to send nothing, so nobody knew players met it. Now it is reported once,
// with the start-up stage it reached and the browser's graphics, and kept on window.__waterfrontFailure.)
function browserFacts() {
  const env = { deviceMemory: navigator.deviceMemory, cores: navigator.hardwareConcurrency, screen: innerWidth + 'x' + innerHeight, ms: performance.now() };
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    env.webgl2 = Boolean(gl);
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    env.gpu = gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? null; // (lost graphics have no name)
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { env.webgl2 = env.webgl2 ?? null; }
  return env;
}
let failureReported = false, errorsReported = 0, startDone = false;
/** The player reads it at the press (showRecovery). The report goes out at once: who only looks at the start menu met it too, and may leave. */
function failGame(error, message) {
  needsReload = true;
  console.error('[waterfront]', error);
  showRecovery(message);
  const noGraphics = message === NO_WEBGL;
  if (noGraphics) whenAsked(() => { try { showGraphicsHelp(recovery, error?.reason); } catch { /* the one-line message stays */ } });
  try {
    const stage = lastLoadMark();
    const report = { ...failureReport(startDone ? 'game_failed' : 'load_failed', error, { stage, env: browserFacts() }), pressed: isAsked() };
    if (noGraphics || message === GRAPHICS_LOST) Object.assign(report, { graphics: error?.reason ?? 'no-webgl', browser_family: browserFamily(navigator.userAgent, navigator.userAgentData?.brands ?? []) });
    window.__waterfrontFailure = { message, ...report };
    if (!failureReported) { failureReported = true; track(report.kind, report); startAnalytics({ soon: true }); }
  } catch { /* the report never hides the recovery dialog */ }
}
/** A fault the game carries on through: logged and reported (up to MAX_ERROR_REPORTS a page), never shown. */
function reportError(kind, error) {
  console.error('[waterfront] ' + kind, error);
  if (errorsReported >= MAX_ERROR_REPORTS) return;
  errorsReported++;
  try { track('js_error', failureReport(kind, error, { stage: lastLoadMark() })); } catch { /* never throws */ }
}
/** The graphics stopped for good while somebody looked (issue 909). No browserFacts(): a context that is made now may be lost with the others. */
function reportGraphicsStopped(message, gpu) {
  try {
    const env = { gpu, deviceMemory: navigator.deviceMemory, cores: navigator.hardwareConcurrency, screen: innerWidth + 'x' + innerHeight, ms: performance.now() };
    track('graphics_stopped', { ...failureReport('graphics_stopped', message, { stage: lastLoadMark(), env }), quality: runQuality, lighter: pageQuality.lighter, pressed: isAsked() });
    startAnalytics({ soon: true });
  } catch { /* the report never hides the window */ }
}
addEventListener('error', (event) => {
  if (errorsReported >= MAX_ERROR_REPORTS || !(event.error || event.message)) return;
  errorsReported++;
  try { track('js_error', failureReport('uncaught', event.error ?? event.message, { stage: lastLoadMark() })); } catch { /* never throws */ }
});
addEventListener('unhandledrejection', (event) => {
  if (errorsReported >= MAX_ERROR_REPORTS) return;
  errorsReported++;
  try { track('js_error', failureReport('unhandled_rejection', event.reason, { stage: lastLoadMark() })); } catch { /* never throws */ }
});
const gunControls = gunControlsAvailable(params);
keepControlGuide(() => fillControlGuide($('intro-keys'), Boolean(activeTune(tuneParam(params), false, params.get('cab') ?? ownCar)), gunControls));
async function start() {
  startBegins(); // (menu-starts/asked.mjs)
  const low = params.get('quality') === 'low';
  const budget = browserFrame(websiteVisit(location.protocol, params, navigator.userAgent), pageQuality, navigator);
  // (a stencil buffer: the race's tyre smoke is kept off the player's own car with it, race/tyre-smoke-view.js)
  // (no WebGL 2 at all, e.g. graphics acceleration turned off: say so plainly, before anything loads)
  // (graphics-check/: the usual settings first, then easier ones a reluctant GPU accepts; none at all -> the help screen)
  // (the first page may have begun with the programs of this start, in the canvas that the game draws into: load-time/early-programs.mjs)
  // (lost ones are asked for again a moment later: issue 929)
  const look = () => findContext(() => document.createElement('canvas'), undefined, { shadows: !low });
  const make = ({ attributes }, canvas) => new T.WebGLRenderer({ ...attributes, antialias: attributes.antialias && !low, ...(canvas && { canvas }) });
  const { graphics, renderer, early } = await openGraphics({ early: takeEarly(pageQuality, noteStopped), look, make, stopped: stoppedHere(), noted: noteStopped });
  noteStopped(false);
  if (graphics.step > 0) track('graphics_fallback', { step: graphics.step });
  withoutShaderLogs(renderer);
  // (asked for now, while the graphics process has nothing to do or the first page knows the answer: where three asks, at the first
  // batched mesh and the first sharp ground, it waits behind every program and picture sent until then, 0.8 s on a slow computer)
  renderer.extensions.has('WEBGL_multi_draw'); renderer.capabilities.getMaxAnisotropy();
  const glContext = renderer.getContext(), glDebug = glContext.getExtension?.('WEBGL_debug_renderer_info');
  const rendererName = String(glContext.getParameter(glDebug ? glDebug.UNMASKED_RENDERER_WEBGL : glContext.RENDERER) ?? '');
  // The graphics programs of the start are made while the street is built (air-perf/ready-made.mjs): from the first pause() on.
  const readyMade = airPhase.readyMade = madeAhead(pageQuality)
    ? openReadyMade({ renderer, early, list: photoHides() ? window.__fcProgramList?.() : null, msaa: lookSettings(lookLevelFromParams(params)).msaa, refused: (why) => reportError('joined program refused', Error(why)) }) : null;
  await readyMade?.here;
  // (nobody has pressed yet: the menu answers between two frames, so each of them builds half as much: air-perf/ready.js)
  if (!isAnswered()) { airPhase.share = MENU_SHARE; whenAnswered(() => { airPhase.share = 1; }); }
  // Between two parts of the start: the programs have their turn, and behind the start menu, before anybody has pressed, the browser a pause (load-time/early-game.mjs).
  const programsTurn = () => { readyMade?.turn(); airPhase.moreLinks?.(); }, rest = createRest(), pause = () => { programsTurn(); return rest(); }, pieces = (steps) => inPieces(steps, pause);
  // (a phone or tablet at Low: three scales any larger picture down to this on upload; the texture gate already decodes
  // picture files smaller: device-profile.mjs)
  if (pageQuality.handheld) renderer.capabilities.maxTextureSize = Math.min(renderer.capabilities.maxTextureSize, Math.max(HANDHELD_CANVAS_PX, handheldTexturePx(params)));
  let graphicsPaused = false;
  const tryAgain = $('retry-game'), startsAgain = tryAgain.onclick;
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    graphicsPaused = true;
    noteStopped(true);
    runRecord.note({ graphicsLost: true });
    if (needsReload) return;
    // (the page has let pictures go once the chip held them, a phone its shapes too (air-perf/governor.js, shapesLost): it has to load again)
    const ended = Boolean(airPerf?.shapesLost()), hidden = nobodySees(), { lighter, message } = graphicsStopped(pageQuality, { ended, hidden });
    if (lighter) tryAgain.onclick = startLighter;
    if (ended) {
      needsReload = true;
      if (!hidden) reportGraphicsStopped(message, rendererName);
      return showRecovery(message);
    }
    whenAsked(() => { if (graphicsPaused) showRecovery(message); });
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    graphicsPaused = false;
    noteStopped(false);
    if (needsReload) return;
    tryAgain.onclick = startsAgain;
    if (recovery.open) recovery.close();
  });
  setGltfRenderer(renderer);
  renderer.shadowMap.enabled = !low;
  // (?perf&pixelRatio=device: the screen's own resolution, for the App Store screenshots that the Mac,
  // iPhone and iPad apps take with --store-shots: macos/Sources/StoreShots.swift; a number: that ratio, to measure)
  const askedRatio = params.has('perf') ? params.get('pixelRatio') : null;
  const shotRatio = askedRatio === 'device' ? devicePixelRatio : Number(askedRatio) > 0 ? Number(askedRatio) : null;
  // (a phone or tablet at Low that nobody asked for: up to two pixels for one of the page's, not one: device-profile.mjs)
  const fineHandheld = shotRatio === null && pageQuality.handheld && pageQuality.source === 'auto';
  renderer.setPixelRatio(shotRatio ?? Math.min(devicePixelRatio, low ? 1 : 1.5));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  const sceneLook = createLook(renderer, { level: lookLevelFromParams(params), manualShadows: graphics.manualShadows });
  const airPerf = installAirPerf({ renderer, look: sceneLook });
  const unseenLine = installPictureLine(renderer.getContext()), unseenRest = createPictureRest(); // (the pictures behind the loading photo: air-perf/picture-line.mjs)
  // (what every picture ends with, and what photographs the far trees: asked for before the city's 200 programs)
  if (renderer.extensions.has('KHR_parallel_shader_compile')) { sceneLook.warm(); warmTreePictures(renderer); }
  await pause();
  const viewport = $('world');
  viewport.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(56, 1, 0.15, 14000);
  // One picture draws people in several passes: their bones are calculated once (?once=0: for each pass).
  const frameOnce = params.get('once') === '0' ? null : createFrameOnce();
  function resizeView() {
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // CSS fits the canvas to the screen. A stale inline pixel width can zoom out the HUD on rotation.
    if (fineHandheld) sizeHandheld(renderer, width, height, airPerf.mostRatio);
    else if (budget) {
      const ratio = frameRatio(budget, width, height, devicePixelRatio, airPerf.dropped === true);
      renderer.setDrawingBufferSize(width, height, ratio);
    } else renderer.setSize(width, height, false);
    airPhase.emptied?.(); // (a canvas of another size is empty: the photo stays until the game was drawn once more)
  }
  resizeView();
  airPerf.fit = resizeView; // (the frame-rate watch takes its step down back: air-perf/governor.js)
  new ResizeObserver(resizeView).observe(viewport);
  const lightBalance = installLightBalance({ renderer, scene, enabled: lightBalanceAllowed(params) });
  if (window.__airPerf) { const airInfo = window.__airPerf.info; window.__airPerf.info = () => ({ ...airInfo(), startQueue: startQueue.info(), heights: airPhase.heights?.info() ?? null, lightBalance: { ...lightBalance }, ready: (() => { try { const ci = city.info(); return { cityReady, waitingFor: worldReady.waitingFor, log: worldReady.log(), hold: startHold.info(), near: ci.near, landmarksLate: ci.landmarksLate, tiles: ci.tiles, far: ci.far && { loaded: ci.far.loaded, queued: ci.far.queued, loading: ci.far.loading } }; } catch { return null; } })() }); }
  trackLoads({ scene, camera, renderer });
  airPhase.view = { scene, camera }; // (air-perf/texture-gate.js: far textures are small)
  // Cab models load alongside the city. They only sample its decks at render time.
  const vehicleSurface = {
    deckAt: wheelDeck,
    drawLift: bakeryDrawLift,
    // Only the signed runout past the physical apron can lie under a level deck.
    apron: (x, z) => forecourt.height(x, z) == null ? forecourt.tireHeight(x, z) : null,
    ground: (x, z) => ground(x, z),
    plane: c => sampleGround(world, c.x, c.z, c.heading, c.y),
  };
  const loadCab = (convertible, rideId, pack) => createCab(scene, renderer, convertible, rideId, vehicleSurface, pack);
  const openingCab = startPick?.opening && openTop && !ownRide && typeof __OPENING_CAB__ !== 'undefined' ? __OPENING_CAB__ : null;
  // (the first page may have begun with the map of the city: load-time/early-city.mjs)
  const ahead = takeEarlyCity();
  const openingPack = window.__fcOpeningPack;
  // Give the small grid and game modules first use of the connection.
  const extras = ahead?.extras ?? window.__fcOpeningExtras?.();
  if (ahead) ahead.extras = null; // (the loading bar keeps what the first page made for the whole drive: 10 MB of street records)
  delete window.__fcOpeningExtras;
  delete window.__fcOpeningPack; // let the original bytes go after decoding
  const stagedStart = nearFirst(extras, params); // (the near streets first, the rest of the city after the first frame)
  const wholeCity = steps => startQueue.job('the whole city', steps); // (a few milliseconds of it after each frame)
  if (ahead) ahead.run = wholeCity;
  markLoad('start');
  const skyLoad = low ? null : import('./atmosphere.js').then(r => (markLoad('got-sky'), r));
  const own = ahead ? null : ownMap({ near: stagedStart }); // (a phone: behind the menu its map comes in pieces too)
  const worldLoad = (ahead?.world.catch(() => openWorld({ params })) ?? openWorld({ openingPack, extras, params, run: wholeCity, pace: own.pace }).finally(own.done)).then(r => (markLoad('got-world'), r));
  const cabLoad = loadCab(openTop, ownRide, openingCab).then(r => (markLoad('got-cab'), r));
  const skyMirror = !low && params.get('skyMirror') !== '0';
  const reflectionLoad = addReflection(renderer, skyMirror).catch(e => console.warn('Cab reflection', e.message)).then(r => (markLoad('got-reflection'), r));
  // The files the city mark needs (the Ferry Building preview, the signal poles, the walkers) are asked for
  // once the player's car and the sky picture are in: the line then carries them while the streets are built
  // (load-time/after-downloads.mjs). The taxi at another start is no single small file: there its load decides.
  const cabFile = openingCab ? './assets/' + openingCab.model : ownRide ? SPORTS_RIDES[ownRide].url : null;
  const cityFiles = afterDownloads(cabFile ? [cabFile, REFLECTION_URL] : [], { settled: Promise.allSettled([cabLoad, reflectionLoad]) });
  // (nobody walks a dog near the grid at the Ferry Building, and its few near walkers can wear the light far body for a moment:
  // the dog and the detailed body's animation come behind the near street there)
  const ferryStart = Boolean(startPick?.opening) && startPick.race === FERRY_START;
  const afterStreet = ferryStart ? afterNearStreet() : null;
  const walks = extras?.walks?.(cityFiles, afterStreet);
  const appearance = loadCityAppearance({ ferryStart, handheld: pageQuality.handheld, after: cityFiles,
    sendLayer: (texture) => { renderer.initTexture(texture); return new Promise(requestAnimationFrame); } });
  const [fullSky, { world, gates, roads, replacedPortBuildings, route: northRoute, intersections, streetJson, packTile, clearTreeSite, parking, lawns, districts, boundary, full: fullWorld }, cab, env] =
    await Promise.all([skyLoad, worldLoad, cabLoad, reflectionLoad]);
  const walkingModels = loadPromenadeAssets(CITY_ASSET_ROOT, walks, { after: afterStreet });
  // A deep link can await its own interior first. Observe early rejection now;
  // createPromenade below still handles the failure and cleans up its people.
  walkingModels.catch(() => {});
  const cinemaFrames = lookLevelFromParams(params) === 'cinema'; // (water mirrors render every frame for film: art/harbor-reflection.js)
  await pause();
  const sky = await pieces((fullSky?.atmosphereSteps ?? createLowSky)(scene, renderer, {
    surveyedIsland: true, environment: false, shadows: !low,
    everyFrameReflections: () => cinemaFrames,
  }));
  await pause();
  const startAreaMisses = world.startArea && params.get('startAreaAudit') === '1' ? auditStartWorld(world) : null;
  const terrainGround = (x, z) => meshGroundHeight(world, x, z);
  airPhase.inSight = createSight(world); // (what a start waits for: air-perf/look-around.js isMissed)
  sceneLook.attach(scene, sky, { ground: terrainGround });
  const carMirror = createStreetCapture(scene, renderer);
  markLoad('world');
  await pause();
  introMenu.status('Preparing streets and traffic…');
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
  const surveyViewer = reviewCamera !== sight || sight?.streamFromEye ? { x: reviewCamera.eye[0], z: reviewCamera.eye[2], speed: 0 } : null;
  // ?tune=today|race|hot (Race Dax feel switch): starts before the Beach St, Mason St and Bay St corners.
  const tuneSwitch = tuneParam(params);
  // (first-race polish 2026-12-03: a page that names no start opens on the first race's grid, The Embarcadero by
  // the Ferry Building. The city loads there once and the menu and the loading picture show that street (menu-starts/);
  // before, it loaded another street and then moved the taxi to the grid.)
  const pickedView = params.get('view');
  const openingStart = !sight && !sightId && !pickedView && !tuneSwitch && openingWanted(params) ? openingGrid(roads, startPick?.race) : null;
  airPhase.way = openingStart && wayOf(openingStart.route, openingStart.s); // (what stands along it is made ready while the race counts)
  // (which opening race: the Ferry Building or another part of the city, sticky/opening-starts.mjs)
  const openingAt = (openingStart && startPick?.race) || FERRY_START, awayStart = openingStart !== null && openingAt !== FERRY_START;
  if (openingStart && typeof __GRID_FLEET__ !== 'undefined') loadGridFleet(__GRID_FLEET__);
  // (the start was picked as the page opened, so the loading picture and the menu already show it: menu-starts/)
  const viewName=sight?.start ?? pickedView ?? (tuneSwitch ? 'race-corners' : null) ?? (openingStart ? 'ferry' : null) ?? (!sightId && startPick && !startPick.chosen ? (startPick.opening ? DEFAULT_START : startPick.id) : null);
  const randomEntry = !viewName && !sightId;
  const startId=viewName, startPlace = awayStart ? openingAt : startId ?? 'default';
  await pause();
  const airTaxis = createAirTaxis(scene, low);
  await pause();
  const baths = bathhouse(scene, low, terrainGround, error => failGame(error, 'Sutro Baths could not load. Check your internet connection, then try again.'));
  const cliffVisit = viewName === CLIFF_VIEW.start;
  const atBaths = (cliffVisit || viewName === SUTRO_VIEW.start) && !photoView;
  if (atBaths) await baths.load(cliffVisit ? CLIFF_VIEW.eye : SUTRO_VIEW.eye);
  const shorelineStarts={'palace-lagoon-bank':{xz:[-4698,-855],streetEdge:'c2641000',station:98},
    'ocean-beach-shore':{xz:[-10520,3420],streetEdge:'c6435201',station:650}};
  const bank=Object.hasOwn(shorelineStarts,viewName) && shorelineStarts[viewName];
  const streetCrossing = crossingStart(roads,startId);
  const cityStart=artStreetStart(roads,sight ?? (atBaths ? SUTRO_VIEW : bank)) ?? streetCrossing ?? neighborhoodStart(roads,startId);
  const south=(!cityStart && randomEntry && Math.random() < .28) || ['embarcadero-south','rincon','south-beach','ballpark'].includes(viewName);
  const route=south ? makeBallparkRoute(roads) : northRoute;
  const door = createPassengerDoor();
  // The missions (waterfront/missions/, a module of the loops: null until it is loaded, and with ?missions=off).
  const missions = () => globalThis.__fogMissions ?? null;
  let sceneShot = null, missionOn = false; // (the camera of a mission's short scene)
  const guestDoor = { get mode() { return promenade?.state.doorMove ? 'door-in' : 'board'; }, get seconds() { return promenade?.state.doorMove ? DOOR_IN.duration : BOARD.duration; } };
  cab.setReflection(env);
  if (env) {
    scene.environment = env.texture;
  }
  const liveReflection = env?.street ? createLiveReflection(renderer, env) : null;
  const mirrorSky = liveReflection && scene.getObjectByName('atmosphere-sky')?.material.uniforms;
  const ground = (x, z) => roadGround(world, x, z);
  await pause();
  drawBridgeGates(scene,gates);
  drawPlaza(scene,ground);
  addCastroTheatre(scene, ground);
  addNorthBeachFronts(scene);
  await pause();
  const stunts = createStuntCourse(ground);
  const rampTrucks = attachRampTrucks(scene, stunts); // (the Crissy Field ramp trucks: deck, chassis, mesh)
  let jumpPadHeld = false, grabPadHeld = false;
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
    crosswalk: 2611,
    piers: 638.27,
    wharf: 2135.15,
    bay: 3605.15,
    'aquatic-park': 3728,
    fort: 4505.15,
    'lower-fort-mason': 4679,
    marina: 5245.15,
    gate: route.districts.at(-2).s + 5,
    crissy: route.length - 100,
    'race-corners': TUNE_START_METRE,
  };
  const marine = roads.edges.find(edge => edge.id === 'c19507000');
  const fortView = params.get('view') === 'fort-point' && marine;
  const approach = fortView && makeRoute({edges:[{...marine,width:marine.widthM}],districts:[{s:0,name:WATERFRONT_STARTS['fort-point']}]});
  await pause();
  // (a strong computer keeps twice the cars on the streets round the player; each one drawn costs the graphics chip)
  // (owner, 2026-12-24: "there's too many cars in general", most of all on Marina Boulevard. Eight near the player, where there were
  // twelve: they are ahead of a player who drives, so a street still has somebody on it to meet)
  const traffic = await pieces(trafficSteps(world, route, roads, intersections, { ambientCars: 8 }));
  await pause();
  const parked = createParked(world, roads, route, parking, parkedLevel()); // (no parked cars today: parked-share.mjs)
  await pause();
  const occupied = (x,z) => !parked.open(x,z,9) || traffic.vehicles.some(v=>Math.hypot(v.state.x-x,v.state.z-z)<12);
  const initial = cityStart ? cityStart.s : randomEntry ? randomStart(world,route,occupied) : fortView ? approach.length - 155 : startPositions[viewName] ?? 24;
  const shoreStart=bank ? makeCar(bank.xz[0],bank.xz[1],-Math.PI/2,ground(...bank.xz)) : null;
  const localStart=shoreStart ?? (openingStart ? makeCar(openingStart.x,openingStart.z,openingStart.heading,ground(openingStart.x,openingStart.z)) : null) ?? (cityStart ? spawnCab(world,cityStart.route,cityStart.s) : stunts.start(viewName) ?? fortMasonStart(viewName,world,route) ?? aquaticParkStart(viewName,world));
  let car = localStart ?? spawnCab(world, approach || route, initial),
    pos = route.nearest(car.x, car.z);
  // ?cab=<id> starts in the selected sports car or EV. The taxi waits 8 m behind it.
  const startModel = [...sportsVehicles, ...electricVehicles].find(model => model.id === params.get('cab'));
  const startRide = startModel && rideRecord(startModel, makeCar(car.x, car.z, car.heading, ground(car.x, car.z)));
  if (startRide) {
    parked.cars.push(startRide);
    const bx = car.x - Math.sin(car.heading) * 8, bz = car.z + Math.cos(car.heading) * 8;
    car = makeCar(bx, bz, car.heading, ground(bx, bz));
  }
  const startQueue = createStartQueue({ at: car, enabled: deferStartAllowed(params), pieces, failed: (name, error) => reportError(`part ${name}`, error) }); // (air-perf/start-queue.js; `await startQueue.here()`: the parts round the start, a piece at a time)
  // (load-time T2: the far districts' code is not in the start's script; a district built at the start loads it now)
  const lateCode = startQueue.code({
    'marina-restaurants': [LATE_SITES.chestnut, () => import('./marina-restaurants/index.js')],
    'marina-houses': [LATE_SITES.marina, () => import('./marina-houses/index.js')],
    'prado-frontages': [LATE_SITES.marina, () => import('./prado-frontages/index.js')],
    'alamo-square': [LATE_SITES.alamo, () => import('./alamo-square/index.js')],
    'crissy-buildings': [LATE_SITES.crissy, () => import('./crissy-buildings/index.js')],
    'pier-70': [LATE_SITES.pier70, () => import('./real-halls/index.js')],
    'japan-center': [LATE_SITES.japantown, () => import('./real-halls/index.js')],
    lombard: [LATE_SITES.lombard, () => import('./lombard/index.js')],
    'presidio-terrace': [LATE_SITES.presidioTerrace, () => import('./presidio-heights/index.js')],
    'chestnut-steps': [LATE_SITES.chestnutSteps, () => import('./chestnut-steps/index.js')],
    'great-highway': [LATE_SITES.greatHighway, () => import('./street-fixes/great-highway-view.js')],
    'haight-street': [LATE_SITES.haight, () => import('./haight-street/index.js')],
    'chinatown-street': [LATE_SITES.chinatown, () => import('./chinatown-street/index.js')],
    highway: [LATE_SITES.highway, () => import('./highway/view.js')],
    ballpark: [LATE_SITES.ballpark, () => import('./ballpark/index.js')],
    harbor: [LATE_SITES.harbor, () => import('./harbor/index.js')],
    'marina-landmarks': [LATE_SITES.fortMason, () => import('./marina-landmarks/index.js')],
    arguello: [LATE_SITES.arguello, () => import('./arguello/index.js')],
    wharf: [LATE_SITES.wharf, () => import('./wharf/index.js')],
    'west-bluff': [LATE_SITES.bluff, () => import('./marine-drive/west-bluff.js')],
    'museum-parc': [LATE_SITES.parc, () => import('./soma-streets/museum-parc.js')],
    'presidio-frontages': [LATE_SITES.mason, () => import('./presidio-frontages/view.js')],
    'upper-market': [LATE_SITES.upperMarket, () => import('./upper-market/index.js')],
  });
  // (awaited below, before the first district: a failed load is the start's failure there, not also an unhandled rejection here)
  lateCode.catch(() => {});
  await pause();
  const { routeCurbs, northSegments } = waterfrontCurbs(northRoute, roads, world, route);
  const markings = await streetJson('street-markings.json');
  const presidio = createPresidioSite({ world, roads, routeCurbs });
  await pause();
  const quality = low ? 'low' : 'high';
  const harborGrade = createHarborGrade(scene, { world, roads, routeCurbs, shadows: !low, streamed: true });
  await pause();
  const coitPlaza = addCoitPlaza(scene, ground, {
    cars: parkedLevel() > 0,
    stoneTop: (x, z) => curbs.stream.stoneTop(x, z),
    registerLot: (cars, changed) => city.streetLife.registerLot(cars, changed, {
      vehicle: car, dimensions: riding?.record.model.dimensions, taxi: taxiPark?.car, walker: walking.player,
      parked: parked.cars, strays, staged,
    }),
  });
  await pause();
  const bikeTrail = makeMarinaTrail(northRoute, roads);
  const groundCover = createCoastalGround(scene, (x,z)=>pierCut(x,z)||harborGrade.model.bankAt(x,z) ? harborGrade.drawnGround(x,z) : ground(x,z), renderer, bikeTrail.clearance);
  await pause();
  const streetcarPlatform = platformTop(ground); // (the stop at Pier 39: the plaza itself comes with the wharf, wharf/index.js)
  const southWaterfront = await pieces(southWaterfrontSteps(scene, { world, ground, roads, waterY: sky.waterY, quality, shadows: !low, benchModels: true }));
  await pause();
  const chinaBasin = createChinaBasin(scene, ground, sky.waterY);
  await pause();
  const curbTop = stoneTop(routeCurbs.segments);
  const drawnCurbTop = stoneTop(withEndRamps(routeCurbs.segments)); // (its end ramps too)
  // (the bike path's heights, over every ground drawn there; the sidewalks run up to its edge)
  const bikeSections = makeSections(bikeTrail, ground, south ? stoneTop(northSegments) : curbTop, harborGrade, groundCover.top);
  const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);
  await pause();
  const pavement = await ((...given) => pieces(createCurbView(...given)))( // (in pieces; what it gets stands below as before)
    scene,
    route,
    routeCurbs,
    world,
    curbRoads(roads),
    markings,
    forecourt.strips,
    { aged: !low && params.get('roadWear') !== '0', path: trailEdge(bikeTrail, bikeSections, (x, z) => harborGrade.drawnGround(x, z) > ground(x, z) + 0.1) },
  );
  function wheelDeck(x, z) {
    return southWaterfront.deckHeight(x, z) ?? chinaBasin.deckHeight(x, z) ?? streetcarPlatform(x, z);
  }
  const curbs = harborGrade.wrapCurbs({
    ...pavement,
    contact(x, z) {
      const curb = presidio.contact(x, z) || pavement.contact(x, z);
      const deck = wheelDeck(x, z);
      return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);
    },
  });
  await pause();
  curbs.stream.prime(car);
  // Street objects the car moves by their weight (food stalls, bins, benches, racks, cafe furniture, cones: knockables/).
  const streetFloor = (x, z) => ground(x, z) + CURB_BASE_LIFT + tireHeight(x, z);
  const knocks = createKnocks({ floor: streetFloor, blocked: (x, z, r) => circleBlocked(world, x, z, r),
    people: (point) => peopleBy(point) });
  await pause();
  const spill = createSpillView(scene, knocks); // (the trash out of a struck bin)
  // Parts that fly off in a big crash, bent metal, a short slow-motion moment (wrecks/).
  // (in a highway tunnel the ground is the hill over the road: a part falls on the road below it)
  const wreckFloor = (x, z, y) => { const g = ground(x, z), road = highwayLevel(x, z, y, g); return road === g ? streetFloor(x, z) : road; };
  const wrecks = createWrecks(scene, { floor: wreckFloor, blocked: (x, z, r, y) => circleBlocked(world, x, z, r) || circleBlockedBand(world, x, z, r, y, y + .3), people: (point) => peopleBy(point),
    other: (key) => {
      const v = traffic.vehicles.find((c) => c.id === key) ?? parked?.cars.find((c) => c.id === key), r = v ? null : race.raceCars?.().find((c) => c.key === key), c = v?.state ?? r?.car;
      if (!c) return null;
      const s = Math.sin(c.heading), k = Math.cos(c.heading);
      return { x: c.x, y: c.y ?? 0, z: c.z, heading: c.heading, vx: s * c.speed + k * (c.lateral ?? 0), vz: -k * c.speed + s * (c.lateral ?? 0), color: v ? v.paint ?? (v.model?.id && parkedTint(v, STREET_COLORS)) : RIVAL_COLORS[key.slice(5)] };
    } });
  await pause();
  // Benches, bins, hydrants, news and bike racks on the streamed sidewalks; ?furniture=0 turns them off.
  const furniture = params.get('furniture') === '0' ? null : createStreetFurnitureLayer(scene, { knocks,
    routeSegments: routeCurbs.segments, stream: curbs.stream, roads, streetJson, assetRoot: CITY_ASSET_ROOT, shadows: !low,
    // The kit's hand-placed and kit-only props, bike-share stations and patio sets keep their spots.
    obstacles: () => [...streetFurniture.footprints(), ...(bikeShare?.footprints() ?? []), ...(patio?.footprints() ?? []), ...crossingCircles(.3).map(({ x, z, r }) => ({ x, z, reach: r }))],
  });
  // Bike-share stations from models/bike-share/stations.json on the same sidewalks; ?bikeshare=0 turns them off.
  const bikeShare = params.get('bikeshare') === '0' ? null : createBikeShareLayer(scene, { knocks,
    routeSegments: routeCurbs.segments, stream: curbs.stream, assetRoot: CITY_ASSET_ROOT, shadows: !low,
  });
  await pause();
  const surface = createDrivingSurface(roads, lawns);
  await pause();
  const goldenGatePark=createGoldenGatePark(scene,terrainGround,renderer,clearTreeSite);
  await pause();
  const presidioForest = createPresidioForest(scene, terrainGround);
  southWaterfront.registerGrass(groundCover);
  await pause();
  const metro = createEmbarcaderoMetro(scene, startTransit, ground);
  await pause();
  const streetcars = createStreetcars(scene, {
    world,
    roads,
    muni: startTransit,
    assetRoot: CITY_ASSET_ROOT, renderer,
    quality: low ? 'low' : 'high',
  });
  await pause();
  // F-line cars on the Fisherman's Wharf loop (wharf-streetcar/): built when the camera comes near the Wharf.
  const wharfCars = createWharfStreetcars(scene, { ground: terrainGround, quality: low ? 'low' : 'high' });
  // (?perf&wharfAt=330,600: the cars stand still at these loop metres, for still captures)
  if (params.has('perf') && params.has('wharfAt')) wharfCars.place(params.get('wharfAt').split(',').map(Number));
  addStreetRow2(scene, { streetcars, ground, low });
  // Their tracks go on north to Pier 35 (?trackBed=0 leaves them away).
  addTrackBed(scene, { streetcars, roads, ground, raised: (x, z) => curbTop(x, z) != null, palms: MEDIAN_PALMS, low });
  await pause();
  // The Powell–Hyde cable car line (waterfront/cable-car): Hyde & Beach to Powell & Market.
  const cablecars = createCablecars(scene, { roads, ground, site: turnaroundSite, quality: low ? 'low' : 'high',
    start: params.has('perf') ? params.get('cableAt') : null });
  await pause();
  let westBluff = null; // (Fort Point's shore and the Warming Hut: a far part, startQueue below)
  // Tires, walking and water checks must agree wherever the pier decks overlap.
  const fortMasonYard = createYard(terrainGround), peacePlazaTop = createPlazaTop(terrainGround);
  const northPierHeight = (x,z) =>
    pier19ArchFloor(x,z,terrainGround) ?? pier19Floor(x,z,terrainGround) ??
    gableFloor(x,z,terrainGround) ?? pier17Floor(x,z,terrainGround) ??
    northApronFloor(x,z,terrainGround) ?? gateFloor(x,z,terrainGround) ??
    pierFifteenFloor(x,z) ?? northFloor(x,z) ?? fortMasonYard.edge(x,z) ?? peacePlazaTop(x,z);
  const highwayMedian = medianContact();
  const tireHeight = (x, z) => {
    const apron = forecourt.tireHeight(x, z);
    if (apron != null) return apron;
    const deck=northPierHeight(x,z) ?? westBluff?.deckAt(x,z);
    if(deck!=null)return deck-ground(x,z)-CURB_BASE_LIFT;
    const shore = shoreContact(x, z, ground(x, z), CURB_BASE_LIFT);
    return shore === null ? curbs.contact(x, z) || streetcars.contact(x, z) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, curbs.contact(x, z)) : shore.h;
  };
  const sidewalk = (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z);
  await pause();
  const lagoonWalk = addLagoonWalk(scene,(x,z) => curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? ground(x,z));
  const marinaSeed=params.has('perf')&&params.has('marinaSeed')?Number(params.get('marinaSeed')):undefined;
  await pause();
  const runClub = createRunClub(scene,ground,marinaSeed,knocks);
  await pause();
  const streetFurniture = createStreetFurniture(scene,{knocks,ground,surface:(x,z)=>curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? southWaterfront.deckHeight(x,z),segments:routeCurbs.segments,sites:[...benchSites(southWaterfront.plan.benches),...pier17BenchSites,...pier19Racks],junctions:markings.junctions,shadows:!low,leave:furniture?LAYER_KINDS:[]});
  // Painted metal seats at the workshop use the existing weathered metal kit
  // and its knockable bodies. Only these two hand-placed instances are pale.
  paintPier17Seats(streetFurniture.placements);
  await pause();
  // Patio tables beside real cafe, restaurant and bar doors on the played streets; ?patio=0 turns them off.
  const patio = params.get('patio') === '0' ? null : createPatioLayer(scene, { knocks, sidewalk: (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z), blocked: (x, z, r) => circleBlocked(world, x, z, r), assetRoot: CITY_ASSET_ROOT, shadows: !low });
  const trailLife = createTrailLife(scene,{trail:bikeTrail,sections:bikeSections,ground,low,
    lane:params.get('busy')==='0'?null:makeBikeLane(routeCurbs.segments),laneTop:curbTop});
  await pause();
  const transit = createStreetcarRiders(streetcars,{ground,stripTop:curbTop});
  const cameraDirection = new T.Vector3();
  const streetViewer = {x:car.x,z:car.z,fx:Math.sin(car.heading),fz:-Math.cos(car.heading)};
  const keepRiders = createStandIns();
  let transitPeople = keepRiders(transit.people()), guests = trailLife.fliers;
  let roadFeel = { grip: 1, drag: 0, soft: 0 };
  let suspension = restingSuspension(wheelSupports(car, tireHeight));
  ({ car, suspension } = restingCar({ world, car, suspension, tireHeight, dt: DT }));
  let previousCar = car, previousSprings = suspension;
  const bodyFilter = createBodyFilter(), touchdown = createTouchdown();
  let rendered = drivingPose(car, car, suspension, suspension, 1, vehicleSurface);
  await pause();
  const trails = createTireTrails(scene, (x, z) => highwayLevel(x, z, car?.y ?? 0, ground(x, z)), curbs);
  let tireSound = 0, wheelSpray = 0;
  await pause();
  // What the objects of the survey stand on: the drawn sidewalk or junction, else the ground.
  const junctionTop = createJunctionTop(markings.junctions, terrainGround);
  const islandTop = medianTop(terrainGround), quayTop = harborTop(harborGrade);
  const bedTop = plantedBedTop(terrainGround), presidioFill = stoneTop(presidio.curbFill);
  const paving = createPaving([drawnCurbTop, forecourt.height, curbs.stream.plannedStoneTop, junctionTop, islandTop, quayTop, bedTop, presidioFill]);
  const standing = (x, z) => paving(x, z) ?? terrainGround(x, z);
  await pause();
  const street = harborGrade.wrapRoadside(createRoadside(scene, route, world, curbs, roads, streetJson, knocks, standing, (x, z) => junctionTop(x, z) !== null));
  await pause();
  const cityLamps = params.get('cityLamps') === '0' ? null : createCityLamps(scene, { roads, world, ground, fixtures: street.lampFixtures,
    surface: paving, model: street.mastParts(), districts: params.get('wires') === '0' ? null : districts, low, shadows: !low });
  await pause();
  street.setCityLamps(cityLamps);
  // The lots, Steiner Street at Postcard Row, and the queue at Hyde above Lombard's bends (cars that never move).
  if (parkedLevel() > 0) parked.cars.push(...thinParked([...bakeryParkedCars(world), ...presidio.parkedCars(), ...presidio.terminusParkedCars(), ...landingParkedCars(southWaterfront.deckHeight),
    ...yardParkedCars(terrainGround), ...steinerParkedCars(world), ...lombardQueueCars(world)]));
  await pause();
  // Sports cars: one of each parks near the Marina Boulevard start. The Embarcadero has no street
  // parking near the Ferry Building start; that pair takes the Pier 3 lot ahead on the right.
  placeShowCars(parked.cars, [{...spawnCab(world, northRoute, startPositions.ferry), reach: 520}, spawnCab(world, northRoute, startPositions.marina)], sportsVehicles);
  // Include the district lots as well as street parking. The original seed
  // still selects the paint, space, show cars and occupants.
  for (const v of parked.cars) v.model = streetVariant(v.model, v.seed >>> 20);
  // Some parked sports cars have their driver in them (waterfront/driver-takeover): the farther
  // show car of each pair, and about one in three of the others, by the car's seed.
  const occupiedCars = markOccupied(parked.cars);
  await pause();
  const flightPanel = $('flight');
  const freeFlight = createFreeFlight({ camera, canvas: renderer.domElement, panel: flightPanel, world, districts: districts.districts, roads });
  let flightStart = null;
  if (params.get('fly') === '1') {
    const position = toLocal(parseFloat(params.get('lat')), parseFloat(params.get('lon')));
    const at = freeFlight.contains(position.x, position.z) ? position : car;
    freeFlight.moveTo(at.x, at.z, at.heading ?? 0);
    if (params.has('district')) freeFlight.visit(params.get('district'));
    flightStart = { ...freeFlight.pose };
  }
  await pause();
  const startupFocus = flightStart ?? surveyViewer ?? car;
  // Pull a gun and the people around turn into robots (robot-uprising/): with a mouse, keys or a controller, on the website; ?guns=0 turns it off.
  const crowdRobots = gunControls ? createCrowdRobots() : null;
  // (each is under way by itself: what fails is told where all of them are awaited, below)
  const underWay = (load) => { load.catch?.(() => {}); return load; };
  const trafficLoad = underWay(createTrafficView(scene, traffic, vehicleSurface));
  await pause();
  const parkedLoad = underWay(createParkedView(scene, parked, vehicleSurface));
  await pause();
  const crowdParts = {
    assets: walkingModels,
    route,
    world,
    curbs,
    assetRoot: CITY_ASSET_ROOT,
    roadside: street,
    traffic: traffic.vehicles,
    // (on a carriageway of the road graph: a body knocked over there lies on the asphalt, promenade/crowd.mjs groundOf. The tires' list of the streets says it)
    onRoad: surface.onRoad,
    // (the parked cars and the street's curb cars, which a rider walks around)
    standing: (at) => [...parked.nearby(at), ...(city?.streetLife?.nearby?.(at) ?? []), ...strays.filter(({ record: v }) => Math.hypot(v.state.x - at.x, v.state.z - at.z) < 11).map(({ record }) => ({ body: vehicleBody(record) }))],
    curbTop,
    apronHeight: forecourt.height,
    deckHeight: southWaterfront.deckHeight,
    doorMove: cab.doorMove,
    riderReady: cab.boarding.ready,
    initialFocus: startupFocus,
    // Quality limits detailed bodies in the view. The same people can
    // hail the cab and affect traffic at every rendering resolution.
    density: 1,
    knocks,
    robots: crowdRobots,
    areas: south ? southWalks(route) : undefined,
    low,
  };
  // (the crowd reads the world: it is made before the parts below change that. What fails in it fails again, and is told, in createPromenade)
  const people = await pieces(promenadeCrowdSteps(crowdParts)).catch(() => undefined);
  const promenadeLoad = createPromenade(scene, { ...crowdParts, state: people }).catch((error) => {
    console.warn('Promenade unavailable', error);
    return null;
  });
  await pause();
  const junctionPaint = createJunctionPaint(roads, markings);
  clipStripes(addRoadMarkings(scene, route, roads, ground, junctionPaint));
  await pause();
  const updateNeighborhoodPaint = createNeighborhoodMarkings(scene,route,roads,ground,junctionPaint);
  // (far from the start: built after the first frame, air-perf/start-queue.js; `null` until then)
  let marinaRestaurants = null, marinaHouses = null, pradoFrontages = null, alamoSquare = null, lombard = null, chestnutSteps = null, greatHighway = null, highway = null, crissyBuildings = null, pier70 = null, japanCenter = null, presidioTerrace = null, arguello = null, haightStreet = null;
  let chinatownStreet = null; // (its own line, like upperMarket below)
  let upperMarket = null; // (its own line, so other late sites added above don't collide with it)
  let wharf = null, museumParc = null, frontages = null, herbCaenArt = null;
  const hideRecords = (records) => city.hideBuildings(new Set(records.map((b) => b.id)), records);
  const hideLate = (r) => { const ids = new Set(r.replacedIds ?? []); city.hideBuildings(ids, buildingRecords(world.tiles, ids)); };
  await lateCode;
  startQueue.later('marina-restaurants', LATE_SITES.chestnut, (m) => m.marinaRestaurantsSteps(scene, world, { quality }), r => { marinaRestaurants = r; }, r => { hideLate(r); r.setWeather(weather); });
  startQueue.later('marina-houses', LATE_SITES.marina, (m) => m.marinaHousesSteps(scene, world, { quality }), r => { marinaHouses = r; r.update(startupFocus); }, r => { hideLate(r); r.setWeather(weather); });
  startQueue.later('prado-frontages', LATE_SITES.marina, (m) => m.pradoFrontagesSteps(scene, world, { quality }), r => { pradoFrontages = r; }, r => { hideLate(r); r.setWeather(weather); });
  startQueue.later('crissy-buildings', LATE_SITES.crissy, (m) => m.crissyBuildingsSteps(scene, world, { quality }), r => { crissyBuildings = r; r.update(startupFocus); }, r => { hideLate(r); r.setWeather(weather); }); // the hangars and barracks at Crissy Field
  startQueue.later('pier-70', LATE_SITES.pier70, (m) => m.pier70Steps(scene, world, { quality }), r => { pier70 = r; r.update(startupFocus); }, r => { hideLate(r); r.setWeather(weather); }); // the shipyard's halls (real-halls/)
  startQueue.later('japan-center', LATE_SITES.japantown, (m) => m.japanCenterSteps(scene, world, { quality }), r => { japanCenter = r; r.update(startupFocus); }, r => { hideLate(r); r.setWeather(weather); });
  startQueue.later('alamo-square', LATE_SITES.alamo, (m) => m.alamoSquareSteps(scene, world, { quality, ground, terrain: terrainGround, clearTreeSite, knocks }), r => { alamoSquare = r; }, hideLate);
  startQueue.later('lombard', LATE_SITES.lombard, (m) => m.lombardSteps(scene, world, { quality, ground }), r => { lombard = r; }, hideLate); // Lombard Street's crooked block (waterfront/lombard)
  startQueue.later('haight-street', LATE_SITES.haight, (m) => m.haightStreetSteps(scene, world, { quality, ground, roads }), r => { haightStreet = r; r.update(startupFocus); }, r => r.setWeather(weather)); // Haight-Ashbury's shops, murals and flags (waterfront/haight-street)
  if (params.get('chinatown') !== '0') startQueue.later('chinatown-street', LATE_SITES.chinatown, (m) => m.chinatownStreetSteps(scene, world, { quality, ground, roads }), r => { r.setWeather(startingWeather); r.warm(renderer, camera, scene).then(() => { chinatownStreet = r; r.update(camera.position); }); }, r => r.setWeather(weather)); // (shown only once its shaders are ready, where the camera is then) Chinatown's bilingual signs, balconies, eaves and Tin How Temple (waterfront/chinatown-street); ?chinatown=0 leaves it out, to time frames against
  startQueue.later('presidio-terrace', LATE_SITES.presidioTerrace, (m) => m.presidioTerraceSteps(scene, { quality, ground }), r => { presidioTerrace = r; }); // the Presidio Terrace gate and its guard (presidio-heights/)
  startQueue.later('chestnut-steps', LATE_SITES.chestnutSteps, (m) => m.chestnutStepsSteps(scene, world, { quality, ground }), r => { chestnutSteps = r; }, hideLate); // the Chestnut Street stairway, Culebra Terrace's steps and cottages (waterfront/chestnut-steps)
  startQueue.later('arguello', LATE_SITES.arguello, (m) => m.createArguello(scene, ground), r => { arguello = r; }, hideLate); // the Presidio gate on Arguello and Temple Emanu-El's dome
  // Pier 35 to the Hyde Street Pier (wharf/)
  startQueue.later('wharf', LATE_SITES.wharf, (m) => m.wharfSteps(scene, { world, ground, waterY: sky.waterY, groundCover, assetRoot: CITY_ASSET_ROOT, knocks, floor: sidewalk }), r => { wharf = r; },
    r => { hideRecords(r.replacedBuildings); r.setWeather(weather); });
  startQueue.later('museum-parc', LATE_SITES.parc, (m) => m.museumParcSteps(scene, world, startupFocus), r => { museumParc = r; }, hideRecords);
  startQueue.later('presidio-frontages', LATE_SITES.mason, (m) => m.presidioFrontagesSteps(scene, presidio, { ground, renderer, quality }), r => { frontages = r; }, r => r.setWeather(WEATHER_CHOICES[weather].pavement));
  startQueue.later('herb-caen-art', LATE_SITES.herbCaen, () => publicArtSteps(scene, { world, quality, shadows: !low }), r => { herbCaenArt = r; }, r => r.setWeather(WEATHER_CHOICES[weather].lamps));
  startQueue.later('west-bluff', LATE_SITES.bluff, (m) => m.westBluffSteps(scene, ground), r => { westBluff = r; });
  startQueue.later('upper-market', LATE_SITES.upperMarket, (m) => m.createUpperMarketSteps(scene, { ground, roads, world }), r => { upperMarket = r; r.update(startupFocus); }); // Market's F-line rails and wires, the Castro flag (waterfront/upper-market)
  startQueue.later('great-highway', LATE_SITES.greatHighway, (m) => m.greatHighwaySteps(scene, world, { quality }), r => { greatHighway = r; }); // its planted median (street-fixes)
  await startQueue.here();
  await pause();
  const replacedIds = new Set([...marinaReplacements, ...presidioReplacements, ...(marinaHouses?.replacedIds ?? []), ...(marinaRestaurants?.replacedIds ?? []), ...(pradoFrontages?.replacedIds ?? []), ...(crissyBuildings?.replacedIds ?? []), ...(pier70?.replacedIds ?? []), ...(japanCenter?.replacedIds ?? []), ...(alamoSquare?.replacedIds ?? []), ...(lombard?.replacedIds ?? []), ...(arguello?.replacedIds ?? []), ...(chestnutSteps?.replacedIds ?? [])]);
  const replacedBuildings = buildingRecords(world.tiles, replacedIds);
  await pause();
  const footPavement=createFootPavement();
  addStreetFixes(scene, { world, roads, routeCurbs, stream: curbs.stream, footSurfaces: footPavement.surfaces, forecourt });
  await pause();
  addStreetRepairs(scene, { world, roads, routeCurbs });
  markLoad('streets');
  await pause();
  introMenu.status('Loading the starting block…');
  // (street-life plants 900 m around at once, again every 150 m: only the sidewalks that are there already count)
  const standingNow = (x, z) => curbTop(x, z) ?? forecourt.height(x, z) ?? curbs.stream.stoneTop(x, z) ?? islandTop(x, z) ?? quayTop(x, z) ?? bedTop(x, z) ?? terrainGround(x, z);
  const cityLoad = createCity(scene, startupFocus, terrainGround, {
    rest: pause, standing, standingNow,
    rendererName, // (the skyline's budget, independent of the detail at the street)
    handheld: pageQuality.handheld,
    appearance,
    footSurfaces:footPavement.surfaces,
    lagoonMaterial:sky.lagoonMaterial, lagoonReflection:sky.lagoonReflection,
    surveyedMarin: !!scene.getObjectByName('atmosphere-landforms'),
    streetJson, packTile, roads, clearTreeSite, buildingCells: world.cells, intersections, breakables:street.breakables,
    landmarksInView: (view, sites) => landmarksInView(world, view, sites),
    parkedTaken: (x,z) => !parked.open(x,z,5) || coitPlaza.occupied(x,z), parkedLooks: parked.looks,
    replacedBuildings: replacedBuildings.concat(PLAZA_HOUSES, museumParc ?? [], replacedPortBuildings, wharf?.replacedBuildings ?? []),
    onTilePrepared(root) {
      harborGrade.trimCityGround(root);
      trimBallparkQuay(root);
      footPavement.register(root);
    },
  });
  const [city, [trafficView, showParked, promenade]] = await Promise.all([cityLoad, Promise.all([trafficLoad, parkedLoad, promenadeLoad])]);
  await pause();
  // Chase Center and the blocks built since the 2010 survey, once the citywide world holds them (mission-bay/site.mjs).
  const missionBay = createMissionBay(scene, { world, material: city?.buildingMaterial, shadows: !low });
  await pause();
  const caltrain = createCaltrainYard(scene, { ground: (x, z) => roadGround(world, x, z), drawnHeight: (x, z) => city?.heightAt?.(x, z) ?? 0, roads, shadows: !low }); // (4th and King: caltrain/view.js)
  markLoad('city');
  await pause();
  // The square of soil around each street tree (not on phones).
  const treeWells = low ? null : createTreeWells(scene, { trunks: (x, z, reach) => city?.trunksNear(x, z, reach) ?? [], paving: pavement.pavingAt, version: () => pavement.strips + ':' + city?.treesPlaced() });
  await pause();
  const crossings = promenade && createCrosswalks({ world, route, curbs, markings, intersections, roadside: street });
  const neighborhoodWalkers = promenade && createNeighborhoodWalkers(curbs.stream, world, {
    apronHeight: forecourt.height,
    fixtures: () => [...(bikeShare?.footprints() ?? []), ...(patio?.footprints() ?? [])],
    main: low || params.get('busy') === '0' ? null : new Set(roads.edges.filter(e => MAIN_STREETS.has(e.name)).map(e => e.id)),
  });
  await pause();
  // The first frame looks at the car from behind, at its start. The camera stands there now: the programs of what
  // it sees come first (it used to stand at the Ferry Building's clock, looking north).
  if (!reviewCamera) { createChase(camera, world)(car, 0, true); city.lookFrom(camera); }
  // The first frame's files are in too, and the line is idle while the rest of the start is built and that frame is drawn
  // (2 to 3 s): the files of the street round the camera take it now. (The rest of the city, 5.5 MB, took it before 2026-12-25:
  // the loading picture then stayed 4 s longer on a 12 Mbit/s line. It comes with the world's upgrade below, after the near street.)
  firstFrameFilesIn();
  await pause();
  cablecars.lightTrack(city.roadLight); // (before its program is asked for)
  // (what the first frame shows is first in the GPU's queue. Behind the loading photo the game keeps that queue itself: air-perf/link-queue.mjs)
  if (airPhase.inTurn && !params.has('warmPrograms')) airPhase.inTurn(scene, camera, inView(scene, camera, [city.skylineStandIn()]));
  else if (!params.has('warmPrograms')) warmPrograms(renderer, scene, camera, 'view');
  await pause();
  warmPrograms(renderer, scene, camera, params.get('warmPrograms') ?? 'all'); // (air-perf 3: the GPU links the start's programs while the start goes on)
  await pause();
  createStreetCrossings(scene, ground, !low);
  createFourthStreetBridge(scene, ground, !low);
  createExploratorium(scene, { ground, shadows: !low }); // (Pier 15's roof array, Bay Observatory and name: embarcadero/exploratorium.js)
  const nightLights = attachNightLights(scene, { roads, ground, roadLight: city.roadLight, standing: cityLamps?.standing });
  cityLamps?.lights(nightLights);
  startQueue.later('highway', LATE_SITES.highway, (m) => m.highwaySteps(scene, world, { asphalt: city.freewayAsphalt, shadows: !low, low }), r => { highway = r; }, r => r.setWeather(weather)); // US 101 and Highway 1 in the Presidio
  let ballpark = null;
  createPierFifteenSlip(scene, { ground, shadows: !low }); // the water between Piers 15 and 17, its quay rail and footbridges
  startQueue.later('ballpark', LATE_SITES.ballpark, (m) => m.ballparkSteps(scene, { ground, quality, shadows: !low }), r => { ballpark = r; });
  await startQueue.here();
  await pause();
  const ferries = createFerries(scene);
  const sculptureGround = (x,z) => southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z) ?? ground(x,z);
  await pause();
  const rincon = createRinconArt(scene,sculptureGround);
  await pause();
  // (the works all over the city, which races set aside; those on Herb Caen Way are a far part, startQueue above)
  const publicArt = createPublicArt(scene,{world,quality,shadows:!low,include:[],loopGround:sculptureGround});
  await pause();
  let harbor = null, marinaLandmarks = null;
  startQueue.later('harbor', LATE_SITES.harbor, (m) => m.harborSteps(scene, {
    world,
    surveyedFuelDock:true,
    ground: harborGrade.drawnGround,
    roads,
    waterY: sky.waterY,
    quality: low ? 'low' : 'high',
  }), r => {
    harbor = r;
    startQueue.later('marina-landmarks', LATE_SITES.fortMason, (m) => m.marinaLandmarksSteps(scene, { cars: parkedLevel() > 0,
      groceryName: 'Safeway',
      world, roads, ground, quality, waterY: sky.waterY, harborPlan: harbor.plan,
    }), m => {
      marinaLandmarks = m;
      sky.harborReflection?.setReflectors([harbor.group,marinaLandmarks.sites['fort-mason']?.main,marinaLandmarks.sites.harbor?.main,harborGrade.group]);
    }, m => m.setWeather(WEATHER_CHOICES[weather].lamps, weather));
  }, r => r.setWeather(weather));
  await startQueue.here();
  await pause();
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
    quality: low ? 'off' : 'auto', ...airWetPavement(),
  });
  await pause();
  const tirePuddleAt = (x, z, y) => curbs.contact(x, z) > 0.005 ? 0 : wetPavement.puddleAt(x, z, y);
  const waterCrash=createWaterCrash(), drawWaterCrash=createWaterCrashView(scene);
  function deckAt(x,z) {
    return northPierHeight(x,z) ?? pierFloor(x,z) ?? westBluff?.deckAt(x,z) ?? southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z)
      ?? streetcarPlatform(x,z) ?? wharfHeight(x,z) ?? harborGrade.model.deckAt(x,z) ?? fourthDeckHeight(x,z);
  }
  const levelAt=(x,z)=>waterLevel(world,x,z,deckAt);
  const clearSpawn=(x,z,heading)=>dryCabPose(world,ground,levelAt,nearbyObjects,x,z,heading);
  await pause();
  const updateBusinesses=createBusinessFronts(scene);
  const passing = createTourPassing(parkedLevel() > 0 ? (point, r) => city.streetLife.kerbCarsNear(point, r) : null);
  let tourPlaced = false;
  const tourStall = createTourStallMonitor(), standoff = createStandoffMonitor();
  // (a fare's stops are booked clear of the kerb-parked cars that stand: no car is moved for a stop, fare-kerb.mjs)
  // (a stop whose kerb is not planned yet is booked only out of sight of the cab: its cars are planned round it unseen)
  const standingKerbCars = (box) => city?.streetLife?.standingCars?.(box) ?? [];
  const settledKerb = (box, at) => !city?.streetLife?.plannedOver || city.streetLife.plannedOver(box) || boxDistance(box, at.x, at.z) > UNPLANNED_STOP_M;
  await pause();
  const dispatch=createCityDispatch(roads,world,parked,{ standing: standingKerbCars, settled: settledKerb }), recentDropStreets=[];
  await pause();
  const dispatchCurbs={contact:(x,z)=>curbs.contact(x,z) || curbs.stream.plannedContact(x,z)};
  // (the Fort Point start stands on Marine Drive, 1.7 km past the end of the waterfront route: the HUD and the
  // Ride along driver read Marine Drive, as a neighborhood start reads its own street; a fare takes over after E)
  let navigation=cityStart?.route ?? (awayStart ? openingStart.route : approach || route), leg=0;
  // Autopilot to the map's waypoint (waterfront/autopilot.mjs): Ride Along's driving on a way to { stop }. Any driver input ends it.
  let autopilot = null, autopilotEnded = null;
  let rules = intersections.forRoute(navigation);
  // A number that got lost in the car's state would stop the sound and the picture, and the player would lose
  // his game: the car stands where it last was whole. Asked at the start of a step (the steering remembers the
  // speed it saw), after its pushes (the sound stops at such a number) and before the picture (so does the camera).
  let lostNumbers = 0, wholeCarBefore = car, springsBefore = suspension;
  function keepWhole() {
    if (wholeCar(car)) { wholeCarBefore = car; springsBefore = suspension; return; }
    lostNumbers++; // (the bots look at it)
    console.error('[waterfront] the car lost a number', JSON.stringify(car));
    car = previousCar = { ...wholeCarBefore, speed: 0, lateral: 0, yawRate: 0, vy: 0 };
    suspension = previousSprings = springsBefore;
  }
  let simTick = 0,
    ruleState = {},
    waitingFor = null, signalWait = null,
    lastContact = null;
  await pause();
  // Each walkable site refines the last one's collision grid. Preserve that order.
  const footSites = [
    museumFootWorld, restaurantFootWorld, coffeeFootWorld, ferryArcadeFootWorld,
    pierHalfPassageFootWorld, pierThreeNorthFootWorld, pierFiveLoadingFootWorld,
    pierFiveNorthFootWorld, davisEastFootWorld, pierWingFootWorld, pierEntryFootWorld,
    pierNineSouthFootWorld, pierNineNorthFootWorld, pierFifteenFootWorld,
    gateFootWorld, northWingFootWorld, pier17FootWorld, gableFootWorld,
    pier19FootWorld, pier19ArchFootWorld, sutroWorld,
  ];
  const footWorld = walkingWorld(world, footSites);
  await pause();
  let eyeLevel = false;
  const footChase = createChase(camera, footWorld);
  footChase.rig.fast = false; // (chase.js: on foot the view stays where it was)
  await pause();
  const chase = createChase(camera, world),
    markers = createMarkers(scene, ground, !promenade),
    instruments = createInstruments(route, { world, roads, districts, boundary }),
    districtName = createDistrictName($('hud'));
  if (navigation !== route) { // (any start off the waterfront route: the place name and next turn read the route the car is on)
    pos = navigation.nearest(car.x,car.z);
    instruments.setRoute(navigation);
  }
  await pause();
  let weather = startingWeather;
  let wetness = WEATHER_CHOICES[weather].roadFilm;
  let reflectionIntensity = 0.34;
  let rideLight = 0, rideLightTarget = 0;
  let mode = 'intro',
    fare = null,
    previous = performance.now(),
    accumulator = 0,
    seconds = 0,
    lastHud = -1,
    wheelSeconds = 0,
    finished = false;
  let audioContext, bus, radio, voiceBudget, muted = false;
  let storyVoices = null; // (the story's spoken lines, story-voices: a chunk of its own, after the start)
  let wildKick = null; // (a shove for the car's next step, waterfront/wild/kick.mjs)
  const wildPushes = []; // (and for the other cars under a foot)
  let cameraMode = 'chase',
    carSound,
    streetAudio,
    nosSound, lineOnAir = false, lineEndedAt = -Infinity,
    overheard,
    requestedVoices = false,
    cableAudio,
    engine, gearbox,
    lastInput = {},
    braking = false, hornHeld = false;
  let lastStat = 0,
    intervals = [],
    recentP95 = 0,
    recentFps = 0;
  const rightStick = createRightStick(); // (which way it looks, for every camera and the guns)
  const cameraInput = createCameraInput(
    renderer.domElement,
    () => mode !== 'intro' && mode !== 'flight' && !gunplay?.armed,
    rightStick,
  );
  cameraInput.aim = () => gunplay?.look() ?? null;
  // QA ride (waterfront/qa-ride): rides every street in fly mode for building checks and voice notes.
  const flight = attachQaRide(freeFlight, { camera, renderer, scene, world, roads, districts: districts.districts, ground, terrainGround, city, streetJson, weather: () => ({ id: weather, label: WEATHER_CHOICES[weather].label }), player: () => walking.player ?? car, enter: (at) => startFlight(at), leave: () => leaveFlight() });
  let returnMode = 'intro', returnFov = camera.fov;

  function clearMotion() {
    keys.clear(); touch.clear(); cameraInput.clear(); flight.clear();
    touchDriving = false; parkedTapAt = null; keySteer = 0; keyPedal = 0;
    streetAudio?.horn(false);
  }
  function startFlight(at = walking.player ?? car, districtId = null) {
    if (mode === 'intro') track('game_start', { mode: 'flight', area: startPlace, picked: Boolean(pickedView ?? sight?.start) });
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
    $('flight-return').textContent = returnMode === 'intro' ? 'Back to start' : walking.player ? 'Return to walking' : returnMode === 'tour' ? 'Resume ride along' : 'Return to car';
    document.body.classList.add('playing');
    setLevel();
    $('world').focus({ preventScroll:true });
    lastHud = -1;
  }
  function leaveFlight() {
    clearMotion();
    mode = returnMode;
    flightPanel.hidden = true;
    $('intro').hidden = mode !== 'intro';
    $('hud').hidden = mode === 'intro';
    if (mode === 'intro' && $('sticky-intro-race')) race.previewOpening();
    document.body.classList.toggle('playing', mode !== 'intro');
    camera.fov = returnFov; camera.updateProjectionMatrix();
    if (walking.player) footChase(walking.player, 0, true);
    else chase(car, 0, true);
    curbs.stream.update(mode==='intro' && surveyViewer ? surveyViewer : worldHold.focus(walking.player ?? car));
    setLevel();
    (mode === 'intro' ? ($('fly-start').hidden ? $('drive') : $('fly-start')) : $('world')).focus({ preventScroll:true });
    lastHud = -1;
  }
  const touchScreen = matchMedia('(pointer: coarse)');
  const steering = $('steering');
  const driveStick = $('drive-stick');
  let touchDriving = false,
    launchOnly = false,
    keySteer = 0,
    keyPedal = 0,
    gamepadDriving = false,
    nextPulse = 0;
  function engageTouch(fromStart = false) {
    if (mode === 'tour') chooseMode('driver');
    touchDriving = true;
    launchOnly = fromStart;
    gamepadDriving = false;
  }
  const touch = bindTouchDriving(steering, driveStick, document.querySelectorAll('#touch [data-key]'), engageTouch);
  function requestJump() {
    if (mode === 'driver' && walking.player && $('options').hidden && !gunplay?.down) walking.jump();
  }
  /** G or gamepad LB on foot: take hold of a vehicle's edge in reach, or let go (waterfront/foot-moves). */
  function requestGrab() {
    if (mode === 'driver' && walking.player && $('options').hidden) walking.grab();
  }
  $('jump').onclick = requestJump;
  $('grab').onclick = requestGrab;
  const currentPad = () => Array.from(navigator.getGamepads?.() ?? []).find((pad) => pad?.connected);
  const keys = new Set(),
    controls = new Set(['shift','w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ']);
  const foot = (...names) => names.some((key) => keys.has(key));
  let race = null; // Race Dax (waterfront/race), made once the taximeter is there
  let ghosts = null; // Ghost races (waterfront/ghost), made with the race
  /** Does the controller's X do what the rider's button says? A gun that is out, the gun of Robot night, and an offer on the screen or at
   *  the car have X first: then the button names no key. (The press asks the same, in the loop.) */
  const xForRider = () => { const loops = globalThis.__fogLoops; return padXCallsRider({ gun: gunplay?.armed || gunplay?.wantsX, offer: loops?.offering?.() || canRequestRider() && loops?.here?.() }); };
  let gunplay = null; // Guns and robots (waterfront/robot-uprising), made with the race
  let bumps = null; // The bump meter of a taxi ride (waterfront/bumps)
  let rockets = null; // Rockets in races and the wreck physics (waterfront/race/rockets), made with the race; ?rockets=0 turns them off
  // (each set by a function of its own: a value that the start sets after a pause can stay old in Safari's engine, scripts/qa/waterfront/late-values.mjs)
  const made = { ghosts(it) { ghosts = it; }, gunplay(it) { gunplay = it; }, bumps(it) { bumps = it; }, rockets(it) { rockets = it; } };
  let rocketHeld = false, rocketButtonShown = false;
  let multiplayer = null; // Live multiplayer (waterfront/multiplayer): null unless the page has a room server
  // A stage of a mission that takes the player off the city's streets (waterfront/heist), set with setOuting, or null:
  //   drive(car, input, dt)  moves the player in place of the car step (a boat); the taxi is not drawn then
  //   deck(car)              { world, rideSurface, hold } while the car is on a road of the stage's own, else null
  //                          (hold: the stage is over, the car rolls to a stop)
  //   draw(car, dt)          each drawn frame, with the car's drawn place;  back(car): where Reset puts the player
  //                          (no Reset while `drive` moves them)
  //   at                     where it begins: { x, y, z, heading, speed? }
  //   rig                    the chase camera's distances (chase.js) for the stage
  // The player can't get out of the car (or the boat) while one is set.
  let outing = null, plainRig = null;
  function setOuting(next) {
    if (plainRig) Object.assign(chase.rig, plainRig);
    plainRig = next?.rig ? { ...chase.rig } : null;
    if (next?.rig) Object.assign(chase.rig, next.rig);
    outing = next ?? null;
    // (the car's own hints, "Hold RB to drift" and "Press R to reset": in the boat nothing else would take them away)
    if (next?.drive) { controlHints.hide(); resetHint.update({ car, driving: false, dt: DT }); }
    if (next?.drive) controlBar.hide(); // (and the controls row: control-hints/bar.js)
    // (a key or a thumb held through the cut goes on: nobody has to let go and press again. The stage makes its own cut: no loading picture)
    if (next?.at && recoverCab(next.at, { keepDriving: true, cover: false })) { car = { ...car, speed: next.at.speed ?? 0 }; previousCar = car; }
  }
  // (a bike on a road of an outing's own is a bike's size between its walls, not the cab's: the Golden Gate's sidewalk, hawk-hill/)
  const BIKE_BODY = Object.freeze({ halfLength: 0.9, halfWidth: 0.35, bodyHeight: 1.6 });
  const PAVED = Object.freeze({ wheels: ['pavement', 'pavement', 'pavement', 'pavement'], wheelDrag: null, drag: 0, grip: 1, soft: 0 }), levelRoad = () => 0;
  const jump = { cablecar: null }; // the cable car jump: riders, ?trailer=cablecar-jump (waterfront/cablecar-jump). A field, because start() sets it after its waits (scripts/qa/waterfront/late-values.mjs)
  // (onFoot: the kerb cars come with their bodies, so the walker can jump onto one)
  function nearbyObjects(point, onFoot = false) {
    const shopLeaves = wharf?.shopDoors.nearby(point) ?? [];
    const level = onLevel(point, ground);
    const things = [...runClub.nearby(point), ...streetFurniture.nearby(point), ...shopLeaves, ...(neighborhoodWalkers?.nearby(point) ?? []).filter(notRobot), ...(westBluff?.nearby(point) ?? []), ...lagoonWalk.nearby(point), ...(wharf?.nearby(point) ?? []), ...street.nearby(point), ...presidio.nearby(point), ...(arguello?.nearby(point) ?? []), ...southWaterfront.nearby(point), ...ferryStallContacts(promenade?.state.tents, point, knocks), ...rincon.nearby(point),
      ...publicArt.nearby(point), ...(herbCaenArt?.nearby(point) ?? []), ...parked.nearby(point), ...traffic.nearby(point), ...streetcars.nearby(point), ...wharfCars.nearby(point), ...cablecars.nearby(point), ...metro.nearby(point), ...strayNearby(point), ...city.streetLife.nearby(point, { onFoot })];
    return [...(level ? things.filter(level) : things), ...(race?.obstacles(point) ?? []), ...(multiplayer?.obstacles(point) ?? [])];
  }
  /** False for a person who is a robot now: they are where their robot is, not on their own line (robot-uprising/). */
  const notRobot = (p) => !gunplay?.taken(p.id);
  /** A page stands over the game (the Menu, the city map, the Career page): a gun gives the mouse back there, and its keys do nothing. */
  const pageUp = () => !$('options').hidden || document.body.classList.contains('career-panel-open') || globalThis.__fogPlayground?.mapOpen?.() === true;
  const keepPeopleApart = params.get('apart') !== '0';
  /** The groups of people the last tick kept apart (besides the crowd), for the ?perf hook. */
  let partGroups = [];
  /** The people drawn round `at` that personal-space.mjs keeps apart: the crowd, the residents, the visitors
   * of the parks and the shops, the run club. Riders of buses and trams, people getting out of cars and
   * mission people keep their own places, and so does the fare's passenger (onFare). */
  /** The crowd sets a walker's x and z from its spot on its lane every tick: a push goes into that spot. */
  // (the crowd's walkers, as a set made once a tick: includes() on the whole crowd for every push cost 12 % of a frame's script)
  let crowdWalkers = new Set(), crowdOf = null;
  const isCrowd = (p) => { const people = promenade?.state.people; if (!people) return false; if (crowdOf !== people || crowdWalkers.size !== people.length) { crowdWalkers = new Set(people); crowdOf = people; } return crowdWalkers.has(p); };
  const partShift = (p, dx, dz) => Boolean(promenade?.state.nudge && isCrowd(p) && promenade.state.nudge(p, dx, dz));
  /** Who keeps a move to the next tick: crowd walkers off a crossing and out of a dodge (partShift moves their
   * spot on their lane). Everyone else gets the whole push again every tick, as since #818. */
  const partKept = (p) => Boolean(isCrowd(p) && !p.dodge && p.mode !== 'cross' && Number.isFinite(p.s) && Number.isFinite(p.u));
  function peopleToPart(at, groups) {
    const near = (p) => Math.abs(p.x - at.x) < 80 && Math.abs(p.z - at.z) < 80 && notRobot(p);
    const out = (promenade?.state.people ?? []).filter(near);
    for (const group of groups) if (group) for (const p of group) if (near(p)) out.push(p);
    return out;
  }
  /** The cars people step out of near `at`: traffic, the parked rows and kerb cars, streetcars, cable cars, a race's
   * other cars, and the cab only while it
   * stands parked with its driver on foot. The cab being driven is never one: people get out of its way
   * or go over its hood (promenade/tumble.mjs), and never hold it up. */
  function carsToPart(at) {
    const boxes = [];
    const add = (v) => {
      const c = v.state, d = v.model?.dimensions;
      if (!c || !d || Math.abs(c.x - at.x) > 90 || Math.abs(c.z - at.z) > 90) return;
      boxes.push({ x: c.x, z: c.z, heading: c.heading, hl: d.halfLength, hw: d.halfWidth, y: c.y });
    };
    for (const v of traffic.vehicles) if (!v.taken && !v.gone && v.active !== false) add(v);
    for (const v of parked.cars) if (!v.taken) add(v);
    const cab = taxiPark?.car ?? (walking.player && Math.abs(car.speed) < .3 ? car : null);
    if (cab) boxes.push({ x: cab.x, z: cab.z, heading: cab.heading, hl: CAR.halfLength, hw: CAR.halfWidth, y: cab.y });
    // (the streetcars and a race's other cars: a player reads them as cars too)
    for (const c of streetcars.state.cars) { const p = streetcars.pose(c.id); if (p && Math.abs(p.x - at.x) < 90 && Math.abs(p.z - at.z) < 90) boxes.push({ x: p.x, z: p.z, heading: p.heading, hl: streetcars.halfLength, hw: streetcars.halfWidth, y: p.y }); }
    for (const { body: b } of race?.bodies?.(at) ?? []) if (b?.box) boxes.push({ x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, y: b.y });
    const reach = Math.max(4, streetcars.halfLength + 1);
    return (x, z) => {
      const out = boxes.filter((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);
      for (const c of city.streetLife.nearby?.({ x, z }, { fixed: true }) ?? []) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);
      // (the cable cars and the Wharf's streetcars as their bodies' circles; not the poles and bumpers beside them)
      for (const c of cablecars.nearby({ x, z })) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);
      for (const c of wharfCars.nearby({ x, z })) if (c.body && Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push({ x: c.x, z: c.z, r: c.r, y: c.body.y });
      return out;
    };
  }
  /** Everyone on foot within 20 m of a point: nothing thrown or shoved may reach them. */
  function peopleBy(point) {
    const near = (p) => Math.abs(p.x - point.x) < 20 && Math.abs(p.z - point.z) < 20;
    return [...(crossings?.people ?? []).filter((p) => near(p) && notRobot(p)), ...(promenade?.state.people ?? []).filter((p) => near(p) && notRobot(p)), ...(neighborhoodWalkers?.nearby(point) ?? []).filter((p) => p.person && notRobot(p)), ...(walking.player && near(walking.player) ? [walking.player] : [])];
  }
  /** Everyone on foot within 14 m of a point: the crowd of the sidewalks and those who cross the street too, the parks' and the Wharf's, and the fare's rider at the curb. */
  function everyoneBy(point) {
    const near = (p) => Math.abs(p.x - point.x) < 14 && Math.abs(p.z - point.z) < 14 && notRobot(p), { people, others = runClub.people?.(), passenger } = promenade?.state ?? {};
    return [...nearbyObjects(point).filter((o) => o.person), ...[people, guests, others, passenger?.visible ? [passenger] : null, window.__parkLife?.membersNear?.(point.x, point.z, 20)].flatMap((some) => (some ?? []).filter(near))];
  }
  // Cars taken from traffic and left where the player got out (waterfront/any-car): each is drawn
  // by its own driven view and is a fixed obstacle until the player drives it again.
  let strays = [];
  function strayNearby(point) {
    const out = [];
    for (const { record: v } of strays) if (Math.abs(v.state.x - point.x) < 11 && Math.abs(v.state.z - point.z) < 11) out.push(...vehicleCircles(v));
    return out;
  }
  const missionRings = params.get('missions') === 'off' || params.get('loops') === 'off' ? [] : ringRoom([...MISSIONS, robotNight()]);
  /** No kerb-parked car inside these circles, nor ever in a ring that a mission starts from or where the shore path crosses a street. */
  function clearKerbCars(zones) {
    const all = [...zones, ...missionRings, ...crossingCircles(2.4)];
    city.streetLife?.keepOut?.(all); parked.keepOut(all); parkedDirty = true;
  }
  function footSupportHeight(x,z,feetY) {
    const bathsDeck=sutroFloor(x,z) ?? cliffFloor(x,z);
    if (bathsDeck!=null) return bathsDeck;
    const diningFloor=restaurantFloor(x,z);
    if (diningFloor!==null && Math.abs(feetY-diningFloor)<1.5) return diningFloor;
    const raised=fortMasonYard.top(x,z) ?? peacePlazaTop(x,z) ?? northPierHeight(x,z) ?? pierFloor(x,z) ?? westBluff?.deckAt(x,z) ?? wharf?.footHeight(x,z) ?? shoreSurface(x,z)?.y ?? clubFootHeight(x,z)
      ?? museumFootHeight(x,z) ?? southWaterfront.deckHeight(x,z) ?? chinaBasin.deckHeight(x,z)
      ?? shopFloor(x,z) ?? streetcarPlatform(x,z) ?? wharfHeight(x,z);
    const floor=footPavement.height(x,z,feetY);
    const stone=curbTop(x,z) ?? forecourt.height(x,z) ?? curbs.stream.stoneTop(x,z) ?? pavement.backTop(x,z);
    const island=streetcars.contact(x,z) || presidio.contact(x,z);
    const harbor=harborGrade.model.deckAt(x,z) || harborGrade.model.lotAt(x,z);
    // A reachable curb stays available beneath an overhead deck.
    const reachable = y => y != null && y <= feetY + ROOF_STEP_M ? y : -Infinity;
    const contact = Math.max(floor ?? -Infinity, reachable(raised), reachable(stone),
      island > 0 ? reachable(ground(x,z) + CURB_BASE_LIFT + island) : -Infinity,
      harbor ? reachable(harborGrade.drawnGround(x,z)) : -Infinity, reachable(trailLife.top(x,z)));
    return Number.isFinite(contact) ? contact : null;
  }
  /** The ground a robot walks on, near height y: what the player on foot would stand on there. */
  function robotGround(x, z, y) {
    if (!Number.isFinite(y)) return promenade.state.surface(x, z, 0);
    footPavement.prepare(x, z);
    const floor = surfaceHeight(world, x, z, y), deck = footSupportHeight(x, z, y);
    return deck != null && deck <= y + ROOF_STEP_M ? Math.max(floor, deck) : floor;
  }
  const restaurant = addRestaurantDoors(scene);
  const walking = createOnFoot(scene, {...footWorld,walkableGround:(x,z)=>footWorld.walkableGround?.(x,z) ?? pierFloor(x,z) ?? coffeeFloor(x,z) ?? restaurantFloor(x,z) ?? westBluff?.deckAt(x,z) ?? beachWalkingGround(x,z)}, !low, point => [
    // (people are never in the way: they step aside, promenade/tumble.mjs)
    ...restaurant.nearby(point), ...nearbyObjects(point, true).filter(o => !o.person), ...museumFootObstacles(point), ...city.frontageFootObstacles(point),
    // (the loops' own: the mixer's props at Fort Mason; loops/index.js footObstacles)
    ...(globalThis.__fogLoops?.footObstacles?.(point) ?? []).filter(o => !o.person),
  ], footPavement, footSupportHeight,
  // Every vehicle body near the walker whatever its height: a walker on a roof still stands on it.
  point => { const p = { x: point.x, z: point.z }; return [...parked.nearby(p), ...traffic.nearby(p), ...streetcars.nearby(p)]; },
  // A parked car being approached has its own pose. Our springs only describe the active car.
  candidate => candidate === car ? boardingPose(car, suspension, ground, wheelDeck) : candidate);
  let parkedTapAt = null, doorPadHeld = false;
  const tapWindow = 220;
  // Driving a parked sports car: it becomes `car` until the player parks it again. The taxi stays
  // parked where the player left it (taxiPark) and its fares pause.
  let riding = null, taxiPark = null, parkedDirty = false, rideLoading = false;
  clearKerbCars([]);
  if (cab.ride) Object.assign(chase.rig, cab.ride.chase);
  const taxiRig = { ...chase.rig };
  await pause();
  // A smart trainer's watts drive the car, or the player rides a road bike (waterfront/trainer: Menu → Trainer, K, the pad's View).
  const trainer = createTrainer({ scene, menu: $('options'), onBikeChange: (on) => {
    Object.assign(chase.rig, on ? BIKE_RIG : riding ? riding.view.ride.chase : taxiRig);
    if (on) cameraMode = 'chase';
    chase(car, 0, true);
  } });
  trainer.setReflection(env);
  let bikeSound = null;
  const canBike = () => mode === 'driver' && !walking.player && !riding && !staged && !doorWalk;
  const rideViews = new Map();
  // Ride views that still have programs to link and textures to upload. One warms up at a time,
  // hidden, two materials a frame (vehicle.js `warm`), so the frame after the E key is cheap.
  const warmViews = [];
  let cabMet = false; // (the menu has looked at the player's car: see `warming`)
  const cabBall = new T.Sphere(), cabView = new T.Frustum(), cabMatrix = new T.Matrix4();
  airPhase.mine = () => cab.reflectionExclusions?.[0]; // (air-perf/shader-gate.js: the player's car gets its programs first)
  const seesCab = () => cabView.setFromProjectionMatrix(cabMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsSphere(cabBall.set(cab.body.getWorldPosition(cabBall.center), 4));
  // (a street family's view is keyed by its model id, or by its own record id for a car taken from traffic;
  // `ride`: the sports car a view of its own is made of, for a car set down under its own key)
  function rideView(id, model = null, ride = id) {
    if (!rideViews.has(id)) {
      const make = SPORTS_RIDES[ride] || !model ? loadCab(true, ride) : createFamilyRideView(scene, model, vehicleSurface);
      const pending = make.then(view => {
        view.setVisible(false);
        view.setReflection(env);
        view.setWeather(WEATHER_CHOICES[weather].lamps, weather, { instant: true });
        // (once the driver's body is there too, the hidden view warms up: see `warmViews`)
        const queue = () => { warmViews.push(view); };
        view.occupants.ready.then(queue, queue);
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
  // The driver seated in an occupied parked sports car, and that driver pulled out when the
  // player takes the car (waterfront/driver-takeover).
  const takeover = createDriverTakeover({ scene, vehicleSurface, renderer, assetRoot: CITY_ASSET_ROOT,
    curbAt: (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z) ?? null,
    // (the height a walker stands on there, as waterfront/on-foot.js: the terrain or a reachable deck, curb or sidewalk)
    groundAt: (x, z, y) => {
      footPavement.prepare(x, z);
      const terrain = surfaceHeight(world, x, z, y), deck = footSupportHeight(x, z, y);
      return deck != null && deck <= y + ROOF_STEP_M ? Math.max(terrain, deck) : terrain;
    } });
  // `staged`: a parked sports car drawn by its ride view (its doors can move) while the player
  // walks to its door. The car becomes `car` when the door sequence starts.
  let staged = null, rideRefused = null;
  const doorBusy = () => cab.driverDoor.active || Boolean(riding?.view.driverDoor.active);
  const activeDoor = () => (riding?.view.driverDoor.active ? riding.view.driverDoor : cab.driverDoor);
  const hurryHeld = (pad) => foot('w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','shift') || Math.hypot(pad?.axes[0] ?? 0, pad?.axes[1] ?? 0) > .5 || [6, 7].some(i => pad?.buttons[i]?.value > .3) || touch.active;
  /** The sports car becomes the player's car: the taxi stays parked where it is. */
  function commitRide(v, view, startup = false, at = null) {
    taxiPark = { car, springs: startup ? suspension : rendered.suspension };
    v.taken = true;
    parkedDirty = true;
    strays = strays.filter(st => st.record !== v);
    view.setPaint(v.paint ?? parkedTint(v, PARKED_COLORS));
    view.setVisible(true);
    riding = { record: v, view };
    car = at?.car ?? makeCar(v.state.x, v.state.z, v.state.heading, highwayLevel(v.state.x, v.state.z, v.state.y, ground(v.state.x, v.state.z)));
    suspension = at?.springs ?? restingSuspension(wheelSupports(car, tireHeight));
    previousCar = car;
    previousSprings = suspension;
    bodyFilter.reset(); touchdown.clear();
    engine = undefined;
    Object.assign(chase.rig, view.ride.chase);
    if (cameraMode === 'cabin') cameraMode = 'chase';
    if (mode === 'tour') chooseMode('driver');
  }
  async function enterRide(v, startup = false) {
    if (rideLoading || riding) return;
    rideLoading = true;
    let view;
    try { view = await rideView(v.viewKey ?? v.model.id, v.model.sports ? null : v.model); }
    catch (error) { console.warn('Sports car unavailable', error); return; }
    finally { rideLoading = false; }
    if (!startup && (!walking.player || v.taken)) return;
    commitRide(v, view, startup);
    if (!startup) walking.enter();
    syncWalkingControls();
  }
  function unstageRide() {
    if (!staged) return;
    const { record: v, view } = staged;
    takeover.unstage(v);
    v.taken = false;
    parkedDirty = true;
    view.setVisible(false);
    staged = null;
  }
  /**
   * E beside a parked sports car: its ride view takes the parked car's place, and the player
   * walks to the door (the driver-door walk). An occupied car has its driver pulled out first.
   * With no room at either door, the old instant switch.
   */
  async function approachRide(v) {
    if (rideLoading || riding || staged || doorWalk || doorBusy()) return;
    rideLoading = true;
    let view;
    try {
      // (Dax's car brings its own view: it stays the car's view when the player drives it and leaves it)
      if (v.ownView) rideViews.set(v.viewKey, Promise.resolve(v.ownView));
      view = await rideView(v.ownView ? v.viewKey : v.model.id);
      await view.occupants.ready;
      if (v.occupied) await takeover.seat(v, view.cabin)?.occ.ready;
    } catch (error) { console.warn('Sports car unavailable', error); return; }
    finally { rideLoading = false; }
    if (!walking.player || v.taken || riding || staged || doorWalk || doorBusy()) return;
    const at = makeCar(v.state.x, v.state.z, v.state.heading, highwayLevel(v.state.x, v.state.z, v.state.y, ground(v.state.x, v.state.z)));
    // (a driver whose body did not load is not there: an empty car)
    if (v.occupied && !takeover.ready(v)) { takeover.unseat(v); v.occupied = false; }
    let planned = null;
    if (v.occupied) {
      // The driver comes out by the driver's own door, onto a clear landing beside it. With no
      // room for that the car is not taken: nobody is moved with no motion, and nobody waits
      // for a walk round the car.
      v.taken = true;
      planned = view.driverDoor.plan('enter', at, walking, {from:walking.player, prefer:forcedDoor});
      const room = takeover.canPull(v, at, planned, walking);
      v.taken = false;
      if (!room) { rideRefused = {id:v.id, until:performance.now() + 2600}; lastHud = -1; return; }
    }
    v.taken = true;
    parkedDirty = true;
    view.setPaint(parkedTint(v, []));
    view.setVisible(true);
    staged = { record: v, view, car: at, springs: restingSuspension(wheelSupports(at, tireHeight)) };
    takeover.stage(v, view);
    const plan = planned ?? view.driverDoor.plan('enter', at, walking, {from:walking.player, prefer:forcedDoor});
    if (!plan) { instantRide(); return; }
    doorWalk = {plan, at:0, time:0, ride:staged};
    keys.clear(); touch.clear();
  }
  /** The staged car is taken with no door motion (no room, or the body has not loaded). */
  function instantRide() {
    const { record: v, view, car: at, springs } = staged;
    staged = null;
    if (takeover.has(v)) { takeover.unseat(v); v.occupied = false; }
    commitRide(v, view, false, { car: at, springs });
    walking.enter();
    syncWalkingControls();
  }
  /** The walker is at the staged car's door: the door sequence starts and the car is the player's. */
  function beginRide(st, plan, player) {
    const { record: v, view } = st;
    staged = null;
    if (!view.driverDoor.start('enter', plan, {car:st.car, foot:player, handoff:walking.handoff})) {
      // (an occupied car is not taken with no motion: its driver stays in the seat)
      staged = st;
      if (v.occupied) unstageRide(); else instantRide();
      return;
    }
    commitRide(v, view, false, st);
    doorPlan = plan;
    if (takeover.has(v)) takeover.begin(v, {view, car, plan, space:walking});
    walking.enter();
    syncWalkingControls(true, true);
  }
  function parkRide() {
    const v = riding.record;
    if (!riding.tram) {
      v.state = v.home = parkedCarState(car, suspension, ground, wheelDeck);
      v.taken = false;
      v.awake = false;
      v.body = null;
      parkedDirty = true;
      // A car taken from traffic stays where it is, drawn by its own view; a parked car's
      // instanced draw takes it back at its new place.
      // (at rest on its springs, the seat empty: a sports view needs the springs for its wheels)
      if (v.stray) { strays.push({ record: v, view: riding.view }); riding.view.occupants.update(0, { driverSeated: false }); restView(riding.view, v.state); }
      else riding.view.setVisible(false);
    }
    riding = null;
    car = taxiPark.car;
    taxiPark = null;
    suspension = restingSuspension(wheelSupports(car, tireHeight));
    previousCar = car;
    previousSprings = suspension;
    bodyFilter.reset(); touchdown.clear();
    engine = undefined;
    Object.assign(chase.rig, taxiRig);
  }
  function leaveRide() {
    if (doorBusy()) return;
    if (riding.tram) { leaveTram(); return; }
    if (jumpOut()) return;
    // Through the driver's door, as from the taxi; with no room at either door, the old switch.
    const stopped = car.grounded && Math.hypot(car.speed, car.lateral) <= 0.4;
    const rideDoor = riding.view.driverDoor;
    const plan = stopped ? rideDoor.plan('exit', car, walking, {prefer:forcedDoor}) : null;
    if (plan && rideDoor.start('exit', plan, {car})) {
      doorPlan = plan;
      car = {...car, speed:0, lateral:0, yawRate:0};
      previousCar = car;
      walking.preload();
      parkedTapAt = null;
      keys.clear(); touch.clear(); keySteer = 0; keyPedal = 0;
      const subject = rideDoor.camera(car, suspension.offset);
      footChase(subject.pose, 1, true, subject.lift, cameraInput.sample(0, currentPad()));
      menu(false);
      return;
    }
    if (!walking.leave(car)) return;
    parkRide();
    syncWalkingControls();
  }
  /** E: the second key for in and out (in the taxi itself E asks for a fare). */
  function driveKey() {
    if (mode === 'intro' || mode === 'flight') return false;
    if (!walking.player && !riding && !doorWalk && !doorBusy() && !staged && !rideLoading) return false;
    return useKey();
  }
  // One rule for in and out (waterfront/any-car): F (or E) gets the walker into the nearest
  // vehicle and the driver out of the current one. The prompt says what it does right now.
  let actTarget = null, actPrompt = { label: '', action: null }, tramRefused = 0, bellCount = 0, takenCount = 0, kerbCount = 0;
  const actMarker = createTargetMarker(scene), actPromptView = createPrompt($('hud-messages'));
  // The jump and grab keys' prompt, in the F prompt's style just above it.
  const movePromptView = document.createElement('div');
  movePromptView.id = 'move-prompt';
  movePromptView.setAttribute('role', 'status');
  movePromptView.hidden = true;
  $('hud-messages').append(movePromptView);
  let movePromptLabel = '';
  const walkOffs = createWalkOffs((x, z) => ground(x, z));
  const near = (v, p, r) => Math.abs(v.state.x - p.x) < r + 4 && Math.abs(v.state.z - p.z) < r + 4;
  /** The vehicle F would use now: { kind: taxi | sports | family | traffic | tram, d, ... } or null. */
  function interactTarget() {
    const p = walking.player;
    if (!p || doorWalk || staged || walking.busy) return null;
    const list = [];
    if (walking.canEnter(car) && !(empty && Math.hypot(car.speed, car.lateral) > ROLL.board)) list.push({ kind: 'taxi', d: bodyDistance({ state: car, model: { dimensions: { halfLength: CAR.halfLength, halfWidth: CAR.halfWidth } } }, p.x, p.z) });
    for (const v of parked.cars) {
      if (v.taken || !near(v, p, REACH)) continue;
      if (v.model.sports && !walking.canEnter(v.state)) continue;
      list.push({ kind: v.model.sports ? 'sports' : 'family', d: bodyDistance(v, p.x, p.z), v, occupied: Boolean(v.occupied),
        name: v.model.sports ? SPORTS_RIDES[v.model.id].name : familyName(v.model.id) });
    }
    for (const { record: v } of strays) if (near(v, p, REACH)) list.push({ kind: 'family', d: bodyDistance(v, p.x, p.z), v, name: familyName(v.model.id) });
    for (const v of traffic.vehicles) {
      if (v.taken || !v.active || !near(v, p, REACH) || Math.hypot(v.state.speed, v.state.lateral ?? 0) >= TAKE_SPEED) continue;
      list.push({ kind: 'traffic', d: bodyDistance(v, p.x, p.z), v, name: familyName(v.model.id) });
    }
    // A car parked along the kerb (waterfront/street-life kerb-cars): F drives it off as any parked car.
    for (const k of city.streetLife.kerbCarsNear(p, REACH + 4)) list.push({ kind: 'kerb', d: bodyDistance(k, p.x, p.z), v: k, name: familyName(k.modelId) });
    const dax = race.takeable(p, REACH);
    if (dax) list.push({ kind: 'sports', d: bodyDistance(dax, p.x, p.z), v: dax, occupied: true, name: 'Dax\'s Spider' });
    const tram = streetcars.boardable(p, REACH, TAKE_SPEED);
    if (tram) list.push({ kind: 'tram', d: tram.d, tram });
    const cable = cablecars.boardable(p, REACH, TAKE_SPEED);
    if (cable) list.push({ kind: 'cable', d: cable.d, tram: cable });
    return pickTarget(list, REACH);
  }
  function useKey() {
    if (mode === 'intro' || mode === 'flight') return false;
    if (outing && !walking.player) return true;
    // (in a race only to take Dax's car: out of the taxi beside it, and on foot to it or back in)
    if (race.locked() && !walking.player && !race.canLeave(car)) { if (doorBusy() || rideLoading || !jumpOut()) race.refuse(); return true; }
    if (putBack(empty) || empty?.thrown && wrecks.wrecked()) return true; // (the race, the bike's fall or the wreck puts him back in the seat)
    if (doorBusy() || staged || rideLoading || gunplay?.down || (!walking.player && wrecks.busy())) return true; // (a wreck comes back whole first)
    if (riding && !walking.player) { leaveRide(); return true; }
    if (doorWalk) { doorWalk = null; unstageRide(); return true; }
    if (!walking.player) { toggleWalking(); return true; }
    if (walking.riding) return true;
    const t = interactTarget();
    if (!t) return false;
    if (t.kind !== 'taxi') parkEmpty(); // (another car: the empty one stops where it is)
    if (t.kind === 'taxi') toggleWalking();
    else if (t.kind === 'sports') approachRide(t.v);
    else if (t.kind === 'family') enterRide(t.v);
    else if (t.kind === 'traffic') takeTraffic(t.v);
    else if (t.kind === 'kerb') takeKerb(t.v);
    else if (t.kind === 'tram') boardTram(t.tram);
    else if (t.kind === 'cable') boardTram(t.tram, 'cable');
    return true;
  }
  /** A slow traffic car: its driver steps out and walks off, and the car is the player's. */
  function takeTraffic(v) {
    if (rideLoading || riding || v.taken) return;
    const id = 'taken:' + v.id;
    const state = makeCar(v.state.x, v.state.z, v.state.heading, highwayLevel(v.state.x, v.state.z, v.state.y, ground(v.state.x, v.state.z)));
    const record = { id, model: v.model, mass: v.model.mass, state, home: state, seed: 0, paint: v.paint, awake: false, stray: true, viewKey: id, fromTraffic: v.id };
    v.taken = true;
    // The traffic slot leaves the street for good: nothing (crossings, the streetcars, the
    // tour's following) meets a car that is no longer there.
    v.state = { ...v.state, x: v.state.x + 1e5, z: v.state.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };
    takenCount++;
    walkOffs.add(state, v.model);
    enterRide(record);
  }
  /**
   * A car parked along the kerb (street-life): once its driven view has loaded, the kerb's copy
   * goes for good and the car is the player's, a stray wherever it is left afterwards.
   */
  async function takeKerb(k) {
    if (rideLoading || riding || staged || doorWalk || doorBusy()) return;
    const id = k.key;
    rideLoading = true;
    try { await rideView(id, k.model); }
    catch (error) { console.warn('Kerb car unavailable', error); return; }
    finally { rideLoading = false; }
    if (!walking.player || riding || staged || doorWalk || doorBusy() || !city.streetLife.take(k.key)) return;
    const state = makeCar(k.x, k.z, k.heading, ground(k.x, k.z));
    const record = { id, model: k.model, mass: k.model.mass, state, home: state, seed: 0, paint: new T.Color().setRGB(k.color[0], k.color[1], k.color[2]), awake: false, stray: true, viewKey: id, fromKerb: k.planId };
    kerbCount++;
    enterRide(record);
  }
  /**
   * A car set down in the street after the start (a won car by the taxi, waterfront/progress): a
   * stray, drawn by its own driven view and driven as any stray (F or E beside it). It cannot join
   * the parked fleet: the parked view's instanced sets hold the cars of the start only, so a later
   * car is never drawn. False when the player is in that car, or its view does not load.
   */
  async function setDownCar(record) {
    let view;
    try {
      // (the spot is checked again once the view is ready: the garage can be closed meanwhile and the taxi driven into it)
      return await setDownWhenFree(record, {
        inUse: () => inCar(record.id),
        blocked: carBlocked,
        load: async () => {
          view = await rideView(record.viewKey, record.model.sports ? null : record.model, record.model.id);
          await view.occupants.ready;
          return view;
        },
        show: (v) => {
          v.occupants.update(0, { driverSeated: false });
          v.setPaint(record.paint ?? parkedTint(record, PARKED_COLORS));
          restView(v, record.state);
          strays = strays.filter(st => st.record.id !== record.id);
          v.setVisible(true);
          strays.push({ record, view: v });
        },
      });
    } catch (error) { console.warn('Car unavailable', error); if (!inCar(record.id)) view?.setVisible(false); return false; }
  }
  /** A view drawn at rest: the car on its springs where it stands, the door shut. */
  function restView(view, state) {
    view.update(state, restingSuspension(wheelSupports(state, tireHeight)), 0, false, 0);
  }
  /** True while the player is in the car of that record id, or walks to its door. */
  function inCar(id) {
    return riding?.record.id === id || staged?.record.id === id;
  }
  /** A car set down earlier leaves the street (its view hidden). False when it is not standing there (the player drives it). */
  function pickUpCar(id) {
    const st = strays.find(s => s.record.id === id);
    if (!st) return false;
    strays = strays.filter(s => s !== st);
    st.view.setVisible(false);
    return true;
  }
  /** True where a car of `model` at `state` would stand in a wall or in something solid (a vehicle, a post): no room to set it down. */
  function carBlocked(model, state) {
    const things = nearbyObjects(state).filter(o => !o.person);
    // (the player is not in that list: on foot, or in a car that is not the taxi)
    if (walking.player) things.push({ x: walking.player.x, z: walking.player.z, r: 0.6 });
    if (riding && !riding.tram) things.push(...vehicleCircles({ model: riding.record.model, state: car }));
    // (and the taxi: parked, or the car the player drives when not riding another)
    const taxi = taxiPark?.car ?? (riding ? null : car);
    if (taxi) things.push(...carCircles(taxi));
    return vehicleCircles({ model, state }).some(c =>
      circleBlockedBand(world, c.x, c.z, c.r + 0.12, state.y + 0.3, state.y + 1.5) ||
      things.some(o => Math.hypot(o.x - c.x, o.z - c.z) < c.r + o.r));
  }
  /** The player's place on a streetcar: the car's own pose, as the vehicle `car` follows. */
  function tramCar(id, from, system = riding?.tram?.system) {
    const p = (system === 'cable' ? cablecars : streetcars).pose(id);
    if (!p) return from;
    return { ...from, x: p.x, z: p.z, y: p.y, heading: p.heading, pitch: p.pitch, roll: 0, speed: p.v, lateral: 0, yawRate: 0, steer: 0, grounded: true };
  }
  function boardTram(b, system = 'street') {
    if (riding || rideLoading) return;
    taxiPark = { car, springs: rendered.suspension ?? suspension };
    const view = createTramView(b.id, system);
    const kind = system === 'cable' ? 'cablecar' : 'streetcar';
    // On a cable car the player first rides the running board; W takes the grip (gripman).
    riding = { record: { id: kind + ':' + b.id, model: { id: kind } }, view, tram: { id: b.id, setting: Math.max(0, b.speed), system, gripman: false, grip: false, brake: false, side: b.side ?? 1 } };
    car = tramCar(b.id, car, system);
    suspension = restingSuspension(wheelSupports(car, tireHeight));
    previousCar = car;
    previousSprings = suspension;
    bodyFilter.reset(); touchdown.clear();
    engine = undefined;
    Object.assign(chase.rig, view.ride.chase);
    // A cable car rider sees from the running board; C switches to the chase view.
    cameraMode = system === 'cable' ? 'bonnet' : 'chase';
    if (mode === 'tour') chooseMode('driver');
    walking.enter();
    syncWalkingControls();
  }
  /** Off the streetcar under 2 m/s: onto a clear spot beside one of its doors. */
  function leaveTram() {
    const rail = riding.tram.system === 'cable' ? cablecars : streetcars;
    const p = rail.pose(riding.tram.id);
    if (!p || Math.abs(p.v) >= TAKE_SPEED) return;
    // A cable car may be far up a hill from the parked taxi: test the spot from the car itself.
    const taxi = riding.tram.system === 'cable' ? { ...taxiPark.car, x: p.x, z: p.z, y: p.y, heading: p.heading, speed: 0, lateral: 0 } : taxiPark.car, hw = rail.halfWidth + 0.5;
    let spot = null;
    for (const side of [1, -1]) for (const a of [0, 3.2, -3.2, 5.6, -5.6]) {
      if (spot) break;
      const x = p.x + p.tx * a - p.tz * side * hw, z = p.z + p.tz * a + p.tx * side * hw;
      spot = walking.standAt(taxi, x, z, p.heading + side * Math.PI / 2);
    }
    if (!spot) { tramRefused = performance.now() + 2400; lastHud = -1; return; }
    parkRide();
    walking.begin(spot);
    syncWalkingControls();
  }
  let inHands = null; // (what the player holds, as the door's button was named last)
  /** The menu's door button and the key, or the controller's button, that does the same. */
  function nameDoor() { $('walk').textContent = walking.player ? withKey('Get back in', 'F') : withName('Get out', riding ? 'E' : 'F', 'Y'); }
  function syncWalkingControls(clearKeys = true, keepCamera = false) {
    const outside = Boolean(walking.player);
    nameDoor();
    $('ride').disabled = outside || Boolean(riding);
    // The speedometer shows in every vehicle (taxi or sports car) and hides on foot.
    $('meter').hidden = outside;
    $('jump').hidden = !outside;
    // (no grab step on foot any more: Space jumps on; item 9 of 2026-11-29)
    $('grab').hidden = true;
    // On foot the left stick walks as well as turns (touch-driving.mjs walkInput) and the right one is away.
    driveStick.parentElement.hidden = outside;
    steering.parentElement.title = outside ? 'Push up to walk, down to step back, left or right to turn' : 'Drag left or right to steer';
    steering.parentElement.querySelector('.stick-legend').textContent = outside ? 'Walk' : 'Steer';
    steering.setAttribute('aria-label', outside ? 'Walk and turn' : 'Steering');
    for (const key of ['drift', 'horn']) document.querySelector('#touch [data-key="' + key + '"]').hidden = outside;
    const boost = document.querySelector('#touch [data-key="shift"]');
    boost.textContent = outside ? 'Run' : 'Boost';
    boost.setAttribute('aria-label', boost.textContent);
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
  // The walk to an empty sports car's door ends this far from the stance (m), at up to this pace
  // (m/s) and within this angle of the stance's heading (rad): the door motion's first part takes
  // the body the rest of the way. The walk keeps at least this throttle.
  const RIDE_ARRIVE = .55, RIDE_STEP = .9, RIDE_FACING = 1.7, RIDE_PACE = .8;
  const taxiOrCar = () => car;
  const forcedDoor = params.get('driverDoor');
  // Out of a car that moves (waterfront/bail): the driver steps or dives out, and the car (`empty`) rolls on by itself.
  // `empty.race`: in a race the driver is put back in the seat by the race's own reset; `empty.bike`: thrown off the bike, the rider is put back on it (bail.mjs putBack). `flown`: how long the car is in the air (s).
  let empty = null, jogOut = 0, bodyAsked = false, flown = 0, outAsked = null;
  // (a loose body also stops short of those a walker passes through: riders at a stop, kite fliers)
  const bodiesNear = walking.space.circles;
  walking.space.circles = (at) => [...bodiesNear(at), ...nearbyObjects(at, true).filter((o) => o.person), ...(promenade?.state.people ?? []).concat(guests).filter((p) => Math.abs(p.x - at.x) < 7 && Math.abs(p.z - at.z) < 7 && Math.abs((p.y ?? at.y) - at.y) < 3 && notRobot(p)).map((p) => ({ x: p.x, z: p.z, r: .32, person: true }))];
  const bail = createBail({ walking, ground, tires: tireHeight, level: highwayLevel, audio: () => streetAudio });
  const vehicleSize = () => ({ halfWidth: (riding?.view.family && riding.record.model.dimensions?.halfWidth) || CAR.halfWidth, roof: (riding && riding.record.model.dimensions?.bodyHeight) || CAR.bodyHeight,
    open: riding ? !riding.view.family : cab.open, sill: (riding?.view ?? cab).driverDoor.sill?.(), shut: !(riding?.view ?? cab).driverDoor.sill?.() });
  /** The driver leaves the car as it moves. False: it stands (the door), or it is not that kind of vehicle. */
  function jumpOut() {
    const inRace = race.racing() || Boolean(multiplayer?.racing());
    if (outing || riding?.tram || suspension.tumble || wrecks.wrecked() || waterCrash.info().phase !== 'driving' || (race.locked() || inRace) && !(inRace && flown >= bail.BAIL.air)) return false;
    return comeOut(bail.leave(car, vehicleSize(), flown), inRace);
  }
  /** Thrown out by this tick's crash (bail.mjs thrownOut); `before`: the car just before it. */
  function throwOut(before) {
    const inRace = race.racing() || Boolean(multiplayer?.racing());
    // (nobody falls from a mission's own road: under the heist's bridge there is only the Bay)
    if (outing || mode !== 'driver' || walking.player || !walking.ready || riding?.tram || doorBusy() || race.locked() && !inRace) return;
    // (off the bike: it lies there as a bike, and the rider is put back on it, bail.mjs putBack)
    const bike = trainer.onBike();
    if (comeOut(bail.thrown(before, vehicleSize()), inRace) && empty) { empty.thrown = true; empty.bike = bike; }
  }
  const OUT_WAIT = 180;
  function comeOut(left, inRace) {
    if (!left) return false;
    // (in the first seconds of a visit the walking body may still load: the driver stays at the wheel until it is here, OUT_WAIT ticks at most)
    if (!walking.ready && simTick < (outAsked ??= simTick) + OUT_WAIT) { walking.preload(); return true; }
    outAsked = null;
    if (mode === 'tour') chooseMode('driver');
    cancelDriverDoor();
    eyeLevel = false;
    empty = { t: 0, still: 0, pull: simTick % 2 ? 1 : -1, race: inRace };
    // The camera goes on from the car to the driver: no cut. (Out of a wreck it stays with the car: view().)
    footChase(car, 1, true, suspension.offset, cameraInput.sample(0, currentPad()));
    walking.begin(left.foot);
    if (left.rider) walking.mount(left.rider);
    jogOut = left.rider ? 0 : bail.BAIL.jog;
    menu(false);
    syncWalkingControls(false, true);
    return true;
  }
  /** The empty car has come to rest (or is left where it is): a parked car like any other. */
  function parkEmpty() {
    if (!empty) return;
    empty = null;
    car = { ...car, speed: 0, lateral: 0, yawRate: 0 };
    previousCar = car;
    if (riding) parkRide();
  }
  /** After the empty car's step: at rest it is parked; on its roof it is set on its wheels; in the bay it comes back on a street. */
  function stepEmpty() {
    const p = walking.player;
    if (putBack(empty)) {
      empty.t += DT;
      if (walking.riding && empty.t < bail.BAIL.back && !crashReset(suspension) && !waterEntry(car, DT, levelAt)) return false;
      recover();
      if (empty) { empty = null; walking.enter(); syncWalkingControls(false); } // (no reset to be had: into the seat where the car stands)
      return true;
    }
    // Thrown out of a wreck: once the driver has tumbled, he is back at the wheel of the whole car, and it blinks.
    if (empty.thrown && wrecks.wrecked()) {
      empty.t += DT;
      if (!wrecks.due() || walking.riding && empty.t < bail.BAIL.back) return false;
      recover();
      wrecks.repair((riding ? riding.view : cab).body);
      if (empty) { empty = null; walking.enter(); syncWalkingControls(false); }
      return true;
    }
    if (waterEntry(car, DT, levelAt) || crashReset(suspension)) {
      const wet = !suspension.tumble, at = (wet && recoveryPose(car, roads, world, ground, nearbyObjects)) || { x: car.x, z: car.z, heading: car.heading, y: highwayLevel(car.x, car.z, car.y, ground(car.x, car.z)) };
      if (wet) streetAudio?.waterBurst();
      car = makeCar(at.x, at.z, at.heading, at.y);
      suspension = restingSuspension(wheelSupports(car, tireHeight));
      previousSprings = suspension;
      bodyFilter.reset();
      parkEmpty();
    } else if (rollOn(empty, car, !suspension.tumble, Math.hypot(p.x - car.x, p.z - car.z), DT)) parkEmpty();
  }
  function cancelDriverDoor() {
    empty = null;
    doorWalk = null;
    unstageRide();
    takeover.cancel();
    if (riding?.view.driverDoor.active) riding.view.driverDoor.cancel(car.steer);
    if (cab.driverDoor.active) cab.driverDoor.cancel(car.steer);
  }
  function endDriverDoor() {
    const driverDoor = activeDoor();
    if (driverDoor.kind === 'exit') {
      walking.begin(doorPlan.end);
      driverDoor.finish(walking.handoff);
      // A sports car is a parked car again (its door is shut); the taxi's springs settle on.
      if (riding) parkRide(); else doorSettle = 72;
      syncWalkingControls(false, true);
    } else {
      driverDoor.finish(null, car.steer);
      // An occupied car's driver is out by now: getting up and the run play on at normal speed.
      takeover.release();
      // The driving camera starts where the door sequence left the view (a long first step
      // settles it at once on the car and on the player's own orbit): no cut.
      chase(car, 1, true, suspension.offset, cameraInput.sample(0, currentPad()));
    }
  }
  function toggleWalking() {
    if (mode === 'intro' || walking.riding) return;
    if (race.locked() && !walking.player && !race.canLeave(car)) { race.refuse(); return; }
    // Mid-sequence the player has control again in under three seconds; a second press
    // during the walk to the door calls it off.
    if (doorBusy() || rideLoading) return;
    if (riding && !walking.player) { leaveRide(); return; }
    if (doorWalk) { doorWalk = null; unstageRide(); return; }
    if (walking.player) {
      if (empty && walking.canEnter(car)) {
        // Back into the car while it still rolls: a hop in, at a walking pace only.
        if (Math.hypot(car.speed, car.lateral) > ROLL.board) return;
        empty = null;
        walking.enter();
        syncWalkingControls();
        return;
      }
      if (!walking.canEnter(car)) {
        const v = nearbyRide();
        if (v) approachRide(v);
        return;
      }
      const plan = cab.driverDoor.plan('enter', car, walking, {from:walking.player, prefer:forcedDoor});
      if (plan) { doorWalk = {plan, at:0, time:0}; keys.clear(); touch.clear(); return; }
      walking.enter();
    } else {
      if (promenade?.holdCab() || door.fraction > 0) return;
      letRiderOut(); // (the player leaves the car: so does the rider)
      if (jumpOut()) return;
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
    // (a staged sports car has its own place and its own door module)
    const ride = walk.ride ?? null, car = ride ? ride.car : taxiOrCar(), driverDoor = ride ? ride.view.driverDoor : cab.driverDoor;
    const taken = foot('w','a','s','d','arrowup','arrowdown','arrowleft','arrowright') || Math.hypot(pad?.axes[0] ?? 0, pad?.axes[1] ?? 0) > .3 || touch.active;
    walk.time += DT;
    if (taken || !walking.canEnter(car)) { doorWalk = null; unstageRide(); return; }
    // The stance cannot be reached in time (something is in the way): get in as before.
    if (walk.time > DRIVER_DOOR.approachLimit) {
      doorWalk = null;
      if (ride?.record.occupied) unstageRide(); else if (ride) instantRide(); else { walking.enter(); syncWalkingControls(); }
      return;
    }
    const last = walk.at === walk.plan.path.length - 1;
    const target = worldXZ(car, ...walk.plan.path[walk.at]);
    // The motion starts from the very point the walker stops on, so a loose arrival is exact
    // enough, as long as that point is outside the door's sweep.
    // (to an occupied car the player goes at a quick pace: the driver must not have time to lock the door)
    // An empty sports car: a quick pace too, and the door motion starts on the last step of the
    // walk (it begins at the point and the pace the walker has, outside the door's sweep).
    const brisk = Boolean(ride) && !ride.record.occupied;
    const go = walkToward(player, target.x, target.z, {last, dt:DT, pace:ride ? 1 : .65, reach:driverDoor.outsideSweep(walk.plan, car, player) ? (brisk ? RIDE_ARRIVE : DRIVER_DOOR.arrive) : .08});
    if (go.arrived && !last) { walk.at++; return; }
    // (brisk: the pace holds to the last step instead of easing off over the last metre)
    if (!go.arrived) { walking.step({steer:go.steer, throttle:brisk && go.throttle > 0 ? Math.max(go.throttle, RIDE_PACE) : go.throttle, brake:0, actions:0}, car, 1); return; }
    const turn = turnToward(player, walk.plan.end.heading, DT);
    if (Math.abs(turn.err) > (brisk ? RIDE_FACING : DRIVER_DOOR.facing) || Math.abs(player.speed) > (brisk ? RIDE_STEP : .5)) {
      walking.step({steer:turn.steer, throttle:0, brake:0, actions:0}, car, 1);
      return;
    }
    doorWalk = null;
    if (ride) { beginRide(ride, walk.plan, player); return; }
    if (!cab.driverDoor.start('enter', walk.plan, {car, foot:player, handoff:walking.handoff})) { walking.enter(); syncWalkingControls(); return; }
    doorPlan = walk.plan;
    walking.enter();
    syncWalkingControls(true, true);
  }
  await pause();
  $('walk').onclick = useKey;
  $('touch-interact').onclick = () => { if (actPrompt.action) useKey(); };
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
    highway?.setWeather(weather);
    trails.setWeather(weather);
    bikeShare?.setWeather(weather);
    marinaHouses?.setWeather(weather);
    marinaRestaurants?.setWeather(weather);
    haightStreet?.setWeather(weather);
    chinatownStreet?.setWeather(weather);
    pradoFrontages?.setWeather(weather);
    for (const halls of [crissyBuildings, pier70, japanCenter]) halls?.setWeather(weather);
    street.setWeather(lamps);
    harbor?.setWeather(weather);
    wharf?.setWeather(weather);
    harborGrade.setWeather(pavement);
    patio?.setWeather(lamps, weather);
    curbs.setWet(WEATHER_CHOICES[weather].roadFilm);
    trailLife.setWeather(WEATHER_CHOICES[weather].roadFilm);
    marinaLandmarks?.setWeather(lamps, weather);
    frontages?.setWeather(pavement);
    southWaterfront.setWeather(lamps);
    for (const works of [publicArt, herbCaenArt]) works?.setWeather(lamps);
    streetcars.setWeather(lamps);
    cablecars.setWeather(lamps);
    weatherPicker.value = weather;
    weatherPicker.disabled = false;
  }
  function chooseWeather(id) {
    if (!Object.hasOwn(WEATHER_CHOICES, id) || weather === id) return;
    weather = id;
    const url = new URL(location.href);
    url.searchParams.set('weather', weather);
    history.replaceState(history.state, '', url);
    runRecord.weatherChanged(weather);
    applyWeather();
  }
  // Robot night borrows the night: no address, no record. He gets his own sky back, unless he has chosen another meanwhile.
  let ownSky = null;
  function nightSky(on) {
    if (on) { if (weather !== 'night') { ownSky = weather; weather = 'night'; applyWeather(); } }
    else { if (ownSky && weather === 'night') { weather = ownSky; applyWeather(); } ownSky = null; }
  }
  function cycleWeather() {
    chooseWeather(weatherIds[(weatherIds.indexOf(weather) + 1) % weatherIds.length]);
  }
  // (2026-12-24) The menu makes the sound context and the engine's loops ahead, one step a frame, once the city stands:
  // together they were 190 ms of the click on Drive. ?earlySound=0: in the click, as before. Not on phones.
  let soundSteps = params.get('earlySound') === '0' || pageQuality.handheld ? null : (function* () {
    const context = earlySound();
    yield;
    yield* carSoundSteps(context, powertrainFor(riding, undefined, ownCar));
  })();
  const readyPeople = params.get('readyPeople') !== '0' && !pageQuality.handheld; // (promenade/view.js rehearse)
  function readySound() {
    try { if (soundSteps?.next().done) soundSteps = null; } catch { soundSteps = null; /* the click tries again */ }
  }
  function sound() {
    soundSteps = null;
    try {
      ({ audioContext, bus, radio, voiceBudget } = gridAudio(Boolean(openingStart), () => muted));
      if (carSound) return;
      voiceBudget.setOnFoot(Boolean(walking.player));
      carSound = createCarSound(audioContext, bus, { radioAudible: radio.audible });
      streetAudio = createStreetAudio(audioContext, bus, () => !muted, voiceBudget);
      nosSound = createNosSound({ ctx: audioContext, bus, audible: () => !muted, onBang: (size) => radio.dip(.55 * size) });
      cableAudio = createCableAudio(audioContext, bus);
      import('./trainer/bike-sound.js').then(({ createBikeSound }) => { bikeSound = createBikeSound(audioContext, bus); }).catch(() => {});
    } catch {
      /* Keyboard driving remains available on devices without a sound context. */
    }
  }
  /** How loud the whole game is now (mix.mjs). */
  function setLevel() { if (bus) bus.gain.setTargetAtTime(busLevel({ muted, air: mode === 'flight', hidden: document.hidden }), audioContext.currentTime, .05); }
  function changeMute() {
    muted = !muted;
    if (muted) { radio?.cancelBreak(); streetAudio?.silenceSpeech(); }
    setLevel();
    $('mute').textContent = withKey(muted ? 'Sound off' : 'Sound on', '0');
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
    if (open) {
      touch.clear();
      updateStreetView();
      fillControlGuide($('pause-keys'), Boolean(tuneNow()), gunControls);
    }
    const was = !$('options').hidden;
    $('options').hidden = !open;
    $('menu').setAttribute('aria-expanded', String(open));
    if (open && !was) menuItems($('options'))[0]?.focus({ preventScroll: true });
    if (!open && mode !== 'intro') $('world').focus({ preventScroll: true });
  }
  // Gamepad in the menu: Start opens or closes it, the d-pad moves, A chooses, B closes,
  // left and right change a list. Buttons pressed for the menu act in the game only after release.
  const menuPadHeld = new Map();
  let menuPadLatched = false;
  let menuLayers = null; made.layers = (it) => { menuLayers = it; }; // (the menu's tabs and Quit: menu-layers/index.js, attached once the leaderboard client is in hand)
  function menuPad(pad) {
    rightStick.here(Boolean(pad)); // (its setting is in this menu)
    if (!pad) return false;
    const edge = (i) => { const p = !!pad.buttons[i]?.pressed, was = menuPadHeld.get(i); menuPadHeld.set(i, p); return p && !was; };
    const start = edge(9), up = edge(12), down = edge(13), left = edge(14), right = edge(15), a = edge(0), b = edge(1), x = edge(PAD.x), y = edge(PAD.y);
    const open = !$('options').hidden;
    if (start && mode !== 'intro' && mode !== 'flight') { menu(!open); menuPadLatched = true; return true; }
    if (open) {
      menuPadLatched = true;
      // (LB and RB change tab, X quits, B leaves the quit step: issue 724)
      if (menuLayers?.pad({ lb: edge(PAD.lb), rb: edge(PAD.rb), x, a, b })) return true;
      const focused = document.activeElement;
      const inMenu = focused instanceof HTMLElement && $('options').contains(focused);
      if (up || down) stepMenuFocus($('options'), down ? 1 : -1);
      if ((left || right || a) && inMenu && focused instanceof HTMLSelectElement) {
        const n = focused.options.length;
        focused.selectedIndex = (focused.selectedIndex + (left ? n - 1 : 1)) % n;
        focused.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (a && inMenu) focused.click();
      if (b) menu(false);
      return true;
    }
    // (the city map covers the road: B closes it, and no button drives under it)
    // (its "Where to?" list: the d-pad moves and A asks for directions there, issue 716)
    if (globalThis.__fogPlayground?.mapOpen?.()) { if (b) globalThis.__fogPlayground.closeMap(); else globalThis.__fogPlayground.padMap?.({ up, down, a }); menuPadLatched = true; return true; }
    // (a card that has the focus reads the pad itself: the run's results, the shift's total, the day's sheet. cardTakes says which
    // buttons are the card's and not the car's)
    // (the list after a race, race-end/: the D-pad lights a row, A takes it at any speed, as a trainer rider rolls on; B drives on.
    // It holds the pad's A, B and D-pad while it is up: right after a race, where a boost or a drift means nothing. The other buttons are
    // the road's: who calls a rider, X, or opens the door, Y, drives on, and the list goes with that press, issue 891)
    if (mode === 'driver' && raceEnd.up()) {
      raceEnd.pad({ left, right, up, down, a, b: b || x || y });
      const its = cardTakes('race-end-choice', (i) => Boolean(pad.buttons[i]?.pressed));
      if (its || !(x || y)) { menuPadLatched = its; return its; }
    }
    const sheet = mode !== 'intro' && document.activeElement?.closest?.('.sticky-card, .daily-sheet');
    if (sheet) { menuPadLatched = true; return cardTakes(sheet.dataset.kind, (i) => Boolean(pad.buttons[i]?.pressed)); }
    // (what stands on the screen comes first: a mission, a challenge, a delivery, a race's result card or its list. A starts, but only from a
    // slow car, and B closes; the buttons stay latched, so that press does not boost or drift. X takes an offer in the street at any speed, and
    // held down ends what is on; with a gun out it is the gun's. Y is the other button of a mission's result, and else the door)
    if (a || b || x || y) {
      const driving = drivesOn(Math.hypot(car.speed, car.lateral), pad.buttons[PAD.rt]?.value ?? 0), press = { a, b, x: x && !gunplay?.armed, y, driving };
      if ((mode === 'driver' && [missions(), globalThis.__fogPlayground, globalThis.__fogLoops].some((part) => part?.padCard?.(press))) || (a || b || x) && race?.padCard({ a, b, driving, car })) { menuPadLatched = true; return true; }
    }
    // ("Next: ..." at the map names this button; with a gun out it puts the gun away; with a smart trainer it is easier, trainer/resistance.mjs)
    if (down && mode === 'driver' && !gunplay?.armed && !race?.listOpen() && !trainer.dpad() && missions()?.padNext?.()) { menuPadLatched = true; return true; }
    if (menuPadLatched && [0, 1, 2, 3, 9].some(i => pad.buttons[i]?.pressed)) return true;
    menuPadLatched = false;
    return false;
  }
  // (air-perf 4, air-perf/ready.js) A start pressed before the city round the cab is complete is kept: the
  // button says so, and the drive begins when the city is ready (or on a second press).
  const readyHold = readyHoldAllowed(params);
  const DRAWS_ON = new Set(['hand-over', QUIET]);
  const SETTLE_DRAW_MS = 250, MAKING_DRAW_MS = 100, settleDraws = params.get('settleDraw') !== '1';
  let lastSettleDraw = 0, photoFades = false; // (photoFades: a photo closed over a place, and no picture was drawn since)
  let restBy = 0; // (from the first frame until the rest of the city is begun: when it begins at the latest)
  let cityReady = false, stoodIn = null; // (stoodIn: the light in which the city round the player was complete)
  /** Does a start from the menu find the whole city? Once it stood complete in this light, what still comes is small: a person's body, a ship, the
   *  city behind it. For a tenth of the time after the city shows something of that kind is on its way, and no start waits for it. */
  const cityStood = () => cityReady || (stoodIn !== null && stoodIn === weather);
  // (2026-12-04) A start waits for what is near (?readyAll=1: for the whole city, as before): the full tiles within 450 m,
  // the far cells that stand in for the rest, and the files, maps and shaders of what is being drawn near by.
  const readyAll = params.get('readyAll') === '1';
  // (the tables of the cafes, rental bikes, benches and bins look for new sidewalks only every 15 or 60 frames: once more when nothing else is on its
  // way, so that none comes after the photo has gone. The benches last, they keep clear of the others)
  const streetBehind = () => [patio, bikeShare, furniture].filter((layer) => layer?.catchUp(camera.position)).length > 0;
  let streetLooked = false;
  const worldReady = createReadiness({ busy: () => {
    const building = !(readyAll ? city.settled() : (city.settledNear?.() ?? city.settled()) && goldenGatePark.stands(camera.position)) ? 'city' : (params.get('readyHold') === '1' ? startQueue.pendingNear(car) : startQueue.pendingHere(car)) ? 'districts' : null;
    nearCityBuilt(airPhase.built = building === null);
    const why = building ?? (readyAll ? airPerf?.busy?.() : (airPerf?.busyNear ?? airPerf?.busy)?.()) ?? null;
    if (why || !curtain.closed) streetLooked = false;
    else if (!streetLooked) { streetLooked = !streetBehind(); if (!streetLooked) return 'street'; }
    return why;
  } });
  const startHold = createStartHold({ ready: () => !readyHold || cityStood() });
  // Behind the picture, once the start's own view is complete, its light models give way to the full ones (governor.js busyFull):
  // since then, and how long at most. After the picture: until when the way of the first half minute goes first (first-stretch.mjs).
  const FULL_WAIT_MS = 1500;
  let fullSince = 0, aheadUntil = 0, wayMade = false; // (wayMade: all of it was ready behind the picture)
  let onlyChip = false; // (the picture stays for nothing but graphics programs that are still made)
  /** The way of the first half minute has its turn, until then at most. */
  function goAhead(until) { airPhase.ahead = true; aheadUntil = until; city.lookAlong?.(airPhase.way, camera); }
  /** Everything that is here by now: shapes, pictures, programs and files. (While it grows, the picture waits: menu-starts/curtain.mjs.) */
  const arrived = () => renderer.info.memory.geometries + renderer.info.memory.textures + (renderer.info.programs?.length ?? 0) + (airPerf?.programsDrawn?.() ?? 0) + (window.__loadGate?.done?.() ?? 0);
  // (the loading bar asks what the picture still waits for, and how much is here: load-time/progress.mjs)
  signalLeft(() => (!curtain.closed ? null : {
    files: window.__loadGate?.left?.() ?? 0, programs: airPerf?.programsLeft?.() ?? 0,
    done: { files: window.__loadGate?.done?.() ?? 0, programs: airPerf?.programsDrawn?.() ?? 0 }, whole: cityReady,
  }));
  // The picture in front of the game stays until what stands behind it is ready to be seen (menu-starts/curtain.mjs): at the
  // page's start, and when a race or a jump puts the player in another part of the city. The class `playing` waits for it
  // too: until then the work behind it has the menu's wide budgets. (?photoLimit=<seconds>: for a test on a slow computer)
  const photoLimit = 1000 * params.get('photoLimit') || 0;
  // (nobody has pressed yet: there is no hurry for the programs either. ?madeBy=<seconds>: scripts/qa/waterfront/program-list.mjs, on a slow
  // computer too, sees all that the first stretch draws)
  const askedAt = () => (isAsked() ? Math.max(pressedMs, 1000 * params.get('madeBy') - MADE_BY_MS) : performance.now());
  const curtain = createCurtain({ rule: { ...CURTAIN, mostMs: photoLimit || CURTAIN.mostMs, lastMs: Math.max(CURTAIN.lastMs, 1.5 * photoLimit) }, waited: isAsked });
  airPhase.emptied = curtain.emptied;
  const FAR_MOVE_M = 200;
  let afterCurtain = null; // (a start that only begins when the game shows: Ride along, the flight)
  function showGame() {
    curtain.drop();
    pictureStands(false);
    if (airPhase.way) goAhead(performance.now() + AHEAD_MS);
    document.body.classList.add('city-shown');
    document.body.classList.toggle('playing', mode !== 'intro');
    const begin = afterCurtain;
    afterCurtain = null;
    begin?.();
    cityStands();
  }
  /** `covered`: another picture stands in front of the game already (a jump on the map: playground/hop.js).
   *  `here`: the player stays where the start put them, so what is known about the place and its way still counts. */
  function closeCurtain({ covered = false, here = false } = {}) {
    if (!readyHold || (!covered && (curtain.closed || !document.body.classList.contains('city-shown') || !coverGame()))) return;
    curtain.close();
    pictureStands(true);
    if (!here) { airPhase.place++; stoodIn = null; }
    if (!here) airPhase.way = race.movesPlayer() ? race.wayAhead() : null; // (nobody knows where somebody goes who jumped there)
    // (no picture is drawn until the photo has faded in: what the player sees under it is the place they leave. style.css photo-in)
    airPhase.ahead = wayMade = false;
    airPhase.settling = photoFades = true;
    lastSettleDraw = performance.now() + 50;
    document.body.classList.remove('city-shown', 'playing');
  }
  /** The player sees the game: nothing of the picture is in front of it any more. A race counts from here on. */
  const gameSeen = () => !readyHold || (!curtain.closed && photoGone());
  window.__fcCurtain = { info: curtain.info };
  const startLabels = { driver: ['drive', 'Free drive'], tour: ['tour', 'Ride along'] };
  const menuSaysLoading = (choice) => saysLoading({ choice, ready: cityReady, shown: readyHold && document.body.classList.contains('city-shown') });
  function showStartHold(choice) {
    for (const [key, [id, label]] of Object.entries(startLabels)) $(id).textContent = key === choice ? 'Getting the city ready…' : label;
    $('load-status').hidden = !menuSaysLoading(choice);
    $('load-status').textContent = 'Loading nearby streets…' + (choice ? ' Press again to start now.' : '');
  }
  function chooseMode(next, startNow = false, waited = false) {
    if (mode === 'intro') earlyGrid?.ask(); // (whatever begins from the start menu: the player wants the game now)
    if (mode === 'intro' && !startNow && !startHold.ask(next)) { showStartHold(next); return; }
    if (mode === 'intro') { startHold.cancel(); showStartHold(null); }
    if (next === 'tour' && race.locked()) { race.refuse(); menu(false); return; }
    tourStall.reset();
    tourPlaced = false;
    const entering = mode === 'intro';
    if (entering) menuPadLatched = true; // (the A that chose is still held: it does not boost)
    // (a start after the menu's first picture, before the city behind it is complete: the loading photo stands in front until it is. It comes
    // before the race takes its grid, which counts at once when the player sees the game. Who presses twice "to start now" goes without it,
    // and so does a start that has `waited` its 25 s in the menu: air-perf/ready.js MAX_HOLD_MS.)
    if (entering && startNow && !waited && photoForStart({ ready: cityStood(), waits: worldReady.waitingFor })) closeCurtain({ here: true });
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
    if (next !== 'tour' && autopilot) { autopilot = null; autopilotEnded ??= 'taken'; }
    mode = next;
    $('intro').hidden = true;
    $('hud').hidden = false;
    document.body.classList.toggle('playing', !curtain.closed);
    $('ride').textContent = mode === 'tour' ? 'Take the wheel' : 'Ride along';
    if (entering) {
      chase(car, 0, true);
      if (atBaths && next === 'driver' && !riding) {
        if (cliffVisit) {
          const [x,,z]=CLIFF_VIEW.eye;
          walking.begin(makeFoot(x,sutroFloor(x,z),z,Math.atan2(CLIFF.x-x,z-CLIFF.z)));
        } else walking.begin(makeFoot(bathsX-11.5,bathsY,bathsZ+51,0));
        eyeLevel=true;
        syncWalkingControls(false);
      }
      sound();
      track('game_start', { mode: next === 'tour' ? 'ride_along' : 'drive', area: startPlace, picked: Boolean(pickedView ?? sight?.start) });
    }
    menu(false);
    lastHud = -1;
  }
  function changeLeg(next) {
    autopilot = null;
    tourStall.reset();
    passing.reset();
    navigation=next;
    rules=intersections.forRoute(next);
    ruleState={};
    waitingFor=null;
    pos=next.nearest(car.x, car.z);
    instruments.setRoute(next);
  }
  /** The rest of the city is in. A trip chosen before had no painted line at a far crossing (it stopped 9 m before the middle)
   * and knew no far stop sign: beyond the cab's sight it gets them, and a guided fare gets the time of the new signs. */
  function renewStops() {
    const known = rules;
    rules = renewRules(known, intersections.forRoute(navigation), pos.s);
    fare = creditNewStops(fare, known, rules, pos.s);
  }
  /** cover false: the place shows at once (an online race's grid: its room gives the signal, it cannot wait for one page).
   * `rescue`: the game moves on its own driver's cab, which stood still behind something: "Drive me there" goes on, and a menu that is open stays open.
   */
  function recoverCab(safePose, { rescue = false, cover = true, keepDriving = false } = {}) {
    const p = safePose ?? recoveryPose(car, roads, world, (x, z) => highwayLevel(x, z, car.y, ground(x, z)), nearbyObjects);
    if (!p) { menu(false); return false; }
    const moved = Math.hypot(p.x - car.x, p.z - car.z);
    if (moved > FAR_MOVE_M) { if (cover) closeCurtain(); worldReady.reset(); }
    if (autopilot && !rescue) chooseMode('driver');
    cancelDriverDoor();
    if (walking.player) { walking.enter(); syncWalkingControls(); }
    tourStall.reset();
    passing.reset();
    // (at rest on its springs: it neither drops nor rolls into place when it shows. An outing has a road of its own: on the ground of
    // the city under it the car would fall off the Golden Gate Bridge into the sea, heist/deck.mjs)
    const put = makeCar(p.x,p.z,p.heading,p.y), road = outing?.deck?.(put), under = road ? levelRoad : tireHeight;
    ({ car, suspension } = restingCar({ world: road?.world ?? world, car: put, suspension: restingSuspension(wheelSupports(put,under)), tireHeight: under, rideSurface: road?.rideSurface, dt: DT }));
    // (put down where it stood, as on the grid at the press on Start race: the curbs round it are there already)
    if (moved > 1) curbs.stream.reset(car); else curbs.stream.prime(car);
    pos = navigation.nearest(car.x, car.z);
    bodyFilter.reset(); touchdown.clear();
    previousCar = car;
    previousSprings = suspension;
    trails.reset();
    lastContact = null;
    tireSound = wheelSpray = 0;
    engine = undefined;
    ruleState = {};
    waitingFor = null;
    if (keepDriving) {
      // Starting or retrying a time trial keeps a held pedal or stick until its own release.
      for (const key of keys) if (!controls.has(key)) keys.delete(key);
    } else {
      keys.clear();
      touch.clear();
    }
    keySteer = 0;
    keyPedal = 0;
    cameraInput.clear();
    chase(car,0,true);
    if (!rescue) menu(false);
    lastHud = -1;
    return true;
  }
  function reset(s, targetRoute=route) {
    cancelDriverDoor();
    if (riding) parkRide();
    waterCrash.reset();
    if (walking.player) { walking.enter(); syncWalkingControls(); }
    changeLeg(targetRoute);
    bodyFilter.reset(); touchdown.clear();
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
    tireSound = wheelSpray = 0;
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
    $('fare').textContent = 'Start a fare';
    menu(false);
    lastHud = -1;
  }
  let store;
  try { store=localStorage; } catch { store=null; }
  await pause();
  const meter=createTaximeter(store);
  await rest(); // (without a turn for the graphics programs: the race's function begins with one)
  (() => { // (`race` is set in a function of its own, as in `made`. Its lines are not set in: that keeps the change small)
  // Race Dax (waterfront/race): honk for an offer, honk again to race him to Marina Green.
  programsTurn();
  race = createRace({ openingAt, seen: gameSeen, trainer: () => trainer.connected(), courseReady: c => !world.startArea || routeInStartArea(c.route, c.start, c.closed ? c.start + c.lapLength : c.finish), scene, vehicleSurface, route: northRoute, ground, puddleAt: tirePuddleAt, $, meter, traffic, takeover, audio: () => streetAudio, world, crosswalks: markings.junctions, chase, camera,
    spectators: { segments: awayStart ? routeCurbsOf(openingStart.route, roads, world).segments : northSegments, floor: footSupportHeight, low },
    body: { obstacles: (p) => [...nearbyObjects(p), ...beachCarBarrier(p)], feel: (c, s) => surface.sample(c, s, curbs.contact), tireHeight, surface: (x, z) => surface.kind(x, z),
      // (Dax calls the player's car a cab only when it is one: race/voice.mjs lineFits)
      cab: () => !ownRide,
      // (the taxi the player left parked: Dax takes it when the player takes his car, and drives it)
      taxi: { get: () => taxiPark?.car ?? null, set: (c, springs) => { if (taxiPark) { taxiPark.car = c; if (springs) taxiPark.springs = springs; } }, view: cab },
      // (a race holds the streetcars and cable cars short of its course; null lets them go on)
      rails: (held) => { streetcars.setHold?.(held); wharfCars.setHold(held); cablecars.setHold?.(held); },
      // (the sculptures on a course are away for its race; null puts them back)
      art: (on) => publicArt.setAside(on),
      // (the opening race keeps kerb-parked cars off its street; [] lets them back)
      kerbCars: clearKerbCars },
    springs: c => restingSuspension(wheelSupports(c, tireHeight)),
    createView: () => loadCab(true, 'riptide-spider').then(view => {
      view.setReflection(env); view.setWeather(WEATHER_CHOICES[weather].lamps, weather, { instant: true }); return view; }),
    // (the field and the courses, race/field-game.js: the rivals' cars, the road graph, back to the north route after)
    roads, rivalView: (m) => (typeof m === 'string' ? loadCab(m !== 'taxi-sedan', m === 'taxi-sedan' ? null : m) : createFamilyRideView(scene, m, vehicleSurface)).then(view => {
      view.setReflection(env); view.setWeather(WEATHER_CHOICES[weather].lamps, weather, { instant: true }); return view; }),
    onEnd() { if (navigation !== northRoute) changeLeg(northRoute); },
    onGrid(p, course = northRoute) {
      if (navigation !== course) changeLeg(course);
      recoverCab(p);
    } });
  })();
  await pause();
  startProgress({ race, meter, cab, scene, audio: () => streetAudio, car: () => car, vehicle: () => riding?.record.model.id ?? ownCar, ground, params,
    // (a won car by the taxi: set down as a stray; the taxi is where the player left it while the player drives another car)
    taxi: () => taxiPark?.car ?? car, setDown: setDownCar, pickUp: pickUpCar, carBlocked, inCar, enter: async v => { await enterRide(v, true); return inCar(v.id); } }); // waterfront/progress: shop, garage, rival stories
  // Hosted pages use the configured leaderboard; loopback is opt-in.
  await pause();
  made.ghosts(attachGhosts({ scene, race }));
  // (owner, 2026-12-23: rocket launchers on the player's car, real physics for the cars they blow up)
  made.rockets(createRockets({ race, scene, ground, world, small: Boolean(pageQuality.handheld), camera, renderer, enabled: params.get('rockets') !== '0', everywhere: params.get('rockets') === 'all',
    player: () => (walking.player || riding?.tram ? null : { car }), seed: 1,
    people: peopleBy, storage: store,
    // (a blast near the player's car shakes the view, issue 713)
    jolt: (a) => { chase.jolt = Math.max(chase.jolt ?? 0, a); },
    sound: () => (audioContext ? { ctx: audioContext, bus, audible: () => !muted } : null) }));
  await pause();
  let robotSpot = null;
  if (crowdRobots && promenade) made.gunplay(createGunplay({ scene, camera, renderer, canvas: renderer.domElement, hud: $('hud'), settings: $('mute').parentElement, crowd: crowdRobots, storage: store, stick: rightStick,
    // (not in a race, its grid or its countdown, on a streetcar, in the water, while the menu's own runs hold the car, or in a mission
    // that is not played with them)
    allowed: () => mode === 'driver' && !race.locked() && !race.racing() && !multiplayer?.racing() && !riding?.tram && waterCrash.info().phase === 'driving' && !document.body.classList.contains('pg-live') && missions()?.guns?.() !== false,
    playing: () => !pageUp() && !document.hidden, busy: () => doorBusy() || Boolean(doorWalk) || Boolean(staged) || rideLoading,
    // (a mission, a tumble out of the car and the investor mixer have their own hands: no gun hangs there)
    carry: () => !walking.riding && !document.body.classList.contains('mission-live') && !document.body.classList.contains('mixer-held'),
    resetAsked: () => resetHint.shown,
    // (Robot night does not come in a mission, at the mixer or with a rider; a mission that begins ends it)
    mission: () => document.body.classList.contains('mission-live'), waits: () => document.body.classList.contains('mission-live') || document.body.classList.contains('mixer-held') || Boolean(fareTarget(fare)) || lettingRiderOut(),
    onAir: (on) => { if (on) radio?.cancelBreak?.(true); radio?.duck?.(on); carSound?.duck?.(on); },
    nightSky, wallet: meter, map: () => globalThis.__fogPlayground ?? null,
    // (the robots have won: beside his car, or where the nearest street has room)
    comeBack(places) {
      let at = null;
      for (const p of places) if ((at = walking.standAt(car, p.x, p.z, p.heading))) break;
      for (let i = 0; !at && i < 12; i++) { const p = robotSpot(car, Math.random); at = p && walking.standAt(car, p.x, p.z, car.heading); }
      if (!at) return;
      walking.begin(at); syncWalkingControls();
    },
    rayGun: () => new GLTFLoader().loadAsync(CITY_ASSET_ROOT + 'models/robot-uprising/raygun.glb'),
    walker: () => walking.player, shown: () => walking.shown ?? walking.player, car: () => car, carHalf: { hl: CAR.halfLength, hw: CAR.halfWidth }, eyeLevel: () => eyeLevel,
    people: () => promenade.state.people.concat(guests.filter((p) => !transitPeople.includes(p) && !trailLife.fliers.includes(p))),
    // (whoever a shot can meet: the crowd, the people at the stops, the visitors of the green, the run club and the groups in the parks)
    strollers: (at, reach) => promenade.state.people.concat(guests, runClub.people?.() ?? [], window.__parkLife?.membersNear?.(at.x, at.z, reach) ?? []),
    ground: robotGround, sees: (a, b) => { const y = Math.min(a.y, b.y); return !segmentBlocked(world, a.x, a.z, b.x, b.z, { bottom: y, top: y + .3 }); },
    spot: robotSpot = createStreetSpots({ edges: roads.edges, ground: robotGround, solid: (x, z, y) => circleBlockedBand(footWorld, x, z, .6, y + .3, y + 1.7) || circleBlocked(world, x, z, .6) || groundWater(world, x, z), cars: (at) => [...parked.nearby(at), ...city.streetLife.nearby(at, {}), ...strayNearby(at)] }),
    solid: (x, z, y) => circleBlockedBand(footWorld, x, z, .3, y + .35, y + 1.7) || (groundWater(world, x, z) && footSupportHeight(x, z, y) == null),
    wallAt: (x, y, z) => circleBlockedBand(footWorld, x, z, .2, y - .2, y + .2),
    things: (p) => { const at = { x: p.x, z: p.z }; return [...parked.nearby(at), ...traffic.nearby(at), ...strayNearby(at), ...city.streetLife.nearby(at, {}), ...(walking.player ? carCircles(car) : [])]; },
    footRoot: () => walking.root(), driverRoot: () => (riding?.view ?? cab).occupants.driverBody?.()?.root ?? null, warmGroups: () => promenade.bodyGroups(),
    rumble: () => { if (gamepadDriving || currentPad()) currentPad()?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 160, strongMagnitude: .8, weakMagnitude: .4 })?.catch?.(() => {}); },
    sound: () => (audioContext ? { ctx: audioContext, bus, audible: () => !muted } : null) }));
  await pause();
  const profile = attachProfile({ race, ghosts }); // (its board client also takes the Presidio run's loop time: sticky/presidio-run.mjs)
  made.layers(attachMenuLayers({ $, trainer, board: profile?.client ?? null }));
  /** Why no race can start now, or null. */
  const streetBlocked = () => fareTarget(fare) || lettingRiderOut() ? 'fare'
    : walking.player || doorWalk || doorBusy() || staged || rideLoading ? 'foot'
      : mode !== 'driver' || riding?.tram ? 'mode' : waterCrash.info().phase !== 'driving' ? 'busy' : null;
  const raceBlocked = () => (multiplayer?.racing() || missions()?.live?.() ? 'busy' : streetBlocked()); // (a mission is on: Dax waits, waterfront/missions/)
  // (the player's own start of a race: a fare does not block it, the rider gets out: stepRiderOut. A honk still minds the fare.)
  const raceStartBlocked = () => { const why = raceBlocked(); return why === 'fare' && !walking.player && mode === 'driver' && !riding?.tram ? null : why; };
  // Live multiplayer (waterfront/multiplayer): other drivers' cars and races against them, on a page that names a room server.
  whenAsked(() => startMultiplayer({ scene, $, ground, roads, northRoute, traffic, takeover, courses: race.courses(), springs: c => restingSuspension(wheelSupports(c, tireHeight)),
    async createView(id) {
      const model = streetModel(id);
      const sport = Object.hasOwn(SPORTS_RIDES, id) ? id : null;
      const view = model ? await createFamilyRideView(scene, model, vehicleSurface)
        : await loadCab(id !== 'taxi-sedan' && (openTop || Boolean(sport)), sport);
      view.setReflection?.(env);
      view.setWeather?.(WEATHER_CHOICES[weather].lamps, weather, { instant: true });
      return view;
    },
    place(p, course) { if (navigation !== course) changeLeg(course); return recoverCab(p, { cover: false }) !== false; },
    release() { if (navigation !== northRoute) changeLeg(northRoute); },
    travel(point) {
      const pose = recoveryPose(point, roads, world, ground, nearbyObjects);
      let there = false;
      if (pose) keepDrivingKeys(keys, controls, () => { there = recoverCab(pose) !== false; });
      return there;
    },
    blocked: () => (race.active() ? 'race' : streetBlocked()), engaged: () => Boolean(outing || missions()?.live?.() || gunplay?.night || document.body.classList.contains('pg-live')), cityReady: () => cityReady, vehicle: () => riding?.record?.model?.id ?? (openTop ? ownCar : 'taxi-sedan'),
  }).then((m) => { multiplayer = m; }).catch((error) => console.warn('Multiplayer unavailable', error)));
  /** R outside a race: with a fare on, the nearest clear place on the way to its stop, facing that way; else the nearest clear lane (recoveryPose). */
  function wayBack() {
    const target = fareTarget(fare);
    if (!target || pos.dist > 40) return undefined;
    return clearTourLane(navigation, pos.s, target, world, ground, (point) => [...nearbyObjects(point), ...beachCarBarrier(point)]) ?? undefined;
  }
  function recover() { if (outing?.drive) return; const p = outing?.back?.(car) ?? multiplayer?.reset() ?? race.reset() ?? wayBack(); if (p === null) return; wrecks.repair((riding ? riding.view : cab).body); keepDrivingKeys(keys, controls, () => { if (recoverCab(p) && p?.speed) car = { ...car, speed: p.speed }; }); }
  const paintCash = createCashCounter($('earnings'), signedDollars);
  let lastReceipt=null, nextDispatchTick = 0, nearbyHail = null, pullOverArmed = false, curbDwell = 0, farePadHeld = false;
  // A booked fare's kerb is a clear loading zone: no kerb-parked car where the cab pulls in, waits or pulls out.
  // The stop is booked where no car stands; on streets still to stream in, the cars are planned round it (fare-kerb.mjs).
  const fareKerb = createFareClearways();
  const canLoad = target => clearFareStop(world, curbs, parked, target);
  const canPlanLoad = target => clearFareStop(world, dispatchCurbs, parked, target);
  function lettingRiderOut() {
    const state = promenade?.passenger()?.state;
    return !fareTarget(fare) && (state === 'boarded' || state === 'exiting' || state === 'alighting');
  }
  function acceptHail(hail) {
    if (fareTarget(fare) || lettingRiderOut() || race.locked() || multiplayer?.racing() || autopilot) return;
    const sequence=meter.read().rides+1;
    const manual=mode==='driver', row=globalThis.__sticky?.row?.() ?? 0; // (rides in a row: short-rides.mjs)
    let trip=dispatch.booking(car,sequence,canPlanLoad,hail,manual,recentDropStreets,row);
    if(!trip && hail)trip=dispatch.booking(car,sequence,canPlanLoad,null,manual,recentDropStreets,row);
    // A wharf apron can connect to the original approach outside the street graph.
    if(!trip && navigation===route && pos.dist<20){
      const next=startFare(route,pos.s,p=>canLoad(p)&&kerbFree(route,p,standingKerbCars,box=>settledKerb(box,car)),null,manual,sequence,undefined,true);
      if(next)trip={route,fare:next};
    }
    bookTrip(trip, manual);
  }
  // Reserve the rider's space before the Marina kerb streams into view. Route from
  // the finish, but decide whether a parked car is visible from the actual taxi.
  let parkTrip = null;
  function reserveParkRide({ route, finish }) {
    const origin = route.at(finish, route.lane(finish));
    parkTrip = makeMarinaFare({ dispatch, car: origin, viewer: car, sequence: meter.read().rides + 1, canLoad: canPlanLoad });
    if (parkTrip) holdStops(parkTrip.route, parkTrip.fare);
  }
  /** `at`: 'marina' (the old loop's rider, reserved at the start by reserveParkRide) or 'crissy' (the calm ride, issue 911). */
  function startParkRide({ at = 'marina' } = {}) {
    const trip = at === 'marina' ? parkTrip : null;
    parkTrip = null;
    if (mode !== 'driver' || !canRequestRider() || race.locked() || multiplayer?.racing()) return false;
    return bookTrip(trip ?? makeMarinaFare({ dispatch, car, sequence: meter.read().rides + 1, canLoad: canPlanLoad, at }), true);
  }
  function holdStops(path, job) {
    fareKerb.book(path, job);
    city.streetLife.clearway?.(fareKerb.zone());
  }
  function bookTrip(trip, manual) {
    if (!trip) return false;
    changeLeg(trip.route);
    leg++;
    bookedAt = simTick;
    // (the guided driver stops at every sign on the way: its deadline has the time for them, taximeter.mjs)
    fare = { ...trip.fare, allowance: trip.fare.allowance + (manual ? 0 : controlSeconds(rules, trip.fare.pickup, trip.fare.drop)), streetRoute:navigation, tripId:meter.newTrip() };
    holdStops(navigation, fare);
    recentDropStreets.push(navigation.street(fare.drop.s).name);
    if(recentDropStreets.length>4)recentDropStreets.shift();
    lastReceipt=null;
    nearbyHail = null;
    pullOverArmed = false;
    curbDwell = 0;
    menu(false);
    lastHud = -1;
    return true;
  }
  /** "Drive there" on the map, after letGo(): the car drives itself to `target` { x, z, name }. Returns null, or why it can't: 'off-street' (it stands off the streets), 'no-street' or 'no-way'. */
  // A trainer rider's way into races and from race to race (owner, 2026-12-29: "it should be extremely clear on how to race";
  // "once they finish a race, have them go on to the next race ... keep going from race to race"). The ride card's yellow line
  // says what to do now. After any race the list opens on the left (race-end/, owner 2026-12-29: "open the menu on the left side that
  // has more races ... so they're not just free roaming"): the next race, this one again, every other race, things to do in the city.
  // Its lit row starts by itself while a rider's legs keep going; stopping pedalling, or the Menu, holds it.
  const raceEnd = attachRaceEnd({
    parent: $('hud'),
    riding: () => trainer.connected() && mode === 'driver' && !walking.player,
    away: () => mode !== 'driver' || Boolean(walking.player) || Boolean(fareTarget(fare)) || lettingRiderOut() || globalThis.__fogPlayground?.mapOpen?.() === true,
    hold: () => !$('options').hidden || (trainer.connected() && !trainer.pedalling()),
    blocked: () => pageUp(),
    device: () => holding(),
    me: () => ({ x: car.x, z: car.z, gas: lastInput.throttle ?? 0 }),
  });
  let raceEndOf = null; // (the race whose list was opened: closed, it stays closed)
  /** Once a frame: the list after a race with a result card (the opening race's own comes from sticky/index.js), and its count. */
  function raceEndFrame(dt) {
    const after = mode === 'driver' && !walking.player && !missions()?.story.ending() ? race.afterRace?.({ long: raceEnd.riding() }) : null; // (a trainer rider goes on to the long courses, anyone else up the ladder: race/next-course.mjs nextAfter; the same riding() as the list's count)
    if (after && after.key !== raceEndOf) {
      raceEndOf = after.key;
      // (an opening race that was left is the opening race again: its reward, and no stake)
      const again = () => (race.resultUp() ? race.rematch() : after.opening ? (globalThis.__sticky?.startOpening ?? (() => race.restartOpening(car)))() : race.goRace(after.now, car));
      raceEnd.offer({ key: after.key, stays: true, drive: () => { if (race.resultUp()) race.stop(car); }, stale: raceEndStale,
        choices: endOffer({ race, missions: missions(), playground: globalThis.__fogPlayground, car, now: after.now, next: after.next?.id ?? null, again }) });
    }
    raceEnd.frame(dt);
  }
  /** Something else began some other way (a race, a mission, a challenge, the last card of the story): the list goes. (On foot, a rider, the map: `away` above.) */
  const raceEndStale = () => !['idle', 'result'].includes(race.phase?.() ?? 'idle') || race.listOpen() || multiplayer?.racing()
    || missions()?.live?.() || missions()?.story.ending() || ['count', 'run'].includes(globalThis.__fogPlayground?.phase?.());
  function trainerRaceHints() {
    if (!trainer.connected() || mode !== 'driver' || walking.player) { trainer.hint(''); return; }
    const phase = race.phase?.() ?? 'idle';
    // (with Menu open, nothing starts by itself: the count waits until the rider is back)
    const after = raceEnd.view();
    if (after && !$('options').hidden) { trainer.hint(''); return; }
    if (after) {
      trainer.hint(after.left === null ? '' : !trainer.pedalling() ? 'Keep pedalling: ' + after.label
        : `${after.label} in ${Math.max(0, Math.ceil(after.left))} s · stop pedalling to stay here`);
      return;
    }
    if (phase === 'grid' || phase === 'countdown') trainer.hint(!gamepadDriving && trainer.info().settings.autoSteer && !trainer.onBike() ? 'Pedal hard at GO · the race steers for you' : 'Pedal hard at GO · you steer');
    else if (phase === 'racing') trainer.hint(trainer.info().steering === 'auto' ? 'Auto steering · steer any time to take over' : '');
    else if (phase === 'idle' && !race.locked() && !(fare?.calm && fareTarget(fare))) trainer.hint(withName('Start a race', 'T', 'View ⧉ (two squares)', gamepadDriving ? 'pad' : 'keys'));
    else trainer.hint('');
  }
  function startAutopilot(target) {
    let way = dispatch.routeTo(car, target);
    // (a point with no street that a car may take within reach, in a park or on a freeway: the nearest one)
    if (way.error === 'no-street') { const near = recoveryPose(target, roads, world, ground, nearbyObjects); if (near) way = dispatch.routeTo(car, near); }
    if (way.error) return way.error;
    changeLeg(way.route);
    if (mode !== 'tour') chooseMode('tour');
    autopilot = { stop: way.stop, name: target.name ?? null, metres: way.metres };
    autopilotEnded = null;
    track('autopilot_start', { metres: Math.round(way.metres) });
    return null;
  }
  /** The player set a point of their own on the map: a booked pickup is called off, at no cost, and no other rider is asked for. True when there was one. */
  function callOffPickup() {
    if (fare?.phase !== 'pickup') return false;
    fare = null; pullOverArmed = false; curbDwell = 0; lastHud = -1;
    sticky.letGo();
    return true;
  }
  /**
   * The player goes somewhere else by the map: whatever holds them ends here, with no card and no question (owner,
   * 2026-12-24: "I shouldn't be stuck having to do this other mission"). A fare costs nothing; a race ends as its
   * "Leave race" does. They stay in the car they drive, or on foot. `loop`: the ten-minute loop asked for it (a mission right
   * after its race) and goes on. Returns what ended: 'race', 'ride', 'pickup' or null.
   */
  function letGo({ loop = false } = {}) {
    let ended = null;
    if (mode === 'flight') leaveFlight();
    if (multiplayer?.racing()) { multiplayer.quitRace(); ended = 'race'; }
    if (race.locked()) ended = 'race';
    race.leave(car); race.closeList(); // (the list of races, left open, would stand in front of what begins, and take its keys)
    missions()?.stop?.();
    if (mode !== 'driver') chooseMode('driver', true);
    if (riding?.tram) parkRide();
    gunplay?.letGo();
    if (fareTarget(fare)) ended ??= fare.phase === 'drop' ? 'ride' : 'pickup';
    if (fareTarget(fare) || lettingRiderOut()) { door.reset(); promenade?.resetRide(); }
    fare = null; nearbyHail = null; pullOverArmed = false; curbDwell = 0;
    if (!loop) sticky.letGo();
    lastHud = -1;
    return ended;
  }
  // (the picture of a change of place stands over the game: the brakes hold, and the streets there have the loading budgets)
  // Nobody sees a frame then: the loading budgets are HOP_SCALE times those of the menu, and once the streets are in each
  // frame is drawn (it asks for the last pictures and programs), so a short quiet time is enough.
  const HOP_SCALE = 2.5, HOP_QUIET_MS = 120, settleScale = airPhase.scale;
  let hopHeld = false, mapCovers = false; // (mapCovers: the city map is open, over the whole picture)
  /** Nobody sees the game's canvas: the loading photo, the cover of a jump or the open map lies over all of it. Then the browser holds no picture back (air-perf/picture-line.mjs). */
  const canvasCovered = () => photoHides() || hopHeld || mapCovers;
  const hopCity = {
    whole: () => { if (world.startArea) upgradeWorld(); return !world.startArea && !worldRefreshing; },
    // (the rule for the poster of a start holds here too, curtain.mjs, but not for longer than a jump may take: hop.mjs HOP.enough)
    built: () => !curtain.closed && city.viewStands(),
    stands: () => city.standsNear(),
    hold(on) {
      if (on) { cityReady = false; closeCurtain({ covered: true }); worldReady.reset(HOP_QUIET_MS); }
      else if (curtain.closed) showGame();
      hopHeld = on;
      airPhase.scale = on ? HOP_SCALE * settleScale : settleScale;
    },
    /** A place chosen on the open map: its streets are made ready ahead of the jump. null: no longer. (A phone's memory has no room for two places.) */
    expect: at => { if (!pageQuality.handheld) city.expect(at); },
    /** The city map is open or shut again: nobody sees the city behind it, so its frame's time goes to the map and the streets. */
    covered(on) { mapCovers = on; },
  };
  function canRequestRider() {
    return !walking.player && !riding && !doorBusy() && !fareTarget(fare) && !lettingRiderOut() && !missions()?.live?.();
  }
  /** The player is done with this fare (owner, 2026-12-24: "drop off the passenger if you don't want to keep doing the
   * fare"): no pay, no card. The rider gets out as soon as the car stands; no new rider is called. */
  function letRiderOut() {
    if (!fareTarget(fare)) return false;
    fare = null;
    pullOverArmed = false;
    curbDwell = 0;
    globalThis.__sticky?.stopShift?.();
    lastHud = -1;
    return true;
  }
  let bookedAt = -Infinity, pickupNear = null;
  const dailyOn = () => mode === 'driver' && Boolean(globalThis.__daily?.on?.());
  // (a press that finds nobody says so for a few seconds: before, it did nothing)
  let noRiderUntil = 0;
  function askForRider(hail) {
    acceptHail(hail);
    noRiderUntil = mode !== 'driver' || fareTarget(fare) || race.locked() ? 0 : performance.now() + 3000;
    lastHud = -1;
  }
  /** The key E is down (holdToLeaveRace asks). */
  let riderKeyDown = false;
  /** Out of a race without the menu (issue 491): the key E held down for a moment. One press is a habit there, so it only brings
   *  the line up (loops/hold.mjs). The race ends as by the menu's "Leave race". The controller's X no longer does it (issue 709,
   *  owner 2026-12-28: "you shouldn't be able to just leave the race"): in a race it fires the rockets. */
  function holdToLeaveRace() {
    holdToStop(() => { race.stop(car); lastHud = -1; }, () => race.locked() && !walking.player,
      { words: 'Hold E to leave the race', down: () => riderKeyDown });
  }
  function requestRider(byKey = false) {
    // (issue 709, owner 2026-12-28: "you shouldn't be able to just leave the race" with X. On a controller X fires the rockets
    // in a race instead (below, with Y); the race is left from the pause menu, or with the key E held)
    if (race.locked()) { if (walking.player) race.refuse(); else if (byKey) holdToLeaveRace(); return; }
    if (dailyOn() && !walking.player) { globalThis.__daily.leave(); lastHud = -1; return; }
    // (the same key again lets the rider out; not in the first moment, when it is the key's second press)
    if (mode === 'driver' && !walking.player && !riding && fareTarget(fare)) { if (simTick - bookedAt > 90) letRiderOut(); return; }
    if (!canRequestRider()) return;
    askForRider(nearbyHail ?? promenade?.localHail(car, canLoad));
  }
  function toggleFare() {
    if (race.locked()) { race.stop(car); menu(false); lastHud = -1; return; }
    if (dailyOn()) { globalThis.__daily.leave(); menu(false); lastHud = -1; return; }
    if (lettingRiderOut()) return;
    if (letRiderOut()) menu(false);
    else {
      // The guided shift uses a forward dispatch so it can drive the whole route.
      askForRider(null);
    }
  }
  document.querySelector('.itinerary').textContent = cityStart ? cityStart.name : awayStart ? OPENING_STARTS[openingAt].short : (WATERFRONT_STARTS[viewName] ?? 'City fares') + ' · ' + route.street(initial).name;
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
    if(scenic && scenic!==SUTRO_VIEW.start && scenic!==CLIFF_VIEW.start){next.searchParams.delete('view');next.searchParams.set('sight',scenic);}
    else next.searchParams.set('view',locations.value);
    next.searchParams.set('weather',weather);
    location.assign(next);
  };
  /** A start from the menu. Before the city is complete the loading photo comes in front of the menu, and the start waits until it goes.
   *  start(waited): it has. The photo may go at its limit, with something still on its way: that holds the start no second time. */
  function startFromMenu(start) {
    if (mode !== 'intro' || !curtain.closed) { start(false); return; }
    earlyGrid?.ask();
    afterCurtain = () => start(true);
  }
  const startSelectedMode = (next) => startFromMenu((waited) => { if (next === 'flight') startFlight(); else chooseMode(next, waited, waited); });
  $('fly-start').onclick = () => introMenu.enter('flight', startSelectedMode);
  $('fly-drive').onclick = () => startFlight();
  // Directions to the sights (issue 716): the city map, open on its "Where to?" list; the controller's way in.
  $('where-to').onclick = () => { menu(false); globalThis.__fogPlayground?.whereTo?.(); };
  $('flight-return').onclick = leaveFlight;
  if (atBaths && !startRide) $('drive').textContent = cliffVisit ? 'Walk to Cliff House' : 'Walk inside';
  $('drive').onclick = () => introMenu.enter('driver', () => startFromMenu((waited) => {
    const gridReady = introMenu.ready && earlyGrid && openingStart && !startRide && canDriveFromGrid(params, city, car);
    chooseMode('driver', waited || gridReady, waited);
  }));
  $('tour').onclick = () => introMenu.enter('tour', startSelectedMode);
  $('ride').onclick = () => chooseMode(mode === 'tour' ? 'driver' : 'tour');
  weatherPicker.onchange = () => chooseWeather(weatherPicker.value);
  if (photoView || sight?.sourcePhoto) {
    const sourceLink=$('location-photo-source');
    sourceLink.href='https://commons.wikimedia.org/?curid='+(photoId || sight.sourcePhoto);
    sourceLink.hidden=false;
  }
  $('radio-credits').href = radioCredits;
  $('radio').onclick = () => { sound(); radio?.toggle(); };
  $('host-voice').onclick = () => radio?.toggleHost();
  $('next-track').onclick = () => radio?.next();
  // Bay FM host: the choice is remembered (localStorage bayFmHost) and applies from the next line.
  $('radio-host').replaceChildren(...BAY_FM_HOSTS.map(host => new Option(host.label, host.id)));
  $('radio-host').value = savedBayFmHost();
  $('radio-host').onchange = event => {
    const id = event.target.value;
    try { localStorage.setItem('bayFmHost', id); } catch { /* Storage is optional. */ }
    radio?.setHost(id);
  };
  $('mute').onclick = changeMute;
  // (one switch for every spoken line, issue 700: music, the engine and effects stay; the words show as captions)
  const markVoices = (on = voicesOn()) => { $('voices').textContent = voicesLabel(on); $('voices').setAttribute('aria-pressed', String(on)); };
  $('voices').onclick = () => markVoices(setVoicesOn(!voicesOn()));
  markVoices();
  $('menu').onclick = () => menu($('options').hidden);
  // Players' requests (issue 721): the mic button beside Menu (?feedback=0 hides it).
  const feedback = mountFeedbackButton($('menu').parentElement, feedbackSettings(params), {
    opened: () => menu(false),
    closed: () => { if (mode !== 'intro' && $('options').hidden) $('world').focus({ preventScroll: true }); },
  });
  if (feedback) $('menu').addEventListener('click', () => { if (!$('options').hidden) feedback.close(); });
  $('restart').onclick = () => {
    race.stop(car);
    knocks.reset();
    street.reset();
    southWaterfront.resetLamps();
    streetcars.reset();
    wharfCars.reset();
    cablecars.reset();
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
  $('recover').onclick = recover;
  $('race-dax').onclick = () => { race.request(raceBlocked()); menu(false); };
  // Item 11: the Start race button (top right) and its key: one press, the race starts.
  $('race-start').onclick = $('menu-race').onclick = () => { menu(false); race.start(car, raceStartBlocked()); };
  $('race-rematch').onclick = () => race.rematch();
  $('race-next').onclick = () => race.nextRace(car);
  $('race-back').onclick = () => race.stop(car);
  $('fare').onclick = toggleFare;
  $('hail').onclick = requestRider;
  $('caption-toggle').onclick = event => {
    const button = event.currentTarget;
    button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
  };
  function handleKey(key, pressed) {
    if (pressed) {
      gamepadDriving = false;
      if (touchDriving) { touch.clear(); touchDriving = false; }
      if (mode === 'tour') chooseMode('driver');
      keys.add(key);
    } else keys.delete(key);
  }
  // On a Mac, a key held while Command goes down (Cmd+Shift+4 for a screenshot, Cmd+Tab, Cmd+`) never gets
  // its keyup, and the window may keep its focus: the car would steer or drive on by itself until the key is
  // pressed again (owner, 2026-12-04: "stuck and always turning right"). Command lets go of every driving key.
  function releaseDrivingKeys() {
    parkedTapAt = null;
    riderKeyDown = false;
    keys.clear();
    streetAudio?.horn(false);
    keySteer = 0;
    keyPedal = 0;
    cameraInput.setRear(false);
    flight.clear();
  }
  addEventListener('keydown', (event) => {
    const k = event.key.toLowerCase();
    if (event.key === 'Meta' || event.metaKey) { releaseDrivingKeys(); return; }
    if (recovery.open || event.altKey || event.ctrlKey) return;
    if (mode === 'intro') {
      const start = $('sticky-intro-race');
      if (!start || start.disabled || !start.getClientRects().length || event.repeat || event.defaultPrevented) return;
      if (![document.body, $('world'), start].includes(event.target) || !['w', 'arrowup', ' ', 'enter'].includes(k)) return;
      event.preventDefault();
      start.click();
      if (k === 'w' || k === 'arrowup') keys.add(k);
      return;
    }
    if (event.target instanceof HTMLSelectElement && !arrowMovesMenuFocus(k, $('options').contains(event.target)) && ['arrowup','arrowdown','arrowleft','arrowright',' ','enter','home','end'].includes(k)) return;
    if (mode === 'flight') {
      if (k === 'escape' && !event.repeat) { event.preventDefault(); leaveFlight(); }
      else if (flight.key(k,true)) event.preventDefault();
      return;
    }
    if ((event.target === steering || event.target === driveStick) && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'home', 'end'].includes(k)) return;
    // Keys typed while a menu item has focus work the menu, not the car.
    if (event.target instanceof Element && $('options').contains(event.target)) {
      if (k === 'escape') { event.preventDefault(); menu(false); }
      else if (k === 'arrowdown' || k === 'arrowup') { event.preventDefault(); stepMenuFocus($('options'), k === 'arrowdown' ? 1 : -1); }
      return;
    }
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
      // (a tap of S steps out; at a cable car's grip S is its brake only, so a short tap at a stop never steps off: F does)
      if (k === 's' && !event.repeat && !walking.player && !riding?.tram?.gripman && !keys.size && car.grounded && Math.hypot(car.speed,car.lateral) < .15)
        parkedTapAt = performance.now();
      handleKey(k, true);
      return;
    }
    if (event.repeat) return;
    // (after the other listeners: a regular's question in the car takes 1 and 2 first)
    if (gunplay && /^[1-3z]$/.test(k) && !pageUp()) setTimeout(() => { if (!event.defaultPrevented) gunplay.key(k); }, 0);
    if (k === 'f') { event.preventDefault(); useKey(); }
    if (k === 'j') { event.preventDefault(); requestJump(); }
    if (k === 'k') { event.preventDefault(); if (canBike() || trainer.onBike()) trainer.toggleBike(); }
    if (k === 'x' && (gunplay?.armed || gunplay?.low)) { event.preventDefault(); keys.add('x'); }
    if (k === 'x' && rockets && race.racing() && !walking.player && rockets.armed()) { event.preventDefault(); rockets.trigger(); }
    if (k === 'g') { event.preventDefault(); requestGrab(); }
    if (k === 'e') { event.preventDefault(); riderKeyDown = true; if (race.locked() && !walking.player || !driveKey()) requestRider(true); }
    if (k === 'r' && gunplay?.reload()) return; // (with a gun out R puts in a new magazine)
    if (k === 'r') recover();
    if (k === 't' && !walking.player) race.start(car, raceStartBlocked());
    if (k === 'v') cycleWeather();
    if (k === '0') changeMute(); // (M opens the city map: playground/index.js)
    if (k === 'b') { sound(); radio?.toggle(); }
    if (k === 'c' && walking.riding) return; // (the camera stays on the tumble)
    if (k === 'c' && walking.player) {
      eyeLevel = !eyeLevel;
      cameraInput.clear();
      if (!eyeLevel) footChase(walking.player, 0, true);
    } else if (k === 'c' && trainer.onBike()) {
      // (the bike has the chase view only)
    } else if (k === 'c') {
      cameraMode = cameraMode === 'chase' ? 'bonnet' : cameraMode === 'bonnet' && !riding && !ownRide ? 'cabin' : 'chase';
      cameraInput.clear();
      chase(car, 0, true);
    }
    if (k === 'escape') menu($('options').hidden);
  });
  addEventListener('keyup', (e) => {
    if (e.key === 'Meta') { releaseDrivingKeys(); return; }
    if (mode === 'flight') { flight.key(e.key.toLowerCase(), false); return; }
    if (e.key.toLowerCase() === 's' && parkedTapAt !== null) {
      const tapped = performance.now() - parkedTapAt < tapWindow && keys.size === 1;
      parkedTapAt = null;
      if (tapped && !e.altKey && !e.metaKey && !e.ctrlKey) toggleWalking();
    }
    if (e.key.toLowerCase() === 'q') cameraInput.setRear(false);
    if (e.key.toLowerCase() === 'e') riderKeyDown = false;
    handleKey(e.key.toLowerCase(), false);
  });
  const focusHint = createFocusHint({ parent: $('race-count')?.parentElement ?? document.body }); // (the keys go to another window: reset-hint/focus-hint.js)
  addEventListener('blur', () => {
    parkedTapAt = null;
    riderKeyDown = false;
    keys.clear();
    streetAudio?.horn(false);
    keySteer = 0;
    keyPedal = 0;
    touch.clear(); touchDriving = false;
  });
  // (a measured or filmed page never rests, nor one that still loads the city)
  const unusedWindow = createUnusedWindow({ rest: () => !params.has('perf') && !params.has('trailer') && cityReady && !airPerf.busy() });
  airPhase.resting = unusedWindow.resting;
  // Race Dax: the race tune (and the race key map) in race states, or as ?tune says.
  let raceKeyState = createRaceKeysState();
  let padInMenu = false; // (a card or the menu has the pad's A, B and Y: menuPad)
  const resetHint = createResetHintView({ parent: $('race-count')?.parentElement ?? document.body, storage: store, onReset: () => recover() }); // (the reset prompt: reset-hint/)
  const controlHints = createControlHints({ parent: $('race-count')?.parentElement ?? document.body }); // ("Hold RB to drift" when it is needed: control-hints/)
  const controlBar = createControlBar({ parent: $('race-count')?.parentElement ?? document.body }); // (all the controls in one row at the bottom middle: control-hints/bar.js)
  const tuneNow = () => activeTune(tuneSwitch, race.locked(), race.openingOn() ? 'taxi' : riding?.record?.model?.id ?? ownCar);
  /** After the line a car that nobody drives brakes by itself, along its street (finish/look.mjs). On a phone: while no thumb is down. */
  // (a car handed over standing, act.hold: the Hawk Hill ride's "Back to the city", hawk-hill/index.js. It stays held, the
  //  trainer's legs included, until the player steers, brakes or presses the gas; MacBook test of 534c1cf: at 250 W the car
  //  nobody steered ran to 106 mph and off the road at the next bend)
  let heldStill = false;
  const stillFor = (manual) => {
    if (!heldStill) return false;
    // (a race, a mission or a fare picked from the card after the calm ride: that game drives the car, and holds it itself where it needs)
    if (race.info().phase !== 'idle' || missions()?.live?.() || fareTarget(fare)) { heldStill = false; return false; }
    if (Math.abs(manual.steer ?? 0) > 0.12 || (manual.brake ?? 0) > 0.05 || (manual.throttle ?? 0) > 0.05 || manual.boost) heldStill = false;
    return heldStill;
  };
  let easeUntil = 0;
  function afterFinish(input) {
    if (simTick >= easeUntil || (touchDriving && touch.active) || walking.player || riding) return input;
    const eased = easeOff(input, car.speed, followStreet(car, traffic.wayAt));
    if (eased === input) easeUntil = 0; // (the player drives, or it stands)
    return eased;
  }
  function manualInput(pad) {
    const axis = pad?.axes[0] ?? 0;
    const wheel = Math.abs(axis) > 0.1 ? (Math.sign(axis) * (Math.abs(axis) - 0.1)) / 0.9 : 0;
    if (!pad || keys.size || touch.active) gamepadDriving = false;
    else if (wheel || (walking.player && Math.abs(pad.axes[1] ?? 0) > .14) || [PAD.a, PAD.b, 5, 6, 7].some((i) => pad.buttons[i]?.value > 0.05)) {
      gamepadDriving = true;
      if(touchDriving){touch.clear();touchDriving=false;}
    }
    // A Start race tap alone must not enable one-thumb cruising after the finish.
    if (touchDriving && launchOnly && !race.brakesHeld() && !race.racing()) {
      touch.clear();
      touchDriving = false;
    }
    // (in a mission's boat the gas is automatic, as in a race: one thumb steers)
    if (touchDriving) return { ...touch.sample(car.speed, DT, race.locked() || Boolean(outing?.drive), Boolean(tuneNow()), race.nos().firing), actions:0 };
    if (tuneNow()) {
      const r = raceKeys(raceKeyState, { left: foot('a','arrowleft'), right: foot('d','arrowright'), gas: foot('w','arrowup'),
        brake: foot('s','arrowdown'), handbrake: foot(' '), boost: foot('shift'), firing: race.nos().firing, quiet: padInMenu }, pad, car.speed, DT);
      raceKeyState = r.state;
      return r.input;
    }
    const keyTurn = Number(foot('d', 'arrowright')) - Number(foot('a', 'arrowleft'));
    // (the race's key rates here too: the wheel answers the same in a race and after it, race/tune.mjs QUICK_ROAD)
    keySteer = keyboardSteering(keySteer, keyTurn, car.speed, DT, RACE_KEYS);
    const reverse = foot('arrowdown') || (foot('s') && (parkedTapAt === null || performance.now()-parkedTapAt >= tapWindow));
    // (B off the gas brakes as it drifts: pad-buttons.mjs padDriftBrake; a brake that is down already wins)
    const pads=Math.min(padPedals(pad), -padDriftBrake(pad, { quiet: padInMenu, gas: pad?.buttons?.[PAD.rt]?.value ?? 0, speed: car.speed }) || 1), pedalTarget=reverse ? -1 : Number(foot('w','arrowup') || (race.nos().firing && pads>=0)); // (a controller's brake wins over a burst too)
    if(keyPedal*pedalTarget<0 || pedalTarget===0)keyPedal=0;
    keyPedal+=Math.sign(pedalTarget-keyPedal)*Math.min(Math.abs(pedalTarget-keyPedal),DT*(pedalTarget<0 && car.speed>1 ? RACE_KEYS.brakeRamp : 5.5));
    const easedSteer=keySteer*(.62+.38*Math.abs(keySteer));
    return {
      boost: foot('shift') || padBoost(pad, { quiet: padInMenu }), // (NOS: race/street-nos.mjs)
      throttle: pedalTarget ? keyPedal : pads,
      steer: wheel || easedSteer,
      brake: foot(' ') ? 1 : padDrift(pad, { quiet: padInMenu }),
      actions: 0,
    };
  }
  /** One tick of a stage that moves the player itself (a boat): the city's traffic and people wait meanwhile. */
  function driveOuting() {
    const pad = currentPad();
    padInMenu = menuPad(pad); // (the menu, the cards and "X held ends it" have the controller's buttons here as on the street)
    if (!outing?.drive) return; // (that press has ended the mission: the next step is the street's)
    const input = manualInput(pad);
    simTick++;
    car = outing.drive(car, input, DT);
    pos = trackRoute(navigation, car.x, car.z, pos?.s);
    curbs.stream.update(car);
    multiplayer?.tick({ car, braking: false, foot: false, away: true, horn: false });
    waitingFor = null;
    braking = input.throttle < 0 || input.brake > .03;
    engine = stepPowertrain(engine, powertrainFor(null, undefined, ownCar), car.speed, Math.max(0, input.throttle), DT, { wetness: 0, soft: 0, load: 1, boost: 0, drift: 0 }, false);
    lastInput = input;
  }
  function step() {
    keepWhole();
    if (outing?.drive) { driveOuting(); return; }
    if (mode === 'driver' && !walking.player && Math.abs(car.speed) > 2) wheelSeconds += DT;
    const safe=waterCrash.advance(DT);
    // (a held gas key still drives after the game puts the car back from the water or the beach: held-keys.mjs)
    if(safe)keepDrivingKeys(keys,controls,()=>recoverCab(safe));
    const deck = walking.player ? null : outing?.deck?.(car) ?? null;
    const crashPhase=waterCrash.info().phase;
    if(crashPhase==='burst')return;
    if(crashPhase==='driving' && !walking.player && !deck) {
      const entry=waterEntry(car,DT,levelAt);
      if(entry) {
        // (with a fare on, the cab comes back on a street lane and the rider aboard pays the crash fee:
        // water-crash.mjs crashSpawn, taximeter.mjs chargeWaterCrash)
        const onFare=Boolean(fareTarget(fare));
        const spawn=crashSpawn(entry,clearSpawn,()=>recoveryPose(car,roads,world,ground,nearbyObjects),onFare);
        if(waterCrash.begin(entry,spawn)) {
          if(onFare && !riding) fare=chargeWaterCrash(fare);
          streetAudio?.horn(false);
          streetAudio?.waterBurst();
          return;
        }
      }
    }
    if(mode==='driver' && !walking.player && !deck) {
      const rescue=beachRescuePose(car,roads,ground,world,nearbyObjects);
      if(rescue)keepDrivingKeys(keys,controls,()=>recoverCab(rescue));
    }
    curbs.stream.update(mode==='intro' && surveyViewer ? surveyViewer : worldHold.focus(walking.player ?? car));
    pos = trackRoute(navigation, car.x, car.z, pos?.s); // (route-progress.mjs: a route that comes back over a street)
    const scripted = jump.cablecar?.drive(car); if (scripted) car = scripted.car; // (?trailer=cablecar-jump)
    const pad = currentPad();
    if (inHands !== (inHands = holding())) nameDoor(); // (the controller, or the keys again: key-names.mjs)
    padInMenu = menuPad(pad); // (first: the press that closes a card drives nothing)
    const manual = scripted?.input ?? afterFinish(manualInput(pad));
    // Y (pad-buttons.mjs): out of the car, at a stop and while it moves, and in again. In a race it is the rocket.
    const doorPad = Boolean(pad?.buttons[PAD.y]?.pressed), jumpPad = Boolean(pad?.buttons[PAD.a]?.pressed);
    if (padInMenu) { doorPadHeld = doorPad; jumpPadHeld = jumpPad; farePadHeld = !!pad?.buttons[PAD.x]?.pressed; grabPadHeld = !!pad?.buttons[PAD.lb]?.pressed; }
    const yDoes = padY({ onFoot: Boolean(walking.player), locked: race.locked(), rockets: Boolean(rockets && race.racing() && rockets.armed()), canLeave: race.locked() && race.canLeave(car), speed: Math.hypot(car.speed, car.lateral) });
    if (doorPad && !doorPadHeld && yDoes !== 'rocket') { if (yDoes === 'locked') race.refuse(); else useKey(); } // (nobody leaves a race with Y)
    doorPadHeld = doorPad;
    // (the walking body loads during the first drive, so a dive out of the car has it at once; on a phone at the first exit)
    if (outAsked !== null && (walking.ready || simTick >= outAsked + OUT_WAIT)) { if (mode === 'driver' && !walking.player) useKey(); outAsked = null; }
    if (!bodyAsked && mode === 'driver' && simTick > 1200 && !touchScreen.matches && !race.locked()) { bodyAsked = true; walking.preload(); }
    // (before the gun reads the same press: D-pad ↓ puts a gun away and is no gear then)
    trainer.padShift(pad, padInMenu || race.listOpen() || Boolean(gunplay?.armed || gunplay?.down) || Boolean(walking.player) || resetHint.shown); // (while the reset prompt shows, D-pad ↑ is the reset) // (a trainer's D-pad ↑ ↓: harder, easier)
    gunplay?.padButtons(pad, padInMenu || race.listOpen()); // (in the list of races the D-pad moves the mark)
    if (doorWalk) stepDoorWalk(pad);
    else if (walking.player && (gunplay?.armed || gunplay?.down) && !touchDriving) {
      const { input } = gunplay.footInput({ x: Number(foot('d','arrowright')) - Number(foot('a','arrowleft')), y: Number(foot('w','arrowup')) - Number(foot('s','arrowdown')) }, foot('shift') || Boolean(pad?.buttons[PAD.r3]?.pressed) || (pad?.buttons[6]?.value ?? 0) > .5);
      walking.step(input, car);
    } else if (walking.player) {
      const forward = Number(foot('w','arrowup')) - Number(foot('s','arrowdown'));
      const stickY = pad?.axes[1] ?? 0;
      const jog = jogOut > 0 && !walking.riding ? jogOut : 0;
      jogOut = Math.max(0, jogOut - DT);
      // (the stride out of a moving car runs on for a moment, unless the player walks already)
      if (jog && !forward && !stickY && !touchDriving) walking.step({ steer: 0, throttle: 1, brake: 0, actions: 0 }, car, walking.player.speed / 3.5 * Math.min(1, .97 + jog * .03));
      // (a loop can hold the walker still: cornered by a guest at the mixer. The keys it takes itself; the stick and
      // the touch pad give no walk meanwhile. loops/index.js holding())
      else if (globalThis.__fogLoops?.holding?.() === true) walking.step({steer:0, throttle:0, brake:0, actions:0}, car);
      else walking.step(touchDriving ? touch.walkInput() : {
        steer: Number(foot('d','arrowright')) - Number(foot('a','arrowleft')) || manual.steer,
        throttle: forward || (Math.abs(stickY) > .14 ? -stickY : 0),
        brake: Number(foot('shift') || pad?.buttons[PAD.r3]?.pressed), actions:0,
      },car);
    }
    if (jumpPad && !jumpPadHeld && walking.player) requestJump(); // (A jumps on foot; held from a boost in the car it does not)
    jumpPadHeld = jumpPad;
    const grabPad = !!pad?.buttons[4]?.pressed && !gunplay?.armed;
    if (grabPad && !grabPadHeld) requestGrab();
    grabPadHeld = grabPad;
    const farePad = !!pad?.buttons[PAD.x]?.pressed;
    // (with a gun out, or by Robot night, X is the gun's; at an offer that waits for somebody who talks it is the offer's already, and calls no rider)
    if (farePad && !farePadHeld && padXCallsRider({ gun: gunplay?.armed || gunplay?.wantsX }) && !(canRequestRider() && globalThis.__fogLoops?.here?.())) requestRider();
    farePadHeld = farePad;
    if (mode === 'driver' && canRequestRider()) {
      if (Math.abs(car.speed) > 2.2) pullOverArmed = true;
      const stop = nearbyHail?.stop;
      const close = stop && Math.hypot(car.x-stop.x, car.z-stop.z) < 5.4;
      // (hail-dwell.mjs: not while the pause menu is open, a booking then closed it under the player)
      curbDwell = hailDwell(curbDwell, { armed: pullOverArmed, close, speed: car.speed, waitingFor, menuOpen: !$('options').hidden }, DT);
      if (curbDwell > HAIL_DWELL && !raceEnd.up()) acceptHail(nearbyHail); // (not while the player reads the list after a race)
    }
    // Rockets: X, the touch Rocket button, gamepad Y (elsewhere it is the door) or gamepad X (elsewhere it calls a rider), in a race
    const rocketNow = Boolean(rockets && race.racing() && !walking.player && rockets.armed() && (touch.has('rocket') || (!padInMenu && ((doorPad && yDoes === 'rocket') || farePad))));
    if (rocketNow && !rocketHeld) rockets.trigger();
    rocketHeld = rocketNow;
    { const show = Boolean(rockets && race.racing() && !walking.player && rockets.armed()); if (show !== rocketButtonShown) { rocketButtonShown = show; const b = document.querySelector('#touch [data-key="rocket"]'); if (b) b.hidden = !show; } }
    const padHonk = padHorn(pad, { quiet: padInMenu, onFoot: Boolean(walking.player) }), horn = foot('h') || padHonk || touch.has('horn');
    // On a streetcar H rings its bell instead of the horn.
    if (riding?.tram) { streetAudio?.horn(false); if (horn && !hornHeld) { if (riding.tram.system === 'cable') cablecars.ring(riding.tram.id); else streetAudio?.effect('bell'); bellCount++; } }
    else streetAudio?.horn(horn);
    if(horn&&!hornHeld)promenade?.horn(car);
    if (mode === 'driver' && fare?.phase === 'pickup') {
      const who = walking.player ?? car, r = stepPickup(pickupNear, { trip: fare.tripId, metres: Math.hypot(fare.pickup.x - who.x, fare.pickup.z - who.z),
        onWay: pos.dist < 20 && pos.s < fare.pickup.s, speed: walking.player ? 0 : Math.abs(car.speed), dt: DT });
      pickupNear = r.near;
      if (r.left) letRiderOut();
    }
    // (a race started with a rider in the car: they are out before its first tick)
    if (race.locked() && !walking.player && (fareTarget(fare) || lettingRiderOut())) { letRiderOut(); promenade?.resetRide(); }
    race.tick({ car, horn: horn && !hornHeld && !(padHonk && race.resultUp()), blocked: raceBlocked(), dt: DT, throttle: manual.throttle, touch: touchDriving, walker: walking.player, worldReady: gameSeen(),
      driving: mode === 'driver' && (Math.abs(manual.throttle) > .15 || Math.abs(manual.steer) > .15) });
    ghosts?.tick(car);
    multiplayer?.tick({ car, braking, foot: Boolean(walking.player), away: Boolean(riding?.tram), horn: horn && !riding?.tram });
    hornHeld=horn;
    if (mode === 'tour' && takesWheel(manual)) chooseMode('driver');
    simTick++;
    const rule = drivingRule(rules, ruleState, intersections.controls, pos.s, car.speed, simTick);
    // (the calm ride's end, issue 911: the game stops steering at the drop, so a trainer rider's legs would run the car off on its
    //  own; MacBook test of 577ad66c: 53 mph and a crash 4 s after the passenger got out. Held until the rider steers, act.hold)
    if (fare?.calm && fare.phase === 'complete' && !fare.heldAfter) { fare.heldAfter = true; if (trainer.connected()) heldStill = true; }
    if (fare?.phase==='complete' && !fare.settled
        && (!promenade || ['alighting','walking-off','gone'].includes(promenade.passenger()?.state))) {
      fare.settled=true;
      nextDispatchTick=simTick+120;
      lastReceipt={amount:priceFare(fare),quote:fare.quoteCents,metres:Math.round(fare.metres),depleted:!!fare.depleted,
        damage:fare.damageCents??0,late:Math.floor((fare.overdue??0)*LATE_CENTS_PER_S+1e-7)}; // (what damage and lateness took: priceFare)
      if (lastReceipt.amount > 0) streetAudio?.effect('reward');
      track('fare_complete',{mode:mode==='tour'?'ride_along':'drive',cents:lastReceipt.amount,metres:lastReceipt.metres});
      emitGameEvent('fare',{mode:mode==='tour'?'ride_along':'drive',cents:lastReceipt.amount,quote:lastReceipt.quote,metres:lastReceipt.metres,tripId:fare.tripId});
      meter.settle(fare).then(()=>{lastHud=-1;});
    }
    // (the Ride along driver takes its next rider: not while the pause menu is open, as the booking
    // closes the menu under the player; hail-dwell.mjs and fare-run.mjs mayAskRider wait for it too)
    if (mode === 'tour' && !autopilot && !fareTarget(fare) && !lettingRiderOut() && simTick>=nextDispatchTick && $('options').hidden) {
      nextDispatchTick=simTick+60;
      acceptHail(promenade?.localHail(car,canLoad,true));
      // (Ride along began off the streets, such as beside a building in the Presidio: no street under the cab to
      // book from, and its route is far away. Once, the cab goes to the nearest clear lane, as with R.)
      if (!fareTarget(fare) && !tourPlaced && pos.dist > 25) { tourPlaced = true; if (recoverCab()) return; }
    }
    // (a stop's kerb is given back to the parked cars once the cab has driven away from it; the cab may be
    // parked while the player is in another car, and a settled fare no longer holds its stops)
    if (simTick % 30 === 0 && fareKerb.release(taxiPark?.car ?? car, fareTarget(fare) ? fare : race.active() ? parkTrip?.fare : null)) city.streetLife.clearway?.(fareKerb.zone());
    const passenger = autopilot?.stop ?? fareTarget(fare);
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
    if (gunplay?.active) { const still = movingPeople.filter(notRobot); movingPeople.length = 0; movingPeople.push(...still, ...gunplay.walkers()); }
    // (a walker standing on a vehicle or holding on to one is its rider, not a pedestrian in its way)
    if (walking.player && !walking.aboard) movingPeople.push(walking.player);
    // Traffic yields to a cable car on its rails as it yields to people crossing.
    for (const p of cablecars.yieldPoints()) if (Math.abs(p.x - car.x) < 260 && Math.abs(p.z - car.z) < 260) movingPeople.push(p);
    for (const p of wharfCars.yieldPoints()) if (Math.abs(p.x - car.x) < 260 && Math.abs(p.z - car.z) < 260) movingPeople.push(p);
    const stop = stopping ?? passenger;
    // Pulled up at the waypoint: the wheel is the driver's again.
    if (autopilot && autopilotArrived(car, autopilot.stop)) { autopilotEnded = 'arrived'; chooseMode('driver'); }
    const lane = mode === 'tour'
      ? passing.update(navigation, pos, car, traffic.vehicles, parked.cars, movingPeople, stop, DT)
      : navigation.lane(pos.s);
    let pedestrianLimit = pedestrianSpeedLimit(car, movingPeople, 26.8);
    if (movingPeople.length && mode === 'tour' && Math.abs(lane - pos.d) > .25)
      pedestrianLimit = pedestrianSpeedLimit({...navigation.at(pos.s, lane), speed: car.speed}, movingPeople, pedestrianLimit);
    const mergingAtCurb = mode === 'tour' && curbMergeBlocked(navigation, pos, car, lane, stop, traffic.vehicles);
    const cruise = mode === 'tour' ? (standStill || mergingAtCurb ? 0 : followingSpeed(car, traffic.vehicles, pedestrianLimit, { route: navigation, pos, lane })) : 17;
    if (mode === 'tour' && !standStill && cruise < 0.8 && Math.abs(car.speed) < 1 && !waitingFor)
      waitingFor = pedestrianLimit < .8 ? 'crosswalk' : 'traffic';
    // The driver's own door: the car holds still while it plays. A held move key hurries it.
    let driverDoorEvents = [];
    const driverDoor = activeDoor();
    if (driverDoor.active) {
      const hurry = hurryHeld(pad);
      // Taking an occupied car: the player's own get-in waits while the driver comes out, and
      // that driver's weight leaving the seat is one more kick to the springs.
      // A takeover is a snatch: the player's own motion plays at the takeover's rate.
      const taking = takeover.active;
      const pulled = takeover.tick(DT, hurry);
      // A sports car's own door, in or out, plays at that rate too (the taxi's plays at its own).
      const quick = taking || driverDoor !== cab.driverDoor;
      const played = quick ? driverDoor.tick(DT * takeRate(hurry), false, pulled.hold) : driverDoor.tick(DT, hurry, pulled.hold);
      driverDoorEvents = [...pulled.events, ...played.events];
      if (driverDoorEvents.includes('latch')) streetAudio?.passenger('unlatch');
      if (driverDoorEvents.includes('shut')) streetAudio?.passenger('shut');
      // Getting out ends when the walking body is there to take over (or the time limit passes).
      if (played.done && (driverDoor.kind === 'enter' || walking.ready || played.overdue)) {
        suspension = driverDoor.kick(suspension, driverDoorEvents);
        driverDoorEvents = [];
        endDriverDoor();
      }
    }
    const handlingDoor = rider?.state === 'boarding' || rider?.state === 'exiting' || doorBusy() ||
      (rider?.state === 'boarded' && !fareTarget(fare));
    const raceAuto = race.autopilot();
    // (a trainer rider's race: the legs set the top speed against the field and, with nobody steering, the race steers: waterfront/trainer)
    const trainerRace = (at) => { if (!trainer.connected()) return null; const r = race.trainerRace?.(at); return r && { pace: r.pace, after: Boolean(r.after), steer: (cruise, o) => r.steer(at, cruise, o) }; };
    // (the calm ride, calm-ride.mjs: with nobody steering, the game steers along the ride's route at an easy pace and stops at the passenger and the drop)
    const trainerFare = (at) => {
      const stop = trainer.connected() && fare?.calm ? fareTarget(fare) : null;
      if (!stop) return null;
      const near = navigation.nearest(at.x, at.z, pos.s);
      if (near.dist > CALM.offRoute) return null;
      return { pace: 1, after: true, steer: (cruise) => raceAutopilot(navigation, at, near, { ...PLAYER_DRIVE, cruise: calmCruise(cruise, stop.s - near.s), drift: false, boost: false, pips: 0, firing: false, drifting: false }) };
    };
    // Playground counts after the driving frame. Keep sampling every input, but
    // park the car and leave boost and drift alone until the trial clock starts.
    const trialHeld = mode === 'driver' && globalThis.__fogPlayground?.holdsTrialStart?.();
    const input = empty ? emptyInput(empty.t, empty.pull, empty.bike) : walking.player || handlingDoor ? {throttle:0,steer:0,brake:1,actions:0}
      : wrecks.wrecked() ? {throttle:0,steer:0,brake:.35,actions:0}
      : deck?.hold ? {throttle:0,steer:manual.steer,brake:.6,actions:0}
      : trialHeld || race.brakesHeld() || multiplayer?.held() || hopHeld || curtain.closed || missions()?.holds?.() || stillFor(manual) ? {throttle:0,steer:manual.steer,brake:1,actions:0}
        : raceAuto ? (pos.s > raceAuto.stopAt ? {throttle:0,steer:0,brake:1,actions:0} : raceAuto.drive?.(car, pos)
          ?? tourInput(navigation, car, pos, null, raceAuto.cruise, navigation.lane(pos.s) + (navigation.street(pos.s).oneway ? 1.8 : 0)))
          : mode === 'tour' ? tourInput(navigation, car, pos, stop, cruise, lane)
            : riding?.tram ? manual : trainer.drive(manual, car, DT, { allowed: !$('options').hidden ? false : true, race: trainerFare(car) ?? trainerRace(car), nos: race.nos().firing, ride: outing?.trainer ?? null,
              drift: !trialHeld && (touchDriving ? touch.has('drift') : foot(' ') || padDrift(pad, { quiet: padInMenu }) > .5) });
    // (the calm ride, issue 911: whether the game steers it now, so the card says the car stops by itself, sticky/pickup-card.mjs)
    if (fare?.calm) fare.handsOff = trainer.connected() && trainer.info().steering === 'auto';
    const tryingToDrive = mode === 'tour' && !walking.player && !handlingDoor && !standStill
      && !waitingFor && cruise > 1.5 && Math.abs(input.throttle) > .3 && input.brake < .05;
    // (a standoff with a traffic car that waits for the cab: neither moves again, so it is a stall too)
    const standingOff = standoff.step(car, mode === 'tour' && !walking.player && !handlingDoor && !standStill ? waitingFor : null, waitingFor === 'traffic' && facedByTraffic(car, traffic.vehicles), DT);
    if (tourStall.step(car, tryingToDrive, DT) || standingOff) {
      const people = [...(crossings?.crossing ?? []), ...(promenade?.state.people ?? [])]
        .map(person => ({x:person.x, z:person.z, r:.35}));
      const open = clearTourLane(navigation, pos.s, stop, world, ground,
        point => [...nearbyObjects(point), ...beachCarBarrier(point), ...people]);
      if (open && recoverCab(open, { rescue: true })) return;
    }
    const before = car,
      previousSuspension = suspension,
      previousPhase = fare?.phase;
    wetness += (WEATHER_CHOICES[weather].roadFilm - wetness) * wetResponse;
    roadFeel = deck ? PAVED : surface.sample(car, suspension, curbs.contact);
    // The per-car step (waterfront/race/car-step.mjs): tyre limits, then the sim's car step and the springs.
    const drifting = !trialHeld && (touchDriving ? touch.has('drift') : foot(' ') || padDrift(pad, { quiet: padInMenu }) > .5);
    const byHand = race.streetNos(mode === 'driver' && !handlingDoor && !walking.player && !riding?.tram && !tuneNow() ? input : null, car, { held: drifting, vehicle: riding?.record?.model?.id ?? ownCar, dt: DT });
    if (byHand.tune && drifting) input.brake = 0; // (the drift button holds the drift: it does not brake there)
    const limits = carLimits(car, suspension, roadFeel.wheels, wetness, { manual: mode === 'driver' && !handlingDoor, tour: mode === 'tour' && !handlingDoor,
      handbrake: !empty && drifting,
      nos: byHand.nos, ride: riding && !riding.tram ? riding.view : null, tune: race.drive(tuneNow(), input, car, DT) ?? byHand.tune, legsTop: trainer.legsTop() });
    if (riding && !riding.tram && riding.view.family && input.throttle > 0) input.throttle *= riding.view.drive.power;
    // Let the gearbox ease torque during an upshift (the electric taxi has none).
    if (mode==='driver' && engine && gearbox.cut>0 && input.throttle>0)
      input.throttle *= 1-.40*Math.sin(Math.PI*Math.min(1,gearbox.cut/gearbox.cutS));
    const contacts = [];
    const parkedTaxi = taxiPark && !race.ownsTaxi() && Math.hypot(taxiPark.car.x - car.x, taxiPark.car.z - car.z) < 12 ? carCircles(taxiPark.car) : [];
    const aboard = Boolean(riding?.tram);
    const parkedHere = trialHeld || (Boolean(walking.player) && !empty);
    const obstacles = parkedHere || aboard ? [] : wrecks.clear(deck ? traffic.nearby(car) : knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person), ...beachCarBarrier(car), ...parkedTaxi, ...rampTrucks.obstacles(car)])), car);
    chase.cars = carsAmong([...obstacles, ...race.bodies(car), ...traffic.overhead(car)]); // (the camera comes in front of a car behind: chase-room.mjs)
    let advanced = car;
    if (!parkedHere && !aboard) ({ car, suspension, advanced } = stepCarBody({ world: deck?.world ?? world, car, input, obstacles, contacts, suspension,
      dimensions: riding?.view.family ? riding.view.drive.dimensions ?? undefined : deck && trainer.onBike() ? BIKE_BODY : undefined, limits, roadFeel, tireHeight: deck ? levelRoad : tireHeight, dt: DT, player: true, wrecked: wrecks.wrecked(), rideSurface: deck?.rideSurface ?? rampTrucks.rideSurface(car) }));
    if (!parkedHere && !aboard) {
      if (!deck) car = knocks.step(car, DT, contacts);
      // (a rocket blast's lift and roll on the player's car: waterfront/race/rockets)
      if (rockets && !wrecks.safe()) ({ car, suspension } = rockets.applyToPlayer(car, suspension, contacts));
      if (wildKick) { if (!wrecks.safe()) ({ car, suspension } = applyKick(car, suspension, wildKick)); wildKick = null; } // (the T. rex and its like: waterfront/wild)
      keepWhole();
    } else if (doorSettle > 0) {
      // The body is still settling from the driver's weight and the door: let the springs finish.
      doorSettle--;
      suspension = stepCurb(car, suspension, tireHeight, DT, car).suspension;
    }
    // (a person who holds the car never makes a wreck of it, nor throws the driver out)
    const someone = advanced.sinceContact === 0 && obstacles.some((o) => o.person && Math.hypot(o.x - advanced.x, o.z - advanced.z) < 3.4);
    wrecks.step({ before, advanced, contacts, someone, body: (walking.player && !empty) || aboard ? null : (riding ? riding.view : cab).body, empty: Boolean(empty && !empty.thrown), suspension, dt: DT, calm: Boolean(multiplayer?.racing()), bike: trainer.onBike() });
    if (driverDoorEvents.length) suspension = driverDoor.kick(suspension, driverDoorEvents);
    suspension = collisionJolt(suspension, before, advanced, contacts, DT);
    // (Spotlight or another window over the game can take the keys with no blur event: a held key must not stay down)
    if (focusHint.update({ driving: mode === 'driver' && !walking.player && $('options').hidden, touch: touchDriving || touchScreen.matches, pad: gamepadDriving, dt: DT }) && keys.size) releaseDrivingKeys();
    resetHint.update({ car, tumble: suspension.tumble ?? null, resetIn: resetIn(suspension) ?? race.rejoinIn?.() ?? null, throttle: input.throttle, driving: !walking.player && !aboard && !wrecks.busy() && !handlingDoor && (mode === 'driver' || Boolean(suspension.tumble)), held: race.brakesHeld(), race: race.resetHelp?.() ?? null, racing: race.racing(), menuOpen: pageUp() || race.listOpen() || (padInMenu && !resetHint.shown), kinds: gunplay?.kinds, gears: trainer.dpad() && !walking.player && !(gunplay?.armed || gunplay?.down), onFoot: Boolean(walking.player) && !aboard && !handlingDoor && !gunplay?.armed, dt: DT });
    // ("Hold RB to drift" into a curve too fast, "Hold LT to back up" against a wall: control-hints/. Not while the race's auto
    // steering drives a trainer rider: trainer.info().steering, 'auto' or 'you'.)
    const byHandNow = mode === 'driver' && !walking.player && !aboard && !wrecks.busy() && !handlingDoor && !raceAuto && !scripted && !empty && !suspension.tumble && $('options').hidden;
    controlHints.update({ driving: byHandNow && (Math.abs(car.speed) < 14 || trainer.info().steering !== 'auto'), car, steer: input.steer, throttle: input.throttle, brake: input.brake, drifting,
      corner: byHandNow && Math.abs(car.speed) >= 14 ? nextCorner(realTurns(navigation), pos.s) : null, onRoute: byHandNow && Math.abs(car.speed) >= 14 && onRouteAt(navigation, pos, car.heading), teach: byHandNow && globalThis.__fogPlayground?.running?.() === 'drift' ? 'drift' : null, dt: DT });
    // (the controls row at the bottom middle, owner 2026-12-30: what drives now, by the buttons of what the player holds: control-hints/bar.js)
    const gunOut = Boolean(gunplay?.armed);
    // (on foot: also while the car he jumped out of rolls on, `empty`; not while a bail tumble moves him, `walking.riding`. hiddenBy names the first reason the row is off, for info().controlBar)
    const barOff = !$('options').hidden ? 'menu' : scripted ? 'scripted' : walking.player ? (gunplay?.down ? 'knocked-down' : walking.riding ? 'tumble' : null)
      : mode !== 'driver' ? 'mode:' + mode : empty ? 'empty' : aboard ? 'aboard' : wrecks.busy() ? 'wreck' : handlingDoor ? 'door' : null;
    controlBar.update({ show: !barOff, hiddenBy: barOff,
      onFoot: Boolean(walking.player), race: race.racing() || race.locked(), canLeave: race.locked() && padY({ locked: true, canLeave: race.canLeave(car), speed: Math.hypot(car.speed, car.lateral) }) === 'door', rockets: race.racing() && Boolean(rockets?.armed?.()), gun: gunOut, reloads: Boolean(gunplay?.reloads), trainer: trainer.connected(),
      gears: trainer.dpad() && !walking.player && !gunOut, resetShown: resetHint.shown, list: raceEnd.up(),
      // (one next step at a time: the card after a ride or race first, then "Steer to start driving", MacBook test of 2a104490)
      held: heldStill && !raceEnd.up() && !document.querySelector('.sticky-card'), cancel: Boolean(fare?.calm && fareTarget(fare)), rolling: Boolean(walking.player && empty && Math.hypot(car.speed, car.lateral) > ROLL.board) }, holding(), controlHints.info().kind);
    flown = car.grounded || walking.player ? 0 : flown + DT;
    if (!walking.player && !aboard && !someone && thrownOut(before, advanced, contacts)) throwOut(before);
    if (empty) { if (stepEmpty()) return; }
    else if (crashReset(suspension) || (race.autoRejoin?.() && !(race.resetHelp?.() === 'stuck' && trainer.info().holding)) || wrecks.due()) { recover(); wrecks.repair((riding ? riding.view : cab).body); return; } // (a flipped car is put back: race/crash-view.js; the prompt: reset-hint/)
    const tires = tireFeedback(car, suspension, input.brake, wetness, roadFeel.wheels, { ...limits, throttle: input.throttle, puddleAt: tirePuddleAt });
    if (!deck) trails.tick(tires, DT);
    race.setTires(tires);
    const actuator = pad?.vibrationActuator;
    if (
      mode === 'driver' &&
      !walking.player &&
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
    wheelSpray = 0;
    for (const tire of tires) wheelSpray = Math.max(wheelSpray, tire.spray);
    street.update(DT, contacts);
    southWaterfront.impact(DT,contacts);
    try { bumps?.step(contacts, before, simTick); } catch (error) { reportError('bumps', error); }
    // (a car the cab shoved stops short of anyone near it: street-vehicles.mjs keepClearOf)
    const peopleNear = (p) => { const out = everyoneBy(p).map((w) => (w.person ? w : { x: w.x, z: w.z, r: .35, person: true })); if (walking.player) out.push({ x: walking.player.x, z: walking.player.z, r: .4, person: true }); return out; };
    if (wildPushes.length) for (const p of wildPushes.splice(0)) contacts.push(...pushContacts(p, nearbyObjects({ x: p.x, y: ground(p.x, p.z), z: p.z })));
    parked.update(contacts, peopleNear);
    city.streetLife.step?.(contacts, world, DT, peopleNear); // (the neighborhood kerb cars the cab shoved: street-life/kerb-cars.mjs)
    race.impacts(contacts);
    traffic.update(contacts, car, simTick, movingPeople, [], peopleNear, streetViewer);
    const streetClosed = Boolean(race.active() || multiplayer?.racing()); // (a race has the street: nobody steps off the curb)
    crossings?.step(car, traffic.vehicles, simTick, streetClosed);
    // On a streetcar W and S set its speed along its own track; the service keeps the spacing.
    let driven = null, cableDriven = null;
    const onCable = riding?.tram?.system === 'cable';
    if (onCable) {
      // W takes the grip and grips the cable; S lets go and brakes; H rings the bell.
      const up = foot('w', 'arrowup') || (pad?.buttons[7]?.value ?? 0) > .3, down = foot('s', 'arrowdown', ' ') || (pad?.buttons[6]?.value ?? 0) > .3;
      if (up) Object.assign(riding.tram, { gripman: true, grip: true, brake: false });
      if (down) Object.assign(riding.tram, { grip: false, brake: true }); else riding.tram.brake = false;
      if (riding.tram.gripman) cableDriven = { id: riding.tram.id, grip: riding.tram.grip, brake: riding.tram.brake };
    } else if (aboard) {
      riding.tram.setting = tramSetting(riding.tram.setting, foot('w', 'arrowup') || (pad?.buttons[7]?.value ?? 0) > .3,
        foot('s', 'arrowdown', ' ') || (pad?.buttons[6]?.value ?? 0) > .3, DT, STREETCAR_SERVICE.lineSpeed);
      driven = { id: riding.tram.id, setting: riding.tram.setting };
    }
    const railVehicles = traffic.vehicles.concat(strays.map(st => st.record), taxiPark ? [{ id: 'taxi-parked', state: taxiPark.car }] : []);
    streetcars.update(contacts, aboard ? null : car, railVehicles, driven);
    const cableVehicles = [];
    const addVehicle = (st, hl = 2.3, hw = 0.95) => {
      const sx = Math.sin(st.heading), cz = -Math.cos(st.heading);
      cableVehicles.push({ x: st.x + sx * hl * 0.55, z: st.z + cz * hl * 0.55, r: hw }, { x: st.x - sx * hl * 0.55, z: st.z - cz * hl * 0.55, r: hw });
    };
    for (const v of railVehicles) if (v.state && !v.taken && v.active !== false) addVehicle(v.state, v.model?.dimensions?.halfLength, v.model?.dimensions?.halfWidth);
    if (!aboard) addVehicle(car, CAR.halfLength, CAR.halfWidth);
    cablecars.update({ dt: DT, vehicles: cableVehicles, people: walking.player ? guests.concat(walking.player) : guests,
      aspect: (node, edge) => signalAspect(intersections.controls, node, edge, simTick), driven: cableDriven });
    wharfCars.update({ dt: DT, vehicles: cableVehicles, people: walking.player ? guests.concat(walking.player) : guests });
    if (aboard) car = tramCar(riding.tram.id, car);
    walkOffs.step(DT);
    metro.step(DT, car, traffic.vehicles);
    transit.step(car,streetViewer);
    transitPeople=keepRiders(transit.people());
    const lagoonVisitors=lagoonWalk.tick(walking.player ?? car,car,walking.player,DT);
    const shopVisitors=westBluff?.tick(walking.player ?? car,car,walking.player,DT) ?? [];
    const doorwayUsers=[walking.player, promenade?.state.passenger?.visible ? promenade.state.passenger : null];
    wharf?.shopDoors.step(DT,doorwayUsers);
    restaurant.step(DT,doorwayUsers);
    const residents=neighborhoodWalkers?.step(walking.player ?? car,car,walking.player,DT) ?? [];
    guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people(),missions()?.people?.() ?? []);
    // While the player drives a sports car the fare's rider holds still and the fare is frozen;
    // on foot its clock pauses.
    if (promenade) { promenade.state.closed = streetClosed; promenade.state.fans = streetClosed && Boolean(race?.lined?.()); promenade.state.taken = gunplay?.active ? gunplay.taken : null; promenade.state.others = runClub.people().concat(trailLife.cyclists(), parkLifeCode?.parkFolks() ?? [], crowdFolks(), race?.fans?.() ?? []); }
    try { gunplay?.tick(DT, { held: foot('x') }); } catch (error) { reportError('gunplay', error); }
    // (while the empty car rolls it is the car that people get out of the way of, not the driver behind it)
    promenade?.step(car,riding && fare ? {...fare, phase:'paused'} : fare,door.fraction,cab.boardPoint,parkLifeCode ? guests.concat(parkLifeCode.eventVisitors()) : guests,empty && Math.abs(car.speed) > 1 ? null : walking.player);
    // Nobody walks through anybody, nor through a car (promenade/personal-space.mjs; ?apart=0 for a comparison).
    partGroups = [crossings?.people, lagoonVisitors, shopVisitors, residents, promenade?.state.others];
    if (keepPeopleApart) keepApart(peopleToPart(walking.player ?? car, partGroups), { cars: carsToPart(walking.player ?? car), blocked: (x, z) => circleBlocked(world, x, z, .2), floor: promenade ? (x, z, p) => promenade.state.surface(x, z, p.base) : null, shift: partShift, kept: partKept });
    // (a stop the guided driver makes for traffic is given a stop sign's time, taximeter.mjs creditTrafficStop)
    if (!riding && mode === 'tour') fare = creditTrafficStop(fare, waitingFor, car.speed);
    if (!riding) fare = updateFare(
      scoreRide(fare, before, advanced, bumps?.tipped(contacts)), // (a bump into a car costs the tip, not the fare)
      car,
      DT,
      // (nor behind the city map, which covers the road)
      waitingFor !== null || Boolean(walking.player) || Boolean(globalThis.__fogPlayground?.mapOpen?.()),
      !promenade || promenade.passenger()?.state === 'boarded',
      promenade?.passenger()?.state === 'boarded',
    );
    if (perf && contacts.length) lastContact = { ...contacts[contacts.length - 1], tick: simTick };
    streetAudio?.contact(before, car, previousSuspension, suspension, contacts, obstacles, streetViewer);
    const landed = touchdown.tick(car, DT, Boolean(walking.player || suspension.tumble), suspension.flight);
    if (landed) race.thump(car, landed, wetness);
    if (
      !promenade &&
      ((previousPhase === 'pickup' && fare?.phase === 'drop') ||
        (previousPhase === 'drop' && fare?.phase === 'complete'))
    )
      streetAudio?.passenger();
    // The signed pedal brakes against travel before it can drive in reverse.
    braking =
      input.brake > 0.03 || (Math.abs(before.speed) >= 0.05 && before.speed * input.throttle < 0);
    // Each car its own powertrain: the electric taxi, the sports car being driven, or the
    // street family car's inline-four (a streetcar keeps the taxi's numbers for the dashboard only).
    const drivetrain = [powertrainFor(riding, undefined, ownCar), car.speed, braking ? 0 : input.throttle, DT, {
      wetness,
      soft: roadFeel.soft,
      load: car.grounded ? suspension.normalLoad.reduce((sum, n) => sum + Math.min(1, n), 0) / 4 : 0,
      boost: limits.race?.thrust > 0 ? 1 : 0, drift: limits.race?.drift && !limits.race.drift.exit ? 1 : 0,
    }, Boolean(limits.kickdown)];
    gearbox = stepPull(engine && gearbox, ...drivetrain);
    engine = stepPowertrain(engine, ...drivetrain);
    lastInput = input;
    finished = navigation.length - pos.s < 12 && pos.dist < 10 && Math.abs(car.speed) < 0.7;

  }
  const bonnetAim = new T.Vector3(), bonnetRight = new T.Vector3();
  function view(dt, car, suspension) {
    camera.up.set(0, 1, 0);
    if (mode === 'flight') { flight.update(dt); return; }
    if (doorBusy()) {
      // One camera from the seat to the street: its subject moves from the car to the walker.
      const subject = activeDoor().camera(car, suspension.offset);
      footChase(subject.pose, dt, false, subject.lift, cameraInput.sample(dt,currentPad()));
    } else if (filmCam?.takeover && takeover.info().hips) {
      // (a film of the pulled-out driver, film({ takeover: true, side: [dx, dz] }): beside the figure, heights over its ground)
      const t = takeover.info(), [hx, , hz] = t.hips, g = t.ground ?? t.hips[1] - 0.9;
      camera.position.set(hx + filmCam.dx * filmCam.dist, g + filmCam.y, hz + filmCam.dz * filmCam.dist);
      camera.lookAt(hx, g + filmCam.lookY, hz);
    } else if (filmCam?.robot != null && gunplay?.test.state.robots.get(filmCam.robot)) {
      // (a film of one robot, film({ robot: id, side: [right, front], dist }))
      const r = gunplay.test.state.robots.get(filmCam.robot), fx = Math.sin(r.heading), fz = -Math.cos(r.heading), [a, b] = filmCam.side;
      camera.position.set(r.x + (-fz * a + fx * b) * filmCam.dist, r.y + filmCam.y, r.z + (fx * a + fz * b) * filmCam.dist);
      camera.lookAt(r.x, r.y + filmCam.lookY, r.z);
    } else if (!filmCam && gunplay?.view(dt)) { // (over the shoulder of a player with a gun out: robot-uprising/)
    } else if (walking.player && filmCam) {
      const p = walking.shown ?? walking.player;
      camera.position.set(p.x + filmCam.dx * filmCam.dist, filmCam.y, p.z + filmCam.dz * filmCam.dist);
      camera.lookAt(p.x + filmCam.past[0], filmCam.lookY, p.z + filmCam.past[1]); // (past: m east and south of the walker that it looks at)
    } else if (staysWithCar(empty, wrecks.wrecked())) { // (thrown out: the wreck stays in the picture, and the driver flies on ahead of it)
      chase(car, dt, false, suspension.offset, cameraInput.sample(dt, currentPad()));
    } else if (walking.player) {
      const player = walking.riding ? walking.eye : walking.shown ?? walking.player; // (as drawn: between two ticks)
      const look = cameraInput.sample(dt, currentPad(), walking.riding || (walking.visible && !eyeLevel));
      if (walking.riding || (walking.visible && !eyeLevel)) footChase(player,dt,false,.25,look);
      else {
        camera.position.set(player.x,player.y+1.7,player.z);
        const angle = player.heading+look.yaw;
        camera.lookAt(player.x+Math.sin(angle),camera.position.y+Math.tan(look.pitch),player.z-Math.cos(angle));
      }
    } else if(mode==='intro' && (!openingStart || params.get('menuPan') === '1') && !reviewCamera && menuPan.aim(camera, dt, car)){ // the menu pans round the postcard views (menu-postcards/)
    } else if(mode==='intro' && reviewCamera){
      camera.position.fromArray(reviewCamera.eye);
      camera.lookAt(...reviewCamera.target);
      if(camera.fov!==reviewCamera.fov){camera.fov=reviewCamera.fov;camera.updateProjectionMatrix();}
    } else if (mode === 'intro' && initial === 24 && !localStart && !south) {
      camera.position.set(-89, 10.4, 124);
      camera.lookAt(-5, 19, 0);
    } else if (riding?.tram?.system === 'cable' && cameraMode !== 'chase') {
      // On the running board holding a pole (or at the grip): the rider's own eye; look around with the mouse.
      if (camera.fov !== 64) { camera.fov = 64; camera.updateProjectionMatrix(); }
      const p = cablecars.pose(riding.tram.id), [lx, ly, lz] = riding.tram.gripman ? PLAYER_SPOT.grip : PLAYER_SPOT.board;
      const eyeAt = cablecars.worldSpot(riding.tram.id, [lx, ly + 1.62, lz]);
      if (p && eyeAt) {
        camera.position.copy(eyeAt);
        camera.up.set(0, 1, 0);
        const h = p.heading + (riding.tram.gripman ? 0 : 0.28), look = cameraInput.sample(dt, currentPad());
        bonnetAim.set(Math.sin(h), Math.tan(p.pitch) - 0.08, -Math.cos(h)).normalize().applyAxisAngle(camera.up, -look.yaw);
        bonnetRight.crossVectors(bonnetAim, camera.up).normalize();
        bonnetAim.applyAxisAngle(bonnetRight, -look.pitch).add(camera.position);
        camera.lookAt(bonnetAim);
      }
    } else if (filmCam?.car && mode !== 'intro') {
      // (a film of the car from beside it, film({ car: true, side: [right, back] }): the race smoke measure)
      const fx = Math.sin(car.heading), fz = -Math.cos(car.heading), [r, b] = filmCam.side;
      camera.position.set(car.x + (-fz * r - fx * b) * filmCam.dist, car.y + filmCam.y, car.z + (fx * r - fz * b) * filmCam.dist);
      camera.lookAt(car.x, car.y + filmCam.lookY, car.z);
    } else if (sceneShot?.to && !outing?.drive && mode === 'driver' && cameraMode === 'chase') {
      // (a mission shows what is coming, for a second or two: missions/index.js shot)
      camera.position.set(sceneShot.x, sceneShot.y, sceneShot.z);
      camera.lookAt(sceneShot.to.x, sceneShot.to.y, sceneShot.to.z);
    } else if (cameraMode === 'chase' || mode === 'intro' || outing?.drive) {
      const look=cameraInput.sample(dt,currentPad());
      const film=mode!=='intro' && !look.userLooking && !riding ? cab.boarding.cameraHint(promenade?.passenger(),
        fare?.phase === 'drop' && Math.abs(car.speed) < 3 && Math.hypot(car.x-fare.drop.x,car.z-fare.drop.z) < 8, parkedBeside) : null;
      chase.near = T.MathUtils.damp(chase.near, sceneShot?.near ?? 0, 5, dt); chase.high = T.MathUtils.damp(chase.high, sceneShot?.high ?? 0, 2.5, dt); // (missions/README.md)
      chase(car, dt, false, suspension.offset, chase.beside(car, film) ?? look);
      const knock = touchdown.shake(race.calm);
      if (knock) { camera.rotateX(knock.x); camera.rotateZ(knock.z); }
    } else if (cameraMode === 'cabin') {
      cab.interior.view(camera, cameraInput.sample(dt,currentPad()));
    } else {
      if (camera.fov !== 56) { camera.fov = 56; camera.updateProjectionMatrix(); }
      const sx = Math.sin(car.heading),
        cz = -Math.cos(car.heading);
      const pitch = car.pitch + suspension.pitch,
        bank = suspension.roll - car.roll;
      const eye = car.y + ((riding?.view ?? cab).ride?.eye ?? 1.53) + suspension.offset + Math.sin(pitch) * 0.53;
      camera.position.set(car.x + sx * 0.53, eye, car.z + cz * 0.53);
      camera.up.set(cz * Math.sin(bank), Math.cos(bank), -sx * Math.sin(bank));
      const look = cameraInput.sample(dt,currentPad());
      bonnetAim.set(sx,Math.tan(pitch)-.38/24.47,cz).normalize().applyAxisAngle(camera.up,-look.yaw);
      bonnetRight.crossVectors(bonnetAim,camera.up).normalize();
      bonnetAim.applyAxisAngle(bonnetRight,-look.pitch).add(camera.position);
      camera.lookAt(bonnetAim);
    }
  }
  /** A parked car covers the point `right` m beside the taxi's center and `back` m behind it (the view of the open door goes over it). */
  function parkedBeside(right, back) {
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading), x = car.x + right * cos - back * sin, z = car.z + right * sin + back * cos;
    return [...(city?.streetLife?.kerbCarsNear({ x, z }, 5) ?? []), ...[...parked.cars, ...strays.map(st => st.record)].filter(v => Math.hypot(v.state.x - x, v.state.z - z) < 5)].some(v => bodyDistance(v, x, z) < 0.5);
  }
  /** The point over the door F would use: the driver's door of a car, a side door of a streetcar. */
  function markerAt(t) {
    if (!t || !walking.player) return null;
    if (t.kind === 'tram') {
      const b = streetcars.boardable(walking.player, REACH + 1, TAKE_SPEED);
      return b ? { x: b.door.x, y: b.door.y, z: b.door.z, top: 3.6 } : null;
    }
    if (t.kind === 'cable') {
      const b = cablecars.boardable(walking.player, REACH + 1, TAKE_SPEED);
      return b ? { x: b.door.x, y: b.door.y, z: b.door.z, top: 3.4 } : null;
    }
    const c = t.kind === 'taxi' ? car : t.v.state;
    const halfWidth = t.kind === 'taxi' ? CAR.halfWidth : t.v.model.dimensions.halfWidth;
    const height = t.kind === 'taxi' ? CAR.bodyHeight : t.v.model.dimensions.bodyHeight;
    const s = Math.sin(c.heading), co = Math.cos(c.heading), out = halfWidth + 0.35;
    return { x: c.x - co * out + s * 0.3, y: c.y, z: c.z - s * out - co * 0.3, top: height + 0.55 };
  }
  /** The nearest car the walker can drive but is not yet beside (parked rides, strays, kerb cars within 30 m, a stopped traffic car), or null. */
  function guideTarget() {
    const p = walking.player;
    if (!p || walking.busy) return null;
    const far = (v, r) => Math.abs(v.state.x - p.x) > r || Math.abs(v.state.z - p.z) > r;
    const list = [];
    for (const v of parked.cars) {
      if (v.taken || far(v, GUIDE_RANGE)) continue;
      list.push({ kind: v.model.sports ? 'sports' : 'family', d: bodyDistance(v, p.x, p.z), v,
        name: v.model.sports ? SPORTS_RIDES[v.model.id]?.name : familyName(v.model.id) });
    }
    for (const { record: v } of strays) if (!far(v, GUIDE_RANGE)) list.push({ kind: 'family', d: bodyDistance(v, p.x, p.z), v, name: familyName(v.model.id) });
    for (const k of city.streetLife.kerbCarsNear(p, GUIDE_RANGE)) list.push({ kind: 'kerb', d: bodyDistance(k, p.x, p.z), v: k, name: familyName(k.modelId) });
    // A traffic car only while it stands (it can be taken under TAKE_SPEED), and only close by.
    for (const v of traffic.vehicles) {
      if (v.taken || !v.active || far(v, 30) || Math.hypot(v.state.speed, v.state.lateral ?? 0) >= TAKE_SPEED / 2) continue;
      list.push({ kind: 'traffic', d: bodyDistance(v, p.x, p.z), v, name: 'stopped ' + familyName(v.model.id) });
    }
    return pickTarget(list, GUIDE_RANGE);
  }
  let guideCar = null;
  function walkingPlace(player) {
    if (player && player.z>1837 && Math.hypot(player.x-CLIFF.x,player.z-CLIFF.z)<60) return 'Cliff House · 1896';
    return touringBaths(player) ? 'Sutro Baths · 1896' : ferryMarketAt(player);
  }
  function updatePrompt() {
    const busy = doorBusy() || Boolean(doorWalk) || Boolean(staged) || rideLoading;
    actTarget = walking.player ? interactTarget() : null;
    const speed = car.grounded ? Math.hypot(car.speed, car.lateral) : Infinity;
    // On foot with nothing in reach: point at what is near and works (waterfront/any-car footGuide).
    guideCar = null;
    let guide = '';
    if (walking.player && !actTarget && !busy) {
      const racing = race.racing(), onFare = Boolean(fareTarget(fare));
      const market = !racing && !onFare && walkingPlace(walking.player);
      if (market === 'Ferry Building') guide = 'Ferry Building Marketplace · Walk through the middle doors';
      else if (market) {
        if (!eyeLevel && !touchScreen.matches) guide = 'C · First-person view';
      } else {
        if (!racing) guideCar = guideTarget();
        const taxi = taxiPark || riding ? null : Math.hypot(walking.player.x - car.x, walking.player.z - car.z);
        guide = footGuide({ drivable: guideCar, racing, fare: onFare, taxi });
      }
    }
    actPrompt = promptFor({ onFoot: Boolean(walking.player), target: actTarget, vehicle: riding?.tram && !walking.player ? (riding.tram.system === 'cable' ? (riding.tram.gripman ? 'grip' : 'cable') : 'tram') : riding ? 'car' : 'taxi', speed, busy, name: actTarget?.name, guide });
    if (walking.riding) actPrompt = { label: '', action: null };
    if (!walking.player && !riding && !busy && (promenade?.holdCab() || door.fraction > 0)) actPrompt = { label: 'Wait for your rider', action: null };
    if (riding?.tram && performance.now() < tramRefused) actPrompt = { label: 'No room to step off here', action: null };
    if (!walking.player && (outing || wrecks.busy() || (race.locked() && !race.canLeave(car)))) actPrompt = { label: '', action: null };
    const navigating = fare?.parkRide && fareTarget(fare) && !walking.player && !riding;
    // (no words while driving: F gets out at any speed, the F prompt shows once stopped; the menu has "Jump out")
    const idleHint = !walking.player && actPrompt.action === 'jump';
    // (the controls row at the bottom already says F/Y Get out or Get in: the same words above the car once more are left out, control-hints/bar.js)
    const inRow = (controlBar.shows('door') || controlBar.shows('get-in')) && /^F · Get (out|in)$/.test(actPrompt.label);
    if (navigating || idleHint || walking.riding || inRow) actPromptView.hide();
    else actPromptView.set(inHand(actPrompt.label), Boolean(actPrompt.action));
    const action = $('touch-interact');
    action.hidden = !actPrompt.action || actPrompt.action === 'jump';
    // On touch the action is a real button, so it needs only the verb and targeted vehicle.
    const touchLabel = actPrompt.label.replace(/^F · /, '').split(' · ')[0];
    if (actPrompt.action && action.textContent !== touchLabel) action.textContent = touchLabel;
    // What Space does on foot right now (jump on, jump down, climb up, let go), above the F prompt.
    const moves = walking.player && !busy ? walking.prompt() : { jump: '', grab: '' };
    movePromptLabel = inHand([moves.jump, moves.grab].filter(Boolean).join('   '));
    movePromptView.hidden = !movePromptLabel;
    if (movePromptView.textContent !== movePromptLabel) movePromptView.textContent = movePromptLabel;
    const button = $('walk');
    const menuLabel = touchScreen.matches ? touchLabel || 'Get out' : inHand(actPrompt.label) || withKey('Get out', 'F');
    if (button.textContent !== menuLabel) button.textContent = menuLabel;
    button.disabled = !actPrompt.action;
    // (not during the Presidio run or on its results card: sticky/presidio-run.mjs, the first loop teaches driving first)
    const inRun = document.body.classList.contains('presidio-run') || document.body.classList.contains('sticky-run-card');
    if (walking.player && !wrecks.busy() && !race.locked() && !navigating && !inRun && !touringBaths(walking.player)) actPromptView.hint();
  }
  // ?perf test hooks (window.__waterfront.film): a script-driven clock (each frame runs only the
  // time the script hands it) and a fixed side camera on the walker, for frame-by-frame film.
  let filmClock = null, filmCam = null;
  /** While the city settles: is it time for a picture? */
  function pictureDue() {
    // (where nobody sees them the browser waits for no picture: on a slow graphics chip they would pile up)
    if (canvasCovered() && unseenLine?.late()) return false;
    // (not while the poster only waits for what the pictures themselves bring: a full model that takes the place of its light one,
    // smooth frames, the first draw of each new program. Behind the photo of a first visit the graphics process makes those by itself:
    // a picture comes soon when some are ready (air-perf/behind-photo.mjs), or for the things along the way (look-around.js))
    const { waits } = curtain, brings = airPhase.picture?.() ?? null, forIt = DRAWS_ON.has(waits) || (brings === null && (airPhase.programs || waits === 'view'));
    const everyFrame = forIt || !settleDraws || !introMenu.ready || warmViews.length > 0 || (hopHeld && worldReady.waitingFor !== 'city');
    if (!(airPhase.settling || mapCovers) || everyFrame) return true;
    if (airPhase.chipMakes?.()) return false; // (it would only stand in the line behind the programs of the last picture)
    // (a slow page rests between two that nobody sees, but not before the first one of another place: the photo waits for that)
    return performance.now() - lastSettleDraw >= Math.max(brings || airPhase.ahead ? MAKING_DRAW_MS : SETTLE_DRAW_MS, brings === null || photoFades ? 0 : unseenRest.ms);
  }
  let rehearsed = false; // (the game's first frame has run)
  /**
   * Behind the start menu a frame draws a picture or builds the city, never both: the menu answers between two frames. The first one goes
   * without its picture (true): what each part works out once, and what a picture costs the first time, are two turns of the page.
   */
  function drawOrBuild() {
    const rehearsal = !rehearsed && !isAnswered();
    rehearsed = true;
    airPhase.draws = !isAnswered() && !rehearsal && !(canvasCovered() && performance.now() < airPhase.sendsAgainAt) && pictureDue(); // (sendsAgainAt: a question waits for a gap, air-perf/ready-made.mjs)
    return rehearsal;
  }
  function nextFrame(ms) {
    if (needsReload) return;
    if (graphicsPaused) {
      previous = ms;
    } else if (!unusedWindow.skip(ms)) {
      try { frame(ms); }
      catch (error) {
        failGame(error, 'The game stopped, because it could not draw the street. Press Try again to restart it.');
        return;
      }
    }
    requestAnimationFrame(nextFrame);
  }
  function frame(ms) {
    const raw = Math.max(0, (ms - previous) / 1000);
    previous = ms;
    const rehearsal = drawOrBuild();
    let dt = Math.min(raw, 0.16);
    if (gunplay && !multiplayer?.racing()) dt *= gunplay.pace(dt); // (a moment of slow motion as a robot blows up)
    if (filmClock) { dt = filmClock.pending; filmClock.pending = 0; }
    dt *= wrecks.time(dt);
    seconds += dt;
    // (asked once a frame: race.paused has state of its own)
    const racePaused = mode !== 'intro' && mode !== 'flight' && race.paused(!$('options').hidden);
    if (mode !== 'intro' && mode !== 'flight' && !racePaused) {
      accumulator += dt;
      // (behind the picture every car stands still on its springs: one step a picture keeps it there, and the time goes to the street)
      if (curtain.closed && !race.gridWaits()) accumulator = Math.min(accumulator, DT);
      let steps = 0, second = 0;
      while (accumulator >= DT) {
        if (++steps === 2) second = performance.now();
        previousCar = car;
        previousSprings = suspension;
        walking.tick();
        step();
        accumulator -= DT;
      }
      if (steps > 1) airPhase.again = performance.now() - second; // (a frame that is on time has one: air-perf/ready.js createPurse)
    }
    // (the open menu pauses a race and its steps: the pad still works the menu, as the keys do)
    if (menuPadThisFrame({ mode, menuOpen: !$('options').hidden, simSteps: !racePaused })) menuPad(currentPad());
    keepWhole();
    rendered = drivingPose(previousCar, car, previousSprings, suspension, accumulator / DT, vehicleSurface);
    walking.drawn(accumulator / DT);
    touchdown.frame(dt);
    rendered.suspension = touchdown.press(race.lean(bodyFilter.apply(rendered.car, rendered.suspension, dt), dt), race.calm || cameraMode !== 'chase');
    cab.driverDoor.setAlpha(accumulator / DT);
    (riding?.view ?? cab).driverDoor.fling?.(walking.flung);
    riding?.view.driverDoor.setAlpha(accumulator / DT);
    // (somebody a mission brings along gets in at the passenger's door, at the pace the mission says: missions/index.js rider())
    const guest = riding ? null : missions()?.rider?.() ?? null, doorNow = guest?.in > 0 && guest.in < 1 ? doorFor(guestDoor.mode, guest.in * guestDoor.seconds) : door.fraction;
    if (riding) {
      riding.view.update(rendered.car, rendered.suspension, dt, braking, 0);
      cab.update(taxiPark.car, taxiPark.springs, dt, false, door.fraction);
    } else cab.update(rendered.car, rendered.suspension, dt, braking, doorNow);
    // A sports car the player is walking to: drawn by its ride view, at rest where it is parked.
    if (staged) staged.view.update(staged.car, staged.springs, dt, false, 0);
    const crash=waterCrash.info();
    (riding ? riding.view : cab).setVisible(crash.visible && !outing?.drive);
    outing?.draw?.(rendered.car, dt);
    // On the bike the cab is put away and the bike rides where it would be (its chassis still carries the ground's pose).
    // (thrown off it, the rider sits on it again in a moment: until then the bike lies in the street)
    if (trainer.onBike() && (walking.player && !empty?.bike || riding)) trainer.setBike(false);
    if (trainer.onBike()) cab.setVisible(false);
    trainer.frame(dt, rendered.car, cab.reflectionExclusions[0], { visible: crash.visible && !outing?.drive && wrecks.seen(), down: Boolean(empty?.bike), hud: mode !== 'intro' && mode !== 'flight' });
    raceEndFrame(dt);
    trainerRaceHints();
    // (pedalling on the start screen starts the free drive, as the Free drive button does)
    if (mode === 'intro' && trainer.startPedalling() && !$('drive').disabled && !$('drive').hidden && $('options').hidden) $('drive').click();
    wrecks.blink((riding ? riding.view : cab).body, riding ? null : cab.reflectionExclusions[1]);
    drawWaterCrash(crash);
    gunplay?.begin();
    walking.draw(dt, eyeLevel && !gunplay?.arms && !filmCam && !doorBusy() && mode !== 'flight', accumulator / DT);
    race.frame(dt, accumulator / DT, walking.player ?? car, walking.player ? null : rendered.car, wetness, walking.player ? null : (riding ? riding.view : cab).body, mode === 'intro', raw);
    ghosts?.frame(accumulator / DT, camera.position);
    try { rockets?.frame(dt, accumulator / DT, walking.player ? null : (riding ? riding.view : cab).body); } catch (error) { reportError('rockets', error); }
    // (online play is extra: a fault in it is reported and the drive goes on, never "could not draw the street")
    try { multiplayer?.frame(dt, camera.position); } catch (error) { reportError('multiplayer', error); }
    view(dt, rendered.car, rendered.suspension);
    if (mode === 'driver' && !filmCam) gunplay?.afterView(dt);
    jump.cablecar?.frame(dt, accumulator / DT);
    rampTrucks.frame(camera.position);
    globalThis.__trailerHold?.aim(camera); // (a trailer take: the main camera on the take's pose before the scenery updates: trailer/hold-world.js)
    const sceneFocus = mode === 'flight' ? flight.pose : walking.player ?? car;
    const sceneryViewer = mode === 'intro' && surveyViewer ? surveyViewer : worldHold.focus(sceneFocus); // (trailer/hold-world.js)
    carScreen(camera, renderer.domElement.height);
    const filmScenery = mode === 'intro' && surveyViewer && filmClock?.scenery;
    if (filmScenery) {
      camera.getWorldDirection(cameraDirection);
      filmScenery.advance(dt, surveyViewer, { x: surveyViewer.x, z: surveyViewer.z, fx: cameraDirection.x, fz: cameraDirection.z });
      guests = (crossings?.people ?? []).concat(transitPeople, trailLife.fliers);
      trafficView.update(surveyViewer, dt);
    } else trafficView.update(worldHold.focus(sceneFocus), mode === 'intro' || mode === 'flight' ? 0 : dt);
    showParked(sceneryViewer, parkedDirty);
    parkedDirty = false;
    // The host and cab reactions fade out when the player leaves the car.
    const onFootNow = Boolean(walking.player);
    if (voiceBudget && voiceBudget.onFoot !== onFootNow) {
      voiceBudget.setOnFoot(onFootNow);
      if (onFootNow) { radio?.cancelBreak(true); streetAudio?.silenceSpeech(); }
    }
    // In the fly-around view no line starts, and a line on air still ends on time.
    // Let the music and countdown lead. The guide can speak once the field is moving.
    // (and a mission has the word: a line on air ends, the next one waits)
    if (Boolean(missions()?.live?.()) !== missionOn) { missionOn = !missionOn; if (missionOn) radio?.cancelBreak(true); }
    // One voice at a time: a line from Dax or the street takes the air from the host, and he waits 8 s after it. The
    // music and the engine step back under every voice.
    if (streetAudio && radio) {
      const line = streetAudio.speaking() || Boolean(gunplay?.calling), now = audioContext.currentTime;
      if (line && !lineOnAir) radio.cancelBreak(true);
      if (line) lineEndedAt = now;
      lineOnAir = line;
      radio.duck(line);
      carSound?.duck(line || radio.onAir());
      storyVoices?.frame(race.launching());
    }
    if (mode !== 'intro' && !race.launching() && !lineOnAir && (audioContext?.currentTime ?? 0) - lineEndedAt > 8) radio?.update({x:car.x, z:car.z, driving:mode !== 'flight' && !walking.player && !missionOn, weather});
    streetcars.view(car);
    wharfCars.view(camera);
    streetcars.passengers(transitPeople, camera);
    const onCableNow = riding?.tram?.system === 'cable';
    cablecars.view(camera, dt, onCableNow ? { id: riding.tram.id, grip: riding.tram.gripman, figure: cameraMode === 'chase' } : null);
    cableAudio?.frame({ listener: camera.position, events: cablecars.events(), track: cablecars.trackDistance(camera.position.x, camera.position.z), aboard: onCableNow, muted });
    if ((engine || walking.player) && mode !== 'flight') {
      streetAudio?.environment(
        car,
        traffic.vehicles,
        promenade?.state.people ?? [],
        weather,
        cameraMode,
        seconds,
        dt, streetViewer, promenade?.state.passenger?.visible ? guests.concat(promenade.state.passenger) : guests,
        racePaused ? null : walking.player,
      );
    }
    // The car's own sound and its NOS: silent on foot, on a streetcar, in the air, and while the drive is paused (it keeps
    // its last speed then). No wind and no squeal (owner, 2026-12-03).
    const silent = mode === 'flight' || walking.player || riding?.tram || racePaused || trainer.onBike();
    carSound?.frame(silent ? null : engine, tireSound, car.grounded, wheelSpray);
    bikeSound?.frame({ on: trainer.onBike() && !muted && !racePaused && !walking.player, speed: Math.abs(car.speed), coasting: trainer.watts() < 5 });
    nosSound?.frame(silent ? null : race.nos());
    camera.getWorldDirection(cameraDirection);
    Object.assign(streetViewer,{x:camera.position.x,z:camera.position.z,fx:cameraDirection.x,fz:cameraDirection.z});
    if (mode === 'flight' || (mode === 'intro' && surveyViewer)) curbs.stream.update(sceneryViewer);
    groundCover.update(sceneryViewer,camera.position.y);
    goldenGatePark.update(camera.position);
    presidioForest.update(camera.position);
    parkLife(scene, terrainGround, dt, camera, { player: walking.player, car: rendered.car, onFoot: Boolean(walking.player), ride: riding?.record?.model, weather, knocks, promenade, sidewalk, unseen: airPhase.settling });
    missionLife(scene, camera);
    presidioGate(scene, camera);
    alamoSquare?.update();
    spill.update();
    wrecks.frame();
    pier39Garage(scene, camera.position);
    coitPlaza.update(camera.position);
    cityHall(scene, camera.position, camera, seconds);
    stepCrowds(camera, seconds, (x, z) => sidewalk(x, z) ?? ground(x, z));
    furniture?.update(camera.position);
    race.drawFans(dt, walking.player ?? rendered.car, furniture?.items());
    bikeShare?.update(camera.position);
    patio?.update(camera.position);
    rideLight = T.MathUtils.damp(rideLight, rideLightTarget, 2.4, dt);
    wharf?.update(camera, rideLight, seconds);
    street.hydrants?.update(camera.position);
    treeWells?.update(camera.position);
    cityLamps?.update(camera.position);
    curbs.updateWet(dt);
    runClub.update(dt,camera.position,gunplay?.active?gunplay.taken:undefined);
    streetFurniture.update(dt,camera.position);
    trailLife.update(dt,car,camera.position,promenade?.state.people ?? []);
    city.update(sceneryViewer, dt, camera, filmScenery ? filmScenery.tick : simTick, walking.player, filmScenery ? filmScenery.seconds : null);
    baths.update(seconds,camera);
    airTaxis(seconds,camera);
    updateBusinesses(sceneryViewer);
    updateNeighborhoodPaint(sceneryViewer);
    harbor?.update(sceneryViewer, seconds);
    harborGrade.update(sceneryViewer, dt);
    westBluff?.update(camera.position);
    marinaLandmarks?.update(camera.position);
    marinaHouses?.update(camera.position);
    presidioTerrace?.update(dt, walking.player ?? car, camera.position);
    greatHighway?.update(camera.position);
    arguello?.update(camera.position);
    upperMarket?.update(camera.position);
    highway?.update(camera.position);
    marinaRestaurants?.update(camera.position);
    haightStreet?.update(camera.position);
    chinatownStreet?.update(camera.position);
    pradoFrontages?.update(camera.position);
    for (const halls of [crissyBuildings, pier70, japanCenter]) halls?.update(camera.position);
    frontages?.update(camera.position);
    ballpark?.update(camera);
    if (ballpark) oraclePark(scene, camera.position, ballpark);
    southWaterfront.update(sceneryViewer, seconds, camera);
    ferries.update(sceneryViewer, seconds);
    chinaBasin.update(camera.position,seconds);
    missionBay.update(camera.position);
    caltrain.update(camera.position, seconds);
    rincon.update(camera.position);
    publicArt.update(camera.position,seconds); herbCaenArt?.update(camera.position,seconds);
    metro.view(camera.position);
    sky.update(dt, camera, seconds);
    liveReflection?.update(mirrorSky, dt); // (cars and glass mirror this sky)
    scene.environmentIntensity = T.MathUtils.damp(scene.environmentIntensity, reflectionIntensity, 2.4, dt);
    const ownGoal = globalThis.__fogPlayground?.goal() ?? null; // (the point the player set on the map, while it leads)
    markers(fare, fareTarget(fare), seconds, car, !ownGoal);
    promenade?.draw(rendered.car,dt,camera,guests,readyPeople && mode==='intro' && cityReady);
    // Street conversations belong to the walk. Never load clips for the grid or the race.
    const listen = onFootNow && mode === 'driver' && !muted && !document.hidden && $('options').hidden
      && audioContext?.state === 'running' && promenade && !race.locked() && !multiplayer?.racing() && !doorBusy();
    if (listen && !requestedVoices) {
      requestedVoices = true;
      import('./street-voices/entry.js').then(({ streetVoices }) => {
        overheard = streetVoices(audioContext, bus, promenade);
      }).catch(() => { /* Street ambience is optional offline. */ });
    }
    overheard?.frame(listen ? walking.player : null, streetViewer);
    const rider = promenade?.passenger();
    if (guest) cab.boarding.update(dt, { id: guest.id, mode: guest.in > 0 && guest.in < 1 ? guestDoor.mode : null, t: guest.in * guestDoor.seconds, groundY: rendered.car.y });
    else cab.boarding.update(dt, {
      id:rider?.id, mode:rider?.state==='boarding'?rider.entryMode:rider?.state==='exiting'?rider.exitMode:null,
      t:rider?.t ?? 0, groundY:rider?.y, handoff:promenade?.group.userData.passengerHandoff,
    });
    cab.driverDoor.update();
    if (riding?.view.driverDoor.active) {
      // (the hand that has the pulled driver's arm, then the player's own get-in)
      riding.view.driverDoor.setReach(takeover.reach());
      riding.view.driverDoor.update();
    }
    cab.occupants.update(dt, {
      driverSeated: !walking.player && !riding,
      steer: rendered.car.steer,
      riderId: guest ? guest.id : rider?.state==='leaving'||rider?.state==='gone' ? null : rider?.id,
      riderSeated: guest ? guest.in >= 1 : rider?.state === 'boarded',
    });
    riding?.view.occupants.update(dt, { driverSeated: !walking.player, steer: rendered.car.steer });
    staged?.view.occupants.update(dt, { driverSeated: false });
    // The driver of an occupied car: pulled out, down on the pavement, up, and away.
    takeover.frame(dt, { fast: hurryHeld(currentPad()), camera });
    try { gunplay?.frame(dt); } catch (error) { reportError('gunplay', error); }
    if (mode === 'intro' || mode === 'flight') { actTarget = null; actPromptView.hide(); }
    actMarker.show(markerAt(actTarget ?? guideCar), dt);
    if (mode === 'flight' && seconds-lastHud > .15) {
      $('flight-place').textContent = instruments.placeAt(flight.pose);
      lastHud = seconds;
    } else if (mode !== 'intro' && mode !== 'flight' && seconds - lastHud > 0.1) {
      if (!$('options').hidden) updateStreetView();
      document.body.classList.toggle('pad-in-hand', deviceInHand() === 'pad');
      const canHail = mode === 'driver' && !race.locked() && !dailyOn() && canRequestRider();
      if (!canHail) promenade?.clearHail();
      nearbyHail = canHail ? promenade?.streetHail(car, canLoad) : null;
      const hailButton = $('hail');
      // (with a fare the same button lets the rider out: on the screen while the car is slow)
      const canLetOut = mode === 'driver' && !race.locked() && !walking.player && !riding && (dailyOn() || Boolean(fareTarget(fare)));
      const slow = Math.hypot(car.speed, car.lateral) < (hailButton.hidden ? 4 : 6);
      const nearby = riderNear(nearbyHail);
      // (a computer has the key: there "Find a fare" goes while the car drives, so the road has few words. One question at a
      // time: while a mission or a challenge offers itself the button steps back, also beside a rider, until the car is slow)
      const asked = Boolean(globalThis.__fogLoops?.offering?.());
      hailButton.hidden = Boolean(fare?.calm && fareTarget(fare)) || !((canHail && (slow || !asked && (nearby || touchScreen.matches))) || (canLetOut && slow));
      hailButton.classList.toggle('let-out', canLetOut);
      const does = canLetOut ? dailyOn() ? 'End shift' : fare.phase === 'drop' ? 'Let rider out' : 'Cancel pickup' : nearby ? 'Pick up rider' : 'Find a fare';
      hailButton.textContent = touchScreen.matches && !canLetOut || deviceInHand() === 'pad' && !xForRider() ? does : withKey(does, 'E');
      const nearRide = nearbyRide();
      // The ride view of a sports car the walker stands beside loads ahead of the E key.
      // On foot within 30 m of a free sports car its ride view loads and warms up too, and beside
      // it the scene learns its lamps (night, fog, dusk): the walk up to the car hides the cost.
      const aheadRide = nearRide ?? (walking.player ? sportsNear(parked.cars, walking.player, 30) : null);
      if (aheadRide) rideView(aheadRide.model.id).then(view => { if (nearRide && view.warm.lightsDue && !warmViews.includes(view)) warmViews.push(view); }).catch(() => {});
      // Seat a driver in each occupied parked sports car near the viewer; drop the far ones.
      const viewer = worldHold.focus(walking.player ?? car);
      for (const v of occupiedCars) {
        if (!v.occupied || v.taken) continue;
        const d = Math.hypot(v.state.x - viewer.x, v.state.z - viewer.z);
        if (d < 90 && !takeover.has(v)) rideView(v.model.id).then(view => { if (v.occupied && !v.taken) takeover.seat(v, view.cabin); }).catch(() => {});
        else if (d > 130 && takeover.has(v)) takeover.unseat(v);
        else if (v.awake) takeover.place(v);
      }
      if (walking.player) {
        instruments.walking(walking.player, car, walking.canEnter(car) && !wrecks.wrecked(), walkingPlace(walking.player), ownGoal);
        if (nearRide && rideRefused?.id === nearRide.id && performance.now() < rideRefused.until) $('notice').textContent = 'No room to pull the driver out';
        else if (actTarget) $('notice').hidden = true;
        // (on the walk to a sports car's door no notice applies: not the taxi's distance either)
        else if (staged) $('notice').hidden = true;
      } else instruments.paint(
        car,
        pos,
        engine?.dash.gear ?? 0,
        engine?.dash.rpm ?? 850,
        autopilot ? 'autopilot' : mode,
        fare,
        ownGoal ? null : fareTarget(fare),
        finished,
        rider?.state, lastReceipt, signalWait, race.openingActive(), ownGoal,
      );
      const raceNote = walking.player || multiplayer?.racing() ? null : race.notice(touchDriving);
      if (raceNote) { $('notice').hidden = false; $('notice').textContent = raceNote; }
      else if (performance.now() < noRiderUntil && !walking.player && !fareTarget(fare)) { $('notice').hidden = false; $('notice').textContent = 'No rider here'; }
      cab.interior.update(car.speed, fare?.phase === 'drop' ? dollars(priceFare(fare)) : 'VACANT', engine?.dash.rpm);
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
      paintCash(shift.cents, performance.now() / 1000);
      document.querySelector('.shift-meter').classList.toggle('debt', shift.cents < 0);
      // (after 20 s at the wheel the two sticks need no words; on foot the left one says Walk again)
      $('touch').classList.toggle('learned', wheelSeconds > 20 && !walking.player);
      document.querySelector('.shift-label').textContent = walletLabel(shift.cents);
      $('ride-count').textContent=shift.rides+(shift.rides===1?' ride':' rides');$('ride-count').hidden=!shift.rides;
      updatePrompt();
      $('fare').disabled = !race.locked() && !dailyOn() && (Boolean(walking.player) || Boolean(riding) || lettingRiderOut());
      $('fare').textContent = race.locked()
        ? race.leaveLabel()
        : dailyOn()
        ? 'End shift'
        : lettingRiderOut()
        ? 'Passenger exiting'
        : fareTarget(fare)
          ? 'Cancel fare'
          : 'Start a fare';
      // (never over the road of a race, nor over a menu, a card, a note or what somebody says)
      districtName.frame({ name: instruments.districtAt(walking.player ?? car), at: walking.player ?? car, t: seconds,
        quiet: race.locked() || Boolean(multiplayer?.racing()) || !$('options').hidden || Boolean(document.querySelector(NAME_WAITS_FOR)) });
      lastHud = seconds;
    } else if (mode === 'intro') instruments.prepare(car); // (the small map's first sheet: the first picture after the press does not wait for it)
    $('hud').classList.toggle('launching', race.launching());
    if (mode !== 'intro' && mode !== 'flight') race.hud({ car, inCar: !walking.player && !riding?.tram, driving: mode === 'driver', blocked: raceStartBlocked() });
    else $('race-start').hidden = true;
    rockets?.below();
    // The player's own car is out of the menu's view: its eight large pictures and its programs were all used for the first
    // time in the first frame of a drive (a third of its 450 ms stop). The menu warms it up; a start ends that at once.
    if (!cabMet && mode === 'intro' && introMenu.ready && (!airPhase.settling || airPhase.programs || curtain.waits === QUIET)) { cabMet = true; if (!seesCab()) warmViews.unshift(cab); }
    cab.warm.outOfView = cabMet && mode === 'intro';
    const warming = warmViews[0], warmLights = Boolean(walking.player);
    warming?.warm.before(2, warmLights);
    // (air-perf 4) While the game waits for the city with the view held still (the menu, a race start's dark
    // screen) or the city map covers it, the picture is drawn 4 times a second, not every frame: the frame's time goes to the build.
    // (until a press has its answer, a frame that has built something leaves the picture to the next one)
    const drew = isAnswered() ? pictureDue() : airPhase.draws;
    if (drew) {
      lastSettleDraw = performance.now();
      photoFades = false;
      if (frameOnce) frameOnce.onceAFrame(() => sceneLook.render(scene, camera)); else sceneLook.render(scene, camera);
      if (canvasCovered()) { unseenLine?.sent(airPhase.unlisted?.()); unseenRest.took(performance.now() - lastSettleDraw); } else unseenLine?.clear();
      trainer.film(mode === 'driver' ? { canvas: renderer.domElement, dt: raw, phase: race.phase(), left: race.leftM(), speed: Math.max(0, car.speed) } : null); // (short clips for a rider's Strava: clips/)
      airPhase.sends = (airPhase.sends ?? 0) + 1; // (a question to the graphics process waits for a picture: air-perf/ready-made.mjs)
      // (what the player's car mirrors, from this frame's place: the paint shows it in the next picture)
      // (only a car with the paint that shows it: not a bike, a streetcar or a family car)
      const mirrorCar = rendered?.car ?? car, mirrorBody = (riding ? riding.view : cab).body;
      const mirrors = mirrorBody?.userData.scuffs && !trainer.onBike() && mode !== 'intro' && mode !== 'flight' && camera.position.distanceToSquared(mirrorCar) < 1600;
      carMirror.update(mirrors ? mirrorCar : null, { seconds, light: weather, own: mirrorBody });
      airPhase.leftOut?.picture();
    }
    if (!introMenu.ready && !rehearsal) {
      const walkIn=atBaths && !reviewCamera && !params.has('enter');
      if (readyHold && photoHides()) { curtain.close(); pictureStands(true); race.previewAll(); }
      markLoad('playable');
      introMenu.firstFrame(startSelectedMode);
      restBy = performance.now() + NEAR_ALONE_MS;
      // (the race takes its grid behind the picture, and counts when it is gone)
      earlyGrid?.finish((tapped, held) => {
        if (!sticky.startGrid()) return false;
        previous = performance.now(); // (the work of the press is not the race's time: its first picture has one step to do, not five)
        if (tapped && touchScreen.matches) engageTouch(true);
        for (const key of held) keys.add(key);
        return true;
      });
      if (walkIn && mode==='intro') startFromMenu((waited) => chooseMode('driver', true, waited));
      if (!curtain.closed) showGame();
    }
    // A player can leave the menu before distant districts have had a frame.
    // Finish those jobs while parked, keeping moving frames for nearby streets.
    const parkedDriver = mode === 'driver' && car.grounded && Math.hypot(car.speed, car.lateral) < .15 && !race.locked();
    // (the far districts read the whole city: they wait for it: load-time/start-area.mjs)
    // (a phone at Low: far districts only on approach, menu too: device-profile.mjs)
    // (behind the photo only the parts that it waits for, until it waits for the graphics chip alone)
    startQueue.pump(curtain.closed ? car : camera.position, (mode === 'intro' || mode === 'flight' || parkedDriver) && !pageQuality.handheld, !world.startArea && (!curtain.closed || onlyChip || HERE_M));
    // (air-perf 4) Is the city round the player complete? The menu's view stands still until it is, and a kept start begins.
    cityReady = worldReady.check();
    if (cityReady) stoodIn = weather;
    // The rest of the city takes its turn when the near street is built, and behind a picture when that has gone and the way of the
    // first half minute is ready: its arithmetic and its files would take their time.
    if (restBy && ((worldReady.waitingFor !== 'city' && !curtain.closed && !airPhase.ahead) || performance.now() > restBy)) { restBy = 0; if (world.startArea) upgradeWorld(); }
    if (mode === 'intro' && (cityReady || curtain.waits === QUIET) && !document.hidden) readySound();
    if (race.movesPlayer()) closeCurtain();
    const busyAhead = airPhase.ahead ? airPerf?.busyAhead?.() ?? null : null;
    // (behind the picture its time is over only when that waits for no program either, or when the line proves too slow for it)
    const making = curtain.closed && airPhase.way && airPerf?.makesPrograms?.() ? airPerf.madeLeft() : 0;
    const slow = curtain.closed && slowLine();
    if (airPhase.ahead && (!busyAhead || slow || (performance.now() > aheadUntil && !making))) { airPhase.ahead = false; wayMade = curtain.closed && !slow; }
    // (the city waits a moment to see whether something else comes: the full models come in that time already)
    const calm = cityReady || worldReady.waitingFor === null;
    if (!curtain.closed) fullSince = 0; else if (calm) fullSince ||= performance.now();
    const full = calm && airPhase.way && performance.now() - fullSince < FULL_WAIT_MS ? airPerf?.busyFull?.() ?? null : null;
    // On a first visit the browser still makes the programs of the drive then. Nobody sees its stops behind the picture, so the way
    // of the first half minute has its turn there as long as the start is young; what is left is made while the race counts.
    const makes = curtain.closed && airPhase.way && airPerf?.makesPrograms?.(), young = makes && wayBehindPoster({ now: performance.now(), asked: askedAt(), slow });
    if (young && (calm || worldReady.here) && !full && !airPhase.ahead && !wayMade) goAhead(askedAt() + MADE_BY_MS);
    const along = makes && staysForPrograms({ now: performance.now(), asked: askedAt(), awaited: airPerf.madeLeft(), left: airPerf.madeLeft(true), ahead: airPhase.ahead }) ? 'first stretch' : null;
    onlyChip = wayMade && along !== null;
    if (curtain.step(race.gridWaits() ?? (photoFades ? 'photo' : full ?? along ?? (cityReady ? null : worldReady.waitingFor ?? QUIET)), raw * 1000, curtain.closed && airPhase.leftOut?.lacks(camera) ? 'view' : null, curtain.closed ? arrived() : null, drew)) showGame();
    if (curtain.closed) airPerf?.madeRests?.(!curtain.building); // (it goes after a few smooth frames)
    airPhase.settling = readyHold && (curtain.building || (!cityReady && (mode === 'intro' || hopHeld)));
    if (mode === 'intro') {
      menuPan.hold(readyHold && !cityReady);
      if (readyHold && !startHold.waiting && $('load-status').hidden === menuSaysLoading(null)) showStartHold(null);
      const kept = startHold.take();
      if (kept) chooseMode(kept, true, true);
    }
    if (warming) {
      warming.warm.after();
      if (warming.warm.done && !(warmLights && warming.warm.lightsDue)) warmViews.shift();
    }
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
        perf.title = rendererName;
        lastStat = ms;
        intervals = [];
      }
    }
  }
  document.addEventListener('visibilitychange', () => {
    setLevel();
    if (document.hidden) overheard?.stop();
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
  // (?perf only) the scene and renderer for the frame test's scene counts (scripts/qa/waterfront/frame-test.mjs)
  if (perf) window.__fcFrameTest = { scene, renderer, frameOnce, Mesh: T.Mesh, Paint: T.MeshBasicMaterial, Target: T.WebGLRenderTarget }; // (the last three: scripts/qa/waterfront/start-view.mjs)
  // (the live smoke test, scripts/qa/waterfront/smoke.mjs, reads this on the plain address, where ?perf hooks are off)
  window.__waterfrontStatus = () => ({ mode, menuOpen: !$('options').hidden });
  if (perf)
    window.__waterfront = Object.freeze({
      // Test hooks (?perf only, waterfront/any-car): put the walker on a clear spot; list the
      // parked family cars, slow traffic cars and streetcars near a point.
      placeWalker(x, z, heading = 0, force = false) {
        if (!walking.player || doorBusy() || doorWalk) return false;
        const at = walking.standAt(car, x, z, heading) ?? (force ? { ...walking.player, x, z, y: ground(x, z), heading, speed: 0 } : null);
        if (at) walking.begin(at);
        return Boolean(at);
      },
      vehiclesNear(x, z, r = 120) {
        const d = (v) => Math.hypot(v.state.x - x, v.state.z - z), size = (m) => [m.lengthM ?? m.dimensions.lengthM, m.totalWidthM ?? m.dimensions.halfWidth * 2];
        return {
          parked: parked.cars.filter(v => !v.taken && d(v) < r).map(v => ({ id: v.id, model: v.model.id, sports: Boolean(v.model.sports), x: v.state.x, z: v.state.z, y: v.state.y, heading: v.state.heading, halfWidth: v.model.dimensions.halfWidth, size: size(v.model), d: d(v) })).sort((a, b) => a.d - b.d),
          // (cars that came after the start, each drawn by its own view: left by the player, or a won car set down by the taxi)
          strays: strays.filter(st => d(st.record) < r).map(({ record: v }) => ({ id: v.id, model: v.model.id, sports: Boolean(v.model.sports), x: v.state.x, z: v.state.z, y: v.state.y, heading: v.state.heading, halfWidth: v.model.dimensions.halfWidth, size: size(v.model), d: d(v) })).sort((a, b) => a.d - b.d),
          traffic: traffic.vehicles.filter(v => !v.taken && v.active && d(v) < r).map(v => ({ id: v.id, model: v.model.id, x: v.state.x, z: v.state.z, heading: v.state.heading, speed: v.state.speed, halfWidth: v.model.dimensions.halfWidth, size: size(v.model), d: d(v), wait: v.wait ?? null })).sort((a, b) => a.d - b.d),
          kerb: city.streetLife.kerbCarsNear({ x, z }, r).map(k => ({ id: k.id, model: k.modelId, x: k.x, z: k.z, y: k.y, heading: k.heading, halfWidth: k.model.dimensions.halfWidth, size: size(k.model), d: Math.hypot(k.x - x, k.z - z) })).sort((a, b) => a.d - b.d),
          streetcars: streetcars.state.cars.map(c => ({ id: c.id, ...(({ x, z, y, heading, tx, tz, v, mode }) => ({ x, z, y, heading, tx, tz, v, mode }))(streetcars.pose(c.id)) })),
          cablecars: cablecars.state.cars.map(c => ({ id: c.id, ...(({ x, z, y, heading, tx, tz, v, mode, s }) => ({ x, z, y, heading, tx, tz, v, mode, s }))(cablecars.pose(c.id)) })),
        };
      },
      // (people, waterfront/promenade/personal-space.mjs) everyone the last pass keeps apart near (x, z), and the car
      // outlines they are kept out of: pairs closer than `gap`, people inside a car, and how many cars were near
      // (0 cars: the check measured nothing; traffic comes once the city has settled). `places`: each person's
      // [id, x, z, speed, kind].
      /** People within r m of (x, z), by default of the player (on foot or in the cab): pairs closer than gap, who
       * stands inside a car, and with places = true each one's [id, x, z, speed, kind, heading]. */
      peopleApart(x, z, r = 40, gap = .4, places = false) {
        if (!Number.isFinite(x) || !Number.isFinite(z)) { const me = walking.player ?? car; x = me.x; z = me.z; }
        const at = { x, z }, list = peopleToPart(at, partGroups).filter(p => !p.fall && !p.seated && !p.aboard && p.visible !== false && Math.hypot(p.x - x, p.z - z) < r);
        const cars = carsToPart(at), pairs = [], inside = [];
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const a = list[i], b = list[j]; if ((a.y === undefined || b.y === undefined || Math.abs(a.y - b.y) < 1.5) && Math.hypot(a.x - b.x, a.z - b.z) < gap) pairs.push([a.id, b.id, +Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)]); }
        for (const p of list) for (const c of cars(p.x, p.z)) { const dx = p.x - c.x, dz = p.z - c.z; const inBox = c.r !== undefined ? Math.hypot(dx, dz) < c.r : Math.abs(dx * Math.sin(c.heading) - dz * Math.cos(c.heading)) < c.hl && Math.abs(dx * Math.cos(c.heading) + dz * Math.sin(c.heading)) < c.hw; if (inBox) inside.push(p.id); }
        const carsNear = new Set(); for (let gx = -r; gx <= r; gx += 6) for (let gz = -r; gz <= r; gz += 6) for (const c of cars(x + gx, z + gz)) carsNear.add(c);
        return { people: list.length, pairs, inside, cars: carsNear.size, on: keepPeopleApart, ...(places ? { places: list.map(p => [p.id, +p.x.toFixed(2), +p.z.toFixed(2), +(p.groundSpeed ?? p.v ?? 0).toFixed(2), promenade?.state.people.includes(p) ? 'crowd' : ['crosswalk', 'lagoon', 'shop', 'resident', 'other'][partGroups.findIndex(g => g?.includes(p))] ?? '?', +(p.heading ?? 0).toFixed(3)]) } : {}) };
      },
      // The streets as the game has them (world.mjs moves some of roads.json's): [{ a, b, name, kind, widthM, points }].
      objectsAt: (x, z, y) => nearbyObjects({ x, z, y }),
      roadEdges: () => roads.edges.map(({ a, b, name, kind, widthM, points }) => ({ a, b, name, kind, widthM, points })),
      // Race test hooks: Dax's base pace and the game's own route driving for the player's car;
      // advance(n) runs n sim ticks at once (the frame loop waits).
      raceTest: (options) => race.test(options),
      // (the trainer: the simulated trainer's watts, e.g. trainer.simulate({ watts: 130 }), and what the ride is doing)
      trainer: Object.freeze({ simulate: (next) => trainer.simulate(next), clips: () => trainer.clips(), info: () => trainer.info() }),
      // (rockets in races: what they did, and the fire button for a test)
      // (guns and robots: what is going on, the keys, a shot, and where the sight points)
      guns: Object.freeze({ info: () => gunplay?.info() ?? null, people: () => gunplay?.test.people() ?? [], lookAt: (x, y, z) => gunplay?.test.lookAt(x, y, z), key: (k) => gunplay?.key(String(k)) ?? false, fire: () => gunplay?.test.fire(), aim: (yaw, pitch = 0) => gunplay?.test.aim(yaw, pitch), hurt: (n) => gunplay?.test.hurt(n), move: (id, x, z) => gunplay?.test.move(id, x, z), part: (id, part) => gunplay?.test.part(id, part), night: (s) => gunplay?.test.night(s) ?? false,
        robots: () => (gunplay ? [...gunplay.test.state.robots.values()].map((r) => ({ id: r.id, x: r.x, y: r.y, z: r.z, phase: r.phase, morph: r.morph, hp: r.hp, lost: r.lost, fire: r.fire })) : []) }),
      rockets: Object.freeze({ info: () => rockets?.info() ?? null, fire: () => rockets?.trigger(), rivalFire: () => rockets?.rivalFire() ?? null }),
      // The tyre contact the car step reads at points [x, z]: ground, tireHeight and its parts (the
      // side-street curbs streamed around `at` [x, z]; 'car' streams them back around the car).
      surfaceProbe(points, at = null) {
        if (at) curbs.stream.prime(at === 'car' ? car : { x: at[0], z: at[1], heading: 0, speed: 0, lateral: 0 });
        return points.map(([x, z]) => [ground(x, z), tireHeight(x, z), curbs.contact(x, z), streetcars.contact(x, z), surface.height(x, z)]);
      },
      // The drawn surface's height at points [x, z]: the highest mesh within 0.5 m of the ground there.
      drawnHeight(points) {
        const ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0); ray.camera = camera;
        return points.map(([x, z]) => {
          const g = ground(x, z);
          ray.set(new T.Vector3(x, g + 0.5, z), down); ray.far = 1.5;
          return ray.intersectObjects(scene.children, true).filter(h => h.object.visible !== false && !h.object.isSprite)
            .map(h => [+h.point.y.toFixed(3), h.object.name || h.object.parent?.name || '', h.object.isInstancedMesh ? 'i' : 'm']);
        });
      },
      // Put the player's car at (x, z) facing `heading`, rolling at `speed` (driving tests).
      // (people knocked over, tumble.mjs) each fallen person's joints [x, y, z] and phase, for the check that nobody lies
      // in the asphalt (compare with drawnHeight under each joint).
      // (the floor a knocked-over person of base height `base` lies on, promenade/crowd.mjs fallFloor; null without people)
      fallFloor: (points, base = 0) => promenade ? points.map(([x, z]) => fallFloor(promenade.state, x, z, base)) : null,
      fallen: () => [...(promenade?.state.people ?? []), ...(promenade?.state.others ?? []), ...guests].filter(w => w.fall?.points).map(w => ({ id: w.id, phase: w.fall.phase, kind: w.fall.kind, points: w.fall.points.map(p => [+p[0].toFixed(3), +p[1].toFixed(3), +p[2].toFixed(3)]) })),
      placeCar(x, z, heading, speed = 0, feet = ground(x, z)) { if (!recoverCab({ x, z, heading, y: highwayLevel(x, z, feet, ground(x, z)) })) return false; car = { ...car, speed }; previousCar = car; return true; },
      // The route the cab follows now (a booked fare's, a waypoint's, or the start's own): its pose `s` metres along,
      // in its lane or `offset` m right of its middle, with the street's numbers there. For a test driver that
      // follows the arrows (scripts/qa/waterfront/playthrough).
      routeAt(s, offset) {
        const lane = navigation.lane(s), e = navigation.street(s);
        return { ...navigation.at(s, offset ?? lane), lane, width: e.width, lanes: e.lanes ?? null, oneway: Boolean(e.oneway), name: e.name };
      },
      // Frame-by-frame film (waterfront/foot-moves): film({ clock: true }) holds the sim until
      // tick(seconds) hands the next frame its time; film({ side: [dx, dz], dist, y, lookY }) films the walker from there; with takeover: true it films the pulled-out driver (heights over his ground).
      film(options = null) {
        filmClock = options?.clock ? { pending: 0 } : null;
        if (filmClock && options.scenery === true && surveyViewer && mode === 'intro') {
          filmClock.scenery = createFilmScenery(traffic, crossings, promenade);
        }
        filmCam = options?.side ? { dx: options.side[0], dz: options.side[1], dist: options.dist ?? 6, y: options.y ?? 1.4, lookY: options.lookY ?? 1, car: Boolean(options.car), takeover: Boolean(options.takeover), side: options.side, robot: options.robot ?? null, past: options.past ?? [0, 0] } : null;
        if (filmCam) { camera.fov = options.fov ?? 50; camera.updateProjectionMatrix(); }
        return true;
      },
      tick(seconds) { if (filmClock) filmClock.pending += seconds; return Boolean(filmClock); },
      advance(n = 60) {
        for (let i = 0; i < n && mode !== 'intro' && mode !== 'flight'; i++) { previousCar = car; previousSprings = suspension; walking.tick(); step(); }
        accumulator = 0;
        return simTick;
      },
      reviewPose: (p) => { reviewCamera = { eye: p.slice(0, 3), target: p.slice(3, 6), fov: p[6] }; if (surveyViewer) Object.assign(surveyViewer, { x: p[0], z: p[2] }); return Boolean(surveyViewer); }, // postcards.mjs: move the review camera
      info: () => ({
        mode,
        race: { ...race.info(), tune: tuneSwitch, raceTune: Boolean(tuneNow()) },
        ghost: ghosts?.info() ?? null,
        carMirror: carMirror.info(),
        multiplayer: multiplayer?.info() ?? null,
        walkingBody: walking.ready,
        onFoot: walking.player && {...walking.player, eyeLevel, avatarVisible:walking.visible && !eyeLevel, move:walking.move, movePrompt:movePromptLabel, movePromptShown:!movePromptView.hidden},
        vehicle: riding?.record.model.id ?? ownCar,
        anyCar: { target: actTarget ? { kind: actTarget.kind, d: +actTarget.d.toFixed(2), id: actTarget.v?.id ?? actTarget.tram?.id ?? null, name: actTarget.name ?? null } : null,
          guide: guideCar ? { kind: guideCar.kind, d: +guideCar.d.toFixed(2), name: guideCar.name ?? null } : null,
          prompt: actPrompt.label, promptShown: !actPromptView.el.hidden, action: actPrompt.action, marker: actMarker.group.visible,
          riding: riding ? (riding.tram ? 'tram' : riding.view.family ? 'family' : 'sports') : null, record: riding?.record.id ?? null,
          drive: riding?.view.drive ? { ...riding.view.drive, dimensions: undefined } : null,
          tram: riding?.tram ? { ...riding.tram, pose: (riding.tram.system === 'cable' ? cablecars : streetcars).pose(riding.tram.id) && (({ x, z, v, mode, hold, s, leg }) => ({ x, z, v, mode, hold, s, leg }))((riding.tram.system === 'cable' ? cablecars : streetcars).pose(riding.tram.id)) } : null,
          bells: bellCount, taken: takenCount, kerbTaken: kerbCount, strays: strays.map(st => ({ id: st.record.id, x: st.record.state.x, z: st.record.state.z })), walkOffs: walkOffs.info(),
          walkButton: $('walk').textContent, hint: Boolean(document.getElementById('act-hint')) },

        taxiParked: taxiPark ? { ...taxiPark.car } : null,
        nearRide: nearbyRide()?.id ?? null,
        rideOccupants: riding?.view.occupants.info(),
        sportsCars: parked.cars.filter(v => v.model.sports).map(v => ({ id: v.id, model: v.model.id, x: v.state.x, y: v.state.y, z: v.state.z, heading: v.state.heading, taken: Boolean(v.taken), show: Boolean(v.show), occupied: Boolean(v.occupied), seed: v.seed >>> 0, name: v.model.name ?? v.model.id })),
        takeover: {...takeover.info(), seated: takeover.seated(), staged: staged?.record.id ?? null, walkingToDoor: Boolean(doorWalk?.ride), rideDoor: riding?.view.driverDoor.info() ?? null},
        cameraMode,
        fallenProps: street.breakables.count()+southWaterfront.fallenLamps(), knocks: knocks.info(car), wrecks: wrecks.info(),
        weather,
        car: { ...car }, lostNumbers,
        rendered,
        waterCrash: waterCrash.info(), resetHint: resetHint.info(), controlHints: controlHints.info(), controlBar: controlBar.info(), horn: hornHeld,
        controls: { ...lastInput },
        braking,
        suspension: { ...suspension },
        autopilot: autopilot && { name: autopilot.name, stop: { ...autopilot.stop }, left: Math.max(0, autopilot.stop.s - pos.s) }, autopilotEnded,
        routeMetres: pos.s,
        routeLength: navigation.length,
        tourLeg:leg,
        crossTrack: pos.dist,
        phase: fare?.phase,
        earnings: meter.read(), lastReceipt,
        // (the booking's id: the wallet's line for the fare is kept under it, earnings.recent[tripId])
        tripId: fare?.tripId,
        fareKerb: fareKerb.info(),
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
        ballpark: ballpark?.info() ?? null,
        southWaterfront: southWaterfront.info(),
        publicArt: { ...publicArt.info(), herbCaen: herbCaenArt?.info() ?? null },
        radio: radio?.status(),
        voice: voiceBudget?.info() ?? null,
        engineSound: carSound?.info() ?? null,
        trainer: trainer.info(),
        nosSound: nosSound?.info() ?? null,
        storyVoices: storyVoices?.info() ?? null,
        speechSynthesisSpeaking: Boolean(globalThis.speechSynthesis?.speaking),
        harbor: harbor?.info() ?? null,
        harborReflection: sky.harborReflection?.info(),
        harborGrade: harborGrade.info(),
        marinaLandmarks: marinaLandmarks?.info() ?? null,
        marinaHouses: marinaHouses?.info() ?? null,
        restaurants: marinaRestaurants?.info() ?? null,
        haight: haightStreet?.info() ?? null,
        chinatown: chinatownStreet?.info() ?? null,
        pradoFrontages: pradoFrontages?.info() ?? null,
        crissyBuildings: crissyBuildings?.info() ?? null, presidioTerrace: presidioTerrace?.info() ?? null, realHalls: [pier70?.info() ?? null, japanCenter?.info() ?? null],
        presidio: frontages?.info() ?? null,
        streetcars: streetcars.info(),
        cablecars: { ...cablecars.info(), audio: cableAudio?.info() ?? null },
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
        cityLoad: (({ tiles, far, landmarks, landmarksMissing, ferryStage, settled }) => ({ tiles, far, landmarks, landmarksMissing, ferryStage, settled: settled && (startQueue.pending() === 0 || pageQuality.handheld), /* (a phone builds far districts only on approach) */ startQueue: startQueue.info(),
          drawn: scene.getObjectByName('waterfront-city')?.children.filter(o => o.name.startsWith('tile:')).map(o => o.name.slice(5)) ?? [] }))(city.info()),
      }),
    });
  // The sticky loop (waterfront/sticky): the opening race, the fare run, ride along help.
  await pause();
  const sticky = attachSticky({ $, race, openingAt, meter, roads, params, touch, touchScreen, board: profile?.client ?? null, get: () => ({ mode, car, view: viewHeading(camera.matrixWorld.elements), fare, target: fareTarget(fare), receipt: lastReceipt, walking: walking.player, trainerPad: trainer.dpad(), touringBaths: touringBaths(walking.player), hail: nearbyHail, waiting: waitingFor, rider: promenade?.passenger()?.state,
    road: { heading: navigation.at(pos.s).heading, d: pos.d, lane: navigation.lane(pos.s) }, vehicles: traffic.vehicles, menuOpen: !$('options').hidden }),
    act: { chooseMode, closeMenu: () => menu(false), launchByTouch: () => engageTouch(true), requestRider, nextRider: () => { if (canRequestRider() && !dailyOn()) acceptHail(null); }, reserveParkRide, startParkRide, place: (p) => recoverCab({ ...p, y: ground(p.x, p.z) }), along: (d) => navigation.at(Math.min(navigation.length - 5, pos.s + d), navigation.lane(Math.min(navigation.length - 5, pos.s + d))) } });
  await pause();
  // Lively fares (waterfront/lively-fares): the rider's line, the meter's flourish, the tip, the rating, the next arrow.
  attachLivelyFares({ params, get: () => ({ mode, fare, rider: promenade?.passenger()?.state, target: fareTarget(fare) }) });
  made.bumps(attachBumps({ params, get: () => ({ mode, fare, walking: walking.player }), sound: () => streetAudio, speaking: () => storyVoices?.speaking() ?? streetAudio?.speaking() }));
  // Trailer shots (waterfront/trailer, ?trailer=<id>): a staged shot and its camera; nothing without the parameter.
  // (load-time T2: the trailer code loads only for a trailer shot; attachTrailer does nothing without one)
  if (params.has('trailer')) (await import('./trailer/index.js')).attachTrailer({ scene, camera, race, params, ground, parked, traffic, streetLife: city.streetLife, hydrants: street.hydrants, people: promenade, get: () => ({ mode, car, rendered: rendered?.car, seconds, simTick }),
    act: { chooseMode, place: (p) => { if (!recoverCab({ ...p, y: ground(p.x, p.z) })) return false; if (p.speed) { car = { ...car, speed: p.speed }; previousCar = car; } return true; } } });
  await pause();
  // The daily shift (waterfront/daily): the same 3 fares and race for every player today, the streak.
  jump.cablecar = attachCablecarJump({ params, scene, camera, ground, cablecars, roads, traffic, parked, streetLife: city.streetLife, taxiView: () => cab, obstacles: (p) => nearbyObjects(p), get: () => ({ car: rendered?.car ?? car, lift: cab.occupants.driverLift }), place: (p) => recoverCab(p),
    createDaxView: () => loadCab(true, 'riptide-spider').then(v => { v.setReflection(env); v.setWeather(WEATHER_CHOICES[weather].lamps, weather, { instant: true }); return v; }),
    createCarView: (m) => loadCab(m !== 'taxi-sedan', m === 'taxi-sedan' ? null : m).then(v => { v.setReflection(env); v.setWeather(WEATHER_CHOICES[weather].lamps, weather, { instant: true }); return v; }) });
  await pause();
  attachDaily({ $, scene, race, meter, roads, ground, params, get: () => ({ mode, car, walking: walking.player, vehicles: traffic.vehicles, menuOpen: !$('options').hidden }), act: { chooseMode, place: (p) => recoverCab({ ...p, y: ground(p.x, p.z) }) } });
  if (startRide) await enterRide(startRide, true);
  await pause();
  applyWeather(true);
  runRecord.note({ mode, weather });
  addEventListener('pageshow', (event) => { if (event.persisted) runRecord.begin({ mode, weather, quality: runQuality }); });
  setInterval(() => runRecord.beat({ mode, weather, racing: race.racing() }), CRASH_REPORT.beatMs);
  if (flightStart) startFlight(flightStart);
  await pause();
  // The postcard album and photo mode (waterfront/album): globalThis.__album.open() opens it.
  attachAlbum({ $, renderer, scene, camera, meter, ground, menu, get: () => ({ mode, car, walker: walking.player, flight: mode === 'flight' ? flight.pose : null, weather, weatherLabel: WEATHER_CHOICES[weather]?.label }) });
  // Playground (waterfront/playground): jumps, trials, deliveries, drift zones, traps, photo hunts.
  await pause();
  attachPlayground({
    scene, roads, world, ground, camera, race, geography: { world, roads, districts, boundary },
    get: () => ({
      mode, car, walking: walking.player, riding: riding ? (riding.tram ? 'tram' : 'car') : null,
      fare, menuOpen: !$('options').hidden, cameraMode, eyeLevel: eyeLevel || walking.riding, autopilot, autopilotEnded,
    }),
    act: {
      letGo, callOffPickup, city: hopCity, picture: startPicture, closeMenu: () => menu(false),
      drive: startAutopilot,
      cancelDrive: () => { if (autopilot) chooseMode('driver'); },
      place: (p, { keepDriving } = {}) => { waterCrash.reset(); return recoverCab({ ...p, y: ground(p.x, p.z) }, { keepDriving }); },
      // (waterfront/wild: an animal throws the car, and its steps shake the view)
      kick: k => { wildKick = k; }, push: p => { if (wildPushes.length < 8) wildPushes.push(p); }, near: p => nearbyObjects(p), jolt: a => { chase.jolt = Math.max(chase.jolt ?? 0, a); },
      travel(x, z) {
        const pose = recoveryPose({ x, z }, roads, world, ground, nearbyObjects);
        if (!pose) return false;
        waterCrash.reset();
        return recoverCab(pose);
      },
    },
  });
  await pause();
  // The loops (waterfront/loops): the cabbie rank, gigs, free-roam flow, streets driven, relics. A separate chunk, loaded
  // when the browser is idle after the start: nothing of it is on the way to the first frame.
  const loopsCtx = { $, scene, camera, renderer, roads, world, ground, race, meter, params, storage: store, menu, touchScreen,
    // (hawk-hill/: is the player on the road bike, and put them on it)
    trainer: { onBike: () => trainer.onBike(), setBike: on => { if (!on || canBike()) trainer.setBike(on); } }, geography: { world, roads, districts, boundary }, audio: () => streetAudio,
    get: () => ({ mode, car, walking: walking.player, riding: riding ? (riding.tram ? 'tram' : 'car') : null, vehicle: riding?.record?.model?.id ?? 'taxi', fare,
      menuOpen: !$('options').hidden, cameraMode, autopilot: Boolean(autopilot), vehicles: traffic.vehicles, weather, simTick,
      // (on a streetcar or a cable car: which one, and at a cable car's grip the grip, the brake and the bells rung)
      tram: riding?.tram ? { id: riding.tram.id, system: riding.tram.system === 'cable' ? 'cable' : 'street', gripman: Boolean(riding.tram.gripman),
        grip: Boolean(riding.tram.grip), brake: Boolean(riding.tram.brake), bells: bellCount } : null }),
    cablecars,
    // (for what happens in the street, street-events/: the drawn road's height, what the car throws about, the traffic, the people near a
    // point, and all that stands or moves within 11 m of it: parked cars, walls, people, as circles)
    floor: streetFloor, knocks, traffic, people: point => nearbyObjects(point).filter(o => o.person), standing: point => nearbyObjects(point),
    // (the story's Robot night, missions/: is it in this game, is it on, begin it, and how one ended)
    night: gunplay && { here: () => gunplay !== null, on: () => gunplay.night, begin: () => gunplay.beginNight(), ended: (fn) => gunplay.onNight(fn) },
    act: { letGo, easeOff: () => { easeUntil = simTick + EASE_S * 60; }, hold: (on = true) => { heldStill = Boolean(on); }, place: p => { waterCrash.reset(); return recoverCab({ ...p, y: ground(p.x, p.z) }); },
      // (missions/: the camera stands at { x, y, z } and looks `to` a point, until it is given back with null; where somebody gets in)
      shot(at) { const was = sceneShot; sceneShot = at; if (was?.to && !at?.to) { chase.high = at?.high ?? 0; chase.near = at?.near ?? 0; chase(car, 0, true); } }, door: () => curbsideDoorPoint(car, promenade?.state.doorMove?.stance ?? BOARD.stance), riderReady: id => cab.boarding.ready(id),
      // (missions/bomb: a gate that makes the car faster, up to `most` m/s, with a boost's fire: only for a car on its wheels, with the player at its wheel)
      boost(dv, most) { if (mode !== 'driver' || walking.player || riding?.tram || !car.grounded || car.speed >= most) return false; car = { ...car, speed: Math.min(most, car.speed + dv) }; race.flare(.12); return true; },
      // (missions/getaway: flat tires after a spike strip. The car is held under `most` m/s, losing at most `dv` of it a tick, its nose
      // wanders by `wobble` rad/s and the view shakes by `shake`)
      drag(most, dv, wobble = 0, shake = 0) { if (mode !== 'driver' || walking.player || riding?.tram) return false; car = { ...car, speed: car.speed > most ? Math.max(most, car.speed - dv) : car.speed, yawRate: (car.yawRate ?? 0) + (car.grounded ? wobble : 0) }; if (shake) chase.jolt = Math.max(chase.jolt ?? 0, shake); return true; },
      // (waterfront/wild: an animal throws the car, and its steps shake the view)
      kick: k => { wildKick = k; }, push: p => { if (wildPushes.length < 8) wildPushes.push(p); }, near: p => nearbyObjects(p), jolt: a => { chase.jolt = Math.max(chase.jolt ?? 0, a); },
      travel(x, z) { const pose = recoveryPose({ x, z }, roads, world, ground, nearbyObjects); if (!pose) return false; waterCrash.reset(); return recoverCab(pose); },
      // (a mission's own boat or road: setOuting)
      outing: setOuting } };
  const loadLoops = () => import('./loops/index.js').then(m => m.attachLoops(loopsCtx)).catch(error => console.warn('[loops]', error));
  // (the Hawk Hill ride, hawk-hill/: a few kilobytes until a rider comes near the bridge's south end)
  const loadHawkHill = () => import('./hawk-hill/index.js').then(m => m.attachHawkHill(loopsCtx)).catch(error => console.warn('[hawk hill]', error));
  const loadStoryVoices = () => import('./story-voices/index.js').then(m => {
    storyVoices = m.attachStoryVoices({ audio: () => streetAudio, radio: () => radio, caption: { show: race.showLine, hide: race.hideLine }, busy: race.lineUp, clock: () => performance.now() / 1000 });
  }).catch(error => console.warn('[story voices]', error));
  const loopsWhenIdle = () => { if (globalThis.requestIdleCallback) requestIdleCallback(loadLoops, { timeout: 5000 }); else setTimeout(loadLoops, 1500); storyVoicesWhenDriving(); setTimeout(loadHawkHill, 2000); };
  const storyVoicesWhenDriving = () => (mode === 'intro' ? setTimeout(storyVoicesWhenDriving, 1000) : loadStoryVoices());
  // (on the staged start the loops wait for the rest of the city, at most a minute: their places outside the start area
  // need its ground and buildings, and their start then does not share the frames of the world upgrade)
  whenStands(() => {
    if (!world.startArea) { loopsWhenIdle(); return; }
    const until = performance.now() + 60000;
    const whenWhole = () => (!world.startArea || performance.now() > until) ? loopsWhenIdle() : setTimeout(whenWhole, 500);
    whenWhole();
  });
  airPhase.heights = createHeightRest({ tiles: world.tiles, at: () => camera.position, ready: () => !world.startArea, off: params.get('heightRest') === '0' });
  // The rest of the street tiles after the first frame (load-time/start-area.mjs). The full world moves into
  // the same world object, Maps and tile list; the far districts wait for it (startQueue.pump above).
  let worldUpgrade = null, upgradeTries = 0, worldRefreshing = false;
  function upgradeWorld() {
    if (worldUpgrade || !world.startArea) return worldUpgrade;
    markLoad('rest-asked');
    worldUpgrade = fullWorld().then(async () => {
      markLoad('full-world');
      // The walking grid, maps and street layers still read the full world: 'pending' stays true until they have.
      worldRefreshing = true;
      try {
        await startQueue.job('after the whole city', afterFullWorld());
        await city?.streetLife?.refreshData?.();
        await city?.reloadStreetDetail?.();
      } finally { worldRefreshing = false; }
      markLoad('full-world-done');
    }, error => {
      // Without the rest there are no buildings to hit outside the start area, and no far districts:
      // keep trying while the page is open (2 s, 4 s, ... then every 30 s).
      console.warn('The rest of the city could not load', error);
      worldUpgrade = null;
      setTimeout(upgradeWorld, Math.min(30000, 2000 * ++upgradeTries));
    });
    return worldUpgrade;
  }
  function* afterFullWorld() {
    // Far parked slots were checked against the start-area buildings: keep the cars today's start keeps.
    const parkedNow = new Set(createParked(world, roads, route, parking, parkedLevel()).cars.map(v => v.id));
    parked.retire(id => parkedNow.has(id));
    yield;
    // The walking grid copies the world's building cells: the same sites again, into the same objects.
    if (footWorld !== world) yield* walkingWorldSteps(world, footSites, footWorld);
    yield;
    yield* instruments.refreshWorld();
    yield;
    race?.worldChanged();
    yield;
    // The citywide street tables (when they came after the start-area ones): the layers that read them read again.
    const repainted = yield* junctionLegs(markings).refresh();
    yield;
    yield* curbs.stream.refreshSteps();
    yield;
    yield* updateNeighborhoodPaint.refresh(repainted);
    yield* junctionTop.refresh();
    paving.refresh();
    yield;
    furniture?.refresh();
    bikeShare?.refresh();
    street.hydrants.refresh();
    renewStops();
  }
  window.__fcStartArea = { info: () => ({ staged: stagedStart, pending: Boolean(world.startArea) || worldRefreshing, tries: upgradeTries, misses: startAreaMisses?.() ?? null }), upgrade: upgradeWorld };
  markLoad('built');
  // What parts of the first picture work out once and keep (the heights under the parks' trees, the fans of the race): behind the start menu each of
  // them has a turn of its own before it. All together held the menu for a quarter of a second.
  if (!isAsked()) for (const first of [() => groundCover.update(camera.position, camera.position.y), () => goldenGatePark.update(camera.position),
    () => presidioForest.update(camera.position), () => furniture?.update(camera.position), () => race.drawFans(0, rendered.car, furniture?.items()), () => nightLights.look()]) { first(); await pause(); }
  await startIsThrough(); // (the parts' own loops begin, each before the game's first frame as they were made)
  openShaderGate(); // (the first frame draws what the GPU has linked: air-perf/shader-gate.js)
  startDone = true;
  startQueue.started();
  previous = performance.now();
  requestAnimationFrame(nextFrame);
}
start().catch(error => failGame(error, startFailureMessage(error)));
