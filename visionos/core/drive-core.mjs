// The visionOS drive: the web game's own car step on an exported slice of the city. This file is
// glue only. Every rule comes from the game's modules: the tyre limits, car step and springs
// (waterfront/race/car-step.mjs over src/sim/car.ts), the ground and collisions (src/sim/world.ts,
// collide.ts), the route and its kerbs (waterfront/route.mjs, curbs.mjs, embarcadero/curbs.mjs),
// the driving surface (waterfront/landscape/driving-surface.mjs), the knock-over props
// (waterfront/breakable-props.mjs), the kerb-parked cars (waterfront/parked.mjs and
// waterfront/street-life/kerb-cars.mjs), the course progress and put-back (waterfront/race/course.mjs),
// keyboard steering (waterfront/keyboard-steering.mjs), the Ride Along driver (waterfront/journey.mjs
// tourInput) and the body pose (waterfront/driving-pose.mjs). What the cab strikes and which recorded
// clip that plays (waterfront/contact-effects: impacts.mjs, kerb-sounds.mjs, crash-sounds.mjs). The
// opening race around the car (the count, the rivals, the race tune, drift, NOS and the line) is
// race-session.mjs, the same way.
//
// It runs unchanged in Node (visionos/tests) and, bundled by visionos/tools/build-core.mjs, in
// JavaScriptCore inside the visionOS app (visionos/FogCityVision/DriveCore.swift). Pure: no
// three.js, no DOM, no clock, no Math.random.
import { DT, SIM_VERSION } from '../../src/sim/contract.ts';
import { CAR, sampleGround, bodyAfter } from '../../src/sim/car.ts';
import { meshGroundHeight, cellKey, circleBlocked } from '../../src/sim/world.ts';
import { TILE_SIZE_M } from '../../src/geo/project.ts';
import { propsNear, PROP_SPECS } from '../../src/sim/props.ts';
import { makeRoute } from '../../waterfront/route.mjs';
import { quickNearest } from './quick-nearest.mjs';
import { makeMarinaFare } from '../../waterfront/marina-fare.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { clock as runClock, AGAIN_NOTE_S } from '../../waterfront/sticky/presidio-run.mjs';
import { SHOW_S, EASE_S, easeOff, followStreet, finishLook, payLine, celebrates } from '../../waterfront/finish/look.mjs';
import { makeCurbs, CURB_HEIGHT, CURB_BASE_LIFT, withEndRamps } from '../../waterfront/curbs.mjs';
import { trimJunctionCurbs } from '../../waterfront/embarcadero/curbs.mjs';
import { createDrivingSurface } from '../../waterfront/landscape/driving-surface.mjs';
import { carLimits, stepCarBody, hitClosing, standStill as restingCar } from '../../waterfront/race/car-step.mjs';
import { restingSuspension, wheelSupports } from '../../waterfront/suspension.mjs';
import { collisionJolt } from '../../waterfront/contact-effects/jolt.mjs';
import { createImpactTracker } from '../../waterfront/contact-effects/impacts.mjs';
import { jumpThud, kerbPlan, underbodyLoop, KERB_CLIPS } from '../../waterfront/contact-effects/kerb-sounds.mjs';
import { crashPlan, CRASH_CLIPS } from '../../waterfront/contact-effects/crash-sounds.mjs';
import { createBreakableProps } from '../../waterfront/breakable-props.mjs';
import { createKnocks, knockMass } from '../../waterfront/knockables/knocks.mjs';
import { tiltOf } from '../../waterfront/knockables/body.mjs';
import { FURNITURE_KINDS } from '../../waterfront/street-furniture-plan.mjs';
import { createParked } from '../../waterfront/parked.mjs';
import { medianContact } from '../../waterfront/street-fixes/great-highway-median.mjs';
import { thinParked } from '../../waterfront/parked-share.mjs';
import { sportsVehicles, streetVariant, rockLift } from '../../waterfront/street-vehicles.mjs';
import { parkedTint } from '../../waterfront/sports-cars.mjs';
import { landingParkedCars } from '../../waterfront/south-waterfront/landing-parking.mjs';
import { STREET_COLORS } from '../../waterfront/fleet-colors.mjs';
import { fleetTier, FLEET_TIER_EDGES_M, FLEET_TIER_HYSTERESIS_M } from '../../waterfront/fleet-tiers.mjs';
import { cabTargets, FLEET_EMISSIVE, fleetTargets, filament, stopTail, weatherLamps } from '../../waterfront/taxi-lighting/conditions.mjs';
import { raceKeepOut } from '../../waterfront/race/race-traffic.mjs';
import { CHASE } from '../../waterfront/race/field.mjs';
import { createKerbCars, kerbHeading, REAL_CAR_MODELS } from '../../waterfront/street-life/kerb-cars.mjs';
import { kerbFree, LANE_SIDE_M, createFareClearways, boxDistance, UNPLANNED_STOP_M } from '../../waterfront/fare-kerb.mjs';
import { createKerbTiles } from './kerb-tiles.mjs';
import { keepOutLookup } from '../../waterfront/street-life/keep-out.mjs';
import { drivingPose, createBodyFilter } from '../../waterfront/driving-pose.mjs';
import { sunkIn } from '../../waterfront/above-road.mjs';
import { stepPowertrain, powertrainFor } from '../../waterfront/car-sound.mjs';
import { driveMix, CHORD } from '../../waterfront/drive-sound.mjs';
import { vehiclePose, fleetDrawLift } from '../../waterfront/vehicle-ground.mjs';
import { crossingBlend } from '../../waterfront/soma-streets/crossing.mjs';
import { keyboardSteering } from '../../waterfront/keyboard-steering.mjs';
import { padBoost, padDrift, padDriftBrake, padPedals } from '../../waterfront/pad-buttons.mjs';
import { RACE_KEYS } from '../../waterfront/race/tune.mjs';
import { createStreetBoost } from './street-boost.mjs';
import { createCarVoice } from './car-voice.mjs';
import { createNosVoice } from './nos-voice.mjs';
import { tourInput, clearFareStop } from '../../waterfront/journey.mjs';
import { createCityDispatch } from '../../waterfront/city-dispatch.mjs';
import { drivingRule } from '../../waterfront/intersections.mjs';
import { curbMergeBlocked, followingSpeed } from '../../waterfront/traffic.mjs';
import { createTourPassing } from '../../waterfront/tour-traffic.mjs';
import { stepCrowd, noticeHorn } from '../../waterfront/promenade/crowd.mjs';
import { keepApart } from '../../waterfront/promenade/personal-space.mjs';
import { cheerHop } from '../../waterfront/promenade/thrills.mjs';
import { standingY } from '../../waterfront/promenade/gait.mjs';
import { createStandIns } from '../../waterfront/promenade/tumble.mjs';
import { createFootsteps } from '../../waterfront/promenade/footsteps.mjs';
import { pedestrianSpeedLimit } from '../../waterfront/promenade/crosswalks.mjs';
import { clearTourLane, createTourStallMonitor, createStandoffMonitor, facedByTraffic, recoveryPose } from '../../waterfront/recovery.mjs';
import { createWaterCrash, crashSpawn, dryCabPose, waterEntry, waterLevel } from '../../waterfront/water-crash.mjs';
import { beachCarBarrier, beachRescuePose } from '../../waterfront/aquatic-park/beach-access.mjs';
import { shoreContact } from './shore.mjs';
import { pierFloor as scottPierFloor } from '../../waterfront/harbor-grade/scott-pier.mjs';
import { wharfHeight } from '../../waterfront/fishermans-wharf/sites.mjs';
import { secondsToGreen } from '../../src/sim/traffic-signals.ts';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { COURSE, createProgress, advanceProgress, wrongWay, respawnPose, rejoinProgress, respawnSpeed, createHelp, stepHelp, upright, RESPAWN } from '../../waterfront/race/course.mjs';
import { crashReset, resetIn } from '../../waterfront/race/crash-view.js';
import { createResetHint, readResetHint, writeResetHint, stepResetHint, resetHintText } from '../../waterfront/reset-hint/reset-hint.mjs';
import { makeCar } from '../../src/sim/car.ts';
import { restoreWorld, checkSlice } from './slice-world.mjs';
import { highwayLevel, onLevel } from '../../waterfront/highway/index.mjs';
import { makeSideCurbs, chunkCode, sideCurbStreets } from './side-curbs.mjs';
import { createSidewalkBacks, openGround } from '../../waterfront/street-fixes/sidewalk-back.mjs';
import { inGoldenGatePark, inPanhandle } from '../../waterfront/ggp-ground/kerbs.js';
import { trailEdge } from '../../waterfront/marina-trail/edge.mjs';
import { makeForecourt, northPierHeight, makeSouthDeck, pier39Platform } from './decks.mjs';
import { restoreTraffic } from './slice-traffic.mjs';
import { restorePeople } from './people.mjs';
import { createAnimals, DOG_VIEW, PIGEON_VIEW, ANIMALS, ANIMAL_ROW } from './animals.mjs';
import { createBoats, BOAT_KINDS, BOAT_ROW, BOATS_VIEW, DOCKED_LANE } from './boats.mjs';
import { createAirTaxis, AIR_TAXI_ROW, AIR_TAXIS_VIEW } from './air-taxis.mjs';
import { createSliceArt, ART_LEVELS, ART_REACH_M, LOOP_REACH } from './public-art.mjs';
import { createSouthContacts } from './south-contacts.mjs';
import { createBikeShare, BIKE_ROW_M } from './bike-share.mjs';
import { stallSource, ferryStallContacts } from '../../waterfront/promenade/ferry-stalls.js';
import { createPlaceContacts } from './place-contacts.mjs';
import { createPresidioSite, curbRoads } from '../../waterfront/presidio-frontages/site.mjs';
import { createStuntCourse, rampContact } from '../../waterfront/stunts/course.mjs';
import { createRunClub } from './run-club.mjs';
import { createGreenVisitors } from './green-visitors.mjs';
import { createJefferson } from './jefferson.mjs';
import { createJeffersonCrowd } from './jefferson-crowd.mjs';
import { createAquaticLife, AQUATIC_LIFE } from './aquatic-life.mjs';
import { createTurnaroundCrowd, TURNAROUND_CROWD } from './turnaround-crowd.mjs';
import { createCableLineCrowds, cableQueueLines } from './cable-line-crowds.mjs';
import { crowdIds } from './near-crowd.mjs';
import { createStreetKit, kitItems, KIT } from './street-kit.mjs';
import { createHarbor } from './harbor.mjs';
import { createNearBodies, nearReach, NEAR_VIEW, NEAR_ROW, NEAR_PLAY } from './near-bodies.mjs';
import { createSliceBoarding } from './boarding.mjs';
import { curbsideDoorPoint } from '../../waterfront/passenger-door.mjs';
import { BOARD, doorFor } from '../../waterfront/boarding/script.mjs';
import { DOOR_IN } from '../../waterfront/boarding/door-times.mjs';
import { RIDER_FILES } from '../../waterfront/occupants/roster.mjs';
import { leapDrawOffset } from '../../src/render/human-motion.ts';
import { buildAlignment, frameLocal as railFrameLocal } from '../../waterfront/streetcar/alignment.mjs';
import { LAYOUT as RAIL_LAYOUT, SPEC as RAIL_SPEC, SERVICE as RAIL_SERVICE } from '../../waterfront/streetcar/layout.mjs';
import { CAB_KEY as RAIL_CAB_KEY, initialState as railsAtStart, stepStreetcars, carPose as railCarPose, vehicleBox, nearbyBodies } from '../../waterfront/streetcar/service.mjs';
import { createStreetcarRiders, stoneTop as railStoneTop, ID_BASE as RIDER_ID_BASE, ID_SPAN as RIDER_ID_SPAN } from '../../waterfront/streetcar/riders/index.mjs';
import { createAboard } from '../../waterfront/streetcar/cabin/aboard.mjs';
import { railHoldFor } from '../../waterfront/race/rail-hold.mjs';
import { createRaceSession, courseMenu, RACE_PHASES, HUD_WORDS } from './race-session.mjs';
import { createRaceRecords, bestLine } from '../../waterfront/race/records.mjs';
import { createGetaway, hexColor as hexLinear } from './getaway.mjs';
import { coursesByDistance } from '../../waterfront/race/courses.mjs';
import { prizeFor, dollars, ladderOf } from '../../waterfront/race/ladder.mjs';
import { nextAfter } from '../../waterfront/race/next-course.mjs';
import { afterOpening } from '../../waterfront/sticky/pickup-card.mjs';
import { raceClock } from '../../waterfront/race/course.mjs';
import { ordinal } from '../../waterfront/multiplayer/protocol.mjs';
import { miles } from '../../waterfront/units.mjs';
import { buildCourse, windowedRoute, COURSES } from '../../waterfront/race/courses.mjs';
import { LINES, STAKE_CENTS } from '../../waterfront/race/state.mjs';
import { restoreFans, createFanStand, FAN_CARD, FAN_PARTS, FAN_HEAD, FAN_BODY, FAN_JOINTS, FAN_ROW, FAN_BODY_ROW, FAN_BODY_FLAGS } from './fans.mjs';
import { createFareSession, FARE_PHASES, RIDER_STATES, FARES } from './fare-session.mjs';
import { createFareRun, runMs, FARE_RUN_STATES } from './fare-run.mjs';
import { createBumpMeter } from './bump-meter.mjs';
import { createPlayground, heldChallenges, PLAYGROUND_PHASES, PLAYGROUND_VIEW, TRIAL_REACH_SHARE } from './playground.mjs';
import { createProgressSession, GARAGE_MARKER, GARAGE_WORDS, HORN_RATE } from './progress-session.mjs';
import { createFlowSession, FLOW_CARD } from './flow-session.mjs';
import { createLoopSounds, LOOP_CUES, LOOP_EVENTS } from './loop-sounds.mjs';
import { createCareerSession } from './career-session.mjs';
import { createRequestSession } from './request-session.mjs';
import { createLoopNotes } from './loop-notes.mjs';
import { createLoopsHud } from './loops-hud.mjs';
import { createBigTipSession } from './bigtip-session.mjs';
import { createGigsSession } from './gigs-session.mjs';
import { createGameEvents } from '../../waterfront/game-events.mjs';
import { loopState } from '../../waterfront/loops/state.mjs';
import { createTaximeter } from '../../waterfront/taximeter.mjs';
import { tireFeedback } from '../../waterfront/tire-feedback.mjs';
import { impactFeedback } from '../../waterfront/gamepad-feedback.mjs';
import { createSliceTrails, MARK_HEAD, MARK_ROW, MARK_WIDTH, MARK_IMPRINT, SOIL_HEAD } from './tyre-marks.mjs';
import { createSliceRaceFx, FX_HEAD, SMOKE_ROW, SKID_ROW, SPARK_ROW, FLAME_ROW } from './race-fx.mjs';
import { createBayFm } from './bay-fm.mjs';
import { createParkLife, PARK_PART, PARK_SHAPES, PARK_HAIR, PARK_PROPS, PARK_PROP } from './park-life.mjs';
import { createKites } from './kites.mjs';
import { createTrailLife } from './trail-life.mjs';
import { makeBikeLane } from '../../waterfront/marina-trail/lane.mjs';
import { createCoreStreetMap } from './street-map.mjs';
import { createWharfStreetcars, WHARF_CARS } from './wharf-streetcars.mjs';
import { createCableCars, restoreCableLine, cityCableLine, cableRiders, CABLE_CARS, CABLE_CAR_FIELDS, CABLE_CAR_TABLES, CABLE_PEOPLE, CABLE_RIDER_FIELDS, CABLE_QUEUE_FIELDS, CABLE_CREW_FIELDS } from './cable-cars.mjs';

export const CORE_VERSION = 99;

/** The fastest the game's guided cab drives, m/s (main.js step, tour mode: `pedestrianSpeedLimit(car, movingPeople, 26.8)`). */
export const GUIDE_TOP = 26.8;
/**
 * The game's own controller and keyboard mapping (waterfront/main.js manualInput), for the
 * standard gamepad layout and the keyboard's digital pedals and steering. Mirrored here because
 * main.js keeps it inline; visionos/tests/drift-guard.spec-node.mjs fails when main.js changes it.
 */
export const MANUAL = Object.freeze({
  /** Left stick dead zone, rescaled to full travel past it. */
  stickDeadZone: 0.1,
  /** A digital pedal ramps to full in 1 / pedalRate seconds. */
  pedalRate: 5.5,
  /** Digital steering is eased: steer * (easeBase + easeGain * |steer|). */
  easeBase: 0.62,
  easeGain: 0.38,
  /** The drift button (B or RB) holds a drift past this (main.js: `padDrift(pad, ...) > .5`). */
  handbrakeOn: 0.5,
});

/**
 * How the game's impact voice plays a hit (waterfront/contact-effects/voices.js createImpactVoices,
 * which needs a Web Audio context): each kind's level and the pan narrowed inside the cab.
 * Mirrored here because voices.js keeps them inline;
 * visionos/tests/drift-guard.spec-node.mjs fails when voices.js changes them, and
 * visionos/tests/sounds.spec-node.mjs plays every impact of a drive through voices.js itself.
 */
export const CONTACT_VOICE = Object.freeze({
  kindGain: Object.freeze({ wall: 0.9, post: 0.8, vehicle: 0.9, streetcar: 0.95, cone: 1, curb: 0.9, landing: 0.8 }),
  /** A kind without a level of its own. */
  otherGain: 0.8,
  /** A clip's gain is over the voice's level, never under this share of it. */
  minLevel: 0.05,
  /** The pan inside the cab (the bonnet view: the seat this app drives from). */
  inCarPan: 0.6,
});
/** The recorded clips a 'sound' event's layers name (the game's public/audio/<clip>.mp3). */
/**
 * The strikes today's game plays from its sound bank's own recordings (voices.js `direct`, since the
 * bank came in on Dec 24: `event.kind === 'cone' || event.kind === 'splash' || (event.kind === 'landing'
 * && event.level >= .6)`): a light thing going over, the bay's splash and a hard landing, the clip named
 * as the kind, at the strike's gain, a harder one a little lower, a real jump's thud under a landing
 * (kerb-sounds.mjs jumpThud). The synthesised recipe under each plays at 0.12 in the game; here, as
 * under the kerb and crash recordings, it is left out.
 */
export const DIRECT_SOUND = Object.freeze({ kinds: Object.freeze(['cone', 'splash']), landing: 0.6, rate: 1.06, fall: 0.12, synth: 0.12 });
export const DIRECT_CLIPS = Object.freeze(['landing', 'cone', 'splash']);
/** voices.js: the plan for a strike the bank has a recording of, or null. */
export function directPlan(event) {
  const direct = DIRECT_SOUND.kinds.includes(event.kind) || (event.kind === 'landing' && event.level >= DIRECT_SOUND.landing);
  return direct
    ? { layers: [{ clip: event.kind, gain: event.gain ?? event.level, rate: DIRECT_SOUND.rate - DIRECT_SOUND.fall * event.level, delay: 0 }, ...jumpThud(event)], synth: DIRECT_SOUND.synth }
    : null;
}
export const CONTACT_CLIPS = Object.freeze([...KERB_CLIPS, ...CRASH_CLIPS, ...DIRECT_CLIPS]);
/**
 * A light thing going over (a street sign, a cone) as voices.js synthesises it (RECIPES.cone): since
 * the sound bank the game plays the bank's recorded 'cone' for it (DIRECT_SOUND) and this recipe only
 * until the bank has loaded, quietly under the recording after. Its sound changes with the speed of
 * the strike in `steps` steps, `Math.round(4 * s)` with `s = clamp01(e.speed / 12)` (the count of
 * its skitter grains); visionos/tools/capture-contact-synth.mjs renders the game's own recipe
 * once for each step. No 'sound' event names those renders now: the scene keeps them as rendered.
 */
const SYNTH_SPEED = 12, SYNTH_STEPS = 4;
export const CONTACT_SYNTH = Object.freeze({
  kind: 'cone',
  speed: SYNTH_SPEED,
  steps: SYNTH_STEPS,
  step: (speed) => Math.round(SYNTH_STEPS * clamp((speed ?? 0) / SYNTH_SPEED, 0, 1)),
  clip: (step) => `sign-knock-${step}`,
});
/** The rendered clips (one a step). */
export const SYNTH_CLIPS = Object.freeze(Array.from({ length: CONTACT_SYNTH.steps + 1 }, (_, step) => CONTACT_SYNTH.clip(step)));
/**
 * The grind of the cab sliding along a wall, a car, a streetcar or a post, which the game only
 * synthesises (voices.js synthScrape, fed each tick the strongest sliding contact impacts.mjs hears,
 * when it is not the floor on a kerb: that plays the recorded underbody loop). Its voice is a gritty
 * noise looped at a rate that rises with the sliding speed, through a band that rises with it, with
 * a ring for metal and a rumble for concrete; `level` is how loud the game plays it. The app plays
 * the game's own voice as capture-contact-synth.mjs rendered it, a loop for each material at each of
 * `speeds` (at full gain and pressure), the one nearest the speed, at the speed's rate and the
 * voice's level (the frame's grindClip, grindGain, grindRate), from the place on the body
 * that slides (grindAhead, grindRight). A touch inside the grind knocks the panel (voices.js: a
 * 'knock' voice when the touch closes faster than `knockAbove`), one of `knocks` renders of it.
 * Mirrored here because voices.js keeps these inline; visionos/tests/drift-guard.spec-node.mjs fails
 * when voices.js changes them, and visionos/tests/grind.spec-node.mjs feeds every scrape of a drive
 * to voices.js itself.
 */
const GRIND_GAIN = Object.freeze({ concrete: 0.55, panel: 0.42, steel: 0.4, post: 0.4 });
export const GRIND = Object.freeze({
  materials: Object.freeze(['concrete', 'panel', 'steel', 'post']),
  /** voices.js SCRAPE_GAIN, and the level of a material without one. */
  gain: GRIND_GAIN,
  otherGain: 0.45,
  /**
   * The sliding speeds the loops are rendered at, m/s; a grind plays the loop nearest in the grit's
   * rate, kept while it is no more than `keep` further off (in the log of the rate) than the nearest.
   * The loops are rendered `boost` times louder than the voice plays them at full gain and pressure,
   * so a speed over a loop's step (louder in the game) still plays from that loop turned down.
   */
  speeds: Object.freeze([2, 5, 11, 24]),
  keep: 0.04,
  boost: 1.5,
  clip: (material, step) => `grind-${material}-${step}`,
  /** How loud the game's voice plays a scrape (voices.js synthScrape `loud`). */
  level: (state) =>
    clamp(state.gain ?? 1, 0, 1) * (GRIND_GAIN[state.material] ?? 0.45) * clamp(0.18 + state.speed / 16, 0, 1) * (0.45 + 0.55 * clamp(state.pressure, 0, 1)),
  /** The grit's playback rate at a sliding speed (voices.js: `0.55 + speed / 14`). */
  rate: (speed) => 0.55 + speed / 14,
  /** The band the grit sounds through (voices.js startScrape `base`, `slope`: base + slope * speed, Hz). */
  band: (material, speed) => (material === 'concrete' ? 620 : material === 'steel' ? 1050 : 1450) + (material === 'concrete' ? 55 : 85) * speed,
  /** A touch closing faster than this knocks the panel, at knockGain of the grind's level. */
  knockAbove: 0.08,
  knockGain: (pulse, loud) => clamp(pulse / 1.2, 0, 1) * loud * 1.6,
  knockKind: 'knock',
  knocks: 4,
  knockClip: (n) => `grind-knock-${n}`,
  /** How the game's voice ends a grind (level to 0 at this time constant, stopped after `stop` s), and changes material. */
  fade: 0.05,
  stop: 0.35,
  swap: 0.03,
});
/** The grind's loops, material by material, slowest first (the frame's grindClip is 1 + the index here). */
export const GRIND_CLIPS = Object.freeze(GRIND.materials.flatMap((m) => GRIND.speeds.map((_, step) => GRIND.clip(m, step))));
/** The knock inside a grind, rendered `GRIND.knocks` times (its band is the voice's own throw of the dice). */
export const KNOCK_CLIPS = Object.freeze(Array.from({ length: GRIND.knocks }, (_, n) => GRIND.knockClip(n)));
/** Every clip rendered from the game's voices (capture-contact-synth.mjs): the knock's steps, the splash (SPLASH), the grind's loops and its knocks. */
export const RENDERED_CLIPS = Object.freeze([...SYNTH_CLIPS, 'water-splash', ...GRIND_CLIPS, ...KNOCK_CLIPS]);

/**
 * The taxi's horn as street-audio.js `horn(held)` sounds the stock one (no garage horn here): its
 * recording (public/audio/horn.mp3) looped while the horn is held, rising to `gain` in `attack`
 * seconds, and once let go falling to nothing in `release` and stopped at `stop`. A page's Web
 * Audio, so the app plays it with these numbers (a drift guard holds them to the game's lines);
 * what the street does about a honk is the game's code (horn()).
 */
export const HORN = Object.freeze({ clip: 'horn', gain: 0.34, attack: 0.015, release: 0.035, stop: 0.045, loop: true });

/**
 * The people's footsteps as street-audio.js hears them each frame (`footsteps.update(car, viewer,
 * people, guests, seconds, dt, cameraMode === 'bonnet', play)`, waterfront/promenade/footsteps.mjs):
 * the four nearest walkers within 12 m, each step one of four recordings at the walker's own pitch,
 * dulled as heard from the bonnet (the seat this app drives from). The core runs footsteps.mjs itself
 * each tick, after the crowd's step, and gives each step it plays as a 'footstep' event { clip,
 * rate, gain, cutoff, person, x, y, z }: the clip and rate name one of the sounds the game's own
 * player made (tools/capture-footsteps.mjs), gain is footsteps.mjs's, and the headset hears it from
 * the walker's feet (x, y, z) rather than at the pan footsteps.mjs works out for a screen.
 */
export const FOOTSTEPS = Object.freeze({ fromBonnet: true });

/**
 * The street's furnishings: the lamp posts, the Ferry Building's granite bollards and the light
 * furniture (bins, benches, news and bike racks) the game stands along the road. The game places
 * them in its scene code (waterfront/roadside.js createRoadside, street-furniture-layer.js), with
 * the page's curbs, streams and loaded models, so where each one stands comes from the running
 * game by the scenery capture (visionos/tools/capture-scenery.mjs `furnishings`: the app hands
 * them to furnish()). What the car does to each is the game's own code: a lamp is a prop of
 * breakable-props.mjs (src/sim/props.ts PROP_SPECS.lamp), a bollard a fixed circle, a light thing
 * a knockable of knockables/knocks.mjs. The few numbers the scene code keeps inline are mirrored
 * here; visionos/tests/drift-guard.spec-node.mjs fails when those lines change.
 */
export const FURNISHINGS = Object.freeze({
  /** A lamp post's circle (roadside.js addLamp: `r:.16` over PROP_SPECS.lamp). */
  lampR: 0.16,
  /** A granite bollard's circle (embarcadero/ferry-lamps.js crossingStones). */
  stoneR: 0.325,
  /** The roadside's grid of fixtures: a car meets those of its cell and the eight round it (roadside.js nearby). */
  cellM: 24,
  /** The furniture layer's kinds a car knocks over (street-furniture-layer.js KNOCKED_HERE): its hydrants come off their bolts too. */
  knocked: Object.freeze(['litter-bin', 'bench', 'news-rack', 'bike-rack', 'hydrant']),
});

/**
 * The work zone by the kerb just past the start: three loose traffic cones, knockables like the
 * rest of the street's light things (waterfront/roadside.js createRoadside `cones`, added to the
 * game's knockables/knocks.mjs: a rigid box of the weights table's cone, 3.6 kg, that slides, tips
 * and tumbles). Where they stand and how they are drawn are the roadside's lines, mirrored here
 * number for number; visionos/tests/drift-guard.spec-node.mjs fails when those lines change.
 */
export const CONES = Object.freeze({
  /** The route metres they stand at, each `inset` m in from the carriageway's edge. */
  at: Object.freeze([61, 65, 69]),
  inset: 0.65,
  /** A standing cone's circle, as the cars meet it within `reachM` (roadside.js nearby; the player's car leaves it to the knocks). */
  r: 0.2,
  reachM: 12,
  /** Its root stands this far over the ground mesh, and its model this far over the root, each turned 2.4 rad on from the last. */
  lift: 0.22,
  modelLift: 0.0075,
  modelTurn: 2.4,
});

/**
 * Kerb-parked cars. Where they stand, which model each is, what a shove does to one and which the
 * opening race keeps off its street are the game's own code (waterfront/parked.mjs createParked on
 * the slice's streets with the slice's parking rules, street-vehicles.mjs, race/race-traffic.mjs
 * courseKeepOut). Which of them are drawn, and each one's distance tier (fleet-tiers.mjs
 * fleetTier), the game works out in its view (waterfront/parked-view.js render), with these
 * numbers inline; visionos/tests/drift-guard.spec-node.mjs fails when that file changes them.
 */
export const PARKED_VIEW = Object.freeze({
  /** A parked car is drawn within this of the cab (`v.drawRange ?? 175`). */
  drawM: 175,
  /** The drawn cars and their tiers are worked out again once the cab has moved this far (`< 8`), and all the while a shoved car moves. */
  stepM: 8,
  /** The game lays a contact shade under each car within this of the cab (`d2 < 65 ** 2`). */
  shadeM: 65,
  /** The tiers (fleet-tiers.mjs): 0 near, under edges[0] m; 1 middle; 2 far, past edges[1] m; a car changes tier only that much past an edge. */
  edges: FLEET_TIER_EDGES_M,
  hysteresis: FLEET_TIER_HYSTERESIS_M,
});

/**
 * The neighbourhood's kerb cars: the cars the game's street life parks at the kerbs of ordinary
 * streets (waterfront/street-life), far more of them than the fleet above. The game plans them in
 * its scene code as each street comes into view, around its buildings, hydrants, garages and the
 * traffic of the moment, so which cars stand where comes from the running game by the scenery
 * capture (visionos/tools/capture-scenery.mjs `kerbCars`: the game's own records; the app hands
 * them to furnish()). What a shove does to one is the game's own code (street-life/kerb-cars.mjs
 * createKerbCars), and so is which of them the opening race keeps off its street
 * (race/race-traffic.mjs courseKeepOut, street-life/keep-out.mjs). How the game looks them up,
 * hands them to the car and steps them is in street-life/index.js, in its scene code, with these
 * numbers inline; visionos/tests/drift-guard.spec-node.mjs fails when that file changes those lines.
 */
export const KERB = Object.freeze({
  /** The cars are filed by squares of this size (index.js indexCar: `Math.floor(c.x / 20)`). */
  cellM: 20,
  /** A car meets the kerb cars within this of it, by box (index.js nearby: `carsNear(point.x, point.z, 11)`). */
  meetM: 11,
  /** A shoved car meets the others within this of it (index.js step: `carsNear(c.x, c.z, 7)`). */
  othersM: 7,
  /** The cars standing in or near a box are those of the cells it reaches with this to spare (index.js standingCars: `const pad = 3`). */
  standingPadM: 3,
});

/**
 * The kerb cars nearest the viewer are drawn whole: the game draws them from its fleet's own
 * models in place of the kit's box car (street-life/real-cars.js, picked by index.js refresh).
 * Which body takes which model is the game's own table (kerb-cars.mjs REAL_CAR_MODELS). The rest
 * is in the game's scene code, mirrored here with drift guards: a car within `rangeM` of the
 * viewer can be drawn whole, at most `max` of them, the nearest first; the choice is made again
 * when the viewer has moved `stepM` or turned so far that the cosine between the old and new
 * directions is under `turn`; while the viewer is inside one of `zones` (a showcase street:
 * marina-boulevard/car-zone.mjs) that zone's range and count hold instead; and a whole car is
 * fitted to its parking space in plan, its model scaled by twice the car's `half` over the
 * model's length, kept within `fit`.
 * The game draws whole only the cars its camera sees, and its camera rides behind the cab looking
 * where the cab goes. A headset has no such camera and its wearer may look round, so here the
 * cars at or ahead of the cab are taken first, the nearest first, and what is left of the count
 * goes to the nearest behind it.
 */
export const KERB_WHOLE = Object.freeze({
  rangeM: 45,
  max: 12,
  stepM: 10,
  turn: 0.985,
  fit: Object.freeze([0.9, 1.1]),
  zones: Object.freeze([Object.freeze({ box: Object.freeze([-4860, -1330, -3480, -1000]), range: 80, max: 18 })]),
  models: REAL_CAR_MODELS,
});

/**
 * Fields of a packed frame (DriveCore.swift reads them by index; the test checks this list against
 * the Swift file). Angles in radians, compass headings (clockwise from north, -z), metres, m/s.
 */
export const FRAME_FIELDS = Object.freeze([
  'tick', 'x', 'y', 'z', 'heading', 'pitch', 'roll', 'speed', 'lateral', 'yawRate', 'steer',
  'grounded', 'hits', 'impactSpeed', 'bodyOffset', 'bodyPitch', 'bodyRoll',
  'wheel0', 'wheel1', 'wheel2', 'wheel3',
  'routeS', 'routeD', 'routeDist', 'best', 'finished', 'wrongWay', 'offer', 'rejoinIn', 'recoveries',
  'toppled', 'hitSpeed', 'kerb', 'soft', 'tumble', 'throttle', 'steerInput',
  'torque', 'humHz', 'humGain', 'tyreGain', 'tyreCutoff', 'toneCutoff',
  // The race (race-session.mjs RACE_PHASES; all zero in a free drive): seconds to Go (-1 outside the
  // count), chimes sounded, the race clock, the place of fieldSize, seconds to the cars ahead and
  // behind (-1: none), the NOS meter (units of 100, whole pips, a burst firing), a drift held, in a
  // slipstream, gates passed, the cells standing (bit i: cell i), the reward, the put-back's grace.
  'racePhase', 'goIn', 'chimes', 'raceClock', 'place', 'fieldSize', 'gapAhead', 'gapBehind',
  'boost', 'pips', 'boostFiring', 'drifting', 'slip', 'gate', 'cellsReady', 'rewardCents', 'raceGrace',
  // The waypoints: the next arrow gate ahead (its index in raceInfo().arrows.gates, -1: none), and
  // whether the gates and boards show (from the count to the line).
  'nextArrow', 'arrowsOn',
  // The floor sliding on a kerb, heard under the cab (kerb-sounds.mjs underbodyLoop): the recorded
  // loop's gain (0: silent) and its playback rate.
  'scrapeGain', 'scrapeRate',
  // Among traffic, what the assisted drive stands for (WAITS: 0 nothing, 1 a red light, 2 a stop
  // sign, 3 traffic, 4 people crossing) and at a light the whole seconds to its green (the game's
  // "Green in N s").
  'waiting', 'greenIn',
  // A taxi shift (fare-session.mjs; all zero outside one, fareMetres -1 with no stop to make for):
  // the fare's phase (FARE_PHASES), the whole seconds its clock shows, its price now and as quoted
  // (cents), the way to its stop (metres along the booked streets, and the bearing from straight
  // ahead of the cab, + right), what the rider is doing (RIDER_STATES), the cab's door (0 shut to 1
  // open), the wallet (cents, rides) and whether someone is hailing (1 in sight, 2 near enough to
  // pull over for).
  'farePhase', 'fareLeft', 'farePrice', 'fareQuote', 'fareMetres', 'fareBearing', 'rider', 'door', 'shiftCents', 'shiftRides', 'hail',
  // The fare's rider's place in peopleInfo().looks (-1: no rider, or people without figures): the
  // body the game seats beside the driver while they are aboard is the one their id wears
  // (waterfront/occupants riderFileFor; the scene's rider.byLook).
  'riderLook',
  // The water crash (water-crash.mjs info, as main.js step runs it): 0 driving, 1 the burst (the cab
  // gone into the water: nothing moves), 2 the cab put back ashore, flashing; whether the cab is
  // hidden (the game hides it in the burst and flashes it three times after: 1 hidden, so a frame
  // of zeros draws it); the crash's seconds.
  'water', 'cabHidden', 'waterAge',
  // The grind of the cab sliding along a wall, a car, a streetcar or a post (GRIND, the game's
  // synthesised scrape): the loop to play (1 + its index in GRIND_CLIPS; 0 silent), its gain and
  // playback rate against the loop as rendered, and where on the body it slides (metres ahead of the
  // cab's centre and to its right).
  'grindClip', 'grindGain', 'grindRate', 'grindAhead', 'grindRight',
  // The ghost race (race-session.mjs, the game's waterfront/ghost; all zero with no ghost to race):
  // whether its car shows, and where (its run's place a tick after this one), its heading, its
  // pitch (nose up on a climb), and how far its car is lifted as the fleet's cars are drawn (its
  // name tag is not).
  'ghostOn', 'ghostX', 'ghostY', 'ghostZ', 'ghostHeading', 'ghostPitch', 'ghostLift',
  // The tyres' marks (core/tyre-marks.mjs, the game's tire-trails.js): bumped each tick they change,
  // so tyreMarksPacked() is read only then.
  'marks',
  // The reset prompt (waterfront/reset-hint, as main.js steps it): why it shows (RESET_REASONS, 0:
  // none), the seconds before the car is put back by itself (-1: none) and whether it carries the
  // one-line tip; resetHintWords() words it.
  'resetHint', 'resetCountdown', 'resetTip',
  // The game's fare run in a taxi shift (core/fare-run.mjs: sticky/fare-run.mjs's five fares or five
  // minutes, with its tips and combo): 0 none begun, 1 on, 2 over (its card's words: fareRunResult());
  // fareRunText() words its panel and what the lively layer shows.
  'run',
  // The game's playground (core/playground.mjs, playground/index.js): where it is (PLAYGROUND_PHASES:
  // 0 markers out, 1 a thing to do's card, 2 its 3, 2, 1, 3 its run, 4 its result), and a number
  // bumped each tick, so playgroundText() is read only when it moves.
  'playground', 'playgroundVersion',
  // The soil the tyres lift from soft ground (core/tyre-marks.mjs, the game's soil-view.js): bumped
  // each tick it shows and once as it goes, so tyreSoilPacked() is read only then.
  'soil',
  // The game's garage and shop (core/progress-session.mjs, progress/index.js and garage-view.js): 1
  // while its screen is open, and a number moved on each change (a key, a purchase, the marker shown
  // or the cab in its ring), so garageText() is read only when it moves.
  'garage', 'garageVersion',
  // The game's free-roam flow (core/flow-session.mjs, flow/index.js and view.js): its card's state (FLOW_CARD: 0 hidden,
  // 1 a live chain, 2 banked, 3 lost, 4 "Watch out for people"), and a number moved on each change, so flowText() is read
  // only when it moves.
  'flow', 'flowVersion',
  // The game's career (core/career-session.mjs, career/index.js and chip.js): the rank, and a number moved on each change of
  // its chip (the rank, the bar, a gain, a glow), so careerText() is read only when it moves; and the game's short notes
  // (core/loop-notes.mjs, hud-notes/): a number moved each time another note comes up or the card goes.
  'rank', 'careerVersion', 'noteVersion',
  // The riders' requests (core/request-session.mjs, fare-requests/index.js and card.js): a number moved on each change of the
  // request card (shown, its words, its tone, met or missed), so requestText() is read only when it moves.
  'requestVersion',
  // The big tipper (core/bigtip-session.mjs, big-tipper/index.js and card.js): a number moved each time its card's step changes
  // ("Big tipper!", the amount, gone), so bigTipText() is read only when it moves; and which one thing of the HUD's left column
  // shows now (core/loops-hud.mjs front(), loops/hud.js and front.mjs: LOOPS_FRONT 0 none, 1 the note, 2 the rider's request,
  // 3 the big tipper's card, 4 the gigs' line).
  'bigtipVersion', 'loopsFront',
  // The gigs (core/gigs-session.mjs, gigs/index.js and tracker.js): a number moved each time the tracker's line changes (which gig,
  // its count, done, its lights), so gigsText() is read only when it moves.
  'gigsVersion',
]);
/** The reset prompt's reasons (reset-hint.mjs stepResetHint), as the frame's `resetHint`. */
export const RESET_REASONS = Object.freeze({ flip: 1, crash: 2, stuck: 3, off: 4 });
/** What the guided cab stands for (main.js waitingFor), as the frame's `waiting`. */
export const WAITS = Object.freeze({ signal: 1, stop: 2, traffic: 3, crosswalk: 4 });
/**
 * How the game draws its moving traffic (waterfront/traffic-view.js update): a car within `drawM`
 * of the player, in its family's distance tier (fleet-tiers.mjs: 0 near, 1 middle, 2 far, changing
 * only `hysteresis` m past an edge). Mirrored because the view is browser code; the drift guard
 * holds its lines.
 */
export const TRAFFIC_VIEW = Object.freeze({ drawM: 310, edges: FLEET_TIER_EDGES_M, hysteresis: FLEET_TIER_HYSTERESIS_M });
/**
 * The weather the drive is shown in: the atmosphere preset export-scene.mjs writes the scene's sun,
 * sky and water from. The web game sets its lamps for its weather (taxi-lighting/index.js
 * setWeather: setLampWeather(id)); on a clear day the tail lamps are off and a stop lamp is lit
 * only by the brake (conditions.mjs WEATHER_LAMPS).
 */
export const DRIVE_WEATHER = 'clear';
/**
 * The moving cars' stop lamps as the game's view lights them (waterfront/traffic-view.js buildCar:
 * every mesh whose material's name starts with `material` takes its own copy of it, glowing in
 * `tail`; update: `lamps.update(v.braking, c.speed, dt)` for each car drawn; taxi-lighting/fleet.js
 * adopt: the levels start at the weather's tail level with no brake, follow conditions.mjs
 * fleetTargets through its filament, and the lens glows by stopTail). Mirrored because the view is
 * browser code; the drift guard holds its lines. The levels and the filament are the game's own
 * conditions.mjs. Not carried: the lens's moulded pattern and hot core (taxi-lighting/lens.js) and
 * the soft flare round a lit lamp (glow.js).
 */
export const TRAFFIC_LAMPS = Object.freeze({ material: 'light_taillight', tail: '#de180a' });
/**
 * A traffic car in trafficPacked(): its place in trafficInfo().cars, its tier and its stop lamps'
 * glow (the lens's emissive intensity as the game sets it: 0 dark, FLEET_EMISSIVE.brake full), then
 * its pose in POSE_FIELDS order.
 */
export const TRAFFIC_HEAD = 3;
/**
 * The lamps of the race's cars the game draws as cabs (Moss's hard-top taxi and Dax's sports ride:
 * vehicle.js createCab, its update handing `brake` to taxi-lighting/index.js update, which runs
 * conditions.mjs cabTargets of the car's speed and that brake through the filament, an LED stop
 * bank following its target at once). race/index.js hands each view `braking = state.phase !==
 * 'racing' || lastBrake > .1` (the field's views by fieldPoses, Dax's by his own view.update):
 * `lastBrake` is that threshold. Mirrored because the views are browser code; the drift guard holds
 * the lines. rivalLampsPacked() gives RIVAL_LAMP_FIELDS for each rival: the stop lamps' target now
 * (an LED bank's level), the stop filament's level and the reversing lamps' level, each 0 to 1.
 */
export const RIVAL_LAMPS = Object.freeze({ lastBrake: 0.1 });
export const RIVAL_LAMP_FIELDS = Object.freeze(['stopNow', 'stop', 'reverse']);
/**
 * The F line's two streetcars in the Embarcadero's median (waterfront/streetcar), as its index.js
 * glue runs the game's pure service and draws it. Mirrored because index.js is a three.js module;
 * the drift guard holds its lines:
 *  - `islandRamp`: index.js ISLAND_RAMP, the Washington St boarding island's edge as the tyres meet it;
 *  - `viewPastM`: the cars are drawn while the viewer is within half the block and this far of its middle (view());
 *  - `cabinM`: the cabin's furnishings are drawn for cars this close to the viewer (cabin/index.js CABIN_M, high quality);
 *  - `doorSwing`: a door leaf's turn at full open (rad), `doorInset`: its hinge in from the car's side (draw()).
 * streetcarsPacked() gives STREETCAR_FIELDS for each car: its body on its trucks (service.mjs
 * carPose: centre over the rail top, compass heading, pitch), how far its doors are open (0 shut
 * to 1; only at a terminal, `mode === 'dwell'`) and its leg (0 the run to Washington St, 1 back to
 * the Ferry Building: which destination its signs show).
 */
export const STREETCARS = Object.freeze({ islandRamp: 0.24, viewPastM: 900, cabinM: 70, doorSwing: 1.45, doorInset: 0.02 });
export const STREETCAR_FIELDS = Object.freeze(['x', 'y', 'z', 'heading', 'pitch', 'open', 'leg']);
export const STREETCAR_LEGS = Object.freeze(['nb', 'sb']);
/**
 * A rider inside one of the F line's cars, or in its doorway, in streetcarRidersPacked(), as the
 * game's cabin draws them (streetcar/cabin/aboard.mjs, index.js passengers): the car's place in
 * streetcarInfo().cars (-1 in a doorway, where x, y, z and yaw are the world's), the pose
 * (STREETCAR_RIDER_POSES), the body (its place in occupants' RIDER_FILES, as the cabin picks it:
 * `characterFor(id, RIDER_FILES.length)`), and the place: in the car's frame over its rail top
 * (aboard.mjs: x and z on the floor, y the floor's height) and the turn about the up axis
 * (three.js rotation.y; -heading in a doorway).
 */
export const STREETCAR_RIDER_ROW = Object.freeze(['car', 'pose', 'body', 'x', 'y', 'z', 'yaw']);
export const STREETCAR_RIDER_POSES = Object.freeze(['seated', 'standing']);
/**
 * The cabin's riders as index.js draws them: within `cabinM` (STREETCARS) of the viewer, at most
 * `cap` bodies a character and pose (index.js `const CAP=12;`), of `bodies` characters (occupants'
 * RIDER_FILES, the promenade's near roster less the one it keeps off a seat).
 */
export const STREETCAR_RIDERS = Object.freeze({ cap: 12, bodies: 13 });
/**
 * src/render/crowd-humans.ts characterFor, word for word but its types: the character a person
 * wears, stable for their id. That module draws the crowd with three.js, which the core does not
 * carry; the drift guard compares the two.
 */
export function characterFor(id, characters) {
  // Companions often spawn with consecutive ids. Deal the roster once per block,
  // shuffling small groups within it. Even across a block boundary, copies of a
  // character stay at least (characters - 2) ids apart for a full-size roster.
  const index = id >>> 0;
  const slot = index % characters;
  const start = slot - slot % 3;
  let h = index - slot + start;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  const width = Math.min(3, characters - start);
  const shift = (h ^ (h >>> 16)) >>> 0;
  const pick = start + (slot - start + shift) % width;
  // Interleave the two halves of the roster (female and male runs in CROWD_FILES).
  return (pick >> 1) + (pick % 2) * Math.ceil(characters / 2);
}

/**
 * index.js islandContact: the height over the road of the Washington St boarding island (0
 * elsewhere), for the tyres (main.js tireHeight). As index.js writes it; the drift guard compares
 * the two.
 */
export function islandContact(alignment, x, z) {
  const I = RAIL_LAYOUT.island;
  const p = alignment.frameWorld((I.a0 + I.a1) / 2, (I.inner + I.outer) / 2);
  if (Math.abs(x - p.x) > 16 || Math.abs(z - p.z) > 16) return 0;
  const { a, d } = railFrameLocal(alignment.ref, x, z, (I.a0 + I.a1) / 2);
  const inA = Math.min(a - I.a0, I.a1 - a),
    inD = Math.min(I.inner - d, d - I.outer);
  const inside = Math.min(inA, inD);
  if (inside < -STREETCARS.islandRamp / 2) return 0;
  return I.height * Math.min(1, (inside + STREETCARS.islandRamp / 2) / STREETCARS.islandRamp);
}
/**
 * The people on the pavements as the web game's view draws them past its few skinned bodies
 * (waterfront/promenade/view.js, mirrored under a drift guard): the humanoid figure in full within
 * `lod0M` of the eye and the light one out to `farM`, at most `caps` of each at once
 * (`LOD0_M=70,FAR_M=175` and `LOD0_CAP=56,LOD1_CAP=170`), the nearest first.
 */
export const PEOPLE_VIEW = Object.freeze({ lod0M: 70, farM: 175, caps: Object.freeze([56, 170]) });
/** The clip a figure plays, as view.js picks it: walking above PEOPLE_MOVING m/s, else talking in a chat, else standing. */
export const PEOPLE_CLIPS = Object.freeze({ walk: 0, idle: 1, talk: 2 });
export const PEOPLE_MOVING = 0.2;
/**
 * A jogger's walk is paced by this share of its speed from `from` m/s up (view.js:
 * `stepStride(look,w.jog&&speed>=1.85?speed*.6:speed,dt,walkMps,walkDuration)`).
 */
export const PEOPLE_JOG = Object.freeze({ from: 1.85, share: 0.6 });
/**
 * A person in peoplePacked(): their place in peopleInfo().looks, the tier (0 full, 1 light), the
 * clip (PEOPLE_CLIPS), the speed that paces a walk (m/s; 0 standing), where their feet are and
 * the way they face (a compass heading).
 */
export const PEOPLE_ROW = Object.freeze(['index', 'tier', 'clip', 'speed', 'x', 'y', 'z', 'heading']);
export { DOG_VIEW, PIGEON_VIEW, ANIMALS, ANIMAL_ROW };
export { NEAR_VIEW, NEAR_ROW, NEAR_PLAY };
export { BOAT_KINDS, BOAT_ROW, BOATS_VIEW, DOCKED_LANE, AIR_TAXI_ROW, AIR_TAXIS_VIEW };
export { ART_LEVELS, ART_REACH_M, LOOP_REACH };
export { CABLE_CARS, CABLE_CAR_FIELDS, CABLE_CAR_TABLES, CABLE_PEOPLE, CABLE_RIDER_FIELDS, CABLE_QUEUE_FIELDS, CABLE_CREW_FIELDS };
/**
 * The eye the bay's boats and the air taxis are posed for (boats.js grows a far sloop or launch by
 * its distance from the camera; the air taxis' view picks and details them by it): the headset's,
 * in the cab, about this far over the car's place.
 */
export const BOATS_EYE_M = 1.25;
/**
 * A fare's rider who is not one of the residents has one of these ids (promenade/crowd.mjs, the
 * passenger: `1000000+(hash(Math.round(fare.pickup.s*10))%997)`; a drift guard holds the line): in
 * peopleInfo().looks theirs come after the residents', in the order of their ids.
 */
export const FARE_RIDER_IDS = Object.freeze({ from: 1000000, count: 997 });
/**
 * The F line's riders (streetcar/riders/riders.mjs `id:ID_BASE+serial%ID_SPAN`): the people record
 * keeps the looks of the first ones (tools/game-figures.mjs TRANSIT_RIDERS), after the dispatch's
 * riders' in peopleInfo().looks; a rider past them wears the look of their serial less a multiple
 * of how many are kept.
 */
export const TRANSIT_RIDER_IDS = Object.freeze({ from: RIDER_ID_BASE, span: RIDER_ID_SPAN });
const NO_RACE = Object.freeze({ racePhase: RACE_PHASES.none, goIn: -1, chimes: 0, raceClock: 0, place: 0, fieldSize: 0, gapAhead: -1, gapBehind: -1,
  boost: 0, pips: 0, boostFiring: 0, drifting: 0, slip: 0, gate: 0, cellsReady: 0, rewardCents: 0, raceGrace: 0, nextArrow: -1, arrowsOn: 0,
  ghostOn: 0, ghostX: 0, ghostY: 0, ghostZ: 0, ghostHeading: 0, ghostPitch: 0, ghostLift: 0 });
/** No water crash (waterFrame). */
const NO_WATER = Object.freeze({ water: 0, cabHidden: 0, waterAge: 0 });
const NO_GRIND = Object.freeze({ grindClip: 0, grindGain: 0, grindRate: 1, grindAhead: 0, grindRight: 0 });
/**
 * The splash as main.js's `streetAudio.waterBurst()` asks the game's voices for it (street-audio.js:
 * `voices.hit({kind:'splash',level:.76,speed:12}, …, {inCar})`), a voice the game synthesises
 * (contact-effects/voices.js RECIPES.splash): rendered from the game's own code at full level by
 * visionos/tools/capture-contact-synth.mjs as `clip`, played at `level`.
 */
export const SPLASH = Object.freeze({ kind: 'splash', level: 0.76, speed: 12, clip: 'water-splash' });
// (`clip` names the render of the game's synthesised splash, capture-contact-synth.mjs; since the
// sound bank, voices.js plays the bank's recorded 'splash' over it, and the event names that: DIRECT_SOUND)
const NO_SHIFT = Object.freeze({ farePhase: FARE_PHASES.none, fareLeft: 0, farePrice: 0, fareQuote: 0, fareMetres: -1, fareBearing: 0, rider: RIDER_STATES.none, door: 0, shiftCents: 0, shiftRides: 0, hail: 0 });
/** Flat pavement under every wheel (the game's headless race: race/field-race.mjs ROAD). */
const PAVEMENT = Object.freeze({ grip: 1, drag: 0, dragRight: 0, dragRear: 0, soft: 0, wheels: Object.freeze(['pavement', 'pavement', 'pavement', 'pavement']) });

/** The drive hum's chord (waterfront/drive-sound.mjs): [frequency ratio, level] over humHz. */
export const HUM_CHORD = CHORD;

/**
 * Fields of a packed render pose (renderPacked), as waterfront/vehicle.js places the cab: the chassis
 * at (x, y, z) turned YXZ by (pitch, -heading, -roll), the sprung body inside it raised by
 * springOffset and turned XYZ by (springPitch, 0, springRoll). wheel0..3: hub travel (m, FL FR RL RR).
 */
export const POSE_FIELDS = Object.freeze([
  'x', 'y', 'z', 'heading', 'pitch', 'roll', 'springOffset', 'springPitch', 'springRoll',
  'steer', 'speed', 'grounded', 'wheel0', 'wheel1', 'wheel2', 'wheel3', 'tumble',
]);
const OFFERS = { off: 1, stuck: 2 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

/**
 * The finish's note after an opening run to its line (sticky/index.js showFinish and showFinishNote,
 * FINISH_NOTE_MS in seconds): `title` when it paid the $1,000, else the place (`ordinal(place) + ' of '
 * + of`); its line the place and the loop's clock, or the clock and the purse (`' · purse +$' +
 * Math.round(r.purse / 100)`); `booked`, its instruction when the ride to Fort Point is booked
 * (?loopFare=1 only); no kicker over it (showFinishNote's `''`). The getaway that the game starts
 * there by default (second-game.mjs, "Next: a getaway") is not carried, so the note says no next.
 * A race left before its line has offerAgain's note: `unfinished`, `noReward`, the course's name
 * over them, for AGAIN_NOTE_S. A drift guard holds them.
 */
export const PARK_NOTE = Object.freeze({ title: 'You earned $1,000', booked: 'Brake · Marina Blvd pickup', seconds: 7, course: '',
  unfinished: 'Race unfinished', noReward: 'No finish reward', againSeconds: AGAIN_NOTE_S, againCourse: OPENING_COURSE.name, purse: (cents) => ' · purse +$' + Math.round(cents / 100) });

/**
 * The park ride's way (waterfront/marina-fare.mjs makeMarinaFare from the course's line, main.js
 * reserveParkRide's `route.at(finish, route.lane(finish))`): every stop open, as only its streets are
 * asked here. It must be the way the slice records (`def.parkRide.streets`, the exporter's on the whole city).
 */
export function parkWayOf(def, route, roads, world) {
  const origin = route.at(def.finish, route.lane(def.finish));
  const trip = makeMarinaFare({ roads, world, parked: null, kerb: null, car: origin, viewer: origin, sequence: 1, canLoad: () => true });
  const ids = trip?.route.streets.map((street) => street.id) ?? [];
  if (ids.length !== def.parkRide.streets.length || ids.some((id, i) => id !== def.parkRide.streets[i]))
    throw Error('the park ride: these streets give another way than the slice records');
  return trip.route;
}

/** Points along the drive's ways every `step` metres, on each way's line: [{ way, s, x, z }]. */
export function alongWays(ways, step) {
  const out = [];
  for (const way of ways) for (let s = way.from; s <= way.to; s += step) { const p = way.route.at(s, 0); out.push({ way: way.id, s, x: p.x, z: p.z }); }
  return out;
}

/** The nearest point of the drive's ways to (x, z): { way, s, dist } (route.mjs nearest on each). */
export function nearestWay(ways, x, z) {
  let best = null;
  for (const way of ways) {
    const near = way.route.nearest(x, z);
    if (!best || near.dist < best.dist) best = { way, s: near.s, dist: near.dist };
  }
  return best;
}

/**
 * `source`: a slice (object or JSON text). For tests: `options.context` ({ world, roads, route, lawns,
 * curbs, parked: the game's own parked fleet, streetLife: the game's own street life with its kerb
 * cars standing in it }) drives the same slice's course on the game's whole loaded city instead, and
 * `options.harness` drives as the game's headless race does (race/field-race.mjs: flat pavement under
 * every wheel, no street props, the race's contact rules on the player's car, no count before Go).
 */
export function createDriveCore(source, options = {}) {
  const slice = checkSlice(typeof source === 'string' ? JSON.parse(source) : source);
  const def = slice.drive;
  const context = options.context ?? null;
  const world = context?.world ?? restoreWorld(slice);
  const roads = context?.roads ?? slice.roads;
  const route = context?.route ?? makeRoute(slice.itinerary);
  // The ride the game offers after the opening race (slices.mjs parkRide): the game's own
  // makeMarinaFare from the course's line in its lane (main.js reserveParkRide), over the slice's
  // streets and world (or a test's whole city), its way the one the exporter found on the whole city.
  const parkWay = def.parkRide ? parkWayOf(def, route, roads, world) : null;
  // (the ways' nearest point answered from cells, the game's own answer: quick-nearest.mjs; a
  // test's whole city keeps the game's own route as it is)
  if (!context?.route) route.nearest = quickNearest(route.path);
  if (parkWay) parkWay.nearest = quickNearest(parkWay.path);
  // The game's other courses the slice carries (slices.mjs `courses`, export-slice.mjs courseRace):
  // each built as race/index.js builds every course (race/courses.mjs buildCourse), on the slice's
  // streets with the game's north route; the slice's record has its cells, arrows and grid.
  const courses = Object.freeze((slice.courses ?? []).map((record) => {
    const built = buildCourse(roads, COURSES.find((c) => c.id === record.course), { north: route });
    if (built.finish !== record.finish || built.gates.join() !== record.gates.join()) throw Error(`the slice's ${record.course} course is not the game's: export the slice again`);
    // (its nearest point without a car's own metre answered from cells: quick-nearest.mjs; with one, the game's window)
    if (!context?.roads) {
      const quick = quickNearest(built.route.path);
      built.route = windowedRoute(built.route, quick);
      built.route.nearest.held = quick.held;
    }
    return Object.freeze({ record, course: built });
  }));
  // The drive's ways: the course, the park ride's on from its line, and the other courses. The slice
  // holds the city within `buffer` m of each.
  const ways = Object.freeze([Object.freeze({ id: 'course', route, from: def.from, to: def.to }),
    ...(parkWay ? [Object.freeze({ id: 'park', route: parkWay, from: 0, to: def.parkRide.to })] : []),
    ...courses.map((c) => Object.freeze({ id: c.record.course, route: c.course.route, from: 0, to: c.course.route.length }))]);
  const courseWays = ways.filter((w) => w.id !== 'course' && w.id !== 'park');
  // (race/index.js's course list, createCourseMenu over `listed`, the courses without the opening race: that one starts from
  // the start menu's Race button, sticky's startOpening. A race from the list is run as race/index.js pickCourse runs it.)
  const menuCourses = slice.race ? Object.freeze(courses.map((c) => c.course)) : Object.freeze([]);
  /** The other courses' way nearest (x, z), as the free drive keeps the cab on it: { ...nearest, end, way }, or null. */
  const otherNear = (x, z) => {
    let best = null;
    for (const way of courseWays) { const n = way.route.nearest(x, z); if (!best || n.dist < best.dist) best = { ...n, end: way.to, way }; }
    return best;
  };
  // The route's kerbs as the game builds them (world.mjs waterfrontCurbs: makeCurbs, then the
  // Embarcadero's junction trims).
  const curbs = context?.curbs ?? trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
  const surface = createDrivingSurface(roads, context?.lawns ?? slice.lawns);
  const harness = Boolean(options.harness);
  // The F line in the Embarcadero's median (waterfront/streetcar index.js createStreetcars): the
  // game's track over the slice's own roads and drawn ground (index.js: meshGroundHeight; the
  // stops' muni records only name its platforms, and are left out). None in the headless race, nor
  // on a slice without the line's reference street.
  const rails = !harness && roads.edges?.some((e) => e.id === RAIL_LAYOUT.edge)
    ? buildAlignment(roads, null, (x, z) => meshGroundHeight(world, x, z)) : null;
  // The side streets' kerbs (core/side-curbs.mjs): the game's stream of them round the cab, whose
  // strips the tyres touch with the route's (roadside.js createCurbView: `stream.contactWith`, the
  // `curbs.contact` main.js steps the car on). A whole-city context brings the game's own stream
  // (`sideCurbs`: the slice's record fits only the slice's streets); the headless race harness has none.
  const sides = harness ? null : context?.sideCurbs !== undefined ? context.sideCurbs : context?.roads ? null : makeSideCurbs(slice, world, route);
  const pavement = sides ? sides.contactWith(curbs.contact) : curbs.contact;
  const ground = (x, z) => roadGround(world, x, z);
  const terrainGround = (x, z) => meshGroundHeight(world, x, z);
  // The Marina harbour's grade (core/harbor.mjs; main.js createHarborGrade): the walkways by
  // Gashouse Cove under the tyres, before every kerb (`harborGrade.wrapCurbs`), and their railing
  // after the roadside's fixtures (`harborGrade.wrapRoadside`), the game's own model of them over the
  // slice's streets and ground (the slice's `harbor`). A whole-city context brings the game's own
  // createHarborGrade (`harbor`); the headless race has none.
  const harbor = harness ? null : context?.harbor !== undefined ? context.harbor : context?.roads ? null : createHarbor(slice.harbor, world, roads);
  // The Powell–Hyde cable car line (waterfront/cable-car; core/cable-cars.mjs), which the race
  // crosses at Hyde & Bay: the game's own service on the line as main.js builds it, from the
  // slice's record of it or on a whole-city context's own streets, ground and signals. None in the
  // headless race, nor with `cableCars: false` (to compare what a tick costs without them).
  const cable = harness || options.cableCars === false ? null : context?.roads
    ? createCableCars(cityCableLine(context.roads, ground, context.intersections?.controls), { ground })
    : slice.cableCars ? createCableCars(restoreCableLine(slice.cableCars), { ground }) : null;
  // The F line's two streetcars on the Fisherman's Wharf loop (waterfront/wharf-streetcar, since Dec 30;
  // core/wharf-streetcars.mjs): the game's own service on its loop of Jefferson, Jones, Beach and Powell,
  // as main.js makes it (`createWharfStreetcars(scene, { ground: terrainGround, quality })`): route.mjs's
  // loop is its own points, so it needs only the ground under the rails. None in the headless race, nor
  // with `wharfCars: false`.
  const wharfCars = harness || options.wharfCars === false ? null : createWharfStreetcars({ ground: terrainGround });
  // The decks a wheel can stand on (core/decks.mjs; main.js wheelDeck): the south waterfront's
  // (the slice's `decks`; a whole-city context brings the game's own, `southDeck`), else Pier 39's
  // entrance platforms. Their top over the kerb's base is kerb to a tyre (main.js `curbs.contact`).
  const southDeck = harness ? null : context?.southDeck !== undefined ? context.southDeck : context?.roads ? null : makeSouthDeck(slice);
  const platform = harness ? null : pier39Platform(ground);
  const wheelDeck = (x, z) => southDeck?.(x, z) ?? platform?.(x, z) ?? null;
  // The Presidio's Lombard Gate site by the park ride (presidio-frontages/site.mjs createPresidioSite, as main.js
  // makes it): the game's own module over the slice's streets, ground and route kerbs, which build it the same as
  // the whole city does (presidio.spec-node.mjs holds its kerbs and its things to the game's at every way point). Its kerbs, curb-cut
  // ramps, planters and store deck come before the route's kerbs (main.js curbs.contact: `presidio.contact(x, z) ||
  // pavement.contact(x, z)`); its welcome sign, deck edge, lot bollards and campus walls follow the places' things.
  const presidio = harness ? null : context?.presidio !== undefined ? context.presidio : createPresidioSite({ world, roads, routeCurbs: curbs });
  const presidioContact = presidio ? presidio.contact : () => 0;
  // The Crissy Field ramp trucks (waterfront/stunts, since Dec 14): main.js makes them on its ground,
  // `const stunts = createStuntCourse(ground); const rampTrucks = attachRampTrucks(scene, stunts);`, and
  // stunts/trucks.js asks the game's rampContact, each step of the player's car, for the deck it rides
  // (`rideSurface`, near a truck only) and the chassis it meets from below (`obstacles`). The game's own
  // module on the slice's ground (the four tiles under the trucks are the slice's); the headless race has none.
  const stunts = harness ? null : createStuntCourse(ground);
  const ramps = stunts ? rampContact(stunts) : null;
  const deckContact = (x, z) => {
    const curb = presidioContact(x, z) || pavement(x, z);
    const deck = wheelDeck(x, z);
    return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);
  };
  // (harborGrade.wrapCurbs: `contact: (x, z) => surfaces.contact(x, z) || curbView.contact(x, z)`)
  const kerbContact = harbor ? (x, z) => harbor.contact(x, z) || deckContact(x, z) : deckContact;
  // The Ferry Building forecourt's apron and the north piers' floors (main.js forecourt, northPierHeight).
  const forecourt = harness ? null : makeForecourt(curbs, terrainGround);
  // (main.js `const curbTop = stoneTop(routeCurbs.segments);`: the stone top of the route's kerbs, or null)
  const routeStoneTop = railStoneTop(curbs.segments);
  // The sidewalks' backs: the paving behind each drawn strip up to the wall behind it (street-fixes/sidewalk-back.mjs), as
  // roadside.js createCurbView makes them, `const backs = createSidewalkBacks(world, openGround(roads, (x, z) => inGoldenGatePark(x, z)
  // || inPanhandle(x, z)), path);`, over main.js's `curbRoads(roads)` (here the streets the side kerbs' stream reads), its `path`
  // main.js's `trailEdge(bikeTrail, bikeSections, (x, z) => harborGrade.drawnGround(x, z) > ground(x, z) + 0.1)`; every strip it draws
  // adds its backs (`drawn`: withEndRamps of the route's strips, the forecourt's without ramps, and of each chunk the stream adds, taken
  // off with it). Since Dec 30 the crowd stands a body knocked over on them (crowd.mjs state.stoneTop: `curbs.backTop`, #894), which
  // alone reads them here: they are made with the people (populate: some 50 ms with a JIT, none of it mid-drive), from the route's strips
  // and the chunks live then (a chunk's backs are its own: the same as had they come with it), kept with the stream after (curbView),
  // and made again once the trail is known (its sections are the scenery's, trailRiders).
  let backs = null;
  const backHandles = new Map();
  function keepBacks() {
    if (!backs || !sides) return;
    const live = new Set(sides.liveChunks()), ferry = new Set(forecourt?.strips ?? []);
    for (const [chunk, handle] of backHandles) if (!live.has(chunk)) { backs.remove(handle); backHandles.delete(chunk); }
    // (roadside.js onAdd: `return chunk.segments.length ? drawn(chunk.segments) : null;`, onRemove: `backs.remove(mesh.userData.sidewalkBack)`)
    for (const chunk of live) if (chunk.segments.length && !backHandles.has(chunk)) backHandles.set(chunk, backs.add(withEndRamps(chunk.segments, (seg) => ferry.has(seg))).handle);
  }
  function sidewalkBacks() {
    if (backs || harness) return backs;
    const streets = curbRoads(context?.roads ?? sideCurbStreets(slice));
    const paved = harbor?.drawnGround ? (x, z) => harbor.drawnGround(x, z) > ground(x, z) + 0.1 : () => false;
    backs = createSidewalkBacks(world, openGround(streets, (x, z) => inGoldenGatePark(x, z) || inPanhandle(x, z)), trailLife ? trailEdge(trailLife.trail, trailLife.sections, paved) : undefined);
    // (roadside.js: `const drawn=(segments)=>{const all=withEndRamps(segments,seg=>ferry.has(seg));return add(curbGeometry(all),all);}; drawn(routeCurbs.segments);`)
    const ferry = new Set(forecourt?.strips ?? []);
    backs.add(withEndRamps(curbs.segments, (seg) => ferry.has(seg)));
    backHandles.clear();
    keepBacks();
    return backs;
  }
  // (crowd.mjs createCrowd: `state.stoneTop=curbs?.stream?.stoneTop||curbs?.backTop?(x,z)=>{const a=curbs.stream?.stoneTop?.(x,z)??null,
  // b=curbs.backTop?.(x,z)??null;return a==null?b:b==null?a:Math.max(a,b);}:null;`, over main.js's curbs: the side streets' stream, roadside.js
  // `backTop: backs.height`)
  const crowdStoneTop = (x, z) => { const a = sides?.stoneTop?.(x, z) ?? null, b = sidewalkBacks()?.height(x, z) ?? null; return a == null ? b : b == null ? a : Math.max(a, b); };
  const pierFloor = northPierHeight(terrainGround);
  // The tyre's height over the ground (main.js tireHeight): the forecourt's apron, else a pier's
  // floor or West Bluff's decks over the kerb's base, else Aquatic Park's promenade, steps and sand
  // and the promenade's sloped inland edge (aquatic-park/site.mjs shoreContact, word for word with
  // the bleachers' cells found through a grid: core/shore.mjs),
  // else a kerb or a deck, else the Washington St boarding island (streetcars.contact), else the
  // Great Highway's median (street-fixes/great-highway-median.mjs), else the surface. West Bluff's
  // decks are the places' (core/place-contacts.mjs deckAt, west-bluff.js's word for word), made
  // further down: none until then.
  const highwayMedian = medianContact();
  let bluffDeck = () => null;
  const tireHeight = (x, z) => {
    const apron = forecourt?.tireHeight(x, z);
    if (apron != null) return apron;
    const deck = pierFloor(x, z) ?? bluffDeck(x, z);
    if (deck != null) return deck - ground(x, z) - CURB_BASE_LIFT;
    const shore = shoreContact(x, z, ground(x, z), CURB_BASE_LIFT);
    return shore === null ? kerbContact(x, z) || (rails ? islandContact(rails, x, z) : 0) || highwayMedian(x, z) || surface.height(x, z) : shore.ramp ? Math.max(shore.h, kerbContact(x, z)) : shore.h;
  };
  const wetness = finite(options.wetness, 0);
  const tyre = harness ? () => 0 : tireHeight;
  // The water's edge (main.js deckAt and levelAt, water-crash.mjs waterLevel): open water with no
  // deck over it, at the water's level. main.js's deckAt asks the north piers, Scott pier, the west
  // bluff, the south waterfront, China Basin, Pier 39's platforms, the wharves and the harbour's
  // grade, in that order; within the drive's reach of its ways China Basin has no deck, and West
  // Bluff's comes from the places, made further down (visionos/tests/water.spec-node.mjs holds this
  // to main.js's along every way).
  const deckAt = (x, z) => pierFloor(x, z) ?? scottPierFloor(x, z) ?? bluffDeck(x, z) ?? southDeck?.(x, z) ?? platform?.(x, z) ?? wharfHeight(x, z) ?? (harbor ? harbor.model.deckAt(x, z) : null);
  const levelAt = harness || !world.walls?.shore ? () => null : (x, z) => waterLevel(world, x, z, deckAt);
  // (main.js clearSpawn: a dry place for the cab, clear of what stands near it; `around` is main.js nearbyObjects)
  const clearSpawn = (x, z, heading) => dryCabPose(world, ground, levelAt, around, x, z, heading);
  const waterCrash = harness ? null : createWaterCrash();

  // Knock-over props: the game's rules; the app draws the fall (events).
  let events = [];
  let toppled = 0;
  const fallView = {
    topple(prop, nx, nz) {
      toppled++;
      events.push({ type: 'topple', id: prop.id, kind: prop.kind, x: prop.x, z: prop.z, nx, nz });
      return true;
    },
    reset() {},
  };
  const breakables = createBreakableProps(fallView);
  breakables.attach(fallView);
  // The work zone's cones (CONES; roadside.js createRoadside), where the slice's route has their street:
  // the game's knockables, `{ key, kind: 'cone', x, y, z, yaw }`, their `y` the root's height (standCones).
  const coneHome = (s) => route.at(s, route.street(s).width / 2 - CONES.inset);
  const cones = harness || CONES.at.some((s) => s < slice.drive.from || s > slice.drive.to) ? [] : CONES.at.map((s, i) => {
    const p = coneHome(s);
    return { key: 'cone-' + i, kind: 'cone', x: p.x, y: 0, z: p.z, yaw: 0, drawn: null, settled: true };
  });
  // The furnishings (furnish): the roadside's fixtures in its grid of cells, and the light things
  // as one source of the game's knockables, with those knocked so far and still to be drawn moving.
  let fixtures = new Map(), light = [];
  // (main.js: `createKnocks({ floor: streetFloor, blocked: circleBlocked, people: peopleBy })`: a loose thing comes to rest on
  // the street's floor, the kerb's lift and a pier's deck under it, bounces off the buildings and stops short of anyone on
  // foot, main.js peopleBy: the crosswalks', the promenade's and the side streets' walkers within 20 m)
  const knockPeople = (point) => {
    const near = (p) => Math.abs(p.x - point.x) < 20 && Math.abs(p.z - point.z) < 20;
    return [...(crossings?.people ?? NO_ONE).filter(near), ...(crowd?.people ?? NO_ONE).filter(near), ...(streetWalkers ? streetWalkers.nearby(point) : NO_ONE).filter((p) => p.person)];
  };
  const knocks = harness ? createKnocks() : createKnocks({ floor: (x, z) => ground(x, z) + CURB_BASE_LIFT + tyre(x, z), blocked: (x, z, r) => circleBlocked(world, x, z, r), people: knockPeople });
  const flung = new Map(), knockYaw = new Map(), knockRest = new Map();
  // (the trash struck litter bins spilled, by the game's knocks' own bodies: each piece's number for the app and whether it
  // was last told at rest; how many have spilled since the drive began; the knocks' changes when they were last looked at)
  const spilt = new Map();
  let spillMade = 0, spillChanges = -1, spillAwake = false;
  // Jefferson Street's crab stands, pylons, planters, banners and bollards (core/jefferson.mjs, wharf-west/jefferson.js), where the
  // slice has the city's places, whose Hyde pier asks them (wharf-west/index.js); the stands the last source of the knockables
  // (loosened below), as the game's wharf, built after main.js's own sources (wharf/index.js `if (knocks) west.street.loosen(knocks);`),
  // loosens them; a test's whole city may bring the game's own (context.jefferson).
  const jefferson = harness ? null : context?.jefferson !== undefined ? context.jefferson : context?.roads ? null : slice.placeContacts ? createJefferson((x, z) => meshGroundHeight(world, x, z)) : null;
  knocks.add({
    // (street-furniture-layer.js: the layer's source of knockables, item for item)
    near(point, reach) {
      const out = [];
      for (const item of light) {
        if (Math.abs(item.x - point.x) > reach + 1 || Math.abs(item.z - point.z) > reach + 1) continue;
        out.push(item);
      }
      return out;
    },
  });
  // The bike-share stations' bikes and rows of docks (core/bike-share.mjs, bike-share-layer.js since Dec 24), the next source of the
  // knockables as main.js creates the layer (after the furniture layer, before the run club): `bikeShare` once the drive has the
  // street walkers' docks (core/walkers.mjs createBikeDocks, the game's placing) and the record's station models; else none.
  let bikeShare = null;
  if (!harness) knocks.add({ near: (point, reach) => (bikeShare ? bikeShare.source.near(point, reach) : []) });
  // The game's street furniture kit near the drive (core/street-kit.mjs, the slice's `kit`): its
  // benches, bins, racks, cabinets, planters and bus shelter, the second source of the knockables
  // as main.js adds them (the furniture layer's, then the kit's); a test's whole city brings none.
  // The Marina run club by its bench beside the trail (core/run-club.mjs, marina-trail/run-club.js): its
  // runners, and its truck and boards, the second source of the knockables as main.js creates the club
  // (after the furniture layer, before the kit); a test's whole city may bring its own (context.runClub).
  // The visitors on Marina Green beside it (core/green-visitors.mjs, marina-trail/green-visitors.js), whom the club makes and
  // updates first of all: their visits are drawn from `options.marinaSeed` (main.js's `marinaSeed`, else a new one each session
  // in the page), their bodies are the near bodies' record's (its `green`), and there are none without the record.
  const greenVisitors = harness || context?.runClub !== undefined || context?.roads ? null
    : createGreenVisitors(ground, { seed: options.marinaSeed ?? 1, outfits: () => nearRecord?.green ?? null });
  const runClub = harness ? null : context?.runClub !== undefined ? context.runClub : context?.roads ? null : createRunClub(ground, { knocks, social: greenVisitors });
  const kit = harness ? null : context?.kit !== undefined ? (context.kit ? createStreetKit(kitItems(context.kit), { knocks }) : null) : context?.roads ? null : slice.kit ? createStreetKit(kitItems(slice.kit), { knocks }) : null;
  // The café patios' sets (patio-layer.js, a source of the knockables since Dec 24), the next source as main.js creates the layer
  // (after the kit, before the roadside's cones): each set the layer has placed on its stone (core/walkers.mjs createPatios, the
  // game's placing, framed with the street walkers), offered whole as the layer offers a single set.
  if (!harness) knocks.add({ near: (point, reach) => (streetWalkers ? streetWalkers.patios.near(point, reach) : []) });
  // The solid pieces of the city's own places along the drive (core/place-contacts.mjs: West Bluff, the
  // inner lagoon's guardrails, the Hyde and Beach turnaround, Hyde Street Pier, the bakery court, the
  // wharf's sign, the SkyStar wheel's queue, Pier 41's plaza, Little Embarcadero), where the slice has
  // them; a test's whole city may bring the game's own (context.places).
  const places = harness ? null : context?.places !== undefined ? context.places : context?.roads ? null : slice.placeContacts ? createPlaceContacts(slice.placeContacts, {
    // (main.js: `addLagoonWalk(scene,(x,z) => curbTop(x,z) ?? curbs.stream.stoneTop(x,z) ?? ground(x,z))`: its walkers' feet)
    ground, walkway: (x, z) => routeStoneTop(x, z) ?? sides?.stoneTop(x, z) ?? ground(x, z),
    // (wharf-west/index.js: the Hyde pier's nearby asks Jefferson Street's after its own)
    street: jefferson,
  }) : null;
  // (main.js tireHeight: `const deck=northPierHeight(x,z) ?? westBluff.deckAt(x,z);`; a whole city's own places carry theirs)
  if (places) { const bluff = places.deckAt ?? places.westBluff?.deckAt; if (bluff) bluffDeck = (x, z) => bluff(x, z) ?? null; }
  // (roadside.js, created after the kit in main.js: its cones, the third source of the knockables)
  if (cones.length) knocks.add({ near: (point, reach) => cones.filter((c) => Math.abs(c.x - point.x) < reach + 1 && Math.abs(c.z - point.z) < reach + 1) });
  // (the Ferry Plaza market's stalls, the next source: promenade/view.js `ferryStalls(tents,surface,knocks)` adds the game's
  // stallSource as the promenade's crowd is made, after the roadside. A car takes a stall apart: its canopy, its table with the
  // trays on it, and the crates beside it, each a thing of its own. `stalls` while the drive has the people's tents and the
  // crowd's surface they stand on (standMarket), and `stallItems` every part of them, by key; else none.)
  let stalls = null, stallItems = [];
  if (!harness) knocks.add({ near: (point, reach) => (stalls ? stalls.near(point, reach) : []) });
  // (the wharf's Jefferson Street stands, the last source: wharf/index.js, a place main.js's start queue builds after its own)
  jefferson?.loosen(knocks);
  // The kerb-parked cars: the game's createParked on the slice's streets, less the few the slice
  // names as not the game's, then (main.js) the car parks the slice names (`lots`: Pier 3's landing,
  // the game's landingParkedCars on the slice's decks), the show cars the exporter found and every
  // car's street variant. A test's whole city brings the game's own fleet.
  const fleet = harness ? null : context ? context.parked ?? null : slice.parked ? parkedFleet(slice.parked) : null;
  // The public art beside the course (core/public-art.mjs): what the cab meets of it and which of its
  // models the game shows; a test's whole city may bring its own (context.publicArt).
  const art = harness ? null : context?.publicArt !== undefined ? context.publicArt : context?.roads ? null : slice.publicArt ? createSliceArt(slice.publicArt) : null;
  // The south waterfront's lamp posts, benches, pier bollards and railings by the Ferry Building
  // (core/south-contacts.mjs), where the slice has them; a test's whole city may bring the game's
  // own (context.southContacts). A lamp post that goes over is told to the app as the roadside's
  // are, by the piece the scenery pack draws of it (`southDrawn`, from furnish) where it draws one.
  let southDrawn = new Map();
  const southFall = (lamp, nx, nz) => {
    toppled++;
    events.push({ type: 'topple', id: southDrawn.get(lamp.id) ?? 'south:' + lamp.id, kind: 'lamp', x: lamp.x, z: lamp.z, nx, nz });
    return true;
  };
  const south = harness ? null : context?.southContacts !== undefined ? context.southContacts : context?.roads ? null : slice.southContacts ? createSouthContacts(slice.southContacts, { topple: southFall }) : null;
  // The Ferry Plaza market's tents (promenade/crowd.mjs, as the people record has the crowd the game
  // made): their stalls are the knocks' (standMarket), their tables' fronts the car's contacts until it
  // strikes them (ferry-stalls.js ferryStallContacts). None without people.
  let tents = [];
  const tentsOf = (given) => (given ? given.fresh([]).tents ?? [] : []).map(({ x, z, heading }) => Object.freeze({ x, z, heading }));
  /** The market's stalls over the tents, standing on the crowd's surface `surfaceAt(x, z, base)` (promenade/places.mjs makeSurface): view.js's. */
  function standMarket(surfaceAt) {
    stalls = !harness && tents.length && surfaceAt ? stallSource(tents, surfaceAt) : null;
    const byKey = new Map();
    if (stalls) for (const t of tents) for (const item of stalls.near(t, 0)) for (const it of [item, ...(item.parts ?? [])]) byKey.set(it.key, it);
    stallItems = [...byKey.values()];
  }
  function parkedFleet(record) {
    // (parked-share.mjs: the city's level of parked cars when the slice was made; none today)
    const level = record.level ?? 1;
    const made = createParked(world, roads, route, record, level);
    const absent = new Set(record.absent ?? []);
    for (let i = made.cars.length - 1; i >= 0; i--) if (absent.has(made.cars[i].id)) made.cars.splice(i, 1);
    if (made.cars.length !== record.count) throw Error(`the slice parks ${record.count} cars; its streets gave ${made.cars.length}`);
    // (main.js: `if (parkedLevel() > 0) parked.cars.push(...thinParked([..., ...landingParkedCars(southWaterfront.deckHeight), ...]))`:
    // of the lots only Pier 3's landing is in the slice's reach)
    if (record.lots?.landing) {
      const landing = southDeck ? thinParked(landingParkedCars(southDeck), level) : [];
      if (landing.length !== record.lots.landing) throw Error(`the slice parks ${record.lots.landing} cars on Pier 3's landing; its decks gave ${landing.length}`);
      made.cars.push(...landing);
    }
    for (const show of record.show ?? []) {
      const v = made.cars.find((it) => it.id === show.id), model = sportsVehicles.find((m) => m.id === show.model);
      if (!v || !model) throw Error('the slice names a show car its streets do not give: ' + show.id);
      Object.assign(v, { model, mass: model.mass, tint: show.tint, show: true, occupied: Boolean(show.occupied) });
    }
    for (const v of made.cars) v.model = streetVariant(v.model, v.seed >>> 20);
    return made;
  }
  // (main.js vehicleSurface: the decks a wheel stands on, where a car on all four wheels is drawn
  // level at the deck's top (Pier 3's landing lot), else the ground's plane under it. Its drawLift,
  // Pier 45's bakery court apron, lifts no car the slice parks: the exporter checks that. Its
  // ground and apron serve only a car with springs.)
  const parkedSurface = Object.freeze({ deckAt: wheelDeck, plane: (c) => sampleGround(world, c.x, c.z, c.heading, c.y) });
  /** A parked car as the game draws it (parked-view.js: placeVehicle with its rock), in the chassis's terms of POSE_FIELDS. */
  function parkedPose(v, c = v.state) {
    const p = vehiclePose(c, null, parkedSurface);
    return { x: c.x, y: p.y, z: c.z, heading: c.heading, pitch: p.pitch + (v.rock?.pitch ?? 0), roll: p.roll - (v.rock?.roll ?? 0) };
  }
  // Which cars are drawn and at which tier (parked-view.js render), told to the app as they change.
  let viewAt = null;
  const viewTier = new Map(), stirred = new Set();
  function parkedView(force = false) {
    if (!fleet) return;
    if (!force && viewAt && Math.hypot(car.x - viewAt.x, car.z - viewAt.z) < PARKED_VIEW.stepM && !stirred.size) return;
    viewAt = { x: car.x, z: car.z };
    if (force) viewTier.clear();
    const show = [], hide = [];
    for (let i = 0; i < fleet.cars.length; i++) {
      const v = fleet.cars[i], c = v.state, was = viewTier.get(i);
      const d2 = (c.x - car.x) ** 2 + (c.z - car.z) ** 2;
      if (v.taken || d2 > (v.drawRange ?? PARKED_VIEW.drawM) ** 2) {
        if (was !== undefined) { viewTier.delete(i); hide.push(i); }
        continue;
      }
      const tier = fleetTier(Math.sqrt(d2), was);
      if (tier !== was) { viewTier.set(i, tier); show.push(i, tier); }
    }
    // (`show`: pairs of a car's place in parkedInfo().cars and its tier; `reset`: every car not shown is hidden, and all stand where they were parked)
    if (force || show.length || hide.length) events.push({ type: 'parkedView', reset: force, show, hide });
  }
  /** After the car's tick: the parked cars it struck are shoved (the game's parked.update), and each one moving is told to the app until it stands still. */
  function shoveParked(contacts) {
    if (!fleet) return;
    // (main.js: a shoved car stops short of anyone near it)
    fleet.update(contacts, peopleNear);
    for (let i = 0; i < fleet.cars.length; i++) {
      const v = fleet.cars[i];
      if (!v.awake && !stirred.has(i)) continue;
      events.push({ type: 'parked', index: i, id: v.id, ...parkedPose(v), rest: !v.awake });
      if (v.awake) stirred.add(i); else stirred.delete(i);
    }
  }
  /** The parked cars as they stand at the kerb, in the order 'parkedView' and 'parked' events count them, with the view's numbers; null when the street has none. */
  function parkedInfo() {
    if (!fleet) return null;
    return {
      view: { ...PARKED_VIEW, edges: [...PARKED_VIEW.edges], hysteresis: [...PARKED_VIEW.hysteresis] },
      cars: fleet.cars.map((v) => ({
        id: v.id, model: v.model.id, tint: parkedTint(v, STREET_COLORS), ...parkedPose({ rock: null }, v.home),
        ...(v.drawRange ? { drawM: v.drawRange } : {}), ...(v.show ? { show: true } : {}),
      })),
    };
  }

  // Moving traffic: the game's own createTraffic on the streets, signals and stop lines the slice
  // carries for it (slice-traffic.mjs); a test's whole city brings the game's own. Until the app
  // draws the cars and the guided driver keeps to their rules it is made only when asked for
  // (options.traffic).
  const streets = harness || !options.traffic ? null
    : context ? (context.traffic ? { traffic: context.traffic, intersections: context.intersections ?? null } : null)
      : restoreTraffic(slice, world, route);
  const traffic = streets?.traffic ?? null;
  // (main.js peopleNear: the people near a car the cab shoved, which stops short of them, `everyoneBy(p)` each as a person's
  // circle. Of what the game's lookup asks (`nearbyObjects(p).filter((o) => o.person)`), those on foot here are the walkers
  // of the side streets and the market (main.js neighborhoodWalkers nearby, as their last step left them). The lookup asks
  // the traffic what is near as well, and the traffic takes its range from whoever asked last (traffic.mjs nearby sets each
  // car's `active`), so that call is kept. Since Dec 31 everyoneBy adds, within 14 m each way, the crowd's people, its
  // guests, its others, the fare's rider while they show and the park's grown-ups on their feet within 20 m
  // (park-life/index.js membersNear); nobody here is a robot, main.js notRobot.)
  const peopleNear = (p) => {
    const near = streetWalkers ? streetWalkers.nearby(p) : [];
    traffic?.nearby(p);
    const by = (w) => Math.abs(w.x - p.x) < 14 && Math.abs(w.z - p.z) < 14;
    const passenger = crowd?.passenger?.visible ? [crowd.passenger] : null;
    const members = parkLife ? parkLife.standing().filter((w) => Math.hypot(w.x - p.x, w.z - p.z) <= 20) : null;
    for (const some of [crowd ? crowd.people : null, guests(), crowd ? crowd.others : null, passenger, members]) {
      if (some) for (const w of some) if (by(w)) near.push(w.person ? w : { x: w.x, z: w.z, r: .35, person: true });
    }
    return near;
  };
  // With traffic on the streets the assisted drive is the game's guided cab (main.js step, tour
  // mode): it keeps the route's signals and stop signs (intersections.mjs forRoute and
  // drivingRule), follows and passes the traffic (traffic.mjs followingSpeed, tour-traffic.mjs),
  // waits to merge from a kerb (curbMergeBlocked), and a cab that stands while it means to drive
  // is put on a clear stretch of its lane (recovery.mjs). `waitingFor`: what it stands for now.
  const guide = traffic && streets.intersections ? {
    controls: streets.intersections.controls, rules: streets.intersections.forRoute(route), state: {},
    // (main.js: `createTourPassing(parkedLevel() > 0 ? (point, r) => city.streetLife.kerbCarsNear(point, r) : null)`: with kerb cars
    // the guided cab keeps off a row of them as it waits to pass; the slice's level is the game's when it was made, none today)
    passing: createTourPassing((slice.parked?.level ?? 0) > 0 ? (point, r) => kerbNear(point.x, point.z, r) : null),
    stall: createTourStallMonitor(), standoff: createStandoffMonitor(), waitingFor: null, signalWait: null,
  } : null;
  function guideReset() {
    if (!guide) return;
    guide.state = {};
    guide.waitingFor = null;
    guide.signalWait = null;
    guide.readAt = null;
    guide.passing.reset();
    guide.stall.reset();
  }
  // The streets the guided cab follows and the road's rules are read on (main.js `navigation`):
  // the course, or in a taxi shift the booked ride's own streets (fare-session.mjs bookTrip).
  let navigation = route;
  const courseRules = guide?.rules ?? null;
  /** (main.js changeLeg: the guided cab's passing and its stall watch start over, and the rules are the new streets') */
  function changeLeg(next) {
    guide.stall.reset();
    guide.passing.reset();
    navigation = next;
    guide.rules = next === route ? courseRules : streets.intersections.forRoute(next);
    guide.state = {};
    guide.waitingFor = null;
  }

  /** changeLeg, a ride's own way answering its nearest point from cells first (quick-nearest.mjs: the game's own answer). */
  function quickLeg(next) {
    if (next !== route && next.nearest.held === undefined && !Object.isFrozen(next)) next.nearest = quickNearest(next.path);
    changeLeg(next);
  }
  /** main.js changeLeg for a race's grid and end (onGrid, onEnd): without the street's traffic there is no guided cab, only the streets. */
  function legTo(next) {
    if (guide) quickLeg(next);
    else navigation = next;
  }

  // The people on the pavements: the web game's promenade crowd (promenade/crowd.mjs). populate()
  // is given the crowd as the game made it when it loaded (visionos/tools/export-people.mjs) and
  // people.mjs puts that state back over the slice; the game's own stepCrowd then moves it, a tick
  // at a time after the traffic (main.js step). `crowd` is the game's state. Until populate() is
  // called the pavements are empty, and a drive without it is as it was. A test's whole city may
  // bring the game's own crowd instead (context.people: { fresh(traffic), before(car) }).
  let people = context?.people ?? null, crowd = null;
  // (main.js `const keepPeopleApart = params.get('apart') !== '0';`, its crowd parting, partPeople; `apart: false` leaves it
  // out, as ?apart=0 does. From CORE 87 to 88 it was off here: at Marina Blvd's crosswalk (4.47 km in) the slow cab sent a
  // walker who was crossing aside (tumble.mjs stepAside), she waited in the tumble's 'wait' for the car to pass while
  // crosswalks.mjs still counted her as crossing, and the guided cab waited for her, for ever. Main 3dd5611e (PR 985) keeps
  // such a walker out of `crossing`, in `aside`, which only the other traffic stops for: the traffic call below.)
  const keepPeopleApart = options.apart !== false;
  // (main.js: the crowd's walkers, as a set made again when the crowd's list changes, for the parting)
  let crowdWalkers = new Set(), crowdOf = null;
  // (a test's whole city may bring the game's tents with its crowd: context.people.tents)
  tents = context?.people?.tents ?? [];
  standMarket(context?.people?.surface);
  // (populate's `race`: whether the people are on the pavements beside a race too)
  let peopleRace = true;
  // The opening race's fans (cheer: core/fans.mjs over the fans record), or null.
  let stand = null;
  const NO_ONE = Object.freeze([]);
  /** No street (followStreet's wayAt without the traffic's ways). */
  const NO_WAY = () => null;
  // The people at the crosswalks (main.js `crossings`: promenade/crosswalks.mjs createCrosswalks,
  // made once with the page's people, walking to and fro across the route's signalled junctions
  // and waiting for the walk and a gap): the game's own, as the people record keeps them
  // (people.mjs restoreCrosswalks), on the drive's signals, so only among the traffic; a test's
  // whole city may bring the game's own (context.people.crosswalks). `crossings` while the
  // pavements have people, else null.
  let crosswalksOf = null, crosswalksMade = null, crossings = null;
  /**
   * Who is crossing the street now, as the last tick left them (main.js movingPeople:
   * `crossings ? crossings.crossing.concat(promenade.state.crossing) : []`).
   */
  const crossing = () => (!crowd ? NO_ONE : crossings ? crossings.crossing.concat(crowd.crossing) : crowd.crossing);
  /**
   * main.js movingPeople: those crossing, then the points along each cable car within 260 m of the
   * cab where the tick began (`for (const p of cablecars.yieldPoints()) if (Math.abs(p.x - car.x) <
   * 260 && Math.abs(p.z - car.z) < 260) movingPeople.push(p);`), so the traffic and the guided cab
   * give way to a cable car on its rails as to people crossing. The cars' points are taken once a
   * tick, before the cab moves (moving() is first called there: the guide's pace, else the tick's start).
   * Since Dec 30 the Wharf loop's streetcars' points follow theirs, within the same reach (`for (const p
   * of wharfCars.yieldPoints()) if (Math.abs(p.x - car.x) < 260 && Math.abs(p.z - car.z) < 260)
   * movingPeople.push(p);`).
   */
  let yielding = NO_ONE, yieldTick = -1;
  function moving() {
    if (yieldTick !== tick) {
      yieldTick = tick;
      yielding = cable ? cable.yieldPoints().filter((p) => Math.abs(p.x - car.x) < CABLE_CARS.yieldM && Math.abs(p.z - car.z) < CABLE_CARS.yieldM) : NO_ONE;
      if (wharfCars) {
        const wharf = wharfCars.yieldPoints().filter((p) => Math.abs(p.x - car.x) < WHARF_CARS.yieldM && Math.abs(p.z - car.z) < WHARF_CARS.yieldM);
        if (wharf.length) yielding = yielding.concat(wharf);
      }
    }
    return yielding.length ? crossing().concat(yielding) : crossing();
  }
  // The people who walk the side streets' pavements and the Ferry Building's market hall (main.js
  // `neighborhoodWalkers`, made once with the page: promenade/neighborhood-walks.mjs over the side
  // streets' kerb stream): the game's own module over the drive's stream and city, the record's
  // patios and docks for what they step round (core/walkers.mjs). Made once a record of people
  // with them is given and the drive streams side-street kerbs; a test's whole city may bring the
  // game's own (context.people.walkers). `streetWalkers` while the pavements have people, else
  // null; `residents`: those in sight after their last step (main.js `residents`).
  let walkersOf = null, walkersMade = null, streetWalkers = null, residents = NO_ONE;
  // The bay's boats (core/boats.mjs), on the page's clock: `scenic` counts every call of the drive,
  // which no new drive sets back.
  const boats = harness ? null : createBoats();
  // The air taxis over the city (core/air-taxis.mjs), on the same clock.
  const airTaxis = harness ? null : createAirTaxis();
  let scenic = 0;
  // The groups of people doing things together on Marina Green, in Golden Gate Park and, since Dec 22,
  // all along the drive (the game's park life, core/park-life.mjs: the Ferry Building's plaza, the acts
  // of the sidewalks, Crissy Field), on the drawn ground, and the sidewalk acts on the kerbs' stone top
  // (main.js `const sidewalk = (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z);`); a group on
  // ground the slice does not hold is never drawn (its ground is not known). Asleep while the cab is
  // far from every group.
  const sidewalkTop = (x, z) => routeStoneTop(x, z) ?? sides?.stoneTop(x, z) ?? null;
  const parkLife = harness ? null : createParkLife({
    ground: terrainGround,
    grounded: (x, z) => !world.tileGround || world.tileGround.has(cellKey(Math.floor(x / TILE_SIZE_M), Math.floor(z / TILE_SIZE_M))),
    sidewalk: sidewalkTop,
  });
  // Jefferson Street's sidewalk crowd (wharf-west/crowd.js, core/jefferson-crowd.mjs): on the street's
  // ground (wharf-west/index.js `meshGroundHeight(world, x, z)`) or its paving (wharf/index.js
  // `Object.assign(west.street.crowd, { clock: () => time.now, floor });`, main.js's `floor: sidewalk`), fallen on the sidewalk or the road's ground (main.js
  // stepCrowds), drawn as a park group; those within 70 m of the cab are persons the crowd's tumble throws
  // (the persons of every place's crowd numbered from one counter, as near-crowd.js numbers the page's: core/near-crowd.mjs)
  const crowdNumbers = crowdIds();
  const sliceGround = (x, z) => !world.tileGround || world.tileGround.has(cellKey(Math.floor(x / TILE_SIZE_M), Math.floor(z / TILE_SIZE_M)));
  // The riders waiting in the Hyde and Beach turnaround's queue (hyde-pier/turnaround.js, near-crowd.js standingCrowd,
  // core/turnaround-crowd.mjs): on the turnaround's ground (turnaroundSteps: `meshGroundHeight(world,x,z)`), live while the
  // eye is within 110 m of the queue, fallen on main.js stepCrowds's floor; made after the cable car line's waiting lines
  // and before Jefferson Street's crowd and the cove's people, as the game's wharf (wharf/index.js, built by main.js's start
  // queue after the cable cars) makes the turnaround (`turnaroundSteps(scene, world, { line: true })`) before its west street
  const turnaroundCrowd = harness ? null : context?.turnaroundCrowd !== undefined ? context.turnaroundCrowd : context?.roads ? null : slice.placeContacts && sliceGround(...TURNAROUND_CROWD.centre)
    ? createTurnaroundCrowd({ ground: terrainGround, floorAt: (x, z) => sidewalkTop(x, z) ?? ground(x, z), ids: crowdNumbers })
    : null;
  const jeffersonCrowd = harness ? null : context?.jeffersonCrowd !== undefined ? context.jeffersonCrowd : context?.roads ? null : slice.placeContacts
    ? createJeffersonCrowd({ ground: terrainGround, floor: sidewalkTop, road: ground, grounded: sliceGround, ids: crowdNumbers })
    : null;
  // The cable car line's two waiting lines as real people near the eye (cable-car/index.js: a standingCrowd for each
  // line, core/cable-line-crowds.mjs), from the line's queue rows, live within 110 m of a line's middle person (the app
  // leaves that line's simple figures out meanwhile: cableCarInfo's queues.lines); the first of the places' crowds since
  // Dec 30, as main.js makes the cable cars as it starts and the wharf after, and fallen on main.js stepCrowds's floor
  const cableLineCrowds = harness || !cable ? [] : context?.cableLineCrowds !== undefined ? context.cableLineCrowds : context?.roads ? []
    : createCableLineCrowds({ rows: cable.queues, floorAt: (x, z) => sidewalkTop(x, z) ?? ground(x, z), ids: crowdNumbers });
  // Aquatic Park's people (aquatic-park/life.js aquaticLife, core/aquatic-life.mjs): on the bleachers, the
  // promenades, the sand and in the club boats, live while the eye is within 230 m of the cove and drawn
  // as a park group while the site's detail shows; fallen on main.js stepCrowds's floor (`(x, z) =>
  // sidewalk(x, z) ?? ground(x, z)`); those within 70 m of the cab are persons the crowd's tumble throws
  const aquaticLife = harness ? null : context?.aquaticLife !== undefined ? context.aquaticLife : context?.roads ? null : slice.placeContacts && sliceGround(...AQUATIC_LIFE.centre)
    ? createAquaticLife({ floorAt: (x, z) => sidewalkTop(x, z) ?? ground(x, z), ids: crowdNumbers })
    : null;
  // (the places' crowds, drawn as park groups after the park's own, in the order the game makes them: near-crowd.js `crowds`)
  const placeCrowds = [...cableLineCrowds, turnaroundCrowd, jeffersonCrowd, aquaticLife].filter(Boolean);
  // Marina Green's kites (marina-boulevard/index.js createKites, core/kites.mjs), over the game's
  // road ground under each reel; flown by the page's clock while the cab is within reach of the Green
  const kites = harness ? null : createKites({ ground });
  // The Marina trail's riders on their bikes (marina-trail/view.js createTrailLife, core/trail-life.mjs):
  // made from the scene's record (trailLife), or none. The page makes them once and rides them on
  // through every drive, as here.
  let trailLife = null;
  // The dogs the crowd's dog walkers lead and its pigeons (view.js render, core/animals.mjs): made
  // with each new crowd
  let animals = null;
  // The people nearest the cab as the game's skinned bodies (core/near-bodies.mjs): the record of
  // the bodies (tools/game-near-bodies.mjs nearCore, the scene's `nearBodies.core`), or null to draw
  // everyone as a figure. (A test may give the game's own bodies in `options.nearGame`, to run the
  // same choices on the real bones.)
  let nearRecord = options.nearBodies ?? null, nearBodies = null;
  // The fare's rider getting into and out of the cab (core/boarding.mjs, the game's boarding on
  // the bodies the game seats): made from the record (tools/game-boarding.mjs, the scene's
  // `boarding.file`), or null with none.
  let boarding = null;
  /**
   * The crowd's guests, everyone else on foot (main.js
   * `guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,walkOffs.people())`):
   * the people at the crosswalks, the F line's riders, the Marina trail's two kite fliers and the
   * walkers of the side streets and the market; no one else walks this street.
   */
  // (main.js: `guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,lagoonVisitors,shopVisitors,residents,
  // walkOffs.people(),missions()?.people?.() ?? [])`: no one walks off a ride on the headset; the getaway's stranger, who runs up to
  // the cab under its start card, is the mission's: missionPeople, core/getaway.mjs people)
  let missionPeople = () => NO_ONE;
  const guests = () => (crossings ? crossings.people : NO_ONE).concat(transitPeople, trailLife ? trailLife.fliers : NO_ONE, places?.visitors?.() ?? NO_ONE, residents, missionPeople());
  // The shoes heard (FOOTSTEPS): street-audio.js's own footsteps.mjs, which picks the walkers and times their steps.
  let footsteps = createFootsteps();
  /** One tick of footsteps.mjs over the crowd, its steps as 'footstep' events at the walkers' feet. */
  function hearFootsteps() {
    const heard = [];
    // (footsteps.mjs says whose step it played right after playing it, `count++;last={id:w.id,…}`:
    // so a step is given its walker as the next one plays, and the last once the tick's are heard)
    const name = () => {
      const step = heard[heard.length - 1];
      if (step && step.person === undefined) step.person = footsteps.info().last?.id;
    };
    const play = (clip, gain, rate, cutoff) => { name(); heard.push({ type: 'footstep', clip, rate, gain, cutoff }); };
    // (main.js: `promenade?.state.passenger?.visible?guests.concat(promenade.state.passenger):guests`;
    // of main.js's guests only the people at the crosswalks, the F line's riders and the walkers of
    // the side streets and the market walk this street)
    const others = crowd.passenger?.visible ? guests().concat(crowd.passenger) : guests();
    // (the viewer only pans a step on a screen: the headset hears it from the walker)
    footsteps.update(car, { x: car.x, z: car.z, fx: 0, fz: -1 }, crowd.people, others, tick * DT, DT, FOOTSTEPS.fromBonnet, play);
    name();
    for (const step of heard) {
      const id = step.person;
      const w = others.find((g) => g.id === id) ?? (crowd.people[id]?.id === id ? crowd.people[id] : crowd.people.find((p) => p.id === id));
      if (!w) continue;
      const y = w.y ?? crowd.surface(w.x, w.z, w.base);
      events.push({ ...step, x: finite(w.x), y: finite(y), z: finite(w.z) });
    }
  }
  /**
   * The people of the drive's pavements: `given` is the record visionos/tools/export-people.mjs
   * wrote (an object or JSON text), or null for empty pavements. Starts the drive again as reset()
   * does. Returns how many people and pavements it took; throws if the record is not this drive's.
   * `race: false` keeps the pavements empty beside a race (startRace), for a device whose race
   * tick has no time for them; the web game walks them beside its race, and so does the default.
   * The race's cars drive the same either way: no car is stopped by a walker, and the race's
   * street has no traffic to give way to one.
   */
  function populate(given, { race: beside = true } = {}) {
    people = given == null ? null : restorePeople(given, { slice, world, route, curbs, onRoad: surface.onRoad, stoneTop: crowdStoneTop, whole: Boolean(context) });
    if (people) sidewalkBacks();
    tents = tentsOf(people);
    standMarket(people?.surface);
    peopleRace = Boolean(beside);
    if (car) reset();
    return { people: crowd?.people.length ?? 0, tracks: crowd?.tracks.length ?? 0 };
  }

  /**
   * The opening race's fans: `given` is the fans record (export-fans.mjs: the game's cast along the
   * course, as an object or JSON text), or null for none. `light`: the view's light setting (fewer
   * drawn, less far: FAN_VIEW). They cheer while the race says so (race-session.mjs cheering) and
   * are drawn by fansPacked. Returns how many the cast has (0 for a record this core cannot read).
   */
  function cheer(given, { light: lightView = false } = {}) {
    const restored = given == null ? null : restoreFans(given);
    stand = restored ? createFanStand(restored, { light: lightView, bodyOf: nearBodyOf }) : null;
    stand?.occupy(light);
    return stand?.fans.length ?? 0;
  }
  const noFans = new Float64Array(0);
  /** Do the fans cheer now (and so draw and keep their clock)? */
  // (race/index.js drawFans: through the park ride's hand-off the fans by the line keep cheering)
  const cheering = () => Boolean(stand && (race ?? leftRace)?.cheering(car));
  /**
   * The fans drawn after the last tick (core/fans.mjs createFanStand packed: a row of FAN_ROW
   * numbers a fan, the nearest first), or none while they do not cheer.
   */
  function fansPacked() {
    return cheering() ? stand.packed(car) : noFans;
  }
  /**
   * A crowd file's place among the near bodies (the record nearPeople took: its riders, then the
   * runners, then the visitors, as the scene's bodies list them), -1 for one it lacks or without a record.
   */
  function nearBodyOf(file) {
    if (!nearRecord?.bodies) return -1;
    return [...nearRecord.bodies, ...(nearRecord.runners ?? []), ...(nearRecord.visitors ?? [])].findIndex((b) => b.file === file);
  }
  /**
   * The skinned bodies of the fans drawn by the last fansPacked (core/fans.mjs createFanStand
   * bodies: a row of FAN_BODY_ROW numbers each, in the drawing's order), none while they do not
   * cheer or without the near bodies' record.
   */
  function fanBodiesPacked() {
    return cheering() ? stand.bodies() : noFans;
  }
  /**
   * The people of the places' crowds the last step chose for the game's skinned bodies (near-crowd.js
   * createNearCrowd on a computer; core/crowd-bodies.mjs: CROWD_BODY_ROW numbers each, each crowd's nearest
   * first, the crowds in placeCrowds's order), then the park groups' and street acts' (index.js's one pool:
   * core/park-bodies.mjs, the same rows, their group the park group's id), none without the near bodies' record.
   */
  function crowdBodiesPacked() {
    if (!nearRecord?.bodies) return noFans;
    const rows = placeCrowds.map((c) => c.bodies(nearBodyOf));
    if (parkLife) rows.push(parkLife.bodies(nearBodyOf));
    const size = rows.reduce((n, r) => n + r.length, 0);
    if (!size) return noFans;
    const out = new Float64Array(size);
    let at = 0;
    for (const r of rows) { out.set(r, at); at += r.length; }
    return out;
  }
  /**
   * The fans as the app draws them: { count, view: { budget, reach }, palette: the looks' colours
   * (linear red, green and blue), parts: FAN_PARTS, row: { head: FAN_HEAD, body: FAN_BODY, joints:
   * FAN_JOINTS, size: FAN_ROW }, card: FAN_CARD, signs }, or null without fans. Each fan's look is
   * the record's (the app reads the record it handed cheer).
   */
  function fansInfo() {
    if (!stand) return null;
    return { count: stand.fans.length, view: { budget: stand.view.budget, reach: stand.view.reach, skinned: stand.view.skinned, bodies: stand.view.bodies }, palette: stand.palette, parts: FAN_PARTS,
      row: { head: FAN_HEAD, body: FAN_BODY, joints: FAN_JOINTS.map(([k, n]) => ({ name: k, size: n })), size: FAN_ROW }, bodyRow: FAN_BODY_ROW, bodyFlags: FAN_BODY_FLAGS,
      card: FAN_CARD, signs: stand.signs };
  }

  /**
   * The people as the app draws them: { count, view: PEOPLE_VIEW, clips, walk: { mps, duration },
   * shapes: the body shapes in use (the scene's figure file has their frames), palette: the palette
   * rows in use (ten sRGB colours each, a slot of the figure each), looks: a row [shape, palette
   * row, height, phase] a person, as the game's view picks them (the record's `figures`) }, or null
   * for empty pavements and for people without figures.
   */
  function peopleInfo() {
    const figures = people?.record?.figures;
    if (!figures) return null;
    // (a fare's rider the dispatch sends has a look too: theirs come after the residents', FARE_RIDER_IDS)
    // (and the F line's first riders', after the dispatch's: TRANSIT_RIDER_IDS; then the people at
    // the crosswalks', in the record's order: crosswalkLook)
    // (and the walkers' of the side streets and the market, after the crosswalks', in the record's
    // order: walkerLook; then the Marina trail's kite fliers', after the walkers': flierLook; then the
    // lagoon walk's walkers' and West Bluff's shop visitor's, after the fliers': visitorLook)
    const walkers = figures.transit && figures.crosswalk ? figures.walkers ?? [] : [];
    const fliers = figures.transit && figures.crosswalk && figures.walkers ? figures.fliers ?? [] : [];
    const visitors = fliers.length ? figures.visitors ?? [] : [];
    return { count: people.record.count, view: PEOPLE_VIEW, clips: figures.clips, walk: figures.walk, slots: figures.slots, shapes: figures.shapes, palette: figures.palette,
      looks: figures.riders ? [...figures.looks, ...figures.riders, ...(figures.transit ?? []), ...(figures.transit ? figures.crosswalk ?? [] : []),
        ...walkers.map((row) => row.slice(1)), ...fliers.map((row) => row.slice(1)), ...visitors.map((row) => row.slice(1))] : figures.looks };
  }
  // A walker's height off the surface is asked again only when they have moved (the view asks it
  // of everyone it draws every frame; most people within sight stand, sit out of reach of the
  // crowd's step, or have not moved since).
  let stood = [];
  const leap = { x: 0, z: 0 };
  /**
   * The people in sight after the last tick, as the game's view lists them for its figures
   * (view.js render, mirrored under a drift guard): everyone within PEOPLE_VIEW.farM of the cab,
   * the nearest first, the full figure for those within lod0M while its cap lasts and the light
   * one for the rest while its cap lasts; each where the view draws them (on the surface, a leap
   * out of the cab's way drawn as a shove aside) with the clip and pace it gives them. Rows of
   * PEOPLE_ROW, one person after another. The view keeps to those its camera sees; a headset has
   * no one way it looks, so the list is all round the cab.
   */
  /** A person's place in peopleInfo().looks by their id (a resident's is their place; FARE_RIDER_IDS, TRANSIT_RIDER_IDS). */
  const lookOf = (id) => (id >= FARE_RIDER_IDS.from ? people.record.count + (id - FARE_RIDER_IDS.from)
    : id >= TRANSIT_RIDER_IDS.from ? people.record.count + FARE_RIDER_IDS.count + ((id - TRANSIT_RIDER_IDS.from) % transitLooks())
      : id);
  /** How many of the F line's riders' looks the record keeps (none in an older record: they are not drawn). */
  const transitLooks = () => (people?.record?.figures?.riders ? people.record.figures.transit?.length ?? 0 : 0);
  /**
   * A person at the crosswalks' place in peopleInfo().looks, by their place in the record's
   * crosswalks (after the F line's riders'), or -1 where the record keeps no look for them (they are not drawn).
   */
  function crosswalkLook(w) {
    const figures = people?.record?.figures, k = crossings ? crossings.people.indexOf(w) : -1;
    if (!figures?.transit || !(k >= 0 && k < (figures.crosswalk?.length ?? 0))) return -1;
    return people.record.count + FARE_RIDER_IDS.count + figures.transit.length + k;
  }
  /**
   * A walker of the side streets or the market's place in peopleInfo().looks, by their id (after
   * the people at the crosswalks'), or -1 where the record keeps no look for them (they are not drawn).
   */
  let walkerLooksOf = null, walkerLooks = null;
  function walkerLook(id) {
    const figures = people?.record?.figures;
    if (!figures?.transit || !figures.crosswalk || !figures.walkers) return -1;
    if (walkerLooksOf !== figures) {
      walkerLooksOf = figures;
      walkerLooks = new Map(figures.walkers.map((row, k) => [row[0], k]));
    }
    const k = walkerLooks.get(id);
    return k === undefined ? -1 : people.record.count + FARE_RIDER_IDS.count + figures.transit.length + figures.crosswalk.length + k;
  }
  /**
   * A kite flier's place in peopleInfo().looks, by their id (after the walkers'), or -1 where the
   * record keeps no look for them (they are not drawn).
   */
  function flierLook(id) {
    const figures = people?.record?.figures;
    if (!figures?.transit || !figures.crosswalk || !figures.walkers || !figures.fliers) return -1;
    const k = figures.fliers.findIndex((row) => row[0] === id);
    return k < 0 ? -1 : people.record.count + FARE_RIDER_IDS.count + figures.transit.length + figures.crosswalk.length + figures.walkers.length + k;
  }
  /**
   * The lagoon walk's walkers' and West Bluff's shop visitor's place in peopleInfo().looks, by their
   * id (after the fliers'), or -1 where the record keeps no look for them (they are not drawn).
   */
  function visitorLook(id) {
    const figures = people?.record?.figures;
    if (!figures?.transit || !figures.crosswalk || !figures.walkers || !figures.fliers?.length || !figures.visitors) return -1;
    const k = figures.visitors.findIndex((row) => row[0] === id);
    return k < 0 ? -1 : people.record.count + FARE_RIDER_IDS.count + figures.transit.length + figures.crosswalk.length + figures.walkers.length + figures.fliers.length + k;
  }
  /** The fare's rider's place in peopleInfo().looks: -1 with no rider, or without figures. */
  const riderLook = () => (crowd?.passenger && people?.record?.figures ? lookOf(crowd.passenger.id) : -1);
  /**
   * The promenade's animals within the view's reach of the cab, ANIMAL_ROW each: the dogs in the
   * order of their walkers among the crowd's people, then the pigeons in their flocks' order; none
   * without figures (no one is drawn then).
   */
  const animalsPacked = () => (animals && people?.record?.figures ? animals.packed(car.x, car.z) : []);
  /** The bay's boats and the catamaran at the Ferry Building's float, as last posed: BOAT_ROW each (core/boats.mjs). */
  const boatsPacked = () => boats?.packed() ?? [];
  /** The air taxis in sight, as last posed: AIR_TAXI_ROW each (core/air-taxis.mjs). */
  const airTaxisPacked = () => airTaxis?.packed() ?? [];
  /** Each piece of the public art's level as last chosen, by art.ids (0 off, 1 its far model, 2 its near one: ART_LEVELS). */
  const publicArtPacked = () => art?.packed() ?? [];
  /**
   * The park's live groups as the app builds them (core/park-life.mjs info: `version`, and each
   * group's id, activity, origin and its members' parts, [shape, r, g, b]), or null with none.
   */
  const parkLifeInfo = () => {
    if (!parkLife) return null;
    const info = parkLife.info(), places = placeCrowds.map((c) => c.group()).filter(Boolean);
    return { shapes: PARK_SHAPES, hair: PARK_HAIR, part: PARK_PART, props: PARK_PROPS, prop: PARK_PROP, ...info, version: parkLifeVersion(), groups: places.length ? info.groups.concat(places) : info.groups };
  };
  /**
   * How many times the groups have changed: the park's and the places' crowds' changes together (each
   * crowd is drawn as one more group, after the park's), or -1 without park life.
   */
  const parkLifeVersion = () => (parkLife ? placeCrowds.reduce((n, c) => n + c.version, parkLife.version) : -1);
  /** The park's groups' parts as last posed (core/park-life.mjs packed, PARK_PART each), then the places' crowds'. */
  const parkLifePacked = () => {
    const own = parkLife?.packed() ?? [], places = placeCrowds.filter((c) => c.group());
    if (!places.length) return own;
    let n = own.length;
    for (const c of places) for (const m of c.group().members) n += m.length * PARK_PART;
    const out = new Float64Array(n);
    out.set(own);
    let at = own.length;
    for (const c of places) {
      c.packed(out, at);
      for (const m of c.group().members) at += m.length * PARK_PART;
    }
    return out;
  };
  /** Their props as last placed (core/park-life.mjs propsPacked, PARK_PROP each), less those on the people in bodies. */
  const parkPropsPacked = () => parkLife?.propsPacked() ?? [];
  /**
   * The props on the park's people in bodies as last placed (core/park-life.mjs bodyPropsPacked, PARK_BODY_PROP
   * each: as the figure would hold them, for the app places them on the posed body), none without the near bodies.
   */
  const parkBodyPropsPacked = () => (nearRecord?.bodies ? parkLife?.bodyPropsPacked() : null) ?? [];
  /** Marina Green's kites (core/kites.mjs): the kinds a piece names and its size; null in the harness. */
  const kitesInfo = () => kites?.info() ?? null;
  /** Their pieces as the last update left them (core/kites.mjs packed, KITE_PART each), none while they don't fly. */
  const kitesPacked = () => kites?.packed() ?? [];
  /**
   * The bay's boats and the air taxis posed by the page's clock, which runs from the drive's making
   * through every tick, crash and new drive alike (main.js `seconds`; its frame hands it to
   * `airTaxis(seconds,camera)` too).
   */
  function poseBoats() {
    boats?.pose(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, car);
    airTaxis?.pose(scenic * DT, { position: { x: car.x, y: car.y + BOATS_EYE_M, z: car.z } });
    // (main.js frame: `publicArt.update(camera.position,seconds)`, the cab for the camera)
    art?.update({ x: car.x, z: car.z });
    // (main.js frame: `marinaHouses?.update(camera.position)`, whose boulevard flies the kites by the
    // page's clock, performance.now(); here the drive's, as the boats')
    kites?.step(scenic * DT, { x: car.x, z: car.z });
  }
  /**
   * Those the pigeons step off from (view.js render's `list`, then `pcells=list.filter(it=>it.d<60)`):
   * the crowd's people not on a fare, its guests who show and the fare's rider while they show,
   * within 60 m of the cab, the rider first, then the nearest, then by id. The view lists only
   * those its camera sees; a headset's camera can turn to any of them, so all round here.
   * The crowd's people are looked for among those its own step keeps about the cab (crowd.mjs
   * stepCrowd `state.close`: everyone within its sim radius and 14 m when it last looked, at most 15
   * ticks or 10 m of the cab's travel ago, while nobody walks 14 m; race-quiet.mjs empties it when it
   * sends anyone away or back): the same people as all 1,700, without going through them each tick,
   * which the headset's JavaScript, without a JIT, feels.
   */
  function shyOf() {
    const cx = car.x, cz = car.z, list = [], pas = crowd.passenger, reach = PIGEON_VIEW.peopleM;
    const consider = (w) => { const d = Math.hypot(w.x - cx, w.z - cz); if (d < reach) list.push({ w, d }); };
    for (const w of crowd.close?.list ?? crowd.people) if (!w.onFare && Math.abs(w.x - cx) < reach && Math.abs(w.z - cz) < reach) consider(w);
    for (const w of guests()) if (w.visible !== false) consider(w);
    if (pas?.visible) consider(pas);
    // (view.js render's sort: the fare's rider, then anyone tumbling off a bonnet, then the nearest; no robots here)
    list.sort((a, b) => (a.w === pas ? -1 : b.w === pas ? 1 : 0) || (b.w.fall?.points ? 1 : 0) - (a.w.fall?.points ? 1 : 0) || a.d - b.d || a.w.id - b.w.id);
    return list;
  }
  /**
   * The view's list of people within `far` of the cab (view.js render, mirrored under a drift
   * guard): the crowd's (not those on a fare), the F line's riders on foot, the people at the
   * crosswalks and the walkers of the side streets and the market, the nearest first, and the fare's
   * rider ahead of all while they show; each { w, d, index (their look), rider }.
   */
  function peopleInSight(far) {
    const cx = car.x, cz = car.z, list = [];
    crowd.people.forEach((w, index) => {
      if (w.onFare || !(Math.abs(w.x - cx) < far) || !(Math.abs(w.z - cz) < far)) return;
      const d = Math.hypot(w.x - cx, w.z - cz);
      if (d > far) return;
      list.push({ w, d, index });
    });
    // (view.js render: `for(const w of otherPeople)if(w.visible!==false)consider(w);`: the F line's
    // riders on foot, each within FAR_M, at their own height; a rider inside a car is not drawn here)
    if (transitLooks() > 0) {
      for (const w of transitPeople) {
        if (w.visible === false) continue;
        const d = Math.hypot(w.x - cx, w.z - cz);
        if (d <= far) list.push({ w, d, index: lookOf(w.id) });
      }
    }
    // (and the people at the crosswalks, the first of the view's otherPeople)
    if (crossings) {
      for (const w of crossings.people) {
        const index = crosswalkLook(w);
        if (w.visible === false || index < 0) continue;
        const d = Math.hypot(w.x - cx, w.z - cz);
        if (d <= far) list.push({ w, d, index });
      }
    }
    // (and the Marina trail's kite fliers, main.js `trailLife.fliers`, among the view's otherPeople)
    if (trailLife) {
      for (const w of trailLife.fliers) {
        const index = flierLook(w.id);
        if (w.visible === false || index < 0) continue;
        const d = Math.hypot(w.x - cx, w.z - cz);
        if (d <= far) list.push({ w, d, index });
      }
    }
    // (and the lagoon walk's walkers and West Bluff's shop visitor, main.js `lagoonVisitors,shopVisitors`, among the view's otherPeople)
    for (const w of places?.visitors?.() ?? NO_ONE) {
      const index = visitorLook(w.id);
      if (w.visible === false || index < 0) continue;
      const d = Math.hypot(w.x - cx, w.z - cz);
      if (d <= far) list.push({ w, d, index });
    }
    // (and the walkers of the side streets and the market, main.js `residents`, among the view's otherPeople)
    for (const w of residents) {
      const index = walkerLook(w.id);
      if (w.visible === false || index < 0) continue;
      const d = Math.hypot(w.x - cx, w.z - cz);
      if (d <= far) list.push({ w, d, index });
    }
    // (view.js render's sort: anyone tumbling off a bonnet first, promenade/tumble.mjs `fall.points`, then the nearest;
    // the view's `reachOf` brings a robot forward, and the headset has no robots: robot-uprising/ comes with the guns)
    list.sort((a, b) => (b.w.fall?.points ? 1 : 0) - (a.w.fall?.points ? 1 : 0) || a.d - b.d || a.w.id - b.w.id);
    // (view.js render: `if(pas?.visible)consider(pas);`, and the list's sort puts them first: a
    // fare's rider while they wait, come to the cab and walk off; one of the residents keeps their
    // own look, one the dispatch sent has the look of their id)
    const pas = crowd.passenger;
    if (pas?.visible && Math.hypot(pas.x - cx, pas.z - cz) <= far) list.unshift({ w: pas, d: Math.hypot(pas.x - cx, pas.z - cz), index: lookOf(pas.id), rider: true });
    return list;
  }
  /** A cheering person's small hops (view.js consider: `+(w.thrill?cheerHop(w,state.tick):0)`, promenade/thrills.mjs), m. */
  const cheered = (w) => (w.thrill ? cheerHop(w, crowd.tick) : 0);
  /**
   * Where the view stands a person `d` from the eye: their own height, else the surface under them
   * (view.js `w.y??surface(w.x,w.z,w.base)`); and one within LOD0_M who carries their own height,
   * standing (not falling, not sunk), a little under the surface there is put back on it (view.js:
   * `w.y!==undefined&&!w.fall&&w.sunk===undefined&&d<LOD0_M?standingY(w.y,surface(w.x,w.z,w.base)):`, gait.mjs).
   */
  function standY(w, index, rider, d) {
    let y = w.y;
    if (y !== undefined && !w.fall && w.sunk === undefined && d < PEOPLE_VIEW.lod0M) return standingY(y, crowd.surface(w.x, w.z, w.base));
    if (y === undefined || y === null) {
      // (the rider moves most ticks: asked as they stand)
      const was = rider ? null : stood[index];
      if (was && was.x === w.x && was.z === w.z && was.base === w.base) y = was.y;
      else { y = crowd.surface(w.x, w.z, w.base); if (!rider) stood[index] = { x: w.x, z: w.z, base: w.base, y }; }
    }
    return y;
  }
  /**
   * The view's near tier for this tick (core/near-bodies.mjs): of the people within the reach a
   * body can be had, the fare's rider first and then the nearest, each where the view stands them
   * (a dodge's hop on top) with their look's phase.
   */
  function stepNear() {
    // (view.js: `const busy=!low&&state.people.some(w=>w.busy)`: a busy sidewalk's near tier is fewer and closer)
    const busy = crowd.people.some((w) => w.busy);
    const list = peopleInSight(nearReach(busy)).map(({ w, d, index, rider }) => ({
      w, d, y: standY(w, index, rider, d) + (w.dodge?.hop ?? 0) + cheered(w), phase: lookPhase(index),
    }));
    let others = null;
    const keep = (id) => {
      if (id < crowd.people.length || id === crowd.passenger?.id) return true;
      others ??= new Set(guests().map((w) => w.id));
      return others.has(id);
    };
    nearBodies.step(list, DT, crowd.tick, car, crowd.passenger ?? null, Boolean(crowd.lively), keep, busy);
  }
  /** The phase of a look (peopleInfo().looks[index][3]) without making the list. */
  function lookPhase(index) {
    const figures = people?.record?.figures;
    if (!figures) return 0;
    const runs = [figures.looks, figures.riders ?? [], figures.transit ?? [], figures.crosswalk ?? []];
    for (const rows of runs) {
      if (index < rows.length) return rows[index][3];
      index -= rows.length;
    }
    const walkers = figures.walkers ?? [], fliers = figures.fliers ?? [];
    const row = index < walkers.length ? walkers[index] : index < walkers.length + fliers.length ? fliers[index - walkers.length] : figures.visitors?.[index - walkers.length - fliers.length];
    return row ? row[4] : 0;
  }
  /**
   * The near bodies drawn after the last tick (core/near-bodies.mjs): NEAR_ROW numbers a body, then
   * its NEAR_PLAY clips; none without the record or on empty pavements.
   */
  function nearPacked() {
    // (and the run club's runners, in their runner bodies jumping, while the club is drawn: run-club.js draws its own;
    // and the green's visitors, in their bodies, during a visit: green-visitors.js draws its own)
    const club = runClub && nearRecord ? runClub.packed(nearRecord) : NO_ONE, green = greenVisitors && nearRecord ? greenVisitors.packed() : NO_ONE;
    if (!club.length && !green.length) return nearBodies ? Float64Array.from(nearBodies.packed(), (n) => finite(n)) : new Float64Array(0);
    return Float64Array.from([...(nearBodies ? nearBodies.packed() : NO_ONE), ...club, ...green], (n) => finite(n));
  }
  /**
   * The falls among the near bodies after the last tick (core/near-bodies.mjs NEAR_FALL each): the
   * people knocked over, leaping or getting up whose skeleton follows the tumble's joints after the
   * clips (view.js's fallers), then the run club's runners who are down (run-club.js `if(down)`), then the green's visitors
   * (green-visitors.js `member.body.pose(member.actor.root,member.person)`).
   */
  function nearFallsPacked() {
    const club = runClub && nearRecord ? runClub.fallsPacked(nearRecord) : NO_ONE, green = greenVisitors && nearRecord ? greenVisitors.fallsPacked() : NO_ONE;
    return Float64Array.from([...(nearBodies ? nearBodies.fallsPacked() : NO_ONE), ...club, ...green], (n) => finite(n));
  }
  /**
   * The green's visitors who dance, do push-ups, laugh, hug or kiss after the last tick (core/green-visitors.mjs
   * greenPacked, GREEN_MOVE each: green-poses.js laid over their clips), which the app lays over their bones.
   */
  function nearGreenPacked() {
    return Float64Array.from(greenVisitors && nearRecord ? greenVisitors.greenPacked() : NO_ONE, (n) => finite(n));
  }
  /**
   * Who carries a canvas tote among the near bodies after the last tick (core/near-bodies.mjs
   * totesPacked): their ids, in the order view.js hands market-bags.js their bodies, which the app
   * hangs a bag from. The run club's runners carry none.
   */
  function nearTotesPacked() {
    return Float64Array.from(nearBodies ? nearBodies.totesPacked() : NO_ONE, (n) => finite(n));
  }
  /**
   * The near bodies whose arms cheer or film a car going by fast after the last tick
   * (core/near-bodies.mjs gesturesPacked, NEAR_GESTURE each: gestures.mjs laid over the clips after
   * the glance), which the app lays over its bones; the run club's runners have none.
   */
  function nearGesturesPacked() {
    return Float64Array.from(nearBodies ? nearBodies.gesturesPacked() : NO_ONE, (n) => finite(n));
  }
  /**
   * The near bodies' record (tools/game-near-bodies.mjs nearCore, as an object or JSON text), or
   * null to draw every person as a figure. Returns how many bodies it has (0 for none).
   */
  function nearPeople(given) {
    nearRecord = given == null ? null : typeof given === 'string' ? JSON.parse(given) : given;
    nearBodies = crowd && nearRecord ? createNearBodies(nearRecord, options.nearGame, crowd.people) : null;
    // (the park's nearest grown-ups in bodies once there are bodies: park-life.mjs useBodies)
    parkLife?.useBodies(!!nearRecord?.bodies);
    return nearRecord?.bodies?.length ?? 0;
  }
  /**
   * The Marina trail's riders from the scene's record (trail-scene.mjs exportTrailLife, as an object
   * or JSON text), or null for none. Made once: a second record is not taken (the page rides its
   * riders on from its load). Returns how many riders there are (0 for none, or in the harness).
   */
  function trailRiders(given) {
    // (its kite fliers on main.js's `ground`, as view.js createKites stands them; and the northbound Embarcadero's
    // bike lane riders, main.js `lane:params.get('busy')==='0'?null:makeBikeLane(routeCurbs.segments),laneTop:curbTop`)
    if (!trailLife && given != null && !harness) {
      trailLife = createTrailLife(typeof given === 'string' ? JSON.parse(given) : given, { ground, lane: makeBikeLane(curbs.segments), laneTop: routeStoneTop });
      // (the sidewalks' backs run up to its path's edge: made again with it)
      if (backs) { backs = null; sidewalkBacks(); }
    }
    return trailLife?.riders.length ?? 0;
  }
  // The dashboard's street map (core/street-map.mjs: the game's street-map.js on tools/export-map.mjs's
  // record), or none.
  let streetMap = null, mapOps = null;
  /** Made once from the record (an object or JSON text); returns how many features its atlas holds (0 for none). */
  function useStreetMap(given) {
    if (!streetMap && given != null && !harness) streetMap = createCoreStreetMap(typeof given === 'string' ? JSON.parse(given) : given);
    return streetMap ? streetMap.info().features : 0;
  }
  /**
   * What instruments.js drawMap draws on the dashboard for the cab as the last tick left it: the
   * sheet street-map.js draws and where (core/street-map.mjs view), the route's line from 260 m
   * back to 290 m on every 3 m (main.js `pos` on `navigation`), and the stop's ring (main.js
   * `fareTarget(fare)`: a shift's ride's stop), or null without the map.
   */
  function mapView() {
    if (!streetMap) return null;
    const sheet = streetMap.view({ x: car.x, z: car.z, heading: car.heading });
    if (!sheet) return null;
    const way = navigation, s = way.nearest(car.x, car.z).s, line = [];
    const from = Math.max(0, s - 260), to = Math.min(way.length, s + 290);
    for (let at = from; at <= to; at += 3) { const p = way.at(at); line.push(finite(p.x), finite(p.z)); }
    const target = shift ? shift.target() : null;
    // (instruments.js paint: `const { here, ahead } = map.streets(car, !target);` ... `drawMap(car, pos, target, here, Boolean(goal))`;
    // drawMap: `map.names(ctx, car, { w, h, scale, cx: w * 0.5, cy: h * 0.7, tall, keep }, letters, street, namesMost);`)
    const { here = null } = streetMap.streets({ x: car.x, z: car.z, heading: car.heading }, false) ?? {};
    const names = streetMap.names({ x: car.x, z: car.z, heading: car.heading }, here);
    return { car: [finite(car.x), finite(car.z), finite(car.heading)], sheet, route: line, target: target ? [finite(target.x), finite(target.z)] : null, names };
  }
  /** The drawn sheet's words ({ id, words }; mapSheetOps then hands its operations), or null. */
  function mapSheet() {
    const sheet = streetMap?.sheet() ?? null;
    mapOps = sheet ? sheet.ops : null;
    return sheet ? { id: sheet.id, words: sheet.words } : null;
  }
  /** The operations of the sheet mapSheet last handed out (core/street-map.mjs MAP_OPS), or none. */
  function mapSheetOps() {
    return mapOps ? Float64Array.from(mapOps) : new Float64Array(0);
  }
  /** The bikes drawn after the last tick (core/trail-life.mjs TRAIL_ROW each, the nearest rider's first), or none. */
  function trailPacked() {
    return trailLife ? Float64Array.from(trailLife.packed(), (n) => finite(n)) : new Float64Array(0);
  }
  /** The fallen bikes drawn after the last tick, their riders thrown off (core/trail-life.mjs fallsPacked: core/trail-falls.mjs TRAIL_FALL_HEAD, then TRAIL_FALL_JOINT a joint), or none. */
  function trailFallsPacked() {
    return trailLife ? Float64Array.from(trailLife.fallsPacked(), (n) => finite(n)) : new Float64Array(0);
  }
  /** The trail life's own counts (core/trail-life.mjs info: its riders, the bike lane's riders and the lane's metres, bikes drawn), or null without the record. */
  function trailInfo() {
    return trailLife ? trailLife.info() : null;
  }
  /** The trail's kites and their lines drawn after the last tick (core/trail-life.mjs kitesPacked, TRAIL_KITE_PART each), or none. */
  function trailKitesPacked() {
    return trailLife ? Float64Array.from(trailLife.kitesPacked(), (n) => finite(n)) : new Float64Array(0);
  }
  /**
   * The boarding's record (tools/game-boarding.mjs gameBoarding, as an object or JSON text), or null
   * for none: the fare's rider then shows only seated. Returns how many bodies it has (0 for none).
   */
  function boardingRecord(given) {
    boarding = given == null ? null : createSliceBoarding(typeof given === 'string' ? JSON.parse(given) : given, {
      // (waterfront/occupants riderFileFor: `RIDER_FILES[characterFor(id,RIDER_FILES.length)]`)
      fileFor: (id) => RIDER_FILES[characterFor(id, RIDER_FILES.length)],
    });
    return boarding?.bodies ?? 0;
  }
  /** The fare's rider's boarding after the last tick (core/boarding.mjs BOARDING_ROW), or none. */
  function boardingPacked() {
    return boarding ? Float64Array.from(boarding.packed(), (n) => finite(n)) : new Float64Array(0);
  }
  /**
   * The walker whose drawn pose the boarding wants handed over (boarding/handoff.mjs: getting in
   * starts from the walker's last drawn pose): the fare's rider while they come to the cab, else -1.
   */
  function boardingWalker() {
    const rider = boarding && shift && crowd ? shift.rider() : null;
    return rider?.state === 'approaching' ? rider.id : -1;
  }
  /** The walker `id` as the app drew it (core/boarding.mjs BOARDING_WALKER, its body `body`); false if not taken. */
  function boardingWalkerPose(id, body, values) {
    return boarding ? boarding.walker(id, body, values) : false;
  }
  /** The fare's rider whose walker pose the boarding in progress started from, or -1. */
  function boardingHanded() {
    return boarding ? boarding.handed() : -1;
  }
  function peoplePacked() {
    const out = [];
    if (!crowd) return out;
    const list = peopleInSight(PEOPLE_VIEW.farM);
    let n0 = 0, n1 = 0;
    for (const { w, d, index, rider } of list) {
      // (view.js: one the near tier drew as a skinned body is not drawn as a figure, nor counted in a figure's cap)
      if (nearBodies?.near(w.id)) continue;
      const tier = d < PEOPLE_VIEW.lod0M && n0 < PEOPLE_VIEW.caps[0] ? 0 : n1 < PEOPLE_VIEW.caps[1] ? 1 : -1;
      if (tier < 0) continue;
      if (tier === 0) n0++; else n1++;
      const y = standY(w, index, rider, d);
      leapDrawOffset(w.dodge, 0, leap);
      const speed = w.dodge ? Math.hypot(w.dodge.vx, w.dodge.vz) : w.groundSpeed ?? w.v ?? 0;
      const moving = speed > PEOPLE_MOVING;
      out.push(index, tier, moving ? PEOPLE_CLIPS.walk : w.chat ? PEOPLE_CLIPS.talk : PEOPLE_CLIPS.idle,
        moving ? (w.jog && speed >= PEOPLE_JOG.from ? speed * PEOPLE_JOG.share : speed) : 0,
        w.x + leap.x, y + (w.dodge?.hop ?? 0) + cheered(w), w.z + leap.z, w.heading);
    }
    return out.map((n) => finite(n));
  }

  // The neighbourhood's kerb cars (KERB), as furnish() was given them: `kerbHomes` where each was
  // planned, `kerbCars` the game's records as they are now (kerb-cars.mjs moves a shoved one in place).
  let kerbHomes = [], kerbCars = [], kerb = createKerbCars(), kerbIndex = new Map(), kept = keepOutLookup([]);
  const kerbStirred = new Set();
  // Which of them stand (kerb-tiles.mjs): the streets planned round the cab, less the cars a held
  // fare clearway left out; and the clearways the drive holds (main.js fareKerb, fare-kerb.mjs).
  let kerbTiles = null, fareKerb = createFareClearways();
  // (main.js step: `simTick % 30 === 0 && fareKerb.release(...)`)
  const KERB_RELEASE_TICKS = 30;
  // Which of them are drawn whole (KERB_WHOLE), by their place in the record, and where the choice was last made.
  let kerbOrder = new Map(), wholeAt = null;
  const whole = new Set();
  // (a test's whole game: street-life/index.js itself looks its cars up, hands them over and steps them)
  const life = context?.streetLife ?? null;
  // The kerbs kept clear (main.js clearKerbCars): a race's zones (race/index.js raceKeepOut) and, always, the
  // slice's `kerbClear`, the game's rings that a mission starts from (missions/table.mjs ringRoom) and where the
  // shore path crosses a street (marina-trail/crossings.mjs crossingCircles(2.4)). The opening race's kerb cars
  // are nodes of their own in the scenery (`openingAway`: hidden, the kerbView event); a car another race keeps
  // away is told to the app one by one (`raceAway`, kerbOut), with those a held fare clearway leaves out.
  const kerbClear = Object.freeze((slice.kerbClear ?? []).map((z) => Object.freeze({ x: z.x, z: z.z, r: z.r })));
  let openingAway = false, raceAway = null, toldOut = new Set();
  /** main.js clearKerbCars(zones): `city.streetLife?.keepOut?.(all); parked.keepOut(all);`, `all` the zones and the rings and crossings. */
  function clearKerbs(zones, opening = false) {
    const all = [...zones, ...kerbClear];
    fleet?.keepOut(all);
    kept = keepOutLookup(all);
    life?.keepOut(all);
    openingAway = opening && zones.length > 0;
    raceAway = zones.length && !opening ? keepOutLookup(zones) : null;
    tellKerbOut();
  }
  /** The app told which kerb cars are away now (kerbOut, by place in kerbInfo().cars): a held clearway's, another race's. */
  function tellKerbOut() {
    if (!kerbHomes.length || life) return;
    const now = new Set(kerbTiles?.outPlaces() ?? []);
    if (raceAway) kerbHomes.forEach((home, i) => { if (raceAway(home)) now.add(i); });
    const hide = [...now].filter((i) => !toldOut.has(i)).sort((a, b) => a - b), show = [...toldOut].filter((i) => !now.has(i)).sort((a, b) => a - b);
    toldOut = now;
    if (hide.length || show.length) events.push({ type: 'kerbOut', hide, show });
  }
  // (index.js indexCar, unindexCar)
  function indexKerb(c) {
    c.cell = Math.floor(c.x / KERB.cellM) + ',' + Math.floor(c.z / KERB.cellM);
    if (!kerbIndex.has(c.cell)) kerbIndex.set(c.cell, []);
    kerbIndex.get(c.cell).push(c);
  }
  function unindexKerb(c) {
    const l = kerbIndex.get(c.cell);
    if (!l) return;
    const i = l.indexOf(c); if (i >= 0) l.splice(i, 1);
    if (!l.length) kerbIndex.delete(c.cell);
  }
  /** Every kerb car at its kerb again, as planned (a new drive). */
  function standKerb() {
    kerb = createKerbCars();
    kerbIndex = new Map();
    kerbStirred.clear();
    kerbCars = kerbHomes.map((home) => ({ ...home }));
    kerbOrder = new Map(kerbCars.map((c, i) => [c, i]));
    for (const c of kerbCars) indexKerb(c);
    // (no clearway is held on a new drive, and no street is planned until the cab is placed: those
    // left out of the last drive's are back, kerbOut)
    fareKerb = createFareClearways();
    kerbTiles = kerbHomes.length && !life ? createKerbTiles(kerbHomes, slice.tiles) : null;
    tellKerbOut();
  }
  /**
   * The streets round the cab planned as the game's streamer brings them in (kerb-tiles.mjs): a car
   * a held clearway leaves out of its street's plan leaves the street (the cab meets it no more, no
   * fare's stop sees it), and one whose street is planned again without it held comes back. The app
   * is told both: "kerbOut", `hide` and `show` by place in kerbInfo().cars.
   */
  function streamKerb() {
    if (!kerbTiles) return;
    const changes = kerbTiles.update(car);
    if (!changes) return;
    for (const i of changes.out) unindexKerb(kerbCars[i]);
    for (const i of changes.back) indexKerb(kerbCars[i]);
    tellKerbOut();
  }
  /**
   * main.js settledKerb: a kerb is settled for a fare's stop where its street stands planned (street-life
   * plannedOver), or where it is far enough from `at` (UNPLANNED_STOP_M) to be planned unseen round a
   * held stop. Without kerb cars every kerb is.
   */
  function settledKerb(box, at) {
    if (life) return !life.plannedOver || life.plannedOver(box) || boxDistance(box, at.x, at.z) > UNPLANNED_STOP_M;
    return !kerbTiles || kerbTiles.plannedOver(box) || boxDistance(box, at.x, at.z) > UNPLANNED_STOP_M;
  }
  /** street-life clearway(): the circles held from now on, for the streets planned after this. */
  function holdClearway() {
    const zone = fareKerb.zone();
    if (life) life.clearway?.(zone); else kerbTiles?.clearway(zone);
  }
  /** main.js holdStops: a booked fare's pickup and drop held clear of the kerb cars planned from now on. */
  function holdStops(path, job) {
    fareKerb.book(path, job);
    holdClearway();
  }
  /**
   * main.js step, every KERB_RELEASE_TICKS: a held stop is given back once the cab is CLEARWAY_RELEASE_M
   * from it, but for the stops of the ride it is on, and in a race those of the park ride reserved
   * (`fareKerb.release(car, fareTarget(fare) ? fare : race.active() ? parkTrip?.fare : null)`).
   */
  function releaseStops() {
    // (and through the place's seconds after the line, until sticky books it)
    const fare = shift?.target() ? shift.fare : race?.active() ? parkTrip?.fare : null;
    if (fareKerb.release(car, fare)) holdClearway();
  }
  /** The kerb cars within `reach` of (x, z) (box test), not kept out (index.js carsNear). */
  function kerbNear(x, z, reach) {
    const out = [];
    if (!kerbIndex.size) return out;
    const i0 = Math.floor((x - reach) / KERB.cellM), i1 = Math.floor((x + reach) / KERB.cellM), j0 = Math.floor((z - reach) / KERB.cellM), j1 = Math.floor((z + reach) / KERB.cellM);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const c of kerbIndex.get(i + ',' + j) ?? [])
      if (Math.abs(c.x - x) <= reach && Math.abs(c.z - z) <= reach && !kept(c)) out.push(c);
    return out;
  }
  /**
   * The kerb cars in the 20 m cells a box [x0, z0, x1, z1] reaches with 3 m to spare, each where it
   * stands now (index.js standingCars): a fare's stop is booked clear of them (fare-kerb.mjs kerbFree).
   */
  function standingKerbCars(box) {
    if (life) return life.standingCars(box);
    const out = [];
    if (!box || !kerbIndex.size) return out;
    const pad = KERB.standingPadM, i0 = Math.floor((box[0] - pad) / KERB.cellM), i1 = Math.floor((box[2] + pad) / KERB.cellM), j0 = Math.floor((box[1] - pad) / KERB.cellM), j1 = Math.floor((box[3] + pad) / KERB.cellM);
    // (a street not planned yet has none, kerb-tiles.mjs; those left out of a plan are out of the index)
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const c of kerbIndex.get(i + ',' + j) ?? []) if (!kerbTiles || kerbTiles.planned(kerbOrder.get(c))) out.push(c);
    return out;
  }
  /**
   * The kerb cars near a point as plain circles with no body, three along each (street-life/index.js nearby with `fixed`,
   * as main.js carsToPart asks it): no key is given out, as kerb.body would.
   */
  function kerbCircles(point) {
    if (life) return life.nearby(point, { fixed: true });
    const out = [];
    for (const c of kerbNear(point.x, point.z, KERB.meetM)) {
      const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r;
      for (const a of [-along, 0, along]) out.push({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body: undefined });
    }
    return out;
  }
  /** Kerb cars near a point as circles, three along each, carrying the body the cab can shove (index.js nearby). */
  function kerbNearby(point) {
    if (life) return life.nearby(point);
    const out = [];
    for (const c of kerbNear(point.x, point.z, KERB.meetM)) {
      const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r;
      const body = kerb.body(c);
      for (const a of [-along, 0, along]) out.push({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body });
    }
    return out;
  }
  /**
   * A kerb car as the game draws it (index.js put and carEuler: the fleet's lift over its place,
   * turned YXZ by its slope less its rock, about `angle`), in the chassis's terms of POSE_FIELDS:
   * the kit's car has its nose at +z, so its heading is pi - angle and its pitch turns the other way.
   */
  function kerbPose(c) {
    return { x: c.x, y: c.y + fleetDrawLift(c.x, c.z) + rockLift(c.rock), z: c.z, heading: kerbHeading(c.angle),
      pitch: (c.rock?.pitch ?? 0) - (c.pitch ?? 0), roll: (c.roll ?? 0) - (c.rock?.roll ?? 0) };
  }
  /**
   * After the car's tick: the kerb cars it struck take the blow and every struck car slides on
   * (index.js step), and each one moving is told to the app, tick by tick, then once more at rest.
   */
  function shoveKerb(contacts) {
    // (main.js: a shoved car stops short of anyone near it)
    if (life) { life.step(contacts, world, DT, peopleNear); return; }
    if (!kerbCars.length) return;
    kerb.hit(contacts);
    const moved = kerb.moving() ? kerb.step(world, DT, (c) => kerbNear(c.x, c.z, KERB.othersM), peopleNear) : [];
    for (const c of moved) {
      const cell = Math.floor(c.x / KERB.cellM) + ',' + Math.floor(c.z / KERB.cellM);
      if (cell !== c.cell) { unindexKerb(c); indexKerb(c); }
      events.push({ type: 'kerb', id: c.id, ...kerbPose(c), rest: false });
    }
    for (const c of kerbStirred) {
      if (moved.includes(c)) continue;
      events.push({ type: 'kerb', id: c.id, ...kerbPose(c), rest: true });
      kerbStirred.delete(c);
    }
    for (const c of moved) kerbStirred.add(c);
  }
  /** Which kerb cars stand: all of them, or (`course` false) all but those the opening race keeps off its street. */
  function kerbView() {
    if (kerbHomes.length) events.push({ type: 'kerbView', course: !openingAway });
  }
  /**
   * Which kerb cars are drawn whole (KERB_WHOLE; index.js refresh and real-cars.js show), told to
   * the app as the choice changes: the cars not kept out within the range of the cab, by the
   * straight distance the game measures from its camera, those with a model for their body, the
   * ones at or ahead of the cab before the ones behind, nearest first, up to the count. Made again
   * when the cab has moved or turned as far as the game's camera must (`force`: at once, and the
   * app is told the whole choice: a new drive, the race's grid).
   */
  function kerbWholeView(force = false) {
    // (no kerb cars, or a test's whole game, which draws its own)
    if (!kerbHomes.length || life) { whole.clear(); return; }
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    if (!force && wholeAt && Math.hypot(car.x - wholeAt.x, car.y - wholeAt.y, car.z - wholeAt.z) <= KERB_WHOLE.stepM
      && fx * wholeAt.fx + fz * wholeAt.fz >= KERB_WHOLE.turn) return;
    wholeAt = { x: car.x, y: car.y, z: car.z, fx, fz };
    // (real-cars.js realCarZone)
    const zone = KERB_WHOLE.zones.find((o) => car.x >= o.box[0] && car.x <= o.box[2] && car.z >= o.box[1] && car.z <= o.box[3]) ?? null;
    const range = zone?.range ?? KERB_WHOLE.rangeM, max = zone?.max ?? KERB_WHOLE.max;
    const close = [];
    for (const c of kerbNear(car.x, car.z, range)) {
      const d = Math.hypot(c.x - car.x, c.y - car.y, c.z - car.z);
      if (d < range && KERB_WHOLE.models[c.type]) close.push({ i: kerbOrder.get(c), d, behind: (c.x - car.x) * fx + (c.z - car.z) * fz < -c.half });
    }
    close.sort((a, b) => a.behind - b.behind || a.d - b.d || a.i - b.i);
    const now = new Set(close.slice(0, max).map((o) => o.i));
    if (force) whole.clear();
    const show = [...now].filter((i) => !whole.has(i)).sort((a, b) => a - b), hide = [...whole].filter((i) => !now.has(i)).sort((a, b) => a - b);
    for (const i of hide) whole.delete(i);
    for (const i of show) whole.add(i);
    // (`show`, `hide`: cars by their place in kerbInfo().cars; `reset`: no car is whole but those shown)
    if (force || show.length || hide.length) events.push({ type: 'kerbWhole', reset: force, show, hide });
  }
  /**
   * The kerb cars as they stand at their kerbs (kerbPose), in the record's order; `away`: kept out
   * now; `half` and `paint` (linear red, green, blue) are the game's record of the car, for the
   * one drawn whole; `whole`: KERB_WHOLE. Null when the street has none.
   */
  function kerbInfo() {
    if (!kerbHomes.length) return null;
    return {
      whole: { ...KERB_WHOLE, fit: [...KERB_WHOLE.fit], zones: KERB_WHOLE.zones.map((o) => ({ ...o, box: [...o.box] })), models: { ...KERB_WHOLE.models } },
      cars: kerbHomes.map((home) => ({ id: home.id, type: home.type, ...kerbPose(home), half: home.half, ...(home.color ? { paint: [...home.color] } : {}), ...(kept(home) ? { away: true } : {}) })),
    };
  }

  /** The fixtures of the cell at (x, z) and the eight round it (roadside.js nearby). */
  function fixturesNear(x, z) {
    const out = [];
    if (!fixtures.size) return out;
    const cx = Math.floor(x / FURNISHINGS.cellM), cz = Math.floor(z / FURNISHINGS.cellM);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const prop of fixtures.get((cx + dx) + ',' + (cz + dz)) ?? []) out.push(prop);
    return out;
  }
  function obstaclesNear(car) {
    // (roadside.js nearby: the fixtures of the cells round the car, then the props within 9 m, each as the breakable-props obstacle)
    breakables.begin();
    const out = [];
    for (const prop of fixturesNear(car.x, car.z)) {
      const obstacle = breakables.obstacle(prop, car);
      if (obstacle) out.push(obstacle);
    }
    for (const prop of propsNear(world, car.x, car.z, 9)) {
      const obstacle = breakables.obstacle(prop, car);
      if (obstacle) out.push(obstacle);
    }
    for (const c of cones) if (!knocks.knocked(c.key) && Math.hypot(car.x - c.x, car.z - c.z) < CONES.reachM) out.push({ x: c.x, z: c.z, r: CONES.r, person: false, knock: c.key });
    // (harborGrade.wrapRoadside: the railing's circles within 9 m after the roadside's own)
    if (harbor) out.push(...harbor.nearby(car));
    return out;
  }
  /** What stands or drives near a point, as the race's cars meet it (main.js nearbyObjects: the street furniture kit, the city's places, the roadside, the south waterfront, the market's tables, the public art, the parked cars, the traffic, the streetcars, the Wharf loop's streetcars and poles, the cable cars, the kerb cars). */
  const around = (point) => [...(runClub ? runClub.nearby(point) : []), ...(kit ? kit.nearby(point) : []), ...(places ? places.nearby(point) : []), ...(presidio ? presidio.nearby(point) : []), ...streetNear(point), ...(south ? south.standing(point) : []), ...ferryStallContacts(tents, point, stalls ? knocks : null), ...(art ? art.nearby(point) : []), ...(fleet ? fleet.nearby(point) : []), ...(traffic ? traffic.nearby(point) : []), ...railsNear(point), ...(wharfCars ? wharfCars.nearby(point) : []), ...(cable ? cable.nearby(point) : []), ...kerbNearby(point)];
  // (what a rival meets on the street: the fixtures and props still standing, each solid; only the player's car knocks one over)
  const STANDING = Object.freeze({ speed: 0, lateral: 0 });
  function streetNear(point) {
    const out = [];
    for (const prop of fixturesNear(point.x, point.z)) {
      const obstacle = breakables.obstacle(prop, STANDING);
      if (obstacle) out.push(obstacle);
    }
    for (const prop of propsNear(world, point.x, point.z, 9)) {
      const obstacle = breakables.obstacle(prop, STANDING);
      if (obstacle) out.push(obstacle);
    }
    for (const c of cones) if (!knocks.knocked(c.key) && Math.hypot(point.x - c.x, point.z - c.z) < CONES.reachM) out.push({ x: c.x, z: c.z, r: CONES.r, person: false, knock: c.key });
    if (harbor) out.push(...harbor.nearby(point));
    return out;
  }

  /**
   * A cone as the game draws it (roadside.js drawCone): standing, its root at its place, the model
   * a little over the root and turned its own way; struck, the root at the knocks' pose (knockables/
   * pose.js knockedMatrix: from the body's centre of mass down to its base, turned by q). Where the
   * model's foot is; standing, its compass `heading` (the model turned by `-heading` about the
   * vertical); struck, `q`, its whole turn (x, y, z, w) with its own; and `tilt`, how far it leans
   * from upright (body.mjs tiltOf, as roadside.js tells its cones).
   */
  function conePose(c, i) {
    const pose = knocks.pose(c.key);
    if (!pose) return { x: c.x, y: c.y + CONES.modelLift, z: c.z, heading: -(i * CONES.modelTurn) || 0, tilt: 0 };
    // (the model's foot `modelLift` over the root's base, so from the centre `cy - modelLift` down; turned on by its own `i * modelTurn`)
    const { at, turn } = knockDrawn({ ...pose, cy: pose.cy - CONES.modelLift }, -i * CONES.modelTurn);
    return { x: at[0], y: at[1], z: at[2], heading: 0, q: turn, tilt: tiltOf(pose) };
  }
  /** After the car's tick (roadside.js update): each cone the knocks moved is told to the app, tick by tick until it lies still, and again if it is struck where it lies. */
  function stepCones() {
    cones.forEach((c, i) => {
      const pose = knocks.pose(c.key);
      if (pose === c.drawn && (!pose || c.settled)) return;
      c.drawn = pose; c.settled = !pose || Boolean(pose.rest);
      events.push({ type: 'cone', index: i, id: c.key, ...conePose(c, i), rest: c.settled });
    });
  }
  /** A new drive (roadside.js reset; the knocks are reset with the drive): every cone stands at its place again, its root on the road. */
  function standCones() {
    for (const c of cones) {
      c.y = meshGroundHeight(world, c.x, c.z) + CONES.lift + kerbContact(c.x, c.z);
      c.drawn = null; c.settled = true;
    }
  }
  /** Where every cone is, told to the app (a new drive, or the race at its grid). */
  function coneView() {
    cones.forEach((c, i) => events.push({ type: 'cone', index: i, id: c.key, ...conePose(c, i), rest: true }));
  }

  /**
   * The street's furnishings (FURNISHINGS), as the scenery pack lists what it draws: `given` is its
   * record (scenery.json, as an object or JSON text) or that record's `furnishings`:
   * { lamps: [{ id, x, z }], stones: [{ id, x, z }], knockables: [{ id, kind, x, y, z, yaw }] }.
   * The record's `kerbCars` (KERB) come with it: { cars: [{ id, type, x, y, z, angle, pitch, half, r }] },
   * the game's own records (street-life/plan.mjs planKerb).
   * Until this is called the street has none (the scenery pack is optional). Starts the drive
   * again as reset() does. Returns how many of each it took.
   */
  function furnish(given) {
    let doc = given;
    if (typeof doc === 'string') { try { doc = JSON.parse(doc); } catch { doc = null; } }
    const f = doc?.furnishings ?? doc ?? {};
    const placed = (list) => (Array.isArray(list) ? list : []).filter((e) => e && typeof e.id === 'string' && Number.isFinite(e.x) && Number.isFinite(e.z));
    fixtures = new Map();
    const fix = (prop) => {
      const key = Math.floor(prop.x / FURNISHINGS.cellM) + ',' + Math.floor(prop.z / FURNISHINGS.cellM);
      if (!fixtures.has(key)) fixtures.set(key, []);
      fixtures.get(key).push(prop);
    };
    const allLamps = placed(f.lamps), stones = placed(f.stones);
    // (the south waterfront's lamp posts the pack draws are that module's own, which the core meets
    // as south-contacts.mjs has them: each is named here by the piece the pack draws of it, which
    // stands where the game stands the lamp; the roadside's lamps are the rest)
    const lamps = allLamps.filter((l) => l.style !== 'south');
    southDrawn = new Map();
    for (const l of allLamps) {
      if (l.style !== 'south') continue;
      const lamp = south?.lamps.find((s) => Math.abs(s.x - l.x) < 0.05 && Math.abs(s.z - l.z) < 0.05);
      if (lamp) southDrawn.set(lamp.id, l.id);
    }
    // (roadside.js addLamp and embarcadero/ferry-lamps.js crossingStones, as createRoadside lists them: the lamps, then the stones)
    for (const lamp of lamps) fix({ id: lamp.id, kind: 'lamp', x: lamp.x, z: lamp.z, ...PROP_SPECS.lamp, r: FURNISHINGS.lampR });
    for (const stone of stones) fix({ kind: 'bollard', id: stone.id, x: stone.x, z: stone.z, r: FURNISHINGS.stoneR });
    // (street-furniture-layer.js: what its source gives the knockables for an item)
    // (street-furniture-layer.js near: `{ key, kind, x, z, y, yaw }`, the weight and size the knockables' own table's)
    light = placed(f.knockables).filter((k) => FURNISHINGS.knocked.includes(k.kind)).map((k) => ({ key: k.id, kind: k.kind, x: k.x, z: k.z, y: finite(k.y), yaw: finite(k.yaw) }));
    // (fans-view.js frame: `occupied = furniture && furnitureBlocksFans(furniture)`, the street's
    // furniture items the game draws round the fans; here the light things the scenery pack draws)
    stand?.occupy(light);
    const num = (e, keys) => keys.every((k) => Number.isFinite(e[k]));
    kerbHomes = placed((doc?.kerbCars ?? f.kerbCars)?.cars).filter((e) => typeof e.type === 'string' && num(e, ['y', 'angle', 'half', 'r']) && e.half > 0 && e.r > 0)
      .map((e) => Object.freeze({ id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, angle: e.angle, pitch: finite(e.pitch), roll: finite(e.roll), half: e.half, r: e.r,
        ...(Number.isFinite(e.height) ? { height: e.height } : {}),
        // (the car's paint, linear red, green and blue: plan.mjs gives every kerb car one, and a whole car is drawn in it)
        ...(Array.isArray(e.color) && e.color.length === 3 && e.color.every(Number.isFinite) ? { color: Object.freeze([...e.color]) } : {}) }));
    finishStop = bookFinishStop();
    if (car) reset(); else standKerb();
    return { lamps: allLamps.length, stones: stones.length, knockables: light.length, kerbCars: kerbHomes.length };
  }

  /**
   * A loose thing as knockables/pose.js knockedMatrix draws it: from its base, `at` = the body's centre (x, y, z) + q (0, -cy, 0),
   * turned by q; and `turn`, q times the turn about +y its drawing stands at already (q yaw^-1, yaw the source's).
   */
  function knockDrawn(pose, yaw, rest = null) {
    const [x, y, z, w] = pose.q, cy = pose.cy;
    // (q (0, -cy, 0): v + w t + u x t, t = 2 u x v)
    const tx = 2 * z * cy, tz = -2 * x * cy;
    const at = [pose.x + w * tx + y * tz, pose.y - cy + (z * tx - x * tz), pose.z + w * tz - y * tx];
    // (a thing whose drawing stands at a whole turn of its own, `rest` [a, b, c, d], as a bike-share station's bikes and row on a
    // tilted kerb: the app turns it by q rest^-1)
    if (rest) {
      const [a, b, c, d] = rest;
      return { at, turn: [x * d - w * a - y * c + z * b, y * d - w * b + x * c - z * a, z * d - w * c - x * b + y * a, w * d + x * a + y * b + z * c] };
    }
    const s = Math.sin(yaw / 2), c = Math.cos(yaw / 2);
    return { at, turn: [x * c + z * s, y * c - w * s, z * c - x * s, w * c + y * s] };
  }
  /**
   * After the car's tick: the light things its body reached are thrown (the game's knocks.step),
   * and each one in the air or sliding is told to the app as the game draws it (knockables/pose.js
   * knockedMatrix: where its base is and how the body has turned it; the thing's own turn stays in
   * its drawn model), tick by tick until it lies still, and again if the car strikes it where it lies.
   */
  function knockLight(contacts) {
    if (!light.length && !bikeShare && !runClub && !jefferson && !kit?.knockable.size && !cones.length && !stallItems.length && !streetWalkers) return;
    // (for the tests: the car as its body step left it, which the knocks take)
    options.knockTap?.(car);
    // (main.js `car = knocks.step(car, DT, contacts)`: a heavy blow joins the car's own contacts, for the springs' jolt and the crash's sound)
    car = knocks.step(car, DT, contacts);
    // (a thing is thrown from where it stood, within the car's length of the car; a bike-share station's row anywhere along it,
    // with the bikes still in its docks: every thing of a station near the car)
    const docked = bikeShare ? bikeShare.near(car, CAR.halfLength + 3 + BIKE_ROW_M) : NO_ONE, along = new Set(docked);
    // (and a café patio's set where it stands on its stone)
    const sets = streetWalkers ? streetWalkers.patios.near(car, CAR.halfLength + 3) : NO_ONE;
    for (const item of [...light, ...docked, ...(runClub ? runClub.items : []), ...(kit ? kit.items : []), ...sets, ...stallItems, ...(jefferson ? jefferson.stands : [])]) {
      const key = item.key ?? item.knock;
      if (!key || (!along.has(item) && (Math.abs(item.x - car.x) > CAR.halfLength + 3 || Math.abs(item.z - car.z) > CAR.halfLength + 3))) continue;
      // (the turn its drawing stands at: the source's `yaw`, for the kit's things `-it.heading`; a bike-share thing's whole turn)
      if (knocks.knocked(key) && !flung.has(key)) {
        flung.set(key, null);
        knockYaw.set(key, item.knock ? -item.heading : item.yaw ?? 0);
        if (along.has(item)) knockRest.set(key, bikeShare.rest(key));
      }
    }
    for (const [key, was] of flung) {
      const pose = knocks.pose(key);
      if (!pose) continue;
      if (was === true && pose.rest) continue;
      // (knockables/pose.js knockedMatrix: the body turns about its centre of mass, `cy` over its base; its model stands on
      // its base, so it is drawn from the base `at` = centre + q (0, -cy, 0), turned by q. The drawn thing already stands at
      // its own turn about +y, `yaw` as its source gave it, which the body's q began from: the app turns it by q yaw^-1.)
      const { at, turn } = knockDrawn(pose, knockYaw.get(key) ?? 0, knockRest.get(key));
      events.push({ type: 'knock', id: key, kind: pose.kind, x: at[0], y: at[1], z: at[2], q: turn, rest: Boolean(pose.rest) });
      flung.set(key, Boolean(pose.rest));
    }
    tellSpill();
  }

  /**
   * The trash a struck litter bin spills (knocks.mjs SPILL: a tied bag, cups, crumpled paper and a takeout box,
   * its pieces loose bodies of the game's knocks), as knockables/spill-view.js draws it: each piece at
   * knockedMatrix(body), its model standing on its base with no turn of its own. The view looks again when the
   * knocks change and while anything moves; so does this, and once more as the last moving piece stops (the view
   * keeps the pose of the tick before; the headset has each where its body lies). A piece is told ("spill": its
   * number, kind, base x, y, z and turn q) as it comes loose, each tick it moves and once as it comes to rest. The
   * knocks keep SPILL.most pieces about at once, clearing the oldest for a new bin's: those are told gone (`hide`,
   * their numbers).
   */
  function tellSpill() {
    if (knocks.changes() === spillChanges && !spillAwake && !(spilt.size && knocks.moving())) return;
    spillChanges = knocks.changes();
    spillAwake = false;
    const live = new Set();
    knocks.spilled((kind, body) => {
      live.add(body);
      let seen = spilt.get(body);
      if (!seen) { seen = { index: spillMade++, rest: false, told: false }; spilt.set(body, seen); }
      if (!body.rest) spillAwake = true;
      if (seen.told && seen.rest && body.rest) return;
      const { at, turn } = knockDrawn(body, 0);
      events.push({ type: 'spill', index: seen.index, kind, x: at[0], y: at[1], z: at[2], q: turn, rest: Boolean(body.rest) });
      seen.told = true;
      seen.rest = Boolean(body.rest);
    });
    const hide = [];
    for (const [body, seen] of spilt) if (!live.has(body)) { hide.push(seen.index); spilt.delete(body); }
    if (hide.length) events.push({ type: 'spill', hide });
  }

  // The opening race's grid slot (exported from waterfront/sticky openingGrid), else the course's start lane.
  const startPose = () => def.grid ?? route.at(def.start, route.lane(def.start) + def.slot);
  // The assisted driver pulls up at the kerb a few metres past the finish line. Where the
  // neighbourhood's kerb cars stand in the way of that, by the game's own test of a fare's stop
  // (fare-kerb.mjs kerbFree, on the cars furnish() was given), it stops beside their row instead,
  // as far out from the kerb as the game books such a stop (journey.mjs openCurb: LANE_SIDE_M),
  // double-parked as taxis do. No car that stands is moved for it.
  function bookFinishStop() {
    const s = def.finish + 5, lane = route.lane(s);
    const at = (d) => { const p = route.at(s, d); return { x: p.x, z: p.z, s: p.s, heading: p.heading }; };
    const standing = (box) => kerbHomes.filter((c) => c.x + c.half >= box[0] && c.x - c.half <= box[2] && c.z + c.half >= box[1] && c.z - c.half <= box[3]);
    const free = (stop) => kerbFree(route, { ...stop, side: 1 }, standing);
    const kerbside = at(lane + 1.6);
    if (!kerbHomes.length || free(kerbside)) return kerbside;
    const beside = at(Math.max(1, route.street(s).width / 2 - LANE_SIDE_M));
    return free(beside) ? beside : at(lane);
  }
  let finishStop = bookFinishStop();

  let car, previousCar, suspension, previousSuspension, progress, help, tick, recoveries, keySteer, keyPedal;
  /** The race round the car (race-session.mjs), or null in a free drive. */
  let race = null;
  // (race/index.js: the NOS outside a race and its held drift, street-boost.mjs; a new drive, a full rack)
  const streetBoost = createStreetBoost();
  // Bay FM's host (core/bay-fm.mjs), made at the app's first radio frame: it lives as long as the core, as the game's lives as long as the page.
  let bayFm = null;
  /** The taxi shift round the car (fare-session.mjs), or null; `fareNow`: what its tick found before the controls were read. */
  let shift = null, fareNow = null;
  /** The game's fare run round the shift (fare-run.mjs), or null. */
  let run = null;
  /** The bump meter of a taxi ride (core/bump-meter.mjs, waterfront/bumps), made with a shift, or null. */
  let bumps = null;
  /**
   * The race's own effects (core/race-fx.mjs: race/fx.js's smoke, rubber, sparks and flames), made
   * with each race and stepped after its ticks; null in a free drive, the headless harness or with
   * `raceFx: false`.
   */
  let raceFx = null;
  let lastInput = { throttle: 0, steer: 0, brake: 0, actions: 0 };
  let engine = null, hum = driveMix(0, 0);
  // (main.js: `let tireSound = 0, wheelSpray = 0;`, the tyres' loudest slide and spray the car's sound
  // hears, and the car's sound itself, car-sound.mjs on a stand-in graph: core/car-voice.mjs)
  let tireSound = 0, wheelSpray = 0, carVoice = null, nosSound = null;
  /**
   * race/index.js nos(), the player's NOS now as its sound reads it: `const b = meterNow(); return { firing:
   * firing(b), t: Math.max(0, b.t), fresh: b.fresh, bursts: car3.boost.bursts + street.bursts, empties, units:
   * b.units };`, its meterNow `(streetOn && !tuneOn ? street : car3.boost)` and one count of dry presses.
   * The race car's meter is the race's (core/race-session.mjs; with none, a fresh race car's, createRaceCar(0)).
   */
  function nosNow() {
    const street = streetBoost.meter(), inRace = race?.nos() ?? null;
    const b = streetBoost.on() && !inRace?.tuneOn ? street : inRace ?? { firing: false, t: 0, fresh: false, units: 0 };
    return { firing: b.firing, t: b.t, fresh: b.fresh, bursts: (inRace?.bursts ?? 0) + street.bursts, empties: (inRace?.empties ?? 0) + street.empties, units: b.units };
  }
  let speedHistory = [];
  let hitSpeed = 0;
  // What the cab strikes, for the ear (street-audio.js: its impact tracker and, in voices.js, the count of recorded strikes).
  let impacts = createImpactTracker(), strikes = 0, scrapeLoop = null;
  // (and the grind the voice synthesises: the loop playing, and the knocks inside grinds so far)
  let grind = null, panelKnocks = 0, heardScrape = null;
  const bodyFilter = createBodyFilter();
  // The marks the tyres lay (core/tyre-marks.mjs: the game's tire-trails.js, `createTireTrails(scene,
  // (x, z) => highwayLevel(x, z, car?.y ?? 0, ground(x, z)), curbs)` in main.js: on the ground, or on the
  // highway's deck the car is on; the curbs whose contact steps the car)
  const trails = harness || options.tyreMarks === false ? null : createSliceTrails((x, z) => highwayLevel(x, z, car?.y ?? 0, ground(x, z)), kerbContact);
  // A controller's pulses (main.js: `gamepadDriving`, set while the pad steers or a trigger or RB is
  // pressed and dropped while keys or touch drive, and `nextPulse`, the tick before which no other plays)
  let padDriving = false, nextPulse = 0;
  // (whose hands are on the controls, for the calm ride's card, sticky/index.js hintDevice: 'pad' a controller, 'gaze' the headset's
  // look and pinch, else 'keys')
  let handsOn = 'keys';
  // The reset prompt (main.js: `resetHint.update({ car, tumble, resetIn, throttle, driving, held, race,
  // racing, ... })` once a tick, reset-hint-view.js stepping the game's reset-hint.mjs): what the
  // device remembers of it is kept as the page keeps it, under the game's own key (keep() hands it
  // over; a 'store' event carries each change for the app to keep).
  const deviceKept = {};
  // (what the device kept as the drive is made, `options.kept` (the app's DriveCore kept:): read now, before the sessions below
  // read their records from the store, as the page's modules read localStorage as it loads; the career and the flow read theirs
  // once, at their start, so a record handed over later (keep(), a start's) reaches the garage and the wallet but not them)
  for (const [key, text] of Object.entries(options.kept ?? {})) if (typeof text === 'string') deviceKept[key] = text;
  // (the drive's one store, as the page has one localStorage: the race, the shift and the garage's shop
  // read and write the same wallet through it; `snapshot`: what it holds now)
  const hintStore = { getItem: (k) => deviceKept[k] ?? null, setItem: (k, text) => { deviceKept[k] = text; events.push({ type: 'store', key: k, text }); },
    // (a key taken away, as localStorage.removeItem: its 'store' event carries no text)
    removeItem: (k) => { if (!(k in deviceKept)) return; delete deviceKept[k]; events.push({ type: 'store', key: k, text: null }); },
    snapshot: () => ({ ...deviceKept }) };
  /**
   * What the device kept, handed over (keep(), a race's or a shift's start): the drive's store takes it
   * up. `whole`: it is the whole of the device's record (a start handed one: the bridge's "an unreadable
   * record is no record"), so nothing the drive held before it stays.
   */
  const adoptKept = (kept, whole = false) => {
    if (whole) for (const key of Object.keys(deviceKept)) delete deviceKept[key];
    for (const [key, text] of Object.entries(kept ?? {})) if (typeof text === 'string') deviceKept[key] = text;
    // (the record handed over is the app's as of its last frame: what was written since and not yet
    // taken, a stake race left as this start resets the drive, stands on it)
    if (whole) for (const e of events) if (e.type === 'store') { if (e.text === null) delete deviceKept[e.key]; else deviceKept[e.key] = e.text; }
    garage?.reload();
  };
  let resetHint = createResetHint(readResetHint(hintStore)), resetShown = { reason: null, countdown: null, tip: false, racing: false };
  // The game's playground (core/playground.mjs: playground/index.js's things to do), those of its
  // challenges the drive can carry, their bests kept with what the device keeps. `look`: where the
  // app's eye is and looks (the game's camera, flattened), else the bonnet's.
  const playground = harness || options.playground === false ? null : createPlayground(heldChallenges(roads, route, def, def.buffer * TRIAL_REACH_SHARE), {
    storage: hintStore, ground, wall: () => playgroundWall, roads, world,
    // (main.js act.place: `place: (p, { keepDriving } = {}) => { waterCrash.reset(); return recoverCab({ ...p, y: ground(p.x, p.z) }, { keepDriving }); }`;
    // keepDriving keeps the keyboard's held keys, which the app hands each tick anyway)
    place: (p) => { waterCrash?.reset(); playgroundPut(p); return true; },
  });
  // (and, for the tests, what its last frame was handed: main.js's `get()`, the camera and the page clock)
  let playgroundEye = null, playgroundSeen = null, playgroundWall = 0;
  /** The eye's place and look in the game's frame: the headset's, where the app gave it (playgroundLook), else the bonnet camera's. */
  const eyeView = () => {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    return playgroundEye ?? { x: car.x + fx * 0.53, z: car.z + fz * 0.53, fx, fz };
  };
  // The game's garage and shop (core/progress-session.mjs, progress/index.js startProgress: made once
  // the taximeter and the race are there): its store and the wallet it spends from in the drive's store.
  // (progress/index.js `progressCore(ctx.meter)`: the shop spends from the game's one taximeter, the one
  // the fares and the race book into; here the meter of the shift or race on now, else one of its own,
  // each on the drive's one store, so the wallet a panel shows has the purchase in it at once)
  const ownMeter = harness || options.garage === false ? null : createTaximeter(hintStore);
  const walletMeter = {
    adjust: (id, cents) => (shift ? shift.adjust(id, cents) : race ? race.adjust(id, cents) : ownMeter.adjust(id, cents)),
    read: () => (shift ? shift.wallet() : race ? race.wallet() : ownMeter.read()),
  };
  const garage = ownMeter ? createProgressSession({ storage: hintStore, meter: walletMeter }) : null;
  // The game's bus (game-events.mjs createGameEvents: the page's one bus, emitGameEvent and onGameEvent), which the drive's
  // fares, races, challenges and flow tell as main.js, race/index.js, loops/index.js's Playground bridge and flow/index.js tell
  // the page's, and which the career and the loops' sounds hear as the page's loops hear it (`{ ...detail, type, at }`).
  const bus = createGameEvents(() => playgroundWall);
  // The game's short notes (core/loop-notes.mjs: hud-notes/, the one queue the loops speak through), timed on the drive's clock.
  const loopMs = () => runMs(tick ?? 0, DT);
  const notes = harness || options.notes === false ? null : createLoopNotes();
  // The loops' state of the last tick, the controller's last sample, the tick of the last display frame the loops' sounds heard,
  // whether the last tick raced (loops/index.js `raced`) and the ticks the finish show and the opening run's note stand till.
  let loopSounds = null, loopsNow = null, loopPad = null, loopsTick = null, loopsRaced = false, finishShowEnd = -1, parkNoteEnd = -1;
  // (loops/index.js `t += dt`: the loops' own seconds, which the requests' record is written by)
  let loopsT = 0;
  // The game's career (core/career-session.mjs, career/index.js: the first of the loops): its record under its own key in the
  // drive's store, its ranks' cash into the same wallet as the shop's, its prizes through the garage's door (fogCityProgress),
  // its challenges' names the Playground's (`__fogPlayground.list()`).
  const career = harness || options.career === false ? null : createCareerSession({ storage: hintStore, meter: ownMeter ? walletMeter : null,
    on: bus.on, emit: bus.emit, note: (n) => notes?.note(n, loopMs()), door: () => garage, challenges: () => playground?.markers() ?? [], roads,
    ms: loopMs, now: () => playgroundWall });
  // The gigs (core/gigs-session.mjs, gigs/index.js: the second of the loops in MODULES, after the career): three open goals, each
  // counted from the bus (fares, races, challenges, flow banks), paid into the same wallet, their record under its own key in the
  // drive's store; what a deal can name is what the drive has (the loops it runs, its Playground's list and medals, the cab). A new
  // record's seed: the page's crypto, here the drive's dice seed turned (the app's differs each launch; a test's is fixed).
  const gigsSeed = Number.isFinite(options.gigsSeed) ? options.gigsSeed : (((Number.isFinite(options.bigtipSeed) ? options.bigtipSeed : 0x6a09e667) ^ 0x85ebca6b) >>> 0) || 1;
  // (loops/index.js `modules: () => attached.map(([name]) => name)`: the loops the drive runs, in MODULES order)
  const loopModules = () => [career && 'career', gigs && 'gigs', flow && 'flow', loopSounds && 'sounds', requests && 'requests', bigtip && 'bigtip'].filter(Boolean);
  const gigs = harness || options.gigs === false ? null : createGigsSession({ storage: hintStore, seed: gigsSeed, meter: ownMeter ? walletMeter : null,
    on: bus.on, emit: bus.emit, note: (n) => notes?.note(n, loopMs()), modules: loopModules,
    playground: { list: () => playground?.list() ?? [], state: () => playground?.state() ?? {} }, car: () => (car ? { x: car.x, z: car.z } : null), roads,
    shows: (cls) => Boolean(loopsHud?.shows('gigs-tracker', cls)), behind: () => Boolean(loopsHud?.behind('gigs-tracker')) });
  // The game's free-roam flow (core/flow-session.mjs, flow/index.js: one of the loops, always on in free roam): its record under
  // its own key in the drive's store, its tips into the same wallet as the shop's (loops/index.js hands it main.js's `meter`).
  // The loops' sounds (core/loop-sounds.mjs: loop-sounds/index.js, the flow chain's cues, a new rank's fanfare and a controller's
  // pulse at a bank), which hear the flow's bank and the career's rank on the bus and follow the flow's live chain.
  const flow = harness || options.flow === false ? null : createFlowSession({ roads, storage: hintStore, meter: ownMeter ? walletMeter : null, now: () => playgroundWall,
    emit: bus.emit });
  loopSounds = flow && options.loopSounds !== false ? createLoopSounds({ chain: () => flow.chain(), line: () => Boolean(bayFm?.line), pad: () => loopPad }) : null;
  // (loop-sounds/index.js: `ctx.on((e) => { ... }, [...LOOP_EVENTS])`, after the career's own listener, as MODULES attaches them)
  if (loopSounds) bus.on((e) => loopSounds.on(e), LOOP_EVENTS);
  // The riders' requests (core/request-session.mjs, fare-requests/index.js: one of the loops, after the loops' sounds in MODULES):
  // the shift's fares, their tips into the same wallet, the fare run's shift, rider's mood and end card, the drive's horn.
  const requests = harness || options.requests === false ? null : createRequestSession({ storage: hintStore, meter: ownMeter ? walletMeter : null,
    on: bus.on, emit: bus.emit, note: (n) => notes?.note(n, loopMs()), ground, get: () => ({ fare: shift?.fare ?? null }), state: () => loopsNow,
    sticky: () => Boolean(run?.info().on), current: () => run?.info().current ?? null, shiftCard: () => run?.state() === FARE_RUN_STATES.over,
    claimed: () => false });
  // The loops' left column (core/loops-hud.mjs, loops/hud.js createHud): one thing of it shows at a time (front.mjs), and the notes
  // wait while a card the player's hands are on stands there, or somebody talks in words (hud.js talking(): the race's caption with
  // words, Dax's race card: his offer or a course race's result). The notes' layer is placed first (loops/index.js attachNotes),
  // then each module's card in MODULES order: the gigs' line, the rider's request, then the big tipper's.
  const loopsHud = harness ? null : createLoopsHud({ talking: () => Boolean(race) && (race.captionWords() || race.phase() === 'offered' || race.cardLeft() !== null) });
  if (loopsHud && gigs) loopsHud.slot(gigs.node);
  if (loopsHud && requests) loopsHud.slot(requests.node);
  // The big tipper (core/bigtip-session.mjs, big-tipper/index.js: one of the loops, with the regulars and lost and found in MODULES):
  // its record under its own key in the drive's store, its tip into the same wallet, its card in the column. Its dice: the page's
  // Math.random, here SplitMix32 from the host's seed (the app's differs each launch, so that riders tip as they please; a test's is
  // fixed, so that a drive replays), or a test's own dice. `bigtipForce` is index.js's `?bigtip=1`.
  let bigtipDice = (Number.isFinite(options.bigtipSeed) ? options.bigtipSeed : 0x6a09e667) | 0;
  const bigtipRand = typeof options.bigtipRandom === 'function' ? options.bigtipRandom : () => {
    bigtipDice = (bigtipDice + 0x9e3779b9) | 0;
    let t = bigtipDice ^ (bigtipDice >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); t ^= t >>> 15;
    return (t >>> 0) / 4294967296;
  };
  const bigtip = harness || options.bigtip === false ? null : createBigTipSession({ storage: hintStore, meter: ownMeter ? walletMeter : null,
    on: bus.on, note: (n) => notes?.note(n, loopMs()), random: bigtipRand, force: options.bigtipForce === true, now: () => loopsT,
    onScreen: () => Boolean(loopsHud?.onScreen('bigtip-card')) });
  if (loopsHud && bigtip) loopsHud.slot(bigtip.node);
  // The loop's second game and the list after the opening race (core/getaway.mjs: the game's missions/, race-end/ and sticky's
  // glue). The street's dice: the page's Math.random, here a fixed sequence so that a drive replays (SplitMix32 from one seed).
  let getawayDice = 0x9e3779b9;
  const getawayRand = () => {
    getawayDice = (getawayDice + 0x9e3779b9) | 0;
    let t = getawayDice ^ (getawayDice >>> 16); t = Math.imul(t, 0x21f0aaad); t ^= t >>> 15; t = Math.imul(t, 0x735a2d97); t ^= t >>> 15;
    return (t >>> 0) / 4294967296;
  };
  // (race/index.js raceRows and followOnCourse over `listed`, the courses of the list: here the drive's other courses)
  const raceRows = () => {
    const records = createRaceRecords(hintStore);
    return coursesByDistance(menuCourses, car.x, car.z).map(({ course: c, dist }) => ({ id: c.id, name: c.name, level: c.level ?? 0, prize: c.level ? dollars(prizeFor(1, c.level)) : '',
      miles: miles(c.length), laps: c.laps ?? 1, meters: dist, best: bestLine(records.get(c.id) ?? null, raceClock, ordinal) }));
  };
  // (courseRan: the course race seen running, whose end leaves it: leaveCourse)
  let openingId = null, raceEndOf = null, courseRan = null;
  // (race/index.js followOnCourse: the next course after `current`, the field result's ladder step first (`next`), over the list;
  // next-course.mjs nextAfter, `long` a trainer rider's, never here)
  const followOn = (current, next = null) => {
    const id = nextAfter({ current, listed: menuCourses, long: false, fieldNext: next, ladderOf });
    const c = id && menuCourses.find((it) => it.id === id);
    return c ? { id: c.id, name: c.name, level: c.level ?? 0 } : null;
  };
  const nextCourse = () => followOn(openingId);
  const getaway = harness || !traffic || !slice.race ? null : createGetaway({
    world, traffic, floor: (x, z) => ground(x, z) + CURB_BASE_LIFT + tyre(x, z),
    // (main.js loops ctx: `people: point => nearbyObjects(point).filter(o => o.person), standing: point => nearbyObjects(point)`; the
    // side streets' walkers are among main.js's nearbyObjects)
    people: (point) => [...around(point), ...(streetWalkers ? streetWalkers.nearby(point) : [])].filter((o) => o.person),
    standing: (point) => [...around(point), ...(streetWalkers ? streetWalkers.nearby(point) : [])],
    rand: getawayRand, car: () => car, eye: () => eyeView(),
    // (main.js act.door: `curbsideDoorPoint(car, promenade?.state.doorMove?.stance ?? BOARD.stance)`)
    door: () => curbsideDoorPoint(car, boarding?.move?.stance ?? BOARD.stance),
    // (main.js act.place, as the playground's: the car put back where a lost getaway began, for Try again)
    place: (p) => { waterCrash?.reset(); playgroundPut(p); return true; },
    // (main.js act.drag: `if (mode !== 'driver' || walking.player || riding?.tram) return false; car = { ...car, speed: car.speed > most ?
    // Math.max(most, car.speed - dv) : car.speed, yawRate: (car.yawRate ?? 0) + (car.grounded ? wobble : 0) }`; its shake is the
    // camera's, which the headset leaves to the player's head)
    drag(most, dv, wobble = 0) {
      if (!playerDriving) return false;
      car = { ...car, speed: car.speed > most ? Math.max(most, car.speed - dv) : car.speed, yawRate: (car.yawRate ?? 0) + (car.grounded ? wobble : 0) };
      return true;
    },
    // (the list's challenges close by, race-end/offer.mjs: `playground?.nearest?.(car.x, car.z, 40)`, and a row picked is the game's
    // `playground?.startFromMap?.(id)`: the car taken to its line under the hop's picture, then it begins)
    challenges: playground ? (x, z, n) => playground.nearest(x, z, n) : null,
    startChallenge: (id) => Boolean(playground?.startFromMap(id)),
    // (sticky's calm ride row, act.startParkRide({ at: 'crissy' }), issue 911)
    startParkRide: (how) => startParkRide(how),
    meter: walletMeter, storage: hintStore, courses: raceRows, next: nextCourse,
    // (the list after a course race, closed: main.js `drive: () => { if (race.resultUp()) race.stop(car); }`, the result card goes too)
    stopRace: () => { if (race?.resultUp()) { race.stop(); leaveCourse(); } },
    stale: () => { const p = playground ? playground.phase() : PLAYGROUND_PHASES.free; return p === PLAYGROUND_PHASES.count || p === PLAYGROUND_PHASES.run; },
  });
  // (main.js `mode === 'driver'`: the player at the wheel, not the assisted driver; a mission runs only then)
  let playerDriving = false;
  // (the passenger's door as the getaway's guest opens it, 0 to 1: the frame's `door` while no shift has it)
  let guestDoor = 0;
  if (getaway) missionPeople = getaway.people;
  // (leaving a race is free in the game: race/state.mjs stopRace's 'forfeit' moves no money, and the
  // page keeps no record of a race left; owner, 2026-12-24, a7fb024f)

  /**
   * The side streets' kerbs the stream has up now, for the app to draw as the game's curb view does
   * (a chunk with strips is drawn while it is live): a 'curbView' event names the chunks put up
   * (`show`) and taken down (`hide`) by their codes (side-curbs.mjs chunkCode); with `reset` every
   * chunk up now, and no other.
   */
  function curbView(changed, reset = false) {
    if (!reset && !changed.added.length && !changed.removed.length) return;
    keepBacks();
    events.push({ type: 'curbView', reset, show: (reset ? sides.liveChunks() : changed.added).map(chunkCode), hide: reset ? [] : changed.removed.map(chunkCode) });
  }

  function place(pose, speed = 0, start = false) {
    // (main.js recoverCab: `const moved = Math.hypot(p.x - car.x, p.z - car.z);`, how far the cab is put)
    const moved = car ? Math.hypot(pose.x - car.x, pose.z - car.z) : Infinity;
    // (main.js: makeCar on the road's ground, journey.mjs spawnCab and roadGround)
    car = { ...makeCar(pose.x, pose.z, pose.heading, ground(pose.x, pose.z)), speed };
    // (main.js as the page starts: `curbs.stream.prime(car);`, the side streets' kerbs round the car before its springs settle
    // on them; recoverCab streams them anew once the car is at rest, after its restingCar: `if (moved > 1) curbs.stream.reset(car);
    // else curbs.stream.prime(car);`, a car put down where it stood (on the grid at the press on Start race) keeping the kerbs round it)
    if (start && sides) curbView(sides.reset(car), true);
    suspension = restingSuspension(wheelSupports(car, tyre));
    // (main.js as the page starts and recoverCab, which puts the cab on a race's grid and back on the road: `({ car, suspension } =
    // restingCar({ world, car: put, suspension: restingSuspension(wheelSupports(put,tireHeight)), tireHeight, dt: DT }))`, the car
    // at rest as its street leans, its springs still: it neither drops nor rolls into place. Not the headless race's, which has no world)
    if (!harness) {
      ({ car, suspension } = restingCar({ world, car, suspension, tireHeight: tyre, dt: DT }));
      car = { ...car, speed };
    }
    if (!start && sides) { if (moved > 1) curbView(sides.reset(car), true); else curbView(sides.prime(car)); }
    previousCar = car;
    previousSuspension = suspension;
    bodyFilter.reset();
    // (main.js recoverCab and its restart: `trails.reset()`, the tyres' marks gone, and `tireSound = wheelSpray = 0`)
    trails?.reset();
    tireSound = wheelSpray = 0;
    // (main.js recoverCab and its restart: the guided cab's rules start over with the car)
    guideReset();
    // (the streets round where it stands are planned, as the game's streamer brings them in)
    streamKerb();
  }

  function reset(view = true, racing = false) {
    // (a stake race left: race/state.mjs stopRace, as the game's "Restart" or a new start does. After
    // Go the line's 'forfeit', which costs nothing; before Go a cancel. Dax's line is said, and it
    // outlasts the reset's fresh events; the race itself goes.)
    let left = [];
    if (race && !race.openingRun() && race.active()) {
      const mark = events.length;
      race.stop();
      for (const e of race.takeEvents()) if (e.type === 'caption') events.push(e);
      left = events.splice(mark);
    }
    // (a race left before its end gives the street its cars back, as race/index.js does at its end)
    race?.restoreCourse();
    race = null;
    raceFx = null;
    // (and the park ride: none reserved or booked, no race left to cheer)
    parkTrip = null;
    parkBooked = false;
    parkTried = false;
    leftRace = null;
    finishAt = -1;
    finishSeen = null;
    placedFor = null;
    easeUntil = 0;
    legBest = 0;
    getaway?.reset();
    openingId = null;
    raceEndOf = null;
    courseRan = null;
    getawayDice = 0x9e3779b9;
    guestDoor = 0;
    // (and a shift left before its end: the cab is on the course's own streets again)
    shift = null;
    fareNow = null;
    run = null;
    bumps = null;
    playground?.reset();
    navigation = route;
    if (guide) guide.rules = courseRules;
    tick = 0;
    recoveries = 0;
    keySteer = 0;
    keyPedal = 0;
    streetBoost.reset();
    // (main.js restart: `gamepadDriving = false; nextPulse = 0;`)
    padDriving = false;
    nextPulse = 0;
    speedHistory = [];
    events = left;
    toppled = 0;
    breakables.reset();
    // (main.js restart: `southWaterfront.resetLamps()`)
    south?.reset();
    knocks.reset();
    flung.clear();
    knockRest.clear();
    // (the app clears the trash with the rest of the knocked things at a new drive)
    spilt.clear();
    spillMade = 0;
    spillChanges = -1;
    spillAwake = false;
    // (main.js reset: `waterCrash.reset()`)
    waterCrash?.reset();
    // (the parked cars stand at their kerbs again: main.js parked.reset. A new drive is the page's: its kerbs
    // kept clear as main.js clears them as it loads, `clearKerbCars([])`, with no race's street)
    fleet?.reset();
    stirred.clear();
    // (the traffic starts on its own streets again: main.js traffic.reset)
    traffic?.reset();
    standLamps();
    rivalLamps = [];
    // (the streetcars stand at their terminals again, the track not held: main.js restart, after race.stop, streetcars.reset)
    rail = rails ? railsAtStart(rails) : null;
    railBodies = {};
    railHeld = null;
    // (the Wharf loop's streetcars where the loop starts them, then the cable cars round the line as the game
    // loaded them: main.js restart, `wharfCars.reset(); cablecars.reset();`)
    wharfCars?.reset();
    cable?.reset();
    // (and the people stand where they stood when the game loaded: the crowd's state made anew)
    // (main.js createPromenade's `standing`: the parked cars and street-life's kerb cars near a point, circles that carry
    // their body, for a fare's rider to walk round; the cars a crash knocked loose are the README's gap list)
    crowd = people && (peopleRace || !racing) ? people.fresh(traffic?.vehicles ?? [], (at) => [...(fleet ? fleet.nearby(at) : []), ...kerbNearby(at)]) : null;
    // (and its animals: the dogs beside their walkers and the pigeons at home, as the view first has them)
    animals = crowd ? createAnimals(crowd) : null;
    // (and the near bodies, none drawn yet: the view's are kept across a restart, a new drive's start afresh here)
    nearBodies = crowd && nearRecord ? createNearBodies(nearRecord, options.nearGame, crowd.people) : null;
    // (and no one getting in or out: the boarding lets its body go, and the walker's pose is forgotten)
    boarding?.step(null, car, suspension);
    boarding?.forget();
    // (the people at the crosswalks start over: main.js restart, crossings.reset; made once, with the
    // people they walk among, and on the drive's signals, so only among the traffic)
    if (crosswalksOf !== people) {
      crosswalksOf = people;
      crosswalksMade = people?.crosswalks && streets?.intersections ? people.crosswalks(streets.intersections) : null;
    }
    crossings = crowd ? crosswalksMade : null;
    crossings?.reset();
    // (the walkers of the side streets and the market start over: main.js restart,
    // `neighborhoodWalkers?.reset();`; made once, with the people, over the drive's kerb stream; the
    // patios and docks they step round stay as the page's layers placed them)
    if (walkersOf !== people) {
      walkersOf = people;
      walkersMade = people?.walkers && sides ? people.walkers({ stream: sides, world, routeSegments: curbs.segments, apronHeight: forecourt?.height,
        // (main.js patio: `sidewalk: (x, z) => curbTop(x, z) ?? curbs.stream.stoneTop(x, z)`)
        sidewalk: (x, z) => routeStoneTop(x, z) ?? sides.stoneTop(x, z), moving: () => knocks.moving(), changes: () => knocks.changes() }) : null;
      // (and the bike-share layer's things on the docks it places, made once with them as the page's layer is)
      bikeShare = !harness && walkersMade?.bikeModels ? createBikeShare(walkersMade.docks, walkersMade.bikeModels) : null;
    }
    streetWalkers = crowd ? walkersMade : null;
    streetWalkers?.reset();
    residents = NO_ONE;
    // (the F line's riders start over: main.js restart, transit.reset; and those inside the cars, cabin reset)
    transit?.reset();
    transitPeople = crowd && transit ? keepRiders(transit.people()) : NO_ONE;
    inside?.reset();
    insideBodies = [];
    stood = [];
    // (the shoes heard are chosen again: street-audio.js's footsteps, made with the page)
    footsteps = createFootsteps();
    // (and the neighbourhood's kerb cars; index.js keepOut)
    clearKerbs([]);
    standKerb();
    progress = createProgress(def.start);
    help = createHelp();
    engine = null;
    hum = driveMix(0, 0);
    place(startPose(), 0, true);
    // (the bay's boats go on: posed where they are now, for the cab where it stands)
    poseBoats();
    hitSpeed = 0;
    impacts = createImpactTracker();
    strikes = 0;
    scrapeLoop = null;
    grind = null;
    panelKnocks = 0;
    heardScrape = null;
    standCones();
    if (view) { parkedView(true); kerbView(); kerbWholeView(true); coneView(); }
  }

  /**
   * One impact (impacts.mjs) as the game's voice plays it from the driver's seat (voices.js voice):
   * the sound bank's own recording for a sign or cone going over, a splash or a hard landing
   * (DIRECT_SOUND), else the recorded layers of kerb-sounds.mjs or crash-sounds.mjs, each at the gain
   * the listener hears before the master. Only a voice the bank has not loaded yet plays the
   * synthesised recipe alone in the game (CONTACT_SYNTH's renders: the knock's steps).
   */
  function contactSound(event) {
    const plan = directPlan(event) ?? kerbPlan(event, strikes) ?? crashPlan(event, strikes);
    if (plan) strikes++;
    const kindGain = CONTACT_VOICE.kindGain[event.kind] ?? CONTACT_VOICE.otherGain;
    const heard = clamp(event.gain ?? event.level, 0, 1);
    // (every kind has a plan now; a light thing going over is the bank's 'cone')
    const layers = plan
      ? plan.layers.map((l) => ({ clip: l.clip, gain: (l.gain / Math.max(CONTACT_VOICE.minLevel, heard)) * heard * kindGain, rate: l.rate, delay: l.delay }))
      : [];
    return {
      type: 'sound', kind: event.kind, ...(event.sub ? { sub: event.sub } : {}), ...(event.jump ? { jump: true } : {}), level: event.level, gain: event.gain, speed: event.speed,
      x: event.x, z: event.z, pan: (event.pan ?? 0) * CONTACT_VOICE.inCarPan, behind: Boolean(event.behind),
      layers,
    };
  }

  /**
   * The grind the game's voice plays for a scrape (voices.js synthScrape, `state` from impacts.mjs, or
   * null when nothing slides): the material's loop rendered nearest the sliding speed (the one
   * playing is kept a little past halfway to the next, so two loops do not take turns), played at the
   * speed's rate and the voice's level; where on the body it slides; and the
   * knock of a touch inside it, as a 'sound' event (voices.js `hit({ kind: 'knock', … })`).
   */
  function grindOf(state, was) {
    const material = GRIND.materials.indexOf(state?.material);
    if (material < 0) return null;
    const speeds = GRIND.speeds, loud = GRIND.level(state), rate = GRIND.rate(state.speed);
    const off = (i) => Math.abs(Math.log(rate / GRIND.rate(speeds[i])));
    let step = 0;
    for (let i = 1; i < speeds.length; i++) if (off(i) < off(step)) step = i;
    if (was?.material === material && Math.abs(was.step - step) === 1 && off(was.step) <= off(step) + GRIND.keep) step = was.step;
    const rendered = GRIND.boost * GRIND.level({ material: state.material, speed: speeds[step], pressure: 1, gain: 1 });
    const dx = state.x - car.x, dz = state.z - car.z, sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    const frame = {
      grindClip: 1 + material * speeds.length + step,
      grindGain: loud / rendered,
      grindRate: rate / GRIND.rate(speeds[step]),
      grindAhead: dx * sin - dz * cos,
      grindRight: dx * cos + dz * sin,
    };
    let knock = null;
    const gain = state.pulse > GRIND.knockAbove ? GRIND.knockGain(state.pulse, loud) : 0;
    if (gain > 0) {
      const heard = clamp(gain, 0, 1);
      knock = {
        type: 'sound', kind: GRIND.knockKind, level: 1, gain, speed: state.pulse,
        x: state.x, z: state.z, pan: (state.pan ?? 0) * CONTACT_VOICE.inCarPan, behind: Boolean(state.behind),
        layers: [{ clip: KNOCK_CLIPS[panelKnocks % KNOCK_CLIPS.length], gain: heard, rate: 1, delay: 0 }],
      };
      panelKnocks++;
    }
    return { material, step, loud, frame, knock };
  }

  /**
   * A race from its grid: the count, then the race to its line. With no `course`, the opening run
   * (the sticky Race button: the slice's `race` block, $1,000 at the line); with one, the game's
   * course list's pick (race/index.js pickCourse): 'opening', or one of the slice's other courses
   * (slice.courses), each $1,000 on Dax and the purse by place, the car taken to its grid.
   * `options`: { course, rivals (0..23 of the game's field, the seven and then the pack, in its order; by default the
   * game's fewest for a slow machine, race-session.mjs), seed,
   * paceBase, kept (what the device remembers between races), ghost (whose ghost to race:
   * race-session.mjs) }. reset() goes back to a free drive (a stake race left after Go costs the stake).
   */
  function startRace(raceOptions = {}) {
    if (!slice.race) throw Error('this slice has no race');
    const picked = raceOptions.course ?? null;
    const other = picked && picked !== 'opening' ? courses.find((c) => c.record.course === picked) : null;
    if (picked && picked !== 'opening' && !other) throw Error('this slice has no ' + picked + ' course');
    reset(false, true);
    adoptKept(raceOptions.kept, raceOptions.kept !== undefined);
    race = createRaceSession({
      // (the other course's record, with the start's cues the opening race's block has: race/start-cues.json)
      def: other ? { ...other.record, cues: slice.race.cues } : slice.race, course: other?.course ?? null,
      // (the courses of the list: the ladder's next course after a podium place, race/index.js `nextUp(listed, course, position)`)
      courses: courses.map((c) => c.course),
      route, world, ground, tireHeight: tyre, harness,
      feel: harness ? null : (c, springs) => surface.sample(c, springs, kerbContact),
      // (main.js nearbyObjects: the roadside, the public art, then the parked cars, the traffic, the neighbourhood's kerb cars)
      // (main.js createRace body: `obstacles: (p) => [...nearbyObjects(p), ...beachCarBarrier(p)]`)
      street: harness ? null : (point) => around(point).concat(beachCarBarrier(point)),
      traffic,
      // (race/index.js reads the garage's hook, globalThis.__fogCityProgress: the upgraded tune, the stories at the line)
      progress: garage,
      // (race/index.js `emitGameEvent('race', { ... })` at the line: the drive's bus)
      emit: (type, detail) => bus.emit(type, detail),
      // (main.js onEnd: a course of the list ended, the cab is on the north route's streets again)
      onEnd: () => { if (navigation !== route) legTo(route); },
    }, { ...raceOptions, storage: hintStore, ...(picked ? { openingRun: false } : {}) });
    // (race/index.js: `createRaceFx(scene, camera, ground, { surface: body.surface, ... })`, main.js's
    // body.surface `(x, z) => surface.kind(x, z)`: rubber is laid on the pavement only)
    raceFx = harness || options.raceFx === false ? null : createSliceRaceFx({ ground, surface: (x, z) => surface.kind(x, z) });
    // (race/index.js: the opening race keeps kerb-parked cars off its street, main.js kerbCars: both kinds)
    // (race/index.js at the grid: the streetcars that would enter the course wait short of it, rail-hold.mjs)
    // (and since Dec 30 the Wharf loop's, main.js `rails: (held) => { streetcars.setHold?.(held); wharfCars.setHold(held); cablecars.setHold?.(held); }`)
    railHeld = rails || cable || wharfCars ? railHoldFor(race.course) : null;
    // (race/index.js at the grid: `body?.kerbCars?.(raceKeepOut(course, gridSlots(gridCourse, field.length + 1), field.length >= CHASE.cars))`,
    // the opening race's whole street, and another course's for a big field, else the grid's and the course's `clear` stretches)
    clearKerbs(raceKeepOut(race.course, race.slots, race.entries.length >= CHASE.cars), Boolean(race.course.opening));
    place(race.grid);
    // (main.js onGrid(pose, course): a course of the list puts the cab on that course's streets, its
    // map line and road rules, `if (navigation !== course) changeLeg(course)`)
    if (other) legTo(other.course.route);
    parkedView(true);
    kerbView();
    kerbWholeView(true);
    coneView();
    // (main.js reserveParkRide, which sticky/index.js asks for as its opening run starts, with ?loopFare=1:
    // `if (ferry && loopFare) act.reserveParkRide(opening.course)`)
    if (!picked && loopFare) reserveParkRide();
    return frame();
  }

  /**
   * A taxi shift from the course's start (fare-session.mjs): the web game's fares, booked over the
   * course's own streets. `options`: { kept (what the device remembers between shifts: the
   * wallet) }. With the assisted driver at the wheel (stepAssist) it is the game's guided shift: a
   * ride is booked as soon as one is to be had, and the cab pulls in for its rider, waits while
   * they get in, and lets them out at the other end. With the player's own hands on the wheel a
   * ride is asked for (requestFare) or someone hailing is pulled over for. reset() goes back to a
   * free drive. It needs the street's traffic (the guided cab's road rules are made with it); on
   * empty pavements a ride has no rider to be seen, as in the game without its crowd.
   */
  function startShift(shiftOptions = {}) {
    if (!guide) throw Error('a taxi shift needs the street\'s traffic');
    reset(false);
    adoptKept(shiftOptions.kept, shiftOptions.kept !== undefined);
    shift = createFareSession(fareHost(), { kept: shiftOptions.kept, tick, storage: hintStore });
    bumps = createRideBumps();
    // (main.js attachSticky and attachLivelyFares: the fare run and its show, on the shift's own
    // record and wallet; `wall`: the app's clock as the shift starts, for the record's stamp)
    run = createFareRun({ storage: shift.storage, request: () => shift.request(car, true), next: () => shift.next(car), adjust: shift.adjust, bumps },
      { ms: runMs(tick, DT), wall: finite(shiftOptions.wall) });
    parkedView(true);
    kerbView();
    kerbWholeView(true);
    coneView();
    return frame();
  }

  /** What a fare session is handed (fare-session.mjs createFareSession's `host`). */
  function fareHost() {
    return {
      course: route, drive: def, roads, world,
      // (main.js `curbs`: a deck's top counts as kerb, where the people's record brings the decks)
      curbs: people?.curbs ?? curbs,
      parked: fleet, standing: standingKerbCars, settled: settledKerb, holdStops,
      crowd: () => crowd, navigation: () => navigation, rules: () => guide.rules, changeLeg: quickLeg,
      // (main.js acceptHail: `row=globalThis.__sticky?.row?.() ?? 0`; letRiderOut: `globalThis.__sticky?.stopShift?.()`)
      row: () => run?.row() ?? 0, stopShift: () => run?.stopShift(),
      // (instruments.js paint: the street map's street here and the next across it, the district, and main.js `signalWait`)
      streets: (at, look) => streetMap?.streets(at, look) ?? null, place: (at) => streetMap?.placeAt(at) ?? null,
      signalWait: () => guide?.signalWait ?? null,
      // (sticky/index.js hintDevice: whose hands are on the controls, for the calm ride's card)
      hands: () => handsOn,
      // (main.js `emitGameEvent('fare', { mode: mode === 'tour' ? 'ride_along' : 'drive', ... })` as the fare is paid: the drive's
      // bus, and whether the guided cab drives this tick, main.js's `mode === 'tour'`)
      emit: (type, detail) => bus.emit(type, detail), tour: () => fareGuided,
    };
  }
  /**
   * main.js `bumps = attachBumps({ get: () => ({ mode, fare, walking: walking.player }), ... })`: the
   * ride's bump meter over the shift's fare, the passenger's mood by the fare run (the park ride has
   * none: the trip's own then, after its wait).
   */
  function createRideBumps() {
    return createBumpMeter({ get: () => ({ mode: fareNow?.guided ? 'tour' : 'driver', fare: shift?.fare ?? null, walking: null }), mood: (trip) => run?.moodOf(trip) ?? null });
  }

  // ---- The opening run's finish (sticky/index.js showFinish) and the ride to Fort Point
  // (waterfront/marina-fare.mjs). At the opening run's banner or result the game leaves the race at
  // once (leaveRace: the street has its cars back, the fans by the line cheer on); to its line, the
  // place has the screen for SHOW_S (finish/), then the note, and the taxi drives on. Since
  // 2026-12-24 the ride is the game's only with ?loopFare=1 (the owner: "dropping off a passenger as
  // the second game isn't very fun"; by default the getaway starts there, second-game.mjs, which the
  // headset does not carry): `options.loopFare` asks for it. Then main.js reserves it as the race
  // starts (reserveParkRide: from the race's line, the rider's kerb planned before it streams in)
  // and sticky books it with the note (`const booked = ferry && loopFare && act.startParkRide();`):
  // the taxi picks the rider up on Marina Boulevard and takes them to Fort Point, over the slice's
  // park way. (In the headless drive, with no guided cab's rules, the race runs on to its own end.)
  const loopFare = Boolean(options.loopFare);
  // ---- The end of a race (finish/index.js attachFinish, its frame after main.js's): a race of the
  // player's own finished at its line (`celebrates(e)`: a place, how === 'line') has the place on the
  // screen for SHOW_S, large in its colour, its suffix raised, what it paid under it (payLine: the
  // reward, the purse and the prize together, as race/index.js's field result has them), confetti from
  // both lower corners and the crowd's cheer (look.mjs finishLook: TRIUMPH for first, PODIUM for second
  // and third, HOME after); a 'finish-show' event says so. And `ctx.act?.easeOff?.()`: main.js's car
  // that nobody drives brakes by itself after the line, along its street, for EASE_S (afterFinish).
  // `placedFor`: the race whose line was seen; `easeUntil`: main.js's, a tick count.
  let placedFor = null, easeUntil = 0;
  function stepFinishShow() {
    if (!race || placedFor === race) return;
    // (race/index.js 'finish': `emitGameEvent('race', { ..., how: e.how, position, ... })`, the field's result written)
    const r = race.finishResult();
    if (!r) return;
    placedFor = race;
    const e = { position: r.place, how: r.how };
    if (!celebrates(e)) return;
    // (finish/index.js show: `look = finishLook(e.position, { small: Boolean(ctx.touchScreen?.matches) })`, no touch screen here)
    const look = finishLook(e.position);
    const cents = (r.reward ?? 0) + (r.purse ?? 0) + Math.max(0, r.prize ?? 0);
    events.push({ type: 'finish-show', place: e.position, number: look.number, suffix: look.suffix, color: look.color, colors: [...look.colors],
      pieces: look.pieces, rank: look.rank, score: look.score.id, pay: payLine(cents), seconds: SHOW_S });
    // (finish/index.js: `document.body.classList.add('finish-show')` till `until`, SHOW_S on: the notes wait)
    finishShowEnd = tick + Math.round(SHOW_S / DT);
    // (main.js act: `easeOff: () => { easeUntil = simTick + EASE_S * 60; }`)
    easeUntil = tick + EASE_S * 60;
  }
  /**
   * main.js afterFinish over the player's own input (manualInput's: the keys, the pad, the race's key
   * map): while nobody touches the controls after the line, a firm brake down to walking pace along the
   * street (finish/look.mjs easeOff, followStreet over the traffic's ways); the player's input, or the
   * car standing, ends it (`if (eased === input) easeUntil = 0;`).
   */
  function afterFinish(input) {
    if (tick >= easeUntil) return input;
    // (a caller's older names for the boost and the drift button, which main.js's input does not have, are the player's hands too)
    if (input.kickdown || finite(input.handbrake) > 0.05) { easeUntil = 0; return input; }
    const eased = easeOff(input, car.speed, followStreet(car, traffic ? traffic.wayAt : NO_WAY));
    if (eased === input) easeUntil = 0; // (the player drives, or it stands)
    return eased;
  }
  let parkTrip = null, rideDispatch = null, parkBooked = false, parkTried = false, leftRace = null, legBest = 0, finishAt = -1, finishSeen = null;
  // (whether the guided cab drives the tick the fare session steps: main.js's `mode === 'tour'` when a fare is paid)
  let fareGuided = false;
  /** The cab is on the park ride's own streets now (its fare booked: main.js navigation, the ride's route). */
  const onLeg = () => parkBooked && navigation !== route;
  /**
   * The way on from the course the cab may take: the booked ride's streets, or after an opening run
   * left with no ride the ride's way on from the line (the taxi drives on; the slice holds the city
   * along it, one street with the course on Marina Blvd); null otherwise.
   */
  const legWay = () => (onLeg() ? navigation : leftRace && !parkBooked && parkWay ? parkWay : null);
  /** Where the ride's streets and the course's are one (Marina Blvd past the line), within this of each other they count as the ride's. */
  const LEG_SHARED_M = 2;
  // (main.js `dispatch`, over the city's streets: here the slice's, which hold the ride's whole way)
  const parkDispatch = () => (rideDispatch ??= createCityDispatch(roads, world, fleet, { standing: standingKerbCars, settled: settledKerb }));
  // (main.js canPlanLoad: `clearFareStop(world, dispatchCurbs, parked, target)`, its dispatchCurbs
  // `curbs.contact(x,z) || curbs.stream.plannedContact(x,z)`: a kerb not streamed in yet counts)
  const dispatchCurbs = { contact: (x, z) => pavement(x, z) || (sides ? sides.plannedContact(x, z) : 0) };
  const canPlanLoad = (target) => clearFareStop(world, dispatchCurbs, fleet ?? { open: () => true }, target);
  /** main.js reserveParkRide({ route, finish }), as the race starts: the car where it stands sees the rider's kerb. */
  function reserveParkRide() {
    parkTrip = null;
    if (!parkWay || !guide || !slice.race) return;
    const line = race.course.route, origin = line.at(slice.race.finish, line.lane(slice.race.finish));
    parkTrip = makeMarinaFare({ dispatch: parkDispatch(), car: origin, viewer: car, sequence: race.wallet().rides + 1, canLoad: canPlanLoad });
    // (main.js: `if (parkTrip) holdStops(parkTrip.route, parkTrip.fare);` the rider's kerb held before it streams in)
    if (parkTrip) holdStops(parkTrip.route, parkTrip.fare);
  }
  /**
   * sticky/index.js, its frame after main.js's, at the opening run's banner or result, once
   * (opening.finishShown): to the line, showFinish (`leaveRace();`, then after SHOW_S the ride if
   * asked for and the note); else offerAgain's note at once, the race left unless it was forfeit.
   */
  function showFinish(end) {
    const ended = race;
    finishSeen = ended.finishResult?.() ?? null;
    if (end !== 'forfeit') leaveRace();
    if (end === 'line') { finishAt = tick + Math.round(SHOW_S / DT); return; }
    // (sticky: `run = runOff(run); if (raceInfo.how !== 'forfeit') leaveRace(); offerAgain(...)`)
    getaway?.raceLeft();
    events.push({ type: 'park', booked: false, title: PARK_NOTE.unfinished, line: PARK_NOTE.noReward, instruction: '', seconds: PARK_NOTE.againSeconds, name: PARK_NOTE.againCourse });
    // (sticky/index.js showFinishNote: `#sticky-finish-note` stands its seconds: the notes wait)
    parkNoteEnd = tick + Math.round(PARK_NOTE.againSeconds / DT);
  }
  /**
   * sticky/index.js leaveRace at the banner or the result (race/index.js stop, its 'end': the
   * street's cars back). As reset leaves a race: its effects and the streetcars it held go; the fans
   * keep cheering by the line (race/index.js drawFans); the race's kerbs stay clear after it
   * (race/index.js: "they stay away after it, so none pops back in beside the finish"). A 'leave'
   * event says so; the drive goes on along the course and the ride's way.
   */
  function leaveRace() {
    const ended = race;
    for (const e of ended.takeEvents()) events.push(e);
    ended.stop();
    for (const e of ended.takeEvents()) events.push(e);
    leftRace = ended;
    race = null;
    raceFx = null;
    railHeld = null;
    const near = route.nearest(car.x, car.z);
    progress = { ...rejoinProgress(progress, near), best: Math.max(progress.best, near.s) };
    legBest = parkWay ? parkWay.nearest(car.x, car.z).s : 0;
    // (the guided cab and the road's rules on the way on: main.js changeLeg, as for a ride's streets)
    if (parkWay) legTo(parkWay);
    help = createHelp();
    events.push({ type: 'leave' });
    parkedView(true);
    kerbWholeView(true);
  }
  /**
   * showFinish after the place's SHOW_S: none if the player went on already (`if (wentOn(get().fare,
   * race.info().phase))`: a fare not yet complete, or a race on its grid or racing; the fare session's
   * target is a fare's pickup or drop, none once complete), else the ride to Fort Point when asked for
   * and the note (showFinishNote, FINISH_NOTE_MS).
   */
  function noteFinish() {
    finishAt = -1;
    // (`if (wentOn(get().fare, race.info().phase)) { run = runOff(run); ... return; }`)
    if (race || shift?.target()) { getaway?.raceLeft(); return; }
    // (sticky: `const plan = afterOpening({ ferry, loopFare, rider: Boolean(globalThis.__fogRaceEnd?.riding?.()) });` the drive's
    // opening race is the Ferry Building's, and nobody rides a trainer here: the old loop's rider with ?loopFare=1, else the calm
    // ride's row in the list, pickup-card.mjs)
    const plan = afterOpening({ ferry: true, loopFare, rider: false });
    const booked = Boolean(plan.book) && startParkRide({ at: plan.book });
    const calm = booked && plan.book === 'crissy';
    const r = finishSeen ?? { place: 1, of: 1, seconds: 0, title: '', clock: runClock(0), reward: 0, purse: 0 };
    const placeText = r.title, clock = runClock(r.seconds);
    events.push({ type: 'park', booked, title: r.reward ? PARK_NOTE.title : placeText,
      line: r.reward ? placeText + ' · ' + clock : clock + (r.purse ? PARK_NOTE.purse(r.purse) : ''),
      instruction: calm ? '' : booked ? PARK_NOTE.booked : '', seconds: PARK_NOTE.seconds, name: PARK_NOTE.course });
    parkNoteEnd = tick + Math.round(PARK_NOTE.seconds / DT);
    // (`const raced = { place, of, seconds, cents: (r.reward ?? 0) + (r.purse ?? 0) };` then the list after the opening race,
    // `globalThis.__fogRaceEnd`, race-end/: the getaway lit, starting by itself; with the old fare booked, none)
    getaway?.afterLine({ place: r.place, of: r.of, seconds: r.seconds, cents: (r.reward ?? 0) + (r.purse ?? 0) }, { booked, crissyRow: plan.row });
  }
  /**
   * main.js startParkRide (the ride reserved at the start, or one made now from where the cab is),
   * booked by hand on a fare session that keeps the race's wallet.
   */
  function startParkRide({ at = 'marina' } = {}) {
    // (main.js: `const trip = at === 'marina' ? parkTrip : null;` the reserved ride is the old loop's; the calm ride, at 'crissy',
    // issue 911, is made now, its rider on Mason St at Crissy Field)
    const reserved = at === 'marina' ? parkTrip : null;
    parkTrip = null;
    // (the ride is driven by the guided cab's rules over the slice's streets: none without them)
    if (!parkWay || !guide || !slice.race || !leftRace) return false;
    const wallet = leftRace.wallet(), store = leftRace.kept();
    const trip = reserved ?? makeMarinaFare({ dispatch: parkDispatch(), car, sequence: wallet.rides + 1, canLoad: canPlanLoad, at });
    if (!trip) return false;
    shift = createFareSession(fareHost(), { kept: store, tick, storage: hintStore });
    bumps = createRideBumps();
    parkBooked = shift.book(trip, true);
    legBest = navigation.nearest(car.x, car.z).s;
    parkedView(true);
    kerbWholeView(true);
    return parkBooked;
  }

  /**
   * A shift's tick before the controls are read, in main.js step's own order: the driver's
   * pull-over beside someone hailing; the road's rule, read on the streets the cab is on before a
   * new ride changes them; the last ride paid and the next asked for; what the cab makes for and
   * what it stands for; the rider and the door.
   */
  /** What main.js's `get()` hands the sticky loop and the lively layer, read afresh for each (fare-run.mjs frame). */
  const runLook = () => ({ mode: fareNow?.guided ? 'tour' : 'driver', car, fare: shift.fare, target: shift.target(), receipt: shift.receipt,
    rider: shift.rider()?.state ?? null, vehicles: traffic?.vehicles ?? null, hail: shift.hail, waiting: guide?.waitingFor ?? null });
  /**
   * sticky/index.js runFrame and missions/index.js frame, after main.js's: the loop's clock from the opening race's green light, the
   * list after its line and the getaway (core/getaway.mjs). `gas`: the player's gas pedal this tick, 0 to 1.
   */
  function stepGetaway(gas) {
    if (!getaway) return;
    // (sticky runFrame: `if (ferry && onOpening && raceInfo?.openingRun && info.phase === 'racing' && run.phase !== 'race') beginRun();`)
    if (race?.openingRun() && race.racing() && getaway.loop().phase !== 'race') { getaway.raceStarted(); openingId = race.course.id; }
    // (main.js raceEndFrame: `const after = mode === 'driver' && !walking.player && ... ? race.afterRace?.(...) : null; if (after && after.key
    // !== raceEndOf) { raceEndOf = after.key; ... raceEnd.offer({ ... }) }`: the list after a course race, once its result card is up)
    const after = playerDriving && race ? race.afterRace(followOn(race.course.id, race.phase() === 'result' ? race.resultNext() : null)) : null;
    if (after && after.key !== raceEndOf) { raceEndOf = after.key; getaway.afterRace(after); }
    // (main.js raceEndStale: `!['idle', 'result'].includes(race.phase?.() ?? 'idle')`: a race on its grid or racing; the list after a
    // race stays beside its result card)
    getaway.step({ car, gas: clamp(finite(gas), 0, 1), racing: Boolean(race && !['idle', 'result'].includes(race.phase())), driver: playerDriving });
    drainGetaway();
    // (race/index.js after a course of the list: once its 'end' has come, the result card gone by itself or closed with the list, the
    // race is over and the drive goes on in the street, as the game's does)
    if (race && !race.openingRun() && race.phase() === 'idle' && courseRan === race) leaveCourse();
    if (race && race.active()) courseRan = race;
  }
  /**
   * The end of a course race on a drive with the list after it (the game's own way: main.js onEnd has the cab on the north route's
   * streets again, race/index.js 'end' gave the street its cars back): the race is left, and the drive goes on; a 'leave' event says
   * so. The headless drive keeps the race, as the unattended loop reads its end.
   */
  function leaveCourse() {
    const ended = race;
    for (const e of ended.takeEvents()) events.push(e);
    leftRace = ended;
    race = null;
    raceFx = null;
    railHeld = null;
    courseRan = null;
    const near = route.nearest(car.x, car.z);
    progress = { ...rejoinProgress(progress, near), best: Math.max(progress.best, near.s) };
    help = createHelp();
    events.push({ type: 'leave' });
    parkedView(true);
    kerbWholeView(true);
  }
  /** What the getaway said since, among the drive's events (a press between ticks says it at once). */
  function drainGetaway() { if (getaway) for (const e of getaway.takeEvents()) events.push(e); }
  /** `fn` on the getaway, then what it said. */
  const toGetaway = (fn, none) => { if (!getaway) return none; const out = fn(getaway); drainGetaway(); return out; };
  /** The pages' frame after the tick (sticky/index.js and lively-fares/index.js run after main.js's). */
  function stepRun() {
    if (!run) return;
    run.frame(runLook, tick, DT);
    for (const e of run.takeEvents()) events.push(e);
  }

  function shiftBefore(guided) {
    fareGuided = Boolean(guided);
    shift.pullOver(car, guided, guide.waitingFor, tick);
    const rule = drivingRule(guide.rules, guide.state, guide.controls, navigation.nearest(car.x, car.z).s, car.speed, tick + 1);
    // (the app's own: once the fare run's card is up the guided cab asks for no more rides; with its
    // last rider out it takes up the course as a cab that asked and found none. The app's loop
    // pulls it up there: its drive ends on the card)
    // (the park ride is the one ride booked: the guided cab asks for none after it)
    const ask = guided && !parkBooked && run?.state() !== FARE_RUN_STATES.over;
    let found = shift.dispatchTick(car, tick + 1, ask);
    if (guided && !ask && !shift.target() && !shift.lettingRiderOut()) found = false;
    // (the app's own: a guided cab that asked and found no ride takes up the course again, as the
    // sightseeing drive follows it, and pulls up past its line when no ride comes)
    if (!found && navigation !== route && route.nearest(car.x, car.z).dist < FARES.onRouteM) changeLeg(route);
    const pos = navigation.nearest(car.x, car.z);
    // (main.js step: `const passenger = autopilot?.stop ?? fareTarget(fare);`, and on the course with no ride its own stop past the line)
    const goal = shift.target() ?? (navigation === route ? finishStop : null);
    const stopping = rule && (!goal || rule.s < goal.s) ? rule : null;
    guide.waitingFor = stopping && Math.abs(stopping.s - pos.s) < 4 && Math.abs(car.speed) < 1 ? stopping.kind : null;
    guide.signalWait = guide.waitingFor === 'signal' ? secondsToGreen(guide.controls, stopping.node, stopping.edge, tick + 1) : null;
    guide.readAt = tick + 1;
    const rider = shift.doors();
    fareNow = { pos, stopping, stop: stopping ?? goal, standStill: shift.standStill(), handlingDoor: shift.handlingDoor(rider), guided };
  }

  /**
   * Put the car back on the course, rolling: the race's R (course.mjs respawnPose; in a race
   * race/index.js respawn, with its 1.5 s without car contact). Through the count it is the grid slot.
   */
  function recover(rolling = true) {
    if (race?.held()) {
      place(race.grid);
      help = createHelp();
      speedHistory = [];
      events.push({ type: 'recover', x: car.x, z: car.z, heading: car.heading, s: race.grid.s });
      return;
    }
    let pose, speed, other = null;
    if (race) ({ pose, speed } = race.respawn(speedHistory[0] ?? car.speed));
    else if (legWay() && legWay().nearest(car.x, car.z).dist <= route.nearest(car.x, car.z).dist + LEG_SHARED_M) {
      // (the park ride, or the way on after a race left with no ride: back on its own streets, behind
      // the furthest the cab came along them)
      pose = respawnPose(legWay(), { best: Math.max(COURSE.start, legBest) });
      speed = respawnSpeed(speedHistory[0] ?? car.speed);
    } else if (courseWays.length && (other = otherNear(car.x, car.z)) && other.dist < route.nearest(car.x, car.z).dist) {
      // (another course's streets, nearer than the drive's course: back on that course behind the cab)
      pose = respawnPose(other.way.route, { best: other.s });
      speed = respawnSpeed(speedHistory[0] ?? car.speed);
    } else {
      pose = respawnPose(route, progress);
      speed = respawnSpeed(speedHistory[0] ?? car.speed);
      progress = rejoinProgress(progress, pose);
    }
    place(pose, rolling ? Math.min(speed, 12) : 0);
    help = createHelp();
    recoveries++;
    speedHistory = [];
    events.push({ type: 'recover', x: car.x, z: car.z, heading: car.heading, s: pose.s });
  }

  /**
   * main.js recoverCab for the playground's start (a jump, a trial or a trap starts from its own
   * line, the car standing there): the controls and the help start over, and the free drive counts
   * on from where the car now is.
   */
  function playgroundPut(pose) {
    place(pose, 0);
    keySteer = 0;
    keyPedal = 0;
    help = createHelp();
    speedHistory = [];
    const near = route.nearest(car.x, car.z);
    progress = { ...rejoinProgress(progress, near), best: near.s };
    events.push({ type: 'recover', x: car.x, z: car.z, heading: car.heading, s: near.s, playground: true });
  }

  /**
   * The playground's frame after the tick (playground/index.js runs its own after main.js's): what
   * main.js's `get()` hands it, the camera the headset's eye (the bonnet's when the app gave none).
   */
  function stepPlayground(guided) {
    if (!playground) return;
    const view = eyeView();
    playgroundSeen = { look: { mode: guided ? 'tour' : 'driver', car, walking: null, fare: shift?.fare ?? null, menuOpen: false, cameraMode: 'bonnet', autopilot: null,
      raceBusy: Boolean(race?.keyMap()) }, view, ms: runMs(tick, DT) };
    playground.frame(playgroundSeen.look, view, playgroundSeen.ms);
    for (const e of playground.takeEvents()) {
      // (loops/index.js: `playground()?.on?.((e) => { if (e.type === 'result') emitGameEvent('challenge', { id: e.id, kind: e.kind,
      // district: e.district ?? null, score: e.score, medal: e.medal ?? null, previousMedal: e.previousMedal ?? null,
      // medalUp: Boolean(e.medalUp), isNew: Boolean(e.isNew) }); })`: the Playground's results join the game's events)
      if (e.type === 'result') bus.emit('challenge', { id: e.id, kind: e.kind, district: e.district ?? null, score: e.score, medal: e.medal ?? null, previousMedal: e.previousMedal ?? null, medalUp: Boolean(e.medalUp), isNew: Boolean(e.isNew) });
      events.push({ ...e, type: 'playground', what: e.type });
    }
  }

  /**
   * One sim tick (DT) with the game's manual controls: throttle -1..1 (below 0 brakes, then
   * reverses), steer -1..1, handbrake 0..1, kickdown. While the race tune drives the car (the grid
   * to the banner) the controls are the race key map's (race/input.mjs): throttle, steer, brake 0..1
   * (the pedal), drift and boost (buttons held); the hand brake is then the drift button and
   * kickdown the boost button, as Space, RB, Shift and R3 are in the game.
   */
  const step = (raw = {}) => (waterTick() ? frame() : (padDriving = false, advance(raw, null)));

  /**
   * main.js step, first: the water crash (water-crash.mjs). Its burst over, the cab is put back
   * ashore where the game found it a dry place (recoverCab). While it bursts the tick is the
   * crash's alone: main.js's step returns there, so nothing moves and the game counts no tick. A
   * cab whose nose goes into open water this tick (waterEntry, swept before the walls stop it)
   * bursts there. Returns true when this tick was the crash's.
   */
  function waterTick() {
    if (!waterCrash) return false;
    const safe = waterCrash.advance(DT);
    if (safe) putAshore(safe);
    const phase = waterCrash.info().phase;
    if (phase === 'burst') return true;
    if (phase !== 'driving') return false;
    const entry = waterEntry(car, DT, levelAt);
    if (!entry) {
      // (main.js step, the player driving: `const rescue=beachRescuePose(car,roads,ground,world,nearbyObjects);
      // if(rescue)keepDrivingKeys(keys,controls,()=>recoverCab(rescue));`, a cab down on Aquatic Park's sand is put back
      // on the street above; the keys the player holds still drive, as the app's are read again each tick)
      const rescue = harness ? null : beachRescuePose(car, roads, ground, world, around);
      if (rescue) putAshore(rescue, false);
      return false;
    }
    // (main.js: with a fare on the cab comes back on a street lane and the rider aboard pays the crash fee, water-crash.mjs
    // crashSpawn and taximeter.mjs chargeWaterCrash; `riding`, the player's own sports car, the headset has not)
    const onFare = Boolean(shift?.target());
    const spawn = crashSpawn(entry, clearSpawn, () => recoveryPose(car, roads, world, ground, around), onFare);
    if (!waterCrash.begin(entry, spawn)) return false;
    if (onFare) shift.chargeWater();
    // (the view holds still while the cab is gone: the game draws nothing of it to move)
    previousCar = car;
    previousSuspension = suspension;
    // (main.js: `streetAudio?.waterBurst()`, the splash as the game's voices make it, heard from inside the cab)
    events.push({ type: 'water', x: entry.x, y: entry.y, z: entry.z, heading: entry.heading });
    // (voices.js plays the bank's recorded splash for it, a strike of its own: DIRECT_SOUND)
    events.push({ ...contactSound({ kind: SPLASH.kind, level: SPLASH.level, speed: SPLASH.speed, x: entry.x, z: entry.z, pan: 0, behind: false }), y: entry.y });
    return true;
  }

  /** main.js recoverCab with the water crash's dry place (or the beach's rescue, `water` false): the cab stands there, the guide and the controls start over. */
  function putAshore(pose, water = true) {
    place(pose, 0);
    keySteer = 0;
    keyPedal = 0;
    help = createHelp();
    speedHistory = [];
    events.push({ type: 'recover', x: car.x, z: car.z, heading: car.heading, s: navigation.nearest(car.x, car.z).s, ...(water ? { water: true } : { beach: true }) });
  }

  /**
   * `driver()`, when given, reads the controls after the race has moved this tick (the rivals, the
   * cells and the line), as the game's test drivers read them (race/field-race.mjs). `auto`: the
   * pedal in `raw` is automatic gas (race-session.mjs before).
   */
  /**
   * The reset prompt for this tick (main.js: `resetHint.update({ car, tumble: suspension.tumble ?? null,
   * resetIn: resetIn(suspension) ?? race.rejoinIn?.() ?? null, throttle: input.throttle, driving, held:
   * race.brakesHeld(), race: race.resetHelp?.() ?? null, racing: race.racing(), ... })`). In a race the
   * race's help says off the course or stuck, as race/index.js's resetHelp and rejoinIn do (the help as
   * the race last stepped it, before this tick's move, as the game's race.tick steps it first). On
   * the free drive the game has no such help; here the same help puts a car far off the slice's
   * route back after 3 s (the slice holds the city only near it), and the prompt says so with the
   * race's own words for it.
   */
  function stepPrompt(throttle, driving) {
    const racing = Boolean(race?.racing());
    const offer = race ? (racing ? help.offer : null) : help.offer === 'off' ? 'off' : null;
    const asked = {
      car, tumble: suspension.tumble ?? null, resetIn: resetIn(suspension) ?? (offer ? help.rejoinIn ?? null : null),
      throttle, driving, held: race ? race.held() : false, race: offer, dt: DT,
    };
    // (for the tests: what the prompt is asked this tick, as main.js asks the game's view)
    options.resetTap?.({ ...asked, racing });
    const r = stepResetHint(resetHint, asked);
    resetHint = r.hint;
    if (r.save) writeResetHint(hintStore, r.save);
    resetShown = { reason: r.reason, countdown: r.countdown, tip: r.tip, racing };
  }

  function advance(raw, driver, auto = false) {
    // (main.js frame: `seconds += dt` every frame, and the bay's boats and the float's catamaran
    // posed by it, whatever the drive does; here once a call, before the tick)
    scenic++;
    poseBoats();
    // (main.js step, first: `curbs.stream.update(...car)`, the side streets' kerbs streamed round the cab)
    if (sides) curbView(sides.update(car));
    // (main.js step: `const manual = scripted?.input ?? afterFinish(manualInput(pad));`, before the race's
    // tick hears its throttle: after the line the player's own input eases off by itself; not the
    // assisted driver's, main.js's tour mode, nor the race's test driver's)
    if (!driver && !harness && raw) raw = afterFinish(raw);
    playerDriving = !driver && !harness;
    if (race) race.before(car, clamp(finite(raw?.throttle), 0, 1), auto);
    // (a taxi shift: `guided`, main.js's tour mode, the assisted driver at the wheel)
    const guided = Boolean(driver) && !race;
    if (shift) shiftBefore(guided);
    // (main.js step, its tick counted: a held stop the cab has driven away from is given back)
    if ((tick + 1) % KERB_RELEASE_TICKS === 0) releaseStops();
    if (driver) raw = driver();
    // (garage-view.js open: "the game does not see keys or the gamepad while the garage is open")
    if (garage?.isOpen() && !race) raw = {};
    // (with the player's own hands on the wheel, or in a race, the rule is still read: main.js step)
    if (guide && guide.readAt !== tick + 1) readRule(navigation.nearest(car.x, car.z));
    if (raw.putAt) {
      // (main.js step: `if (open && recoverCab(open)) return;` the stalled guided cab is stood on the
      // clear stretch and that tick, already counted, moves nothing)
      place(raw.putAt);
      help = createHelp();
      recoveries++;
      speedHistory = [];
      events.push({ type: 'recover', x: car.x, z: car.z, heading: car.heading, s: raw.putAt.s, stalled: true });
      tick++;
      stepRun();
      stepPlayground(guided);
      stepFlow(guided);
      return frame();
    }
    // (main.js step: the cable cars' points the traffic gives way to, taken before the cab moves)
    moving();
    const raceTune = Boolean(race?.keyMap());
    // (Ride Along's driver gives the car's own input, gas and the service brake, as main.js passes
    // tourInput's in tour mode: its brake holds the car, where a manual pedal below 0 would reverse it)
    const tour = Boolean(raw.tour) && !raceTune;
    // (main.js manualInput: `brake` is the drift button by hand, B or RB, 0 to 1; a caller of the old
    // shape gives `handbrake`; main.js step: `const drifting = foot(' ') || padDrift(pad) > .5`)
    const driftValue = clamp(finite(raw.brake ?? raw.handbrake), 0, 1);
    const drifting = !tour && (raw.drifting ?? (raw.drift !== undefined ? Boolean(raw.drift) : finite(raw.handbrake) > MANUAL.handbrakeOn));
    let input = {
      throttle: clamp(finite(raw.throttle), tour ? 0 : -1, 1),
      steer: clamp(finite(raw.steer), -1, 1),
      brake: driftValue,
      actions: 0,
      ...(raceTune ? { drift: Boolean(raw.drift), boost: Boolean(raw.boost) } : { boost: Boolean(raw.boost || raw.kickdown) }),
    };
    // (main.js step: `walking.player || handlingDoor ? {throttle:0,steer:0,brake:1,actions:0}`: the cab
    // holds still while its rider gets in or out, whoever drives)
    const atDoor = Boolean(shift && fareNow.handlingDoor);
    if (atDoor) input = { throttle: 0, steer: 0, brake: 1, actions: 0 };
    // (main.js step: the count holds the brakes; the wheel still turns)
    const held = Boolean(race?.held());
    if (held) input = { throttle: 0, steer: input.steer, brake: 1, actions: 0 };
    // (main.js step: `missions()?.holds?.() ? {throttle:0,steer:manual.steer,brake:1,actions:0}`: under a mission's start card the car
    // comes to a stop where it is, unless it was under way as the mission began)
    if (getaway?.holds()) input = { throttle: 0, steer: input.steer, brake: 1, actions: 0 };
    // (main.js step: `... || hopHeld || curtain.closed ? {throttle:0,steer:manual.steer,brake:1,actions:0}`: under the picture of a
    // change of place the brakes hold, until it fades)
    if (playground?.holds()) input = { throttle: 0, steer: input.steer, brake: 1, actions: 0 };
    lastInput = input;
    const before = car;
    previousCar = car;
    previousSuspension = suspension;
    // (main.js step: the road feel, the tyre limits, the car body, the collision jolt)
    const roadFeel = harness ? PAVEMENT : surface.sample(car, suspension, kerbContact);
    // (main.js step: `const byHand = race.streetNos(mode === 'driver' && !handlingDoor && ... && !tuneNow() ? input : null, car,
    // { held: drifting, vehicle, dt: DT })`: the street's NOS and its held drift, driven by hand outside a race tune)
    const byHand = streetBoost.step(!tour && !atDoor && !driver && !raceTune ? input : null, car, { held: drifting, vehicle: 'taxi', dt: DT,
      raceBoost: race?.boostMeter() ?? null, clearRace: () => race?.emptyBoost() });
    for (const e of streetBoost.takeEvents()) events.push(e);
    // (the drift button holds the drift: it does not brake there)
    if (byHand.tune && drifting) input.brake = 0;
    // (race/index.js drive(tuneNow(), input, car, DT): the race tune while a race has the car, else null)
    const tune = (race ? race.tune(input, car) : null) ?? byHand.tune;
    const limits = carLimits(car, suspension, roadFeel.wheels, wetness, {
      manual: !tour && !atDoor, tour: tour && !atDoor, handbrake: drifting, nos: byHand.nos, tune,
    });
    const contacts = [];
    // (main.js nearbyObjects: the street furniture kit's before the roadside's, less its knockables, which
    // knocks.filter leaves to the knocks below: main.js `knocks.filter(race.filter([...nearbyObjects(car), ...]))`)
    // (main.js: `knocks.filter(race.filter([...nearbyObjects(car).filter(o => !o.person), ...beachCarBarrier(car), ...]))`: Aquatic Park's
    // seating banks and the posts above its sand are a car's obstacles; a knockable is no obstacle, the knocks strike it)
    const beach = harness ? [] : beachCarBarrier(car);
    // (main.js nearbyObjects: then the places, `...westBluff.nearby(point), ... ...littleEmbarcadero.nearby(point)`, then
    // `...street.nearby(point), ...presidio.nearby(point)`, before the roadside; West Bluff's shop visitor among them is a
    // person, whom the car's list leaves out)
    let obstacles = harness ? [] : [...(runClub ? runClub.nearby(car).filter((o) => !o.person) : []), ...(kit ? kit.nearby(car) : []), ...(places ? places.nearby(car).filter((o) => !o.person) : []), ...(presidio ? presidio.nearby(car) : []), ...obstaclesNear(car), ...beach].filter((c) => !c.knock);
    // (main.js nearbyObjects: after the roadside the south waterfront and the market's tables, then the public art, before the parked cars)
    if (south) obstacles.push(...south.nearby(car));
    // (ferry-stalls.js ferryStallContacts: the table fronts, each marked with its stall's table's key while the stalls are knockables,
    // which knocks.filter leaves to the knocks; solid as the game has them with no knockables when the drive has no surface for them)
    if (!harness) obstacles.push(...knocks.filter(ferryStallContacts(tents, car, stalls ? knocks : null)));
    if (art) obstacles.push(...art.nearby(car));
    if (fleet) obstacles.push(...fleet.nearby(car));
    if (traffic) obstacles.push(...traffic.nearby(car));
    // (main.js nearbyObjects: the streetcars after the traffic; the bodies the cab meets kept for their update)
    obstacles.push(...railsNear(car, true));
    // (then the Wharf loop's overhead poles and its cars' circles, each car a body the rails hold: `...wharfCars.nearby(point)`)
    if (wharfCars) obstacles.push(...wharfCars.nearby(car));
    // (then the cable cars: their fixed circles, the cars rail-bound)
    if (cable) obstacles.push(...cable.nearby(car));
    if ((kerbCars.length || life) && !harness) obstacles.push(...kerbNearby(car));
    // (main.js nearbyObjects: `const level = onLevel(point, ground);` ... `level ? things.filter(level) : things`: on the
    // highway's deck or in its tunnel, only what stands on the car's own level, not the street's things above or below;
    // the beach's barrier is added after nearbyObjects)
    const level = harness ? null : onLevel(car, ground);
    if (level) obstacles = obstacles.filter((o) => beach.includes(o) || level(o));
    // (main.js: `...beachCarBarrier(car), ...parkedTaxi, ...rampTrucks.obstacles(car)` after nearbyObjects, so past its level
    // filter: a ramp truck's chassis, met from below; the game's parked taxi is the walk's, which the drive has not)
    if (ramps) obstacles.push(...ramps.obstacles(car));
    // (main.js step: `race.filter` over what is near the car: after a put-back the race lets it through other cars for its grace)
    if (race) obstacles = [...race.filter(obstacles), ...race.obstacles(car)];
    // (main.js: `rideSurface: deck?.rideSurface ?? rampTrucks.rideSurface(car)`: a ramp truck's deck under the wheels near
    // one, else the ground's own plane; the game's highway deck is the city's, past the slice)
    const result = stepCarBody({ world, car, input, obstacles, contacts, suspension, limits, roadFeel, tireHeight: tyre, dt: DT, player: !harness,
      rideSurface: ramps?.rideSurface(car) });
    car = result.car;
    // (main.js step: the light things in the car's way, right after its body moved)
    if (!harness) knockLight(contacts);
    suspension = harness ? result.suspension : collisionJolt(result.suspension, before, result.advanced, contacts, DT);
    // (main.js step, after the jolt, before a flipped car is put back: the reset prompt; the player
    // drives unless the assisted driver or the race's test driver has the wheel, as main.js's
    // `mode === 'driver'`, and a tumbling car shows it whoever drives)
    if (!harness) stepPrompt(input.throttle, !driver || Boolean(suspension.tumble));
    // (main.js step, after the jolt, unless the car is put back this tick for lying on its side or
    // roof: the tyres' patches, `tireFeedback(car, suspension, input.brake, wetness, roadFeel.wheels,
    // { ...limits, throttle: input.throttle, puddleAt })`, the marks they lay, `trails.tick(tires, DT)`,
    // and a controller's pulse, `impactFeedback(suspension, previousSuspension, car, before)`, for a
    // player driving with one, at most one every six ticks. The drive is dry: puddleAt is never asked.)
    if (!harness && !crashReset(suspension)) {
      const tires = tireFeedback(car, suspension, input.brake, wetness, roadFeel.wheels, { ...limits, throttle: input.throttle });
      // (for the tests: what the tyres and the pulse read this tick)
      options.tyreTap?.({ tires, car, suspension, previous: previousSuspension, before, tick: tick + 1 });
      trails?.tick(tires, DT);
      // (main.js step, which sets them after the pulse: `tireSound = Math.max(...tires.map((t) => t.sound)); wheelSpray = 0;
      // for (const tire of tires) wheelSpray = Math.max(wheelSpray, tire.spray);`, for the car's sound)
      tireSound = Math.max(...tires.map((t) => t.sound));
      wheelSpray = 0;
      for (const tire of tires) wheelSpray = Math.max(wheelSpray, tire.spray);
      if (padDriving && tick + 1 >= nextPulse) {
        const pulse = impactFeedback(suspension, previousSuspension, car, before);
        if (pulse) {
          nextPulse = tick + 1 + 6;
          events.push({ type: 'rumble', ...pulse });
        }
      }
    }
    breakables.update(contacts);
    stepCones();
    // (main.js step: `southWaterfront.impact(DT,contacts)` after the roadside's update, its props' and cones')
    south?.impact(contacts);
    // (main.js step: `bumps?.step(contacts, before, simTick);` the ride's bump meter, after the south waterfront's impact)
    if (bumps) { bumps.step(contacts, before, tick + 1); for (const e of bumps.takeEvents()) events.push(e); }
    shoveParked(contacts);
    shoveKerb(contacts);
    race?.impacts(contacts);
    // (main.js step: the traffic, after the cars the cab shoved; the game counts its tick before the
    // step. It gives way to the people crossing, `movingPeople`. In a race it gives way to the
    // field's cars as to the player's: race-traffic.mjs yieldToRacers hands them to traffic.update
    // as its `others`.)
    // (main.js hands the camera's place and look, `streetViewer`: no car leaves the street before its eyes)
    // (and since main 3dd5611e, `if (crossings?.aside.length) movingPeople.push(...crossings.aside);`: a walker the cab nudged
    // aside at a crosswalk waits for it where she stands, crosswalks.mjs `aside` from its last step; the cab drives on, the
    // other traffic still stops for her)
    traffic?.update(contacts, car, tick + 1, crossings?.aside.length ? moving().concat(crossings.aside) : moving(), race ? race.racers() : [], peopleNear, eyeView());
    // (main.js step: `crossings?.step(car, traffic.vehicles, simTick, streetClosed);`, the people at the crosswalks
    // after the traffic, looking out for the cab and the traffic's cars; `const streetClosed = Boolean(race.active() ||
    // multiplayer?.racing());`: while a race has the street nobody steps off the curb)
    const streetClosed = Boolean(race?.active());
    if (crossings) crossings.step(car, traffic.vehicles, tick + 1, streetClosed);
    // (main.js step: then the streetcars, `streetcars.update(contacts, car, railVehicles, driven)`)
    stepRails(contacts);
    // (main.js step: then the cable cars, `cablecars.update({ dt: DT, vehicles: cableVehicles, people: guests, aspect, driven })`,
    // and the Wharf loop's streetcars, `wharfCars.update({ dt: DT, vehicles: cableVehicles, people: ... })`)
    stepCable();
    // (traffic-view.js update: each drawn car's lamps, after the cars moved)
    stepLamps();
    // (and the race's cars' lamps, as race/index.js's frame hands each view its brake)
    stepRivalLamps();
    // (main.js step: `promenade?.step(car, fare, door.fraction, cab.boardPoint, guests, walking.player)`,
    // the crowd's tick after the traffic's, round the cab where it now stands: with a shift's fare
    // and the cab's door, else no fare and the door shut. The crowd's step does not read the board
    // point (a drift guard holds that), and no one else is on foot.)
    // (main.js step: `transit.step(car,streetViewer); transitPeople=transit.people();`, the F line's
    // riders after the streetcars, and among the crowd's `guests`)
    stepTransit();
    // (main.js step: `const lagoonVisitors=lagoonWalk.tick(walking.player ?? car,car,walking.player,DT);
    // const shopVisitors=westBluff.tick(walking.player ?? car,car,walking.player,DT);`, after the transit's
    // riders: the lagoon walk's walkers and West Bluff's shop visitor walk, and its door swings, the cab
    // for the view; those out are among the crowd's guests, and drawn)
    places?.step(car, DT);
    // (main.js step: `const residents=neighborhoodWalkers?.step(walking.player ?? car,car,walking.player,DT) ?? [];`,
    // after the transit's riders and the page's shops, and among the crowd's guests)
    residents = streetWalkers ? streetWalkers.step(car, DT) : NO_ONE;
    // (main.js step: `guests=(crossings?.people ?? []).concat(transitPeople,trailLife.fliers,...,residents,...)`,
    // each tick before the crowd's step; the cable cars' next update looks out for these)
    cableGuests = guests();
    if (crowd) {
      people.before?.(before);
      // (main.js: `promenade.state.closed = streetClosed; promenade.state.fans = streetClosed && Boolean(race?.lined?.());`,
      // race/index.js lined: the opening race's fans along the kerb; promenade/race-quiet.mjs keeps the busy sidewalks' extra
      // people away while a race starts. And `promenade.state.others = runClub.people().concat(trailLife.cyclists(),
      // parkLifeCode?.parkFolks() ?? [], crowdFolks(), race?.fans?.() ?? []);`, the people of other modules the crowd's
      // tumble knocks over: the run club's runners while it is drawn (core/run-club.mjs) and the park's grown-ups near the
      // cab as its last frame drew them, the trail's and the bike lane's cyclists on their bikes as the last tick drew them
      // (core/trail-life.mjs cyclists: the car that touches a bicycle throws its rider off), and the places' crowds' persons
      // near the cab (crowdFolks(): Jefferson Street's sidewalk crowd, Aquatic Park's people). The other places' near
      // crowds (the cable car lines, the turnaround's queue) and the race's fans keep their own paths: the README's gap list.)
      crowd.closed = streetClosed;
      crowd.fans = streetClosed && Boolean(stand && race?.openingRun());
      crowd.others = (runClub ? runClub.people() : NO_ONE).concat(trailLife ? trailLife.cyclists() : NO_ONE, parkLife?.folks() ?? NO_ONE, ...placeCrowds.map((c) => c.folks()));
      stepCrowd(crowd, car, shift ? shift.fare : null, shift ? shift.door : 0, undefined, cableGuests, null);
    }
    // (main.js step, after the crowd's: nobody walks through anybody, nor through a car, promenade/personal-space.mjs)
    partPeople();
    // (main.js frame, after the steps: `runClub.update(dt,camera.position);`, the cab for the camera: whether the
    // club is drawn, which the next tick's crowd reads, and its runners' clips moved on)
    runClub?.step(car, DT);
    // (main.js step, after the crowd's: a stop for traffic is given its time, a blow is charged, and the ride moves on)
    if (shift) shift.after(car, before, result.advanced, guide.waitingFor, guided, Boolean(bumps?.tipped(contacts)));
    // (main.js step: streetAudio.contact, heard from inside the cab)
    const heard = impacts.update({ before, car, prevSusp: previousSuspension, susp: suspension, contacts, obstacles, viewer: null, inCar: true });
    for (const event of heard.events) events.push(contactSound(event));
    heardScrape = heard.scrape;
    scrapeLoop = underbodyLoop(heard.scrape);
    // (voices.js scrape: the floor on a kerb plays the recorded loop, else the synthesised grind)
    grind = scrapeLoop ? null : grindOf(heard.scrape, grind);
    if (grind?.knock) events.push(grind.knock);
    // (main.js frame: `streetAudio?.environment(…, promenade.state.people, …, cameraMode, seconds, dt,
    // streetViewer, guests)`: the nearest walkers' shoes, heard from the bonnet; no one else is on
    // foot but the fare's rider while they show)
    if (crowd) hearFootsteps();
    // (main.js frame: `bikeShare?.update(camera.position); patio?.update(camera.position);`, the
    // page's layers that place what the walkers step round, once a drawn frame with its camera:
    // here with the cab, whose cockpit the headset's camera is in)
    streetWalkers?.frame(car);
    // (bike-share-layer.js update, after its replan: `write` asks a station's close-up model within BIKE_SHARE_LOD1_M of the
    // camera, whose bikes the knocks are then offered)
    if (streetWalkers) bikeShare?.frame(car);
    // (view.js render, once a drawn frame after the ticks, the cab for its camera: the dogs beside
    // their walkers, their trot moved on by the ground covered and eased by the frame's time, and
    // the pigeons pecking, stepping off from those near and drifting home)
    if (crowd && animals) animals.pose(car, shyOf, DT);
    // (main.js frame: `parkLife(scene, terrainGround, dt, camera, { player, car: rendered.car, onFoot,
    // ride, weather })`, the cab for the camera and the car alike; the taxi is no sports car)
    parkLife?.step(DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, { x: car.x, z: car.z, speed: car.speed });
    // (wharf-west/crowd.js: Jefferson Street's crowd drawn once a rendered frame on the game's clock, `seconds`,
    // its camera's place the eye; near-crowd.js draw meets those within 70 m, whom the next tick's crowd may throw)
    // (main.js frame: `stepCrowds(camera, seconds, (x, z) => sidewalk(x, z) ?? ground(x, z));`, before the picture:
    // the places' living crowds in the order they were made, the cable car line's two, the turnaround's queue, then
    // Aquatic Park's people; marina-landmarks/index.js shows the cove's detail by the car; then the wharf's update draws
    // Jefferson Street's: main.js `wharf?.update(camera, rideLight, seconds)`)
    for (const line of cableLineCrowds) line.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z });
    turnaroundCrowd?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z });
    aquaticLife?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, car);
    jeffersonCrowd?.step(scenic * DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z });
    // (main.js frame: `trailLife.update(dt,car,camera.position,promenade?.state.people ?? [])`, the
    // Marina trail's riders round their loop, slowing for the cab and those on foot near them, the
    // cab for the camera)
    trailLife?.step(DT, car, { x: car.x, z: car.z }, crowd ? crowd.people : NO_ONE);
    // (view.js render, its near tier: the people nearest its camera drawn as the game's skinned
    // bodies, their clips chosen and stepped by the frame's time)
    if (crowd && nearBodies) stepNear();
    // (main.js frame, after the promenade's: `cab.boarding.update(dt, {id: rider?.id, mode, t: rider?.t ?? 0,
    // groundY: rider?.y, handoff})`, the fare's rider getting in or out on the body the game seats,
    // the hand on the door as cab.update drew it, `door.fraction`)
    // (and a mission's guest: `const guest = riding ? null : missions()?.rider?.() ?? null, doorNow = guest?.in > 0 && guest.in < 1 ?
    // doorFor(guestDoor.mode, guest.in * guestDoor.seconds) : door.fraction;` then `cab.boarding.update(dt, { id: guest.id, mode:
    // guest.in > 0 && guest.in < 1 ? guestDoor.mode : null, t: guest.in * guestDoor.seconds, groundY: rendered.car.y })`, guestDoor's
    // mode 'door-in' through the open cab's own door when the crowd has its move, else 'board')
    const guest = getaway && !shift ? getaway.rider() : null;
    if (guest) {
      const mode = boarding?.move ? 'door-in' : 'board', seconds = boarding?.move ? DOOR_IN.duration : BOARD.duration, getting = guest.in > 0 && guest.in < 1;
      guestDoor = getting ? doorFor(mode, guest.in * seconds) : 0;
      if (boarding) boarding.step({ id: guest.id, state: getting ? 'boarding' : 'seated', entryMode: mode, t: guest.in * seconds, y: car.y }, car, suspension, guestDoor);
    } else {
      guestDoor = 0;
      if (boarding) boarding.step(shift && crowd ? shift.rider() : null, car, suspension, shift ? shift.door : 0);
    }
    // (main.js step: the powertrain the drive sound follows; the taxi is electric, drive-sound.mjs hums with it)
    const braking = input.brake > 0.03 || (Math.abs(before.speed) >= 0.05 && before.speed * input.throttle < 0);
    engine = stepPowertrain(engine, powertrainFor(null), car.speed, braking ? 0 : input.throttle, DT, {
      wetness, soft: roadFeel.soft,
      load: car.grounded ? (suspension.normalLoad ?? [1, 1, 1, 1]).reduce((sum, n) => sum + Math.min(1, n), 0) / 4 : 0,
      boost: limits.race?.thrust > 0 ? 1 : 0, drift: limits.race?.drift && !limits.race.drift.exit ? 1 : 0,
    }, Boolean(limits.kickdown));
    hum = driveMix(engine.speed, engine.torque ?? engine.throttle ?? 0);
    hitSpeed = hitClosing(before, result.advanced, contacts);
    if (hitSpeed > 0.5) events.push({ type: 'hit', speed: hitSpeed, x: car.x, z: car.z, wall: contacts.length === 0 });
    if (result.advanced.grounded && before.grounded === false && (result.advanced.landingSpeed ?? 0) > 2)
      events.push({ type: 'land', speed: result.advanced.landingSpeed });
    tick++;
    speedHistory.push(car.speed);
    if (speedHistory.length > 60) speedHistory.shift();
    // (city.js update, the frame after the step: the streets round the cab as it has moved)
    streamKerb();
    // (fans-view.js frame: `time += dt` while the fans cheer)
    if (cheering()) stand.tick(DT);
    // (main.js frame, every tenth of a second: who is hailing near a driver with no ride)
    if (shift && tick % FARES.hailEvery === 0) shift.lookForHail(car, guided);
    // The course: progress, then the race's help: in a race, put back 3 s off the course or 3.5 s
    // stuck, as main.js does (`race.autoRejoin?.()`: race/index.js `state.phase === 'racing' &&
    // help.auto`). On the free drive the game has no help: here the same help puts back a car 3 s
    // off the slice's route or 3.5 s on its side or roof, never one standing still.
    const up = upright(suspension);
    let near;
    if (race) {
      // (the race counts its own progress, gate by gate, at the start of its next tick)
      near = race.course.route.nearest(car.x, car.z, race.progress.s);
      // (another course's own end: the slice carries the city along it to its route's end)
      if (!race.course.opening) near = { ...near, end: race.course.route.length };
      const moving = race.racing() && !race.crossed() ? Math.hypot(car.speed, car.lateral ?? 0) : Infinity;
      help = stepHelp(help, { speed: up ? moving : 0, dist: near.dist, upright: up }, DT);
    } else {
      near = route.nearest(car.x, car.z);
      progress = advanceProgress(progress, near, []);
      // (a playground trial counting, running or showing its result keeps the cab on its own course,
      // as the race keeps it on the race's: within the course's reach of either it is not off)
      const trial = playground?.course();
      // (on the park ride the cab may be on the ride's own streets, and after a race left with no ride
      // on the ride's way: within reach of them it is not off)
      const leg = legWay()?.nearest(car.x, car.z) ?? null;
      if (leg && leg.dist < COURSE.onRoute) legBest = Math.max(legBest, leg.s);
      // (the other courses' streets, which the slice carries too: on one of them the cab is not off)
      const other = otherNear(car.x, car.z);
      const dist = Math.min(near.dist, trial ? trial.nearest(car.x, car.z).dist : Infinity, leg ? leg.dist : Infinity, other ? other.dist : Infinity);
      help = stepHelp(help, { speed: up ? Infinity : 0, dist, upright: up }, DT);
      // (the slice holds the city `buffer` m either side of the course, the ride's way and the other
      // courses: the edge nearest the car is the one to keep it from; the course's own end only where
      // the course is clearly the nearer, the two being one street on Marina Blvd from the line to the
      // course's end; another course's end where that course is the nearer)
      if (leg && leg.dist <= near.dist + LEG_SHARED_M) near = { ...leg, end: Infinity };
      if (other && other.dist < near.dist) near = other;
    }
    const putBack = help.auto && (race ? race.racing() : help.offer === 'off' || !up);
    // (the slice holds the city only `buffer` m either side of the route: never let the car reach its edge)
    if (putBack || crashReset(suspension) || near.dist > def.buffer * 0.7 || near.s > (near.end ?? def.to) - 20) recover(true);
    // (main.js frame after the tick: `race.frame(...)`, whose fx.update makes the race's smoke, rubber,
    // sparks and flames round the drawn car; here once a tick, at the tick's own pose, the view at the car)
    if (race && raceFx) {
      const input = race.fxInput(car), view = { position: { x: car.x, z: car.z } };
      // (for the tests: the same input handed to an untouched copy of the game's effects)
      options.raceFxTap?.(DT, input, view);
      raceFx.update(DT, input, view);
    }
    // (finish/index.js, its frame after main.js's: a race finished at its line has the place on the screen)
    if (!harness) stepFinishShow();
    // (sticky/index.js, its frame after main.js's: the opening run at its banner or result, once
    // (opening.finishShown); the headless drive, with no guided cab's rules, lets the race run on)
    const end = guide ? race?.openingEnd() : null;
    if (end && !parkTried) { parkTried = true; showFinish(end); }
    if (finishAt >= 0 && tick >= finishAt) noteFinish();
    stepGetaway(input.throttle);
    stepRun();
    stepPlayground(guided);
    stepGarage();
    stepFlow(guided);
    parkedView();
    kerbWholeView();
    return frame();
  }

  /**
   * The garage's frame after the tick (progress/index.js frame, once a drawn frame after main.js's):
   * the marker at the Pier 39 entrance, opening the garage for a cab standing in its ring while no race
   * is on (`const busy = Boolean(ctx.race?.active?.())`).
   */
  function stepGarage() {
    if (!garage) return;
    garage.frame(car, Boolean(race?.active()));
    for (const e of garage.takeEvents()) events.push(e);
  }

  /**
   * The flow's frame after the tick (loops/index.js frame, once a drawn frame after main.js's: `state = look(g, dt)`, then
   * flow/index.js `frame(f) { run(f.g, f.state); }`): what main.js's `get()` hands the loops, and what their `look` reads of the
   * missions, the race, the Playground and the shift (the ten-minute quiet and the calm screen are not carried: never on).
   */
  function stepFlow(guided) {
    if (!flow && !career && !notes && !requests && !bigtip && !gigs) return;
    const g = { mode: guided ? 'tour' : 'driver', car, walking: null, riding: null, fare: shift?.fare ?? null, menuOpen: false, autopilot: null,
      vehicles: traffic?.vehicles ?? null, simTick: tick };
    const look = { mission: Boolean(getaway?.live()), paid: getaway?.phase() === 'result', racing: Boolean(race?.keyMap()), run: playground?.loopRun() ?? null,
      shift: Boolean(shift), daily: false, card: Boolean(playground?.resultUp()) || Boolean(getaway?.listUp()), map: false, quiet: false, calm: false };
    // (hud-notes/index.js's frame comes first, its animation frame asked for before the loops' own: its busy() reads the loops'
    // state of the last frame)
    const notesHold = notes ? notesBusy() : false;
    // (`covered: hud.notesCovered`: a card the player's hands are on stands in the notes' place, or somebody talks)
    const notesCovered = Boolean(loopsHud?.notesCovered());
    if (notes) notes.frame(loopMs(), { hold: notesHold, covered: notesCovered });
    // (loops/index.js frame: `state = look(g, dt);` ...)
    loopsNow = loopState(g, look);
    // (`hud.update(state);`: the column's hold, card and calm of this frame)
    loopsHud?.update(loopsNow);
    // (`if (state.racing && !raced) notes.dismiss(); raced = state.racing;`: a race takes the screen, the note that is up goes)
    if (loopsNow.racing && !loopsRaced) notes?.dismiss();
    loopsRaced = loopsNow.racing;
    // (`const f = { dt, ticks, t, g, state };` and each module's frame in MODULES order: the career, then the flow)
    loopsT += DT;
    const f = { dt: DT, ticks: 1, t: loopsT, g, state: loopsNow };
    if (career) career.frame(f);
    // (a test may run the game's own career in its place, on the same frame, at the same time and with the notes held as
    // these are: `options.careerGame(f, { ms, notesHold, notesCovered })`)
    if (options.careerGame) options.careerGame(f, { ms: loopMs(), notesHold, notesCovered });
    // (the gigs, second in MODULES, and a test's game beside them)
    if (gigs) gigs.frame(f);
    if (options.gigsGame) options.gigsGame(f);
    if (flow) flow.frame(g, loopsNow);
    // (and the game's own flow, on the same game and look: `options.flowGame(g, look)`)
    if (options.flowGame) options.flowGame(g, look);
    // (the loops' sounds hear the bus: nothing of theirs in the frame here; then the riders' requests, and a test's game beside them)
    if (requests) requests.frame(f);
    if (options.requestsGame) options.requestsGame(f);
    // (the big tipper, later in MODULES, and a test's game beside it)
    if (bigtip) bigtip.frame(f);
    if (options.bigtipGame) options.bigtipGame(f);
    // (`// (after the modules: which one of the cards that came up shows)` `hud.arrange();`: the notes' card up, or the last one
    // fading out)
    loopsHud?.arrange(notes ? notes.state(loopMs()) : null);
  }
  /**
   * loops/index.js attachNotes `busy: () => state.hold || state.calm || document.body.classList.contains('album-photo') ||
   * ...contains('finish-show') || ...contains('story-end') || Boolean(document.getElementById('sticky-finish-note')) ||
   * Boolean(document.getElementById('lively-rating')?.classList.contains('on')) || hud.notesCovered()`: on the drive the
   * loops' hold (the calm screen is never on), the finish show's SHOW_S, the opening run's note (the 'park' event's seconds),
   * the fare run's note at the top and its rating. No album, story end or card in the notes' place on the headset.
   */
  function notesBusy() {
    if (loopsNow?.hold || tick < finishShowEnd || tick < parkNoteEnd) return true;
    const lively = run?.shown();
    return Boolean(lively?.note) || Boolean(lively?.rating) || Boolean(loopsHud?.notesCovered());
  }

  /** A controller that lies still (loop-sounds/pad.js padActive: nothing moved). */
  const PAD_AT_REST = Object.freeze({ connected: true, axes: Object.freeze([0]), buttons: Object.freeze([]) });
  /** A controller in the standard gamepad layout, as the Gamepad the game's race key map reads. */
  const padOf = (pad) => ({
    axes: [finite(pad.stickX)],
    buttons: Object.assign([], {
      0: { pressed: Boolean(pad.a), value: Number(Boolean(pad.a)) }, 1: { pressed: Boolean(pad.b), value: Number(Boolean(pad.b)) },
      4: { pressed: Boolean(pad.lb), value: Number(Boolean(pad.lb)) }, 5: { value: finite(pad.rb) }, 6: { value: finite(pad.lt) },
      7: { value: finite(pad.rt) }, 11: { pressed: Boolean(pad.rs), value: Number(Boolean(pad.rs)) },
    }),
  });

  /**
   * The keyboard's digital controls (main.js manualInput): gas, reverse, left, right as booleans.
   * In a race the race key map (race/input.mjs): reverse is the brake (and reverses from a
   * standstill), handbrake the drift button, kickdown the boost button.
   */
  function stepDigital(keys = {}) {
    handsOn = 'gaze';
    if (waterTick()) return frame();
    // (main.js manualInput: `if (!pad || keys.size || touch.active) gamepadDriving = false`)
    if (Object.values(keys).some(Boolean)) padDriving = false;
    // (loop-sounds/pad.js: a key down puts the pad down; a controller there lies still)
    loopPad = loopPad && PAD_AT_REST;
    if (Object.values(keys).some(Boolean)) loopSounds?.other();
    if (race?.keyMap()) {
      return advance(race.keys({ left: keys.left, right: keys.right, gas: keys.gas, brake: keys.reverse, handbrake: keys.handbrake, boost: keys.kickdown || keys.boost }, null, car.speed), null);
    }
    const turn = Number(Boolean(keys.right)) - Number(Boolean(keys.left));
    // (the race's key rates here too: the wheel answers the same in a race and after it, race/tune.mjs QUICK_ROAD)
    keySteer = keyboardSteering(keySteer, turn, car.speed, DT, RACE_KEYS);
    return advance(handInput(Boolean(keys.reverse), Boolean(keys.gas), 0, 0, keySteer, keys.handbrake ? 1 : 0, Boolean(keys.kickdown || keys.boost), Boolean(keys.handbrake)), null);
  }

  /**
   * main.js manualInput's street part, after the stick or the keys are read: `pads` the controller's
   * pedals (pad-buttons.mjs padPedals, B's brake off the gas: padDriftBrake), the keyboard's pedal
   * ramped (`keyPedal`, full gas while a street burst fires), the keyboard's steering eased, the drift
   * button as `brake` and A or Shift as `boost`. `drifting`: main.js step's `foot(' ') || padDrift(pad) > .5`.
   */
  function handInput(reverse, gas, pads, wheel, keyTurned, drift, boost, drifting) {
    const pedalTarget = reverse ? -1 : Number(gas || (streetBoost.meter().firing && pads >= 0));
    if (keyPedal * pedalTarget < 0 || pedalTarget === 0) keyPedal = 0;
    keyPedal += Math.sign(pedalTarget - keyPedal) * Math.min(Math.abs(pedalTarget - keyPedal), DT * (pedalTarget < 0 && car.speed > 1 ? RACE_KEYS.brakeRamp : MANUAL.pedalRate));
    const easedSteer = keyTurned * (MANUAL.easeBase + MANUAL.easeGain * Math.abs(keyTurned));
    return { boost, throttle: pedalTarget ? keyPedal : pads, steer: wheel || easedSteer, brake: drift, drifting, actions: 0 };
  }

  /**
   * A controller in the standard gamepad layout (main.js manualInput, waterfront/pad-buttons.mjs): stickX
   * is axes[0], rt and lt buttons[7] and [6] (gas, brake), rb buttons[5] and B buttons[1] the drift (B
   * also brakes off the gas), A buttons[0] the boost; rs buttons[11] is the horn, which the app reads
   * itself. In a race the race key map (race/input.mjs) reads the same pad, lb (buttons[4]) a boost too.
   */
  function stepPad(pad = {}) {
    handsOn = 'pad';
    if (waterTick()) return frame();
    const axis = finite(pad.stickX);
    const wheel = Math.abs(axis) > MANUAL.stickDeadZone ? (Math.sign(axis) * (Math.abs(axis) - MANUAL.stickDeadZone)) / (1 - MANUAL.stickDeadZone) : 0;
    // (main.js manualInput, first: `gamepadDriving = true` once the stick steers or RB, LT or RT is pressed)
    if (wheel || pad.a || pad.b || [pad.rb, pad.lt, pad.rt].some((value) => finite(value) > 0.05)) padDriving = true;
    // (the controller's sample, as loop-sounds/pad.js finds the first pad: the controls the drive reads of it)
    loopPad = padOf(pad);
    if (race?.keyMap()) return advance(race.keys({}, padOf(pad), car.speed), null);
    // (main.js manualInput: `const pads=Math.min(padPedals(pad), -padDriftBrake(pad, { quiet: padInMenu, gas: pad?.buttons?.[PAD.rt]?.value ?? 0, speed: car.speed }) || 1)`)
    const P = padOf(pad);
    const pads = Math.min(padPedals(P), -padDriftBrake(P, { gas: finite(pad.rt), speed: car.speed }) || 1);
    return advance(handInput(false, false, pads, wheel, 0, padDrift(P), padBoost(P), padDrift(P) > MANUAL.handbrakeOn), null);
  }

  /**
   * Assisted driving (accessibility): Ride Along's driver (journey.mjs tourInput) holds the lane and
   * takes corners; the player sets the pace. `cruise` m/s when cruising, else `gas` 0..1 lets the
   * driver go as fast as the road allows and `brake` 0..1 slows. `lane` shifts the lane (m, + right).
   * In a race the game's cautious new player holds the race line instead (race-session.mjs assist)
   * and `boost` fires a burst.
   */
  /**
   * The road's rule for this tick and what the cab stands for (main.js step reads both every tick,
   * whoever drives, and its dashboard says "Green in N s" at a red light; the game counts its tick
   * before the rule is read). Returns the line to stop at, if one is ahead.
   */
  function readRule(near) {
    const rule = drivingRule(guide.rules, guide.state, guide.controls, near.s, car.speed, tick + 1);
    const stopping = rule && rule.s < finishStop.s ? rule : null;
    guide.waitingFor = stopping && Math.abs(stopping.s - near.s) < 4 && Math.abs(car.speed) < 1 ? stopping.kind : null;
    guide.signalWait = guide.waitingFor === 'signal' ? secondsToGreen(guide.controls, stopping.node, stopping.edge, tick + 1) : null;
    guide.readAt = tick + 1;
    return stopping;
  }

  function assistInput({ cruise = 0, gas = 0, brake = 0, lane = 0, boost = false } = {}) {
    if (race?.keyMap()) return race.assist(car, { cruise: finite(cruise), gas: finite(gas), brake: finite(brake), lane: finite(lane), boost });
    // (main.js `navigation`: the course, or in a taxi shift the booked ride's streets)
    const way = navigation;
    const near = way.nearest(car.x, car.z);
    const width = way.street(near.s).width;
    // (the player's pace, never past what the game's guided cab drives at: main.js `pedestrianSpeedLimit(car, movingPeople, 26.8)`)
    const pace = Math.min(GUIDE_TOP, finite(cruise) > 0 ? finite(cruise) : 17 * clamp(finite(gas), 0, 1));
    const slow = clamp(finite(brake), 0, 1);
    const within = (d) => clamp(d + finite(lane), -width / 2 + 1.4, width / 2 - 1.4);
    let stop = finishStop, offset = within(way.lane(near.s)), speed = pace;
    // (main.js step: `movingPeople`, the people crossing as the crowd's last tick left them, and the cable cars near)
    const movingNow = moving();
    // (main.js step: `let pedestrianLimit = pedestrianSpeedLimit(car, movingPeople, 26.8)`, and again
    // from the lane the cab is making for when that is not where it is. The pace is the player's,
    // where the game's own guide asks for all the road allows.)
    const pedestrianLimit = (lane) => {
      let limit = pedestrianSpeedLimit(car, movingNow, pace);
      if (movingNow.length && Math.abs(lane - near.d) > 0.25) limit = pedestrianSpeedLimit({ ...way.at(near.s, lane), speed: car.speed }, movingNow, limit);
      return limit;
    };
    // (a shift, main.js step: the cab stands while its rider comes to it, gets in or gets out, and
    // holds its brake while they are at the door)
    const standStill = Boolean(shift && fareNow.standStill), atDoor = Boolean(shift && fareNow.handlingDoor);
    if (guide) {
      // (main.js step, tour mode: in a shift a fare's stop, else the finish's stop where the game has a fare's)
      const stopping = shift ? fareNow.stopping : readRule(near);
      stop = shift ? fareNow.stop : stopping ?? finishStop;
      offset = within(guide.passing.update(way, near, car, traffic.vehicles, fleet?.cars ?? [], movingNow, stop, DT));
      const limit = pedestrianLimit(offset);
      const mergingAtCurb = curbMergeBlocked(way, near, car, offset, stop, traffic.vehicles);
      speed = standStill || mergingAtCurb ? 0 : followingSpeed(car, traffic.vehicles, limit, { route: way, pos: near, lane: offset });
      if (pace >= 0.8 && !standStill && speed < 0.8 && Math.abs(car.speed) < 1 && !guide.waitingFor) guide.waitingFor = limit < 0.8 ? 'crosswalk' : 'traffic';
    } else if (movingNow.length) {
      // (a quiet street's assisted drive gives way to people too)
      speed = pedestrianLimit(offset);
    }
    const drive = tourInput(way, car, near, stop, speed, offset);
    if (guide) {
      const tryingToDrive = slow === 0 && !atDoor && !standStill && !guide.waitingFor && speed > 1.5 && Math.abs(drive.throttle) > 0.3 && drive.brake < 0.05;
      // (main.js: "a standoff with a traffic car that waits for the cab: neither moves again, so it is a stall too")
      const standingOff = guide.standoff.step(car, !atDoor && !standStill ? guide.waitingFor : null, guide.waitingFor === 'traffic' && facedByTraffic(car, traffic.vehicles), DT);
      if (guide.stall.step(car, tryingToDrive, DT) || standingOff) {
        // (main.js step: `[...(crossings?.crossing ?? []), ...(promenade?.state.people ?? [])]`, those
        // crossing at a crosswalk and everyone on the pavements count as in the way of where the cab is stood)
        const everyone = [...(crossings?.crossing ?? NO_ONE), ...(crowd?.people ?? NO_ONE)].map((person) => ({ x: person.x, z: person.z, r: 0.35 }));
        const open = clearTourLane(way, near.s, stop, world, ground, (point) => [...around(point), ...beachCarBarrier(point), ...everyone]);
        if (open) return { tour: true, throttle: 0, steer: 0, brake: 1, putAt: open };
      }
    }
    // (main.js step: `handlingDoor ? {throttle:0,steer:0,brake:1,actions:0}`)
    if (atDoor) return { tour: true, throttle: 0, steer: 0, brake: 1 };
    // (the player's brake; else the driver's own gas and brake; else, with no pace asked for, an easy
    // stop and the brake held, so the car stands on the hill on Bay St)
    if (slow > 0) return { tour: true, throttle: 0, steer: drive.steer, brake: slow };
    if (pace > 0) return { tour: true, throttle: drive.throttle, steer: drive.steer, brake: drive.brake };
    return { tour: true, throttle: 0, steer: drive.steer, brake: Math.abs(car.speed) > 0.5 ? 0.35 : 1 };
  }
  // (assisted driving's pace is automatic gas to the race's launch: held through the count it is no wheelspin)
  // (the assisted driver and the on-screen controls are the game's touch driving: no pad's pulses)
  // (loop-sounds/pad.js: the headset's look and pinch, its touch, put the pad down; a controller there lies still)
  const stepAssist = (options) => (loopPad = loopPad && PAD_AT_REST, loopSounds?.other(), waterTick() ? frame() : (padDriving = false, advance({ throttle: clamp(finite(options?.gas), 0, 1) }, () => assistInput(options), true)));

  /** A race with the game's race test driver at the wheel (race/autopilot.mjs, drift and NOS): the unattended drive. */
  const stepRaceDriver = (options) => (loopPad = loopPad && PAD_AT_REST, waterTick() ? frame() : (padDriving = false, advance({ throttle: 0 }, () => (race ? race.testDriver(car, options) : assistInput({ gas: 1 })))));

  // (main.js vehicleSurface, which the drawn cab stands on: drivingPose sets a car at rest to the ground's grade and lays
  // each wheel on the road where it bends or twists under the car; vehiclePose stands it level on a deck. The bakery's
  // draw lift (Pier 45) is off this drive: the exporter checks that no road of the slice reaches it.)
  const drawSurface = harness ? null : Object.freeze({
    deckAt: wheelDeck,
    apron: (x, z) => (forecourt && forecourt.height(x, z) == null ? forecourt.tireHeight(x, z) : null),
    ground: (x, z) => ground(x, z),
    plane: (c) => sampleGround(world, c.x, c.z, c.heading, c.y),
  });
  /**
   * The chassis and body matrices placeVehicle leaves on a car's drawing (three's Object3D updateMatrix, column-major),
   * from its pose: the chassis at (x, y, z) turned 'YXZ' by (pitch, -heading, -roll), the body over it at the springs'
   * offset, turned 'XYZ' by their (pitch, 0, roll). As { matrix: { elements } }, the way above-road.mjs reads them.
   */
  function placedMatrices(c, p, s) {
    const chassis = new Array(16).fill(0), body = new Array(16).fill(0);
    {
      const a = Math.cos(p.pitch), b = Math.sin(p.pitch), cy = Math.cos(-c.heading), d = Math.sin(-c.heading), e = Math.cos(-p.roll), f = Math.sin(-p.roll);
      const ce = cy * e, cf = cy * f, de = d * e, df = d * f;
      chassis[0] = ce + df * b; chassis[4] = de * b - cf; chassis[8] = a * d;
      chassis[1] = a * f; chassis[5] = a * e; chassis[9] = -b;
      chassis[2] = cf * b - de; chassis[6] = df + ce * b; chassis[10] = a * cy;
      chassis[12] = c.x; chassis[13] = p.y; chassis[14] = c.z; chassis[15] = 1;
    }
    {
      const a = Math.cos(s.pitch ?? 0), b = Math.sin(s.pitch ?? 0), e = Math.cos(s.roll ?? 0), f = Math.sin(s.roll ?? 0);
      body[0] = e; body[4] = -f; body[8] = 0;
      body[1] = a * f; body[5] = a * e; body[9] = -b;
      body[2] = b * f; body[6] = b * e; body[10] = a;
      body[13] = s.offset ?? 0; body[15] = 1;
    }
    return [{ matrix: { elements: chassis } }, { matrix: { elements: body } }];
  }
  /** The car and springs between the last two ticks, alpha 0..1, through the game's body filter (render frame `dt`). */
  function renderPose(alpha = 1, dt = DT) {
    const a = clamp(finite(alpha, 1), 0, 1);
    const p = drivingPose(previousCar, car, previousSuspension, suspension, a, drawSurface);
    const body = bodyFilter.apply(p.car, p.suspension, clamp(finite(dt, DT), 0, 0.1));
    return { car: p.car, suspension: body };
  }

  /** renderPose as the cab is drawn (vehicle.js update: placeVehicle with the crossing drop), in POSE_FIELDS order. */
  function renderPacked(alpha = 1, dt = DT) {
    const { car: c, suspension: springs } = renderPose(alpha, dt);
    const lift = 0.205 - 0.172 * crossingBlend(c.x, c.z);
    const p = vehiclePose(c, springs, drawSurface, lift);
    const s = p.springs ?? springs;
    // (vehicle-ground.mjs placeVehicle's last word, raise: never deeper in the road than a tyre gives, above-road.mjs sunkIn)
    if (drawSurface && s && !s.turn && drawSurface.deckAt(c.x, c.z) == null) p.y += sunkIn(...placedMatrices(c, p, s), s, drawSurface.ground, p.y - c.y);
    return [c.x, p.y, c.z, c.heading, p.pitch, p.roll, s.offset ?? 0, s.pitch ?? 0, s.roll ?? 0,
      c.steer ?? 0, c.speed ?? 0, c.grounded === false ? 0 : 1,
      s.wheels?.[0] ?? 0, s.wheels?.[1] ?? 0, s.wheels?.[2] ?? 0, s.wheels?.[3] ?? 0, s.tumble ? 1 : 0].map((v) => finite(v));
  }

  /**
   * The rivals between their last two ticks as the game draws them (race/field-game.js: placeVehicle on
   * the street's draw lift): POSE_FIELDS for each, one after another in the order of raceInfo().rivals.
   */
  function rivalsPacked(alpha = 1) {
    const out = [];
    if (!race) return out;
    const a = clamp(finite(alpha, 1), 0, 1);
    for (let i = 0; i < race.rivals.length; i++) {
      const { car: c, springs } = race.rivalPose(i, a);
      const p = vehiclePose(c, springs, null, fleetDrawLift(c.x, c.z));
      const s = p.springs ?? springs;
      out.push(c.x, p.y, c.z, c.heading, p.pitch, p.roll, s.offset ?? 0, s.pitch ?? 0, s.roll ?? 0,
        c.steer ?? 0, c.speed ?? 0, c.grounded === false ? 0 : 1,
        s.wheels?.[0] ?? 0, s.wheels?.[1] ?? 0, s.wheels?.[2] ?? 0, s.wheels?.[3] ?? 0, s.tumble ? 1 : 0);
    }
    return out.map((v) => finite(v));
  }

  /**
   * The traffic's cars in the order of traffic.mjs's list, each with its family and paint as the
   * game's view gives them (traffic-view.js buildCar: `v.paint ??= STREET_COLORS[i % STREET_COLORS.length]`),
   * and the view's numbers; null without traffic.
   */
  function trafficInfo() {
    if (!traffic) return null;
    return {
      view: { drawM: TRAFFIC_VIEW.drawM, edges: [...TRAFFIC_VIEW.edges], hysteresis: [...TRAFFIC_VIEW.hysteresis] },
      // (the stop lamps: the lit lens's colour and its glow at full brake, the game's FLEET_EMISSIVE.brake)
      lamps: { tail: TRAFFIC_LAMPS.tail, full: FLEET_EMISSIVE.brake },
      cars: traffic.vehicles.map((v, i) => ({ id: v.id, model: v.model.id, paint: v.paint ?? STREET_COLORS[i % STREET_COLORS.length], wheelRadius: v.model.wheelRadiusM })),
    };
  }
  // The stop lamps of the cars in sight, a tick at a time as the game's view steps them a frame at
  // a time (the filament's curve is the same sampled either way): lit while the car brakes
  // (traffic.mjs `v.braking`) or stands (conditions.mjs HOLD_SPEED), through the filament's rise
  // and fall. A car out of sight keeps its levels, as the game's hidden car does.
  const lampWeather = weatherLamps(DRIVE_WEATHER);
  let lamps = [];
  const standLamps = () => { lamps = traffic ? traffic.vehicles.map(() => ({ tail: lampWeather.tail, brake: 0 })) : []; };
  function stepLamps() {
    if (!traffic) return;
    traffic.vehicles.forEach((v, i) => {
      const c = v.state;
      if (!(Math.hypot(car.x - c.x, car.z - c.z) < TRAFFIC_VIEW.drawM) || v.taken) return;
      const target = fleetTargets({ speed: c.speed, braking: v.braking, weather: lampWeather }), level = lamps[i];
      level.tail = filament(level.tail, target.tail, DT);
      level.brake = filament(level.brake, target.brake, DT);
    });
  }
  // The race's cars' lamps, a tick at a time as the game's views step them a frame at a time, after
  // the field and the race have stepped (race/index.js frame, after step): each lamp's level as
  // taxi-lighting/index.js keeps it, from the weather's tail level and dark. Every rival is stepped
  // (the app lights only a car whose model has lenses that light); the game updates a field car's
  // view only while it is drawn, within 420 m of the camera, where a car is not seen.
  let rivalLamps = [];
  function stepRivalLamps() {
    if (!race) return;
    const racing = race.state.phase === 'racing';
    race.rivals.forEach((it, i) => {
      const level = rivalLamps[i] ??= { tail: lampWeather.tail, brake: 0, reverse: 0, now: 0 };
      const target = cabTargets({ speed: it.d.car.speed, brake: !racing || (it.d.lastBrake ?? 0) > RIVAL_LAMPS.lastBrake, weather: lampWeather });
      level.now = target.brake;
      for (const k of ['tail', 'brake', 'reverse']) level[k] = filament(level[k], target[k], DT);
    });
  }
  /** RIVAL_LAMP_FIELDS for each rival after the last tick, in the order of raceInfo().rivals (dark before its first tick). */
  function rivalLampsPacked() {
    if (!race) return [];
    return race.rivals.flatMap((_, i) => { const l = rivalLamps[i]; return l ? [l.now, l.brake, l.reverse] : [0, 0, 0]; }).map((v) => finite(v));
  }

  // The streetcars' service (service.mjs) as index.js runs it: its state, the bodies the cab met
  // this tick (nearby), and a race's hold on the track (setHold; race/index.js holds the rails from
  // the grid to the race's end with rail-hold.mjs railHoldFor(course), here for as long as the race runs).
  let rail = rails ? railsAtStart(rails) : null, railBodies = {}, railHeld = null;
  /**
   * How far from the block's middle a streetcar can meet anything: a car looks for what is in its
   * way (service.mjs obstruction) only where it will sweep the front slice of its body along its
   * own leg (physics.mjs clearAhead: a slice 2.5 m long and the car wide, 0.15 m of margin), so
   * never past the farthest point of the legs' paths and that slice's half diagonal. A vehicle
   * meets it when its box, where it is now or where it will be within the look ahead
   * (SERVICE.lookahead), reaches that far: past it, the vehicle changes nothing and is left out.
   */
  const railReach = rails ? (() => {
    const middle = rails.frameWorld((RAIL_LAYOUT.south + RAIL_LAYOUT.north) / 2, (RAIL_LAYOUT.nb + RAIL_LAYOUT.sb) / 2);
    let far = 0;
    for (const leg of Object.values(rails.legs)) for (let i = 0; i < leg.path.x.length; i++) far = Math.max(far, Math.hypot(leg.path.x[i] - middle.x, leg.path.z[i] - middle.z));
    return { x: middle.x, z: middle.z, m: far + Math.hypot(1.25, RAIL_SPEC.car.width / 2) + 0.15 + 0.5, lookS: Math.max(...RAIL_SERVICE.lookahead) };
  })() : null;
  /**
   * index.js nearby: each car within reach of the point as its ImpactBody's circles, and the poles
   * and bumpers. The cab's own call keeps the bodies for the next update, as service.mjs asks
   * ("contacts are answered with the same body the cab saw"); a rival's is only looked at. (The
   * game's nearby keeps the last caller's: its race steps before the cab looks, so the cab's stand,
   * but a cab's shove of a parked or moving car in the same tick asks again for the people near it.)
   */
  function railsNear(point, keep = false) {
    if (!rail) return [];
    const near = nearbyBodies(rails, rail, point);
    if (keep) railBodies = near.bodies;
    return near.circles;
  }
  // The F line's riders (waterfront/streetcar/riders, main.js `transit`): people who come to the
  // platforms, wait, board, ride and get off, the game's own model over the same track
  // (index.mjs createStreetcarRiders, given main.js's ground and the route kerbs' stone top:
  // `createStreetcarRiders(streetcars,{ground,stripTop:curbTop})`). They walk with the pavements'
  // people, so only while the drive has its crowd: with empty pavements the platforms are empty
  // too. Those on foot are the crowd's guests (main.js `guests`), heard and drawn as the view
  // draws guests. The viewer the game gives them (where a rider may appear or vanish unseen) is its
  // camera; here it is the cab, as index.mjs takes it without one: a headset looks every way.
  const transit = rails ? createStreetcarRiders({ alignment: rails, get state() { return rail; } }, { ground, stripTop: railStoneTop(curbs.segments) }) : null;
  // (main.js `const keepRiders = createStandIns();`, promenade/tumble.mjs: each rider kept as one person the cab can
  // knock over, who goes on falling while the riders' list moves on, `transitPeople = keepRiders(transit.people())`)
  const keepRiders = createStandIns();
  let transitPeople = NO_ONE;
  // Those inside the cars and in their doorways (main.js `streetcars.passengers(transitPeople,
  // camera)`: cabin/index.js passengers, its aboard.mjs `update(people, cars, poses, dt)`). The game
  // moves them a drawn frame at a time by the frame's time; here a tick at a time by the tick's, as
  // the game at 60 frames a second. Where the viewer is only decides which are drawn (the app's).
  const inside = transit ? createAboard() : null;
  let insideBodies = [];
  function stepTransit() {
    if (!transit || !crowd) { transitPeople = NO_ONE; insideBodies = []; return; }
    transit.step(car);
    transitPeople = keepRiders(transit.people());
    insideBodies = inside.update(transitPeople, rail.cars, rail.cars.map((c) => railCarPose(rails, c)), DT);
  }

  /**
   * index.js update, after the traffic (main.js step): the cab's contacts this tick, the cab and the
   * moving traffic as vehicleBox boxes (main.js railVehicles: traffic.vehicles; no stray or parked
   * taxi here; the race's cars are not among them in the game either), the race's hold.
   */
  function stepRails(contacts) {
    if (!rail) return;
    const vehicles = [vehicleBox(RAIL_CAB_KEY, car)];
    // (the traffic across the city, less the cars too far from the block for any streetcar to
    // meet this tick, which change nothing: railReach)
    for (const v of traffic?.vehicles ?? []) {
      if (!v?.state) continue;
      const box = vehicleBox(v.id, v.state, v.model?.dimensions);
      if (Math.hypot(box.x - railReach.x, box.z - railReach.z) <= railReach.m + Math.hypot(box.hl, box.hw) + railReach.lookS * Math.hypot(box.vx, box.vz)) vehicles.push(box);
    }
    rail = stepStreetcars(rails, rail, { contacts, bodies: railBodies, vehicles, driven: null, held: race ? railHeld : null });
    railBodies = {};
  }
  /**
   * The cable cars' tick (main.js step, after the streetcars'): `cableVehicles`, each moving
   * traffic car (railVehicles: `v.state && !v.taken && v.active !== false`; no stray or parked taxi
   * here) as two circles along it, then the cab; `people`, the guests the last tick left (main.js
   * `guests` before it is made again this tick: at first the kite fliers, main.js `guests =
   * trailLife.fliers`); the signals at the tick the game has counted; a race's hold, as the
   * streetcars'. Then index.js view, the game's once a drawn frame, here once a tick from the cab.
   * Then the Wharf loop's streetcars, with the same vehicles and people (main.js `wharfCars.update({
   * dt: DT, vehicles: cableVehicles, people: ... guests })`) and the same hold.
   */
  let cableGuests = null;
  function stepCable() {
    if (!cable && !wharfCars) return;
    const vehicles = [];
    const addVehicle = (st, hl = 2.3, hw = 0.95) => {
      const sx = Math.sin(st.heading), cz = -Math.cos(st.heading);
      vehicles.push({ x: st.x + sx * hl * 0.55, z: st.z + cz * hl * 0.55, r: hw }, { x: st.x - sx * hl * 0.55, z: st.z - cz * hl * 0.55, r: hw });
    };
    for (const v of traffic?.vehicles ?? []) if (v.state && !v.taken && v.active !== false) addVehicle(v.state, v.model?.dimensions?.halfLength, v.model?.dimensions?.halfWidth);
    addVehicle(car, CAR.halfLength, CAR.halfWidth);
    const people = cableGuests ?? (trailLife ? trailLife.fliers : NO_ONE);
    if (cable) {
      cable.setHold(race ? railHeld : null);
      cable.update({ dt: DT, vehicles, people, tick: tick + 1 });
      cable.view(car, DT);
    }
    if (wharfCars) {
      wharfCars.setHold(race ? railHeld : null);
      wharfCars.update({ dt: DT, vehicles, people });
    }
  }
  /**
   * Nobody walks through anybody, nor through a car (main.js step, after the crowd's, since CORE_VERSION 87): the game's
   * own last pass, promenade/personal-space.mjs keepApart, over the people and the cars main.js hands it round the cab
   * (`walking.player ?? car`: no one is on foot here):
   * `partGroups = [crossings?.people, lagoonVisitors, shopVisitors, residents, promenade?.state.others];`
   * `keepApart(peopleToPart(walking.player ?? car, partGroups), { cars: carsToPart(walking.player ?? car), blocked: (x, z) =>
   * circleBlocked(world, x, z, .2), floor: promenade ? (x, z, p) => promenade.state.surface(x, z, p.base) : null, shift:
   * partShift, kept: partKept });`. The crowd's walkers are moved along their lanes by the crowd's nudge (the people
   * record's state carries crowd.mjs's, core/people.mjs crowdNudge), the others where they stand. The lagoon walk's walkers
   * and West Bluff's shop visitor come as the places hand them (`places.visitors()`: the walkers, then the visitor). No
   * robot takes anyone here (main.js notRobot: the uprising is not carried).
   */
  function partPeople() {
    const groups = [crossings ? crossings.people : null, places?.visitors?.() ?? null, residents, crowd ? crowd.others : null];
    if (keepPeopleApart) keepApart(peopleToPart(car, groups), { cars: carsToPart(car), blocked: (x, z) => circleBlocked(world, x, z, .2), floor: crowd ? (x, z, p) => crowd.surface(x, z, p.base) : null, shift: partShift, kept: partKept });
  }
  const isCrowd = (p) => { const walkers = crowd?.people; if (!walkers) return false; if (crowdOf !== walkers || crowdWalkers.size !== walkers.length) { crowdWalkers = new Set(walkers); crowdOf = walkers; } return crowdWalkers.has(p); };
  /** main.js partShift: a push to one of the crowd's walkers goes into its spot on its lane (crowd.mjs nudge). */
  const partShift = (p, dx, dz) => Boolean(crowd?.nudge && isCrowd(p) && crowd.nudge(p, dx, dz));
  /** main.js partKept: who keeps a move to the next tick, the crowd's walkers off a crossing and out of a dodge. */
  const partKept = (p) => Boolean(isCrowd(p) && !p.dodge && p.mode !== 'cross' && Number.isFinite(p.s) && Number.isFinite(p.u));
  /** main.js peopleToPart: the crowd, then each group, within 80 m of `at` each way. */
  function peopleToPart(at, groups) {
    const near = (p) => Math.abs(p.x - at.x) < 80 && Math.abs(p.z - at.z) < 80;
    const out = (crowd ? crowd.people : NO_ONE).filter(near);
    for (const group of groups) if (group) for (const p of group) if (near(p)) out.push(p);
    return out;
  }
  /**
   * main.js carsToPart: the moving traffic and the parked fleet as boxes within 90 m of `at`, the streetcars as the boxes of
   * their poses, the race's cars near the cab as their bodies' boxes; then at each person the kerb cars' plain circles
   * (`city.streetLife.nearby({ x, z }, { fixed: true })`, the slice's own kerb cars where no whole city brings the game's
   * street life), the cable cars' and the Wharf loop's cars' circles. The cab is one only while it stands parked with its
   * driver on foot (`taxiPark?.car ?? (walking.player && ...)`), which a drive never is.
   */
  function carsToPart(at) {
    const boxes = [];
    const add = (v) => {
      const c = v.state, d = v.model?.dimensions;
      if (!c || !d || Math.abs(c.x - at.x) > 90 || Math.abs(c.z - at.z) > 90) return;
      boxes.push({ x: c.x, z: c.z, heading: c.heading, hl: d.halfLength, hw: d.halfWidth, y: c.y });
    };
    for (const v of traffic?.vehicles ?? NO_ONE) if (!v.taken && !v.gone && v.active !== false) add(v);
    for (const v of fleet?.cars ?? NO_ONE) if (!v.taken) add(v);
    // (index.js: `pose(id)` is `{ ...carPose(alignment, c), ... }`, `halfWidth: HW` (SPEC.car.width / 2), `halfLength: SPEC.car.length / 2`)
    for (const c of rail?.cars ?? NO_ONE) { const p = railCarPose(rails, c); if (p && Math.abs(p.x - at.x) < 90 && Math.abs(p.z - at.z) < 90) boxes.push({ x: p.x, z: p.z, heading: p.heading, hl: RAIL_SPEC.car.length / 2, hw: RAIL_SPEC.car.width / 2, y: p.y }); }
    for (const { body: b } of race?.bodies?.(at) ?? NO_ONE) if (b?.box) boxes.push({ x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, y: b.y });
    const reach = Math.max(4, RAIL_SPEC.car.length / 2 + 1);
    return (x, z) => {
      const out = boxes.filter((b) => Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach);
      for (const c of kerbCircles({ x, z })) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);
      // (the cable cars and the Wharf's streetcars as their bodies' circles; not the poles and bumpers beside them)
      if (cable) for (const c of cable.nearby({ x, z })) if (Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push(c);
      if (wharfCars) for (const c of wharfCars.nearby({ x, z })) if (c.body && Math.hypot(c.x - x, c.z - z) < c.r + 1) out.push({ x: c.x, z: c.z, r: c.r, y: c.body.y });
      return out;
    };
  }
  /**
   * WHARF_CAR_FIELDS for each of the Wharf loop's two streetcars after the last tick
   * (core/wharf-streetcars.mjs packed), or none without them.
   */
  function wharfStreetcarsPacked() {
    return wharfCars ? wharfCars.packed().map((v) => finite(v)) : [];
  }
  /**
   * The Wharf loop's streetcars as the app sets them up, or null without them: the cars' ids, the
   * loop's box and the reaches the cars are built and drawn within (index.js view), the doors'
   * swing, the fields of wharfStreetcarsPacked, the sign they show (streetcar.fcm's `sign-wharf`)
   * and the stops (core/wharf-streetcars.mjs info).
   */
  function wharfStreetcarInfo() {
    return wharfCars ? wharfCars.info() : null;
  }
  /**
   * CABLE_CAR_FIELDS for each of the six cable cars after the last tick (core/cable-cars.mjs
   * packed), or none without the line.
   */
  function cableCarsPacked() {
    return cable ? cable.packed().map((v) => finite(v)) : [];
  }
  /**
   * The tables' decks and the crews after the last tick (core/cable-cars.mjs crew): each table's
   * deck heading in CABLE_CAR_TABLES' order, then CABLE_CREW_FIELDS for each crew member pushing a
   * car round or idle at a table; none without the line.
   */
  function cableCarCrew() {
    return cable ? cable.crew().map((v) => finite(v)) : [];
  }
  /**
   * The cable cars' sounds since the last call (core/cable-cars.mjs events, as main.js hands
   * index.js's `events()` to cable-car/audio.js once a frame): a 'cable' event for each bell rung
   * (`kind` 'bell', `count` strikes) and each crossing a car's wheels clatter over (`kind` 'clack',
   * `speed` the car's m/s), at the car (x, y, z); `id` the car. Who hears them, and how loud, is the
   * app's: it is the listener (audio-rules.mjs earshotGain); none without the line.
   */
  function cableCarSounds() {
    if (!cable) return [];
    return cable.events().map((e) => ({
      type: 'cable', kind: e.kind, id: String(e.id), x: finite(e.x), y: finite(e.y), z: finite(e.z),
      ...(e.kind === 'bell' ? { count: e.count ?? 2 } : { speed: finite(e.v ?? 0) }),
    }));
  }
  /**
   * The cable car line as the app sets it up, or null without it: the cars' ids, the tables' ids
   * and where each table's deck is turned now (index.js draw: the heading of the car last turned on
   * it, its departure heading at first), the view's distances and the slot it measures the line's
   * from (index.js trackDistance: every sixth point of the path), the fields of cableCarsPacked,
   * each car's riders in its frame (index.js riderLayout, tinted as draw tints them), the waiting
   * lines, and the fields of cableCarCrew.
   */
  function cableCarInfo() {
    if (!cable) return null;
    const P = cable.route.path, track = [];
    for (let i = 0; i < P.count; i += 6) track.push(P.xs[i], P.zs[i]);
    return {
      source: 'waterfront/cable-car', cars: cable.state.cars.map((c) => c.id), tables: CABLE_CAR_TABLES.map((id, i) => {
        const t = cable.route.tables.find((k) => k.id === id);
        return { id, name: t.name, x: t.x, y: t.y, z: t.z, heading: cable.tableHeadings()[i] };
      }),
      view: { nearM: CABLE_CARS.nearM, peopleM: CABLE_CARS.peopleM, viewM: CABLE_CARS.viewM, track }, fields: CABLE_CAR_FIELDS,
      people: { kinds: CABLE_PEOPLE.kinds, clothes: CABLE_PEOPLE.clothes, skin: CABLE_PEOPLE.skin, uniform: CABLE_PEOPLE.uniform },
      riders: { source: 'waterfront/cable-car/index.js riderLayout', fields: CABLE_RIDER_FIELDS, cars: cable.state.cars.map((c) => cableRiders(c.id)) },
      queues: { fields: CABLE_QUEUE_FIELDS, rows: cable.queues, lines: cableQueueLines(cable.queues) },
      crew: { fields: CABLE_CREW_FIELDS },
    };
  }
  /**
   * The F line's riders inside the cars and in their doorways after the last tick, as the game's
   * cabin places them (STREETCAR_RIDER_ROW, one rider after another, in aboard.mjs's order; none
   * with empty pavements). The cabin draws a car's riders while the car is within cabinM of the
   * viewer and those in a doorway while any car is, up to STREETCAR_RIDERS.cap a character and
   * pose: the app's to test, as it is the viewer.
   */
  function streetcarRidersPacked() {
    const out = [];
    for (const b of insideBodies) {
      out.push(b.car ?? -1, STREETCAR_RIDER_POSES.indexOf(b.pose), characterFor(b.id, STREETCAR_RIDERS.bodies), b.x, b.y, b.z, b.yaw);
    }
    return out.map((v) => finite(v));
  }
  function streetcarsPacked() {
    if (!rail) return [];
    return rail.cars.flatMap((c) => {
      const p = railCarPose(rails, c);
      return [p.x, p.y, p.z, p.heading, p.pitch, c.mode === 'dwell' ? c.door : 0, STREETCAR_LEGS.indexOf(c.leg)];
    }).map((v) => finite(v));
  }
  /**
   * The streetcars as the app sets them up, or null without the line: the cars' ids, each leg's
   * destination (the signs' words; the order of a packed `leg`), where the view shows them (the
   * block's middle and the range past it: index.js view) and the cabin's range, the doors' swing.
   */
  function streetcarInfo() {
    if (!rail) return null;
    const middle = rails.frameWorld((RAIL_LAYOUT.south + RAIL_LAYOUT.north) / 2, (RAIL_LAYOUT.nb + RAIL_LAYOUT.sb) / 2);
    return {
      source: 'waterfront/streetcar', cars: rail.cars.map((c) => c.id),
      legs: STREETCAR_LEGS.map((id) => ({ id, destination: rails.legs[id].destination })),
      view: { x: middle.x, z: middle.z, rangeM: (RAIL_LAYOUT.north - RAIL_LAYOUT.south) / 2 + STREETCARS.viewPastM, cabinM: STREETCARS.cabinM },
      doors: { swing: STREETCARS.doorSwing, inset: STREETCARS.doorInset },
      fields: STREETCAR_FIELDS,
      // (the riders inside, streetcarRidersPacked: drawn within cabinM, cap a body and pose, of the scene's rider bodies)
      riders: { source: 'waterfront/streetcar/cabin', row: STREETCAR_RIDER_ROW, poses: STREETCAR_RIDER_POSES, cap: STREETCAR_RIDERS.cap, bodies: STREETCAR_RIDERS.bodies },
    };
  }
  /** A car's stop lamp lens as the game lights it (fleet.js adopt update: `mat.emissiveIntensity = stopTail(...)`). */
  const lampGlow = (i) => stopTail(lamps[i].tail, lamps[i].brake, FLEET_EMISSIVE.tail, FLEET_EMISSIVE.brake);
  /**
   * The traffic in sight after the last tick, as the game draws it (traffic-view.js update: a car
   * within drawM of the player, placeVehicle on the ground with its rock, its tier by distance):
   * for each such car its place in trafficInfo().cars, its tier, its stop lamps' glow and its chassis
   * in POSE_FIELDS order (the wheels' steer and the speed that turns them; no springs), one car
   * after another.
   * Once a tick: a car's tier is kept from call to call, as the view keeps it from frame to frame.
   */
  const trafficTiers = [];
  function trafficPacked() {
    const out = [];
    if (!traffic) return out;
    traffic.vehicles.forEach((v, i) => {
      const c = v.state, distance = Math.hypot(car.x - c.x, car.z - c.z);
      if (!(distance < TRAFFIC_VIEW.drawM) || v.taken) return;
      trafficTiers[i] = fleetTier(distance, trafficTiers[i]);
      const p = parkedPose(v, c);
      out.push(i, trafficTiers[i], lampGlow(i), p.x, p.y, p.z, p.heading, p.pitch, p.roll, 0, 0, 0, c.steer ?? 0, c.speed ?? 0, 1, 0, 0, 0, 0, 0);
    });
    return out.map((n) => finite(n));
  }

  function frame() {
    const near = route.nearest(car.x, car.z);
    const counted = race ? race.progress : progress;
    const kerb = [0, 1, 2, 3].some((i) => (suspension.wheels?.[i] ?? 0) > CURB_HEIGHT * 0.5);
    const roadFeel = surface.sample(car, suspension, kerbContact);
    return {
      tick, x: car.x, y: car.y, z: car.z, heading: car.heading, pitch: car.pitch, roll: car.roll,
      speed: car.speed, lateral: car.lateral, yawRate: car.yawRate, steer: car.steer,
      grounded: car.grounded ? 1 : 0, hits: car.hits, impactSpeed: car.impactSpeed,
      bodyOffset: suspension.offset, bodyPitch: suspension.pitch, bodyRoll: suspension.roll,
      wheel0: suspension.wheels[0], wheel1: suspension.wheels[1], wheel2: suspension.wheels[2], wheel3: suspension.wheels[3],
      routeS: near.s, routeD: near.d, routeDist: near.dist, best: counted.best,
      // (the park ride's drive is done once its fare is no longer in hand: paid, given up or run out)
      // (an opening run left at its line with no ride: the taxi drives on, as the game's does)
      // (a course race on a drive with the list after it ends no drive: the game's goes on past its line, its card and list beside it)
      finished: (race ? race.crossed() && !(getaway && !race.openingRun()) : parkBooked ? !shift?.target() : leftRace ? false : progress.best >= def.finish) ? 1 : 0, wrongWay: wrongWay(counted) ? 1 : 0,
      offer: OFFERS[help.offer] ?? 0, rejoinIn: help.rejoinIn ?? -1, recoveries,
      toppled, hitSpeed, kerb: kerb ? 1 : 0, soft: roadFeel.soft, tumble: suspension.tumble ? 1 : 0,
      throttle: lastInput.throttle, steerInput: lastInput.steer,
      torque: engine?.torque ?? 0, humHz: hum.rootHz, humGain: hum.tone, tyreGain: hum.tyre,
      tyreCutoff: hum.tyreCutoff, toneCutoff: hum.toneCutoff,
      ...(race ? race.frame(car) : NO_RACE),
      scrapeGain: scrapeLoop?.gain ?? 0, scrapeRate: scrapeLoop?.rate ?? 1,
      ...(grind ? grind.frame : NO_GRIND),
      waiting: WAITS[guide?.waitingFor] ?? 0, greenIn: guide?.signalWait ?? 0,
      ...(shift ? shift.frame(car) : guestDoor ? { ...NO_SHIFT, door: guestDoor } : NO_SHIFT),
      riderLook: shift ? riderLook() : -1,
      ...waterFrame(),
      marks: trails ? trails.version() : 0,
      resetHint: RESET_REASONS[resetShown.reason] ?? 0, resetCountdown: resetShown.countdown ?? -1, resetTip: resetShown.tip ? 1 : 0,
      run: run ? run.state() : FARE_RUN_STATES.none,
      playground: playground ? playground.phase() : PLAYGROUND_PHASES.free, playgroundVersion: playground ? playground.version() : 0,
      garage: garage?.isOpen() ? 1 : 0, garageVersion: garage ? garage.version() : 0,
      soil: trails ? trails.soilVersion() : 0,
      flow: flow ? flow.cardState() : 0, flowVersion: flow ? flow.version() : 0,
      rank: career ? career.chip().rank : 0, careerVersion: career ? career.version() : 0, noteVersion: notes ? notes.version() : 0,
      requestVersion: requests ? requests.version() : 0,
      bigtipVersion: bigtip ? bigtip.version() : 0, loopsFront: loopsHud ? loopsHud.front(Boolean(notes?.card())) : 0,
      gigsVersion: gigs ? gigs.version() : 0,
    };
  }

  /** The water crash's part of the frame (water-crash.mjs info: its phase, whether the cab is hidden, its seconds). */
  function waterFrame() {
    const crash = waterCrash?.info();
    if (!crash?.event) return NO_WATER;
    return { water: crash.phase === 'burst' ? 1 : 2, cabHidden: crash.visible ? 0 : 1, waterAge: crash.age };
  }

  /** A frame as numbers in FRAME_FIELDS order (cheap to read from Swift). */
  function packed() {
    const f = frame();
    return FRAME_FIELDS.map((k) => finite(f[k]));
  }

  /** Events since the last call: the car's (hit, land, topple, recover, sound) and the race's (count, go, cell, boost, drift, lead, caption, finish, ...). */
  function takeEvents() {
    // (the garage's own since its last tick: a button pressed between ticks, a horn played, a purchase)
    if (garage) for (const e of garage.takeEvents()) events.push(e);
    const out = race ? [...events, ...race.takeEvents()] : shift ? [...events, ...shift.takeEvents()] : events;
    events = [];
    return out;
  }

  reset();
  return {
    /** The parked fleet (the game's parked.mjs record), for tests; null when the street has none. */
    fleet,
    info: () => ({
      coreVersion: CORE_VERSION, simVersion: SIM_VERSION, dt: DT, slice: slice.sliceId, sliceVersion: slice.sliceVersion,
      name: def.name, start: def.start, finish: def.finish, finishName: def.finishName, to: def.to,
      grace: RESPAWN.graceTicks, onRoute: COURSE.onRoute, maxSpeed: CAR.maxSpeed, source: slice.source,
      // (the race this slice can run: its course and who may be on the grid; startRace picks how many)
      race: slice.race ? { course: slice.race.course, name: slice.race.name, start: slice.race.start, finish: slice.race.finish, rewardCents: slice.race.rewardCents,
        field: slice.race.field, cells: slice.race.cells.length, cues: slice.race.cues } : null,
      // (the game's course list as the slice can race it: the opening course and the other courses,
      // each with its start; courseList orders them for where the cab is, in the game's words)
      courses: slice.race ? menuCourses.map((c) => ({ id: c.id, name: c.name, short: c.short ?? '', laps: c.laps ?? 1, length: c.length, level: c.level ?? 0, start: { x: c.startPose.x, z: c.startPose.z, heading: c.startPose.heading } })) : [],
      // (how many kerb-parked cars the street has: parkedInfo lists them)
      parked: fleet?.cars.length ?? 0,
      // (and how many neighbourhood kerb cars furnish() gave it: kerbInfo lists them)
      kerbCars: kerbHomes.length,
      // (of those, how many streets are planned round the cab, and how many cars a held clearway left out: kerb-tiles.mjs)
      kerbTiles: kerbTiles?.info() ?? null,
      // (the game's moving traffic: how many cars it has across the city, when it is made)
      traffic: traffic?.vehicles.length ?? 0,
      // (and how many people populate() put on the pavements)
      people: crowd?.people.length ?? 0,
      // (the F line's streetcars in the median: streetcarInfo describes them)
      streetcars: rail?.cars.length ?? 0,
      // (and the Wharf loop's: wharfStreetcarInfo describes them)
      wharfStreetcars: wharfCars?.state.cars.length ?? 0,
      // (the street furniture kit's things near the drive, and how many of them the cab can knock about)
      kit: kit?.items.length ?? 0, kitKnockable: kit?.knockable.size ?? 0,
      // (the Marina harbour's grade: its walkways' sites and its railing's circles)
      harborSites: harbor?.model.sites.length ?? 0,
    }),
    world, route, curbs, surface, tireHeight, ground,
    /** The drive's ways, each { id, route, from, to }: the course, and the park ride's on from its line where the slice carries it. */
    ways,
    /**
     * The game's stream of side-street kerbs (neighborhood-curbs.mjs), or null; the kerbs on the
     * pavement, the route's and those (pavement); and what main.js's curbs.contact gives the tyres,
     * those with the decks and platforms over them (kerbContact).
     */
    sideCurbs: sides, pavement, kerbContact,
    /** The Ferry Building forecourt (forecourt.mjs createForecourt), and the south waterfront's deck height (core/decks.mjs), or null. */
    forecourt, southDeck,
    /** The water's edge (main.js deckAt and levelAt): the deck over a point, or null; the water's level there, or null. */
    deckAt, levelAt,
    /** The public art beside the course (core/public-art.mjs createSliceArt: ids, nearby, update, packed), or null. */
    publicArt: art,
    /** The south waterfront's circles (core/south-contacts.mjs createSouthContacts), or null; the market's tents the tables stand at. */
    southContacts: south, placeContacts: places, presidio, stunts, stallTents: () => tents,
    /** The market stalls' parts the knocks take, by key (ferry-stalls.js stallSource's items and the tables' trays): none without the people. */
    stallItems: () => stallItems.map(({ key, kind, x, y, z, yaw }) => ({ key, kind, x, y, z, yaw })),
    /** The bike-share stations' things the knocks are offered now (each placed station whose close-up model has come), row then bikes, with each one's own turn where it stands (`rest`). */
    bikeItems: () => (bikeShare ? bikeShare.items().map(({ key, kind, x, y, z, yaw }) => ({ key, kind, x, y, z, yaw, rest: bikeShare.rest(key) })) : []),
    /** The game's street furniture kit near the drive (core/street-kit.mjs createStreetKit: items, knockable, nearby, near), or null. */
    streetKit: kit,
    /** The Marina run club (core/run-club.mjs createRunClub: step, nearby, people, items, visible, packed), or null. */
    runClub,
    /** The visitors on Marina Green (core/green-visitors.mjs createGreenVisitors), or null. */
    greenVisitors,
    /** Jefferson Street's props (core/jefferson.mjs createJefferson: stands, obstacles, nearby, loosen), or null. */
    jefferson,
    /** The Marina harbour's grade (core/harbor.mjs createHarbor: model, contact, nearby), or null. */
    harbor,
    reset: () => reset(), furnish, populate, cheer, fansInfo, fansPacked, fanBodiesPacked, crowdBodiesPacked, peopleInfo, peoplePacked, nearPeople, nearPacked, nearFallsPacked, nearTotesPacked, nearGesturesPacked, nearGreenPacked, boardingRecord, boardingPacked, boardingWalker, boardingWalkerPose, boardingHanded, animalsPacked, boatsPacked, airTaxisPacked, publicArtPacked, parkLifeInfo, parkLifePacked, parkPropsPacked, parkBodyPropsPacked, kitesInfo, kitesPacked, trailRiders, trailPacked, trailFallsPacked, trailInfo, trailKitesPacked, useStreetMap, mapView, mapSheet, mapSheetOps, parkedInfo, kerbInfo, startRace, startShift, recover, step, stepDigital, stepPad, stepAssist, stepRaceDriver, assistInput, renderPose, renderPacked, rivalsPacked, rivalLampsPacked, frame, packed, takeEvents,
    /**
     * The tyres' marks (core/tyre-marks.mjs): the ring's size, the packed layout and the stripe's
     * edge as the game paints it (segments 0 with no marks: the headless harness, or `tyreMarks: false`).
     */
    tyreMarksInfo: () => ({ segments: trails?.segments ?? 0, head: MARK_HEAD, row: MARK_ROW, width: MARK_WIDTH, imprint: MARK_IMPRINT,
      source: 'waterfront/tire-trails.js' }),
    /** The marks changed since the last call (tyre-marks.mjs packed: MARK_HEAD, then MARK_WIDTH numbers a quad). */
    tyreMarksPacked: () => (trails ? trails.packed() : new Float64Array(MARK_HEAD.length)),
    /** For the tests: the game's view itself (its geometry's attributes, draw range, shown, info()). */
    tyreMarksView: () => trails?.view() ?? null,
    /**
     * The soil the tyres lift (core/tyre-marks.mjs, the game's soil-view.js): its three shapes and
     * finishes, its palette's rows and turf colour, the packed layout (null with no marks).
     */
    tyreSoilInfo: () => trails?.soilInfo() ?? null,
    /** The soil as the view draws it now (tyre-marks.mjs soilPacked: SOIL_HEAD, then SOIL_ROW numbers a bit). */
    tyreSoilPacked: () => (trails ? trails.soilPacked() : new Float64Array(SOIL_HEAD.length)),
    /** For the tests: the view's soil meshes and the farthest a drawn colour has been from its row's fade. */
    tyreSoilView: () => trails?.soilView() ?? null,
    /**
     * The race's own effects (core/race-fx.mjs): the packed layout (FX_HEAD, then SMOKE_ROW a puff,
     * SKID_ROW a mark laid since the last read, SPARK_ROW a spark, FLAME_ROW the player's flames and
     * Dax's); `on` false with no race or with `raceFx: false`.
     */
    raceFxInfo: () => ({ on: Boolean(raceFx), head: FX_HEAD, smokeRow: SMOKE_ROW, skidRow: SKID_ROW, sparkRow: SPARK_ROW, flameRow: FLAME_ROW, ...(raceFx ? raceFx.info() : {}),
      source: 'waterfront/race/fx.js' }),
    /** The race's effects now (race-fx.mjs packed; reading takes the marks laid since the last read). An empty head with no race. */
    raceFxPacked: () => (raceFx ? raceFx.packed() : new Float64Array(FX_HEAD.length + 2 * FLAME_ROW.length)),
    /** For the tests: the effects' own state (race-fx.mjs: the smoke sim, the skids, the sparks). */
    raceFx: () => raceFx,
    /**
     * Bay FM's host for one display frame (core/bay-fm.mjs: the game's own radio host, city guide and
     * voice budget on a stand-in audio graph), with the cab where it is now and the race's start
     * held back as main.js holds it (`if (mode !== 'intro' && !race.launching()) radio?.update(...)`).
     * `input`: bay-fm.mjs frame's { dt, running, on, music, host }. `clips`: the recordings the app
     * has and their lengths ({ [host]: { [line id]: seconds } }), handed once; the host is made at
     * the first frame, reading the general lines' place in their rotation from what the device kept.
     * Returns what the host asked of the audio since the last frame.
     */
    bayFm(input = {}, clips = null) {
      bayFm ??= createBayFm({ seconds: clips ?? {}, store: hintStore, host: input.host, weather: DRIVE_WEATHER });
      return bayFm.frame({ ...input, car: car ? { x: car.x, z: car.z } : null, launching: Boolean(race?.launching()) });
    },
    /** The line on air and its caption in the game's words (null: none), and the host's status; null before the first frame. */
    bayFmInfo: () => (bayFm ? { line: bayFm.line, caption: bayFm.caption(), status: bayFm.status() } : null),
    /**
     * The cab's own sound for one display frame, after bayFm(): main.js's `carSound?.duck(line ||
     * radio.onAir())` (Bay FM's host on air; the headset speaks no other line) and `carSound?.frame(silent
     * ? null : engine, tireSound, car.grounded, wheelSpray)`, the game's car-sound.mjs on its stand-in
     * graph, the clock on `dt` (s). `silent`: the drive paused or held (main.js's `racePaused`). Returns
     * what it asks of the bank's loops (CAR_LOOPS: { level, levelTau, rate, rateTau, take } each) and of
     * the chain they play through ({ drive, driveTau, bus, busTau }), core/car-voice.mjs.
     */
    carVoice(dt = 0, silent = false) {
      carVoice ??= createCarVoice({ radioAudible: () => Boolean(bayFm?.audible()) });
      const heard = { tire: tireSound, grounded: car.grounded, spray: wheelSpray, duck: Boolean(bayFm?.onAir()) };
      carVoice.frame(dt, silent ? null : engine, heard);
      // (for the tests: what the game's car sound was handed this frame)
      options.carSoundTap?.({ state: silent ? null : engine, ...heard });
      return { loops: carVoice.loops(), chain: carVoice.chain() };
    },
    /**
     * The NOS's own sound for one display frame: main.js's `nosSound?.frame(silent ? null : race.nos())`,
     * the game's nos-sound.mjs on its stand-in graph, the clock on `dt` (s); its bang dips Bay FM's music
     * as main.js's `onBang: (size) => radio.dip(.55 * size)` does. `silent` as carVoice's. Returns what it
     * has made (core/nos-voice.mjs NOS_VOICE: counts of bangs, surges, clicks, purges and jets, whether
     * the jet burns and the last one's delay after its frame).
     */
    nosVoice(dt = 0, silent = false) {
      nosSound ??= createNosVoice({ onBang: (size) => bayFm?.dip(.55 * size) });
      const state = silent ? null : nosNow();
      nosSound.frame(dt, state);
      // (for the tests: what the game's NOS sound was handed this frame)
      options.nosSoundTap?.({ state });
      return nosSound.voice();
    },
    /**
     * What the device remembers between drives ({ [key]: text }, as the game's localStorage): the
     * reset prompt's record (how many prompts have carried the tip) is read from it; a 'store'
     * event carries each change. Races and shifts are handed it as they start.
     */
    /**
     * The game's course list for the cab where it stands (race/field-game.js createCourseMenu, open at
     * the car: nearest start first): [{ id, name, km, laps, dist, line, where }], its title COURSE_MENU.title.
     */
    // (with the device's race records, records.mjs: each course's best time and place, and the ladder's levels won)
    courseList: () => courseMenu(menuCourses, car.x, car.z, createRaceRecords(hintStore)),
    keep(kept = {}) {
      adoptKept(kept);
      resetHint = { ...resetHint, saved: readResetHint(hintStore) };
      playground?.restore(hintStore);
    },
    /**
     * The reset prompt showing now in the game's words (reset-hint.mjs resetHintText: { title, detail,
     * tip }) for each control it names, a keyboard, a touch screen (the panel) and a controller, and
     * whether it carries the tip; null while none shows.
     */
    resetHintWords() {
      const { reason, countdown, tip, racing } = resetShown;
      if (!reason) return null;
      const say = (device) => resetHintText(reason, { device, racing, countdown });
      return { reason, keys: say('keys'), touch: say('touch'), pad: say('pad'), tip };
    },
    /** The running race: its course, grid, rivals and cells (race-session.mjs info), or null in a free drive. */
    raceInfo: () => (race ? race.info() : null),
    /** The race HUD's lines as the game words them (race-session.mjs text), or null in a free drive. */
    raceText: () => (race ? race.text(car) : null),
    /**
     * Once per drawn frame, before its ticks: the game's race pause (race-session.mjs pauseFrame).
     * Returns { paused, digit }; a free drive is never held by it.
     */
    racePause: (stop, dt) => (race ? race.pauseFrame(stop, dt) : { paused: false, digit: null }),
    /**
     * What the assisted drive stands for now, as the game's guided cab names it (main.js waitingFor:
     * 'signal', 'stop', 'traffic' or, for people crossing, 'crosswalk'; null when it is not waiting),
     * for a signal the seconds to its green (the game's "Green in N s"), and its passing
     * (tour-traffic.mjs info). Null without traffic.
     */
    waiting: () => (guide ? { kind: guide.waitingFor, greenIn: guide.signalWait, passing: guide.passing.info() } : null),
    trafficInfo, trafficPacked, streetcarInfo, streetcarsPacked, streetcarRidersPacked, wharfStreetcarInfo, wharfStreetcarsPacked, cableCarInfo, cableCarsPacked, cableCarCrew, cableCarSounds,
    /** The streetcars' service state (service.mjs) and their track (alignment.mjs), for tests; null without the line. */
    /** The game's knockables as the drive runs them (knockables/knocks.mjs: pose(key), knocked(key), info()), for the tests. */
    get knocks() { return knocks; },
    get streetcars() { return rail; },
    /** The cable cars' service (core/cable-cars.mjs: state, nearby, yieldPoints, events), for tests; null without the line. */
    get cableCars() { return cable; },
    /** The Wharf loop's streetcars (core/wharf-streetcars.mjs: state, nearby, yieldPoints), for tests; null without them. */
    get wharfStreetcars() { return wharfCars; },
    rails,
    /** The F line's riders on foot and aboard after the last tick (riders index.mjs people()), for tests; empty without the crowd. */
    get transitPeople() { return transitPeople; },
    /** The people at the crosswalks (createCrosswalks's record: people, sites, crossing), for tests; null without people or traffic. */
    get crossings() { return crossings; },
    /** The walkers of the side streets and the market (core/walkers.mjs createStreetWalkers), or null; those in sight after the last tick. */
    get streetWalkers() { return streetWalkers; },
    get residents() { return residents; },
    /** The Marina trail's kite fliers among the crowd's guests (none before the trail's record). */
    get trailFliers() { return trailLife ? trailLife.fliers : NO_ONE; },
    get animals() { return animals; },
    /** The bay's boats (core/boats.mjs), for tests. */
    boats,
    /** The air taxis (core/air-taxis.mjs), for tests. */
    airTaxis,
    /** The park's groups (core/park-life.mjs createParkLife), for tests; null in the harness. */
    parkLife, parkLifeVersion, jeffersonCrowd, aquaticLife, turnaroundCrowd, cableLineCrowds,
    /** The sidewalk acts' ground (main.js `sidewalk`: the kerbs' stone top, or null), for tests. */
    sidewalkTop,
    /** The bodies inside the cars and in their doorways after the last tick (aboard.mjs update), for tests. */
    get streetcarRiders() { return insideBodies; },
    /** The scrape the impact tracker heard on the last tick (impacts.mjs update's `scrape`, as street-audio.js hands voices.scrape), for tests; null when nothing slid. */
    get heardScrape() { return heardScrape; },
    /** How many traffic cars the race keeps off its street now (race-session.mjs clearCourse), for tests. */
    hiddenTraffic: () => race?.hidden.size ?? 0,
    /** The route's signals and stop signs as the guided cab keeps them (intersections.mjs forRoute), for tests; null without traffic. */
    get rules() { return guide?.rules ?? null; },
    get finishStop() { return finishStop; },
    /** Is a kerb car at this point kept out now (the opening race's street, from its grid to a new drive)? */
    keptOut: (point) => kept(point),
    /** The neighbourhood's kerb cars as the game's records stand now, and those a car at `point` meets (circles with their bodies), for tests. */
    get kerbCars() { return kerbCars; },
    /** The kerb cars drawn whole now, by their place in kerbInfo().cars, for tests. */
    get kerbWhole() { return [...whole].sort((a, b) => a - b); },
    kerbNearby: (point) => kerbNearby(point),
    /** The kerb cars standing in or near a box as a fare's booking sees them (index.js standingCars), and whether its kerb is settled, for tests. */
    standingKerb: (box) => standingKerbCars(box),
    settledKerb: (box, at) => settledKerb(box, at),
    /** The kerb cars left out of their streets now, by place in kerbInfo().cars, and the stops' clearways held (fare-kerb.mjs), for tests. */
    get kerbOut() { return [...toldOut].sort((a, b) => a - b); },
    get fareKerb() { return { ...fareKerb.info(), zone: fareKerb.zone() }; },
    /** The moving traffic (the game's createTraffic record) and its intersections, for tests; null without it. */
    traffic, intersections: streets?.intersections ?? null,
    /** The people on the pavements (the game's crowd state, crowd.mjs), for tests; null until populate(). */
    get crowd() { return crowd; },
    get race() { return race; },
    /** The opening race's fans (core/fans.mjs createFanStand), for tests; null until cheer(). */
    get fans() { return stand; },
    /** The running taxi shift (fare-session.mjs), or null. */
    get shift() { return shift; },
    /** The park ride reserved as the race started and not booked yet (marina-fare.mjs: { route, fare }), or null, for tests. */
    get parkTrip() { return parkTrip; },
    /** The streets the guided cab follows now (main.js `navigation`): the course, or a booked ride's. */
    get navigation() { return navigation; },
    /** The shift as the app starts it: { phases, riders, wallet: { cents, rides }, streets }, or null outside one. */
    shiftInfo: () => (shift ? shift.info() : null),
    /** The shift's dashboard lines as the game words them (fare-session.mjs text), or null outside one. */
    fareText: () => {
      if (!shift) return null;
      const text = shift.text(car, { tour: Boolean(fareNow?.guided) });
      // (sticky/index.js: `body.sticky-shift #trip-meter{display:none!important}`, the trip meter hidden
      // while the fare run is on: its panel has the fare clock)
      return run?.state() === FARE_RUN_STATES.on ? { ...text, meter: null } : text;
    },
    /**
     * The game's fare run (fare-run.mjs) as the pages show it, or null outside a shift: { panel (the
     * sticky's fare panel while its shift is on: fare, total, clock, word, urgent, combo,
     * multiplier, moves, move, mood; else null), caption, tip, rating, next (the lively layer's
     * pieces while each shows, else null), flourish }.
     */
    /**
     * The playground's things to do (core/playground.mjs): each one's marker (id, kind, name, label,
     * colour, glyph, x, y, z) and the markers' look (PLAYGROUND_VIEW); null when the drive has none.
     */
    playgroundInfo: () => (playground ? { markers: playground.markers(), view: PLAYGROUND_VIEW } : null),
    /** What the playground shows now (playground.mjs text: its offer, card, count, run box, hold, toast and the markers' state); null without one. */
    playgroundText: () => (playground ? playground.text(car) : null),
    /** A key of the playground's (index.js: 'y' plays an offer or retries, 'x' stops a run, puts an offer or a result away, 'k' a hunt's photo). */
    playgroundKey: (k) => { playground?.key(String(k)); },
    /**
     * New presses of the controller's A, B and X before a tick (index.js padCard, which main.js's frame
     * calls before the car takes the buttons; `driving`: pad-buttons.mjs drivesOn of the cab's speed and
     * the right trigger). True when they were the playground's alone: then they are not the car's.
     */
    playgroundPad: (a, b, x, driving) => (playground ? playground.pad({ a: Boolean(a), b: Boolean(b), x: Boolean(x), driving: Boolean(driving) }) : false),
    /** Is the controller's X held down now (loops/hold-stop.js: held long enough, it stops a run)? Set before each tick. */
    playgroundPadX: (down) => { playground?.padX(down); },
    /** Where the eye is and looks, in the game's frame (x, z and the look's x and z; a look of 0, 0: the bonnet's again). */
    playgroundLook: (x, z, fx, fz) => { playgroundEye = Number.isFinite(x + z + fx + fz) && Math.hypot(fx, fz) > 1e-6 ? { x, z, fx, fz } : null; },
    /** The app's clock now (ms since 1970): a best the playground keeps is stamped with it. */
    playgroundClock: (ms) => { if (Number.isFinite(ms)) playgroundWall = ms; },
    playgroundState: () => playground?.state() ?? null,
    /** The challenges the drive holds (playground.mjs list(), as the game's `__fogPlayground.list()`), or an empty list. */
    playgroundList: () => playground?.list() ?? [],
    playgroundSeen: () => playgroundSeen,
    /**
     * The garage and shop (core/progress-session.mjs): its marker at the Pier 39 entrance (GARAGE_MARKER:
     * where, the ring, the disc and the tag as progress/index.js draws them) and the screen's words; null
     * without one.
     */
    // (the marker stands on the game's ground there, index.js `y = ctx.ground?.(GARAGE_MARKER.x, GARAGE_MARKER.z) ?? 0`, lifted `lift`)
    garageInfo: () => (garage ? { marker: GARAGE_MARKER, y: ground(GARAGE_MARKER.x, GARAGE_MARKER.z), words: { title: GARAGE_WORDS.title, place: GARAGE_WORDS.place, aria: GARAGE_WORDS.aria }, hornRate: HORN_RATE } : null),
    /** What the garage screen shows now (progress-session.mjs text: its tabs, tiles, detail, rivals, toast and the marker's state). */
    garageText: () => (garage ? garage.text() : null),
    /**
     * The flow's card as the game's view.js shows it now (flow-session.mjs card: { version, shown, state, multiplier, points, move,
     * gain, bar, held, first, title, sub, x1, pops, moves }), or null without the flow.
     */
    flowText: () => (flow ? flow.card() : null),
    /** What the flow knows (flow/index.js info(), less the page's view), or null. */
    flowInfo: () => (flow ? flow.info() : null),
    /**
     * The loops' sounds for one display frame (loop-sounds/index.js frame, core/loop-sounds.mjs): `dt` seconds since the last,
     * the ticks since then counted here, `silent` the app's sound has not started, `paused` the drive is paused. Returns
     * { cues: [{ id, p, at, delay }] (the clip `<id>-<p>` to play `delay` s after this frame), pulses: [{ at, ms, strong, weak }]
     * (the controller's, `at` s after it) }, or null without the flow.
     */
    loopCues(dt = 0, silent = false, paused = false) {
      if (!loopSounds) return null;
      const ticks = loopsTick === null ? 0 : Math.max(0, tick - loopsTick);
      loopsTick = tick;
      return loopSounds.frame({ dt: Number(dt) || 0, ticks, state: loopsNow, silent: Boolean(silent), paused: Boolean(paused) });
    },
    /** What the loops' sounds know (index.js info(), less the page's audio), or null. */
    loopSoundsInfo: () => (loopSounds ? loopSounds.info() : null),
    /** The loops' state of the last tick (loops/state.mjs loopState, as the flow and the loops' sounds read it), or null. */
    loopSoundsState: () => loopsNow,
    /** Flow's live chain (flow/index.js chain(): read only), or null. */
    flowChain: () => (flow ? flow.chain() : null),
    /**
     * Write what the loops' records have not written yet (flow/index.js, career/index.js and fare-requests/index.js on pagehide
     * and a hidden tab: the app has left sight): the flow's, the career's and the riders' requests'.
     */
    flowFlush: () => { if (flow) flow.flush(); if (career) career.flush(); if (requests) requests.flush(); if (gigs) gigs.flush(); },
    /**
     * The career's chip as the game's chip.js shows it now (career-session.mjs chip: { rank, title, progress (0 to 1, in 1/200
     * steps), gain (the XP shown beside it, 0 when none), gainText ("+120"), gainLeft (ms it still shows), gains, celebrations
     * (the gain's and the glow's animations so far), aria (its spoken words) }), with its version, or null without the career.
     */
    careerText: () => (career ? { version: career.version(), ...career.chip() } : null),
    /** What the career knows (career/index.js info(), less the page's chip, panel and menu button), or null. */
    careerInfo: () => (career ? career.info() : null),
    /** The career's rows (career/index.js summary(): the rank and the XP), or null. */
    careerSummary: () => (career ? career.summary() : null),
    /**
     * The note the game's HUD shows now (loop-notes.mjs card: { seq, kind, label, title, line, glyph, tone (its colour), count,
     * ms }), with the notes' version, or null without the notes. `card` is null while no note is up.
     */
    noteText: () => (notes ? { version: notes.version(), card: notes.card() } : null),
    /** What the notes know (hud-notes/index.js info(): the note up and how many wait), or null. */
    notesInfo: () => (notes ? notes.info() : null),
    /**
     * The riders' request card as the game's card.js shows it now (request-session.mjs card: { title, value, goal, state ('open',
     * 'met', 'missed'), tone (loops/ui.js TONES name), glyph, pops }), with its version, or null without the requests. `card` is
     * null while no card is up.
     */
    requestText: () => (requests ? { version: requests.version(), card: requests.card() } : null),
    /** What the requests know (fare-requests/index.js info(): the request aboard, the last choice, the record), or null. */
    requestInfo: () => (requests ? requests.info() : null),
    /** The requests' rows (fare-requests/index.js summary()), or null. */
    requestSummary: () => (requests ? requests.summary() : null),
    /** The notes the requests gave (the asks, the tips, the shrugs), the oldest first, or null. */
    requestNotes: () => (requests ? requests.said() : null),
    /** Test hook (fare-requests/index.js ask): the next rider who gets in asks for `kind`; the kind, or null. */
    askRequest: (kind) => (requests ? requests.ask(kind) : null),
    /**
     * The big tipper's card as the game's card.js shows it now (bigtip-session.mjs card: { step ('first': "Big tipper!", 'then': the
     * amount), title, line, paid (the amount, in mint), pops (its entrances so far) }), with its version, or null without the big
     * tipper. `card` is null while no card is up.
     */
    bigTipText: () => (bigtip ? { version: bigtip.version(), card: bigtip.card() } : null),
    /** What the big tipper knows (big-tipper/index.js info(): the record, the last big tip, the card, the reveal), or null. */
    bigTipInfo: () => (bigtip ? bigtip.info() : null),
    /** The notes the big tipper gave (an amount never seen on its card), the oldest first, or null. */
    bigTipNotes: () => (bigtip ? bigtip.said() : null),
    /**
     * The gigs' line as the game's tracker.js shows it now (gigs-session.mjs tracker text: { size, name, word, title, count, done,
     * single, scale, tone, glows, pops, rises }), with its version, or null without the gigs. `line` is null while no line is up.
     */
    gigsText: () => (gigs ? { version: gigs.version(), line: gigs.tracker() } : null),
    /** What the gigs know (gigs/index.js info(): the three slots, done, paid, the swap's wait, the tracker), or null. */
    gigsInfo: () => (gigs ? gigs.info() : null),
    /** The gigs' lines of the Career panel (gigs/index.js summary()), or null. */
    gigsSummary: () => (gigs ? gigs.summary() : null),
    /** What a deal would see on offer now (gigs/index.js offer()), or null. */
    gigsOffer: () => (gigs ? gigs.offer() : null),
    /** The notes the gigs gave (a gig paid while its line could not say so, or a large one), the oldest first, or null. */
    gigsNotes: () => (gigs ? gigs.said() : null),
    /** The HUD's left column (loops/hud.js info(): its hold and card, the card in front, who waits behind, who is up), or null. */
    loopsColumn: () => (loopsHud ? loopsHud.info() : null),
    /** The loops the drive runs (loops/index.js modules(), as `__fogLoops.modules()`), in MODULES order. */
    loopsModules: () => loopModules(),
    /** hud.js shows(node, cls) for the thing `id` of the column: a test's game module asks it. */
    loopsShows: (id, cls = null) => Boolean(loopsHud?.shows(id, cls)),
    /** The column keeps the thing `id` behind another now (its data-behind): a test's game module reads it. */
    loopsBehind: (id) => Boolean(loopsHud?.behind(id)),
    /** The column's part of hud.js onScreen for the card `id` (`shows(node) && !node.hasAttribute('data-behind')`): a test's game
     *  card asks it with its own node's `hidden`. */
    loopsStanding: (id) => Boolean(loopsHud?.standing(id)),
    /** The loops' own seconds (loops/index.js `t`: the big tipper's clock and the requests' record's), the sum of the ticks they ran. */
    loopsSeconds: () => loopsT,
    /** The drive's bus's last events (game-events.mjs recent(): `{ ...detail, type, at }`, the oldest first). */
    gameEvents: (n = 60) => bus.recent(n),
    /** Hear the game's bus as the page's modules hear it (game-events.mjs onGameEvent: `fn(e)` for each event of `types`). */
    onGameEvent: (fn, types) => bus.on(fn, types),
    /** The loops' clock now, in ms (the page's performance.now() for the career, the notes and the loops' sounds). */
    loopsMs: () => loopMs(),
    /** A key of the garage's (garage-view.js: 'up' 'down' 'left' 'right' focus, 'prev' 'next' tabs, 'press', 'back'). */
    garageKey: (k) => Boolean(garage?.key(String(k))),
    /** A button of the garage's pressed by its id (back, car:<id>, tab:<id>, item:<id>, play, main, fares, race). */
    garagePress: (id) => Boolean(garage?.press(String(id))),
    /** The pause menu's "Garage and shop" (progress/index.js: `openGarage(gameCtx)`); the start of a race closes it. */
    openGarage: (tab) => { if (!garage || race?.active()) return false; garage.open(tab ? String(tab) : undefined); return true; },
    closeGarage: () => { garage?.close(); },
    /** The taxi's paint (progress-session.mjs paintLook: the one on view while the garage previews) and horn as chosen. */
    garageLoadout: () => garage?.loadout() ?? null,
    /** A shop horn's samples (horns.mjs hornSamples: { samples, rate, loop, seconds }); null for the stock horn. */
    hornSamples: (id) => garage?.hornSamples(String(id)) ?? null,
    /** For the tests: the garage session itself. */
    garage: () => garage,
    fareRunText: () => (run ? { panel: run.text(), ...run.shown() } : null),
    /** The fare run's end card once it is over (fare-run.mjs result), or null. */
    fareRunResult: () => run?.result() ?? null,
    /**
     * The getaway on the screen (core/getaway.mjs view: missions/hud.js's card, goal box, signs, bar and end; who is in the street or
     * on the back seat for it), or null while none is on.
     */
    getawayView: () => getaway?.view() ?? null,
    /** The getaway's own numbers (getaway/mission.js info: the bag, rams, strips, the hunters), for tests; null while none is on. */
    getawayInfo: () => getaway?.info() ?? null,
    /** The loop's run as sticky keeps it (presidio-run.mjs: { phase, race, mission, result }), for tests. */
    loopRun: () => getaway?.loop() ?? null,
    /** The player ends the getaway (key X, the controller's X held: missions/index.js run.leave). */
    getawayLeave: () => toGetaway((g) => g.leave(), false),
    /** The list after the opening race (race-end/view.js): { key, lit, left, rows: [{ id, group, heading, label, note }] }, or null. */
    raceEndList: () => getaway?.list() ?? null,
    /** The list's pad, new presses (race-end/view.js pad): true when the list took them. */
    raceEndPad: (left = 0, right = 0, up = 0, down = 0, a = 0, b = 0) => toGetaway((g) => g.pad({ left: Boolean(left), right: Boolean(right), up: Boolean(up), down: Boolean(down), a: Boolean(a), b: Boolean(b) }), false),
    /** A row of the list taken by its id (a look and a pinch), or 'drive' to close it and drive on. */
    raceEndPick: (id) => toGetaway((g) => g.pick(String(id)), false),
    /** The loop's result card (sticky showRunCard: headline, stars, rows, buttons), or null. */
    runCard: () => getaway?.card() ?? null,
    /** A button of the result card: 'retry', 'again' or 'free'. */
    runCardPress: (id) => toGetaway((g) => g.pressCard(String(id)), false),
    /**
     * The street's things the getaway draws, packed for the app (core/getaway.mjs things: street-events/actors' shared boxes, the
     * sparks' streaks and the smoke's puffs): [boxes, streaks, puffs, n0, ...things], each box or streak 14 numbers (pool index, x, y, z,
     * quaternion x, y, z, w, size x, y, z, linear red, green, blue), each puff 12 (pool index, x, y, z, size, red, green, blue, thick,
     * seed, turn, floor); then the hunters' paint: count, then (traffic index, linear red, green, blue) each.
     */
    getawayThings() {
      if (!getaway) return [0, 0, 0, 0];
      const t = getaway.things(), out = [t.boxes.length, t.streaks.length, t.puffs.length];
      for (const b of [...t.boxes, ...t.streaks]) out.push(b.i, ...b.at, ...b.q, ...b.s, ...b.c);
      for (const p of t.puffs) out.push(p.i, ...p.at, p.s[0], ...p.c, p.look?.thick ?? 1, p.look?.seed ?? 0, p.look?.turn ?? 0, p.look?.floor ?? p.at[1]);
      const painted = getaway.painted();
      out.push(painted.length);
      for (const { index, paint } of painted) out.push(index, ...hexLinear(paint));
      return out.map((v) => finite(v));
    },
    /** The app ends the drive: a fare run still on ends as its own end would (its record kept); its card, or null with none begun. */
    endFareRun: () => {
      if (!run) return null;
      const card = run.end();
      // (its card's cue now, with the record's "store" event the shift's own events carry)
      for (const e of run.takeEvents()) events.push(e);
      return card;
    },
    /** The fare run as the sticky loop's info() and the lively layer's give it (for the tests). */
    fareRunInfo: () => (run ? { shift: run.info(), show: run.show(), asked: run.asked() } : null),
    /** What the fare run is handed each frame (main.js's `get()` for the two pages), or null outside a shift: for the tests' stand-in page. */
    fareRunLook: () => (run ? runLook() : null),
    /**
     * The player asks for a ride (main.js requestRider, E or the controller's X; `manual` false while
     * the assisted driver has the wheel). With a ride in hand the same press lets the rider out.
     * True when one was booked.
     */
    requestFare: (manual = true) => Boolean(shift?.request(car, manual)),
    /** The fare button (main.js toggleFare): with a ride in hand it lets the rider out, else it asks for one. True when something changed. */
    toggleFare: () => Boolean(shift?.toggle(car)),
    /** The bump meter's box (core/bump-meter.mjs info: face, colour, bumps, tip, deal words, label), or null while hidden. */
    bumpText: () => bumps?.info() ?? null,
    /** The bump meter as bumps/index.js info() gives it (for the tests), or null outside a shift. */
    bumpInfo: () => bumps?.state() ?? null,
    /** The bump meter as the sticky loop reads it at a pay (bumps/index.js `globalThis.__fogBumps`: count(trip), tip(trip)), or null outside a shift. */
    bumpMeter: () => (bumps ? { count: (trip) => bumps.count(trip), tip: (trip) => bumps.tip(trip) } : null),
    /** The shift card's "Again" (sticky beginShift(true)): a new shift that asks for its rider at once. */
    fareAgain: () => { if (run) { run.again(runLook); for (const e of run.takeEvents()) events.push(e); } },
    /** The shift card's "Drive free": the card goes and the drive goes on. */
    fareDismiss: () => { if (run) { run.dismiss(); for (const e of run.takeEvents()) events.push(e); } },
    /**
     * The fare's stop as the game marks it (fare-session.mjs marks: a row of MARK_STOP), pulsing
     * on the drive's own clock; empty with no stop to make for.
     */
    fareMarks: () => (shift ? shift.marks(car, tick * DT, ground).map((n) => finite(n)) : []),
    /** The player lets the rider out (main.js letRiderOut): no pay, no card, the shift ends. True when there was a ride to give up. */
    cancelFare: () => Boolean(shift?.letRiderOut('menu')),
    /**
     * The horn pressed (main.js step: `if(horn&&!hornHeld)promenade?.horn(car);`): a few of the
     * people near the cab stop what they were doing and turn to look at it (promenade/crowd.mjs
     * noticeHorn; the game's view also turns their heads, which the app's figures cannot). How it
     * sounds is the app's (HORN). Returns how many turn to look; 0 on empty pavements.
     */
    horn: () => {
      // (and the riders' requests count it: fare-requests/index.js honk, a rider on a call hears it)
      requests?.honk();
      if (!crowd || !car) return 0;
      const looked = crowd.people.map((w) => w.lastHorn);
      noticeHorn(crowd, car);
      // (and the view's: the near bodies' heads turn to it, glances.mjs)
      nearBodies?.horn();
      let turned = 0;
      crowd.people.forEach((w, i) => { if (w.lastHorn !== looked[i]) turned++; });
      return turned;
    },
    get car() { return car; },
    /** The near bodies (core/near-bodies.mjs), or null: for the tests. */
    get nearBodies() { return nearBodies; },
    /** The boarding (core/boarding.mjs createSliceBoarding), or null without its record. */
    get boarding() { return boarding; },
    get suspension() { return suspension; },
    get progress() { return race ? race.progress : progress; },
    // (a car placed by a test: the same pose as spawnCab would give, or any CarState)
    placeCar(state) { car = { ...makeCar(state.x, state.z, state.heading, state.y ?? 0), ...state }; if (sides) curbView(sides.reset(car), true); previousCar = car; suspension = restingSuspension(wheelSupports(car, tireHeight)); previousSuspension = suspension; streamKerb(); },
  };
}
