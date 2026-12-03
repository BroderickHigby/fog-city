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
import { createRaceState, stepRace, requestRace, startNow, stopRace, restartCountdown, locked, brakesHeld, racing, noticeOpen, STAKE_CARD, STAKE_CENTS, LINES, TIMING, HZ } from './state.mjs';
import { START, startButton, startWhere, arrivalPlan, arrivalAt } from './start.mjs';
import { createWaypoints } from './waypoints-view.js';
import { COURSE, finishMetre, gridPoses, createProgress, advanceProgress, crossed, standings, respawnPose, respawnSpeed, RESPAWN, raceClock, wrongWay, createHelp, stepHelp, upright } from './course.mjs';
import { bandPace, DAX_BOOST } from './rival-rail.mjs';
import { createDax, stepDax, receiveHit, daxCircles, daxBody, daxPoseAt, daxGain, seedOf, readyCells, DAX_DRIVE } from './rival-driver.mjs';
import { createSwap, stepSwap, resultLine } from './swap.mjs';
import { buildCourses, courseCells } from './courses.mjs';
import { FIELD, createField, gridSlots, gridOrder, stepRivals, standings as fieldStandings, carView, purseFor, PURSE } from './field.mjs';
import { createFieldViews, createStandingsHud, createCourseMenu, holdParkGroups, ordinal } from './field-game.js';
import { railHoldFor } from './rail-hold.mjs';
import { RACE_TUNES } from './tune.mjs';
import { sportsVehicles } from '../street-vehicles.mjs';
import { DAX_FILE } from '../occupants/roster.mjs';
import { TAKE_SPEED } from '../any-car/rules.mjs';
import { GO_TICK } from './state.mjs';
import { BOOST, gainBoost, firing, pipsReady, createLaunch, stepLaunch, LAUNCH, inSlipstream, nearMisses } from './boost.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar } from './race-car.mjs';
import { layoutPickups, crosswalksNear, createPickups, stepPickups } from './pickups.mjs';
import { raceAutopilot } from './autopilot.mjs';
import { createPickupsView } from './pickups-view.js';
import { createRaceFx } from './fx.js';
import { createBoostHud } from './hud-boost.js';
import { circleBlocked } from '../../src/sim/world.ts';
import { signedDollars } from '../taximeter.mjs';
import { createPause, checkPause, tickPause, countInDigit } from './pause.mjs';
import { createForfeit } from './forfeit.mjs';
import { carCircles, makeCar } from '../../src/sim/car.ts';

// The race's own modules main.js reaches through this one import.
export { carLimits, stepCarBody } from './car-step.mjs';
export { activeTune, tuneParam, TUNE_START_METRE } from './tune.mjs';
export { raceKeys, createRaceKeysState } from './input.mjs';

export const DAX_PAINT = '#d4127a';
/** The field's race rules: the race ends `dnf` s after the first car is in (a car not in by then is placed by its counted metre). */
export const FIELD_RULES = Object.freeze({ dnf: 45 });
const ACTIVE = ['grid', 'countdown', 'racing', 'banner', 'result'];
const RIPTIDE = sportsVehicles.find((m) => m.id === 'riptide-spider');
/** What Dax says when the player's car spins him, and when the player takes his car (M5 voices them). */
export const CONTACT_LINES = Object.freeze({
  spun: ['Whoa! Okay. That was a strategic pivot.', 'Was that contact? I\'m telling my lawyer. I don\'t have a lawyer.', 'Rude! I meant to face that way.'],
  stolen: ['Hey! That\'s a lease! Give me back the asset!', 'You can\'t take my car! I\'m a founder!', 'Okay, fine, I was getting out anyway. Slowly. With dignity.'],
  swapped: ['Fine. I\'ll take yours. It smells like airport.', 'Your taxi? Sure. Disruption goes both ways!', 'Nobody steals from me. I borrow back.'],
  out: 'Dax is out of his car · finish to win the $1,000',
  running: 'Dax is running for your taxi',
});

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
export function createRace({ scene, route, ground, springs, createView, takeover, meter, audio, traffic, onGrid, $, world = null, crosswalks = [], chase = null, camera = null, body = null,
  roads = null, rivalView = null, parkLife = () => globalThis.__parkLife ?? null, onEnd = null }) {
  let state = createRaceState();
  // Courses (courses.mjs): the north route is the first; the race runs on `route` (the chosen course's).
  const north = route;
  const courses = buildCourses(roads, north);
  let course = courses[0];
  let finish = course.finish;
  // M4: Dax's car and driver (rival-driver.mjs), or null off the grid; `stolen` once the player has taken it.
  let dax = null, stolen = null, daxOut = false;
  // Second pass: the swap into the player's taxi (swap.mjs) once his car is taken, and the taxi he drives.
  let swap = null, inTaxi = false;
  const taxiRecord = { id: 'race:dax-taxi', occupied: true, seed: 64, body: DAX_FILE, state: { x: 0, y: 0, z: 0, heading: 0 }, dax: true };
  // Item 11: where a button start begins ({ where: 'here' | 'ferry', s }, null for a honked race), and
  // Dax's arrival beside the player ({ plan, t, done }) before the countdown.
  let startAt = null, arrival = null, buttonAt = -1, buttonWhere = null;
  let you = createProgress();
  let view = null, loading = null;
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
  let paceBase = 1, auto = null, autoView = null, honks = 0, lastStand = null, balanceBefore = 0, pendingHorn = false;
  const hidden = new Map();
  const log = [];
  // The pause and the 3, 2, 1 count-in (pause.mjs). A hidden tab stops the frame loop, so the
  // race clock stops with it; the next drawn frame pauses, and the count-in follows.
  let pause = createPause(), tabHidden = false;
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (globalThis.document.hidden) tabHidden = true; });
  // The forfeit record (forfeit.mjs): leaving a race after Go (a reload, a closed tab, "Start in
  // another neighborhood") books the stake as a loss on the next load, in the same wallet.
  let storage = null;
  try { storage = globalThis.localStorage ?? null; } catch { storage = null; }
  const forfeit = createForfeit({ storage, locks: globalThis.navigator?.locks ?? null });
  const moneyId = (raceId) => 'race:' + session + ':' + raceId + ':leg1';
  let lostOnLoad = 0, lostUntil = -1;
  forfeit.recover((id, cents) => meter.adjust(id, cents)).then((lost) => {
    if (!lost.length) return;
    lostOnLoad = lost.length;
    lostUntil = state.tick + 8 * HZ;
    say('Dax', LINES.forfeit[0]);
  }).catch((error) => console.warn('Race forfeit record', error));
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
  const fx = createRaceFx(scene, camera, ground);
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
  // The field (field.mjs): the six rivals besides Dax, their drawn cars, the standings and the course list.
  let others = [], order = null, crossedAt = new Map(), parkHold = null, dnfAfter = null;
  const fieldViews = createFieldViews({ scene, rivalView, takeover, springs });
  const standingsHud = createStandingsHud();
  const menu = createCourseMenu({ onPick: (id) => pickCourse(id) });
  let pendingPick = null, lastCar = null;
  /** A course picked from the list: the race starts there (the grid at its start; far away, the player is taken there). */
  function pickCourse(id) {
    if (state.phase !== 'idle' && state.phase !== 'offered') return false;
    pendingPick = id;
    startAt = { where: 'grid', course: id };
    const r = startNow(state, null);
    state = r.state;
    handle(r.events, lastCar);
    if (state.phase !== 'grid') { startAt = null; pendingPick = null; }
    return state.phase === 'grid';
  }
  let lastHit = null, prevLateral = 0;
  const CAR_REACH = 2.3;
  const boostHud = createBoostHud($);
  let car3 = createRaceCar(0); // the player's drift and meter
  let launch = createLaunch();
  let tuneOn = false, practice = false, raceVisible = false;
  let slipSeconds = 0, slipNoticeAt = -Infinity, nearCount = 0, nearMemory = new Map(), lastBodies = [];
  const speeds = new Float64Array(HZ); // the player's speed over the last second, for the rolling respawn
  let graceUntil = -1, respawns = 0;
  // Help for a car that is stuck or off the course (drive notes 2026-11-29, item 1): course.mjs raceHelp.
  let help = createHelp();
  const stats = { bursts: 0, kicks: 0, best: 0, driftSeconds: 0, gained: {}, launch: null, daxCells: 0, daxBursts: 0, daxHits: 0, daxSpins: 0, daxResets: 0, steals: 0 };
  function resetM3() {
    pickups = createPickups(cells);
    car3 = createRaceCar(0);
    launch = createLaunch();
    slipSeconds = 0; nearCount = 0; nearMemory = new Map(); graceUntil = -1; respawns = 0; help = createHelp();
    Object.assign(stats, { bursts: 0, kicks: 0, best: 0, driftSeconds: 0, gained: {}, launch: null, daxCells: 0, daxBursts: 0, daxHits: 0, daxSpins: 0, daxResets: 0 });
  }
  function pay(kind, text, level) { boostHud.pay(kind, text, level); }
  function gain(units, source) { car3 = { ...car3, boost: gainBoost(car3.boost, units, source) }; }

  function ensureView() {
    if (view || loading) return loading;
    loading = createView().then((v) => {
      view = v;
      record.ownView = v;
      v.setPaint(DAX_PAINT);
      v.setVisible(ACTIVE.includes(state.phase) && dax !== null);
      if (dax) takeover?.seat(record, v.cabin);
      loading = null;
      return v;
    }).catch((error) => { console.warn('Dax car unavailable', error); loading = null; });
    return loading;
  }
  // The race corridor is a closed course in M1: traffic cars within 30 m of the route leave the
  // street for the race and come back where they were afterwards.
  function clearCourse(car) {
    for (const v of traffic?.vehicles ?? []) {
      if (v.taken || hidden.has(v)) continue;
      const c = v.state;
      if (Math.hypot(c.x - car.x, c.z - car.z) > 320) continue;
      const near = route.nearest(c.x, c.z);
      if (near.dist > 30 || near.s > finish + 60) continue;
      hidden.set(v, c);
      v.state = { ...c, x: c.x + 1e5, z: c.z + 1e5, speed: 0, lateral: 0, yawRate: 0 };
      v.active = false;
    }
  }
  function restoreCourse() {
    for (const [v, c] of hidden) if (!v.taken) v.state = c;
    hidden.clear();
  }
  function say(who, text) {
    const ticks = Math.round((2.6 + text.length * 0.045) * HZ);
    caption = { who, text, until: state.tick + ticks };
  }
  function handle(events, car) {
    for (const e of events) {
      log.push({ type: e.type, tick: state.tick, ...(e.winner ? { winner: e.winner } : {}), ...(e.leader ? { leader: e.leader } : {}) });
      if (log.length > 60) log.shift();
      switch (e.type) {
        case 'caption': say(e.who, e.text); break;
        case 'offer': ensureView(); break;
        case 'accept':
          // (after a car taken from him Dax has a new one: a new record and a new view)
          if (stolen) { record = newRecord(); view = null; loading = null; stolen = null; }
          daxOut = false; swap = null; leaveTaxi();
          ensureView();
          resetM3();
          forfeit.begin({ lock: 'fog-city-race:' + session + ':' + e.raceId, money: moneyId(e.raceId), stakeCents: STAKE_CENTS });
          balanceBefore = meter.read().cents;
          // (the course of this race: the one picked from the list, else the Ferry Building to the Marina)
          useCourse(courses.find((c) => c.id === pendingPick) ?? courses[0]);
          pendingPick = null;
          you = createProgress(course.start);
          banner = null; count = null; lastStand = null;
          if (car) clearCourse(car);
          break;
        case 'grid': {
          // The field on the grid (field.mjs): 2 by 4 behind the course's start line, the player's slot
          // drawn from the middle rows, Dax and the six others in the rest; the player is put on it.
          const seed = seedOf(session + ':' + state.raceId);
          order = gridOrder(seed);
          const field = createField(course, { seed, order, ground, tireHeight: body?.tireHeight });
          dax = field[0].d;
          others = field.slice(1);
          fieldViews.prepare(others);
          record.state = dax.car;
          const slot = gridSlots(course)[order.player];
          onGrid({ x: slot.x, z: slot.z, heading: slot.heading, y: ground(slot.x, slot.z) }, course.north ? north : route);
          you = { ...createProgress(slot.s) };
          crossedAt = new Map(); dnfAfter = null; fieldResult = null;
          arrival = null;
          if (view) { view.setVisible(true); takeover?.seat(record, view.cabin); }
          gate.visible = true;
          // People in the parks step off the course for the race (field-game.js holdParkGroups), and the
          // streetcars and cable cars that would enter it wait short of it (rail-hold.mjs).
          parkHold?.restore();
          parkHold = holdParkGroups(parkLife?.(), course);
          body?.rails?.(railHoldFor(course));
          break;
        }
        case 'honk':
          honks++;
          count = { text: String(4 - e.n), until: state.tick + TIMING.honkGap };
          audio()?.otherHorn?.(e.seconds, e.n === 3);
          break;
        case 'go': count = { text: 'Go', until: state.tick + HZ }; forfeit.stage('leg1'); break;
        case 'restart': count = null; launch = createLaunch(); break;
        case 'finish': {
          const lock = forfeit.pending()?.lock;
          Promise.resolve(meter.adjust(moneyId(e.raceId), e.deltaCents)).finally(() => forfeit.end(lock));
          const won = e.winner === 'player';
          // The field's order at the line, and the purse by the player's position (field.mjs PURSE).
          const finalOrder = fieldStandings(fieldCars());
          const position = finalOrder.indexOf('player') + 1;
          const purse = e.how === 'forfeit' ? 0 : purseFor(position);
          if (purse) Promise.resolve(meter.adjust(moneyId(e.raceId).replace(/:leg1$/, ':purse'), purse)).catch(() => {});
          fieldResult = { order: finalOrder, cars: new Map(fieldCars().map((c) => [c.key, c])), rows: new Map(standingRows().map((r) => [r.key, r])), position, purse, course: course.name };
          banner = {
            won, how: e.how, seconds: e.seconds,
            text: ordinal(position) + ' of ' + finalOrder.length + '. ' + resultLine({ won, how: e.how, playerInDaxCar: Boolean(stolen), daxInTaxi: inTaxi }) + (purse ? ' Purse +$' + (purse / 100).toFixed(0) + '.' : ''),
          };
          count = null;
          break;
        }
        case 'end':
          forfeit.end();
          car3 = settleRaceCar(car3);
          restoreCourse();
          banner = null; count = null; dax = null; startAt = null; arrival = null; swap = null;
          leaveTaxi();
          others = []; order = null; fieldViews.hideAll(); standingsHud.hide();
          parkHold?.restore(); parkHold = null;
          body?.rails?.(null);
          if (!course.north) onEnd?.();
          // (a car the player has taken stays the player's: its view is the player's ride now)
          if (view && !stolen) view.setVisible(false);
          if (!stolen) takeover?.unseat(record);
          tag.visible = false;
          gate.visible = false;
          break;
        case 'result': banner = null; break;
        case 'cancelled': forfeit.end(); break;
        case 'withdrawn': case 'declined': break;
        default: break;
      }
    }
  }

  /** Dax's car is in the race (on the grid to the result) and is his own (not staged or taken), or the player's taxi he took. */
  const daxDriving = () => Boolean(dax) && (inTaxi || (!record.taken && !stolen));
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
    if (daxDriving()) list.push({ key: 'race:dax', entry: FIELD[0], d: dax });
    list.push(...others);
    if (!list.length) return;
    const playerOn = phase === 'racing' && near ? carView('player', walker ? { ...car, speed: 0, lateral: 0 } : car, near) : null;
    const split = (point) => {
      const out = [], people = [];
      for (const c of body?.obstacles?.(point) ?? []) { if (c.dax) continue; if (c.person) people.push(c); out.push(c); }
      if (walker) { people.push(walker); out.push(...carCircles(car)); }
      return { out, people };
    };
    // (the street round each rival, once a tick: its obstacles, the people among them, and the player on foot)
    const cache = new Map();
    const around = (point) => { const k = point.x.toFixed(2) + ',' + point.z.toFixed(2); if (!cache.has(k)) cache.set(k, split(point)); return cache.get(k); };
    // (gates: the course's own, so a rival counts its laps and its finish on every course)
    const r = stepRivals(list, { route, world, dt, racing: phase === 'racing', hold: phase === 'grid' || phase === 'countdown', finish, gates: course.gates, targetOffset,
      done: (it) => crossedAt.has(it.key), viewer: { x: car.x, z: car.z },
      boostSpots: course.north ? DAX_BOOST.at : course.boostSpots ?? [], feel: body?.feel ?? null, tireHeight: body?.tireHeight ?? (() => 0), ground, player: playerOn,
      people: (point) => around(point).people, obstacles: (point) => around(point).out,
      // (a course's own pace: the field's speed on its streets, against the player's car, courses.mjs)
      pace: (it) => bandPace(paceBase * (course.pace ?? 1), (it.d.progress.best - you.best) / Math.max(8, Math.hypot(it.d.car.speed, it.d.car.lateral ?? 0)), finish - it.d.progress.best),
      leadS: (it) => (it.d.progress.best - you.best) / 20, cells: (it) => rivalCells(it.d) });
    for (const it of r.list) {
      if (it.key === 'race:dax') {
        dax = it.d;
        if (inTaxi) { taxiRecord.state = dax.car; body?.taxi?.set?.(dax.car, dax.susp); }
        else record.state = dax.car;
      }
    }
    others = r.list.filter((it) => it.key !== 'race:dax');
    for (const e of r.events) {
      if (e.key !== 'race:dax') continue;
      if (e.type === 'burst') stats.daxBursts++;
      if (e.type === 'reset') stats.daxResets++;
      if (e.type === 'mistake') log.push({ type: 'dax-mistake', kind: e.kind, tick: state.tick });
    }
    stats.rivalHits = (stats.rivalHits ?? 0) + r.hits.length;
  }
  /** Every car in the race for the standings: { key, name, colour, best, at, player }. */
  function fieldCars() {
    const out = [{ key: 'player', name: 'You', colour: '#ffd23a', best: you.best, at: crossedAt.get('player') ?? null, player: true }];
    if (dax) out.push({ key: 'race:dax', name: FIELD[0].name, colour: FIELD[0].paint, best: daxOut ? Math.min(dax.progress.best, finish - 1) : dax.progress.best, at: crossedAt.get('race:dax') ?? null });
    for (const it of others) out.push({ key: it.key, name: it.entry.name, colour: it.entry.paint, best: it.d.progress.best, at: crossedAt.get(it.key) ?? null });
    return out;
  }
  let lastOrder = null, fieldResult = null, fieldHiddenForTest = false;
  /** The standings for the HUD: [{ key, name, colour, player, gapS (s behind the leader), done }]. */
  function standingRows() {
    if (!dax && !others.length) return [];
    const cars = fieldCars(), byKey = new Map(cars.map((c) => [c.key, c]));
    const keys = fieldStandings(cars), lead = byKey.get(keys[0]);
    const v = Math.max(8, Math.hypot(lastDrawn?.speed ?? 20, lastDrawn?.lateral ?? 0));
    return keys.map((k, i) => {
      const c = byKey.get(k);
      const gapS = i === 0 ? null : c.at !== null && lead.at !== null ? c.at - lead.at : Math.max(0, (lead.best - c.best) / v);
      return { key: k, name: c.name, colour: c.colour, player: Boolean(c.player), gapS, done: c.at !== null };
    });
  }
  /** The bodies a near miss can count: vehicles among the car's obstacles (main.js), and Dax. */
  function nearBodies() {
    const out = new Map();
    for (const c of lastBodies) {
      const b = c.body;
      if (!b?.key || c.person || b.breakSpeed !== undefined || out.has(b.key)) continue;
      out.set(b.key, { key: b.key, x: b.x ?? c.x, z: b.z ?? c.z, vx: b.vx ?? 0, vz: b.vz ?? 0, heading: b.box?.heading ?? 0, hl: b.box?.hl ?? c.r, hw: b.box?.hw ?? c.r });
    }
    if (daxDriving()) { const b = daxBody(dax); out.set('dax', { key: 'dax', x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, vx: b.vx, vz: b.vz }); }
    return [...out.values()];
  }
  /**
   * One sim tick. ctx: { car, horn (rising edge), blocked, driving, throttle (the player's own), touch,
   * dt, walker (the player on foot, or null) }.
   */
  function tick({ car, horn = false, blocked = null, driving = false, throttle = 0, touch = false, dt = 1 / HZ, walker = null }) {
    const input = { horn: horn || pendingHorn, blocked, driving };
    pendingHorn = false;
    speeds[state.tick % HZ] = Math.hypot(car.speed, car.lateral ?? 0);
    // (the player's car met a wall or a car on the last step: sparks off the side that went into it)
    if (!walker && car.sinceContact === 0 && (car.impactSpeed ?? 0) > 1) lastHit = { tick: state.tick, speed: car.impactSpeed, side: Math.sign(prevLateral) || Math.sign(car.yawRate ?? 0) || 1 };
    prevLateral = car.lateral ?? 0;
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
        dax = createDax(route, { car: { ...taxi, speed: 0, lateral: 0, yawRate: 0 }, tune, progress: dax.progress, seed: dax.seed, ground, tireHeight: body?.tireHeight });
        daxOut = false;
        enterTaxi(dax.car);
        say('Dax', CONTACT_LINES.swapped[(state.raceId + stats.steals) % CONTACT_LINES.swapped.length]);
        log.push({ type: 'swapped', tick: state.tick });
      } else if (r.boarded) swap = { ...swap, phase: 'out' };
    }
    // Item 11: Dax's arrival on the grid: planned once the player's car stands, then driven in.
    if (state.phase === 'grid' && arrival && !arrival.done && dax) stepArrival(car, dt);
    input.gridReady = !arrival || arrival.done;
    const near = state.phase === 'racing' ? route.nearest(car.x, car.z, you.s) : null;
    let leadS = 0;
    if (state.phase === 'racing') {
      you = advanceProgress(you, near, course.gates);
      help = stepHelp(help, { speed: Math.hypot(car.speed, car.lateral ?? 0), dist: near.dist, upright: upright(car) }, dt);
      const before = standings(you.best, dax ? dax.progress.best : COURSE.start, car.speed, daxSpeed());
      leadS = (before.leader === 'dax' ? 1 : -1) * before.gapS;
      fieldStep(car, walker, near, dt);
      // Pickups: the player first, then Dax (in his own car), then the others.
      const takers = [{ who: 'player', x: car.x, z: car.z }];
      if (daxDriving()) takers.push({ who: 'dax', x: dax.car.x, z: dax.car.z });
      for (const it of others) takers.push({ who: it.key, x: it.d.car.x, z: it.d.car.z });
      const pk = stepPickups(pickups, takers, state.tick);
      pickups = pk.pickups;
      for (const t of pk.taken) {
        pickupsView.collected(t.id);
        if (t.who === 'player') { gain(t.units, t.type === 'gold' ? 'gold' : 'cell'); pay(t.type === 'gold' ? 'gold' : 'cell', t.type === 'gold' ? 'Gold cell · meter full' : 'Boost cell +25'); }
        else if (t.who === 'dax') { dax = daxGain(dax, t.units, t.type); stats.daxCells++; }
        else { const i = others.findIndex((it) => it.key === t.who); if (i >= 0) others[i] = { ...others[i], d: daxGain(others[i].d, t.units, t.type) }; }
      }
      // Slipstream: 0 to 25 m behind any car of the field and within 2 m sideways.
      const slipCars = [...(daxDriving() ? [dax] : []), ...others.map((it) => it.d)];
      const dn = slipCars.map((d) => route.nearest(d.car.x, d.car.z, d.progress.s)).find((n) => inSlipstream({ s: near.s, d: near.d }, { s: n.s, d: n.d })) ?? null;
      if (dn) {
        slipSeconds += dt;
        gain(BOOST.gains.slipPerS * dt, 'slip');
        if (state.tick - slipNoticeAt > 4 * HZ) { slipNoticeAt = state.tick; pay('slip', 'Slipstream · +5 a second'); }
      }
      // Near misses: a vehicle passed with under 0.9 m between the bodies.
      const nm = nearMisses(car, nearBodies(), nearMemory, state.tick);
      nearMemory = nm.memory;
      for (const key of nm.keys) { nearCount++; gain(BOOST.gains.nearMiss, 'nearMiss'); pay('near', 'Near miss +5'); }
      // The line: each car's tick as it crosses. The race ends when the player crosses (the stake goes
      // to whichever of the player and Dax crossed first), or 45 s after the first car in.
      const t = (state.tick - state.startTick) / HZ;
      if (!crossedAt.has('player') && crossed(you, finish, course.gates)) crossedAt.set('player', t);
      if (dax && !daxOut && !crossedAt.has('race:dax') && crossed(dax.progress, finish, course.gates)) crossedAt.set('race:dax', t);
      for (const it of others) if (!crossedAt.has(it.key) && crossed(it.d.progress, finish, course.gates)) crossedAt.set(it.key, t);
      if (crossedAt.size && dnfAfter === null) dnfAfter = t + FIELD_RULES.dnf;
      const youIn = crossedAt.has('player'), daxIn = crossedAt.has('race:dax');
      const daxNow = dax ? dax.progress.best : course.start;
      const stand = standings(you.best, daxNow, car.speed, daxSpeed());
      input.player = you.best; input.dax = daxOut ? Math.min(daxNow, finish - 1) : daxNow; input.gapM = stand.gapM;
      const out = dnfAfter !== null && t >= dnfAfter;
      input.finished = youIn || out ? (daxIn && (!youIn || crossedAt.get('race:dax') < crossedAt.get('player')) ? 'dax' : youIn ? 'player' : (you.best >= daxNow ? 'player' : 'dax')) : null;
      lastStand = stand;
      lastOrder = fieldStandings(fieldCars());
      if (state.tick % 30 === 0) clearCourse(car);
    } else if (dax && (!arrival || arrival.done)) {
      // On the grid and in the count they hold; after the line they roll to a stop on their lines.
      fieldStep(car, walker, null, dt);
    }
    const r = stepRace(state, input);
    state = r.state;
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
    if (!tuneOn && !ACTIVE.includes(state.phase)) { practice = true; car3 = { ...car3, boost: gainBoost(car3.boost, BOOST.max, 'practice') }; }
    tuneOn = true;
    // (with ?tune outside a race the meter refills at 10 units a second, to try the boost)
    if (!ACTIVE.includes(state.phase)) car3 = { ...car3, boost: gainBoost(car3.boost, 10 * dt, 'practice') };
    const controls = { drift: Boolean(input?.drift), boost: Boolean(input?.boost), steer: input?.steer ?? 0, throttle: input?.throttle ?? 0, brake: input?.brake ?? 0 };
    const spin = launch.spinLeft > 1e-9 ? LAUNCH.spinPower : 1;
    const r = stepRaceCar(car3, { ...tune, boostCeiling: tune.boostCeiling ?? BOOST.ceiling.taxi }, controls, car, dt, spin);
    car3 = r.raceCar;
    for (const e of r.events) {
      if (e.from === 'boost' && e.type === 'fire') { stats.bursts++; if (e.fresh) pay('boost', 'Boost'); }
      if (e.from === 'drift' && e.type === 'kick') { stats.kicks++; stats.best = Math.max(stats.best, e.level); pay('drift', 'Drift ' + e.level + ' · +' + e.kick.toFixed(1) + ' m/s', e.level); }
    }
    stats.driftSeconds = car3.drift.total;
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
  function frame(dt, alpha, viewer, rendered = null, wet = 0, body = null) {
    lastDrawn = rendered;
    // (the player's drawn car: his own tyre smoke is never drawn over it)
    fx.setCar(rendered ? body : null);
    // The field's other cars between ticks, drawn by their own views (field-game.js).
    const fieldPoses = dax ? others.map((it) => ({ key: it.key, entry: it.entry, pose: daxPoseAt(it.d, alpha), susp: it.d.susp, braking: state.phase !== 'racing' || (it.d.lastBrake ?? 0) > .1,
      drift: it.d.rc.drift, loose: Boolean(it.d.loose) })) : [];
    fieldViews.frame(dt, fieldHiddenForTest ? [] : fieldPoses, camera ? { x: camera.position.x, z: camera.position.z } : viewer);
    pause = tickPause(pause, dt);
    if (state.phase === 'racing') forfeit.beat();
    const pose = daxPose(alpha);
    pickupsView.update(dt, raceVisible, (id) => pickups.ready[id] <= state.tick);
    waypoints.update(dt, { racing: state.phase === 'racing' || state.phase === 'countdown', s: you.best, best: you.best, car: rendered,
      speed: rendered ? Math.hypot(rendered.speed ?? 0, rendered.lateral ?? 0) : 0 });
    const b = car3.boost;
    const hit = lastHit && state.tick - lastHit.tick <= 2 ? lastHit : null;
    if (hit) lastHit = null;
    fx.update(dt, { racing: tuneOn, car: rendered ?? viewer, drift: car3.drift, boost: firing(b) ? (b.fresh && b.t < BOOST.punchSeconds ? 2 : 1) : 0,
      dax: pose && (view || inTaxi) ? pose : null, daxBoost: dax && firing(dax.rc.boost) ? 1 : 0, daxDrift: dax?.rc.drift ?? null, daxLoose: Boolean(dax?.loose),
      others: fieldPoses.map((o) => ({ key: o.key, pose: o.pose, drift: o.drift, loose: o.loose })),
      wet, hit: tuneOn && rendered ? hit : null });
    if (chase) chase.race = tuneOn || fx.cue.on > .01 ? fx.cue : null;
    boostHud.update(dt, { on: tuneOn, units: b.units, reserve: b.reserve, firing: firing(b), level: car3.drift.level, drifting: car3.drift.phase === 'drift',
      cells: pickups.taken.player ?? 0, golds: pickups.gold.player ?? 0 });
    if (pose && inTaxi) {
      // (the taxi he took: main.js draws it at its parked pose, which is his car's, between ticks)
      body?.taxi?.set?.(pose, dax.susp ?? springs(pose));
      takeover?.place(taxiRecord);
      const d = viewer ? Math.hypot(viewer.x - pose.x, viewer.z - pose.z) : 0;
      tag.visible = d > 9 && d < 70;
      tag.position.set(pose.x, pose.y + 2.05, pose.z);
      return;
    }
    if (!pose || !view) { tag.visible = false; return; }
    // (a walk to his door the player calls off hands the view back hidden: it is his car's only draw)
    view.setVisible(true);
    view.update(pose, dax.susp ?? springs(pose), dt, state.phase !== 'racing' || (dax.lastBrake ?? 0) > .1, 0);
    view.occupants?.update(dt, { driverSeated: false, steer: 0 });
    takeover?.place(record);
    const d = viewer ? Math.hypot(viewer.x - pose.x, viewer.z - pose.z) : 0;
    tag.visible = d > 9 && d < 70;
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
  /**
   * Item 11: the "Start race" button (top right, beside Menu). ctx: { car, inCar, driving, blocked }.
   * Where the race would start is read four times a second.
   */
  function startButtonView(ctx) {
    const btn = el('race-start');
    if (!btn) return null;
    if (ctx.car && (state.tick - buttonAt >= 15 || buttonAt < 0 || state.tick < buttonAt)) { buttonAt = state.tick; buttonWhere = startWhere(route, ctx.car, finish).where; }
    // (the button opens the course list: it always says where the stake stands)
    const b = startButton({ inCar: ctx.inCar, driving: ctx.driving, phase: state.phase, blocked: ctx.blocked, where: 'here' });
    if (!b.shown && menu.isOpen()) menu.close();
    if (btn.hidden === b.shown) btn.hidden = !b.shown;
    if (b.shown) {
      const label = btn.ownerDocument?.defaultView?.matchMedia('(pointer: coarse)').matches
        ? b.label.replace('Start race', 'Race').replace(' · T', '')
        : b.label;
      if (btn.textContent !== label) btn.textContent = label;
      if (btn.disabled === b.enabled) btn.disabled = !b.enabled;
    }
    lastButton = b;
    return b;
  }
  let lastButton = null;
  /** The race's own HUD: fade, countdown and banner, the position line, the cards and the caption; the Start race button. */
  function hud(ctx = {}) {
    startButtonView(ctx);
    const tk = state.tick;
    const fade = el('race-fade');
    if (fade) {
      // (a button start on the course moves nobody: no fade)
      const f = state.phase === 'grid' && startAt?.where !== 'here' ? (state.t < TIMING.fade ? state.t / TIMING.fade : 1 - (state.t - TIMING.fade) / TIMING.fade) : 0;
      const o = String(Math.max(0, Math.min(1, f)).toFixed(3));
      if (fade.style.opacity !== o) fade.style.opacity = o;
    }
    const digit = countInDigit(pause);
    const countOn = Boolean(banner) || Boolean(digit) || Boolean(count && tk < count.until);
    show('race-count', countOn);
    if (countOn) {
      setText('race-count', banner ? banner.text : digit ?? count.text);
      el('race-count').className = banner ? (banner.won ? 'banner won' : 'banner lost') : digit ? 'digit' : count.text === 'Go' ? 'go' : 'digit';
    }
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
      const gap = st && (st.gapS < 30 ? st.gapS.toFixed(1) + ' s' : st.gapM < 1000 ? Math.round(st.gapM) + ' m' : (st.gapM / 1000).toFixed(1) + ' km');
      void gap;
      // (the car ahead and the car behind, in seconds: the field's own gaps)
      const ahead = me > 0 ? rows[me - 1] : null, behind = me >= 0 && me < rows.length - 1 ? rows[me + 1] : null;
      const sec = (a, b) => Math.abs((a.gapS ?? 0) - (b.gapS ?? 0)).toFixed(1) + ' s';
      setText('race-gap', daxOut ? CONTACT_LINES.out : me < 0 ? course.name + ' · $1,000 on Dax'
        : [ahead ? '▲ ' + ahead.name + ' ' + sec(ahead, rows[me]) : 'Leading', behind ? '▼ ' + behind.name + ' ' + sec(behind, rows[me]) : ''].filter(Boolean).join(' · '));
      setText('race-clock', raceClock(seconds) + ' · ' + (Math.max(0, finish - you.best) / 1000).toFixed(1) + ' km to go');
    }
    const offered = state.phase === 'offered', result = state.phase === 'result';
    show('race-card', offered || result);
    if (offered) {
      setText('race-card-title', 'RACE DAX');
      setText('race-card-text', STAKE_CARD);
      el('race-card').classList.remove('result');
      setText('race-card-lines', '');
      el('race-card-timer').style.width = Math.max(0, 100 * (1 - state.t / TIMING.offer)).toFixed(1) + '%';
    } else if (result) {
      const won = state.winner === 'player', cents = meter.read().cents;
      setText('race-card-title', fieldResult ? ordinal(fieldResult.position) + ' OF ' + fieldResult.order.length : won ? 'YOU WON' : 'DAX WON');
      setText('race-card-text', (fieldResult?.course ?? course.name) + '. ' + (won ? 'You beat Dax: he pays $1,000.' : 'Dax beat you: you owe him $1,000.'));
      el('race-card').classList.add('result');
      const lines = el('race-card-lines');
      const want = [['Time', raceClock(state.raceTicks / HZ)], ['Gap', Math.round(state.gapM) + ' m'],
        ['Drift', car3.drift.total.toFixed(1) + ' s' + (car3.drift.best ? ' · best level ' + car3.drift.best : '')],
        ['Boost', (pickups.taken.player ?? 0) + ' cells · ' + car3.boost.bursts + ' bursts'],
        ['Race', (won ? '+' : '−') + '$1,000'], ['Purse', fieldResult?.purse ? '+$' + (fieldResult.purse / 100).toFixed(0) : '$0'], ['Balance', signedDollars(cents)],
        // (all eight, in the order they finished)
        // (a car not yet in when the race ended: its gap to the winner, from its counted metre)
        ...(fieldResult ? fieldResult.order.map((k, i) => { const c = fieldResult.cars.get(k), g = fieldResult.rows.get(k)?.gapS;
          return [(i + 1) + '. ' + c.name, c.at !== null ? raceClock(c.at) : g !== null && g !== undefined ? '+' + g.toFixed(1) + ' s' : 'not in']; }) : [])];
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
    const capOn = Boolean(caption && tk < caption.until);
    show('race-caption', capOn);
    if (capOn) {
      const box = el('race-caption');
      const key = caption.who + '|' + caption.text;
      if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.classList.toggle('narrator', caption.who !== 'Dax');
        box.replaceChildren(Object.assign(document.createElement('small'), { textContent: caption.who === 'Dax' ? 'DAX · PINK SPIDER' : 'BAY FM' }), caption.text);
      }
    }
  }
  /** The text for #notice, when the race owns it, else null. */
  function notice() {
    if (countInDigit(pause)) return 'Get ready';
    if (state.tick < lostUntil) return 'You left a race. You lose $1,000.';
    if (state.tick < refused) return 'Finish the race first';
    if (state.phase === 'racing' && help.offer) return help.offer === 'off' ? 'Off the course · press R to rejoin the race rolling' : 'Stuck · press R to rejoin the race rolling';
    if (state.phase === 'racing' && wrongWay(you)) return 'Wrong way';
    if (state.phase === 'grid' && arrival && !arrival.done) return 'Race Dax for ' + START.stake + ' · here he comes';
    if (state.phase === 'countdown') return START.stake + ' on it · W gas · S brake · A D steer · Space drift · Shift boost · R reset';
    if (state.phase === 'offered') return 'Honk again to race Dax (H) · ' + Math.ceil((TIMING.offer - state.t) / HZ) + ' s';
    if (state.phase === 'result') return 'Honk for a rematch (H)';
    if (noticeOpen(state)) return 'Honk to race Dax (H)';
    return null;
  }

  return {
    tick, frame, hud, notice,
    locked: () => locked(state),
    brakesHeld: () => brakesHeld(state),
    racing: () => racing(state),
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
    /** The result card's Rematch button: the same as a honk on the card. */
    rematch() { if (state.phase === 'result') pendingHorn = true; },
    request(blocked = null) { const r = requestRace(state, blocked); state = r.state; handle(r.events, null); },
    /**
     * Item 11: the Start race button (or T): one press, the race starts. On or near the course it starts
     * where the player is; else at the Ferry Building. Then Dax pulls up beside the player.
     */
    start(car, blocked = null) {
      if (state.phase !== 'idle' && state.phase !== 'offered') return false;
      // The course list first (nearest first); one more press (the button, T or Enter) starts the first.
      if (blocked) { menu.close(); return false; }
      if (!menu.isOpen()) { menu.open(courses, car.x, car.z); lastCar = car; return false; }
      menu.pickFirst();
      return state.phase === 'grid';
    },
    /** The course list (test hook and HUD): [{ id, name, km, laps, dist }] nearest first, or null when closed. */
    courseList: () => (menu.isOpen() ? menu.items() : null),
    courses: () => courses.map((c) => ({ id: c.id, name: c.name, km: +(c.length / 1000).toFixed(2), laps: c.laps, closed: c.closed, start: { x: c.startPose.x, z: c.startPose.z } })),
    stop(car = null) { const r = stopRace(state); state = r.state; handle(r.events, car); },
    /**
     * The race R key: back on the route behind the last counted metre, rolling (M3): the speed is
     * the larger of 12 m/s and 60% of the speed one second before; no car contact for 1.5 s.
     */
    respawn() {
      const p = respawnPose(route, you);
      const speed = respawnSpeed(speeds[(state.tick + 1) % HZ]);
      graceUntil = state.tick + RESPAWN.graceTicks;
      respawns++;
      help = createHelp();
      car3 = settleRaceCar(car3);
      return { ...p, y: ground(p.x, p.z), speed };
    },
    /** The car's obstacles this tick (main.js): no other car while the respawn grace runs; vehicles are kept for the near misses. */
    filter(obstacles) {
      lastBodies = obstacles;
      if (state.tick >= graceUntil) return obstacles;
      return obstacles.filter((c) => c.person || !c.body || c.body.breakSpeed !== undefined);
    },
    /** M3: this tick's race tune for the car step (see drive). */
    drive,
    /** Item 6: the drawn body of the player's race car leans out of a drift (main.js, before it is drawn). */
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
      if (dax && (inTaxi || (!stolen && !record.taken)) && !(arrival && !arrival.plan) && near(dax)) out.push(...daxCircles(dax, 'race:dax', RIPTIDE?.heightM ?? 1.25));
      // (the field's other cars: each carries its body, impacts() gives each its share)
      for (const it of others) if (near(it.d)) out.push(...daxCircles(it.d, it.key, 1.4));
      return out;
    },
    /** After the player's car step (main.js): its contacts on Dax's body push, turn and can spin him. */
    impacts(contacts) {
      for (const k of contacts) {
        const i = others.findIndex((it) => it.key === k.key);
        if (i >= 0) {
          const r = receiveHit(others[i].d, k);
          others[i] = { ...others[i], d: r.dax };
          if (k.speed >= 2) stats.fieldHits = (stats.fieldHits ?? 0) + 1;
        }
      }
      if (!daxDriving()) return;
      for (const k of contacts) {
        if (k.key !== 'race:dax') continue;
        const r = receiveHit(dax, k);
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
    autopilot: () => (auto && state.phase === 'racing' ? autoView : null),
    /** Test hooks (?perf): Dax's base pace, and the game's own route driving for the player. */
    test({ daxPace, autopilot, routeAt, fxOwn, carScreen, carMask, course: pick, fieldHidden } = {}) {
      // (course: the course of the next race, as a pick from the list does: the grid at its start)
      if (pick) { lastCar = lastCar ?? lastDrawn; return pickCourse(pick); }
      // (fieldHidden: the six others not drawn, to measure what they cost)
      if (fieldHidden !== undefined) { fieldHiddenForTest = Boolean(fieldHidden); return fieldHiddenForTest; }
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
          lateral: 17, cruise: auto.cruise ?? 60, drift: auto.drift !== false, boost: auto.boost !== false,
          pips: pipsReady(car3.boost), firing: firing(car3.boost), drifting: car3.drift.phase === 'drift',
        }) } : auto;
      }
      return { paceBase, auto };
    },
    info: () => ({
      phase: state.phase, t: state.t, tick: state.tick, raceId: state.raceId, races: state.races, wins: state.wins, losses: state.losses,
      winner: state.winner, how: state.how, deltaCents: state.deltaCents, leader: state.leader, leadChanges: state.leadChanges,
      raceSeconds: state.phase === 'racing' ? (state.tick - state.startTick) / HZ : state.raceTicks / HZ,
      locked: locked(state), brakesHeld: brakesHeld(state), noticeOpen: noticeOpen(state), narrated: state.narrated,
      player: { ...you }, dax: dax && { s: dax.progress.best, v: daxSpeed(), offset: dax.lane, pose: { x: dax.car.x, z: dax.car.z, heading: dax.car.heading, y: dax.car.y },
        car: { speed: dax.car.speed, lateral: dax.car.lateral, yawRate: dax.car.yawRate, grip: dax.car.grip, roll: dax.susp?.roll ?? 0 },
        loose: dax.loose && { ...dax.loose }, held: dax.held, cap: dax.cap ?? null, block: dax.block ?? null, hits: dax.hits, spins: dax.spins, resets: dax.resets, watchResets: dax.watchResets ?? 0, mistakes: dax.mistakes, lastHit: dax.lastHit,
        why: dax.why ?? null, tactics: { ...dax.tactics }, cells: dax.cells, bursts: dax.bursts, vehicle: inTaxi ? 'taxi' : 'riptide-spider', back: dax.back ? { ...dax.back } : null,
        drift: { phase: dax.rc.drift.phase, count: dax.rc.drift.count, total: dax.rc.drift.total }, taken: Boolean(record.taken), stolen: Boolean(stolen), out: daxOut },
      start: { at: startAt && { ...startAt }, button: lastButton && { ...lastButton }, arrival: arrival && { side: arrival.side, t: arrival.t, done: arrival.done,
        target: arrival.plan && { ...arrival.plan.target }, from: arrival.plan && { ...arrival.plan.from } } },
      waypoints: waypoints.info(),
      swap: swap && { phase: swap.phase, t: +swap.t.toFixed(2), door: swap.door, runner: swap.runner, eta: swap.eta }, inTaxi,
      course: { id: course.id, name: course.name, km: +(course.length / 1000).toFixed(2), laps: course.laps, finish: course.finish, start: course.start, lapLength: course.lapLength },
      field: {
        order: lastOrder, rows: standingRows().map((r) => ({ key: r.key, name: r.name, gapS: r.gapS === null ? null : +r.gapS.toFixed(2), done: r.done })),
        crossed: Object.fromEntries([...crossedAt].map(([k, t]) => [k, +t.toFixed(2)])), playerSlot: order ? order.player + 1 : null,
        result: fieldResult && { order: fieldResult.order, position: fieldResult.position, purse: fieldResult.purse, course: fieldResult.course },
        cars: others.map((it) => ({ key: it.key, name: it.entry.name, model: it.entry.model, s: +it.d.progress.best.toFixed(1), v: +Math.hypot(it.d.car.speed, it.d.car.lateral ?? 0).toFixed(1),
          x: +it.d.car.x.toFixed(1), z: +it.d.car.z.toFixed(1), heading: +it.d.car.heading.toFixed(3), resets: it.d.resets, watch: it.d.watchResets ?? 0, spins: it.d.spins, hits: it.d.hits, why: it.d.why ?? null })),
        views: fieldViews.info(), parkHeld: parkHold?.held ?? [], menu: menu.isOpen() ? menu.items() : null,
      },
      steal: { stolen: stolen && { at: stolen.at, phase: stolen.phase }, record: record.id, view: record.viewKey, takeable: Boolean(dax && !stolen && daxSpeed() < TAKE_SPEED),
        ready: { driving: daxDriving(), view: Boolean(view), own: Boolean(record.ownView), body: Boolean(takeover?.ready?.(record)), slow: daxSpeed() < TAKE_SPEED, taken: Boolean(record.taken), occupied: Boolean(record.occupied) } },
      finish, honks, hiddenTraffic: hidden.size, daxView: Boolean(view), paceBase, autopilot: auto, finishGate: gate.visible,
      driver: takeover?.seated().find((f) => f.id === record.id) ?? null,
      caption: caption && state.tick < caption.until ? caption.who + ': ' + caption.text : null,
      count: count && state.tick < count.until ? count.text : null, banner: banner?.text ?? null,
      notice: notice(), balanceBefore, events: log.slice(),
      pause: { ...pause, digit: countInDigit(pause) }, forfeit: forfeit.pending(), lostOnLoad,
      m3: {
        tuneOn, practice,
        boost: { units: car3.boost.units, pips: pipsReady(car3.boost), firing: firing(car3.boost), bursts: car3.boost.bursts, spent: car3.boost.spent, gained: car3.boost.gained },
        drift: { phase: car3.drift.phase, level: car3.drift.level, time: car3.drift.time, total: car3.drift.total, best: car3.drift.best, count: car3.drift.count },
        pickups: { cells: cells.length, boostCells: cells.filter((c) => c.type === 'boost').length, gold: cells.filter((c) => c.type === 'gold').length,
          player: pickups.taken.player ?? 0, playerGold: pickups.gold.player ?? 0, dax: pickups.taken.dax ?? 0, visible: pickupsView.info().visible,
          ready: pickups.ready.filter((t) => t <= state.tick).length },
        launch: { ...launch, result: stats.launch }, slipSeconds, nearMisses: nearCount, respawns, grace: state.tick < graceUntil, help: { ...help },
        dax: dax ? { units: dax.rc.boost.units, firing: firing(dax.rc.boost), bursts: dax.bursts, cells: stats.daxCells, next: DAX_BOOST.at[dax.next] ?? null } : null,
        stats: { ...stats }, fx: fx.info(), hud: boostHud.info(),
      },
    }),
  };
}
