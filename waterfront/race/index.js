// Race Dax, M1 "honk and race": the wiring between the pure race reducer (state.mjs), the
// course (course.mjs), the rival (M1 to M3 a rail, rival-rail.mjs; M4 a car, rival-driver.mjs) and the game. main.js calls tick() once
// per sim tick, frame() once per drawn frame, and asks locked(), brakesHeld() and paused().
// M3 "boost, pickups and drift": drive() composes the race tune of each car step with the drift
// and the boost meter (race-car.mjs); tick() runs the pickups, slipstream, near misses, the launch
// and Dax's scripted bursts; frame() draws the pickups, the smoke and flames, the boost HUD and
// hands the race camera cue to chase.js; respawn() is rolling with a 1.5 s contact grace.
// M4 "Dax drives for real" (drive notes 2026-11-29, item 8): Dax is a car (rival-driver.mjs). His
// Spider steps through the same car step as the player's car with the race tune; the player's car
// meets his body (impacts() takes the player's contacts on him), so a hit pushes, turns and can spin
// him; he gathers it up and drives on. When his car stands still the player can get out, walk up and
// take it with the game's own takeover (takeable(), canLeave()).
// Second pass (drive notes 2026-11-29, "dax should try to win as well"): he races the player (cells,
// slipstream, passes, covers, boosts; rival-driver.mjs), goes round a stopped car and backs out of a
// box; when the player takes his car he runs to the player's taxi, takes it and races on in it
// (swap.mjs, through main.js's body.taxi); the money settles at the line as the stake card says.
import * as T from 'three';
import cues from './start-cues.json' with { type: 'json' };
import { createDaxIntro } from './dax-intro.mjs';
import { lineAtTheEnd, createRaceState, stepRace, requestRace, startNow, stopRace, restartCountdown, leaveLabel, locked, brakesHeld, racing, resetKind, noticeOpen, STAKE_CARD, STAKE_CENTS, LINES, TIMING, HZ, wasLeft } from './state.mjs';
import { START, startButton, startWhere, arrivalPlan, arrivalAt } from './start.mjs';
import { createWaypoints } from './waypoints-view.js';
import { COURSE, finishMetre, gridPoses, createProgress, advanceProgress, crossed, standings, respawnPose, rejoinProgress, respawnSpeed, RESPAWN, raceClock, wrongWay, createHelp, stepHelp, upright } from './course.mjs';
import { DAX_BOOST } from './rival-rail.mjs';
import { createDax, stepDax, receiveHit, daxCircles, daxBody, daxPoseAt, daxGain, seedOf, readyCells, putBack, DAX_DRIVE } from './rival-driver.mjs';
import { mayBeSeen, staying, LOOK_TICKS } from './after-race.mjs';
import { createSwap, stepSwap, resultLine } from './swap.mjs';
import { buildCourses, courseCells, coursesByDistance } from './courses.mjs';
import { coursesWith, openingDef } from './opening-race.mjs';
import { prizeLine, prizeResult, prizeFor, dollars, raceLevel, ladderOf } from './ladder.mjs';
import { lapOf } from './long-races.mjs';
import { createRaceRecords, bestRows, nextUp, bestLine } from './records.mjs';
import { launchBurnAt } from './tyre-smoke.mjs';
import { FIELD, PACK, FIELD_SIZE, askedSize, fieldOf, fieldSizeFor, FIELD_FRAME, rivalDrive, spreadOn, leaderGone, orderFor, createField, gridSlots, stepRivals, standings as fieldStandings, carView, purseFor, PURSE, CHASE } from './field.mjs';
import { nextCourseId, followOnId, longOnId } from './next-course.mjs';
import { padBackCloses } from './menu-pad.mjs';
import { whenDrawn } from '../air-perf/hand-over.js';
import { cardPad, drivesOn } from '../pad-buttons.mjs';
import { prepareRaceBody, viewRoot, createGridBody, createFieldViews, createStandingsHud, createCourseMenu, holdParkGroups, ordinal } from './field-game.js';
import { railHoldFor } from './rail-hold.mjs';
import { PLAYER_DRIVE, PLAYER_TUNES, RACE_TUNES, carClass } from './tune.mjs';
import { sportsVehicles } from '../street-vehicles.mjs';
import { DAX_FILE } from '../occupants/roster.mjs';
import { TAKE_SPEED } from '../any-car/rules.mjs';
import { GO_TICK } from './state.mjs';
import { BOOST, createBoost, gainBoost, firing, pipsReady, createLaunch, stepLaunch, LAUNCH, inSlipstream, nearMisses, catchUpUnits, cellLine } from './boost.mjs';
import { createDrift, stepDrift } from './drift.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar, wallSinOf } from './race-car.mjs';
import { layoutPickups, crosswalksNear, createPickups, stepPickups } from './pickups.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { createPickupsView } from './pickups-view.js';
import { createRaceFx } from './fx.js';
import { addScuff, followCar, hitBetween } from '../car-finish/scuffs.mjs';
import { SLEEP_TICKS, stirs } from './field.mjs'; // (the cars of the grid sleep until the count. On a line of its own a change of the other one joins without a clash)
import { setSpeedState } from '../look/speed-state.mjs';
import { createFans } from './fans-view.js';
import { createRaceCost } from './grid-cost.js';
import { createBoostHud } from './hud-boost.js';
import { createStreetNos, stepStreetNos } from './street-nos.mjs';
import { createNosHint } from './nos-hint-view.js';
import { createStartHintView } from './start-hint-view.js';
import { circleBlocked } from '../../src/sim/world.ts';
import { signedDollars } from '../taximeter.mjs';
import { createPause, checkPause, tickPause, countInDigit } from './pause.mjs';
import { settleFinish } from './settle.mjs';
import { createFieldTrial, fieldSizeForTrial, keptSize, keepSize } from './field-trial.mjs';
import { createOpeningPrize } from './opening-prize.mjs';
import { createMoves, stepMoves, settleMoves, moveText, photoFinish } from './moves.mjs';
import { orderWindow, resultCardRows } from './result-rows.mjs';
import { BODY, createLoose, letGo, place as placeCar, poseOf, looseItem, isOut, rejoinAt } from './loose-cars.mjs';
import { carCircles, makeCar } from '../../src/sim/car.ts';
// (the race's story: Dax's voice, the Presidio chase, traffic on the course: story.js)
import { createStory } from './story.js';
import { CONTACT_LINES } from './contact-lines.mjs';
import { clearCourse, yieldToRacers, trafficAhead, courseKeepOut, raceKeepOut, onCourse } from './race-traffic.mjs';
import { startTumble, TUMBLE } from '../suspension.mjs';
import { FERRY_START, OPENING_STARTS } from '../sticky/opening-starts.mjs';
import { track } from '../analytics.mjs';
import { createFrameSummary, seeRaceFrame, finishSummary, rivalsInView } from './frame-summary.mjs';
import { pageQuality } from '../load-time/quality.js';
import { emitGameEvent } from '../game-events.mjs';

import { distanceText, miles } from '../units.mjs';
import { wayOf } from '../air-perf/first-stretch.mjs';
import { AFTER_RACE, afterRaceCruise, afterRaceStarts } from './trainer-after.mjs';
// The race's own modules main.js reaches through this one import.
export { carLimits, standStill, stepCarBody, wholeCar } from './car-step.mjs';
export { activeTune, tuneParam, TUNE_START_METRE, RACE_KEYS } from './tune.mjs';
export { raceKeys, createRaceKeysState } from './input.mjs';

export const DAX_PAINT = '#d4127a';
// (45 s sent an average driver home before the line in 6 of 8 bot races, up to 1,300 m short, 2026-12-24; he now has the time to finish)
/** The field's race rules: the race ends `dnf` s after the first car is in (a car not in by then is placed by its counted metre). */
export const FIELD_RULES = Object.freeze({ dnf: 105 });
const ACTIVE = ['grid', 'countdown', 'racing', 'banner', 'result'];
/** Every rival by key, for a name. */
const RIVALS = new Map([...FIELD, ...PACK].map((f) => ['race:' + f.id, f]));
/** The rivals of the next race: fewer on a phone. `?raceCars=n` (2 to 24, the player's with them) sets the size for a measurement. */
const handheld = Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);
const askedCars = askedSize();
// (and fewer on a machine that is slow as the player drives: its last frames, field.mjs fieldSizeFor. Read on the grid of a race.)
const FRAMES = [];
const seeFrame = (dt) => { if (dt > 0 && FRAMES.push(dt) > 180) FRAMES.shift(); };
// (how smoothly this race is drawn, from the green light to the line: frame-summary.mjs, sent as race_frames, issue 816)
let raceFrames = createFrameSummary();
// (the first race from the start menu has no frames of play yet: behind the menu the grid drives a few unseen ticks, and
// their time says how many cars this computer can race, field-trial.mjs. Decided before the grid; a race keeps its cars)
const trial = createFieldTrial();
// (the size this device chose on an earlier visit: the first race keeps it unless the trial is clearly on the other side)
const kept = askedCars === null ? keptSize() : null;
let trialSize = null;
const sizeNow = () => askedCars ?? (FRAMES.length < FIELD_FRAME.least ? trialSize ?? kept ?? fieldSizeFor(FRAMES, handheld) : fieldSizeFor(FRAMES, handheld));
const entriesNow = () => fieldOf(sizeNow());
let entries = entriesNow();
// (this race's field was cut for a slow computer: it pays as a full one, settle.mjs)
const cutFor = (rivals) => askedCars === null && rivals + 1 < (handheld ? FIELD_SIZE.phone : FIELD_SIZE.full);
let fieldCut = false;
/** The rivals whose smoke, spray and marks are drawn: the nearest to the camera. */
const FX_CARS = handheld ? 5 : 8;
const RIPTIDE = sportsVehicles.find((m) => m.id === 'riptide-spider');
// What Dax says when the player's car spins him or takes his car: race/contact-lines.mjs (pure, so the
// voice inventory and the recordings can read it).
export { CONTACT_LINES };

function nameTag() {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 48;
  const g = canvas.getContext('2d');
  g.fillStyle = 'rgba(20,10,18,.78)'; g.fillRect(0, 0, 128, 48);
  g.fillStyle = DAX_PAINT; g.fillRect(0, 44, 128, 4);
  g.fillStyle = '#ffe3f2'; g.font = '700 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('DAX', 64, 23);
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(canvas), depthTest: false, transparent: true }));
  sprite.scale.set(1.3, 0.49, 1);
  sprite.renderOrder = 20;
  sprite.visible = false;
  return sprite;
}

/** The finish gate across the road at Marina Green: two posts and a chequered banner. */
function finishGate(route, s, ground) {
  const group = new T.Group();
  group.name = 'race:finish-gate';
  const p = route.at(s), half = route.street(s).width / 2 + 0.6;
  // (the route's own heading jumps at a crossing's node, where the gate stands: the banner faces the road's way over ±15 m)
  const pa = route.at(s - 15), pb = route.at(s + 15);
  p.heading = Math.atan2(pb.x - pa.x, -(pb.z - pa.z));
  const y = ground(p.x, p.z);
  const post = new T.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.6, metalness: 0.4 });
  for (const side of [-1, 1]) {
    const q = route.at(s, side * half);
    const m = new T.Mesh(new T.CylinderGeometry(0.16, 0.2, 6.2, 10), post);
    m.position.set(q.x, ground(q.x, q.z) + 3.1, q.z);
    group.add(m);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 64;
  const g = canvas.getContext('2d');
  for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#f4f1e8' : '#16181a'; g.fillRect(i * 16, j * 16, 16, 16); }
  g.fillStyle = DAX_PAINT; g.fillRect(176, 8, 160, 48);
  g.fillStyle = '#fff'; g.font = '700 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FINISH', 256, 33);
  const banner = new T.Mesh(new T.PlaneGeometry(2 * half, 1.1), new T.MeshBasicMaterial({ map: new T.CanvasTexture(canvas), side: T.DoubleSide }));
  banner.position.set(p.x, y + 5.4, p.z);
  banner.rotation.y = -p.heading;
  group.add(banner);
  group.visible = false;
  return group;
}

/**
 * Options: scene; route (the north route); ground(x, z); springs(car) (a resting suspension);
 * createView() (a Riptide Spider ride view, as main.js rideView makes); takeover (the seated
 * civilian driver); meter (the taximeter); audio() (street audio or null); traffic (its vehicles
 * leave the race corridor during a race); onGrid(pose) (main.js places the player's car);
 * $ (getElementById). M4: body = { obstacles(point) (what a car meets there: main.js
 * nearbyObjects), feel(car, suspension) (the road under each wheel), tireHeight(x, z) }.
 */
export function createRace({ scene, route, ground, puddleAt, springs, createView, takeover, meter, audio, traffic, onGrid, $, world = null, crosswalks = [], chase = null, camera = null, body = null,
  roads = null, spectators = null, rivalView = null, vehicleSurface, parkLife = () => globalThis.__parkLife ?? null, onEnd = null,
  // (waterfront/progress, optional: the taxi upgrades for the race tune, the rival stories at the line and
  // the result card's extra rows; with none every race runs as before)
  progress = () => globalThis.__fogCityProgress ?? null,
  // (load-time/start-area.mjs: false while the world near course c is not in yet; the pick waits for worldChanged())
  courseReady = () => true,
  // (where this page's opening race is: sticky/opening-starts.mjs)
  openingAt = FERRY_START,
  // (menu-starts/curtain.mjs: false while the loading picture is in front of the game; a race then counts when it is gone)
  seen = () => true, trainer = () => false }) {
  // (a smart trainer is connected: the race list puts the long flat races first, long-races.mjs)
  const trainerOn = () => { try { return Boolean(trainer()); } catch { return false; } };
  let state = createRaceState();
  // A rival's rematch (waterfront/progress): { rival } for the race it starts, one against one on the
  // rival's course, with no stake and no purse; null for every other race.
  let rematch = null;
  // Courses (courses.mjs): the north route is the first; the race runs on `route` (the chosen course's).
  const north = route;
  // (this page's opening race, `openingAt` of sticky/opening-starts.mjs: away from the Ferry Building it is one more course,
  // the same streets as a ladder race, and it is not on the list: `listed`)
  const courses = buildCourses(roads, north, coursesWith(openingAt));
  const opening = courses.find(c => c.id === openingDef(openingAt).id);
  const listed = courses.filter(c => !c.openingAt);
  const openingLine = opening?.route.at(opening.finish);
  let fans = null;
  let course = courses[0];
  let finish = course.finish;
  // M4: Dax's car and driver (rival-driver.mjs), or null off the grid; `stolen` once the player has taken it.
  let dax = null, stolen = null, daxOut = false;
  // Trailer hooks (test(): daxPin, daxGone, field, trafficClear; waterfront/trailer): Dax's car on a scripted wreck,
  // Dax out of the race (wrecked in an earlier scene), the six others off the course, all street traffic off it.
  let daxPin = null, daxGone = false, trailerTraffic = false, trailerQuiet = false, stuntTune = null;
  // (drift-takes-2, the race start at the Ferry Building, S02b: gridHold keeps the field on the grid until let go, gridStart
  // puts the grid's line at that route metre, launchBurn ({ seconds, top }) smokes every car's rear tyres after Go; trailer only)
  let trailerGridHold = false, trailerGridStart = null, trailerBurn = null;
  // The grid waits behind the loading picture until the game is ready to be seen (main.js passes worldReady, from
  // menu-starts/curtain.mjs, which also says how long at most). The countdown comes after it. Without worldReady nothing waits.
  let worldWait = false, worldHeldTicks = 0, asleep = false;
  // (taxi-wins, S36: fieldPin (key, tick) => { car, susp?, brake } | null draws the field's others by a script (the trailer's
  // rivals: stepped by it, not by their drivers; their counted metres follow the drawn car); trailer only)
  let fieldPin = null;
  // Second pass: the swap into the player's taxi (swap.mjs) once his car is taken, and the taxi he drives.
  let swap = null, inTaxi = false;
  const taxiRecord = { id: 'race:dax-taxi', occupied: true, seed: 64, body: DAX_FILE, state: { x: 0, y: 0, z: 0, heading: 0 }, dax: true };
  // Item 11: where a button start begins ({ where: 'here' | 'ferry', s }, null for a honked race), and
  // Dax's arrival beside the player ({ plan, t, done }) before the countdown.
  let startAt = null, arrival = null, buttonAt = -1, buttonWhere = null;
  let you = createProgress();
  let view = null, loading = null;
  const gridBody = createGridBody(scene, 'riptide-spider', DAX_PAINT, undefined, vehicleSurface);
  const tag = nameTag();
  scene.add(tag);
  let gate = finishGate(route, finish, ground);
  scene.add(gate);
  // Dax's seated body: a fixed civilian (driver-takeover) placed on his car's pose each frame.
  // (also the record the player's takeover uses: a parked occupied sports car's fields, his own view)
  let takenCount = 0;
  const newRecord = () => ({ id: 'race:dax', occupied: true, seed: 64, body: DAX_FILE, tint: 3, paint: DAX_PAINT, model: RIPTIDE, state: { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0 },
    viewKey: 'race:dax:' + takenCount, stray: true, ownView: null, dax: true });
  let record = newRecord(); // (his own body, DAX_FILE: a man in his thirties, not the player's body)
  const session = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  let caption = null, count = null, banner = null, refused = 0;
  let paceBase = 1, auto = null, autoView = null, honks = 0, lastStand = null, balanceBefore = 0, pendingHorn = false, onward = false;
  const hidden = new Map();
  const log = [];
  const story = createStory({ HZ, meter, audio, $, ground, world, body, roads, scene, north: route, trafficAhead: (p) => trafficAhead(traffic?.vehicles, p), finishS: finishMetre(route), onEnd: () => onEnd?.(),
    onGrid: (p, r) => onGrid(p, r), muted: () => /[?&]mute=1\b/.test(globalThis.location?.search ?? '') });
  yieldToRacers(traffic, () => (ACTIVE.includes(state.phase) || afterField ? [...(dax ? [dax.car] : []), ...others.map((it) => it.d.car)] : []));
  // The pause and the 3, 2, 1 count-in (pause.mjs). A hidden tab stops the frame loop, so the
  // race clock stops with it; the next drawn frame pauses, and the count-in follows.
  let pause = createPause(), tabHidden = false;
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) tabHidden = true; });
  let storage = null;
  try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
  const moneyId = (raceId) => 'race:' + session + ':' + raceId + ':leg1';
  const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? COURSE.slot : 2.4);

  // ---------------------------------------------------------------- M3: boost, pickups, drift
  // (each course's cells, their view, its waypoints and its finish gate: built when it is first raced)
  const kits = new Map();
  function kitOf(c) {
    if (kits.has(c.id)) return kits.get(c.id);
    const { rows, gold } = courseCells(c), to = c.closed ? c.start + c.lapLength : c.finish;
    const cl = layoutPickups(c.route, crosswalksNear(c.route, crosswalks, c.start, to), { rows, gold, blocked: world ? (x, z) => circleBlocked(world, x, z, 1.2) : null });
    const kit = { cells: cl, pickupsView: createPickupsView(scene, cl, ground),
      waypoints: createWaypoints({ scene, route: c.route, world, ground, from: c.start, to: c.closed ? c.start + c.lapLength : c.finish, camera, laps: c.laps, lapLength: c.closed ? c.lapLength : 0 }),
      gate: c.id === courses[0].id && kits.size === 0 ? gate : finishGate(c.route, c.closed ? c.start : c.finish, ground) };
    if (kit.gate !== gate) scene.add(kit.gate);
    kits.set(c.id, kit);
    return kit;
  }
  let { cells, pickupsView, waypoints } = kitOf(course);
  let pickups = createPickups(cells);
  const fx = createRaceFx(scene, camera, ground, { surface: body?.surface ?? null, roads, puddleAt });
  // (the race frame's cost: casters with nothing in the shadow camera's box cast nothing: grid-cost.js)
  const raceCost = createRaceCost({ scene, camera });
  /** The course of the next race: its route, finish, cells, waypoints and gate become the race's. */
  function useCourse(c) {
    if (c === course && route === c.route) return;
    pickupsView.update(0, false, () => false);
    waypoints.update(0, { racing: false });
    gate.visible = false;
    course = c; route = c.route; finish = c.finish;
    ({ cells, pickupsView, waypoints, gate } = kitOf(c));
    pickups = createPickups(cells);
  }
  // The field (field.mjs): the rivals besides Dax, their drawn cars, the standings and the course list.
  const farStreet = new Map(); // (the street round the rivals away from the player, a few ticks old: fieldStep; let go after the race)
  let others = [], order = null, crossedAt = new Map(), parkHold = null, dnfAfter = null;
  const fieldViews = createFieldViews({ scene, rivalView, takeover, springs, vehicleSurface, light: handheld });
  // (the cars the physics has: loose-cars.mjs; and who listens to the race's fixed step)
  const loose = createLoose(), listeners = new Set();
  const standingsHud = createStandingsHud();
  const records = createRaceRecords(storage); // (the player's best time and place per course: records.mjs)
  const openingPrize = createOpeningPrize(storage); // (the opening race's $1,000, once per player: opening-prize.mjs)
  const daxIntro = createDaxIntro(storage); // (who Dax is, under his name the first times, and his word at Go of the first opening race: dax-intro.mjs)
  const menu = createCourseMenu({ onPick: (id) => pickCourse(id), records });
  let pendingPick = null, lastCar = null;
  // Presentation only. No clock, stake, achievements or traffic changes before the player commits.
  let preview = null;
  function previewOpening() {
    const c = opening;
    if (!c || preview || state.phase !== 'idle') return;
    const seed = seedOf(session + ':' + (state.raceId + 1));
    const field = createField(c, { seed, order: orderFor(c, seed, entries.length), ground, tireHeight: body?.tireHeight, world, entries });
    preview = { leader: field[0].d, others: field.slice(1), field, seed };
    ensureView();
    fieldViews.prepare(preview.others, true);
    kitOf(c); // (its markers, its gate and what lies on its street, out of sight: not in the moment of the press)
  }
  /** Behind the loading photo all of its cars get their own bodies, as the race will have them (it takes the same field: the seed says so). */
  function previewAll() { if (preview) fieldViews.prepare(preview.others); }
  // The unseen ticks behind the start menu (field-trial.mjs): main.js asks for one a frame once the city is complete. The
  // grid's cars drive on a copy of their own, with the street's obstacles round them as in the race; the picture keeps the
  // cars standing. Once measured, a field too big for this computer is put on the grid at its new size, behind the menu.
  let trialList = null;
  function trialField() {
    if (trial.done() || askedCars !== null || FRAMES.length >= FIELD_FRAME.least || state.phase !== 'idle' || !preview || !opening || !body?.obstacles) return;
    const c = opening;
    if (!trialList) {
      const order = orderFor(c, preview.seed, preview.field.length);
      const slot = gridSlots(c, preview.field.length + 1)[order.player];
      trialList = { list: preview.field.map((it) => ({ ...it })), viewer: { x: slot.x, z: slot.z } };
    }
    const obstacles = (point) => (body.obstacles(point) ?? []).filter((o) => !o.dax);
    const t0 = performance.now();
    const r = stepRivals(trialList.list, { route: c.route, world, dt: 1 / HZ, racing: true, hold: false, finish: c.finish, gates: c.gates, targetOffset: (s) => c.route.lane(s) - (c.route.street(s).oneway ? COURSE.slot : 2.4),
      boostSpots: c.boostSpots ?? [], feel: body.feel ?? null, tireHeight: body.tireHeight ?? (() => 0), ground, player: null, viewer: trialList.viewer,
      obstacles, people: (point) => obstacles(point).filter((o) => o.person) });
    trial.feed(performance.now() - t0, trialList.list.length);
    trialList.list = r.list;
    if (!trial.done()) return;
    trialList = null;
    trialSize = fieldSizeForTrial(trial.perCar(), handheld, kept);
    keepSize(trialSize);
    const size = sizeNow();
    if (size === entries.length + 1) return;
    entries = fieldOf(size);
    preview = null;
    previewOpening();
  }
  let gridPose = null; // (the player's grid slot this race: where R puts the car on the grid and in the countdown)
  // (the daily shift's race is run for the $1,000 stake against Dax and the purse on every course: no
  // ladder prize, and its cards and notices say so)
  let daxStake = false, pendingDaxStake = false;
  /** The ladder level this race is run for, or 0 (a course off the ladder, or a race for Dax's stake). */
  const levelNow = () => raceLevel(course, daxStake);
  let worldPick = null;
  /** False for an opening race started again without its finish reward (restartOpening). */
  let openingPays = true;
  /** A course picked from the list: the race starts there (the grid at its start; far away, the player is taken there). */
  function pickCourse(id, staged = false, openingRun = false, forDax = false) {
    if (state.phase !== 'idle' && state.phase !== 'offered') return false;
    const picked = courses.find((c) => c.id === id);
    if (picked && !courseReady(picked)) { worldPick = { args: [id, staged, openingRun, forDax], rematch: null }; return false; }
    worldPick = null;
    pendingDaxStake = forDax;
    pendingPick = id;
    startAt = { where: staged ? 'here' : 'grid', course: id };
    const r = startNow(state, null, staged, openingRun, seen());
    state = r.state;
    handle(r.events, lastCar);
    return state.phase === 'grid' || state.phase === 'countdown';
  }
  let lastHit = null, prevLateral = 0, prevCar = null, scuffs = null, tires = null;
  const CAR_REACH = 2.3;
  const boostHud = createBoostHud($);
  // (the NOS bottles: the flash, the bottle that flies to the meter, and the first-race hint)
  const nosHint = createNosHint({ hud: boostHud, fx, ground, storage });
  // The Start race pop-up the first times, the key named per device, and the gamepad's View button.
  const startHint = createStartHintView({ storage });
  let car3 = createRaceCar(0); // the player's drift and meter
  // The NOS outside a race (street-nos.mjs): its own meter; streetOn: the player drives by hand with no race tune.
  let street = createStreetNos(), streetOn = false, streetPhase = 0, empties = 0, streetDrift = createDrift();
  const meterNow = () => (streetOn && !tuneOn ? street : car3.boost);
  /** A press on an empty meter: nothing for the car, and the bottles flash red. */
  function dryPress() { empties++; boostHud.empty(); }
  /**
   * Outside a race, each car step: `input` as driven by hand, or null (a race, Ride along, on foot). `held`: the drift button.
   * Returns { nos (the burst's phase for carLimits: 0, 1, 2), tune (while the car drifts: the race's held drift, or null) }.
   */
  function streetNos(input, car, { held = false, vehicle = 'taxi', dt = 1 / HZ } = {}) {
    streetOn = Boolean(input);
    if (!streetOn) {
      streetPhase = 0;
      if (firing(street)) street = { ...street, t: -1, reserve: 0, queued: false };
      if (streetDrift.phase !== 'off') streetDrift = createDrift();
      return { nos: 0, tune: null };
    }
    // (the bottles left over from a race are his)
    if (car3.boost.units > street.units && !firing(street)) street = { ...street, units: car3.boost.units };
    if (car3.boost.units > 0) car3 = { ...car3, boost: createBoost(0) };
    const braking = input.throttle < 0;
    const r = stepStreetNos(street, input.boost, Math.hypot(car.speed ?? 0, car.lateral ?? 0), dt, input.throttle < -.5 || (input.brake > .5 && !held));
    street = r.nos; streetPhase = r.phase;
    for (const e of r.events) if (e.type === 'empty') dryPress();
    // The drift button at speed holds the race's drift (drift.mjs): the tail steps out and the front points along the road.
    const d = stepDrift(streetDrift, { held, steer: input.steer ?? 0, throttle: input.throttle ?? 0, brake: braking ? -input.throttle : 0, speed: car.speed ?? 0, car, wallSin: wallSinOf(car), reward: 'push' }, dt);
    streetDrift = d.drift;
    if (d.gain > 0 && street.units < BOOST.pip * BOOST.rack) street = gainBoost(street, d.gain, 'drift');
    if (!d.cmd) return { nos: streetPhase, tune: null };
    const tune = PLAYER_TUNES[carClass(vehicle)];
    const thrust = streetPhase === 2 ? BOOST.punch : streetPhase === 1 ? BOOST.thrust : 0;
    return { nos: streetPhase, tune: { ...tune, drift: d.cmd, thrust, drive: Math.max(tune.drive, thrust) } };
  }
  const driftNow = () => (streetOn && !tuneOn ? streetDrift : car3.drift);
  let launch = createLaunch();
  let tuneOn = false, practice = false, raceVisible = false;
  let slipSeconds = 0, slipNoticeAt = -Infinity, nearCount = 0, nearMemory = new Map(), lastBodies = [];
  const speeds = new Float64Array(HZ); // the player's speed over the last second, for the rolling respawn
  let graceUntil = -1, respawns = 0;
  // Help for a car that is stuck or off the course (drive notes 2026-11-29, item 1): course.mjs raceHelp.
  let help = createHelp();
  const stats = { bursts: 0, kicks: 0, best: 0, driftSeconds: 0, gained: {}, launch: null, daxCells: 0, daxBursts: 0, daxHits: 0, daxSpins: 0, daxResets: 0, steals: 0, rivalResets: [], catchUp: 0 };
  // The race moves (moves.mjs): what the player's car did since the last step, the push this tick, the last stretch's word.
  // (the last tick a trainer rider asked for his race (trainerRace): the field races him honestly, field.mjs rivalDrive)
  let honestUntil = -1;
  // (a trainer rider who raced with the race steering keeps it after the line, at an easy pace along the run-out, to a stop
  //  near its end: issue 872. after: { route, s } from the finish until the next grid, another course, or 25 m off it)
  let trainerAfterRun = null;
  let moves = createMoves(), moveKick = 0, spunNow = [], touchedRival = false, boostFired = null, lastStretch = false;
  function resetM3() {
    moves = createMoves(); moveKick = 0; spunNow = []; touchedRival = false; boostFired = null; lastStretch = false;
    pickups = createPickups(cells);
    car3 = createRaceCar(0);
    launch = createLaunch();
    slipSeconds = 0; nearCount = 0; nearMemory = new Map(); graceUntil = -1; respawns = 0; help = createHelp();
    Object.assign(stats, { bursts: 0, kicks: 0, best: 0, driftSeconds: 0, gained: {}, launch: null, daxCells: 0, daxBursts: 0, daxHits: 0, daxSpins: 0, daxResets: 0, rivalResets: [], catchUp: 0 });
  }
  // (the opening race: little to read, owner 2026-12-24. The bottles by the speed flash; only the last stretch is said in words)
  function pay(kind, text, level) { if (course.opening && kind !== 'stretch') boostHud.flash(); else boostHud.pay(kind === 'stretch' ? 'move' : kind, text, level); }
  /** One tick of the race moves: the boost they pay, the slingshot's push, and their words on the HUD. */
  function moveTick(car, wake, walker, dt) {
    if (walker) { moves = settleMoves(moves); moveKick = 0; }
    else {
      const m = stepMoves(moves, { tick: state.tick, sinceGo: (state.tick - state.startTick) / HZ, wake, speed: car.speed, grounded: car.grounded !== false, upright: upright(car),
        crash: !touchedRival && car.sinceContact === 0 ? car.impactSpeed ?? 0 : 0, order: lastOrder, spun: spunNow, boost: { fired: boostFired, firing: firing(car3.boost) } }, dt);
      moves = m.moves; moveKick = m.kick;
      for (const e of m.events) {
        if (e.units) gain(e.units, 'moves');
        const f = RIVALS.get(e.key);
        pay('move', moveText(e, f?.name.split(' ')[0]));
        if (e.type !== 'pass' || e.units) audio()?.raceChime?.('move');
      }
      if (!lastStretch && finish - you.best < 400) { lastStretch = true; pay('stretch', 'Last quarter mile'); }
    }
    spunNow = []; touchedRival = false; boostFired = null;
  }
  function gain(units, source) { car3 = { ...car3, boost: gainBoost(car3.boost, units, source) }; }
  // The boost's own fire, speed lines and kick of the camera for a moment outside a race, with nothing in the meter
  // (a mission pushes the car: main.js act.boost). flare: { t: s since it began, until: s }.
  let flare = null;
  const shownBoost = (b) => (flare && !tuneOn ? { ...b, t: flare.t, fresh: true } : b);

  function ensureView() {
    if (view || loading) return loading;
    loading = createView().then(async (v) => {
      v.setVisible(false);
      v.setPaint(DAX_PAINT);
      const wait = prepareRaceBody(v.body);
      if (wait) await wait;
      // (his simple body goes along until this one was drawn whole)
      whenDrawn([viewRoot(v)].filter(Boolean), () => gridBody.release());
      view = v;
      record.ownView = v;
      v.setVisible(ACTIVE.includes(state.phase) && dax !== null);
      if (dax) takeover?.seat(record, v.cabin);
      loading = null;
      return v;
    }).catch((error) => { console.warn('Dax car unavailable', error); loading = null; });
    return loading;
  }
  // The race corridor is a closed course in M1: traffic cars within 30 m of the route leave the
  // street for the race and come back where they were afterwards.
  // (race-traffic.mjs: thinned by half, the start and the pinch kept clear; the rest stays in the race)
  const clearStreet = (car, all = false) => { if (!trailerTraffic) clearCourse(traffic, hidden, car, course, { route, finish, all }); };
  // The race is over, and some of its cars are still in view: they stand there until they are not (after-race.mjs).
  let afterField = 0; // (how many cars the race had: a few that are left still behave as the big field they were)
  const seenCar = (c) => mayBeSeen(camera ? lookFrom(camera) : null, c);
  /** Dax's own car, at rest in the player's view, with nobody else in it. */
  const daxStays = () => Boolean(dax && view && !stolen && !record.taken && !inTaxi && !daxOut && !daxGone && !daxPin && !loose.has('race:dax') && seenCar(dax.car));
  function daxLeaves() {
    dax = null;
    // (a car the player has taken stays the player's: its view is the player's ride now)
    if (view && !stolen) view.setVisible(false);
    if (!stolen) takeover?.unseat(record);
    tag.visible = false;
  }
  /** While no race is on: the cars that are left go one by one, each when the player can not see it. */
  function clearAfterRace() {
    if (!afterField) return;
    others = staying(others, { seen: seenCar, loose });
    if (dax && !daxStays()) daxLeaves();
    if (dax || others.length) return;
    afterField = 0; farStreet.clear(); fieldViews.hideAll();
  }
  function restoreCourse() {
    traffic?.open?.();
    if (traffic?.putBack) traffic.putBack(hidden);
    else for (const [v, c] of hidden) if (!v.taken) v.state = c;
    hidden.clear();
  }
  function say(who, text) {
    const ticks = Math.round((2.6 + text.length * 0.045) * HZ);
    // (few words on the screen: a line that is heard is not written there too; and words with no recording never cover the
    // words of a voice that is on the air: story-voices)
    const guest = caption?.guest && state.tick < caption.until, heard = story.said(who, text, state.tick);
    if (heard || !guest) caption = { who, text, until: state.tick + ticks, heard };
  }
  /** A line that others speak (story-voices): the race's caption shows it. text '': the speaker's name alone. */
  function showLine(who, text, seconds) {
    caption = { who, text, until: state.tick + Math.round(seconds * HZ), guest: true };
  }
  /** Words of the race are up. */
  const lineUp = () => Boolean(caption && !caption.guest && state.tick < caption.until);
  /** Its voice is over: the caption goes with it. */
  function hideLine() { if (caption?.guest) caption = null; }
  /** A line of the race story's script for an event (story.js), said when the voice queue allows. */
  function tell(trigger, hit = null) { const t = story.line(trigger, state.tick, state.tick, { cab: body?.cab?.() ?? true, hit }); if (t) say('Dax', t); }
  function handle(events, car) {
    for (const e of events) {
      log.push({ type: e.type, tick: state.tick, ...(e.winner ? { winner: e.winner } : {}), ...(e.leader ? { leader: e.leader } : {}) });
      if (log.length > 60) log.shift();
      switch (e.type) {
        case 'caption': {
          const text = state.phase === 'banner' && e.who === 'Dax' ? lineAtTheEnd(e.text, fieldResult?.stake ?? true) : e.text;
          if (text && !(rematch && rematch.rival !== 'dax' && e.who === 'Dax')) say(e.who, text);
          break;
        }
        case 'offer': ensureView(); break;
        case 'accept':
          gridPose = null;
          // (after a car taken from him Dax has a new one: a new record and a new view)
          if (stolen) { record = newRecord(); view = null; loading = null; stolen = null; }
          afterField = 0; // (the new grid takes the last race's cars)
          daxOut = false; swap = null; leaveTaxi();
          ensureView();
          resetM3();
          balanceBefore = meter.read().cents;
          // (the course of this race: the one picked from the list; a rematch, the same course again; else the Ferry Building to the Marina)
          useCourse(courses.find((c) => c.id === nextCourseId({ pick: pendingPick, rematch: e.rematch, current: course?.id, fallback: null })) ?? courses[0]);
          pendingPick = null;
          if (!e.rematch) daxStake = pendingDaxStake;
          pendingDaxStake = false;
          you = createProgress(course.start);
          banner = null; count = null; lastStand = null;
          if (car) clearStreet(car, true);
          break;
        case 'grid': {
          // The field on the grid (field.mjs): in rows at the course's start line, the player's slot
          // drawn from the middle rows, Dax and the others in the rest; the player is put on it.
          // A test drive can replay a particular grid and rival decisions from the field table.
          const seed = seedOf(auto?.seed ?? (session + ':' + state.raceId));
          // (a rematch: the rival alone beside the player on the front row; without Dax his car stays away)
          const solo = Boolean(rematch && rematch.rival !== 'dax');
          entries = entriesNow();
          fieldCut = !rematch && cutFor(entries.length);
          order = rematch ? { player: 0, rivals: [1] } : orderFor(course, seed, entries.length);
          const gridCourse = trailerGridStart === null ? course : { ...course, start: trailerGridStart };
          // (the cars that stand behind the start menu already are this race's own: the same course, seed and order)
          const field = preview?.seed === seed && gridCourse === opening && !rematch && preview.field.length === entries.length ? preview.field : createField(gridCourse, { seed, order, ground, tireHeight: body?.tireHeight, world, entries: rematch ? FIELD.filter((f) => f.id === rematch.rival) : entries });
          dax = solo ? null : field[0].d;
          others = solo ? field : field.slice(1);
          loose.clear();
          fieldViews.prepare(others);
          if (dax) record.state = dax.car;
          const slot = gridSlots(gridCourse, field.length + 1)[order.player];
          gridPose = { x: slot.x, z: slot.z, heading: slot.heading, y: ground(slot.x, slot.z) };
          onGrid(gridPose, course.north ? north : route);
          clearStreet(gridPose, true); // (the view goes to the grid with the player)
          you = { ...createProgress(slot.s) };
          crossedAt = new Map(); dnfAfter = null; fieldResult = null;
          arrival = null;
          if (view && dax) { view.setVisible(true); takeover?.seat(record, view.cabin); }
          gate.visible = true;
          // People in the parks step off the course for the race (field-game.js holdParkGroups), and the
          // streetcars and cable cars that would enter it wait short of it (rail-hold.mjs).
          parkHold?.restore();
          parkHold = holdParkGroups(parkLife?.(), course);
          body?.rails?.(railHoldFor(course));
          // (the opening race: no kerb-parked car on its street, race-traffic.mjs courseKeepOut; they stay
          // away after it, so none pops back in beside the finish)
          // (the other courses: the same for a big field; for eight cars none beside the grid, which takes the whole street)
          body?.kerbCars?.(raceKeepOut(course, gridSlots(gridCourse, field.length + 1), field.length >= CHASE.cars));
          // (a sculpture in the roadway of the course is away for the race)
          body?.art?.((x, z) => onCourse(course, x, z));
          break;
        }
        case 'honk':
          honks++;
          signalStart(cues.countdown[e.n - 1], TIMING.honkGap);
          break;
        case 'go':
          signalStart(cues.go, HZ);
          // (a new player hears who Dax is and what is at stake, once: issue 717)
          if (state.openingRun && !rematch) {
            const t = daxIntro.intro(openingPays && !openingPrize.paid());
            // (the race's own lines wait their gap after it, so it can be read to the end: state.mjs raceLine)
            if (t) { say('Dax', t); state = { ...state, lineAt: state.tick }; }
          }
          raceFrames = createFrameSummary();
          track('race_start', { course: course.id, rematch: Boolean(rematch) }); break;
        case 'restart': count = null; launch = createLaunch(); break;
        case 'finish': {
          // The field's order at the line, and what it pays (settle.mjs: stake, purse by position, no money on a rematch).
          const finalOrder = fieldStandings(fieldCars());
          const settled = settleFinish({ event: e, order: finalOrder, openingRun: state.openingRun, openingPays, openingPaid: state.openingRun && openingPrize.paid(true), rematch, moneyId: moneyId(e.raceId), level: levelNow(), cut: fieldCut });
          const { position, won, purseCents: purse } = settled;
          if (rematch) rematch = settled.rematch;
          if (settled.stake) Promise.resolve(meter.adjust(settled.stake.id, settled.stake.cents)).catch(() => {});
          track('race_finish', { course: course.id, rematch: Boolean(rematch), won, how: e.how, position, field: finalOrder.length, seconds: e.seconds });
          const frames = finishSummary(raceFrames, e.how, pageQuality.cinema ? 'cinema' : pageQuality.level); // (none for a race left: issue 816 eval 9)
          if (frames) track('race_frames', frames);
          raceFrames = createFrameSummary();
          emitGameEvent('race', { course: course.id, rematch: rematch?.rival ?? null, won, how: e.how, position, field: finalOrder.length, seconds: e.seconds, opening: Boolean(state.openingRun) });
          try { progress()?.raceFinished?.({ id: session + ':' + e.raceId, order: finalOrder, position, how: e.how, course: course.id, rematch: rematch?.rival ?? null }); }
          catch (error) { console.warn('Race progress', error); }
          const award = settled.reward ?? settled.purse;
          if (award) Promise.resolve(meter.adjust(award.id, award.cents)).catch(() => {});
          if (settled.reward) openingPrize.pay();
          fieldResult = { order: finalOrder, cars: new Map(fieldCars().map((c) => [c.key, c])), rows: new Map(standingRows().map((r) => [r.key, r])), position, purse, course: course.name, reward: settled.rewardCents, how: e.how,
            openingFinish: Boolean(state.openingRun) && e.how === 'line', // (the $1,000 or, once it is paid, the purse: opening-prize.mjs)
            level: settled.prizeCents === undefined ? 0 : levelNow(), prize: settled.prizeCents ?? null, stake: Math.abs(settled.stake?.cents ?? 0) === STAKE_CENTS };
          fieldResult.seconds = crossedAt.get('player') ?? null; // (null: the player did not finish)
          // (a finished race of the player's own, the opening race too: not a rematch)
          if (!rematch) {
            fieldResult.best = records.finished(course.id, { seconds: fieldResult.seconds, place: position });
            fieldResult.next = !state.openingRun && levelNow() ? nextUp(listed, course, position) : null;
          }
          // (a car still short of the line: its time at the line, at the player's speed)
          const lineAt = crossedAt.get('player'), v = Math.max(8, Math.hypot(lastDrawn?.speed ?? 20, lastDrawn?.lateral ?? 0));
          const photo = e.how === 'forfeit' || lineAt === undefined ? null : photoFinish(fieldCars().map((c) => [c.key, { at: c.at ?? lineAt + Math.max(0, finish - c.best) / v }]));
          banner = {
            won, how: e.how, seconds: e.seconds,
            text: state.openingRun ? (settled.rewardCents ? 'You earned $1,000' : e.how !== 'line' ? 'Race unfinished' : !openingPays ? 'Race finished'
              : ordinal(position) + ' of ' + finalOrder.length + '.' + (purse ? ' Purse +$' + (purse / 100).toFixed(0) + '.' : ''))
              : ordinal(position) + ' of ' + finalOrder.length + '. ' + (rematch ? (won ? 'You won the rematch.' : 'Rematch lost.')
              : settled.prizeCents !== undefined ? prizeResult(settled.prizeCents)
              : resultLine({ won, how: e.how, playerInDaxCar: Boolean(stolen), daxInTaxi: inTaxi })) + (purse ? ' Purse +$' + (purse / 100).toFixed(0) + '.' : '') + (photo ? ' Photo finish: ' + Math.abs(photo.by).toFixed(2) + ' s.' : ''),
          };
          count = null;
          // (the Presidio chase follows the line on the north course: story.js)
          // (not with Dax off the course: race test daxGone, he wrecked in an earlier scene)
          if (course.north && e.how !== 'forfeit' && dax && !daxOut && !daxGone && !inTaxi && !stolen) story.arm({ won });
          break;
        }
        case 'end':
          gridPose = null;
          story.cancel();
          car3 = settleRaceCar(car3);
          restoreCourse();
          banner = null; count = null; startAt = null; arrival = null; swap = null;
          afterField = others.length + (dax ? 1 : 0);
          if (!daxStays()) daxLeaves();
          leaveTaxi();
          others = staying(others, { seen: seenCar, loose });
          order = null; loose.clear(); standingsHud.hide(); rematch = null;
          clearAfterRace();
          parkHold?.restore(); parkHold = null;
          body?.rails?.(null);
          body?.art?.(null);
          if (!course.north) onEnd?.();
          gate.visible = false;
          break;
        case 'result': banner = null; break;
        case 'lead': tell(e.leader === 'dax' ? 'heOvertakes' : 'youOvertake'); break;
        case 'cancelled': break;
        case 'withdrawn': case 'declined': break;
        default: break;
      }
    }
  }

  /** Dax's car is in the race (on the grid to the result) and is his own (not staged or taken), or the player's taxi he took. */
  const daxDriving = () => Boolean(dax) && !daxGone && !daxPin && !loose.has('race:dax') && (inTaxi || (!record.taken && !stolen));
  /** Dax is out of his car and in the taxi: the taxi's pose is his car's (main.js draws it), and his body sits in it. */
  function enterTaxi(car) {
    inTaxi = true;
    taxiRecord.occupied = true;
    taxiRecord.state = car;
    const cab = body?.taxi?.view;
    if (cab?.cabin) { takeover?.seat(taxiRecord, cab.cabin); takeover?.stage(taxiRecord, cab); }
  }
  function leaveTaxi() {
    if (!inTaxi) return;
    inTaxi = false;
    // (he gets out where he stopped: the taxi stands there for the player, at rest)
    const c = taxiRecord.state;
    if (c) body?.taxi?.set?.({ ...c, speed: 0, lateral: 0, yawRate: 0 }, springs({ ...c, speed: 0, lateral: 0, yawRate: 0 }));
    takeover?.unstage(taxiRecord);
    taxiRecord.occupied = false;
    takeover?.unseat(taxiRecord);
  }
  const daxSpeed = () => (dax ? Math.hypot(dax.car.speed, dax.car.lateral ?? 0) : 0);
  /**
   * One tick of Dax's car. `car`: the player's car; `walker`: the player on foot (a person he never
   * drives at; the player's car then stands where it was left, a solid car in his way).
   */
  /** The cells a rival can see on this course (one lap's, met again on the next lap). */
  function rivalCells(d) {
    if (state.phase !== 'racing') return [];
    if (!course.closed) return readyCells(cells, pickups, state.tick, d.progress.s);
    const L = course.lapLength, k = Math.floor((d.progress.s - course.start) / L);
    return readyCells(cells, pickups, state.tick, d.progress.s - k * L).map((c) => ({ ...c, s: c.s + k * L }));
  }
  /**
   * One tick of the field: Dax (while he drives a car of his) and the six others, each meeting the
   * others and the player (field.mjs stepRivals). `walker`: the player on foot (a person nobody drives
   * at; the player's car then stands where it was left, a solid car in their way).
   */
  function fieldStep(car, walker, near, dt) {
    const phase = state.phase;
    const list = [];
    if (daxDriving() || (dax && loose.has('race:dax'))) list.push(looseItem(loose, { key: 'race:dax', entry: FIELD[0], d: dax }));
    // (the trailer's rivals on a script are stepped by it: race test fieldPin)
    if (!fieldPin) for (const it of others) list.push(looseItem(loose, it));
    if (!list.length) return;
    const playerOn = phase === 'racing' && near ? carView('player', walker ? { ...car, speed: 0, lateral: 0 } : car, near) : null;
    const split = (point) => {
      const out = [], people = [];
      for (const c of body?.obstacles?.(point) ?? []) { if (c.dax) continue; if (c.person) people.push(c); out.push(c); }
      // (the street's cars further ahead, so a rival goes round them at race speed: race-traffic.mjs)
      out.push(...trafficAhead(traffic?.vehicles, point));
      if (walker) { people.push(walker); out.push(...carCircles(car)); }
      return { out, people };
    };
    // (the street round each rival, once a tick: its obstacles, the people among them, and the player on foot)
    const cache = new Map();
    // (round a rival away from the player: one answer for each 4 m of street, up to `old` ticks old, field.mjs OLD)
    const roundFar = (point, old) => {
      const k = Math.round(point.x / 4) + ',' + Math.round(point.z / 4);
      let kept = farStreet.get(k);
      if (!kept || state.tick - kept.tick >= old || state.tick < kept.tick) {
        if (farStreet.size > 200) farStreet.clear();
        farStreet.set(k, kept = { tick: state.tick, ...split({ x: Math.round(point.x / 4) * 4, z: Math.round(point.z / 4) * 4 }) });
      }
      return kept;
    };
    const around = (point, old = 0) => { if (old) return roundFar(point, old); const k = point.x.toFixed(2) + ',' + point.z.toFixed(2); if (!cache.has(k)) cache.set(k, split(point)); return cache.get(k); };
    // (gates: the course's own, so a rival counts its laps and its finish on every course)
    const spread = spreadOn(you.best - course.start, leaderGone(course, list));
    const drive = (it) => rivalDrive(course, it, { leadM: it.d.progress.best - you.best, speed: Math.hypot(it.d.car.speed, it.d.car.lateral ?? 0), left: finish - it.d.progress.best, mean: (you.best - course.start) / Math.max(1, (state.tick - state.startTick) / HZ), base: paceBase, spread, honest: state.tick <= honestUntil });
    const r = stepRivals(list, { ...(afterField ? { pack: afterField >= CHASE.cars } : null), route, world, dt, racing: phase === 'racing', hold: phase === 'grid' || phase === 'countdown', finish, gates: course.gates, targetOffset,
      done: (it) => crossedAt.has(it.key), viewer: { x: car.x, z: car.z },
      boostSpots: course.north ? DAX_BOOST.at : course.boostSpots ?? [], feel: body?.feel ?? null, tireHeight: body?.tireHeight ?? (() => 0), ground, player: playerOn, finished: phase === 'banner' || phase === 'result' || afterField ? carView('player', car, route.nearest(car.x, car.z, you?.s)) : null,
      people: (point, old) => around(point, old).people, obstacles: (point, old) => around(point, old).out,
      // (a course's own pace: the field's speed on its streets, against the player's car, courses.mjs)
      pace: (it) => drive(it).pace,
      // (behind the player they chase, so a big field stays in the mirror)
      chase: (it) => (crossedAt.has('player') ? 0 : drive(it).chase),
      leadS: (it) => (it.d.progress.best - you.best) / 20, cells: (it) => rivalCells(it.d) });
    for (const it of r.list) {
      if (it.key === 'race:dax') {
        dax = it.d;
        if (inTaxi) { taxiRecord.state = dax.car; body?.taxi?.set?.(dax.car, dax.susp); }
        else record.state = dax.car;
      }
    }
    if (!fieldPin) others = r.list.filter((it) => it.key !== 'race:dax').map(({ loose: _, out: __, ...it }) => it);
    for (const e of r.events) {
      if (e.type === 'reset' && stats.rivalResets.length < 60) stats.rivalResets.push({ key: e.key, why: e.why ?? 'stuck', ...e.at });
      if (e.key !== 'race:dax') continue;
      if (e.type === 'burst') stats.daxBursts++;
      if (e.type === 'reset') stats.daxResets++;
      if (e.type === 'mistake') log.push({ type: 'dax-mistake', kind: e.kind, tick: state.tick });
      if (e.type === 'missed-turn') log.push({ type: 'dax-missed-turn', s: e.s, tick: state.tick });
      if (state.phase === 'racing') { if (e.type === 'burst') tell('heBoosts'); if (e.type === 'mistake') tell('heSlips'); if (e.type === 'wall' && e.speed > 6) tell('heCrashes'); }
    }
    stats.rivalHits = (stats.rivalHits ?? 0) + r.hits.length;
  }
  /** Every car in the race for the standings: { key, name, colour, best, at, player }. */
  function fieldCars() {
    const out = [{ key: 'player', name: 'You', colour: '#ffd23a', best: you.best, at: crossedAt.get('player') ?? null, player: true }];
    // (a Dax off the course (race test daxGone: he wrecked in an earlier scene) is not in the standings)
    if (dax && !daxGone) out.push({ key: 'race:dax', name: FIELD[0].name, colour: FIELD[0].paint, out: isOut(loose, 'race:dax'), best: daxOut ? Math.min(dax.progress.best, finish - 1) : dax.progress.best, at: crossedAt.get('race:dax') ?? null });
    for (const it of others) out.push({ key: it.key, name: it.entry.name, colour: it.entry.paint, out: isOut(loose, it.key), best: it.d.progress.best, at: crossedAt.get(it.key) ?? null });
    return out;
  }
  let lastOrder = null, fieldResult = null, fieldHiddenForTest = false, costOffForTest = false;
  /** The standings for the HUD: [{ key, name, colour, player, gapS (s behind the leader), done }]. */
  function standingRows() {
    if (!dax && !others.length) return [];
    const cars = fieldCars(), byKey = new Map(cars.map((c) => [c.key, c]));
    const keys = fieldStandings(cars), lead = byKey.get(keys[0]);
    const v = Math.max(8, Math.hypot(lastDrawn?.speed ?? 20, lastDrawn?.lateral ?? 0));
    return keys.map((k, i) => {
      const c = byKey.get(k);
      const gapS = i === 0 ? null : c.at !== null && lead.at !== null ? c.at - lead.at : Math.max(0, (lead.best - c.best) / v);
      return { key: k, name: c.name, colour: c.colour, player: Boolean(c.player), gapS, done: c.at !== null, out: Boolean(c.out) };
    });
  }
  /** The bodies a near miss can count: vehicles among the car's obstacles (main.js), and Dax. */
  function nearBodies() {
    const out = new Map();
    for (const c of lastBodies) {
      const b = c.body;
      if (!b?.key || c.person || b.breakSpeed !== undefined || out.has(b.key) || b.key.startsWith('kerb-')) continue; // (a kerb car is no near miss: every street is lined with them)
      out.set(b.key, { key: b.key, x: b.x ?? c.x, z: b.z ?? c.z, vx: b.vx ?? 0, vz: b.vz ?? 0, heading: b.box?.heading ?? 0, hl: b.box?.hl ?? c.r, hw: b.box?.hw ?? c.r });
    }
    if (daxDriving()) { const b = daxBody(dax); out.set('dax', { key: 'dax', x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, vx: b.vx, vz: b.vz }); }
    return [...out.values()];
  }
  /**
   * One sim tick. ctx: { car, horn (rising edge), blocked, driving, throttle (the player's own), touch,
   * dt, walker (the player on foot, or null) }.
   */
  let autoGas = false, lastBlocked = null;
  function tick({ car, horn = false, blocked = null, driving = false, throttle = 0, touch = false, dt = 1 / HZ, walker = null, worldReady = undefined }) {
    autoGas = touch;
    onward = drivesOn(Math.hypot(car?.speed ?? 0, car?.lateral ?? 0), throttle);
    const input = { horn: horn || pendingHorn, blocked, driving };
    lastBlocked = blocked;
    pendingHorn = false;
    speeds[state.tick % HZ] = Math.hypot(car.speed, car.lateral ?? 0);
    // (the player's car met a wall or a car on the last step: sparks off the side that went into it)
    // (impactSpeed stays from the first touch: a car that then slides sparks by its speed, one held still against a wall not at all)
    const freshHit = car.hits !== prevCar?.hits, sliding = Math.hypot(car.speed, car.lateral ?? 0);
    const sparking = freshHit ? car.impactSpeed ?? 0 : sliding > 3 ? Math.min(car.impactSpeed ?? 0, sliding * .3) : 0;
    if (!walker && car.sinceContact === 0 && sparking > 1) lastHit = { side: Math.sign(prevLateral) || Math.sign(car.yawRate ?? 0) || 1, speed: sparking, ...hitBetween(prevCar, car), tick: state.tick };
    if (!walker && state.phase === 'racing' && car.sinceContact === 0 && (car.impactSpeed ?? 0) > 6) tell('youCrash', nearBodies().some((q) => Math.hypot(q.x - car.x, q.z - car.z) < 5.5) ? 'car' : null);
    prevLateral = car.lateral ?? 0;
    prevCar = walker ? null : car;
    // The player has taken Dax's car (the takeover's door sequence has begun): he is out of the race.
    if (dax && record.taken && !record.occupied && !stolen) {
      stolen = { at: state.tick, phase: state.phase, view };
      if (state.phase === 'racing') {
        daxOut = true;
        // (he runs for the player's taxi, if it is parked: swap.mjs)
        swap = createSwap({ x: dax.car.x, z: dax.car.z }, body?.taxi?.get?.() ?? null);
        if (swap.door) takeover?.runTo?.(record, swap.door);
      }
      say('Dax', CONTACT_LINES.stolen[(state.raceId + stats.steals) % CONTACT_LINES.stolen.length]);
      stats.steals++;
      takenCount++;
      log.push({ type: 'stolen', tick: state.tick, phase: state.phase });
      view = null; loading = null; tag.visible = false;
    }
    // The swap: he runs to the taxi's door (the takeover draws his run), gets in and races on in it.
    if (swap && swap.phase !== 'in' && swap.phase !== 'out' && state.phase === 'racing') {
      const runner = takeover?.info?.()?.runner ?? null;
      const r = stepSwap(swap, { dt, runner: runner && { x: runner.x, z: runner.z } });
      swap = r.swap;
      const taxi = body?.taxi?.get?.() ?? null;
      if (r.boarded && taxi) {
        takeover?.cancel?.();
        const tune = { ...RACE_TUNES.taxi, boostCeiling: RACE_TUNES.taxi.boostCeiling ?? BOOST.ceiling.taxi };
        dax = createDax(route, { car: { ...taxi, speed: 0, lateral: 0, yawRate: 0 }, tune, progress: dax.progress, seed: dax.seed, avoidRailMedian: dax.avoidRailMedian, ground, tireHeight: body?.tireHeight });
        daxOut = false;
        enterTaxi(dax.car);
        say('Dax', CONTACT_LINES.swapped[(state.raceId + stats.steals) % CONTACT_LINES.swapped.length]);
        log.push({ type: 'swapped', tick: state.tick });
      } else if (r.boarded) swap = { ...swap, phase: 'out' };
    }
    // Item 11: Dax's arrival on the grid: planned once the player's car stands, then driven in.
    {
      worldWait = worldReady === false && state.phase === 'grid' && state.t >= TIMING.fade; // (from there on the player is on the grid)
      if (worldWait) worldHeldTicks++;
    }
    if (state.phase === 'grid' && arrival && !arrival.done && dax && !worldWait) stepArrival(car, dt);
    input.gridReady = (!arrival || arrival.done) && !trailerGridHold && !worldWait;
    // The Presidio chase (story.js): it begins at the end of the banner; the race waits in it meanwhile.
    if (story.armed() && state.phase === 'banner' && state.t >= TIMING.banner - 2 && dax) {
      const b = story.begin({ daxSeed: dax.seed, tune: dax.tune, raceId: state.raceId });
      dax = b.dax; record.state = dax.car; banner = null;
      if (b.text) say('Dax', b.text);
    }
    if (story.chasing()) {
      if (worldReady === false) return; // (staged far from the finish line: it begins when the picture is gone)
      state = { ...state, tick: state.tick + 1 };
      const r = story.tick({ car, walker, dt, tick: state.tick });
      if (story.dax()) { dax = story.dax(); record.state = dax.car; }
      for (const t of r.say) say('Dax', t);
      raceVisible = true;
      return;
    }
    const near = state.phase === 'racing' ? route.nearest(car.x, car.z, you.s) : null;
    let leadS = 0;
    if (state.phase === 'racing') {
      you = advanceProgress(you, near, course.gates);
      // (on foot the car stands where it was left: that is not a stuck car, and nothing puts it back under the walker)
      help = walker ? createHelp() : stepHelp(help, { speed: Math.hypot(car.speed, car.lateral ?? 0), dist: near.dist, upright: upright(car) }, dt);
      const before = standings(you.best, dax ? dax.progress.best : COURSE.start, car.speed, daxSpeed());
      leadS = (before.leader === 'dax' ? 1 : -1) * before.gapS;
      fieldStep(car, walker, near, dt);
      // Pickups: the player first, then Dax (in his own car), then the others.
      // (quiet, a trailer take: no cell is taken, so no pickup flash in the frame)
      const takers = trailerQuiet ? [] : [{ who: 'player', x: car.x, z: car.z }];
      if (daxDriving() && !trailerQuiet) takers.push({ who: 'dax', x: dax.car.x, z: dax.car.z });
      for (const it of others) if (!loose.has(it.key)) takers.push({ who: it.key, x: it.d.car.x, z: it.d.car.z });
      const pk = stepPickups(pickups, takers, state.tick);
      pickups = pk.pickups;
      // (the comeback, issue 853: how far the player trails the leader of the field on the course, for a blue cell's worth)
      let leadBest = daxDriving() ? dax.progress.best : -Infinity;
      for (const it of others) if (!loose.has(it.key)) leadBest = Math.max(leadBest, it.d.progress.best);
      const behindM = Number.isFinite(leadBest) ? leadBest - you.best : 0;
      for (const t of pk.taken) {
        pickupsView.collected(t.id);
        if (t.who === 'player') {
          const units = t.type === 'gold' ? t.units : Math.max(t.units, catchUpUnits(behindM));
          audio()?.effect?.('pickup', t.type === 'gold'); gain(units, t.type === 'gold' ? 'gold' : 'cell'); pay(t.type === 'gold' ? 'gold' : 'cell', t.type === 'gold' ? 'Gold NOS · 4 bottles' : cellLine(units)); nosHint.took(t);
          if (units > t.units) stats.catchUp = (stats.catchUp ?? 0) + units - t.units;
        }
        else if (t.who === 'dax') { dax = daxGain(dax, t.units, t.type); stats.daxCells++; }
        else { const i = others.findIndex((it) => it.key === t.who); if (i >= 0) others[i] = { ...others[i], d: daxGain(others[i].d, t.units, t.type) }; }
      }
      // Slipstream: 0 to 25 m behind any car of the field and within 2 m sideways.
      const slipCars = [...(daxDriving() ? [{ key: 'race:dax', d: dax }] : []), ...others.filter((it) => !loose.has(it.key))];
      const wake = slipCars.find(({ d }) => { const n = route.nearest(d.car.x, d.car.z, d.progress.s); return inSlipstream({ s: near.s, d: near.d }, { s: n.s, d: n.d }); })?.key ?? null;
      if (wake) {
        slipSeconds += dt;
        gain(BOOST.gains.slipPerS * dt, 'slip');
        if (state.tick - slipNoticeAt > 4 * HZ) { slipNoticeAt = state.tick; pay('slip', 'Slipstream +5/s'); }
      }
      // Near misses: a vehicle passed with under 0.9 m between the bodies.
      const nm = nearMisses(car, nearBodies(), nearMemory, state.tick);
      nearMemory = nm.memory;
      for (const key of nm.keys) { nearCount++; gain(BOOST.gains.nearMiss, 'nearMiss'); pay('near', 'Near miss +5'); }
      // The line: each car's tick as it crosses. The race ends when the player crosses (the stake goes
      // to whichever of the player and Dax crossed first), or FIELD_RULES.dnf s after the first car in.
      const t = (state.tick - state.startTick) / HZ;
      if (!crossedAt.has('player') && crossed(you, finish, course.gates)) {
        crossedAt.set('player', t);
        audio()?.effect?.('finish');
      }
      if (dax && !daxOut && !loose.has('race:dax') && !crossedAt.has('race:dax') && crossed(dax.progress, finish, course.gates)) crossedAt.set('race:dax', t);
      for (const it of others) if (!loose.has(it.key) && !crossedAt.has(it.key) && crossed(it.d.progress, finish, course.gates)) crossedAt.set(it.key, t);
      if (crossedAt.size && dnfAfter === null) dnfAfter = t + FIELD_RULES.dnf;
      const youIn = crossedAt.has('player'), daxIn = crossedAt.has('race:dax');
      const daxNow = dax ? dax.progress.best : course.start;
      const stand = standings(you.best, daxNow, car.speed, daxSpeed());
      input.player = you.best; input.dax = daxOut ? Math.min(daxNow, finish - 1) : daxNow; input.gapM = stand.gapM;
      // A newcomer may trail the field. Keep their finish line and pickup available.
      const out = !state.openingRun && dnfAfter !== null && t >= dnfAfter;
      input.finished = youIn || out ? (daxIn && (!youIn || crossedAt.get('race:dax') < crossedAt.get('player')) ? 'dax' : youIn ? 'player' : (you.best >= daxNow ? 'player' : 'dax')) : null;
      lastStand = stand;
      if (finish - you.best < 400 && stand.gapS < 1) tell('close');
      lastOrder = fieldStandings(fieldCars());
      moveTick(car, wake, walker, dt);
      if (state.tick % 30 === 0) clearStreet(car);
    } else if ((dax || others.length) && (!arrival || arrival.done)) {
      // On the grid and in the count they hold; after the line they roll to a stop on their lines.
      // (behind the loading photo all 23 stand there: a step that moves none of them is made once in SLEEP_TICKS)
      if (!worldWait || !asleep || worldHeldTicks % SLEEP_TICKS === 0) {
        const cars = () => (dax ? [dax] : []).concat(others.map((it) => it.d)), before = worldWait ? cars() : null;
        fieldStep(car, walker, null, dt);
        asleep = worldWait && !stirs(before, cars());
      }
      if (afterField && state.tick % LOOK_TICKS === 0) clearAfterRace();
    }
    for (const fn of listeners) fn({ tick: state.tick, dt, phase: state.phase });
    const r = stepRace(state, input);
    state = r.state;
    // (the trailer's wreck: his car where the script has it this tick; he is out of the race)
    if (daxPin && dax) { const p = daxPin(state.tick); dax = { ...dax, prev: dax.car, car: p.car, susp: p.susp }; record.state = dax.car; }
    // (taxi-wins: the field's others where the trailer's script has them this tick; their counted metres follow)
    if (fieldPin && others.length) others = others.map((it) => {
      const p = fieldPin(it.key, state.tick);
      if (!p) return it;
      const near = route.nearest(p.car.x, p.car.z, it.d.progress.s);
      return { ...it, d: { ...it.d, prev: it.d.car, car: p.car, susp: p.susp ?? it.d.susp, lastBrake: p.brake ?? 0, progress: advanceProgress(it.d.progress, near, course.gates) } };
    });
    handle(r.events, car);
    // The launch (race plan 2.1): the throttle from the countdown into the first ticks after Go.
    const rel = state.phase === 'countdown' ? state.t - GO_TICK : state.phase === 'racing' ? state.tick - state.startTick : null;
    if (rel !== null && (rel <= LAUNCH.after + 1 || launch.spinLeft > 1e-9)) {
      const l = stepLaunch(launch, { rel, throttle, touch }, dt);
      launch = l.launch;
      for (const e of l.events) {
        if (e.type === 'bonus') { gain(BOOST.gains.launch, 'launch'); stats.launch = 'bonus'; pay('launch', 'Launch +25'); }
        if (e.type === 'spin') { stats.launch = 'wheelspin'; pay('launch', 'Wheelspin · too early'); }
      }
    }
    raceVisible = ACTIVE.includes(state.phase) && state.phase !== 'result';
  }

  /**
   * The tune the car step drives with this tick (main.js carLimits): the race tune (or null) with
   * this tick's drift, boost thrust, exit kick, power and lateral scale. `input` is the car's input
   * this tick (its drift and boost buttons: race key map, touch, or the race autopilot).
   */
  function drive(tune, input, car, dt = 1 / HZ) {
    if (!tune) {
      if (tuneOn) car3 = settleRaceCar(car3);
      tuneOn = false;
      return null;
    }
    // (the player's taxi upgrades, waterfront/progress: a copy of the tune; the stock car on a board run)
    tune = progress()?.raceTune?.(tune) ?? tune;
    if (!tuneOn && !ACTIVE.includes(state.phase)) { practice = true; car3 = { ...car3, boost: gainBoost(car3.boost, BOOST.max, 'practice') }; }
    tuneOn = true;
    // (with ?tune outside a race the meter refills at 10 units a second, to try the boost)
    if (!ACTIVE.includes(state.phase)) car3 = { ...car3, boost: gainBoost(car3.boost, 10 * dt, 'practice') };
    const controls = { drift: Boolean(input?.drift), boost: Boolean(input?.boost), steer: input?.steer ?? 0, throttle: input?.throttle ?? 0, brake: input?.brake ?? 0 };
    const spin = launch.spinLeft > 1e-9 ? LAUNCH.spinPower : 1;
    const r = stepRaceCar(car3, { ...tune, boostCeiling: tune.boostCeiling ?? BOOST.ceiling.taxi, ...(stuntTune ? { stunt: stuntTune } : {}) }, controls, car, dt, spin);
    car3 = r.raceCar;
    for (const e of r.events) {
      if (e.from === 'boost' && e.type === 'empty') dryPress();
      if (e.from === 'boost' && e.type === 'fire') { audio()?.effect?.('boost', e.fresh); boostFired = e.fresh ? 'fresh' : 'queued'; stats.bursts++; if (e.fresh) pay('boost', 'Boost'); if (e.fresh && state.phase === 'racing') tell('youBoost'); }
      if (e.from === 'drift' && e.type === 'kick') { if (e.level >= 2 && state.phase === 'racing') tell('youDrift'); stats.kicks++; stats.best = Math.max(stats.best, e.level); pay('drift', 'Drift ' + e.level + ' · +' + e.kick.toFixed(1) + ' m/s', e.level); }
    }
    stats.driftSeconds = car3.drift.total;
    // (the slingshot's push, moves.mjs: along the car, as a drift's exit push is)
    if (moveKick > 0 && state.phase === 'racing') r.tune.kick = (r.tune.kick ?? 0) + moveKick;
    return r.tune;
  }

  /** Dax's car between the last two ticks, for drawing (null when it is not his to draw, or before he arrives). */
  function daxPose(alpha = 1) {
    return daxDriving() && !(arrival && !arrival.plan) ? daxPoseAt(dax, alpha) : null;
  }
  /**
   * Item 11: Dax's arrival. When the player's car stands, the way in is planned (start.mjs: level on
   * the player's left, else the nearest free side; never through the player, a wall, a car or a
   * person); then his car runs it in 2.5 s and stops beside the player. With no room at all he is put
   * on the grid beside the player at once.
   */
  function stepArrival(car, dt) {
    if (!arrival.plan) {
      if (Math.hypot(car.speed ?? 0, car.lateral ?? 0) > 0.3) return;
      const near = (x, z, r) => (body?.obstacles?.({ x, z }) ?? []).some((c) => !c.dax && Math.hypot(c.x - x, c.z - z) < c.r + r + 0.15);
      const clear = (x, z, r) => !(world && circleBlocked(world, x, z, r)) && !near(x, z, r);
      arrival.plan = arrivalPlan({ x: car.x, z: car.z, heading: car.heading }, clear);
      if (!arrival.plan) {
        const p = gridPoses(route).dax;
        arrival.plan = { side: 'grid', from: p, target: p, seconds: 0.01, back: 0 };
      }
      arrival.side = arrival.plan.side;
    }
    arrival.t += dt;
    const q = arrivalAt(arrival.plan, arrival.t), prev = dax.car;
    const c = { ...makeCar(q.x, q.z, q.heading, ground(q.x, q.z)), speed: q.speed };
    const near = route.nearest(q.x, q.z);
    dax = { ...dax, prev: arrival.t <= dt ? c : prev, car: c, progress: { ...dax.progress, s: near.s, best: Math.max(dax.progress.best, Math.min(near.s, dax.progress.best + 5)) } };
    record.state = dax.car;
    if (q.done) arrival.done = true;
  }

  /** Per drawn frame: Dax's car, his body and his name tag; M3: pickups, smoke, flames, boost HUD, camera cue. */
  let lastDrawn = null;
  /** The drawn car's body box (2.2 m by 0.95 m, 0.25 to 1.45 m up) projected to the screen: 8 points in CSS px. */
  function carOnScreen() {
    const c = lastDrawn, el = globalThis.document?.querySelector('canvas');
    if (!c || !camera || !el) return null;
    const w = el.clientWidth, h = el.clientHeight, fx0 = Math.sin(c.heading), fz0 = -Math.cos(c.heading), rx = -fz0, rz = fx0;
    const v = new T.Vector3(), out = [];
    for (const a of [-2.2, 2.2]) for (const b of [-.95, .95]) for (const y of [.25, 1.45]) {
      v.set(c.x + fx0 * a + rx * b, (c.y ?? 0) + y, c.z + fz0 * a + rz * b).project(camera);
      out.push({ x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h });
    }
    return out;
  }
  // Draw after the camera and the streamed furniture have updated for this frame.
  function drawFans(dt, viewer, furniture) {
    // The sticky fare settles the race straight back to idle at the line.
    // Keep cheering through the hand-off, until the last group is out of view.
    const atFinish = fieldResult?.openingFinish && openingLine && Math.hypot(viewer.x - openingLine.x, viewer.z - openingLine.z) < 172;
    const cheering = Boolean(preview || atFinish || (course.opening && ACTIVE.includes(state.phase)));
    if (cheering && !fans && spectators && camera && opening) {
      fans = createFans(scene, camera, opening, world, crosswalks, spectators);
    }
    fans?.frame(dt, viewer, cheering, furniture);
  }
  /** The camera's ground point and the way it looks: { x, z, dx, dz }. */
  const looking = new T.Vector3();
  function lookFrom(cam) {
    cam.getWorldDirection(looking);
    const l = Math.hypot(looking.x, looking.z) || 1;
    return { x: cam.position.x, z: cam.position.z, dx: looking.x / l, dz: looking.z / l };
  }
  /** The cars that throw smoke and spray this frame: those on the road nearest the viewer. */
  function nearestTo(poses, viewer) {
    const on = poses.filter((o) => !o.placed);
    if (on.length <= FX_CARS || !viewer) return on;
    const far = (o) => (o.pose.x - viewer.x) ** 2 + (o.pose.z - viewer.z) ** 2;
    return on.sort((a, b) => far(a) - far(b)).slice(0, FX_CARS);
  }
  function frame(dt, alpha, viewer, rendered = null, wet = 0, body = null, onGridScreen = false) {
    if (!onGridScreen) seeFrame(dt);
    lastDrawn = rendered;
    raceCost.setActive(!costOffForTest && ['grid', 'countdown', 'racing', 'banner', 'result'].includes(state.phase));
    raceCost.frame(wet);
    // (the player's drawn car: his own tyre smoke is never drawn over it)
    fx.setCar(rendered ? body : null);
    // The field's other cars between ticks, drawn by their own views (field-game.js).
    const staged = onGridScreen && preview;
    if (staged) {
      fieldViews.setQuiet(true);
      if (view) {
        view.setVisible(true);
        view.update(staged.leader.car, staged.leader.susp ?? springs(staged.leader.car), dt, true, 0);
      }
    } else if (preview) {
      fieldViews.setQuiet(trailerQuiet);
      if (view && !dax) view.setVisible(false);
      preview = null;
    }
    const fieldPoses = (staged ? staged.others : dax || afterField ? others : []).map((it) => ({ key: it.key, entry: it.entry, pose: daxPoseAt(it.d, alpha), susp: it.d.susp, braking: state.phase !== 'racing' || (it.d.lastBrake ?? 0) > .1,
      drift: it.d.rc.drift, loose: Boolean(it.d.loose), placed: loose.has(it.key) }));
    fieldViews.frame(dt, fieldHiddenForTest ? [] : fieldPoses, camera ? lookFrom(camera) : viewer);
    if (state.phase === 'racing' && !onGridScreen) seeRaceFrame(raceFrames, dt, camera ? rivalsInView(fieldPoses, camera) : fieldPoses.filter((it) => !it.placed && mayBeSeen(viewer, it.pose)).length);
    pause = tickPause(pause, dt);
    const pinned = daxPin && dax ? daxPin(state.tick - 1 + alpha, true) : null;
    const pose = pinned ? pinned.car : daxPose(alpha);
    if (!view || gridBody.root) {
      const waiting = staged ? staged.leader.car : pose;
      if (waiting && !inTaxi && !daxGone) gridBody[view ? 'follow' : 'draw'](waiting, staged?.leader?.susp ?? pinned?.susp ?? dax?.susp ?? springs(waiting));
      else gridBody.hide();
    }
    if (daxGone && view) { view.setVisible(false); tag.visible = false; }
    pickupsView.update(dt, raceVisible && !trailerQuiet, (id) => pickups.ready[id] <= state.tick);
    waypoints.update(dt, { racing: !trailerQuiet && (state.phase === 'racing' || state.phase === 'countdown'), s: you.best, best: you.best, car: rendered,
      speed: rendered ? Math.hypot(rendered.speed ?? 0, rendered.lateral ?? 0) : 0 });
    if (flare && (flare.t += dt) > flare.until) flare = null;
    const b = shownBoost(meterNow()), driven = tuneOn || streetOn;
    const hit = lastHit && state.tick - lastHit.tick <= 2 ? lastHit : null;
    if (hit) lastHit = null;
    // (the player's paint keeps the mark of a hit until the car is put somewhere else)
    scuffs = (rendered && body?.userData.scuffs) || null;
    if (scuffs) { followCar(scuffs, rendered); if (hit && hit.x !== undefined) addScuff(scuffs, hit); }
    setSpeedState(dt, rendered, [pose, ...fieldPoses.map((o) => o.pose)], firing(b));
    fx.update(dt, { racing: tuneOn, driven, car: rendered ?? viewer, drift: driftNow(), boost: firing(b) ? (b.fresh && b.t < BOOST.punchSeconds ? 2 : 1) : 0,
      dax: pose && (view || inTaxi) ? pose : null, daxBoost: !pinned && dax && !dax.susp?.tumble && firing(dax.rc.boost) ? 1 : 0, daxDrift: pinned ? null : dax?.rc.drift ?? null, daxLoose: !pinned && Boolean(dax?.loose),
      others: nearestTo(fieldPoses, viewer).map((o) => ({ key: o.key, pose: o.pose, drift: o.drift, loose: o.loose })),
      burn: trailerBurn && state.phase === 'racing' ? launchBurnAt((state.tick - state.startTick) / HZ, trailerBurn) : 0, burnTop: trailerBurn?.top ?? 14,
      wet, tires: rendered ? tires : null, hit: rendered ? hit : null });
    if (chase) { chase.race = driven || fx.cue.on > .01 ? fx.cue : null; chase.kick = chase.race ? 0 : fx.cue.kick * (fx.cue.reduced ? .5 : 1); }
    boostHud.update(dt, { on: driven, street: !tuneOn, units: b.units, reserve: b.reserve, firing: firing(b), level: driftNow().level, drifting: driftNow().phase === 'drift',
      cells: pickups.taken.player ?? 0, golds: pickups.gold.player ?? 0, button: nosHint.key() });
    nosHint.update(dt, { racing: state.phase === 'racing' && tuneOn, at: you.best, cells, taken: pickups.taken.player ?? 0, bursts: b.bursts });
    if (pose && inTaxi) {
      // (the taxi he took: main.js draws it at its parked pose, which is his car's, between ticks)
      body?.taxi?.set?.(pose, dax.susp ?? springs(pose));
      takeover?.place(taxiRecord);
      const d = viewer ? Math.hypot(viewer.x - pose.x, viewer.z - pose.z) : 0;
      tag.visible = !trailerQuiet && d > 9 && d < 70;
      tag.position.set(pose.x, pose.y + 2.05, pose.z);
      return;
    }
    if (!pose || !view) { tag.visible = false; return; }
    // (a walk to his door the player calls off hands the view back hidden: it is his car's only draw)
    view.setVisible(true);
    view.update(pose, pinned?.susp ?? dax.susp ?? springs(pose), dt, !pinned && (state.phase !== 'racing' || (dax.lastBrake ?? 0) > .1), 0);
    view.occupants?.update(dt, { driverSeated: false, steer: 0 });
    // (pinned on a scripted wreck: his seated body rides in the car's sprung body, so it rolls with the car)
    if (pinned) takeover?.stage(record, view);
    else takeover?.place(record);
    const d = viewer ? Math.hypot(viewer.x - pose.x, viewer.z - pose.z) : 0;
    tag.visible = !trailerQuiet && d > 9 && d < 70;
    tag.position.set(pose.x, pose.y + 2.05, pose.z);
  }

  /**
   * Test driver only (raceTest({ autopilot: { race: true, ram: n } })): with Dax 3 to 40 m ahead,
   * drive at his rear quarter on full throttle and boost until the player's car has hit him n times
   * (4 s between tries).
   */
  let ramQuiet = 0, hitQuiet = 0;
  function ramInput(car, pos) {
    if (!auto?.ram || stats.daxHits >= auto.ram || !daxDriving() || state.phase !== 'racing') return null;
    if (stats.daxHits > (ramInput.hits ?? 0)) { ramInput.hits = stats.daxHits; ramQuiet = state.tick + 4 * HZ; }
    if (state.tick < ramQuiet || dax.loose) return null;
    const dn = route.nearest(dax.car.x, dax.car.z), ahead = dn.s - pos.s;
    if (ahead < 3 || ahead > 40 || Math.abs(dn.d - pos.d) > 7) return null;
    const c = dax.car, fx = Math.sin(c.heading), fz = -Math.cos(c.heading), side = pos.d >= dn.d ? 1 : -1;
    const tx = c.x - fx * 1.6 - fz * side * .5, tz = c.z - fz * 1.6 + fx * side * .5;
    const want = Math.atan2(tx - car.x, -(tz - car.z)), err = Math.atan2(Math.sin(want - car.heading), Math.cos(want - car.heading));
    return { throttle: 1, steer: Math.max(-1, Math.min(1, err * 3)), brake: 0, drift: false, boost: pipsReady(car3.boost) > 0 && !firing(car3.boost), actions: 0 };
  }
  const el = (id) => $(id);
  function setText(id, text) { const n = el(id); if (n && n.textContent !== text) n.textContent = text; }
  function show(id, on) { const n = el(id); if (n && n.hidden === on) n.hidden = !on; }
  /** The key or controller button that a button of the result card names ('' for none). */
  function cardKey(id, key) {
    const b = el(id); if (!b) return;
    const k = b.querySelector('.key-name') ?? b.appendChild(Object.assign(document.createElement('span'), { className: 'key-name' })), text = key ? '\u00a0· ' + key : '';
    if (k.textContent !== text) k.textContent = text;
  }
  /**
   * Item 11: the "Start race" button (top right, beside Menu). ctx: { car, inCar, driving, blocked }.
   * Where the race would start is read four times a second.
   */
  let retry = null;
  /** One press of Start race (the button, T, or the gamepad's View button). */
  function startPress(car, blocked = null) {
    // (the list after a race is up, race-end/: the Race button, T and View open the races, as always, and start nothing by themselves;
    // the result card goes as well)
    const afterList = Boolean(globalThis.__fogRaceEnd?.up?.());
    if (afterList) globalThis.__fogRaceEnd.close();
    if (wasLeft(state) || (afterList && state.phase === 'result')) { const r = stopRace(state); state = r.state; handle(r.events, car); } // (another race, right away: the last one is over)
    if (state.phase !== 'idle' && state.phase !== 'offered') return false;
    // The course list first (nearest first); one more press (the button, T, View or Enter) starts the first.
    if (blocked) { menu.close(); return false; }
    // (the loop's "Race again" note is up: the press runs the loop again, not the course list)
    if (retry && !menu.isOpen()) { const go = retry; retry = null; lastCar = car; return go(); }
    if (!menu.isOpen()) { menu.open(listed, car.x, car.z, { trainer: trainerOn() }); lastCar = car; return false; }
    menu.pickSelected();
    return state.phase === 'grid';
  }
  function startButtonView(ctx) {
    const btn = el('race-start');
    if (!btn) return null;
    if (ctx.car && (state.tick - buttonAt >= 15 || buttonAt < 0 || state.tick < buttonAt)) { buttonAt = state.tick; buttonWhere = startWhere(route, ctx.car, finish).where; }
    // (the button opens the course list: it always says where the stake stands)
    const b = startButton({ inCar: ctx.inCar, driving: ctx.driving, phase: wasLeft(state) ? 'idle' : state.phase, blocked: ctx.blocked, where: 'here', device: startHint.device() });
    if (!b.shown && menu.isOpen()) menu.close();
    if (btn.hidden === b.shown) btn.hidden = !b.shown;
    if (b.shown) {
      const label = retry ? 'Race again' + (startHint.device() === 'touch' ? '' : startHint.device() === 'pad' ? ' · View' : ' · T') : btn.ownerDocument?.defaultView?.matchMedia('(pointer: coarse)').matches
        ? b.label.replace('Start race', 'Race').replace(' · T', '')
        : b.label.replace('Start race ·', 'Race ·'); // (few words on the road: "Race · T")
      if (btn.textContent !== label) btn.textContent = label;
      if (btn.disabled === b.enabled) btn.disabled = !b.enabled;
    }
    lastButton = b;
    startHint.update({ button: b, raced: !['idle', 'offered', 'result'].includes(state.phase), menuOpen: Boolean(globalThis.document && !el('options')?.hidden), listOpen: menu.isOpen(),
      onPadStart: () => ctx.car && startPress(ctx.car, ctx.blocked ?? null), onPadMove: (step) => menu.move(step) });
    return b;
  }
  let lastButton = null;
  function drawCount() {
    const digit = countInDigit(pause);
    const countOn = Boolean(banner) || Boolean(digit) || Boolean(count && state.tick < count.until);
    show('race-count', countOn);
    if (countOn) {
      setText('race-count', banner ? banner.text : digit ?? count.text);
      const style = banner ? (banner.won ? 'banner won' : 'banner lost') : digit ? 'digit' : count.style;
      const node = el('race-count');
      if (node && node.className !== style) node.className = style;
    }
  }
  // A queued start can arrive after this frame's HUD pass. Publish the label in
  // the same event as its sound, including when audio is muted or unavailable.
  function signalStart({ cue, label }, duration) {
    count = { text: label, style: cue === cues.go.cue ? 'go' : 'digit', until: state.tick + duration };
    if (course.opening) el('hud')?.classList.add('launching');
    drawCount();
    audio()?.raceChime?.(cue);
  }
  /** The race's own HUD: countdown and banner, the position line, the cards and the caption; the Start race button. */
  function hud(ctx = {}) {
    startButtonView(ctx);
    const tk = state.tick;
    drawCount();
    const statusOn = state.phase === 'countdown' || state.phase === 'racing' || state.phase === 'banner';
    show('race-status', statusOn);
    if (!statusOn) standingsHud.hide();
    if (statusOn) {
      const st = lastStand;
      const seconds = state.phase === 'racing' ? (tk - state.startTick) / HZ : state.phase === 'banner' ? state.raceTicks / HZ : 0;
      const rows = standingRows();
      const me = rows.findIndex((r) => r.player);
      setText('race-place', me >= 0 ? ordinal(me + 1) + ' of ' + rows.length : '—');
      if (rows.length) standingsHud.update(rows); else standingsHud.hide();
      // (the gap in seconds of the car behind; in metres once it is a long way back)
      const gap = st && (st.gapS < 30 ? st.gapS.toFixed(1) + ' s' : distanceText(st.gapM));
      void gap;
      // (the car ahead and the car behind, in seconds: the field's own gaps)
      const ahead = me > 0 ? rows[me - 1] : null, behind = me >= 0 && me < rows.length - 1 ? rows[me + 1] : null;
      const sec = (a, b) => Math.abs((a.gapS ?? 0) - (b.gapS ?? 0)).toFixed(1) + '\u00a0s';
      el('race-gap')?.classList.toggle('event', Boolean(daxOut && !loose.has('race:dax')));
      setText('race-gap', daxOut && !loose.has('race:dax') ? CONTACT_LINES.out : me < 0 ? course.name + (rematch ? ' · rematch' : state.openingRun ? (!openingPays ? '' : openingPrize.paid() ? ' · 1st pays ' + dollars(purseFor(1)) : ' · $1,000 at the finish') : levelNow() ? ' · Level ' + levelNow() + ' · 1st pays ' + dollars(prizeFor(1, levelNow())) : ' · $1,000 on Dax')
        : [ahead ? '▲ ' + ahead.name + ' ' + sec(ahead, rows[me]) : 'Leading', behind ? '▼ ' + behind.name + ' ' + sec(behind, rows[me]) : ''].filter(Boolean).join(' · '));
      // (a course of more than one lap says which lap the player is on: the Golden Gate Park loop and the Great Highway loop, issue 840)
      const lap = lapOf(course, you.best);
      setText('race-clock', (lap ? 'Lap ' + lap + '/' + course.laps + ' · ' : '') + raceClock(seconds) + ' · ' + distanceText(Math.max(0, finish - you.best)));
    }
    const offered = state.phase === 'offered', result = state.phase === 'result' && !state.openingRun && !wasLeft(state);
    show('race-card', offered || result);
    if (offered) {
      setText('race-card-title', 'RACE DAX');
      setText('race-card-text', STAKE_CARD);
      el('race-card').classList.remove('result');
      setText('race-card-lines', '');
      el('race-card-timer').style.width = Math.max(0, 100 * (1 - state.t / TIMING.offer)).toFixed(1) + '%';
    } else if (result) {
      const won = rematch ? Boolean(rematch.won) : state.winner === 'player', cents = meter.read().cents;
      const rivalName = rematch ? (FIELD.find((f) => f.id === rematch.rival)?.name ?? 'Dax').split(' ')[0] : 'Dax';
      setText('race-card-title', fieldResult ? ordinal(fieldResult.position) + ' OF ' + fieldResult.order.length : won ? 'YOU WON' : 'DAX WON');
      const ladder = !rematch && fieldResult?.prize !== null && fieldResult?.prize !== undefined;
      setText('race-card-text', (fieldResult?.course ?? course.name) + '. ' + (rematch ? (won ? 'You won the rematch against ' + rivalName + '.' : rivalName + ' won the rematch. Try again any time.')
        : ladder ? 'Level ' + fieldResult.level + '. ' + prizeResult(fieldResult.prize)
        : won ? 'You beat Dax: he pays $1,000.' : 'Dax beat you: you owe him $1,000.'));
      el('race-card').classList.add('result');
      const lines = el('race-card-lines');
      const want = resultCardRows({
        money: rematch ? [['Race', 'Rematch · no stake']] : ladder ? [['Prize', (fieldResult.prize >= 0 ? '+' : '−') + dollars(fieldResult.prize)]]
          : [['Race', (won ? '+' : '−') + '$1,000'], ...story.resultRows(), ...(fieldResult?.purse ? [['Purse', '+$' + (fieldResult.purse / 100).toFixed(0)]] : [])],
        balance: signedDollars(cents), time: raceClock(state.raceTicks / HZ), best: bestRows(fieldResult?.best, raceClock),
        // (the order they finished in: the winner and the cars round the player; a car not yet in when the race ended: its
        // gap to the winner, from its counted metre)
        order: fieldResult ? orderWindow(fieldResult.order.map((key) => ({ key, player: key === 'player' })), { top: 1, around: 1, all: 3 }).map(({ key: k, place }) => { const c = fieldResult.cars.get(k), g = fieldResult.rows.get(k)?.gapS;
          return [place + '. ' + c.name, c.out ? 'out' : c.at !== null ? raceClock(c.at) : g !== null && g !== undefined ? '+' + g.toFixed(1) + ' s' : 'not in']; }) : [],
        // (waterfront/progress: the rivals' lines, a rematch offer, "Stock car" on a board run)
        news: progress()?.cardRows?.() ?? [] });
      const text = want.map((w) => w.join(' ')).join('|');
      if (lines.dataset.text !== text) {
        lines.dataset.text = text;
        lines.replaceChildren(...want.map(([k, v]) => {
          const row = document.createElement('div');
          row.append(Object.assign(document.createElement('span'), { textContent: k }), Object.assign(document.createElement('b'), { textContent: v, className: k === 'Balance' && cents < 0 ? 'debt' : '' }));
          return row;
        }));
      }
      el('race-card-timer').style.width = Math.max(0, 100 * (1 - state.t / TIMING.result)).toFixed(1) + '%';
    }
    show('race-actions', result);
    if (result) { const onPad = startHint.device() === 'pad'; cardKey('race-rematch', onPad ? (onward ? '' : 'A') : 'H'); cardKey('race-back', onPad ? 'B' : ''); }
    const next = result ? fieldResult?.next : null;
    show('race-next', Boolean(next));
    if (next) setText('race-next', 'Next: Level ' + next.level + ' · ' + next.name);
    const capOn = Boolean(caption && tk < caption.until);
    const box = el('race-caption');
    show('race-caption', capOn && !caption.heard);
    if (box) box.dataset.air = capOn && caption.heard ? '1' : '';
    if (capOn && !caption.heard) {
      const key = caption.who + '|' + caption.text;
      if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.classList.toggle('narrator', caption.who !== 'Dax');
        box.classList.toggle('name-only', !caption.text); // (nothing to read: what waits for words does not wait for this, loops/hud.js)
        // (Dax's first lines: who he is and what to do about him under his name, also when only the name shows: dax-intro.mjs)
        const role = caption.who === 'Dax' ? daxIntro.role(key + '|' + caption.until, state.phase) : '';
        box.classList.toggle('role', Boolean(role));
        box.replaceChildren(Object.assign(document.createElement('small'), { textContent: caption.who.toUpperCase() }),
          ...(role ? [Object.assign(document.createElement('span'), { className: 'dax-role', textContent: role })] : []), caption.text);
      }
    }
    story.hud();
  }
  /** The text for #notice, when the race owns it, else null. */
  function notice(touch = autoGas) {
    // A tap can start the countdown before the first physics tick reads the controls.
    const touchKeys = touch || Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches), onPad = !touch && startHint.device() === 'pad';
    if (countInDigit(pause)) return 'Get ready';
    // (main.js holdToLeaveRace: the key E; a controller leaves from the menu, its X fires the rockets, issue 709)
    if (state.tick < refused) return touchKeys || onPad ? 'To leave the race: Menu, Leave race' : 'Hold E to leave the race';
    // (off the course or stuck: the reset prompt says so, waterfront/reset-hint/, from resetHelp())
    if (state.phase === 'racing' && wrongWay(you)) return 'Wrong way';
    if (state.phase === 'grid' && arrival && !arrival.done) return (levelNow() && !rematch ? prizeLine(levelNow()) : 'Race Dax for ' + START.stake) + ' · here he comes';
    if (state.phase === 'countdown' && course.opening && !rematch) {
      if (touch) return 'Auto gas · Pull right stick down to brake';
      return onPad ? 'Hold RT to accelerate  ·  Left stick to steer' : touchKeys ? 'Push the right stick up to accelerate' : 'Hold W to accelerate  ·  A / D to steer';
    }
    if (state.phase === 'countdown') return (rematch ? 'Rematch · no stake' : levelNow() ? prizeLine(levelNow()) : START.stake + ' on it') + ' · ' + (onPad ? 'RT gas · LT brake · B drift · A boost · D-pad ↑ reset' : touchKeys ? 'Gas · Brake · drag to steer · Drift · Boost' : 'W gas · S brake · A D steer · Space drift · Shift boost · R reset');
    if (state.phase === 'offered') return 'Honk again to race Dax (' + (onPad ? 'R3' : 'H') + ') · ' + Math.ceil((TIMING.offer - state.t) / HZ) + ' s';
    // (on the controller the choice under the card says what A does: race-end/)
    if (state.phase === 'result') return wasLeft(state) || onPad ? null : 'Honk for a rematch (H)';
    // (Dax's own call is heard, not written: the Start race button is on the screen all the time)
    return null;
  }

  const clockOut = { phase: 'idle', raceId: 0, courseId: null, ticks: 0, crossed: null };
  return {
    tick, frame, drawFans, hud, notice,
    /** A race that puts the player on its grid has begun, and has not moved the player yet: the loading picture comes in front (main.js). */
    movesPlayer: () => state.phase === 'grid' && !state.staged && state.t < TIMING.fade,
    /** The way of the race's first half minute from its start on (air-perf/first-stretch.mjs): the picture waits for what stands there, too. */
    wayAhead: () => wayOf(route, COURSE.start),
    /** What the grid itself still waits for behind the picture: 'move', or 'cars' while a car on it has no body to draw; or null. */
    gridWaits() {
      if (state.phase === 'idle' && preview) return (!view && !gridBody.visible) || fieldViews.waiting() ? 'cars' : null; // (the grid behind the start menu)
      if (state.phase !== 'grid') return null;
      if (state.t < TIMING.fade) return 'move';
      return (dax && !daxGone && !view && !gridBody.visible) || fieldViews.waiting() ? 'cars' : null;
    },
    /** The full world is in (load-time/start-area.mjs): a course picked before it starts now. */
    worldChanged() {
      const p = worldPick; worldPick = null;
      if (!p) return;
      // (a rematch picked before the full world was in is still a rematch: its rival, no stake)
      if (p.rematch) rematch = p.rematch;
      if (!pickCourse(...p.args) && !worldPick) rematch = null;
    },
    locked: () => locked(state),
    /** The opening race is on: every car the player can bring drives with the taxi's race tune there, so it stays a fight. */
    openingOn: () => Boolean(course.opening) && locked(state),
    brakesHeld: () => brakesHeld(state) || story.brakesHeld(),
    racing: () => racing(state),
    /** The race's phase now (state.mjs: idle, offered, grid, countdown, racing, banner, result). */
    phase: () => state.phase,
    /** Metres the player has left to the line, or 0 outside a race. */
    leftM: () => (state.phase === 'racing' ? Math.max(0, finish - you.best) : 0),
    /** The words of the opening race that is on (sticky/opening-starts.mjs), or null. */
    openingActive: () => (course.opening && locked(state) ? OPENING_STARTS[course.openingAt ?? FERRY_START] : null),
    launching: () => Boolean(course.opening) && ((state.phase === 'grid' && state.staged) || state.phase === 'countdown' || (state.phase === 'racing' && state.tick - state.startTick < HZ * 7)),
    /** The race's help for the reset prompt (waterfront/reset-hint/): 'off' | 'stuck' | null. */
    resetHelp: () => (state.phase === 'racing' ? help.offer : null),
    /** Seconds before the race puts a stuck or lost car back by itself (course.mjs HELP.auto), or null; autoRejoin(): now. */
    rejoinIn: () => (state.phase === 'racing' ? help.rejoinIn : null),
    autoRejoin: () => state.phase === 'racing' && help.auto,
    active: () => ACTIVE.includes(state.phase) || state.phase === 'offered',
    /**
     * Once per drawn frame: the open menu (or a hidden tab) pauses a race from the grid to the
     * line; the race clock stops with the sim. After it the 3, 2, 1 count-in holds the sim for
     * 1.5 s; a pause in the three-honk countdown starts the countdown again.
     */
    paused(menuOpen) {
      const r = checkPause(pause, { stop: menuOpen || tabHidden, phase: state.phase });
      tabHidden = false;
      pause = r.pause;
      if (r.restart) { const q = restartCountdown(state); state = q.state; handle(q.events, null); }
      return r.paused;
    },
    /** A locked exit was tried: the notice says why for two seconds. */
    refuse() { refused = state.tick + 2 * HZ; },
    /**
     * A rival's rematch (waterfront/progress): one against one on `courseId`, no stake, no purse. From
     * the result card the finished race ends first. Returns true when the grid is set.
     */
    startRematch(rival, courseId, car = null) {
      if (state.phase === 'result' || state.phase === 'banner') { const r = stopRace(state); state = r.state; handle(r.events, car); }
      if ((state.phase !== 'idle' && state.phase !== 'offered') || !FIELD.some((f) => f.id === rival) || !courses.some((c) => c.id === courseId)) return false;
      rematch = { rival };
      if (car) lastCar = car;
      if (!pickCourse(courseId)) { if (worldPick) worldPick.rematch = rematch; rematch = null; return false; }
      return true;
    },
    /** The result card's Rematch button: the same as a honk on the card. */
    rematch() { if (this.resultUp()) pendingHorn = true; },
    /** The result card's Next button: this race ends and the next level's grid is set (records.mjs nextUp). True when it is. */
    nextRace(car = null) {
      const id = state.phase === 'result' ? fieldResult?.next?.id : null;
      if (!id) return false;
      this.stop(car);
      if (car) lastCar = car;
      return pickCourse(id);
    },
    /**
     * Race to race: this race ends and the next one's grid is set (followOn). True when it is.
     */
    continueRace(car = null, options = {}) {
      if (state.phase !== 'result' || wasLeft(state)) return false;
      return this.followOn(car, null, options);
    },
    /**
     * The "Next race" after this one (next-course.mjs followOnId: never this one again): { id, name, level } or null. `from`: the
     * course to go on from (after the opening race, whose race has already ended: its id), else the one of this race.
     */
    followOnCourse(from = null, { long = false } = {}) {
      // (`long`: a trainer rider: the long courses with few curves come first, longOnId; without any, the ladder)
      const current = from ?? course?.id ?? null;
      const id = (long ? longOnId({ current, longs: listed.filter((c) => c.long) }) : null)
        ?? followOnId({ next: state.phase === 'result' ? fieldResult?.next?.id ?? null : null, current, ladder: ladderOf(listed) });
      const c = id && (listed.find((it) => it.id === id) ?? courses.find((it) => it.id === id));
      return c ? { id: c.id, name: c.name, level: c.level ?? 0 } : null;
    },
    /** Every race of the list, for the list after a race (race-end/): its name, level, what first place pays, length, how far its start is from `car`, and the player's best there. */
    raceRows: (car) => coursesByDistance(listed, car.x, car.z).map(({ course: c, dist }) => ({ id: c.id, name: c.name, level: c.level ?? 0, prize: c.level ? dollars(prizeFor(1, c.level)) : '',
      miles: miles(c.length), laps: c.laps ?? 1, meters: dist, best: bestLine(records.get(c.id) ?? null, raceClock, ordinal) })),
    /** Starts race `id` from wherever the car is: a race that is over ends first. True when its grid is set. */
    goRace(id, car = null) {
      if (!id) return false;
      if (state.phase !== 'idle') this.stop(car);
      if (car) lastCar = car;
      return pickCourse(id);
    },
    /** Starts the "Next race" (followOnCourse): a race that is over ends first. True when its grid is set. */
    followOn(car = null, from = null, options = {}) {
      const next = this.followOnCourse(from, options);
      if (!next) return false;
      if (state.phase !== 'idle') this.stop(car);
      if (car) lastCar = car;
      return pickCourse(next.id);
    },
    /**
     * What the list after a race goes on from (race-end/): { key (this race's), now (its course), opening (it was the opening race, left), next ({ id, name,
     * level } or null) } while the result card is up, or just after the player left a race (that has no card), else null. The opening race has no card: sticky/index.js offers its own choice.
     */
    afterRace(options = {}) {
      if (state.phase !== 'result' || (state.openingRun && !wasLeft(state))) return null;
      return { key: 'race:' + state.raceId, now: course?.id ?? null, opening: Boolean(state.openingRun), next: this.followOnCourse(null, options) };
    },
    /**
     * The gamepad's A and B (press edges). In the list of races, which a press of View opened: the marked race, the list goes.
     * On the result card: the rematch, "Back to the shift" (pad-buttons.mjs cardPad). True when the press does nothing else.
     */
    padCard({ a = false, b = false, driving = false, car = null } = {}) {
      if (menu.isOpen()) { if (b) menu.close(); else if (a) menu.pickSelected(); return true; }
      if (!padBackCloses(state.phase, state.openingRun) || wasLeft(state)) return false;
      const press = cardPad({ a, b, driving });
      if (press.close) this.stop(car); else if (press.start) pendingHorn = true;
      return press.taken;
    },
    /** The result card is up: there the controller's horn is no rematch (A is), a honk on the keys is one. */
    resultUp: () => state.phase === 'result' && !wasLeft(state),
    request(blocked = null) { const r = requestRace(state, blocked); state = r.state; handle(r.events, null); },
    /**
     * Item 11: the Start race button (or T): one press, the race starts. On or near the course it starts
     * where the player is; else at the Ferry Building. Then Dax pulls up beside the player.
     */
    start: (car, blocked = null) => startPress(car, blocked),
    /** What the next Start race press does instead of opening the course list (sticky: "Race again"), or null. */
    retryWith(go = null) { retry = go; },
    previewOpening, previewAll, trialField,
    /** The unseen measurement behind the start menu (field-trial.mjs) and the race size it chose. */
    fieldTrial: () => ({ ...trial.info(), cars: sizeNow(), kept, frames: FRAMES.length }),
    startOpening(car, staged = false) {
      lastCar = car;
      openingPays = true;
      return pickCourse(opening?.id, staged, true);
    },
    /**
     * The opening race again from its grid, from its finish or in the middle of it. True when the grid
     * is set. `pays` false: this run's finish pays nothing (field.result.reward is 0), the time and place still count.
     */
    restartOpening(car = null, { pays = true } = {}) {
      if (state.phase !== 'idle' && !state.openingRun) return false;
      if (state.phase !== 'idle') this.stop(car);
      if (state.phase !== 'idle') this.stop(car); // (a race under way ends on its banner first)
      if (car) lastCar = car;
      openingPays = pays;
      return pickCourse(opening?.id, false, true);
    },
    /** The course list (test hook and HUD): [{ id, name, km, laps, dist }] nearest first, or null when closed. */
    /** A course's street cleared of kerb-parked cars now (sticky: the start menu shows the opening grid). */
    clearKerbs(id) { const c = courses.find((it) => it.id === id); if (!c || !body?.kerbCars) return false; body.kerbCars(courseKeepOut(c)); return true; },
    courseList: () => (menu.isOpen() ? menu.items() : null),
    listOpen: () => menu.isOpen(),
    /** Closes the course list (the city map opens: the list stood over the map's buttons and took their presses). */
    closeList: () => menu.close(),
    courses: () => listed.map((c) => ({ id: c.id, name: c.name, km: +(c.length / 1000).toFixed(2), laps: c.laps, closed: c.closed, level: c.level ?? 0, pace: c.pace ?? 1, start: { x: c.startPose.x, z: c.startPose.z } })),
    /** What the menu's way out of a race says (main.js toggleFare stops the race). */
    leaveLabel,
    stop(car = null) { worldPick = null; if (story.chasing()) { story.letGo(); return; } const r = stopRace(state); state = r.state; handle(r.events, car); },
    /** All of it ends at once, whatever it is at (the player goes somewhere else by the map): a course that still loads, the grid, the race, the chase after it, its banner, its card. */
    leave(car = null) {
      worldPick = null; story.cancel();
      for (let i = 0; i < 2 && state.phase !== 'idle'; i++) this.stop(car); // (a race under way ends on its banner first)
    },
    /** R: the pose to put the car at (race respawn, grid slot), undefined for the street pose, or null (wait: the grid fades in). */
    reset() {
      const k = resetKind(state);
      return k === 'respawn' ? this.respawn() : k === 'grid' ? (gridPose ? { ...gridPose } : null) : undefined;
    },
    /**
     * The race R key: back on the route behind the last counted metre, rolling (M3): the speed is
     * the larger of 12 m/s and 60% of the speed one second before; no car contact for 1.5 s.
     */
    respawn() {
      const p = respawnPose(route, you);
      you = rejoinProgress(you, p);
      const speed = respawnSpeed(speeds[(state.tick + 1) % HZ]);
      graceUntil = state.tick + RESPAWN.graceTicks;
      respawns++;
      help = createHelp();
      car3 = settleRaceCar(car3);
      moves = settleMoves(moves); moveKick = 0;
      return { ...p, y: ground(p.x, p.z), speed };
    },
    /** The car's obstacles this tick (main.js): no other car while the respawn grace runs; vehicles are kept for the near misses. */
    filter(obstacles) {
      lastBodies = obstacles;
      if (state.tick >= graceUntil) return obstacles;
      return obstacles.filter((c) => c.person || !c.body || c.body.breakSpeed !== undefined);
    },
    /** Outside a race: the look of a boost (fire, speed lines, the camera's kick) for the next `s` seconds. */
    flare(s) { flare = { t: flare?.t ?? 0, until: (flare?.t ?? 0) + s }; },
    /** M3: this tick's race tune for the car step (see drive). */
    drive,
    streetNos,
    /** The player's NOS now, in a race and outside one (the sound reads it): `t` s into the burst, `fresh`: it began with the hard push; `bursts` and `empties` count up. */
    nos() { const b = meterNow(); return { firing: firing(b), t: Math.max(0, b.t), fresh: b.fresh, bursts: car3.boost.bursts + street.bursts, empties, units: b.units }; },
    /** Item 6: the drawn body of the player's race car leans out of a drift (main.js, before it is drawn). */
    /** The end of a jump (touchdown.mjs): its dust and sparks, and whether the player asked for less motion. */
    thump: (c, strength, wet) => fx.thump(c, strength, wet), calm: fx.reduced,
    lean: (susp, dt) => (tuneOn ? fx.lean(susp, car3.drift, dt) : susp),
    /**
     * Dax's car for the player's car and the walker: his contact circles, each carrying his body
     * (src/sim/car.ts meets it box to box and exchanges momentum; impacts() gives him his share).
     * His car still stands while the player walks to its door; the car the player has taken is the player's.
     */
    obstacles(point) {
      // (a car the player is taking is out of the walking test while its door plan is made and
      // walked, as a parked sports car is: main.js approachRide sets `taken`)
      if (state.tick < graceUntil) return [];
      const near = (d) => Math.abs(d.car.x - point.x) <= 14 && Math.abs(d.car.z - point.z) <= 14 && d.grace <= 0;
      const out = [];
      if (dax && !daxGone && (inTaxi || (!stolen && !record.taken)) && !(arrival && !arrival.plan) && near(dax)) out.push(...daxCircles(dax, 'race:dax', RIPTIDE?.heightM ?? 1.25));
      // (the field's other cars: each carries its body, impacts() gives each its share)
      for (const it of others) if (near(it.d) && !loose.has(it.key)) out.push(...daxCircles(it.d, it.key, 1.4));
      // (the chase-end barrier at Fort Point, while a chase runs: story.js)
      out.push(...story.obstacles(point));
      return out;
    },
    /** The other cars' bodies near a point, for the chase camera (chase-room.mjs): also those that the player's car, just put back on the road, drives through. */
    bodies(point) {
      const near = (d) => Math.abs(d.car.x - point.x) <= 14 && Math.abs(d.car.z - point.z) <= 14;
      return [...(daxDriving() && near(dax) ? [daxBody(dax)] : []), ...others.filter((it) => near(it.d) && !loose.has(it.key)).map((it) => daxBody(it.d, it.key, 1.4))].map((body) => ({ body }));
    },
    /** After the player's car step (main.js): its contacts on Dax's body push, turn and can spin him. */
    impacts(contacts) {
      for (const k of contacts) {
        const i = others.findIndex((it) => it.key === k.key);
        if (i >= 0 && !loose.has(k.key)) {
          const flips = others[i].d.flips ?? 0, r = receiveHit(others[i].d, k);
          touchedRival = true;
          if (r.spun || (r.dax.flips ?? 0) > flips) spunNow.push(k.key);
          others[i] = { ...others[i], d: r.dax };
          if (k.speed >= 2) stats.fieldHits = (stats.fieldHits ?? 0) + 1;
        }
      }
      if (!daxDriving()) return;
      for (const k of contacts) {
        if (k.key !== 'race:dax') continue;
        const flips = dax.flips ?? 0, r = receiveHit(dax, k);
        touchedRival = true;
        if (r.spun || (r.dax.flips ?? 0) > flips) spunNow.push(k.key);
        dax = r.dax;
        record.state = dax.car;
        // (a hit counts closing at 2 m/s or more, once in half a second: cars rubbing are one touch)
        if (k.speed >= 2 && state.tick >= hitQuiet) { stats.daxHits++; hitQuiet = state.tick + HZ / 2; log.push({ type: 'dax-hit', tick: state.tick, speed: +k.speed.toFixed(2), spun: r.spun }); }
        if (r.spun) { stats.daxSpins++; say('Dax', CONTACT_LINES.spun[(stats.daxSpins - 1) % CONTACT_LINES.spun.length]); }
      }
    },
    /**
     * Dax's car for the player on foot (main.js interactTarget): his record (an occupied sports car
     * with its own view) when it stands still near `point` and its view and seated body are there,
     * else null. F (or E) then takes it with the game's own takeover.
     */
    takeable(point, reach = 6) {
      if (!daxDriving() || !view || !record.ownView || !takeover?.ready?.(record) || daxSpeed() >= TAKE_SPEED) return null;
      if (Math.hypot(dax.car.x - point.x, dax.car.z - point.z) > reach + CAR_REACH) return null;
      return record;
    },
    /**
     * May the player get out of the car in a race? Only to take Dax's car: it stands still (or
     * crawls) within 25 m, and the race has not got a car of his already.
     */
    canLeave(car) {
      // (after Go only: on the grid and in the count both cars wait for the start; never while Dax drives the taxi)
      if ((state.phase !== 'racing' && state.phase !== 'banner') || !daxDriving() || inTaxi) return false;
      if (daxSpeed() <= 3 && Math.hypot(dax.car.x - car.x, dax.car.z - car.z) < 25) return true;
      // (or to stand in his way: the player's car stopped, Dax behind and coming; he stops for a person)
      const ahead = you.best - dax.progress.best;
      return state.phase === 'racing' && Math.hypot(car.speed, car.lateral ?? 0) < .5 && ahead > 0 && ahead < 400;
    },
    /** Dax drives the player's taxi (main.js: its parked circles are his car's now, his body is on them). */
    ownsTaxi: () => inTaxi,
    /**
     * The test driver (raceTest): { cruise, stopAt } drives the game's own route driving (M1);
     * with { race: true } (M3) the race autopilot drives, drifts the tight corners and fires the
     * boost on long straights (autopilot.mjs). main.js calls autopilot().drive(car, pos) for it.
     */
    autopilot: () => (auto && state.phase === 'racing' ? autoView : story.chasing() ? story.autopilot(auto, car3) : null),
    /**
     * A trainer rider's race (waterfront/trainer, race-pace.mjs), past Go only: { pace (the course's), steer(car, cruise, { boost })
     * (the race driver's input toward `cruise` m/s on this course's line: autopilot.mjs, as the test driver races) }, or null.
     */
    trainerRace: (car = null) => {
      if (state.phase === 'racing' && route) {
        honestUntil = state.tick + 2;
        trainerAfterRun = { route, s: you.s, checked: false, end: Math.min(route.length, (course.finish ?? route.length) + (course.runOut ?? 180)) - AFTER_RACE.margin };
        return {
          pace: course.pace ?? 1,
          steer: (car, cruise, { boost = false } = {}) => raceAutopilot(route, car, route.nearest(car.x, car.z, you.s), {
            ...PLAYER_DRIVE, cruise, drift: true, boost, pips: pipsReady(car3.boost), firing: firing(car3.boost), drifting: car3.drift.phase === 'drift',
          }),
        };
      }
      // (after the line: the run-out at an easy pace; the next grid, another course or a car far off it ends it)
      if (!trainerAfterRun || route !== trainerAfterRun.route || state.phase === 'grid' || state.phase === 'countdown') { trainerAfterRun = null; return null; }
      // (only after the rider's own crossing of the line: a race left, timed out, or ended by the field's DNF timer while the
      //  rider was still out on the course, even a few metres short, goes back to free drive)
      if (!trainerAfterRun.checked) {
        trainerAfterRun.checked = true;
        if (!afterRaceStarts({ how: state.how, crossed: crossedAt.has('player') })) { trainerAfterRun = null; return null; }
      }
      // (far off the course ends it whoever steers: a rider who took the wheel and drove away is in free drive again)
      if (car && trainerAfterRun.route.nearest(car.x, car.z, trainerAfterRun.s).dist > AFTER_RACE.offCourse) { trainerAfterRun = null; return null; }
      return {
        pace: course.pace ?? 1, after: true,
        steer: (car, cruise) => {
          if (!trainerAfterRun) return null;
          const near = trainerAfterRun.route.nearest(car.x, car.z, trainerAfterRun.s);
          if (near.dist > AFTER_RACE.offCourse) { trainerAfterRun = null; return null; }
          trainerAfterRun.s = near.s;
          return raceAutopilot(trainerAfterRun.route, car, near, { ...PLAYER_DRIVE, cruise: afterRaceCruise(cruise, trainerAfterRun.end - near.s), drift: false, boost: false, pips: 0, firing: false, drifting: false });
        },
      };
    },
    /** The trainer rider's after-race steering, for tests: null, or how far is left to its stop (m). (Not afterRace: that name is race-end's own, issue 837.) */
    trainerAfter: () => trainerAfterRun && { s: trainerAfterRun.s, left: trainerAfterRun.end - trainerAfterRun.s },
    /** Per sim tick: the player's four tire patches (tire-feedback.mjs), for the dust off soft ground. */
    setTires(patches) { tires = patches; },
    /** Test hooks (?perf): Dax's base pace, and the game's own route driving for the player. */
    test({ daxPace, autopilot, routeAt, fxOwn, carScreen, carMask, course: pick, fieldHidden, costOff, chase: chaseTest, daxCrash, daxPin: pin, daxGone: gone, field, trafficClear, quiet, stunt, daxSeat, gridHold, gridStart, launchBurn } = {}) {
      const { fieldKeep, fieldPin: fpin, boostFill, nosFlash, restartOpening } = arguments[0] ?? {};
      // (restartOpening: { pays }: the opening race again from its grid)
      if (restartOpening) return this.restartOpening(lastDrawn, restartOpening);
      // (taxi-wins, S36: fieldKeep [keys] keeps only those of the six others; fieldPin (key, tick) => { car, susp?, brake } | null
      // draws them by a script (null lets go); boostFill: units into the player's meter now; nosFlash: the blue NOS flash at the
      // player's tail (the flash of a bottle taken, no screen push); trailer only)
      if (fieldKeep) { others = others.filter((it) => fieldKeep.includes(it.key)); fieldViews.prepare(others); return others.map((it) => it.key); }
      if (fpin !== undefined) { fieldPin = typeof fpin === 'function' ? fpin : null; return Boolean(fieldPin); }
      if (boostFill) { car3 = { ...car3, boost: gainBoost(car3.boost, boostFill, 'trailer') }; return car3.boost.units; }
      if (nosFlash) {
        const c = lastDrawn;
        if (!c) return false;
        const fx0 = Math.sin(c.heading), fz0 = -Math.cos(c.heading), back = nosFlash.back ?? 2.5;
        fx.pickup(c.x - fx0 * back, (c.y ?? 0) + (nosFlash.up ?? .55), c.z - fz0 * back, 'boost', false);
        return true;
      }
      // (trailer: daxPin (raceTick) => { car, susp } draws and places his car by a script (a wreck) and takes him out
      // of the race, null lets go; daxGone: true takes him off the course (not drawn, no contact, out); field: false
      // takes the six others off it; trafficClear: true clears all street traffic within 320 m of the course)
      if (pin !== undefined) { daxPin = typeof pin === 'function' ? pin : null; if (daxPin) { daxOut = true; ensureView(); } return Boolean(daxPin); }
      // (daxSeat: his car's view and his seated body, which rides in that view's sprung body while he is pinned)
      if (daxSeat) return { view, body: takeover?.body?.(record) ?? null, claim: () => takeover?.claim?.(record) ?? null };
      if (gone !== undefined) { daxGone = Boolean(gone); if (daxGone) daxOut = true; return daxGone; }
      if (field === false) { others = []; return true; }
      // (quiet: true hides the boost cells and the route arrows: a clean frame for the trailer)
      if (quiet !== undefined) { trailerQuiet = Boolean(quiet); fieldViews.setQuiet(trailerQuiet); return trailerQuiet; }
      // (stunt: the trailer's stunt tune for a drift take (drift.mjs STUNT), null lets go; the game never sets it)
      if (stunt !== undefined) { stuntTune = stunt || null; return Boolean(stuntTune); }
      if (trafficClear !== undefined) { trailerTraffic = Boolean(trafficClear); return trailerTraffic; }
      // (the race start take, drift-takes-2: hold the countdown, move the grid's line, smoke the launch)
      if (gridHold !== undefined) { trailerGridHold = Boolean(gridHold); return trailerGridHold; }
      if (gridStart !== undefined) { trailerGridStart = Number.isFinite(gridStart) ? gridStart : null; return trailerGridStart; }
      if (launchBurn !== undefined) { trailerBurn = launchBurn || null; return Boolean(trailerBurn); }
      // (daxCrash: { side (1: struck on his left, pushed right; -1 the other way), closing m/s }: a big hit on
      // Dax now, as from a car or a kerb at his side, by the crash rule (suspension.mjs TUMBLE): he rolls. The
      // trailer's dax-roll shot, waterfront/trailer/.)
      if (daxCrash) {
        if (!dax || dax.susp?.tumble || state.phase !== 'racing') return false;
        const side = daxCrash.side < 0 ? -1 : 1, closing = Math.max(TUMBLE.bigHit, daxCrash.closing ?? 24);
        dax = { ...dax, car: { ...dax.car, lateral: (dax.car.lateral ?? 0) + side * closing * .3, yawRate: (dax.car.yawRate ?? 0) + side * .6 },
          susp: startTumble(dax.susp, { axis: 'roll', angle: dax.susp.roll, rate: -side * TUMBLE.rollGain * closing }), loose: null, flips: (dax.flips ?? 0) + 1 };
        log.push({ type: 'dax-crash', tick: state.tick, side, closing });
        return true;
      }
      // (chase: { won }: the Presidio chase at once, as after the line on the north course, for a test)
      if (chaseTest && state.phase === 'idle') {
        if (!dax) { const s0 = finish - 10; dax = createDax(route, { s: s0, offset: targetOffset(s0), seed: 5, ground, tireHeight: body?.tireHeight }); record.state = dax.car; }
        state = { ...state, phase: 'banner', t: TIMING.banner - 3, raceId: state.raceId + 1, winner: chaseTest.won ? 'player' : 'dax' };
        ensureView();
        story.arm({ won: Boolean(chaseTest.won) });
        return true;
      }
      // (course: the course of the next race, as a pick from the list does: the grid at its start; with
      // stake 'dax' it is run for his $1,000 and the purse, also on a ladder course: the daily shift)
      if (pick) { lastCar = lastCar ?? lastDrawn; return pickCourse(pick, false, false, arguments[0]?.stake === 'dax'); }
      // (fieldHidden: the six others not drawn, to measure what they cost)
      if (fieldHidden !== undefined) { fieldHiddenForTest = Boolean(fieldHidden); return fieldHiddenForTest; }
      // (costOff: the race's cost cuts off, grid-cost.js, to compare a frame with and without them)
      if (costOff !== undefined) { costOffForTest = Boolean(costOff); if (costOffForTest) raceCost.setActive(false); return costOffForTest; }
      // (routeAt: [s, offset] gives the race route's pose there, for a test that places a car)
      if (routeAt) return route.at(routeAt[0], routeAt[1] ?? 0);
      // (fxOwn: false leaves the player's own smoke and spray out of the drawn frames, to measure them)
      if (fxOwn !== undefined) fx.hideOwn(fxOwn === false);
      // (carMask: the player's drawn car in flat magenta, to find its own pixels for the smoke measure)
      if (carMask !== undefined) fx.maskCar(Boolean(carMask));
      // (carScreen: the player's drawn car body as 8 screen points, CSS px, for the smoke measure)
      if (carScreen) return carOnScreen();
      if (Number.isFinite(daxPace)) paceBase = daxPace;
      if (autopilot !== undefined) {
        auto = autopilot;
        autoView = auto && auto.race ? { ...auto, drive: (car, pos) => ramInput(car, pos) ?? raceAutopilot(route, car, pos, {
          ...PLAYER_DRIVE, cruise: auto.cruise ?? 60, drift: auto.drift !== false, boost: auto.boost !== false, lane: auto.lane?.(car, pos) ?? null,
          pips: pipsReady(car3.boost), firing: firing(car3.boost), drifting: car3.drift.phase === 'drift',
        }) } : auto;
      }
      return { paceBase, auto };
    },
    // ---------------------------------------------- the cars and the physics (loose-cars.mjs; waterfront/race/rockets)
    /** Every rival's car this tick: { key, name, model, car, susp, x, z, vx, vz, heading, view, root (the drawn chassis or null), half, mass, state }. */
    raceCars() {
      if (!dax && !others.length) return [];
      const list = daxDriving() || (dax && loose.has('race:dax')) ? [{ key: 'race:dax', entry: FIELD[0], d: dax }, ...others] : others;
      return list.map((it) => {
        const own = it.key === 'race:dax' ? view : null, l = loose.get(it.key);
        return { key: it.key, name: it.entry.name, model: it.entry.model, car: it.d.car, susp: it.d.susp, ...(l?.at ?? poseOf(it.d.car)), view: own,
          root: it.key === 'race:dax' ? own?.root ?? own?.body?.parent ?? gridBody.root : fieldViews.root(it.key), half: BODY.half, mass: BODY.mass, state: l?.state ?? 'driving' };
      });
    },
    /** Take a rival's car from its driver; `how`: 'rocket' or 'crash'. Returns its raceCars() entry, or null (no such car, loose already, or he drives the taxi). */
    release(key, { how = 'crash' } = {}) {
      const it = key === 'race:dax' ? (daxDriving() && !inTaxi ? { d: dax } : null) : others.find((o) => o.key === key);
      if (state.phase !== 'racing' || !it || !letGo(loose, key, it.d.car, how)) return null;
      log.push({ type: 'loose', key, how, tick: state.tick });
      return this.raceCars().find((c) => c.key === key) ?? null;
    },
    /** What a wreck did to a car still driving: its velocity change, m/s (x east, z south). */
    bump(key, dvx, dvz) {
      const hit = (d) => { const s = Math.sin(d.car.heading), c = Math.cos(d.car.heading); return { ...d, car: { ...d.car, speed: d.car.speed + s * dvx - c * dvz, lateral: (d.car.lateral ?? 0) + c * dvx + s * dvz } }; };
      if (loose.has(key)) return;
      if (key === 'race:dax') { if (daxDriving()) { dax = hit(dax); record.state = dax.car; } }
      else others = others.map((it) => (it.key === key ? { ...it, d: hit(it.d) } : it));
    },
    /** Where the physics has a loose car now ({ x, y, z, vx, vz, heading }); null takes a wreck off the road. */
    placeLoose: (key, at) => placeCar(loose, key, at),
    /** 'back': its driver races on from where he was hit, from a stop. 'out': the car is out of the race. */
    settle(key, how) {
      const l = loose.get(key);
      if (!l || l.state === 'out') return false;
      if (how === 'out') { l.state = 'out'; if (key === 'race:dax') daxOut = true; log.push({ type: 'out', key, how: l.how, tick: state.tick }); return true; }
      loose.delete(key);
      // (every other car where it stands now, wrecks and the player too: never put back into one)
      const there = this.raceCars().filter((c) => c.key !== key).concat(lastDrawn ? [lastDrawn] : []);
      // (a rocket's flip: back behind where it was hit, and behind the player when he is near: issue 712)
      const again = (d) => {
        const s0 = rejoinAt(d.progress.best, you.best, l.how);
        const n = putBack(d, s0, { route, targetOffset, ground, tireHeight: body?.tireHeight,
          cars: there.map((c) => route.nearest(c.x, c.z, s0)) }, 'flip', 0);
        return l.how === 'rocket' ? { ...n, progress: { ...n.progress, best: Math.min(n.progress.best, n.progress.s) } } : n;
      };
      if (key === 'race:dax') { dax = again(dax); record.state = dax.car; }
      else others = others.map((it) => (it.key === key ? { ...it, d: again(it.d) } : it));
      return true;
    },
    // (the caption, for the story's voices)
    showLine, hideLine, lineUp,
    /** The player's NOS, for its sound: nos() above (nos-sound.mjs). bursts and empties only count up. */
    /** Call fn({ tick, dt, phase }) on each fixed step of the race, after the rivals have moved. Returns the way to stop. */
    onTick(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /**
     * The race's clock for the ghost (waterfront/ghost): { phase, raceId, courseId, ticks, crossed }.
     * ticks: sim ticks since the green light (0 before it); crossed: the player's time at the line
     * in seconds, or null. One object, written again on each call.
     */
    clock() {
      clockOut.phase = state.phase; clockOut.raceId = state.raceId; clockOut.courseId = course.id;
      clockOut.ticks = state.phase === 'racing' ? state.tick - state.startTick : 0;
      clockOut.crossed = crossedAt.get('player') ?? null;
      return clockOut;
    },
    /** The fans at the curb, for promenade/tumble.mjs. */
    fans: () => fans?.people() ?? [],
    /** Fans line the curb of this race (promenade/race-quiet.mjs). */
    lined: () => Boolean(spectators && camera && course.opening),
    info: () => ({
      rematch: rematch && { ...rematch },
      phase: state.phase, t: state.t, tick: state.tick, raceId: state.raceId, openingRun: state.openingRun, races: state.races, wins: state.wins, losses: state.losses,
      winner: state.winner, how: state.how, deltaCents: state.deltaCents, leader: state.leader, leadChanges: state.leadChanges,
      raceSeconds: state.phase === 'racing' ? (state.tick - state.startTick) / HZ : state.raceTicks / HZ,
      worldHold: { waiting: worldWait, heldTicks: worldHeldTicks }, locked: locked(state), brakesHeld: brakesHeld(state), noticeOpen: noticeOpen(state, lastBlocked), narrated: state.narrated,
      player: { ...you }, dax: dax && { s: dax.progress.best, v: daxSpeed(), offset: dax.lane, pose: { x: dax.car.x, z: dax.car.z, heading: dax.car.heading, y: dax.car.y },
        car: { speed: dax.car.speed, lateral: dax.car.lateral, yawRate: dax.car.yawRate, grip: dax.car.grip, roll: dax.susp?.roll ?? 0 },
        loose: dax.loose && { ...dax.loose }, held: dax.held, cap: dax.cap ?? null, block: dax.block ?? null, hits: dax.hits, spins: dax.spins, resets: dax.resets, watchResets: dax.watchResets ?? 0, mistakes: dax.mistakes, lastHit: dax.lastHit,
        why: dax.why ?? null, tactics: { ...dax.tactics }, cells: dax.cells, bursts: dax.bursts, vehicle: inTaxi ? 'taxi' : 'riptide-spider', back: dax.back ? { ...dax.back } : null,
        drift: { phase: dax.rc.drift.phase, count: dax.rc.drift.count, total: dax.rc.drift.total }, taken: Boolean(record.taken), stolen: Boolean(stolen), out: daxOut, pinned: Boolean(daxPin), gone: daxGone },
      start: { at: startAt && { ...startAt }, button: lastButton && { ...lastButton }, arrival: arrival && { side: arrival.side, t: arrival.t, done: arrival.done,
        target: arrival.plan && { ...arrival.plan.target }, from: arrival.plan && { ...arrival.plan.from } } },
      waypoints: waypoints.info(), fans: fans?.info() ?? null, fieldTrial: { ...trial.info(), cars: sizeNow(), kept, frames: FRAMES.length, cut: fieldCut },
      playerDrift: { drift: { phase: driftNow().phase, count: driftNow().count, level: driftNow().level }, kicks: stats.kicks },
      swap: swap && { phase: swap.phase, t: +swap.t.toFixed(2), door: swap.door, runner: swap.runner, eta: swap.eta }, inTaxi,
      course: { id: course.id, name: course.name, km: +(course.length / 1000).toFixed(2), laps: course.laps, lap: lapOf(course, you?.best ?? course.start), finish: course.finish, start: course.start, lapLength: course.lapLength, level: levelNow(), pace: course.pace ?? 1 },
      field: {
        order: lastOrder, rows: standingRows().map((r) => ({ key: r.key, name: r.name, gapS: r.gapS === null ? null : +r.gapS.toFixed(2), done: r.done })),
        crossed: Object.fromEntries([...crossedAt].map(([k, t]) => [k, +t.toFixed(2)])), playerSlot: order ? order.player + 1 : null,
        result: fieldResult && { order: fieldResult.order, position: fieldResult.position, purse: fieldResult.purse, course: fieldResult.course, reward: fieldResult.reward, how: fieldResult.how, level: fieldResult.level, prize: fieldResult.prize,
          seconds: fieldResult.seconds, best: fieldResult.best ?? null },
        cars: others.map((it) => ({ key: it.key, name: it.entry.name, model: it.entry.model, s: +it.d.progress.best.toFixed(1), v: +Math.hypot(it.d.car.speed, it.d.car.lateral ?? 0).toFixed(1),
          x: +it.d.car.x.toFixed(1), z: +it.d.car.z.toFixed(1), heading: +it.d.car.heading.toFixed(3), resets: it.d.resets, watch: it.d.watchResets ?? 0, spins: it.d.spins, hits: it.d.hits, why: it.d.why ?? null })),
        out: [...loose].map(([key, l]) => ({ key, state: l.state, how: l.how })), pack: fieldViews.packInfo(), size: entries.length + 1,
        views: fieldViews.info(), parkHeld: parkHold?.held ?? [], menu: menu.isOpen() ? menu.items() : null, menuSelected: menu.isOpen() ? menu.selected() : null,
      },
      steal: { stolen: stolen && { at: stolen.at, phase: stolen.phase }, record: record.id, view: record.viewKey, takeable: Boolean(dax && !stolen && daxSpeed() < TAKE_SPEED),
        ready: { driving: daxDriving(), view: Boolean(view), own: Boolean(record.ownView), body: Boolean(takeover?.ready?.(record)), slow: daxSpeed() < TAKE_SPEED, taken: Boolean(record.taken), occupied: Boolean(record.occupied) } },
      finish, honks, hiddenTraffic: hidden.size, daxView: Boolean(view), daxGridBody: gridBody.visible, paceBase, autopilot: auto, finishGate: gate.visible,
      driver: takeover?.seated().find((f) => f.id === record.id) ?? null,
      caption: caption && state.tick < caption.until ? caption.who + ': ' + caption.text : null,
      count: count && state.tick < count.until ? count.text : null, banner: banner?.text ?? null,
      notice: notice(), balanceBefore, events: log.slice(), story: story.info(),
      pause: { ...pause, digit: countInDigit(pause) },
      m3: {
        tuneOn, practice,
        boost: { units: car3.boost.units, pips: pipsReady(car3.boost), firing: firing(car3.boost), bursts: car3.boost.bursts, spent: car3.boost.spent, gained: car3.boost.gained, now: { units: meterNow().units, firing: firing(meterNow()) } },
        street: { pips: pipsReady(street), firing: firing(street), bursts: street.bursts }, // (the meter outside a race)
        moves: { ...moves.stats, chain: moves.chain, draft: moves.sling.draft },
        drift: { phase: car3.drift.phase, level: car3.drift.level, time: car3.drift.time, total: car3.drift.total, best: car3.drift.best, count: car3.drift.count },
        pickups: { cells: cells.length, boostCells: cells.filter((c) => c.type === 'boost').length, gold: cells.filter((c) => c.type === 'gold').length,
          player: pickups.taken.player ?? 0, playerGold: pickups.gold.player ?? 0, dax: pickups.taken.dax ?? 0, visible: pickupsView.info().visible,
          ready: pickups.ready.filter((t) => t <= state.tick).length },
        launch: { ...launch, result: stats.launch }, slipSeconds, nearMisses: nearCount, respawns, grace: state.tick < graceUntil, help: { ...help },
        dax: dax ? { units: dax.rc.boost.units, firing: firing(dax.rc.boost), bursts: dax.bursts, cells: stats.daxCells, next: DAX_BOOST.at[dax.next] ?? null } : null,
        stats: { ...stats }, fx: fx.info(), scuffs: (scuffs?.list ?? []).map((k) => ({ ...k })), hud: boostHud.info(), nosHint: nosHint.info(), startHint: startHint.info(), cost: raceCost.info(),
      },
    }),
  };
}
