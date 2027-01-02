// The opening race in the visionOS drive: the web game's race around the drive core's car. This file
// is glue only. Every rule comes from the game's modules: the count, the race and its result
// (waterfront/race/state.mjs), the field and its drivers (race/field.mjs, rival-driver.mjs), the
// race tune, the drift and the NOS meter (race/tune.mjs, race-car.mjs, boost.mjs), the cells
// (race/pickups.mjs), the gates and the line (race/course.mjs), the race key map (race/input.mjs),
// the race's test driver (race/autopilot.mjs), the pause and its 3, 2, 1 count-in (race/pause.mjs)
// the first-race NOS hint (race/nos-hint.mjs), the waypoints' rules (race/waypoints.mjs: the
// next arrow gate, the turn warning and the way back to the course), and the ghost race
// (waterfront/ghost: the player's best run on this device, recorded and raced against).
//
// A tick runs in the game's order (race/index.js tick, then main.js step, then impacts; the same
// order as the game's headless race, race/field-race.mjs runFieldRace): the rivals step (each meets
// the others and the player), the cells, the slipstream, the line and the count; then the player's
// car steps and meets the rivals' bodies; its contacts on a rival are that rival's.
// visionos/tests/race.spec-node.mjs runs this beside runFieldRace tick for tick.
//
// Pure: no three.js, no DOM, no clock, no Math.random.
import { DT } from '../../src/sim/contract.ts';
import { createRaceState, stepRace, stopRace, startNow, restartCountdown, locked, brakesHeld, racing, lineAtTheEnd, wasLeft, STAKE_CENTS, GO_TICK, TIMING, HZ } from '../../waterfront/race/state.mjs';
import { wrongWay } from '../../waterfront/race/course.mjs';
import { createField, stepRivals, gridSlots, orderFor, standings, carView, fieldOf, rivalDrive, spreadOn, leaderGone, purseFor, FIELD, FIELD_SIZE, PURSE } from '../../waterfront/race/field.mjs';
import { receiveHit, daxCircles, daxBody, daxGain, readyCells, daxPoseAt } from '../../waterfront/race/rival-driver.mjs';
import { activeTune, PLAYER_DRIVE } from '../../waterfront/race/tune.mjs';
import { createRaceCar, stepRaceCar, settleRaceCar } from '../../waterfront/race/race-car.mjs';
import { BOOST, createBoost, gainBoost, pipsReady, firing, inSlipstream, nearMisses, createLaunch, stepLaunch, LAUNCH, catchUpUnits, cellLine } from '../../waterfront/race/boost.mjs';
import { createMoves, stepMoves, settleMoves, moveText, photoFinish } from '../../waterfront/race/moves.mjs';
import { prizeFor, prizeLine, prizeResult, dollars, raceLevel } from '../../waterfront/race/ladder.mjs';
import { createRaceRecords, bestRows, bestLine, nextUp, ladderWins } from '../../waterfront/race/records.mjs';
import { createOpeningPrize } from '../../waterfront/race/opening-prize.mjs';
import { createDaxIntro } from '../../waterfront/race/dax-intro.mjs';
import { orderWindow, resultCardRows } from '../../waterfront/race/result-rows.mjs';
import { distanceText, miles } from '../../waterfront/units.mjs';
import { createPickups, stepPickups } from '../../waterfront/race/pickups.mjs';
import { windowedRoute, coursesByDistance } from '../../waterfront/race/courses.mjs';
import { COURSE, createProgress, advanceProgress, crossed, respawnPose, rejoinProgress, respawnSpeed, RESPAWN, raceClock, upright } from '../../waterfront/race/course.mjs';
import { ordinal } from '../../waterfront/multiplayer/protocol.mjs';
import { raceAutopilot } from '../../waterfront/race/autopilot.mjs';
import { raceKeys, createRaceKeysState } from '../../waterfront/race/input.mjs';
import { createPause, checkPause, tickPause, countInDigit } from '../../waterfront/race/pause.mjs';
import { NOS_HINT, createHint, stepHint, hintText, readHint, writeHint, firstCellMetre } from '../../waterfront/race/nos-hint.mjs';
import { WAYPOINTS, turnWarning, backToCourse } from '../../waterfront/race/waypoints.mjs';
import { clearCourse, trafficAhead } from '../../waterfront/race/race-traffic.mjs';
import { settleFinish } from '../../waterfront/race/settle.mjs';
import { resultLine } from '../../waterfront/race/swap.mjs';
import { createTaximeter, signedDollars } from '../../waterfront/taximeter.mjs';
import { createGhostRace } from '../../waterfront/ghost/race.mjs';
import { createGhostShelf, GHOST_CHOICES } from '../../waterfront/ghost/run.mjs';
import { fleetDrawLift } from '../../waterfront/vehicle-ground.mjs';
import { FAN_CHEER } from './fans.mjs';
import { raceFxInput } from './race-fx.mjs';
import { hitBetween } from '../../waterfront/car-finish/scuffs.mjs';

/** The phases the street's traffic gives way to the race's cars in (race/index.js ACTIVE). */
const RACE_ACTIVE = ['grid', 'countdown', 'racing', 'banner', 'result'];
/** A frame's racePhase. `over`: the result card has gone by; the cars roll on as the street's. */
/**
 * Where the device keeps how many races have reached their result on it. The game books what the
 * line pays under its page session's money line (race/index.js moneyId: 'race:' + session + ':' +
 * raceId + ':leg1'), a session a page load; the app's session is this count, taken at a race's
 * first finish, so each race's pay is a booking of its own in the taxi's wallet.
 */
export const RACES_KEY = 'fog-city-vision.races';
/** The fewest rivals a course with a drawn grid slot takes (field.mjs gridOrder and playerSlots: the slot is one of four after `from`). */
export const DRAWN_LEAST = 4;
export const RACE_PHASES = Object.freeze({ none: 0, countdown: 1, racing: 2, banner: 3, result: 4, over: 5 });

/**
 * The game's course list (race/field-game.js createCourseMenu, a three.js file this cannot import;
 * the drift guard test reads its lines there): its title, and within `here` m of the nearest start
 * "Race here", else the way to it; each course's length in miles, its ladder level and first prize, and the player's best.
 */
export const COURSE_MENU = Object.freeze({
  here: 300, title: 'Race · choose a course',
  where: (i, dist) => (i === 0 && dist < 300 ? 'Race here' : i === 0 ? 'Go to the start · ' + distanceText(dist) + ' away' : distanceText(dist) + ' away'),
  line: (c) => miles(c.length) + ' mi' + (c.laps > 1 ? ' · ' + c.laps + ' laps' : ''),
  level: (level) => (level ? 'Level ' + level + ' · 1st pays ' + dollars(prizeFor(1, level)) : ''),
  wins: ({ won, of }) => (won ? 'Levels won: ' + won + ' of ' + of : ''),
});
/**
 * The course list for a player at (x, z), nearest start first as the game lists them (createCourseMenu
 * open: race/courses.mjs coursesByDistance), with the words of each row. `courses`: the courses as race/index.js builds them
 * (buildCourse), without the opening race; `records`: the device's race records (records.mjs).
 */
export function courseMenu(courses, x, z, records = null) {
  const wins = records ? COURSE_MENU.wins(ladderWins(courses, records)) : '';
  return coursesByDistance(courses, x, z).map((it, i) => ({
    id: it.course.id, name: it.course.name, km: +(it.course.length / 1000).toFixed(2), laps: it.course.laps ?? 1, dist: Math.round(it.dist), level: it.course.level ?? 0,
    line: COURSE_MENU.line({ length: it.course.length, laps: it.course.laps ?? 1 }), where: COURSE_MENU.where(i, it.dist),
    prize: COURSE_MENU.level(it.course.level ?? 0), best: bestLine(records?.get(it.course.id) ?? null, raceClock, ordinal), wins,
  }));
}

/**
 * The field's cut-off (race/index.js FIELD_RULES, a three.js file this cannot import; the drift guard
 * test reads the line there): a stake race ends `dnf` s after the first car crosses its line.
 */
export const FIELD_RULES = Object.freeze({ dnf: 105 });

/** The game's race test driver, as the headless race drives it (race/field-race.mjs: `{ ...PLAYER_DRIVE, cruise }`, cruise 60 m/s). */
export const TEST_DRIVER = Object.freeze({ ...PLAYER_DRIVE, cruise: 60 });
/**
 * The game's cautious new player (waterfront/sticky/novice-race.mjs NOVICE: its top speed, the share
 * of grip it corners at and the braking it plans; no drift). Mirrored because that file is a command
 * line tool with Node at its top level; visionos/tests/drift-guard.spec-node.mjs fails when it changes.
 */
export const NOVICE = Object.freeze({ cruise: 36, grip: .6, brake: 6 });
/**
 * How the game's race HUD words things (waterfront/race/index.js, a three.js file this cannot import;
 * the drift guard test reads these lines there): the player's row, the banner at the line of the
 * opening run and how long a caption stays (seconds: base and per character).
 */
export const HUD_WORDS = Object.freeze({
  you: 'You', youColour: '#ffd23a', earned: 'You earned $1,000', unfinished: 'Race unfinished', finished: 'Race finished', leading: 'Leading', caption: [2.6, .045],
  // (the status line before the field is placed: an opening run while it pays $1,000 at the finish, then its purse; a
  // ladder course its level and first prize; a race for Dax's stake; race/index.js hud)
  atFinish: ' · $1,000 at the finish', firstPays: (cents) => ' · 1st pays ' + dollars(cents), level: (level, cents) => ' · Level ' + level + ' · 1st pays ' + dollars(cents), onDax: ' · $1,000 on Dax',
  purse: (cents) => ' Purse +$' + (cents / 100).toFixed(0) + '.', photo: (by) => ' Photo finish: ' + Math.abs(by).toFixed(2) + ' s.',
  // (the result card's line: a ladder course's level and prize, else Dax's stake)
  ladder: (level, cents) => 'Level ' + level + '. ' + prizeResult(cents),
  youBeat: 'You beat Dax: he pays $1,000.', daxBeat: 'Dax beat you: you owe him $1,000.',
  // (the notes beside the NOS meter, race/index.js pay(); the opening race flashes its bottles instead, but for the last stretch)
  cell: 'NOS +25', gold: 'Gold NOS · 4 bottles', near: 'Near miss +5', slip: 'Slipstream +5/s', slipEvery: 4,
  launch: 'Launch +25', wheelspin: 'Wheelspin · too early', boost: 'Boost', stretch: 'Last quarter mile',
  // (race/index.js notice(), while the 3, 2, 1 count-in runs after a pause; and a car going the wrong way)
  ready: 'Get ready', wrongWay: 'Wrong way',
  // (race/waypoints-view.js update: the turn line when it is time to brake, the line for a car off
  // the course, and how far the turn line's arrow leans, rad)
  brake: (distance) => 'Brake · ' + distance, back: (dist) => 'Back to the course · ' + distanceText(dist), lean: 1.6,
  drift: (level, kick) => 'Drift ' + level + ' · +' + kick.toFixed(1) + ' m/s',
});

/**
 * The course the game's race modules read, from a slice's `race` block (visionos/tools/export-slice.mjs
 * openingRace) on `route` (the game's north route; a race car's nearest point is windowed about its
 * own counted metre, as race/courses.mjs builds every course). One of the game's other courses
 * (`built`: race/courses.mjs buildCourse, as drive-core.mjs builds it on the slice's streets) is
 * itself, as race/index.js races it.
 */
export function courseOf(def, route, built = null) {
  if (built) return { ...built, opening: false, pace: built.pace ?? 1, boostSpots: built.boostSpots ?? [] };
  return {
    id: def.course, name: def.name, opening: true, closed: false, laps: 1, pace: def.pace ?? 1,
    route: windowedRoute(route), start: def.start, finish: def.finish, gates: def.gates,
    length: def.finish - def.start, lapLength: def.finish - def.start, boostSpots: def.boostSpots ?? [],
  };
}

/**
 * A race from the grid. `env`: { def (slice.race, or one of slice.courses with the start's cues),
 * course (with one of the other courses: that course as drive-core.mjs builds it), courses (the courses of the list, for
 * the ladder's next course after a podium place: records.mjs nextUp), route, world, ground(x, z), tireHeight(x, z),
 * feel(car, springs) (the road under each wheel, or null: pavement), street(point) (the street's
 * solid things round a rival, or null), traffic (the street's moving traffic, traffic.mjs's record,
 * or null), harness (as the game's headless race: no count and no launch) }. `options`: { rivals (0..7 of the game's field, in its order), seed, paceBase, kept (what
 * the device remembers between races: { [key]: text }, as the game's localStorage; the NOS hint's
 * record and the ghost's runs are in it, and a 'store' event carries each change for the app to
 * keep), ghost (whose ghost to race, one of the game's GHOST_CHOICES ids: kept as the game keeps
 * the choice; none given keeps the one kept) }.
 */
export function createRaceSession(env, options = {}) {
  const { def, world, ground, tireHeight, feel = null, street = null, traffic = null, harness = false } = env;
  // (race/index.js `progress = () => globalThis.__fogCityProgress ?? null`: the garage's hook, core/progress-session.mjs)
  const progress = () => env.progress ?? null;
  const course = courseOf(def, env.route, env.course ?? null), route = course.route, finish = course.finish, gates = course.gates;
  const cells = def.cells ?? [];
  // (race/index.js: `const openingLine = opening?.route.at(opening.finish);`, where the fans keep cheering
  // after the opening run's finish at its line, fieldResult's `openingFinish: Boolean(state.openingRun) && e.how === 'line'`,
  // and the paid finish itself, fieldResult's `reward: settled.rewardCents`)
  const openingLine = course.opening ? route.at(finish) : null;
  let paid = 0, openingFinish = false, finishSeen = null;
  // (race/index.js entriesNow: `fieldOf(askedCars ?? fieldSizeFor(FRAMES, handheld))`, the seven with a story and then the
  // pack; `options.rivals`: how many, 0 to 23, by default the game's fewest for a slow machine, FIELD_SIZE.slowest cars)
  // (a course with a drawn grid slot needs DRAWN_LEAST rivals: field.mjs gridOrder draws the player's slot from four after
  // playerSlots(n).from, which a smaller grid has not; the game never races fewer than FIELD_SIZE.slowest cars there)
  const asked = Math.round(Number.isFinite(options.rivals) ? options.rivals : FIELD_SIZE.slowest - 1);
  const count = Math.max(course.opening ? 0 : DRAWN_LEAST, Math.min(FIELD_SIZE.full - 1, asked));
  const entries = count ? fieldOf(count + 1) : [];
  const seed = (Number.isFinite(options.seed) ? options.seed : 1) >>> 0;
  const paceBase = Number.isFinite(options.paceBase) ? options.paceBase : 1;
  // (race/index.js targetOffset: the rivals' line, the start lane's left slot on a one-way street)
  const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? COURSE.slot : 2.4);
  // (race/index.js: `gridSlots(gridCourse, field.length + 1)`, the small grid for eight cars or fewer, one big grid for more)
  const order = orderFor(course, seed, entries.length), slots = gridSlots(course, entries.length + 1);
  const grid = slots[order.player];

  // (race/index.js: `createField(gridCourse, { seed, order, ground, tireHeight, world, entries })`, the cars standing still on
  // the grid from the first frame; the headless race, race/field-race.mjs, gives no world)
  let rivals = createField(course, { seed, order, ground, tireHeight, entries, ...(harness ? {} : { world }) });
  let you = createProgress(grid.s);
  let rc = createRaceCar(0), tuneOn = false;
  // (race/index.js: the player's car's last hit, for the sparks, and its lateral speed the tick before)
  let lastHit = null, prevLateral = 0, prevCar = null;
  let launch = createLaunch(), launched = null;
  let pickups = createPickups(cells);
  let keyState = createRaceKeysState();
  const crossedAt = new Map(), hitQuiet = new Map();
  let graceUntil = -1, respawns = 0, slip = false, slipNoticeAt = -Infinity, chimes = 0, nearMemory = new Map(), nearCount = 0, lastBodies = [];
  // The race moves (race/index.js, moves.mjs): what the player's car did since the last step, the push this tick, the last stretch's word.
  let moves = createMoves(), moveKick = 0, spunNow = [], touchedRival = false, boostFired = null, lastStretch = false;
  // (race/index.js dryPress's count, `empties++`: a press on the race car's empty meter; the street's are its own, street-boost.mjs)
  let empties = 0;
  let events = [];
  let stats = { bursts: 0, drifts: 0, cells: 0, hits: 0, rivalHits: 0 };
  // The pause and its count-in (race/pause.mjs), once per drawn frame through pauseFrame().
  let pause = createPause();
  // The NOS hint (race/nos-hint.mjs; race/nos-hint-view.js createNosHint keeps it for the game): what
  // was shown and used is remembered between races, in the app's own store.
  const kept = { ...(options.kept ?? {}) };
  // (`options.storage`: the drive's one store, as the page has one localStorage for the race, the
  // shift and the garage's shop; it says what it writes itself. Without one, the race's own copy.)
  const storage = options.storage ?? { getItem: (k) => kept[k] ?? null, setItem: (k, text) => { kept[k] = text; events.push({ type: 'store', key: k, text }); } };
  const keptNow = () => (options.storage?.snapshot ? options.storage.snapshot() : { ...kept });
  // The taxi's wallet (taximeter.mjs, under the game's own key, as the taxi shift keeps it): what the
  // line pays goes into it as race/index.js books it, `meter.adjust(award.id, award.cents)`.
  const meter = createTaximeter(storage);
  // (race/index.js: the player's best time and place per course, records.mjs; the opening race's $1,000 once per player,
  // opening-prize.mjs; who Dax is, under his name the first times and at Go of the first opening race, dax-intro.mjs: the
  // game's headless race, race/field-race.mjs, has no captions and keeps nothing of meeting him)
  const records = createRaceRecords(storage), openingPrize = createOpeningPrize(storage), daxIntro = createDaxIntro(harness ? null : storage);
  // (race/index.js openingPays: false for an opening race started again without its finish reward, restartOpening)
  const openingPays = options.openingPays ?? true;
  // (race/index.js levelNow: the ladder level this race is run for, or 0; the headset runs no shift race for Dax's stake)
  const levelNow = () => raceLevel(course, false);
  // (race/index.js `let caption`: the last line said, till when it shows)
  let caption = null;
  /** race/index.js say: a caption, for as long as the game shows it; Dax's with the line under his name the first times. */
  function say(who, text) {
    const role = who === 'Dax' ? daxIntro.role(who + '|' + text + '|' + state.tick, state.phase) : '';
    events.push({ type: 'caption', who, text, seconds: HUD_WORDS.caption[0] + text.length * HUD_WORDS.caption[1], role });
    // (`const ticks = Math.round((2.6 + text.length * 0.045) * HZ);` ... `caption = { who, text, until: state.tick + ticks, heard };`: the
    // headset voices no line of the race, so each is written, `heard` false)
    caption = { text, until: state.tick + Math.round((HUD_WORDS.caption[0] + text.length * HUD_WORDS.caption[1]) * HZ) };
  }
  /** The status line before the field is placed (race/index.js hud's race-gap while `me < 0`). */
  function statusLine() {
    return course.name + (state.openingRun ? (!openingPays ? '' : openingPrize.paid() ? HUD_WORDS.firstPays(purseFor(1)) : HUD_WORDS.atFinish)
      : levelNow() ? HUD_WORDS.level(levelNow(), prizeFor(1, levelNow())) : HUD_WORDS.onDax);
  }
  let session = null;
  const moneyId = (raceId) => {
    if (!session) {
      const n = Math.max(0, Math.floor(Number(storage.getItem(RACES_KEY)) || 0)) + 1;
      storage.setItem(RACES_KEY, String(n));
      session = 'vision-' + n;
    }
    return 'race:' + session + ':' + raceId + ':leg1';
  };
  const firstCell = firstCellMetre(cells);
  let hint = createHint(readHint(storage)), hintShown = null;
  // The ghost race (main.js attachGhosts, waterfront/ghost/index.js): the game's createGhostRace over
  // this race's clock (race/index.js clock()) and the game's shelf of runs in the device's store. The
  // ghost car, its tag and its line are the app's to draw: here they are what the game's view and
  // line were last told. The leaderboard's ghosts ('ahead', 'leader') are not here: the game's own
  // opening race asks no board either (sticky/board.mjs OPENING_RECORD), so the ghost is the
  // player's best run on this device.
  const ghostShelf = createGhostShelf(storage);
  if (GHOST_CHOICES.some((c) => c.id === options.ghost) && ghostShelf.choice !== options.ghost) ghostShelf.choice = options.ghost;
  const ghostSeen = { label: '', shown: false, pose: { x: 0, y: 0, z: 0, heading: 0, pitch: 0 }, line: null, tone: null };
  const clockOut = {};
  const ghosts = createGhostRace({
    race: {
      clock() {
        clockOut.phase = state.phase; clockOut.raceId = state.raceId; clockOut.courseId = course.id;
        clockOut.ticks = state.phase === 'racing' ? state.tick - state.startTick : 0;
        clockOut.crossed = crossedAt.get('player') ?? null;
        return clockOut;
      },
    },
    shelf: ghostShelf,
    view: {
      load() {},
      setLabel(text) { ghostSeen.label = text; },
      update(pose) { ghostSeen.shown = true; Object.assign(ghostSeen.pose, pose); },
      hide() { ghostSeen.shown = false; },
    },
    line: { show(text, tone) { ghostSeen.line = text; ghostSeen.tone = tone; }, hide() { ghostSeen.line = null; ghostSeen.tone = null; } },
    board: () => null,
  });
  // The waypoints (slice.race.arrows, placed by the game's race/waypoints-view.js createWaypoints):
  // the arrow gates over the course, the chevron boards at its turns, and the turn warning's memory.
  const arrows = def.arrows ?? { corners: [], boards: [], gates: [], board: WAYPOINTS.board, gate: WAYPOINTS.gate, near: WAYPOINTS.near };
  // (the warning "Right · 400 ft" is for real turns and for bends sharp enough to brake for, not for each jog: turn-ahead.mjs,
  // `told` in the slice; and the next lap's turns too, for the warning at the end of a lap: waypoints-view.js lapCorners)
  const told = arrows.corners.filter((c) => c.told ?? true);
  const lapCorners = course.closed && (course.laps ?? 1) > 1 ? [...told, ...told.map((c) => ({ ...c, s: c.s + course.lapLength }))] : told;
  let warning = null;
  /** The waypoints show from the count to the line (race/index.js frame: waypoints.update's `racing`). */
  const arrowsShown = () => state.phase === 'racing' || state.phase === 'countdown';

  // The start: the player already looks at the grid, so the count begins at once (state.mjs startNow,
  // staged, the opening run: $1,000 for finishing in any place).
  // (race/index.js signalStart: the count's label and its chime's pitch, from race/start-cues.json in the slice)
  const cues = def.cues ?? { countdown: [], go: {} };
  const countEvent = (n) => ({ type: 'count', n, of: 3, label: cues.countdown[n - 1]?.label ?? String(4 - n), hz: cues.countdown[n - 1]?.pitchHz ?? 0 });
  // The street's traffic in a race (race/index.js clearStreet and restoreCourse, with the game's own race-traffic.mjs
  // clearCourse): before the race every car on the course round the player leaves at once (all of them on the opening
  // run, a closed street that no later car joins: traffic.mjs close); in the race only cars the player can not see
  // leave; when the race ends the street opens and they come back where they were, unless one would appear in sight.
  const hidden = new Map();
  const clearStreet = (car, all = false) => { clearCourse(traffic, hidden, car, course, { route, finish, all }); };
  function restoreCourse() {
    traffic?.open?.();
    if (traffic?.putBack) traffic.putBack(hidden);
    else for (const [v, c] of hidden) if (!v.taken) v.state = c;
    hidden.clear();
  }
  // (what a rival meets: the street round it, and the street's cars further ahead, so that it goes
  // round them at race speed: race/index.js fieldStep's split)
  // (race/index.js fieldStep's split: what stands round a rival, the people among it, and the street's cars further ahead)
  const split = (point) => {
    const out = [], people = [];
    for (const c of street?.(point) ?? []) { if (c.dax) continue; if (c.person) people.push(c); out.push(c); }
    if (traffic) out.push(...trafficAhead(traffic.vehicles, point));
    return { out, people };
  };
  // (race/index.js farStreet: the street round a rival away from the player, one answer for each 4 m of street, up to
  // `old` ticks old, field.mjs OLD; let go after the race)
  const farStreet = new Map();
  const roundFar = (point, old) => {
    const k = Math.round(point.x / 4) + ',' + Math.round(point.z / 4);
    let kept = farStreet.get(k);
    if (!kept || state.tick - kept.tick >= old || state.tick < kept.tick) {
      if (farStreet.size > 200) farStreet.clear();
      farStreet.set(k, kept = { tick: state.tick, ...split({ x: Math.round(point.x / 4) * 4, z: Math.round(point.z / 4) * 4 }) });
    }
    return kept;
  };
  // (race/index.js pickCourse: the opening run from the sticky Race button, `pickCourse('opening',
  // staged, true)`; a course from the course list, the opening's too, `pickCourse(id)`: $1,000 on
  // Dax and a purse by place. `options.openingRun`: false for a pick from the list.)
  let state = startNow(createRaceState(), null, true, options.openingRun ?? Boolean(course.opening)).state;
  // (and the field out FIELD_RULES.dnf s after the first car in: not on an opening run)
  let dnfAfter = null, outcome = null, lastCar = grid;
  // (race/index.js handle 'grid': the course is cleared round the grid as the player goes to it)
  clearStreet(grid, true);
  chimes = 1;
  if (harness) {
    // (the headless race has no count: the reducer runs on to Go before the first tick)
    while (state.phase !== 'racing') state = stepRace(state, {}).state;
    launch = { ...launch, done: true };
    chimes = 3;
  } else events.push(countEvent(1));

  const seconds = () => (state.phase === 'racing' ? (state.tick - state.startTick) / HZ : crossedAt.get('player') ?? state.raceTicks / HZ);
  const cars = () => [{ key: 'player', best: you.best, at: crossedAt.get('player') ?? null },
    ...rivals.map((it) => ({ key: it.key, best: it.d.progress.best, at: crossedAt.get(it.key) ?? null }))];
  const placeOf = () => standings(cars()).indexOf('player') + 1;
  const gain = (units, source) => { rc = { ...rc, boost: gainBoost(rc.boost, units, source) }; };
  // (seconds since Go: race/index.js `(state.tick - state.startTick) / HZ`; the headless race counts `tick * dt`, which
  // differs in the last bits, race/field-race.mjs)
  const goneSince = () => (harness ? (state.tick - state.startTick) * DT : (state.tick - state.startTick) / HZ);
  /**
   * The note beside the NOS meter (race/index.js pay): `{ note, flash }` for an event. The opening race has little to
   * read (owner 2026-12-24): its bottles flash instead and only the last stretch is said in words.
   */
  const pay = (kind, text) => (course.opening && kind !== 'stretch' ? { note: null, flash: 1 } : { note: text, flash: 0 });
  /** One tick of the race moves (race/index.js moveTick): the boost they pay, the slingshot's push, and their words. */
  function moveTick(car, wake) {
    const m = stepMoves(moves, { tick: state.tick, sinceGo: goneSince(), wake, speed: car.speed, grounded: car.grounded !== false, upright: upright(car),
      crash: !touchedRival && car.sinceContact === 0 ? car.impactSpeed ?? 0 : 0, order: standings(cars()), spun: spunNow, boost: { fired: boostFired, firing: firing(rc.boost) } }, DT);
    moves = m.moves; moveKick = m.kick;
    for (const e of m.events) {
      if (e.units) gain(e.units, 'moves');
      const f = rivals.find((it) => it.key === e.key)?.entry;
      events.push({ type: 'move', kind: e.type, key: e.key ?? null, units: e.units ?? 0, chime: e.type !== 'pass' || Boolean(e.units), ...pay('move', moveText(e, f?.name.split(' ')[0])) });
    }
    if (!lastStretch && finish - you.best < 400) { lastStretch = true; events.push({ type: 'stretch', ...pay('stretch', HUD_WORDS.stretch) }); }
    spunNow = []; touchedRival = false; boostFired = null;
  }

  function handle(list) {
    for (const e of list) {
      if (e.type === 'honk') { chimes = e.n; events.push(countEvent(e.n)); }
      else if (e.type === 'go') {
        events.push({ type: 'go', label: cues.go?.label ?? 'Go', hz: cues.go?.pitchHz ?? 0 });
        // (race/index.js handle 'go': a new player hears who Dax is and what is at stake, once, dax-intro.mjs; the race's own
        // lines wait their gap after it, state.mjs raceLine)
        if (state.openingRun) {
          const t = daxIntro.intro(openingPays && !openingPrize.paid());
          if (t) { say('Dax', t); state = { ...state, lineAt: state.tick }; }
        }
      }
      else if (e.type === 'lead') events.push({ type: 'lead', leader: e.leader });
      else if (e.type === 'caption') {
        // (race/index.js 'caption': at the banner Dax's line about the money only where money was at stake)
        const text = state.phase === 'banner' && e.who === 'Dax' ? lineAtTheEnd(e.text, outcome?.stake ?? true) : e.text;
        if (text) say(e.who, text);
      }
      else if (e.type === 'finish') {
        const keys = standings(cars()), first = keys[0];
        const place = keys.indexOf('player') + 1, level = levelNow();
        // (race/index.js 'finish': what the line pays, settle.mjs, booked in the wallet: the opening run its $1,000 for a
        // finish once per player (opening-prize.mjs), later the purse by place; a ladder course its prize by place; any
        // other course the stake on Dax and the purse by place; leaving a race moves no money)
        const settled = settleFinish({ event: e, order: keys, openingRun: state.openingRun, openingPays, openingPaid: Boolean(state.openingRun) && openingPrize.paid(true), rematch: null, moneyId: moneyId(e.raceId), level });
        if (settled.stake) meter.adjust(settled.stake.id, settled.stake.cents);
        // (race/index.js: `emitGameEvent('race', { course: course.id, rematch: rematch?.rival ?? null, won, how: e.how, position,
        // field: finalOrder.length, seconds: e.seconds, opening: Boolean(state.openingRun) });`: the drive's bus, env.emit; no rematch here)
        env.emit?.('race', { course: course.id, rematch: null, won: settled.won, how: e.how, position: settled.position, field: keys.length, seconds: e.seconds, opening: Boolean(state.openingRun) });
        // (race/index.js: `progress()?.raceFinished?.({ id: session + ':' + e.raceId, order: finalOrder, position, how: e.how, course: course.id, rematch: rematch?.rival ?? null })`)
        try { progress()?.raceFinished?.({ id: session + ':' + e.raceId, order: keys, position: place, how: e.how, course: course.id, rematch: null }); } catch { /* the race goes on */ }
        const award = settled.reward ?? settled.purse;
        if (award) meter.adjust(award.id, award.cents);
        if (settled.reward) openingPrize.pay();
        paid = settled.rewardCents;
        openingFinish = Boolean(state.openingRun) && e.how === 'line';
        const ladder = settled.prizeCents !== undefined;
        // (race/index.js fieldResult: the field's cars and standings rows at the line, the player's record on the course and
        // the next course up the ladder after a podium place)
        const atLine = standingRows(lastCar), seconds = crossedAt.get('player') ?? null;
        const best = records.finished(course.id, { seconds, place });
        const next = !state.openingRun && level ? nextUp(env.courses ?? [], course, place) : null;
        outcome = { won: settled.won, how: e.how, place, stakeCents: settled.stake?.cents ?? 0, purseCents: settled.purseCents, rewardCents: settled.rewardCents, order: keys, seconds: e.seconds,
          level: ladder ? level : 0, prize: ladder ? settled.prizeCents : null, stake: Math.abs(settled.stake?.cents ?? 0) === STAKE_CENTS, best, next: next ? { id: next.id, level: next.level, name: next.name } : null,
          cars: new Map(atLine.map((r) => [r.key, { name: r.name, at: r.at }])), rows: new Map(atLine.map((r) => [r.key, r])) };
        // (and race/index.js `fieldResult.how` and `.prize`, which finish/index.js reads with the reward and the purse)
        finishSeen = { place, of: rivals.length + 1, seconds: e.seconds, title: ordinal(place) + ' of ' + (rivals.length + 1), clock: raceClock(e.seconds),
          reward: settled.rewardCents ?? 0, purse: settled.purseCents ?? 0, how: e.how, prize: settled.prizeCents ?? null };
        // (race/index.js: a car still short of the line has its time at the line at the player's speed; the nearest finisher
        // within PHOTO s is a photo finish)
        const lineAt = crossedAt.get('player'), v = Math.max(8, Math.hypot(lastCar?.speed ?? 20, lastCar?.lateral ?? 0));
        const photo = e.how === 'forfeit' || lineAt === undefined ? null : photoFinish(cars().map((c) => [c.key, { at: c.at ?? lineAt + Math.max(0, finish - c.best) / v }]));
        // (race/index.js banner: the opening run's line, else the place, the result line or the prize, the purse and a photo finish)
        const purse = settled.purseCents;
        const banner = state.openingRun ? (settled.rewardCents ? HUD_WORDS.earned : e.how !== 'line' ? HUD_WORDS.unfinished : !openingPays ? HUD_WORDS.finished
          : ordinal(place) + ' of ' + keys.length + '.' + (purse ? HUD_WORDS.purse(purse) : ''))
          : ordinal(place) + ' of ' + keys.length + '. ' + (ladder ? prizeResult(settled.prizeCents) : resultLine({ won: settled.won, how: e.how }))
            + (purse ? HUD_WORDS.purse(purse) : '') + (photo ? HUD_WORDS.photo(photo.by) : '');
        events.push({ type: 'finish', place, of: rivals.length + 1, seconds: e.seconds, cents: e.deltaCents, how: e.how,
          first: first === 'player' ? HUD_WORDS.you : rivals.find((it) => it.key === first)?.entry.name ?? null,
          // (race/index.js banner and the result's title and time; the money as its card shows it: the stake won or lost and
          // the purse, or a ladder course's prize; what the opening run paid at its line)
          banner, title: ordinal(place) + ' of ' + (rivals.length + 1), clock: raceClock(e.seconds), rewardCents: settled.rewardCents, photo: photo ? photo.by : null,
          ...(state.openingRun ? {} : { won: settled.won, stakeCents: settled.stake?.cents ?? 0, purseCents: purse, prizeCents: ladder ? settled.prizeCents : null, level: ladder ? level : 0 }) });
      } else if (e.type === 'restart') {
        // (race/index.js handle: the count's label goes and the launch starts over)
        launch = createLaunch(); launched = null; chimes = 0;
        events.push({ type: 'count-restart' });
      } else if (e.type === 'result' || e.type === 'end' || e.type === 'cancelled') {
        // (race/index.js handle 'end': the street's cars are back where they were)
        if (e.type === 'cancelled') continue;
        if (e.type === 'end') { restoreCourse(); farStreet.clear(); }
        // (race/index.js 'end': `if (!course.north) onEnd?.();`, main.js back on the north route's streets)
        if (e.type === 'end' && !course.opening) env.onEnd?.();
        events.push({ type: 'race-' + e.type });
      }
    }
  }

  /**
   * Once per drawn frame, before the ticks (race/index.js paused(), then its frame's tickPause).
   * `stop`: the pause menu is open, or the app was away since the last frame; `dt`: the drawn frame's
   * seconds. A race stopped after Go counts 3, 2, 1 in 1.5 s before the sim runs again; one stopped
   * in the three-chime count starts that count again. Returns { paused (run no tick this frame),
   * digit ('3' | '2' | '1' while the count-in shows, else null) }.
   */
  function pauseFrame(stop = false, dt = 0) {
    const r = checkPause(pause, { stop: Boolean(stop), phase: state.phase });
    pause = r.pause;
    if (r.restart) { const q = restartCountdown(state); state = q.state; handle(q.events); }
    pause = tickPause(pause, dt);
    return { paused: r.paused, digit: countInDigit(pause) };
  }

  /** The rivals' tick (race/index.js fieldStep): racing, held on the grid, or rolling to a stop after the line. */
  function stepField(car, near) {
    if (!rivals.length) return;
    const phase = state.phase;
    // (race/index.js fieldStep: each rival's pace and chase from its lead over the player, the field spread over the course,
    // field.mjs rivalDrive; `honest` only for a trainer rider's race, which the headset has not)
    const spread = spreadOn(you.best - course.start, leaderGone(course, rivals));
    const sinceGo = Math.max(1, goneSince());
    const drive = (it) => rivalDrive(course, it, { leadM: it.d.progress.best - you.best, speed: Math.hypot(it.d.car.speed, it.d.car.lateral ?? 0), left: finish - it.d.progress.best, mean: (you.best - course.start) / sinceGo, base: paceBase, spread, honest: false });
    // (the street round each rival, once a tick)
    const cache = new Map();
    const around = (point, old = 0) => { if (old) return roundFar(point, old); const k = point.x.toFixed(2) + ',' + point.z.toFixed(2); if (!cache.has(k)) cache.set(k, split(point)); return cache.get(k); };
    const r = stepRivals(rivals, {
      route, world, dt: DT, racing: phase === 'racing', hold: phase === 'grid' || phase === 'countdown', finish, gates, targetOffset,
      done: (it) => crossedAt.has(it.key), viewer: { x: car.x, z: car.z },
      boostSpots: course.boostSpots, tireHeight, ground, ...(feel ? { feel } : {}),
      player: phase === 'racing' && near && !crossedAt.has('player') ? carView('player', car, near) : null,
      // (race/index.js: the player's car stopped past the line, met by the field rolling in after it)
      finished: phase === 'banner' || phase === 'result' ? carView('player', car, route.nearest(car.x, car.z, you.s)) : null,
      // (the headless race, which has no street: nothing round them but the field)
      ...(street ? { people: (point, old) => around(point, old).people, obstacles: (point, old) => around(point, old).out } : { people: [] }),
      pace: (it) => drive(it).pace,
      // (behind the player they chase, so a big field stays in the mirror)
      chase: (it) => (crossedAt.has('player') ? 0 : drive(it).chase),
      leadS: (it) => (it.d.progress.best - you.best) / 20,
      cells: (it) => (phase === 'racing' ? readyCells(cells, pickups, state.tick, it.d.progress.s) : []),
    });
    rivals = r.list;
    stats.rivalHits += r.hits.length;
    for (const e of r.events) if (e.type === 'burst' && phase === 'racing') events.push({ type: 'rival-boost', key: e.key });
  }

  /**
   * Before the player's car steps. `car`: the car as it stands; `throttle`: the player's own pedal
   * (the launch reads it through the count); `auto`: the pedal is automatic gas (assisted driving's
   * pace, as the game's touch panel's gas: race/boost.mjs LAUNCH, never a wheelspin, and a press in
   * the launch window still earns the bonus). Returns the race's phase.
   */
  function before(car, throttle = 0, auto = false) {
    // (race/index.js standingRows reads `lastDrawn`, the player's car as last drawn)
    lastCar = car;
    const input = {};
    slip = false;
    // (race/index.js tick, first: the player's car met a wall or a car on the last step: sparks off the side that went into it)
    // (impactSpeed stays from the first touch: a car that then slides sparks by its speed, one held still against a wall not at all)
    const freshHit = car.hits !== prevCar?.hits, sliding = Math.hypot(car.speed, car.lateral ?? 0);
    const sparking = freshHit ? car.impactSpeed ?? 0 : sliding > 3 ? Math.min(car.impactSpeed ?? 0, sliding * .3) : 0;
    if (car.sinceContact === 0 && sparking > 1) lastHit = { side: Math.sign(prevLateral) || Math.sign(car.yawRate ?? 0) || 1, speed: sparking, ...hitBetween(prevCar, car), tick: state.tick };
    prevLateral = car.lateral ?? 0;
    prevCar = car;
    if (state.phase === 'racing') {
      const near = route.nearest(car.x, car.z, you.s);
      you = advanceProgress(you, near, gates);
      stepField(car, near);
      // The cells: the player first, then the rivals.
      const pk = stepPickups(pickups, [{ who: 'player', x: car.x, z: car.z }, ...rivals.map((it) => ({ who: it.key, x: it.d.car.x, z: it.d.car.z }))], state.tick);
      pickups = pk.pickups;
      // (the comeback, race/index.js, issue 853: a blue cell is worth more the further the player trails the field's leader
      // on the course, boost.mjs catchUpUnits, and the HUD says so, cellLine: "NOS +40 · catch-up". Dax is one of the field
      // here; no car is ever thrown loose, the rockets are not carried. The game's headless race, field-race.mjs runFieldRace,
      // has no comeback: the harness races as it does)
      let leadBest = -Infinity;
      for (const it of rivals) leadBest = Math.max(leadBest, it.d.progress.best);
      const behindM = Number.isFinite(leadBest) ? leadBest - you.best : 0;
      for (const c of pk.taken) {
        if (c.who === 'player') {
          const units = c.type === 'gold' || harness ? c.units : Math.max(c.units, catchUpUnits(behindM));
          gain(units, c.type === 'gold' ? 'gold' : 'cell'); stats.cells++;
          if (units > c.units) stats.catchUp = (stats.catchUp ?? 0) + units - c.units;
          events.push({ type: 'cell', cell: c.id, kind: c.type, units, ...pay('cell', c.type === 'gold' ? HUD_WORDS.gold : cellLine(units)) });
        }
        else { const i = rivals.findIndex((it) => it.key === c.who); rivals[i] = { ...rivals[i], d: daxGain(rivals[i].d, c.units, c.type) }; }
      }
      // The slipstream: 0 to 25 m behind any car of the field and within 2 m sideways.
      let wake = null;
      for (const it of rivals) {
        const n = route.nearest(it.d.car.x, it.d.car.z, it.d.progress.s);
        if (inSlipstream({ s: near.s, d: near.d }, { s: n.s, d: n.d })) {
          gain(BOOST.gains.slipPerS * DT, 'slip'); slip = true; wake = it.key;
          if (!harness && state.tick - slipNoticeAt > HUD_WORDS.slipEvery * HZ) { slipNoticeAt = state.tick; events.push({ type: 'slipstream', ...pay('slip', HUD_WORDS.slip) }); }
          break;
        }
      }
      // Near misses: a vehicle passed with under 0.9 m between the bodies (the headless race has none):
      // the field's cars (none while a put-back's grace runs: obstacles), and the street's vehicles
      // among the car's obstacles of its last step (race/index.js nearBodies over filter's list:
      // a parked car, a car of the traffic; never a kerb car, every street is lined with them).
      if (!harness) {
        const bodies = state.tick >= graceUntil ? rivals.map((it) => { const b = daxBody(it.d, it.key); return { key: b.key, x: b.x, z: b.z, heading: b.box.heading, hl: b.box.hl, hw: b.box.hw, vx: b.vx, vz: b.vz }; }) : [];
        const seen = new Set(bodies.map((b) => b.key));
        for (const c of lastBodies) {
          const b = c.body;
          if (!b?.key || c.person || b.breakSpeed !== undefined || seen.has(b.key) || b.key.startsWith('kerb-')) continue;
          seen.add(b.key);
          bodies.push({ key: b.key, x: b.x ?? c.x, z: b.z ?? c.z, vx: b.vx ?? 0, vz: b.vz ?? 0, heading: b.box?.heading ?? 0, hl: b.box?.hl ?? c.r, hw: b.box?.hw ?? c.r });
        }
        const nm = nearMisses(car, bodies, nearMemory, state.tick);
        nearMemory = nm.memory;
        for (const key of nm.keys) { nearCount++; gain(BOOST.gains.nearMiss, 'nearMiss'); events.push({ type: 'near-miss', key, ...pay('near', HUD_WORDS.near) }); }
      }
      // The line: each car's time as it crosses. The race ends when the player crosses (the stake goes
      // to whichever of the player and Dax crossed first), or, a stake race, 45 s after the first car in.
      const t = (state.tick - state.startTick) / HZ;
      if (!crossedAt.has('player') && crossed(you, finish, gates)) crossedAt.set('player', t);
      for (const it of rivals) if (!crossedAt.has(it.key) && crossed(it.d.progress, finish, gates)) crossedAt.set(it.key, t);
      if (crossedAt.size && dnfAfter === null) dnfAfter = t + FIELD_RULES.dnf;
      const dax = rivals.find((it) => it.key === 'race:dax');
      const daxNow = dax ? dax.d.progress.best : course.start;
      const youIn = crossedAt.has('player'), daxIn = crossedAt.has('race:dax');
      input.player = you.best; input.dax = daxNow; input.gapM = Math.abs(you.best - daxNow);
      // (race/index.js: `const out = !state.openingRun && dnfAfter !== null && t >= dnfAfter;`)
      const out = !state.openingRun && dnfAfter !== null && t >= dnfAfter;
      input.finished = youIn || out ? (daxIn && (!youIn || crossedAt.get('race:dax') < crossedAt.get('player')) ? 'dax' : youIn ? 'player' : (you.best >= daxNow ? 'player' : 'dax')) : null;
      moveTick(car, wake);
      // (race/index.js step: twice a second the course is cleared round the car again)
      if (state.tick % 30 === 0) clearStreet(car);
    } else stepField(car, null);
    const r = stepRace(state, input);
    state = r.state;
    handle(r.events);
    // The launch (race/boost.mjs): the throttle from the count into the first ticks after Go.
    const rel = state.phase === 'countdown' ? state.t - GO_TICK : state.phase === 'racing' ? state.tick - state.startTick : null;
    if (!harness && rel !== null && (rel <= LAUNCH.after + 1 || launch.spinLeft > 1e-9)) {
      const l = stepLaunch(launch, { rel, throttle, touch: Boolean(auto) }, DT);
      launch = l.launch;
      for (const e of l.events) {
        if (e.type === 'bonus') { gain(BOOST.gains.launch, 'launch'); launched = 'bonus'; events.push({ type: 'launch', kind: 'bonus', units: BOOST.gains.launch, ...pay('launch', HUD_WORDS.launch) }); }
        if (e.type === 'spin') { launched = 'wheelspin'; events.push({ type: 'launch', kind: 'wheelspin', ...pay('launch', HUD_WORDS.wheelspin) }); }
      }
    }
    // The NOS hint (race/nos-hint-view.js update, which the game steps each drawn frame: here each
    // tick, so a held race holds its hint too). The headless race has none.
    if (!harness) {
      const h = stepHint(hint, { racing: state.phase === 'racing', at: you.best, first: firstCell, taken: pickups.taken.player ?? 0, bursts: rc.boost.bursts ?? 0, dt: DT });
      hint = h.hint;
      if (h.save) writeHint(storage, h.save);
      if (h.show !== hintShown) { hintShown = h.show; events.push({ type: 'hint', kind: h.show }); }
    }
    // (main.js step: `ghosts?.tick(car)` after the race's tick, with the car the race ticked on)
    ghosts.tick(car);
    return state.phase;
  }

  /**
   * This tick's race tune for the car step (race/index.js drive): the race tune from the grid to
   * the banner with this tick's drift, burst, exit push and launch wheelspin; null after it.
   */
  function tune(controls, car) {
    let base = activeTune(null, locked(state), 'taxi');
    // (race/index.js drive: `tune = progress()?.raceTune?.(tune) ?? tune;` the player's taxi upgrades, a copy of the tune)
    if (base) base = progress()?.raceTune?.(base) ?? base;
    if (!base) {
      if (tuneOn) rc = settleRaceCar(rc);
      tuneOn = false;
      return null;
    }
    tuneOn = true;
    const spin = launch.spinLeft > 1e-9 ? LAUNCH.spinPower : 1;
    const r = stepRaceCar(rc, { ...base, boostCeiling: base.boostCeiling ?? BOOST.ceiling.taxi },
      { drift: Boolean(controls.drift), boost: Boolean(controls.boost), steer: controls.steer ?? 0, throttle: controls.throttle ?? 0, brake: controls.brake ?? 0 }, car, DT, spin);
    rc = r.raceCar;
    for (const e of r.events) {
      if (e.from === 'boost' && e.type === 'fire') { boostFired = e.fresh ? 'fresh' : 'queued'; stats.bursts++; if (e.fresh) events.push({ type: 'boost', ...pay('boost', HUD_WORDS.boost) }); }
      if (e.from === 'boost' && e.type === 'empty') { empties++; events.push({ type: 'boost-empty' }); }
      if (e.from === 'drift' && e.type === 'kick') { stats.drifts++; events.push({ type: 'drift', level: e.level, kick: e.kick, ...pay('drift', HUD_WORDS.drift(e.level, e.kick)) }); }
    }
    // (the slingshot's push, moves.mjs: along the car, as a drift's exit push is)
    if (moveKick > 0 && state.phase === 'racing') r.tune.kick = (r.tune.kick ?? 0) + moveKick;
    return r.tune;
  }

  /**
   * What stands or drives near the player's car, as its step meets it this tick (race/index.js
   * filter over main.js's list): no other car while a put-back's grace runs (a parked car, a car
   * of the traffic and a kerb car are passed through; a person, a wall's circle and a prop that
   * breaks stay). The list is kept for the near misses.
   */
  function filter(list) {
    lastBodies = list;
    if (state.tick >= graceUntil) return list;
    return list.filter((c) => c.person || !c.body || c.body.breakSpeed !== undefined);
  }

  /** The rivals' bodies round the player's car (race/index.js obstacles): none while a put-back's grace runs. */
  function obstacles(car) {
    if (state.tick < graceUntil) return [];
    const out = [];
    for (const it of rivals) if (Math.abs(it.d.car.x - car.x) < 14 && Math.abs(it.d.car.z - car.z) < 14 && it.d.grace <= 0) out.push(...daxCircles(it.d, it.key, 1.4));
    return out;
  }

  /** After the player's car step (race/index.js impacts): its contacts on a rival push, turn and can spin it. */
  function impacts(contacts) {
    for (const k of contacts) {
      const i = rivals.findIndex((it) => it.key === k.key);
      if (i < 0) continue;
      const got = receiveHit(rivals[i].d, k);
      // (race/index.js: a car the hit spun round or tipped over is a spinout, moves.mjs)
      touchedRival = true;
      if (got.spun || (got.dax.flips ?? 0) > (rivals[i].d.flips ?? 0)) spunNow.push(k.key);
      rivals[i] = { ...rivals[i], d: got.dax };
      // (a hit counts closing at 2 m/s or more, once in half a second: cars rubbing are one touch)
      if (k.speed >= 2 && state.tick >= (hitQuiet.get(k.key) ?? 0)) {
        stats.hits++; hitQuiet.set(k.key, state.tick + HZ / 2);
        events.push({ type: 'rival-hit', key: k.key, speed: k.speed, spun: Boolean(got.spun) });
      }
    }
  }

  /** The race's put-back (race/index.js respawn): behind the last counted metre, rolling, no car contact for 1.5 s. */
  function respawn(speedOneSecondBefore) {
    const pose = respawnPose(route, you);
    you = rejoinProgress(you, pose);
    graceUntil = state.tick + RESPAWN.graceTicks;
    respawns++;
    rc = settleRaceCar(rc);
    moves = settleMoves(moves); moveKick = 0;
    return { pose, speed: respawnSpeed(speedOneSecondBefore) };
  }

  /** The race key map (race/input.mjs raceKeys): keys held and a controller in the standard layout. */
  function keys(held, pad, speed) {
    const r = raceKeys(keyState, held ?? {}, pad ?? null, speed, DT);
    keyState = r.state;
    return r.input;
  }

  /**
   * The game's race test driver at the wheel (race/autopilot.mjs, as race/field-race.mjs drives it:
   * drift and NOS). After the line it rolls to a stop.
   */
  function testDriver(car, { boost = true } = {}) {
    if (crossedAt.has('player') || !racing(state)) return { throttle: 0, steer: 0, brake: .6, drift: false, boost: false };
    const pos = route.nearest(car.x, car.z, you.s);
    return raceAutopilot(route, car, pos, { ...TEST_DRIVER, drift: true, boost, pips: pipsReady(rc.boost), firing: firing(rc.boost), drifting: rc.drift.phase === 'drift' });
  }

  /**
   * Assisted racing (accessibility): the game's cautious new player (sticky/novice-race.mjs NOVICE:
   * no drift, careful corners) holds the line and the player sets the pace: `gas` 0..1 of the
   * novice's top speed (or `cruise` m/s), `brake` 0..1, `lane` m from the race line, `boost` a burst.
   */
  function assist(car, { cruise = 0, gas = 0, brake = 0, lane = 0, boost = false } = {}) {
    const pos = route.nearest(car.x, car.z, you.s);
    const pace = cruise > 0 ? Math.min(cruise, TEST_DRIVER.cruise) : NOVICE.cruise * Math.min(1, Math.max(0, gas));
    const width = route.street(pos.s).width;
    const line = Math.min(width / 2 - 1.4, Math.max(-width / 2 + 1.4, route.lane(pos.s) + lane));
    const a = raceAutopilot(route, car, pos, { lateral: TEST_DRIVER.lateral, cruise: pace, lane: lane ? line : null, drift: false, boost: false, grip: NOVICE.grip, brakePlan: NOVICE.brake });
    const slow = Math.min(1, Math.max(0, brake));
    if (slow > 0 || crossedAt.has('player')) return { throttle: 0, steer: a.steer, brake: crossedAt.has('player') ? Math.max(.6, slow) : slow, drift: false, boost: false };
    return { throttle: a.throttle, steer: a.steer, brake: a.brake, drift: false, boost: Boolean(boost) };
  }

  /** The numbers a frame carries (drive-core.mjs FRAME_FIELDS). */
  function frame(car) {
    // (main.js frame: `ghosts?.frame(accumulator / DT, camera.position)`. The ghost is where its run
    // was a tick after this one: the app draws it between this frame's place and the last one's, at
    // the part of a tick since this one, so it stands where the game's frame puts it.)
    ghosts.frame(1, car);
    const g = ghostSeen.shown ? ghostSeen.pose : null;
    const list = cars(), keysNow = standings(list), at = keysNow.indexOf('player');
    const byKey = new Map(list.map((c) => [c.key, c]));
    const v = Math.max(8, Math.hypot(car.speed ?? 0, car.lateral ?? 0));
    const gap = (k) => (k ? Math.abs(byKey.get(k).best - you.best) / v : -1);
    let ready = 0;
    for (let i = 0; i < cells.length && i < 52; i++) if (pickups.ready[i] <= state.tick) ready += 2 ** i;
    const phase = RACE_PHASES[state.phase] ?? RACE_PHASES.over;
    return {
      racePhase: phase,
      goIn: state.phase === 'countdown' ? Math.max(0, (GO_TICK - state.t) / HZ) : -1,
      chimes: state.phase === 'countdown' ? chimes : 3,
      raceClock: seconds(),
      place: at + 1, fieldSize: list.length,
      gapAhead: gap(keysNow[at - 1]), gapBehind: gap(keysNow[at + 1]),
      boost: rc.boost.units, pips: pipsReady(rc.boost), boostFiring: firing(rc.boost) ? 1 : 0,
      drifting: rc.drift.phase === 'drift' ? 1 : 0, slip: slip ? 1 : 0,
      gate: you.gate, cellsReady: ready, rewardCents: Math.max(0, state.deltaCents ?? 0),
      raceGrace: state.tick < graceUntil ? 1 : 0,
      // (race/waypoints-view.js update: the next gate is bright, the ones after it dim, the passed ones gone)
      nextArrow: arrowsShown() ? arrows.gates.findIndex((g) => g.s > you.best) : -1,
      arrowsOn: arrowsShown() ? 1 : 0,
      // (ghost/view.js update: the car at the run's place, lifted as the fleet's cars are drawn, turned
      // by -heading and pitched nose up on a climb; its tag over the run's place, not lifted)
      ghostOn: g ? 1 : 0, ghostX: g ? g.x : 0, ghostY: g ? g.y : 0, ghostZ: g ? g.z : 0,
      ghostHeading: g ? g.heading : 0, ghostPitch: g ? g.pitch ?? 0 : 0, ghostLift: g ? fleetDrawLift(g.x, g.z) : 0,
    };
  }

  /** The standings for the HUD (race/index.js standingRows): [{ key, name, colour, player, gapS (s behind the leader), done, at }]. */
  function standingRows(car) {
    const list = cars(), keysNow = standings(list), byKey = new Map(list.map((c) => [c.key, c])), lead = byKey.get(keysNow[0]);
    const v = Math.max(8, Math.hypot(car.speed ?? 20, car.lateral ?? 0));
    return keysNow.map((k, i) => {
      const c = byKey.get(k), entry = rivals.find((it) => it.key === k)?.entry;
      const gapS = i === 0 ? null : c.at !== null && lead.at !== null ? c.at - lead.at : Math.max(0, (lead.best - c.best) / v);
      return { key: k, name: entry ? entry.name : HUD_WORDS.you, colour: entry ? entry.paint : HUD_WORDS.youColour, player: !entry, gapS, done: c.at !== null, at: c.at };
    });
  }

  /**
   * A stake race's result card as the game words it (race/index.js, shown at `state.phase === 'result'
   * && !state.openingRun`): its title, its line, and its rows ([label, text]: the time, the gap, the
   * drift, the boost, the stake, the purse, the wallet, the field in the order it finished, and the
   * garage's lines, progress/index.js cardRows). Null for the opening run, and before the line.
   */
  function card() {
    if (state.openingRun || !outcome) return null;
    const won = state.winner === 'player', cents = meter.read().cents, ladder = outcome.prize !== null;
    // (race/index.js race-card: at most ten rows, result-rows.mjs: the money, the balance, the time and the best time, the
    // winner and the cars round the player, then the garage's lines, progress/index.js cardRows)
    const rows = resultCardRows({
      money: ladder ? [['Prize', (outcome.prize >= 0 ? '+' : '−') + dollars(outcome.prize)]]
        : [['Race', (won ? '+' : '−') + '$1,000'], ...(outcome.purseCents ? [['Purse', '+$' + (outcome.purseCents / 100).toFixed(0)]] : [])],
      balance: signedDollars(cents), time: raceClock(state.raceTicks / HZ), best: bestRows(outcome.best, raceClock),
      order: orderWindow(outcome.order.map((key) => ({ key, player: key === 'player' })), { top: 1, around: 1, all: 3 }).map(({ key: k, place }) => {
        const c = outcome.cars.get(k), g = outcome.rows.get(k)?.gapS;
        return [place + '. ' + c.name, c.at !== null ? raceClock(c.at) : g !== null && g !== undefined ? '+' + g.toFixed(1) + ' s' : 'not in'];
      }),
      news: progress()?.cardRows?.() ?? [],
    });
    return { title: ordinal(outcome.place) + ' OF ' + outcome.order.length, text: course.name + '. ' + (ladder ? HUD_WORDS.ladder(outcome.level, outcome.prize) : won ? HUD_WORDS.youBeat : HUD_WORDS.daxBeat), rows, won,
      // (race/index.js race-next: "Next: Level 6 · Golden Gate", the next course up the ladder after a podium place)
      next: outcome.next ? 'Next: Level ' + outcome.next.level + ' · ' + outcome.next.name : null };
  }

  /**
   * The race HUD's lines as the game words them (race/index.js hud and standingRows, race/field-game.js
   * createStandingsHud): the place, the cars ahead and behind in seconds, the clock and the way to
   * the line, and the standings' rows.
   */
  function text(car) {
    // The next turn and the way back to the course (race/waypoints-view.js update, which the game runs
    // each drawn frame: here each time the dashboard is drawn; the warning remembers its last answer).
    const pace = Math.hypot(car.speed ?? 0, car.lateral ?? 0);
    warning = arrowsShown() ? turnWarning(lapCorners, you.best, (car.speed ?? 0) < 0 ? -pace : pace, WAYPOINTS, warning) : null;
    const off = arrowsShown() ? backToCourse(route, car, you.best) : null;
    const rows = standingRows(car);
    const me = rows.findIndex((r) => r.player), ahead = me > 0 ? rows[me - 1] : null, behind = me < rows.length - 1 ? rows[me + 1] : null;
    const sec = (a, b) => Math.abs((a.gapS ?? 0) - (b.gapS ?? 0)).toFixed(1) + '\u00a0s';
    // (race/index.js standingRows: no rows for a race with no field; the place is then a dash and the status line stands for the gaps)
    const alone = !rivals.length;
    return {
      place: alone ? '—' : ordinal(me + 1) + ' of ' + rows.length,
      gap: alone ? statusLine() : [ahead ? '▲ ' + ahead.name + ' ' + sec(ahead, rows[me]) : HUD_WORDS.leading, behind ? '▼ ' + behind.name + ' ' + sec(behind, rows[me]) : ''].filter(Boolean).join(' · '),
      clock: raceClock(seconds()) + ' · ' + distanceText(Math.max(0, finish - you.best)),
      // (race/index.js notice: going the wrong way on the course)
      wrongWay: state.phase === 'racing' && wrongWay(you) ? HUD_WORDS.wrongWay : null,
      rows: alone ? [] : rows.map((r) => ({ name: r.name, colour: r.colour, player: r.player, done: r.done, gap: r.gapS === null ? '' : '+' + r.gapS.toFixed(1) })),
      // (race/nos-hint.mjs hintText: the hint showing now, worded for a keyboard, a touch button and a controller)
      hint: hintShown ? { keys: hintText(hintShown, 'keys'), touch: hintText(hintShown, 'touch'), pad: hintText(hintShown, 'pad') } : null,
      // (race/index.js notice: the line under the 3, 2, 1 count-in)
      ready: countInDigit(pause) ? HUD_WORDS.ready : null,
      // ("Left · 120 m", or "Brake · 60 m" when it is time to; `angle` rad leans its arrow, + right)
      turn: warning ? { text: warning.brake ? HUD_WORDS.brake(warning.distance) : warning.text, brake: Boolean(warning.brake), angle: Math.max(-HUD_WORDS.lean, Math.min(HUD_WORDS.lean, warning.angle)) } : null,
      // ("Back to the course · 30 m"; `bearing` rad from straight ahead of the car, + right)
      back: off ? { text: HUD_WORDS.back(off.dist), bearing: off.bearing } : null,
      // (ghost/index.js: the pill under the race's status bar, "Ghost +1.2 s", toned 'ahead' or
      // 'behind'; and the ghost's tag, ghost/view.js setLabel: "Your best · 3:12.45")
      ghost: ghostSeen.line !== null || ghostSeen.label ? { line: ghostSeen.line, tone: ghostSeen.tone, label: ghostSeen.label } : null,
    };
  }

  function takeEvents() {
    const out = events;
    events = [];
    return out;
  }

  return {
    course, cells, grid, entries, slots,
    before, tune, filter, obstacles, impacts, respawn, keys, testDriver, assist, frame, text, takeEvents, pauseFrame,
    /**
     * What race/index.js's frame hands its effects (fx.update) after this tick, for the player's
     * car `car` (core/race-fx.mjs raceFxInput): a hit is handed once, within two ticks of it.
     */
    fxInput(car) {
      const hit = lastHit && state.tick - lastHit.tick <= 2 ? lastHit : null;
      if (hit) lastHit = null;
      return raceFxInput(car, rc, rivals, hit, tuneOn);
    },
    /** What the device should keep between races ({ [key]: text }): the NOS hint's record (race/nos-hint.mjs NOS_HINT.key). */
    kept: keptNow,
    hint: () => ({ shown: hintShown, first: firstCell, saved: { ...hint.saved }, key: NOS_HINT.key }),
    get state() { return state; },
    get progress() { return you; },
    get rivals() { return rivals; },
    get raceCar() { return rc; },
    get pickups() { return pickups; },
    /** The ghost race as the game reads it out (ghost/race.mjs info), and what its view and line were last told. */
    ghost: () => ({ info: ghosts.info(), choice: ghostShelf.choice, seen: { ...ghostSeen, pose: { ...ghostSeen.pose } } }),
    held: () => brakesHeld(state),
    /** The opening race's start, staged on the grid, through its count to 7 s after Go (race/index.js launching): main.js gives the radio no update then. */
    launching: () => Boolean(course.opening) && ((state.phase === 'grid' && state.staged) || state.phase === 'countdown' || (state.phase === 'racing' && state.tick - state.startTick < HZ * 7)),
    /**
     * Do the opening race's fans cheer, with the viewer here (race/index.js drawFans `cheering`: in
     * the race's phases on the opening course, or after the opening run's finish at its line within
     * FAN_CHEER.finishM of it (the $1,000 or, once that is paid, the purse); the game's `preview`, the field shown before the player commits, has no part in the
     * drive, whose race starts at its grid)?
     */
    cheering(viewer) {
      const atFinish = openingFinish && openingLine && Math.hypot(viewer.x - openingLine.x, viewer.z - openingLine.z) < FAN_CHEER.finishM;
      return Boolean(atFinish || (course.opening && FAN_CHEER.phases.includes(state.phase)));
    },
    /** The cars the street's traffic gives way to besides the player's (race/index.js yieldToRacers: the field, from the grid to the result). */
    racers: () => (RACE_ACTIVE.includes(state.phase) ? rivals.map((it) => it.d.car) : []),
    /**
     * race/index.js bodies: the field's cars within 14 m of a point each way as their bodies, `daxBody(it.d, it.key, 1.4)`
     * (main.js carsToPart: the people near them step out of them). Dax is one of the field here, and none is thrown loose.
     */
    bodies(point) {
      const near = (d) => Math.abs(d.car.x - point.x) <= 14 && Math.abs(d.car.z - point.z) <= 14;
      return rivals.filter((it) => near(it.d)).map((it) => ({ body: daxBody(it.d, it.key, 1.4) }));
    },
    /** The traffic cars the race keeps off its street now (their own states, kept for their return). */
    get hidden() { return hidden; },
    restoreCourse,
    /**
     * The opening run at its banner or result with the field's result in (sticky/index.js frame:
     * `raceInfo.openingRun && result && (info.phase === 'result' || info.phase === 'banner')`), and how
     * it ended for the sticky: 'line' when the player finished there (`raceInfo.how === 'line' &&
     * (result.reward > 0 || result.how === 'line' || result.seconds > 0) && raceInfo.field.crossed.player > 0`,
     * which, the race ended at its line, asks only that the player crossed it: showFinish), else the
     * race's own how ('left', 'forfeit': offerAgain); null before.
     */
    openingEnd: () => (state.openingRun && (state.phase === 'banner' || state.phase === 'result') && finishSeen
      ? (state.how === 'line' && crossedAt.has('player') ? 'line' : state.how ?? 'left') : null),
    /** What the opening run paid at its line (its $1,000), for the tests: 0 before or without. */
    paidAtLine: () => paid,
    /** race/index.js stop (sticky/index.js leaveRace at the banner or the result: race-state.mjs stopRace, its 'end' handled). */
    stop() { const r = stopRace(state); state = r.state; handle(r.events); },
    /** The race's phase (race/state.mjs): 'grid', 'countdown', 'racing', 'banner', 'result', 'idle'. */
    phase: () => state.phase,
    /**
     * race/index.js afterRace: what the list after a race goes on from, { key (this race's), now (its course), opening (it was the
     * opening race, left), next } while the result card is up, or just after the player left a race (that has no card), else null.
     * The opening race has no card: its list is sticky's own (core/getaway.mjs afterLine). `next`: followOnCourse's, the caller's.
     */
    afterRace: (next = null) => (state.phase !== 'result' || (state.openingRun && !wasLeft(state)) ? null
      : { key: 'race:' + state.raceId, now: course?.id ?? null, opening: Boolean(state.openingRun), next }),
    /** race/index.js resultUp: the result card is up (not a race the player left). */
    resultUp: () => state.phase === 'result' && !wasLeft(state),
    /** The race's caption shows words now (race/index.js hud: `const capOn = Boolean(caption && tk < caption.until);` and
     *  `show('race-caption', capOn && !caption.heard)`, with `name-only` for a caption with no text; loops/hud.js captionWords()). */
    captionWords: () => Boolean(caption && state.tick < caption.until && caption.text),
    /** race/index.js race-card-timer: how much of the result card's time is left (1 to 0), while it stands; else null. */
    cardLeft: () => (state.phase === 'result' && !state.openingRun && !wasLeft(state) ? Math.max(0, 1 - state.t / TIMING.result) : null),
    /** The next course up the ladder after a podium place (race/index.js fieldResult.next: followOnCourse's `next` at the result), or null. */
    resultNext: () => outcome?.next?.id ?? null,
    /** The taxi's wallet now (taximeter.mjs read), and what the device keeps, the line's pay in it. */
    wallet: () => meter.read(),
    /** A signed change in the wallet under its own id (taximeter.mjs adjust: the garage's shop spends through it). */
    adjust: (id, cents) => meter.adjust(id, cents),
    kept: keptNow,
    /** The player's result at the line (its place, of how many, the time and its words), or null before it. */
    finishResult: () => finishSeen,
    card,
    racing: () => racing(state),
    /** The opening run ($1,000 at the line), or a race for the stake (race-state.mjs openingRun). */
    openingRun: () => Boolean(state.openingRun),
    // (race/index.js active: `ACTIVE.includes(state.phase) || state.phase === 'offered'`, its ACTIVE the phases RACE_ACTIVE names)
    active: () => RACE_ACTIVE.includes(state.phase) || state.phase === 'offered',
    /** The race key map drives the car while the race tune does (main.js tuneNow). */
    keyMap: () => locked(state),
    /** The race car's NOS meter (race/index.js car3.boost): its bottles come over to the street's after the race. */
    boostMeter: () => rc.boost,
    /** The race car's meter as race/index.js nos() reads it in a race (its sound: nos-sound.mjs), and whether the race tune drives (tuneOn). */
    nos: () => ({ firing: firing(rc.boost), t: Math.max(0, rc.boost.t), fresh: rc.boost.fresh, bursts: rc.boost.bursts, empties, units: rc.boost.units, tuneOn }),
    emptyBoost() { rc = { ...rc, boost: createBoost(0) }; },
    crossed: () => crossedAt.has('player'),
    crossedAt: (key) => crossedAt.get(key) ?? null,
    standings: () => standings(cars()),
    place: placeOf,
    /** A rival's car between its last two ticks (alpha 0..1) and its springs, for drawing. */
    rivalPose: (i, alpha = 1) => ({ car: daxPoseAt(rivals[i].d, alpha), springs: rivals[i].d.susp }),
    info: () => ({
      course: course.id, name: course.name, start: course.start, finish, gates: [...gates], seed, paceBase,
      // (settle.mjs: the opening run pays $1,000 at its line once per player and then the purse by place; a ladder course its
      // prize by place, `level`; any other course $1,000 on Dax and the purse by place)
      openingRun: Boolean(state.openingRun), stakeCents: state.openingRun || levelNow() ? 0 : STAKE_CENTS,
      purse: levelNow() || (state.openingRun && (!openingPays || !openingPrize.paid())) ? [] : [...PURSE],
      status: statusLine(), laps: course.laps ?? 1, level: levelNow(),
      playerSlot: order.player, grid: { x: grid.x, z: grid.z, heading: grid.heading, s: grid.s },
      rivals: rivals.map((it) => ({ key: it.key, id: it.entry.id, name: it.entry.name, style: it.entry.style, model: it.entry.model, paint: it.entry.paint, slot: it.slot })),
      cells: cells.map((c) => ({ id: c.id, kind: c.type, x: c.x, y: ground(c.x, c.z), z: c.z, heading: c.heading, s: c.s })),
      timing: { goTicks: GO_TICK, chimeTicks: TIMING.honkGap, bannerTicks: TIMING.banner, resultTicks: TIMING.result },
      // (the NOS meter: `pips` bursts of `pip` units; with the garage's larger tank five, as
      // progress/index.js fifthPip adds the fifth bottle to the HUD's four)
      boost: { pip: BOOST.pip, pips: (progress()?.bottles?.() ?? BOOST.pips), max: (progress()?.bottles?.() ?? BOOST.pips) * BOOST.pip, rack: BOOST.rack },
      // (the waypoints: each gate and board's centre, the way its face looks, and their sizes; a
      // board with side -1 is mirrored to point left; one nearer the eye than near[1] m shrinks, gone at near[0])
      arrows: {
        gates: arrows.gates.map((g) => ({ s: g.s, x: g.x, y: g.ground + arrows.gate.y, z: g.z, heading: g.heading })),
        boards: arrows.boards.map((b) => ({ s: b.s, x: b.x, y: b.ground + b.y, z: b.z, heading: b.heading, side: b.side })),
        gate: { w: arrows.gate.w, h: arrows.gate.h }, board: { w: arrows.board.w, h: arrows.board.h }, near: [...arrows.near],
      },
    }),
    summary: () => ({ phase: state.phase, place: placeOf(), of: rivals.length + 1, seconds: seconds(), cents: state.deltaCents, how: state.how, launched, respawns, nearMisses: nearCount, ...stats,
      order: standings(cars()).map((k) => ({ key: k, at: crossedAt.get(k) ?? null })) }),
  };
}
