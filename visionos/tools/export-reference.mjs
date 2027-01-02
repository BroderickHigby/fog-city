// The representative drive (visionos/tests/representative-drive.mjs) as bridge calls, with the
// frames the game's code gives in Node, for FogCityDriveKit's JavaScriptCore replay test
// (DriveCoreTests): the same bundle under Apple's engine must drive the same way. And the opening
// race with the game's race test driver at the wheel, from the grid to a stop past the line, for
// its race replay test (RaceTests). And two and a half minutes of the assisted drive among the game's
// moving traffic, to its first red light and on from it, with the traffic in sight as the app is
// told it, for its traffic replay test (TrafficTests). And the same drive with the people on the
// pavements, with where everyone stands as one number a sample, for its people replay test
// (PeopleTests). And a taxi shift on the same drive, through its second ride paid, for its fares
// replay test (FareTests).
//
//   node visionos/tools/export-reference.mjs           write the fixtures
//   node visionos/tools/export-reference.mjs --check   exit 1 if one is stale
import { splashReference } from './game-splash.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import * as T from 'three';
import { fileURLToPath } from 'node:url';
import { DRIVE, SOIL_DRIVE } from '../tests/representative-drive.mjs';
import { createBridge, MODES, KEYS, BAY_FM_FLAGS, CAR_VOICE, NOS_VOICE, LOOP_ROW, LOOP_CUES } from '../core/bridge.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { MARK_HEAD, SOIL_HEAD, SOIL_ROW } from '../core/tyre-marks.mjs';
import { FX_HEAD, SMOKE_ROW, SKID_ROW, SPARK_ROW, FLAME_ROW } from '../core/race-fx.mjs';
import { GO_TICK, TIMING } from '../../waterfront/race/state.mjs';
import { SKID } from '../../waterfront/drift-visuals/skid-marks.mjs';
import { FRAME_FIELDS, POSE_FIELDS, TRAFFIC_HEAD, WAITS, PEOPLE_ROW, PEOPLE_VIEW, PEOPLE_CLIPS, ANIMAL_ROW, DOG_VIEW, BOAT_ROW, BOATS_EYE_M, DOCKED_LANE, AIR_TAXI_ROW, ART_LEVELS } from '../core/drive-core.mjs';
import { dogWeights } from '../core/animals.mjs';
import { gameAnimals } from './game-animals.mjs';
import { readFCMesh } from './fcmesh.mjs';
import { SLICE_FILE } from './export-slice.mjs';
import { firstSong } from '../../waterfront/bay-fm/first-song.mjs';
import { PEOPLE_FILE } from './export-people.mjs';
import { bakeFigures, readFigures, figureMeta, figureLevels, blendFigureFrames, shaderPose, FIGURE_CLIPS } from './game-figures.mjs';
import { stepStride } from '../../waterfront/promenade/gait.mjs';
import { clipFrame, variantWeights } from '../../assets/blender/runtime/humanoid-vat.ts';
import { gameMarkers } from './game-markers.mjs';
import { gamePlaygroundView } from './game-playground-view.mjs';
import { gameRaceCells, bottlesNow, glowsNow } from './game-race-cells.mjs';
import { MARK_STOP } from '../core/fare-session.mjs';
import { paintLook, linearOf, paintTexel } from '../core/progress-session.mjs';
import { PAINTS, HORNS } from '../../waterfront/progress/catalog.mjs';
import { WALLET_KEY } from '../../waterfront/progress/shop.mjs';
import { DT } from '../../src/sim/contract.ts';
import { FANS_FILE } from './export-fans.mjs';
import { restoreFans, FAN_PARTS, FAN_HEAD, FAN_BODY, FAN_JOINTS, FAN_ROW } from '../core/fans.mjs';
import { Figures } from '../../waterfront/park-life/figures.js';
import { createParkLife, PARK_SHAPES, PARK_PART, PARK_HAIR, PARK_PROPS, PARK_PROP } from '../core/park-life.mjs';
import { gameParkLife, coreFigureParts, PARK_LIFE_FILE } from './game-park-life.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { groveVariant, groveRule } from './near-trees.mjs';
import { runFlowDrive } from './flow-drives.mjs';
import { FLOW_CARD } from '../core/flow-session.mjs';
import { tourInput } from '../../waterfront/journey.mjs';

export const REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-drive.json', import.meta.url);
export const RACE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-race.json', import.meta.url);
export const TRAFFIC_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-traffic.json', import.meta.url);
export const PEOPLE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-people.json', import.meta.url);
export const FIGURES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-figures.json', import.meta.url);
/** The game's splash where the cab goes into the bay, drawn at a run of moments (game-splash.mjs): the kit's WaterSplash mirrors that draw. */
export const SPLASH_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-splash.json', import.meta.url);
export const FARES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-fares.json', import.meta.url);
export const GHOST_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-ghost.json', import.meta.url);
export const FANS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-fans.json', import.meta.url);
export const ANIMALS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-animals.json', import.meta.url);
export const BOATS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-boats.json', import.meta.url);
export const AIR_TAXIS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-air-taxis.json', import.meta.url);
export const PUBLIC_ART_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-public-art.json', import.meta.url);
/** The game's seated rider looking about (waterfront/occupants seat-pose.mjs pose): one body drawn over a minute of the game's frames. */
export const NEAR_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-near-bodies.json', import.meta.url);
/**
 * The near bodies' reference: the people's cruise for `ticks`, the rows every `every` ticks before
 * `until` and at each of `poseAt` from there, the posed bodies at `poseAt` (the last three with
 * joggers in their runner bodies: the first comes near 56 s into the cruise).
 */
export const REFERENCE_NEAR = Object.freeze({ ticks: 3480, every: 60, until: 600, poseAt: Object.freeze([1, 62, 300, 599, 3400, 3450, 3479]) });
/** The bones whose turns the reference keeps of each posed body (the head with its glance). */
export const NEAR_REFERENCE_BONES = Object.freeze(['Bip01_Pelvis', 'Bip01_Spine1', 'Bip01_Head', 'Bip01_L_Foot', 'Bip01_R_Hand']);
/**
 * A person knocked over among the near bodies: on the people's cruise, at tick `at` the near body
 * nearest the cab thrown as a cab at `speed` m/s coming from behind them throws them (tumble.mjs
 * knockOver, as crowd.mjs meetPlayer calls it), followed for at most `ticks` ticks; recorded at the
 * first tick of each phase of the fall and every `every` ticks.
 */
export const REFERENCE_NEAR_FALLS = Object.freeze({ at: 120, speed: 9, ticks: 1200, every: 100 });
/** The bones whose places the near falls' reference keeps: every bone the tumble turns, and the ends of its limbs. */
export const NEAR_FALL_BONES = Object.freeze(['Bip01_Pelvis', 'Bip01_Spine1', 'Bip01_Neck', 'Bip01_Head', 'Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand',
  'Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand', 'Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot', 'Bip01_L_Toe0', 'Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot', 'Bip01_R_Toe0']);
/**
 * People carrying a canvas tote among the near bodies: on the people's cruise, every `every` ticks
 * until `until`, one of the carriers then (each in turn), at most `most`.
 */
export const REFERENCE_NEAR_TOTES = Object.freeze({ every: 60, until: 1500, most: 12 });
/**
 * People raising their arms among the near bodies: fast past them (`cruise`, over thrills.mjs's
 * FAST_MPS 14) until `stop`, then slowing to a stop while the cab knocks over the near body nearest
 * it every `every` ticks from `knockFrom` (`knocks` of them), who shake a fist, throw up their hands
 * or laugh once up; every `sample` ticks one of those gesturing then (each in turn), at most `most`,
 * until `until`.
 */
export const REFERENCE_NEAR_GESTURES = Object.freeze({ cruise: 20, stop: 1000, knockFrom: 1120, every: 60, knocks: 6, sample: 47, until: 3000, most: 24 });
/** The bones whose places in the world the gestures reference keeps: the arms gestures.mjs aims, the right one first. */
export const GESTURE_REFERENCE_BONES = Object.freeze(['R', 'L'].flatMap((s) => ['UpperArm', 'Forearm', 'Hand'].map((n) => `Bip01_${s}_${n}`)));
export const RIDER_LOOK_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-rider-look.json', import.meta.url);
/** The frames' seconds after the rider's first seated frame: three at 90 Hz, then longer ones. */
export const RIDER_LOOK_STEPS = Object.freeze([1 / 90, 1 / 90, 1 / 90, 0.5, 3.3, 7, 12, 30]);
const EVERY = 10;
/**
 * The reference drive among traffic: assisted at the app's middle pace (AssistState.paces[1], the
 * unattended run's), sampled every `every` ticks.
 */
export const REFERENCE_TRAFFIC = Object.freeze({ cruise: 13.41, ticks: 60 * 150, every: 30 });
/** The reference race: three of the game's field, this grid draw. */
export const REFERENCE_RACE = Object.freeze({ rivals: 3, seed: 7, limitTicks: 60 * 240 });
export const COURSE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-course.json', import.meta.url);
/** The course list's pick the kit replays: the Fisherman's Wharf sprint for the stake, from its grid. */
export const REFERENCE_COURSE = Object.freeze({ course: 'wharf', rivals: 3, seed: 7, limitTicks: 60 * 200, every: 30 });

/**
 * The reference ghost race: the run to beat is the game's test driver's without its boost, on the
 * reference race's grid; the race against it is the reference race's (the driver with its boost).
 * The ghost's columns every `every` ticks, its words every `textEvery`.
 */
export const REFERENCE_GHOST = Object.freeze({ rivals: 3, seed: 7, limitTicks: 60 * 240, every: 10, textEvery: 30 });
/**
 * The reference fans: the reference race's grid with the cast handed over (full view) and the game's
 * test driver at the wheel for `ticks` ticks; every `every` ticks the fans drawn (how many, the first
 * `rows` rows whole, and all their numbers summed), and for the first `posedSamples` samples with
 * fans, the pieces the game's own Figures.person puts for each of those rows.
 */
export const REFERENCE_FANS = Object.freeze({ rivals: 3, seed: 7, ticks: 1800, every: 150, rows: 6, posedSamples: 2 });
const GHOST_COLUMNS = ['ghostOn', 'ghostX', 'ghostY', 'ghostZ', 'ghostHeading', 'ghostPitch', 'ghostLift'];

/** A DRIVE phase as a bridge tick: [mode, a, b, c, d, e]. */
export function bridgeCall(method, input) {
  if (method === 'stepPad') return [MODES.pad, input.stickX ?? 0, input.rt ?? 0, input.lt ?? 0, input.rb ?? 0, input.rs ? 1 : 0];
  if (method === 'stepDigital') return [MODES.digital, Object.entries(KEYS).reduce((bits, [k, bit]) => bits | (input[k] ? bit : 0), 0), 0, 0, 0, 0];
  if (method === 'stepAssist') return [MODES.assist, input.cruise ?? 0, input.gas ?? 0, input.brake ?? 0, input.lane ?? 0, 0];
  throw new Error(`no bridge call for ${method}`);
}

export function exportReference() {
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const script = DRIVE.map(([seconds, method, input]) => ({ ticks: Math.round(seconds * 60), call: bridgeCall(method, input) }));
  const frames = [], events = [], poses = [];
  let tick = 0;
  for (const { ticks, call } of script) for (let i = 0; i < ticks; i++) {
    const f = bridge.tick(...call);
    for (const e of JSON.parse(bridge.events())) events.push({ tick, ...e });
    if (tick % EVERY === 0) { frames.push(f); poses.push(bridge.pose(0.5, 1 / 90)); }
    tick++;
  }
  return { fields: FRAME_FIELDS, poseFields: POSE_FIELDS, every: EVERY, ticks: tick, script, frames, poses, events, final: bridge.frame() };
}

/**
 * The opening race twice through the bridge, as the app keeps what a race stores between them: first
 * the run to beat, then the race against its ghost. The second race's ghost every so often (the car
 * as the frame has it, the line and the tag as the race words them), every event, and what each race
 * kept of the ghost's runs. A row: the tick, the car's x and z, and the frame's ghost columns.
 */
export function exportGhostReference() {
  const G = REFERENCE_GHOST;
  const finished = FRAME_FIELDS.indexOf('finished'), speed = FRAME_FIELDS.indexOf('speed');
  const columns = ['x', 'z', ...GHOST_COLUMNS].map((name) => FRAME_FIELDS.indexOf(name));
  if (columns.some((i) => i < 0)) throw new Error('the frame has no ghost columns');
  const run = (bridge, boost, sample) => {
    const kept = {}, events = [];
    let tick = 0, stopped = 0, f = bridge.frame();
    sample?.(-1, f);
    while (tick < G.limitTicks && stopped < 30) {
      f = f[finished] > .5 ? bridge.tick(MODES.assist, 0, 0, 1, 0, 0) : bridge.tick(MODES.driver, boost ? 1 : 0);
      for (const e of JSON.parse(bridge.events())) {
        events.push({ tick, type: e.type });
        if (e.type === 'store') kept[e.key] = e.text;
      }
      sample?.(tick, f);
      stopped = f[finished] > .5 && Math.abs(f[speed]) < .5 ? stopped + 1 : 0;
      tick++;
    }
    return { kept, events, ticks: tick };
  };
  const first = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  first.startRace(G.rivals, G.seed);
  const before = run(first, false);
  // (as the app makes the drive with what the device kept, DriveCore's kept:, and starts the race with it)
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'), { kept: before.kept });
  bridge.startRace(G.rivals, G.seed, JSON.stringify(before.kept));
  const ghost = [], texts = [];
  const after = run(bridge, true, (tick, f) => {
    if (tick % G.every === 0) ghost.push([tick, ...columns.map((i) => f[i])]);
    if (tick % G.textEvery === 0) texts.push({ tick, ghost: JSON.parse(bridge.raceText())?.ghost ?? null });
  });
  if (!ghost.some((row) => row[3] > .5)) throw new Error('the second race showed no ghost');
  return { columns: ['x', 'z', ...GHOST_COLUMNS], race: G, kept: before.kept, firstTicks: before.ticks, ticks: after.ticks, ghost, texts, events: after.events, keptAfter: after.kept };
}

/**
 * The opening race's fans through the bridge as the app hands them over and draws them (see
 * REFERENCE_FANS), with the game's own figures.js Figures.person run on the rows sampled: what it
 * puts for each fan, a piece at a time ([the shape's place in FAN_PARTS, the colour's place in the
 * record's palette, then its basis columns X, Y, Z and its place P]), which the kit's FanFigure
 * copies.
 */
export function exportFansReference() {
  const F = REFERENCE_FANS, recordText = readFileSync(FANS_FILE('embarcadero'), 'utf8');
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const count = bridge.cheer(recordText, false);
  const info = JSON.parse(bridge.fans());
  const before = bridge.fanPoses().length;
  bridge.startRace(F.rivals, F.seed);
  const restored = restoreFans(recordText);
  const finished = FRAME_FIELDS.indexOf('finished');
  // (Figures.person with put recorded: every other method is the game's own)
  const person = (row) => {
    let n = FAN_HEAD.length;
    const d = {};
    for (const k of FAN_BODY) d[k] = row[n++];
    const j = {};
    for (const [k, size] of FAN_JOINTS) { j[k] = Array.from(row.slice(n, n + size)); n += size; }
    const look = restored.fans[row[0]].look, out = [];
    const game = Object.create(Figures.prototype);
    game.put = (key, X, Y, Z, P, color) => {
      const colour = restored.palette.indexOf(color);
      if (colour < 0 || !FAN_PARTS.includes(key)) throw new Error(`person put ${key} in a colour of no look`);
      out.push([FAN_PARTS.indexOf(key), colour, ...X, ...Y, ...Z, ...P]);
    };
    game.person([row[1], row[2], row[3]], row[4], j, d, look);
    return out;
  };
  const samples = [], covered = new Set();
  const lookSwitches = (look) => [...['skirt', 'shorts', 'shortSleeve', 'skates', 'print'].filter((k) => look[k]), `style${look.style}`];
  let f = bridge.frame(), posed = 0;
  for (let tick = 0; tick < F.ticks; tick++) {
    f = f[finished] > .5 ? bridge.tick(MODES.assist, 0, 0, 1, 0, 0) : bridge.tick(MODES.driver, 1);
    bridge.events();
    if (tick % F.every) continue;
    const all = bridge.fanPoses(), n = all.length / FAN_ROW;
    const rows = Array.from({ length: Math.min(n, F.rows) }, (_, i) => Array.from(all.slice(i * FAN_ROW, (i + 1) * FAN_ROW)));
    const sample = { tick, count: n, sum: all.reduce((a, v) => a + v, 0), rows };
    if (n && posed < F.posedSamples) { sample.pieces = rows.map(person); posed++; }
    // (and one fan for each switch of a look not posed yet: a skirt, shorts, short sleeves, skates, a print, each hair style)
    for (let i = 0; i < n; i++) {
      const row = Array.from(all.slice(i * FAN_ROW, (i + 1) * FAN_ROW)), look = restored.fans[row[0]].look;
      const fresh = lookSwitches(look).filter((k) => !covered.has(k));
      if (!fresh.length) continue;
      fresh.forEach((k) => covered.add(k));
      (sample.extra ??= []).push({ row, pieces: person(row) });
    }
    samples.push(sample);
  }
  if (posed < F.posedSamples) throw new Error(`the reference race drew fans at ${posed} samples`);
  const cast = new Set(restored.fans.flatMap((it) => lookSwitches(it.look)));
  const missing = [...cast].filter((k) => !covered.has(k));
  return { race: F, count, info, before, samples, switches: [...covered].sort(), missing };
}

/**
 * The opening race through the bridge as the app's unattended run drives it: the count, the race
 * with the game's test driver, and after the line the game's driver braking to a stop (DriveLoop's
 * rule). Frames and the rivals' poses every EVERY ticks, every event, and the HUD's words at the end.
 */
export function exportRaceReference() {
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const info = JSON.parse(bridge.startRace(REFERENCE_RACE.rivals, REFERENCE_RACE.seed));
  const finished = FRAME_FIELDS.indexOf('finished'), speed = FRAME_FIELDS.indexOf('speed');
  const frames = [], rivals = [], events = [];
  let tick = 0, f = bridge.frame(), stopped = 0;
  const start = f;
  while (tick < REFERENCE_RACE.limitTicks && stopped < 30) {
    f = f[finished] > .5 ? bridge.tick(MODES.assist, 0, 0, 1, 0, 0) : bridge.tick(MODES.driver, 1);
    for (const e of JSON.parse(bridge.events())) events.push({ tick, ...e });
    if (tick % EVERY === 0) { frames.push(f); rivals.push(bridge.rivals(0.5)); }
    stopped = f[finished] > .5 && Math.abs(f[speed]) < .5 ? stopped + 1 : 0;
    tick++;
  }
  return { fields: FRAME_FIELDS, poseFields: POSE_FIELDS, every: EVERY, ticks: tick, race: REFERENCE_RACE, info, start, frames, rivals, events, final: bridge.frame(), text: JSON.parse(bridge.raceText()) };
}

/**
 * A pick from the course list through the bridge as the app makes it (race/field-game.js
 * createCourseMenu, race/index.js pickCourse): the list where the drive starts, then the Fisherman's
 * Wharf sprint for the stake from its grid, run by the game's test driver to the line as the app
 * runs an unattended race; the frames every EVERY ticks, the events, the line's result and the
 * race card the pause card shows ($1,000 on Dax, the purse by place, the wallet).
 */
export function exportCourseReference() {
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const R = REFERENCE_COURSE;
  const list = JSON.parse(bridge.courseList());
  const info = JSON.parse(bridge.startRace(R.rivals, R.seed, '{}', '', R.course));
  const finished = FRAME_FIELDS.indexOf('finished'), speed = FRAME_FIELDS.indexOf('speed');
  const frames = [], events = [];
  let tick = 0, f = bridge.frame(), stopped = 0;
  const start = f;
  while (tick < R.limitTicks && stopped < 30) {
    f = f[finished] > .5 ? bridge.tick(MODES.assist, 0, 0, 1, 0, 0) : bridge.tick(MODES.driver, 1);
    for (const e of JSON.parse(bridge.events())) events.push({ tick, ...e });
    if (tick % R.every === 0) frames.push(f);
    stopped = f[finished] > .5 && Math.abs(f[speed]) < .5 ? stopped + 1 : 0;
    tick++;
  }
  return { fields: FRAME_FIELDS, every: R.every, ticks: tick, course: R, list, info, start, frames, events, final: bridge.frame(), text: JSON.parse(bridge.raceText()), card: JSON.parse(bridge.raceCard()) };
}

/**
 * The assisted drive among the game's traffic through the bridge as the app drives it: the frames
 * and the traffic in sight every REFERENCE_TRAFFIC.every ticks, the cars as the app lists them, and
 * what the drive met: the ticks it stood at a red light, the first of them and the seconds to its
 * green then, how many cars came in sight and the most at once.
 */
export function exportTrafficReference() {
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'), { traffic: true });
  const T = REFERENCE_TRAFFIC, call = [MODES.assist, T.cruise, 0, 0, 0, 0];
  const waiting = FRAME_FIELDS.indexOf('waiting'), greenIn = FRAME_FIELDS.indexOf('greenIn'), width = TRAFFIC_HEAD + POSE_FIELDS.length;
  const info = JSON.parse(bridge.traffic());
  const start = bridge.trafficPoses();
  const frames = [], traffic = [], seen = new Set();
  const met = { waitTicks: 0, firstWait: -1, firstGreenIn: 0, most: 0 };
  for (let tick = 0; tick < T.ticks; tick++) {
    const f = bridge.tick(...call);
    bridge.events();
    const rows = bridge.trafficPoses();
    for (let k = 0; k < rows.length; k += width) seen.add(rows[k]);
    met.most = Math.max(met.most, rows.length / width);
    if (f[waiting] === WAITS.signal) { met.waitTicks++; if (met.firstWait < 0) { met.firstWait = tick; met.firstGreenIn = f[greenIn]; } }
    if (tick % T.every === 0) { frames.push(f); traffic.push(rows); }
  }
  return { fields: FRAME_FIELDS, poseFields: POSE_FIELDS, head: TRAFFIC_HEAD, every: T.every, ticks: T.ticks, call, info, start, frames, traffic, final: bridge.frame(), met: { ...met, seen: seen.size } };
}

/**
 * The reference drive among traffic and people (the app's drive): assisted at the middle pace for
 * long enough to meet someone crossing in the cab's way, at Pier 39.
 */
export const REFERENCE_PEOPLE = Object.freeze({ cruise: 13.41, ticks: 60 * 250, every: 30, sightAt: Object.freeze([0, 599, 3000, 9000, 13200, 14999]) });

/**
 * The assisted drive among the game's traffic with the people on the pavements, through the bridge
 * as the app drives it: the frames and the crowd's digest every REFERENCE_PEOPLE.every ticks, and
 * what the drive met: the ticks someone was crossing a street and the most at once, the ticks the
 * cab stood at a red light and for people, and the first tick at which the drive is no longer the
 * one without people (the cab gives way to those crossing), found beside a twin without them.
 * `sight`: the people in sight as the app is told them (peoplePoses, rows of `row`) before the
 * first tick and after the ticks of REFERENCE_PEOPLE.sightAt, and `seen`: how many were in sight
 * at each sample, the most in the full figure and in all, and how often each clip played.
 */
export function exportPeopleReference() {
  const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const bridge = createBridge(slice, { traffic: true }), quiet = createBridge(slice, { traffic: true });
  const count = bridge.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  const T = REFERENCE_PEOPLE, call = [MODES.assist, T.cruise, 0, 0, 0, 0];
  const waiting = FRAME_FIELDS.indexOf('waiting');
  const start = bridge.peopleDigest();
  const frames = [], digests = [];
  const met = { crossingTicks: 0, mostCrossing: 0, signalTicks: 0, crosswalkTicks: 0, apartAt: -1 };
  const W = PEOPLE_ROW.length, sight = [{ tick: -1, rows: bridge.peoplePoses(), animals: Array.from(bridge.animalPoses()) }];
  const seen = { counts: [], mostFull: 0, most: 0, clips: Object.fromEntries(Object.keys(PEOPLE_CLIPS).map((name) => [name, 0])) };
  const clipNames = Object.keys(PEOPLE_CLIPS);
  for (let tick = 0; tick < T.ticks; tick++) {
    const f = bridge.tick(...call);
    bridge.events();
    if (met.apartAt < 0) {
      const without = quiet.tick(...call);
      quiet.events();
      if (f.some((value, k) => value !== without[k])) met.apartAt = tick;
    }
    const crossing = bridge.core.crowd.crossing.length;
    if (crossing) met.crossingTicks++;
    met.mostCrossing = Math.max(met.mostCrossing, crossing);
    if (f[waiting] === WAITS.signal) met.signalTicks++;
    if (f[waiting] === WAITS.crosswalk) met.crosswalkTicks++;
    if (tick % T.every === 0) {
      frames.push(f); digests.push(bridge.peopleDigest());
      const rows = bridge.peoplePoses();
      let full = 0;
      for (let at = 0; at < rows.length; at += W) { if (rows[at + 1] === 0) full++; seen.clips[clipNames[rows[at + 2]]]++; }
      seen.counts.push(rows.length / W);
      seen.mostFull = Math.max(seen.mostFull, full);
      seen.most = Math.max(seen.most, rows.length / W);
    }
    if (T.sightAt.includes(tick)) sight.push({ tick, rows: bridge.peoplePoses(), animals: Array.from(bridge.animalPoses()) });
  }
  return { fields: FRAME_FIELDS, every: T.every, ticks: T.ticks, call, count, start, frames, digests, final: bridge.frame(), finalDigest: bridge.peopleDigest(), met,
    row: PEOPLE_ROW, view: PEOPLE_VIEW, sight, seen, animalRow: ANIMAL_ROW };
}

/**
 * What the app's figure code is held to (the kit's People.swift, PeopleTests): the game's own
 * numbers for it.
 *   strides   walks as the game's view paces them (gait.mjs stepStride from a look's phase and
 *             height at a speed, a drawn frame of `dt` seconds after another) and the clip frame
 *             its shader shows for each (humanoid-vat.ts clipFrame: `f0`, `f1` and the share `t`
 *             of the way between them)
 *   stands    the same for the idle and talk clips at a time on the view's clock, from a phase
 *   frames    vertices of the scene's figure file (game-figures.mjs bakeFigures for the people's
 *             body shapes): for a level of detail, a shape and a frame, where a few vertices are
 *             and the way their faces look, every coordinate of the frame summed, and its lowest
 *             and highest points
 *   blends    a full figure on its way between two stored frames (file frames `f0`, `f1`, the
 *             share `t`): at a few vertices where the app's blend puts them and the way they face
 *             (game-figures.mjs blendFigureFrames), and where the game's shader draws them at that
 *             pose (`game`, `gameNormals`: shaderPose)
 */
export async function exportFiguresReference() {
  const record = JSON.parse(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  const prepared = figureMeta();
  const clip = Object.fromEntries(FIGURE_CLIPS.map((name) => [name, prepared.clip(name)]));
  const walk = record.figures.walk;
  const strides = [];
  // (a slow stroll, a walk at the clip's own pace by a short and a tall person, a jogger past the
  // rate the view caps, a display that drops frames)
  for (const [look, speed, dts] of [
    [record.figures.looks[0], 0.6, [1 / 90]], [record.figures.looks[1], 1.287, [1 / 90]], [record.figures.looks[7], 1.34, [1 / 90, 1 / 45]],
    [record.figures.looks[12], 3.4 * 0.6, [1 / 90]], [record.figures.looks[30], 4.1, [1 / 60, 1 / 90, 0.1]],
  ]) {
    const state = { phase: look[3], height: look[2] }, steps = [];
    for (let n = 0; n < 240; n++) {
      const dt = dts[n % dts.length];
      const stride = stepStride(state, speed, dt, walk.mps, walk.duration);
      const { f0, f1, t } = clipFrame(clip.walk, stride);
      if (n < 12 || n % 20 === 0) steps.push([n, stride, f0 - clip.walk.startFrame, f1 - clip.walk.startFrame, t]);
    }
    strides.push({ height: look[2], phase: look[3], speed, dts, steps });
  }
  const stands = [];
  for (const name of ['idle', 'talk']) {
    for (const look of [record.figures.looks[3], record.figures.looks[100]]) {
      const steps = [];
      // (view.js: `startTime=…:-look.phase`, the shader's clock `vatTime - startTime`)
      for (const time of [0, 1 / 90, 0.5, 1.2345, 2.999, 3, 77.77, 3600.125]) {
        const { f0, f1, t } = clipFrame(clip[name], time + look[3]);
        steps.push([time, f0 - clip[name].startFrame, f1 - clip[name].startFrame, t]);
      }
      stands.push({ clip: name, phase: look[3], steps });
    }
  }
  const baked = await bakeFigures(record.figures.shapes, prepared), file = readFigures(baked.file);
  const frames = [];
  for (const [lod, shape, frame] of [[0, 0, 0], [0, 4, 7], [0, 7, 20], [0, 2, 61], [1, 0, 0], [1, 5, 13], [1, 6, 38], [1, 3, 61]]) {
    const l = baked.header.lods[lod], s = l.shapes[shape], f = file.frame(lod, shape, frame);
    const vertices = [0, 1, Math.floor(l.vertices / 3), Math.floor(l.vertices / 2), l.vertices - 1];
    let sum = 0, low = Infinity, high = -Infinity;
    for (let o = 0; o < f.positions.length; o++) sum += f.positions[o];
    for (let i = 0; i < l.vertices; i++) { low = Math.min(low, f.positions[i * 3 + 1]); high = Math.max(high, f.positions[i * 3 + 1]); }
    // (a normal as the reader hands it on: the stored one made 1 long)
    const unit = (i) => { const n = [...f.normals.slice(i * 3, i * 3 + 3)], long = Math.hypot(...n); return n.map((v) => v / long); };
    frames.push({ lod, shape, id: s.id, frame, vertices, positions: vertices.map((i) => [...f.positions.slice(i * 3, i * 3 + 3)]), normals: vertices.map(unit), sum, low, high });
  }
  // (a full figure between two stored frames: the app's blend, FigureFile.blend, and what the
  // game's shader draws at that pose, at sampled vertices; a clip's last frame blends into its first)
  const levels = await figureLevels(prepared), blends = [];
  for (const [lod, shape, name, f, g, t] of [[0, 0, 'walk', 3, 4, 0.37], [0, 6, 'walk', 19, 0, 0.81], [0, 3, 'talk', 11, 12, 0.5], [1, 5, 'idle', 17, 0, 0.2]]) {
    const l = baked.header.lods[lod], s = l.shapes[shape], c = baked.header.clips.find((x) => x.name === name), own = clip[name];
    const weights = variantWeights(prepared.meta, prepared.meta.variants.find((v) => v.id === s.id));
    const app = blendFigureFrames(file, lod, shape, c.first + f, c.first + g, t);
    const vertices = [0, 1, 17, Math.floor(l.vertices / 3), Math.floor(l.vertices / 2), Math.floor(l.vertices * 0.8), l.vertices - 1];
    const level = levels[lod], game = vertices.map((i) => shaderPose(level.data, weights, level.normal[i], level.texel[i], own.startFrame + f, own.startFrame + g, t));
    blends.push({ lod, shape, id: s.id, clip: name, f0: c.first + f, f1: c.first + g, t, vertices,
      positions: vertices.map((i) => [...app.positions.slice(i * 3, i * 3 + 3)]), normals: vertices.map((i) => [...app.normals.slice(i * 3, i * 3 + 3)]),
      game: game.map((p) => p.position), gameNormals: game.map((p) => p.normal) });
  }
  const lods = baked.header.lods.map((l, lod) => {
    const indices = file.indices(lod), slots = file.slots(lod);
    return { lod: l.lod, vertices: l.vertices, triangles: l.triangles, indexSum: indices.reduce((a, b) => a + b, 0), firstTriangle: [...indices.slice(0, 3)], lastTriangle: [...indices.slice(-3)],
      slotCounts: Array.from({ length: baked.header.slots }, (_, k) => slots.reduce((a, b) => a + (b === k ? 1 : 0), 0)) };
  });
  return { people: record.peopleVersion, walk, clips: baked.header.clips, shapes: record.figures.shapes, slots: baked.header.slots, frameCount: baked.header.frames, bytes: baked.file.length, lods, strides, stands, frames, blends };
}

/**
 * The reference taxi shift: the assisted driver at the pace the game's guide asks for (tour.mjs,
 * 23.8 m/s) among the traffic and the people, from the start of the drive through its second ride
 * paid. No scenery: CI's Mac jobs capture their own, which can differ from this one by a car.
 */
export const REFERENCE_FARES = Object.freeze({ cruise: 23.8, paid: 2, limitTicks: 60 * 360, every: 30, textEvery: 120, drawnEvery: 480, bare: { every: 40, samples: 12, limitTicks: 60 * 90 } });
/** The events a shift's replay is held to: the fares, the cab's door, what the device keeps, a blow, a put-back and the fare run's cues. */
export const FARE_EVENT_TYPES = Object.freeze(['fare', 'door', 'store', 'hit', 'recover', 'run']);

/**
 * The reference shift through the bridge as the app drives it: the shift's numbers at the start
 * (startShift), the frames every REFERENCE_FARES.every ticks, the fare events, the dashboard's
 * words and the stop's mark every `textEvery` ticks (every `drawnEvery` with where the game's own
 * markers.js puts each piece of it: game-markers.mjs drawn), what the device was told to keep, and
 * the next shift started from it (its wallet and first frame). The game's fare run beside it: its
 * words (fareRunText) at each sample of the dashboard's, and at the end its card as the app's end of
 * the drive ends it (endFareRun) with the events that come with it. And `bare`: a shift on empty
 * pavements, whose pickups markers.js marks with its stand-in rider.
 */
export function exportFaresReference() {
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'), { traffic: true });
  const count = bridge.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  const info = JSON.parse(bridge.startShift(''));
  const T = REFERENCE_FARES, call = [MODES.assist, T.cruise, 0, 0, 0, 0];
  const start = bridge.frame();
  const frames = [], events = [], texts = [], runTexts = [], marks = [], kept = {};
  // (the game's own markers.js beside it, shown the same fare: where it puts each piece of the
  // mark, for the Swift poses; with the crowd, main.js gives it no stand-in rider)
  const game = gameMarkers(bridge.core.ground, false);
  const drawn = (b, g, f) => { g.show(b.core.shift.fare, b.core.shift.target(), f[0] * DT, b.core.car); return g.drawn(); };
  let tick = 0, paid = 0;
  for (; tick < T.limitTicks && paid < T.paid; tick++) {
    const f = bridge.tick(...call);
    for (const e of JSON.parse(bridge.events())) {
      if (!FARE_EVENT_TYPES.includes(e.type)) continue;
      events.push({ tick, ...e });
      if (e.type === 'store') kept[e.key] = e.text;
      if (e.type === 'fare' && e.phase === 'paid') paid++;
    }
    if (tick % T.every === 0) frames.push(f);
    if (tick % T.textEvery === 0) {
      texts.push({ tick, text: JSON.parse(bridge.fareText()) });
      runTexts.push({ tick, text: JSON.parse(bridge.fareRunText()) });
      const m = bridge.fareMarks();
      if (m.length) marks.push({ tick, marks: m, ...(tick % T.drawnEvery === 0 ? { drawn: drawn(bridge, game, f) } : {}) });
    }
  }
  if (paid < T.paid) throw new Error(`the reference shift paid ${paid} rides in ${tick} ticks`);
  const final = bridge.frame(), finalText = JSON.parse(bridge.fareText()), finalRun = JSON.parse(bridge.fareRunText());
  // (the app's end of the drive ends the fare run still on: its card, and the record kept)
  const card = JSON.parse(bridge.endFareRun()), ended = JSON.parse(bridge.events());
  for (const e of ended) if (e.type === 'store') kept[e.key] = e.text;
  const again = JSON.parse(bridge.startShift(JSON.stringify(kept)));
  // On empty pavements markers.js shows its stand-in rider at the pickup (main.js: no crowd).
  const bare = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'), { traffic: true });
  bare.startShift('');
  const bareGame = gameMarkers(bare.core.ground, true), bareMarks = [];
  for (let t = 0; t < T.bare.limitTicks && bareMarks.length < T.bare.samples; t++) {
    const f = bare.tick(...call);
    bare.events();
    if (t % T.bare.every) continue;
    const m = bare.fareMarks();
    if (m.length && m[MARK_STOP.indexOf('rider')] === 1) bareMarks.push({ tick: t, marks: m, drawn: drawn(bare, bareGame, f) });
  }
  if (bareMarks.length < T.bare.samples) throw new Error(`the stand-in rider was marked on ${bareMarks.length} samples`);
  return { fields: FRAME_FIELDS, every: T.every, textEvery: T.textEvery, ticks: tick, call, people: count, info, start, frames, events, texts, runTexts, marks, final, finalText, finalRun,
    end: { card, events: ended }, kept,
    again: { wallet: again.wallet, frame: bridge.frame() }, bare: bareMarks };
}

/**
 * What the app's animal shapes are held to (the kit's Animals.swift, AnimalTests): the trot's key
 * weights the game's view gives a dog at a phase and weight (core/animals.mjs dogWeights, the
 * view's lines), and for every `every`-th corner of each shape as the view's flatten merges it
 * (tools/game-animals.mjs), its part and place among the scene's welded corners (animals.fcm) and
 * where three's morphing puts it at each pose: the standing shape plus each key's offset at its weight.
 */
export const REFERENCE_ANIMALS = Object.freeze({
  poses: Object.freeze([[0, 1], [0.0625, 1], [0.3, 0.7], [0.5, 0], [0.71, 0.5], [0.9375, 0.5], [0.99, 0.2]]),
  every: 487,
});
export async function exportAnimalsReference() {
  const game = await gameAnimals();
  // (the scene's animals as export-scene.mjs writes them: the file is not committed, so made here)
  const { exportAnimals } = await import('./export-scene.mjs');
  const exported = await exportAnimals(), scene = { animals: exported.view };
  const file = readFCMesh(exported.file);
  const weights = REFERENCE_ANIMALS.poses.map(([phase, weight]) => ({ phase, weight, weights: dogWeights(phase, weight) }));
  const shapes = {};
  for (const kind of ['dog', 'pigeon']) {
    const g = game[kind].geometry, pos = g.attributes.position, keys = g.morphAttributes.position ?? [], tint = g.attributes.tint;
    const stand = file.header.nodes.find((n) => n.name === scene.animals[kind].stand).parts.map((p) => file.part(p));
    const poses = kind === 'dog' ? weights.map((w) => w.weights) : [[0], [1]];
    const seen = stand.map(() => 0), corners = [];
    for (let i = 0; i < pos.count; i++) {
      const part = tint ? (tint.getX(i) > 0.5 ? 0 : 1) : 0, vertex = stand[part].indices[seen[part]++];
      if (i % REFERENCE_ANIMALS.every) continue;
      corners.push({ corner: i, part, vertex,
        positions: poses.map((w) => [pos.getX(i), pos.getY(i), pos.getZ(i)].map((p, k) => p + keys.reduce((sum, key, j) => sum + w[j] * key.array[i * 3 + k], 0))) });
    }
    shapes[kind] = { stand: scene.animals[kind].stand, keys: scene.animals[kind].keys, poses, corners };
  }
  return { source: 'waterfront/promenade/view.js', row: ANIMAL_ROW, keys: DOG_VIEW.keys, strideM: DOG_VIEW.strideM, weights, shapes };
}

/** The bay's boats on a drive that stands still: their rows after these calls of the drive. */
export const REFERENCE_BOATS = Object.freeze({ calls: [1, 600, 3600] });

/**
 * The bay's boats as the bridge gives them after REFERENCE_BOATS.calls raw calls with the pedals
 * up, and, for each row, the game's own model matrix for that boat (bay-water/boats.js update at
 * the same time and eye: its instance's matrix; ferries/index.js update: the float's catamaran's),
 * column by column, as three.js composes them.
 */
export async function exportBoatsReference() {
  const T = await import('three');
  const { createBoats } = await import('../../waterfront/bay-water/boats.js');
  const { createFerries } = await import('../../waterfront/ferries/index.js');
  const { LANES } = await import('../../waterfront/bay-water/lanes.mjs');
  const view = createBoats(), scene = new T.Scene(), ferries = createFerries(scene), [downtown] = scene.children;
  const slot = LANES.map((lane, i) => LANES.slice(0, i).filter((l) => l.kind === lane.kind).length);
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const m = new T.Matrix4();
  const calls = [];
  let call = 0;
  for (const at of REFERENCE_BOATS.calls) {
    let eye = null, car = null;
    while (call < at) {
      // (the drive poses the boats at the top of each call, for the cab where the call finds it)
      car = { ...bridge.core.car };
      eye = { x: car.x, y: car.y + BOATS_EYE_M, z: car.z };
      bridge.tick(MODES.raw, 0, 0, 0, 0, 0);
      call++;
    }
    const rows = Array.from(bridge.boatPoses()), t = call * DT;
    view.update(t, 0, eye);
    ferries.update(car, t);
    scene.updateMatrixWorld(true);
    const matrices = [];
    for (let i = 0; i < rows.length; i += BOAT_ROW.length) {
      const lane = rows[i + 1];
      if (lane === DOCKED_LANE) matrices.push([...downtown.matrixWorld.elements]);
      else { view.meshes[LANES[lane].kind].getMatrixAt(slot[lane], m); matrices.push([...m.elements]); }
    }
    calls.push({ call, t, eye, rows, matrices });
  }
  return { source: 'waterfront/bay-water/boats.js, waterfront/ferries/index.js', row: BOAT_ROW, eyeM: BOATS_EYE_M, docked: DOCKED_LANE, calls };
}

/** The calls after which the air taxis are recorded (the lead Bay aircraft is near at the first). */
export const REFERENCE_AIR_TAXIS = Object.freeze({ calls: [1, 600, 3600] });

/**
 * The air taxis as the bridge gives them after REFERENCE_AIR_TAXIS.calls raw calls with the pedals
 * up, with the matrix the game's own view (air-taxis/index.js, the full fleet, built in Node) gave
 * each in the batch that draws it (its body by detail and livery), and the propeller picture's
 * turn: the kit's AirTaxiTests read the rows and compose them against these.
 */
export async function exportAirTaxisReference() {
  const T = await import('three');
  const { createAirTaxis } = await import('../../waterfront/air-taxis/index.js');
  const { AIR_TAXI_BATCHES } = await import('./game-air-taxis.mjs');
  const scene = new T.Scene(), update = createAirTaxis(scene, false);
  const batches = Object.fromEntries(scene.children[0].children.map((mesh, i) => [AIR_TAXI_BATCHES[i], mesh]));
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const W = AIR_TAXI_ROW.length, m = new T.Matrix4();
  const calls = [];
  let call = 0;
  for (const at of REFERENCE_AIR_TAXIS.calls) {
    let eye = null;
    while (call < at) {
      // (the drive poses them at the top of each call, for the cab where the call finds it)
      const car = bridge.core.car;
      eye = { x: car.x, y: car.y + BOATS_EYE_M, z: car.z };
      bridge.tick(MODES.raw, 0, 0, 0, 0, 0);
      call++;
    }
    const rows = Array.from(bridge.airTaxiPoses()), t = call * DT;
    update(t, { position: new T.Vector3(eye.x, eye.y, eye.z) });
    const taken = {}, matrices = [];
    for (let i = 0; i < rows.length; i += W) {
      const name = `${rows[i + 8] ? 'near' : 'far'}-${rows[i + 9]}`;
      batches[name].getMatrixAt(taken[name] = (taken[name] ?? -1) + 1, m);
      matrices.push([...m.elements]);
    }
    calls.push({ call, t, eye, rows, matrices, spin: batches.props.material.map.rotation });
  }
  return { source: 'waterfront/air-taxis/index.js, waterfront/air-taxis/model.js', row: AIR_TAXI_ROW, eyeM: BOATS_EYE_M, calls };
}

/** The assisted drive the public art's levels are recorded along: at this pace, every `every`th call, to `calls`. */
export const REFERENCE_PUBLIC_ART = Object.freeze({ cruise: 13, every: 60, calls: 3600 });

/**
 * The public art's levels as the bridge gives them along REFERENCE_PUBLIC_ART's assisted drive
 * from the start, with the levels the game's own art (index.js and loop-gallery.js, made on the
 * whole city as main.js makes it) chose for the cab where each call found it, and where the game
 * places each piece (its group's matrix, three's elements): the kit's PublicArtTests read the
 * levels, replay them under JavaScriptCore and place the scene's pieces against these.
 */
export async function exportPublicArtReference() {
  const { loadWorld } = await import('../../waterfront/world.mjs');
  const { gamePublicArt } = await import('./game-public-art.mjs');
  const read = (file) => readFileSync(new URL(`../../public/tiles/sf/${file}`, import.meta.url));
  const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const { art } = await gamePublicArt(loaded);
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const ids = bridge.core.publicArt.ids;
  const gameLevels = () => {
    const info = art.info(), lods = new Map([...info.installations, ...info.loop.installations].map((i) => [i.id, i.lod]));
    return ids.map((id) => ART_LEVELS.indexOf(lods.get(id)));
  };
  const { cruise, every, calls: last } = REFERENCE_PUBLIC_ART;
  const calls = [];
  for (let call = 1; call <= last; call++) {
    // (the core picks them at the top of each call, for the cab where the call finds it)
    const car = bridge.core.car, eye = [car.x, car.z];
    art.update({ x: car.x, y: car.y, z: car.z }, 0);
    bridge.tick(MODES.assist, cruise, 0, 0, 0, 0);
    if (call === 1 || call % every === 0) calls.push({ call, eye, levels: Array.from(bridge.publicArtLevels()), game: gameLevels() });
  }
  // (where the game places each piece: index.js's groups, the gallery's mesh once its update made it)
  const loopRoot = art.group.children.find((o) => o.name === 'city public art');
  const places = ids.map((id) => {
    let node = art.group.children.find((o) => o.name === 'public-art:' + id);
    if (!node) {
      const work = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8')).publicArt.loop.find((w) => w.id === id);
      art.update({ x: work.x, z: work.z }, 0);
      node = loopRoot.children.find((o) => o.name === 'public-art:' + id);
    }
    node.updateWorldMatrix(true, false);
    return { id, matrix: [...node.matrixWorld.elements] };
  });
  return { source: 'waterfront/public-art/index.js, waterfront/public-art/loop-gallery.js', ids, levels: ART_LEVELS, cruise, calls, places };
}

/**
 * The first body the game seats as a fare's rider (game-occupants.mjs riderFrames), on its first
 * seated frame and after each of RIDER_LOOK_STEPS: the seconds since it sat, its look, its head's
 * turn in its parent's frame (x, y, z, w) and where three of its drawn vertices are in the cab's
 * frame (`picks`: [part, vertex] of the body's skin, rider-<body>.skin): the front of the face, one
 * the head and the neck share, and one the head does not move.
 */
export async function exportRiderLookReference() {
  const { riderFrames, seatedRig, riderLook, lookAt, RIDER_FILES } = await import('./game-occupants.mjs');
  const { cabCabin } = await import('./cab-model.mjs');
  const look = riderLook();
  const frames = await riderFrames(cabCabin());
  try {
    const file = RIDER_FILES[0];
    const { rider } = await frames.seat(file);
    const rig = seatedRig(rider, look, 0), head = rig.look.joint, neck = rig.joints[head].parent;
    const first = frames.skins();
    const weight = (part, v, j) => [0, 1, 2, 3].reduce((w, k) => w + (part.joints[v * 4 + k] === j ? part.weights[v * 4 + k] : 0), 0);
    const all = rig.parts.flatMap((part, p) => Array.from({ length: part.positions.length / 3 }, (_, v) => [p, v]));
    // (the front of the face, furthest forward of the turn's axis: the cab's -z)
    const face = all.filter(([p, v]) => weight(rig.parts[p], v, head) > 0.99).reduce((a, b) => (first[b[0]].positions[b[1] * 3 + 2] < first[a[0]].positions[a[1] * 3 + 2] ? b : a));
    const shared = all.find(([p, v]) => weight(rig.parts[p], v, head) > 0.3 && weight(rig.parts[p], v, neck) > 0.3);
    const still = all.find(([p, v]) => rig.parts[p].joints.slice(v * 4, v * 4 + 4).every((j, k) => !rig.parts[p].weights[v * 4 + k] || !descends(rig.joints, j, head)));
    if (shared === undefined || still === undefined) throw Error('no vertex the head and the neck share, or none the head leaves');
    const picks = [face, shared, still];
    const out = [];
    let t = 0;
    const record = () => {
      const skins = frames.skins();
      out.push({ t: +t.toFixed(9), look: +lookAt(look, t).toFixed(12), head: frames.head().quaternion.toArray().map((v) => +v.toFixed(12)),
        vertices: picks.map(([p, v]) => Array.from(skins[p].positions.slice(v * 3, v * 3 + 3), (x) => +x.toFixed(9))) });
    };
    record();
    for (const dt of RIDER_LOOK_STEPS) { frames.step(dt); t += dt; record(); }
    return { source: 'waterfront/occupants/seat-pose.mjs pose', body: 'public/' + file, joint: rig.joints[head].name, picks, frames: out };
  } finally {
    frames.dispose();
  }
}
/** Is joint `j` joint `of` or below it? */
function descends(joints, j, of) {
  for (let k = j; k >= 0; k = joints[k].parent) if (k === of) return true;
  return false;
}

/**
 * A person near the cab knocked over (REFERENCE_NEAR_FALLS), through the bridge as the app drives
 * it beside the same drive with the game's own bodies: each tick the bridge's near bodies and falls
 * are the game bodies' (the stand-ins choose as they do); at each sample, the knocked person's row
 * and fall (nearPoses, nearFalls) and their body as the game's own tumble-body.js poses it after its
 * clips (view.js: `fallers.get(rigId).pose(root,w)`): the places in the world of NEAR_FALL_BONES (16
 * numbers each, column-major) and three skinned vertices (moved wholly by the head, a foot, a hand).
 */
async function exportNearFallsReference({ near, record, skins, picksOf, rowsOf }) {
  const { gameNearMaker, posedBones } = await import('./game-near-bodies.mjs');
  const { knockOver } = await import('../../waterfront/promenade/tumble.mjs');
  const { createTumbleBody } = await import('../../waterfront/promenade/tumble-body.js');
  const { NEAR_FALL } = await import('../core/near-falls.mjs');
  const { Vector3 } = await import('three');
  const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), people = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
  const bridge = createBridge(slice, { traffic: true }), real = createDriveCore(slice, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  bridge.populate(people); real.populate(people);
  bridge.nearPeople(JSON.stringify(record));
  const T = REFERENCE_NEAR_FALLS, round = (v) => +v.toFixed(10), at = new Vector3(), width = NEAR_FALL.head.length + NEAR_FALL.joints * 3;
  const samples = [], phases = new Set();
  let id = null;
  for (let tick = 0; tick < T.at + T.ticks; tick++) {
    bridge.tick(MODES.assist, REFERENCE_PEOPLE.cruise, 0, 0, 0, 0); bridge.events();
    real.stepAssist({ cruise: REFERENCE_PEOPLE.cruise, gas: 0, brake: 0, lane: 0, boost: 0 }); real.takeEvents();
    const mine = Array.from(bridge.nearPoses()), theirs = Array.from(real.nearPacked());
    if (mine.length !== theirs.length || mine.some((n, i) => Math.abs(n - theirs[i]) > 1e-7)) throw new Error(`tick ${tick}: the stand-ins' near bodies are not the game's`);
    const fallen = Array.from(real.nearFallsPacked());
    if (Array.from(bridge.nearFalls()).join() !== fallen.join()) throw new Error(`tick ${tick}: the bundle's falls are not the game bodies' core's`);
    if (tick === T.at) {
      // (the near body nearest the cab, thrown by a cab coming up behind them)
      const car = real.frame();
      // (of those the crowd's tumble takes: crowd.mjs stepPerson leaves out one walking a dog)
      const nearest = rowsOf(theirs).map((row) => real.crowd.people.find((w) => w.id === row[0])).filter((w) => w && !w.fall && !w.dog && !real.crowd.taken?.(w.id))
        .sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z))[0];
      if (!nearest) throw new Error('no near body to knock over on the reference cruise');
      id = nearest.id;
      for (const crowd of [bridge.core.crowd, real.crowd]) {
        const w = crowd.people.find((p) => p.id === id);
        knockOver(w, { x: w.x - Math.sin(w.heading) * 2.4, z: w.z + Math.cos(w.heading) * 2.4, heading: w.heading, speed: T.speed }, w.y ?? crowd.surface(w.x, w.z, w.base ?? 0));
      }
      continue;
    }
    if (id === null) continue;
    const w = real.crowd.people.find((p) => p.id === id);
    if (!w.fall) break;
    const row = rowsOf(theirs).find((r) => r[0] === id);
    const first = !phases.has(w.fall.phase);
    if (!row || !w.fall.points || !(first || (tick - T.at) % T.every === 0)) continue;
    phases.add(w.fall.phase);
    const k = fallen.findIndex((n, i) => i % width === 0 && n === id), fall = fallen.slice(k, k + width);
    if (k < 0) throw new Error(`tick ${tick}: no fall handed over for the knocked person`);
    // (the game's own pose on the game's own body, after its clips; put back for the next tick's mixer, as view.js restores it)
    const body = real.nearBodies.bodyOf(id), tumble = createTumbleBody(), skin = skins[row[1]];
    if (!tumble.pose(body.root, w)) throw new Error('the game\'s body has not the bones the tumble turns');
    body.root.updateMatrixWorld(true);
    const bones = posedBones(body.root), meshes = [];
    body.root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
    samples.push({
      tick, phase: w.fall.phase, row, fall,
      places: NEAR_FALL_BONES.flatMap((name) => bones.find((b) => b.name === name).matrixWorld.elements.map(round)),
      picks: picksOf(skin).map(([p, v]) => [p, v, ...meshes[p].getVertexPosition(v, at).applyMatrix4(meshes[p].matrixWorld).toArray().map(round)]),
    });
    tumble.restore();
  }
  for (const phase of ['air', 'lie', 'up']) if (!phases.has(phase)) throw new Error(`the reference's fall never reached ${phase}`);
  return { source: 'waterfront/promenade/tumble.mjs, waterfront/promenade/tumble-body.js, waterfront/skateboard/body.js, waterfront/promenade/view.js', head: NEAR_FALL.head, joints: NEAR_FALL.joints,
    knocked: id, at: T.at, speed: T.speed, bones: NEAR_FALL_BONES, samples };
}

/**
 * People near the cab raising their arms (REFERENCE_NEAR_GESTURES), through the bridge as the app
 * drives it beside the same drive with the game's own bodies: each tick the bridge's gestures
 * (nearGestures) are the game bodies' core's, the same people knocked over in both; at each sample
 * one gesturing person's row (nearPoses), their gesture (NEAR_GESTURE) and, as the game's own
 * gestures.mjs left their body in the core's step (view.js lays it over after the glance), where
 * GESTURE_REFERENCE_BONES are in the world and the phone of one filming (16 numbers, column-major;
 * null for none).
 */
async function exportNearGesturesReference({ near, record, rowsOf }) {
  const { gameNearMaker, posedBones } = await import('./game-near-bodies.mjs');
  const { knockOver } = await import('../../waterfront/promenade/tumble.mjs');
  const { NEAR_GESTURE, GESTURE_KINDS } = await import('../core/near-bodies.mjs');
  const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), people = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
  const bridge = createBridge(slice, { traffic: true }), real = createDriveCore(slice, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  bridge.populate(people); real.populate(people);
  bridge.nearPeople(JSON.stringify(record));
  const R = REFERENCE_NEAR_GESTURES, round = (v) => +v.toFixed(10), samples = [], kinds = new Set();
  // (a cab coming up behind them at 6 m/s: crowd.mjs meetPlayer's car at the moment it reaches them)
  const knock = (core, id) => {
    const w = core.crowd.people.find((p) => p.id === id);
    knockOver(w, { x: w.x - Math.sin(w.heading) * 2.4, z: w.z + Math.cos(w.heading) * 2.4, heading: w.heading, speed: 6 }, w.y ?? core.crowd.surface(w.x, w.z, w.base ?? 0));
  };
  let knocked = 0, phones = 0;
  for (let tick = 0; tick < R.until && samples.length < R.most; tick++) {
    const cruise = tick < R.stop ? R.cruise : 0;
    bridge.tick(MODES.assist, cruise, 0, 0, 0, 0); bridge.events();
    real.stepAssist({ cruise, gas: 0, brake: 0, lane: 0, boost: 0 }); real.takeEvents();
    const k = (tick - R.knockFrom) / R.every;
    if (Number.isInteger(k) && k >= 0 && k < R.knocks) {
      // (the near body nearest the cab of those the crowd's tumble takes: crowd.mjs stepPerson leaves out one walking a dog)
      const car = real.frame(), w = rowsOf(Array.from(real.nearPacked())).map((row) => real.crowd.people.find((p) => p.id === row[0]))
        .filter((p) => p && !p.fall && !p.jog && !p.dog && !real.crowd.taken?.(p.id))
        .sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z))[0];
      if (w) { knock(real, w.id); knock(bridge.core, w.id); knocked++; }
    }
    const gestures = Array.from(real.nearGesturesPacked());
    if (Array.from(bridge.nearGestures()).join() !== gestures.join()) throw new Error(`tick ${tick}: the bundle's gestures are not the game bodies' core's`);
    if (tick % R.sample !== 0 || !gestures.length) continue;
    const count = gestures.length / NEAR_GESTURE.length, at = (samples.length % count) * NEAR_GESTURE.length;
    const gesture = gestures.slice(at, at + NEAR_GESTURE.length), id = gesture[0];
    const root = real.nearBodies.bodyOf(id).root;
    root.updateMatrixWorld(true);
    const bones = posedBones(root), phone = real.nearBodies.phoneOf(id);
    const row = rowsOf(Array.from(real.nearPacked())).find((r) => r[0] === id);
    samples.push({
      tick, row: Array.from(row), gesture,
      bones: GESTURE_REFERENCE_BONES.map((name) => { const e = bones.find((b) => b.name === name).matrixWorld.elements; return [e[12], e[13], e[14]].map(round); }),
      phone: phone ? phone.map(round) : null,
    });
    kinds.add(GESTURE_KINDS[gesture[1]]);
    if (phone) phones++;
  }
  if (knocked < R.knocks) throw new Error('the reference stop no longer knocks anybody over');
  for (const kind of ['cheer', 'film']) if (!kinds.has(kind)) throw new Error(`the reference drive no longer has anybody ${kind === 'film' ? 'filming' : 'cheering'}`);
  if (!['fist', 'hands', 'laugh'].some((kind) => kinds.has(kind)) || !phones) throw new Error('the reference drive no longer has a knocked person\'s gesture once up, or a phone');
  return { source: 'waterfront/promenade/gestures.mjs, waterfront/promenade/thrills.mjs, waterfront/promenade/tumble.mjs, waterfront/promenade/view.js', kinds: GESTURE_KINDS, gesture: NEAR_GESTURE,
    cruise: R.cruise, bones: GESTURE_REFERENCE_BONES, samples };
}

/**
 * People near the cab carrying a canvas tote (REFERENCE_NEAR_TOTES), through the bridge as the app
 * drives it beside the same drive with the game's own bodies: each tick the bridge's carriers
 * (nearTotes) are the game bodies' core's; at each sample a carrier's row (nearPoses) and their bag
 * as the game's own market-bags.js hangs it on their body (view.js: `if(w.tote)bags.add(w,
 * humans.rootOf(rigId));`): the bag's matrix (16 numbers, column-major: three.js keeps its
 * instances in float32), its colour (linear) and where the hand's grip bone is in the world.
 */
async function exportNearTotesReference({ near, record, rowsOf }) {
  const { gameNearMaker } = await import('./game-near-bodies.mjs');
  const { createMarketBags } = await import('../../waterfront/promenade/market-bags.js');
  const { TOTE_COLOURS } = await import('./near-pose.mjs');
  const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), people = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
  const bridge = createBridge(slice, { traffic: true }), real = createDriveCore(slice, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  bridge.populate(people); real.populate(people);
  bridge.nearPeople(JSON.stringify(record));
  const R = REFERENCE_NEAR_TOTES, round = (v) => +v.toFixed(10), samples = [], sides = new Set();
  const group = new T.Group(), bags = createMarketBags(group, 64), mesh = group.children[0], colour = new T.Color(), hand = new T.Vector3();
  for (let tick = 0; tick < R.until && samples.length < R.most; tick++) {
    bridge.tick(MODES.assist, REFERENCE_PEOPLE.cruise, 0, 0, 0, 0); bridge.events();
    real.stepAssist({ cruise: REFERENCE_PEOPLE.cruise, gas: 0, brake: 0, lane: 0, boost: 0 }); real.takeEvents();
    const totes = Array.from(real.nearTotesPacked());
    if (Array.from(bridge.nearTotes()).join() !== totes.join()) throw new Error(`tick ${tick}: the bundle's carriers are not the game bodies' core's`);
    if (tick % R.every !== 0 || !totes.length) continue;
    // (the game's own bags on the game's own bodies, after the glance, as view.js hangs them)
    bags.begin();
    for (const id of totes) bags.add(real.crowd.people.find((p) => p.id === id), real.nearBodies.bodyOf(id).root);
    bags.end();
    const k = samples.length % totes.length, id = totes[k], root = real.nearBodies.bodyOf(id).root, side = id % 2 ? 'L' : 'R';
    const grip = root.getObjectByName(`Bip01_${side}_Finger21`) ?? root.getObjectByName(`Bip01_${side}_Finger2`);
    grip.getWorldPosition(hand);
    mesh.getColorAt(k, colour);
    const row = rowsOf(Array.from(real.nearPacked())).find((r) => r[0] === id);
    samples.push({ tick, row, matrix: Array.from(mesh.instanceMatrix.array.subarray(k * 16, k * 16 + 16)), colour: [colour.r, colour.g, colour.b].map(round), hand: hand.toArray().map(round) });
    sides.add(side);
  }
  if (samples.length < R.most || sides.size < 2) throw new Error('the reference cruise no longer passes enough carriers, with a bag in each hand');
  return { source: 'waterfront/promenade/market-bags.js, waterfront/promenade/view.js', colours: TOTE_COLOURS, every: R.every, samples };
}

/**
 * The people nearest the cab as the game's skinned bodies (core/near-bodies.mjs), on the people's
 * cruise (REFERENCE_PEOPLE.cruise) for REFERENCE_NEAR.ticks through the bridge as the app drives
 * it, given the scene's record (nearCore): `rows`, the near bodies the app is told (nearPoses)
 * every REFERENCE_NEAR.every ticks. And beside it the same drive with the game's own bodies
 * (tools/game-near-bodies.mjs: the real bones and clips, which make the same choices): at each of
 * REFERENCE_NEAR.poseAt, every near body as three.js left it: the lift HumanFeet gave it, the
 * position, turn and scale of NEAR_REFERENCE_BONES in their parents' frames (the head with the
 * glance glances.mjs gave it), and where three of its vertices are in the world (`picks`: [part,
 * vertex] of the body's skin, rider-<body>.skin or runner-<id>.skin, the first moved wholly by
 * Bip01_Head, Bip01_L_Foot and Bip01_R_Hand).
 */
export async function exportNearBodiesReference() {
  const { gameNearBodies, nearCore, gameNearMaker, posedBones } = await import('./game-near-bodies.mjs');
  const { readSkin } = await import('./fcskin.mjs');
  const { NEAR_ROW, NEAR_PLAY } = await import('../core/near-bodies.mjs');
  const { Vector3 } = await import('three');
  const near = await gameNearBodies();
  const record = nearCore(near);
  const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), people = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
  const bridge = createBridge(slice, { traffic: true }), real = createDriveCore(slice, { traffic: true, nearBodies: record, nearGame: gameNearMaker(near) });
  bridge.populate(people); real.populate(people);
  const bodies = bridge.nearPeople(JSON.stringify(record));
  const T = REFERENCE_NEAR, call = [MODES.assist, REFERENCE_PEOPLE.cruise, 0, 0, 0, 0];
  // (the scene's skins, the riders' then the runners', then the green's visitors', in the near clips' order)
  const sceneDir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
  const listed = JSON.parse(readFileSync(new URL('scene.json', sceneDir), 'utf8')).nearBodies.bodies;
  const files = [...record.bodies, ...record.runners, ...(record.visitors ?? [])].map((b) => b.file);
  if (listed.length !== files.length || listed.some((b, i) => !b.source.endsWith(files[i]))) throw new Error('the scene\'s near bodies are not the record\'s: run node visionos/tools/export-scene.mjs');
  const skins = listed.map((b) => readSkin(readFileSync(new URL(b.skin, sceneDir))));
  const weight = (part, v, j) => [0, 1, 2, 3].reduce((w, k) => w + (part.joints[v * 4 + k] === j ? part.weights[v * 4 + k] : 0), 0);
  const picksOf = (skin) => ['Bip01_Head', 'Bip01_L_Foot', 'Bip01_R_Hand'].map((name) => {
    const j = skin.header.joints.findIndex((joint) => joint.name === name);
    for (const [p, part] of skin.parts.entries()) for (let v = 0; v < part.positions.length / 3; v++) if (weight(part, v, j) > 0.99) return [p, v];
    throw new Error(`no vertex moved wholly by ${name}`);
  });
  const rows = [], poses = [], at = new Vector3(), round = (v) => +v.toFixed(12);
  for (let tick = 0; tick < T.ticks; tick++) {
    bridge.tick(...call); bridge.events();
    real.stepAssist({ cruise: REFERENCE_PEOPLE.cruise, gas: 0, brake: 0, lane: 0, boost: 0 }); real.takeEvents();
    const mine = Array.from(bridge.nearPoses()), theirs = Array.from(real.nearPacked());
    // (the stand-ins choose as the game's bodies do: the same rows, the glance read off other bones aside)
    const glance = NEAR_ROW.indexOf('glance');
    for (let i = 0; i < mine.length;) {
      const n = mine[i + NEAR_ROW.length - 1];
      for (let c = 0; c < NEAR_ROW.length + n * NEAR_PLAY.length; c++) {
        if (c === glance ? Math.abs(mine[i + c] - theirs[i + c]) > 1e-7 : mine[i + c] !== theirs[i + c]) throw new Error(`tick ${tick}: the stand-ins' near bodies are not the game's`);
      }
      i += NEAR_ROW.length + n * NEAR_PLAY.length;
    }
    if (mine.length !== theirs.length) throw new Error(`tick ${tick}: the stand-ins' near bodies are not the game's`);
    if (tick < T.until ? tick % T.every === 0 : T.poseAt.includes(tick)) rows.push({ tick, rows: mine });
    if (!T.poseAt.includes(tick)) continue;
    for (let i = 0; i < theirs.length;) {
      const n = theirs[i + NEAR_ROW.length - 1], row = theirs.slice(i, i + NEAR_ROW.length + n * NEAR_PLAY.length);
      i += row.length;
      const [id, b] = row, body = real.nearBodies.bodyOf(id), skin = skins[b];
      body.root.updateMatrixWorld(true);
      const meshes = [];
      body.root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
      const bones = posedBones(body.root);
      if (meshes.length !== skin.parts.length || meshes.some((m, p) => m.geometry.getAttribute('position').count * 3 !== skin.parts[p].positions.length)) throw new Error(`${files[b]}: the game's body is not the skin`);
      if (bones.map((x) => x.name).join() !== skin.header.joints.map((j) => j.name).join()) throw new Error(`${files[b]}: the game's bones are not the skin's joints`);
      const picks = picksOf(skin);
      poses.push({
        tick, row,
        lift: round(body.content.position.y),
        bones: Object.fromEntries(NEAR_REFERENCE_BONES.map((name) => { const x = bones.find((y) => y.name === name); return [name, [...x.position.toArray(), ...x.quaternion.toArray(), ...x.scale.toArray()].map(round)]; })),
        picks: picks.map(([p, v]) => [p, v, ...meshes[p].getVertexPosition(v, at).applyMatrix4(meshes[p].matrixWorld).toArray().map(round)]),
      });
    }
  }
  // (and joggers among them, in the view's runner bodies: a jogger's body is past the riders')
  if (!poses.some((p) => p.row[1] >= record.bodies.length)) throw new Error('no jogger in a runner body among the posed: the reference cruise no longer passes one');
  const rowsOf = (packed) => {
    const out = [];
    for (let i = 0; i < packed.length;) { const n = packed[i + NEAR_ROW.length - 1]; out.push(packed.slice(i, i + NEAR_ROW.length + n * NEAR_PLAY.length)); i += NEAR_ROW.length + n * NEAR_PLAY.length; }
    return out;
  };
  const falls = await exportNearFallsReference({ near, record, skins, picksOf, rowsOf });
  const totes = await exportNearTotesReference({ near, record, rowsOf });
  const gestures = await exportNearGesturesReference({ near, record, rowsOf });
  return { source: 'waterfront/promenade/view.js, src/render/player-body.ts, src/render/human-feet.ts, waterfront/promenade/glances.mjs, waterfront/promenade/runners/index.js', row: NEAR_ROW, play: NEAR_PLAY,
    bodies, runnersFrom: record.bodies.length, call, ticks: T.ticks, every: T.every, until: T.until, rows, poses, boneNames: NEAR_REFERENCE_BONES, falls, totes, gestures };
}

export const BOARDING_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-boarding.json', import.meta.url);
/**
 * Every `every`-th tick the rider is posed is kept whole, and each of the first `blendTicks` (getting
 * in blending out of the walker); every `picksEvery`-th also with the game's drawn vertices.
 */
export const REFERENCE_BOARDING = Object.freeze({ every: 12, picksEvery: 36, blendTicks: 6, limitTicks: 60 * 240 });

/**
 * The fare's rider getting into and out of the cab (core/boarding.mjs) on the reference shift
 * (REFERENCE_FARES' call) through the bridge as the app drives it, given the scene's record
 * (tools/game-boarding.mjs gameBoarding), from the start to the first rider out: `heads`, each
 * tick the rider is posed as [tick, body, mode, t]; `rows`, the whole pose (boardingPose) every
 * REFERENCE_BOARDING.every of those ticks. And beside it the game's own boarding on the game's own
 * body, the cab placed where the tick left it: every `picksEvery` of those ticks, where three of the
 * body's drawn vertices are in the cab body's frame (`picks`: [part, vertex, x, y, z] of the rider's
 * skin, rider-<body>.skin, the first moved wholly by Bip01_Head, Bip01_L_Foot and Bip01_R_Hand).
 *
 * The rider's walker is handed over as the app hands it (boardingWalker, boardingWalkerPose: the
 * near body posed by tools/near-pose.mjs, the spec the Swift follows, on each tick the core asks);
 * `handoff` is the last one before getting in ({tick, id, body, row: the passenger's near row that
 * tick, walker: the numbers handed over}), which getting in starts from: the app's replay hands it
 * over after that tick.
 */
export async function exportBoardingReference() {
  const { gameBoarding, gameBoardingRun } = await import('./game-boarding.mjs');
  const { readSkin } = await import('./fcskin.mjs');
  const { BOARDING_ROW, BOARDING_JOINT, BOARDING_MODES, BOARDING_WALKER } = await import('../core/boarding.mjs');
  const { gameNearBodies, nearCore, readNearClips, NEAR_CLIPS_FILE } = await import('./game-near-bodies.mjs');
  const { nearPoser, shoesOf, nearPose, nearWalker } = await import('./near-pose.mjs');
  const { NEAR_ROW, NEAR_PLAY } = await import('../core/near-bodies.mjs');
  const { riderFileFor, RIDER_FILES } = await import('../../waterfront/occupants/index.js');
  const { placeVehicle } = await import('../../waterfront/vehicle-ground.mjs');
  const { crossingBlend } = await import('../../waterfront/soma-streets/crossing.mjs');
  const { Matrix4, Vector3 } = await import('three');
  const record = await gameBoarding();
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'), { traffic: true });
  bridge.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  bridge.startShift('');
  const bodies = bridge.boarding(JSON.stringify(record));
  // (the near bodies, for the walker the app hands over: posed as the app poses them)
  const sceneDir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
  bridge.nearPeople(JSON.stringify(nearCore(await gameNearBodies())));
  const poser = nearPoser(readNearClips(readFileSync(new URL(NEAR_CLIPS_FILE, sceneDir))));
  const nearSkins = [], nearShoes = [];
  const B = REFERENCE_BOARDING, call = [MODES.assist, REFERENCE_FARES.cruise, 0, 0, 0, 0];
  const game = await gameBoardingRun();
  // (the game's boarding is handed the same walker: boarding/handoff.mjs lastWalker, its pose in float32 lists as walker() keeps it)
  let handoff = null, lastWalker = null;
  const gameHandoff = { lastWalker: (id) => (lastWalker && lastWalker.id === id ? lastWalker : null), seedWalker() {} };
  const skinOf = (file) => readSkin(readFileSync(new URL(`../FogCityVision/Resources/Scene/embarcadero/rider-${file.split('/').pop().replace(/\.glb$/, '')}.skin`, import.meta.url)));
  const weight = (part, v, j) => [0, 1, 2, 3].reduce((w, k) => w + (part.joints[v * 4 + k] === j ? part.weights[v * 4 + k] : 0), 0);
  const round = (v) => +v.toFixed(12);
  // (the ways out: alight and, through the open taxi's door, door-out)
  const exits = ['alight', 'door-out'].map((m) => BOARDING_MODES.indexOf(m) + 1);
  const heads = [], rows = [];
  let posed = 0, prepared = null, out = false, tick = 0;
  try {
    for (; tick < B.limitTicks && !out; tick++) {
      bridge.tick(...call); bridge.events();
      const rider = bridge.core.shift.rider(), packed = Array.from(bridge.boardingPose());
      if (rider && rider.id !== prepared) { await game.occupants.prepare(rider.id); prepared = rider.id; }
      const mode = rider?.state === 'boarding' ? rider.entryMode : rider?.state === 'exiting' ? rider.exitMode : null;
      // (the app: the near body drawn for the walker the core asks for, handed over after the tick)
      const want = bridge.boardingWalker();
      if (want >= 0) {
        const near = Array.from(bridge.nearPoses());
        for (let i = 0; i < near.length;) {
          const n = near[i + NEAR_ROW.length - 1], row = near.slice(i, i + NEAR_ROW.length + n * NEAR_PLAY.length);
          i += row.length;
          if (row[0] !== want) continue;
          const b = row[1];
          nearSkins[b] ??= readSkin(readFileSync(new URL(`rider-${record.bodies[b].file.split('/').pop().replace(/\.glb$/, '')}.skin`, sceneDir)));
          nearShoes[b] ??= shoesOf(nearSkins[b]);
          const walker = Array.from(nearWalker(nearPose(poser, nearSkins[b], nearShoes[b], row), row), round);
          if (walker.length !== BOARDING_WALKER.root + record.bodies[b].joints.length * BOARDING_WALKER.joint || !bridge.boardingWalkerPose(want, b, walker)) throw new Error(`tick ${tick}: the walker was not handed over`);
          handoff = { tick, id: want, body: b, row: row.map(round), walker };
          const names = record.bodies[b].joints, pose = { names, pos: new Float32Array(names.length * 3), quat: new Float32Array(names.length * 4), scale: new Float32Array(names.length * 3) };
          names.forEach((_, j) => { const a = 16 + j * 10; for (let k = 0; k < 3; k++) { pose.pos[j * 3 + k] = walker[a + k]; pose.scale[j * 3 + k] = walker[a + 7 + k]; } for (let k = 0; k < 4; k++) pose.quat[j * 4 + k] = walker[a + 3 + k]; });
          lastWalker = { id: want, matrixWorld: new Matrix4().fromArray(walker), pose };
        }
      }
      if (!packed.length) { if (heads.some((h) => exits.includes(h[2]))) out = true; continue; }
      heads.push([tick, ...packed.slice(0, 3).map(round)]);
      if (posed % B.every === 0 || posed < B.blendTicks) {
        const row = { tick, pose: packed.map(round) };
        if (posed % B.picksEvery === 0) {
          // (the game's own boarding on the game's own body, as main.js runs it each frame)
          const car = bridge.core.car;
          placeVehicle(game.chassis, game.body, car, bridge.core.suspension, null, 0.205 - 0.172 * crossingBlend(car.x, car.z));
          game.swing(bridge.core.shift.door);
          game.boarding.update(0, { id: rider.id, mode, t: rider.t ?? 0, groundY: rider.y, handoff: gameHandoff });
          const file = riderFileFor(rider.id), skin = skinOf(file), root = game.occupants.claimRider(rider.id).root;
          if (RIDER_FILES.indexOf(file) !== packed[0]) throw new Error(`tick ${tick}: the boarding's body is not the game's`);
          root.updateMatrixWorld(true);
          const meshes = [];
          root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
          if (meshes.length !== skin.parts.length || meshes.some((m, p) => m.geometry.getAttribute('position').count * 3 !== skin.parts[p].positions.length)) throw new Error(`${file}: the game's body is not the skin`);
          const group = game.occupants.group.matrixWorld, inverse = new Matrix4().copy(group).invert();
          // (three's skinning of the vertex, each bone's place taken in the cab body's frame, as
          // RealityKit skins in the body's own frame: three sums them in the world, where a vertex
          // whose weights come to a hair under one is drawn a hair toward the world's origin)
          const drawn = (mesh, v) => {
            const g = mesh.geometry, base = new Vector3().fromBufferAttribute(g.getAttribute('position'), v).applyMatrix4(mesh.bindMatrix), sum = new Vector3(), at = new Vector3();
            for (let k = 0; k < 4; k++) {
              const w = g.getAttribute('skinWeight').getComponent(v, k), j = g.getAttribute('skinIndex').getComponent(v, k);
              if (w) sum.addScaledVector(at.copy(base).applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.skeleton.bones[j].matrixWorld).multiply(mesh.skeleton.boneInverses[j])), w);
            }
            return sum.applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(group));
          };
          row.picks = ['Bip01_Head', 'Bip01_L_Foot', 'Bip01_R_Hand'].map((name) => {
            const j = skin.header.joints.findIndex((joint) => joint.name === name);
            for (const [p, part] of skin.parts.entries()) for (let v = 0; v < part.positions.length / 3; v++) {
              if (weight(part, v, j) > 0.99) return [p, v, ...drawn(meshes[p], v).toArray().map(round)];
            }
            throw new Error(`no vertex moved wholly by ${name}`);
          });
        }
        rows.push(row);
      }
      posed++;
    }
  } finally {
    game.dispose();
  }
  if (!out || !heads.some((h) => !exits.includes(h[2]))) throw new Error(`the reference shift had no rider in and out in ${tick} ticks`);
  if (!handoff || handoff.tick + 1 !== heads[0][0]) throw new Error('the walker was not handed over on the tick before getting in');
  return { source: 'waterfront/boarding', row: BOARDING_ROW, joint: BOARDING_JOINT, modes: BOARDING_MODES, bodies, call, ticks: tick, every: B.every, blendTicks: B.blendTicks, heads, rows, handoff };
}

export const TYRE_MARKS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-tyre-marks.json', import.meta.url);
/** The reference tyre marks: the representative drive's first `ticks` ticks (the hand-brake turn and the put-back), and the first `rows` quads laid in full. */
export const REFERENCE_TYRE_MARKS = Object.freeze({ ticks: 2700, rows: 4 });

/**
 * The tyres' marks and the controller's pulses on the representative drive's opening, through the
 * bridge as the app reads them (the frame's `marks` moving, then tyreMarks()), for the kit's
 * JavaScriptCore replay (TyreMarkTests). A reading: the tick, its head (cleared, visible, used,
 * changed) and the sum of its quads' numbers; `first` the first quads laid, whole.
 */
export function exportTyreMarksReference() {
  const R = REFERENCE_TYRE_MARKS;
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const info = JSON.parse(bridge.tyreMarksInfo());
  const at = FRAME_FIELDS.indexOf('marks');
  const script = [];
  let left = R.ticks;
  for (const [seconds, method, input] of DRIVE) {
    const ticks = Math.min(Math.round(seconds * 60), left);
    if (ticks > 0) script.push({ ticks, call: bridgeCall(method, input) });
    left -= ticks;
  }
  const readings = [], rumbles = [];
  let tick = 0, seen = -1, first = null;
  for (const { ticks, call } of script) for (let i = 0; i < ticks; i++, tick++) {
    const f = bridge.tick(...call);
    for (const e of JSON.parse(bridge.events())) if (e.type === 'rumble') rumbles.push({ tick, duration: e.duration, strongMagnitude: e.strongMagnitude, weakMagnitude: e.weakMagnitude });
    if (f[at] === seen) continue;
    seen = f[at];
    const p = Array.from(bridge.tyreMarks());
    let sum = 0;
    for (let k = MARK_HEAD.length; k < p.length; k++) sum += p[k];
    readings.push([tick, ...p.slice(0, MARK_HEAD.length), sum]);
    if (!first && p[3] >= R.rows) first = { tick, quads: p.slice(MARK_HEAD.length, MARK_HEAD.length + R.rows * info.width) };
  }
  if (!first || !rumbles.length || !readings.some((r) => r[1] === 1 && r[0] > 0)) throw new Error('the reference tyre marks laid no marks, gave no pulse or were never emptied');
  return { source: info.source, info, script, ticks: tick, readings, first, rumbles };
}

export const TYRE_SOIL_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-tyre-soil.json', import.meta.url);
/** The reference soil: its drive's opening (SOIL_DRIVE, the drive onto the grass), as long as the marks', and of the fullest reading the first `bits` bits of each kind in full. */
export const REFERENCE_TYRE_SOIL = Object.freeze({ ticks: REFERENCE_TYRE_MARKS.ticks, bits: 6 });

/**
 * The soil the tyres lift on SOIL_DRIVE's opening (the representative drive's, landing on the plaza's lawn), through the bridge as the app reads
 * it (the frame's `soil` moving, then tyreSoil()), for the kit's JavaScriptCore replay
 * (TyreSoilTests): a reading is the tick, the bits of each kind and the sum of its numbers. Of the
 * reading with the most bits that has every kind, all of it (`fullest`), and for the first `bits` bits of each kind what
 * the game draws: the view's own colour and each corner of its shape moved by its instance matrix
 * as three's shader moves it (the place by the matrix; the normal over each column's squared length,
 * then the columns: defaultnormal_vertex's instancing).
 */
export function exportTyreSoilReference() {
  const R = REFERENCE_TYRE_SOIL;
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const info = JSON.parse(bridge.tyreSoilInfo());
  const at = FRAME_FIELDS.indexOf('soil');
  const script = [];
  let left = R.ticks;
  for (const [seconds, method, input] of SOIL_DRIVE) {
    const ticks = Math.min(Math.round(seconds * 60), left);
    if (ticks > 0) script.push({ ticks, call: bridgeCall(method, input) });
    left -= ticks;
  }
  const readings = [];
  let tick = 0, seen = -1, fullest = null;
  for (const { ticks, call } of script) for (let i = 0; i < ticks; i++, tick++) {
    const f = bridge.tick(...call);
    bridge.events();
    if (f[at] === seen) continue;
    seen = f[at];
    const p = Array.from(bridge.tyreSoil());
    let sum = 0;
    for (let k = SOIL_HEAD.length; k < p.length; k++) sum += p[k];
    readings.push([tick, ...p.slice(0, SOIL_HEAD.length), sum]);
    // (the fullest reading that has every kind)
    const bits = p[0] + p[1] + p[2];
    if (p[0] > 0 && p[1] > 0 && p[2] > 0 && (!fullest || bits > fullest.bits)) {
      const view = bridge.core.tyreSoilView();
      const drawn = view.meshes.map((mesh, k) => {
        const shape = info.shapes[k], m = new T.Matrix4(), out = [];
        for (let b = 0; b < Math.min(R.bits, mesh.count); b++) {
          mesh.getMatrixAt(b, m);
          const e = m.elements, columns = [0, 4, 8].map((c) => new T.Vector3(e[c], e[c + 1], e[c + 2]));
          const corners = [], normals = [];
          for (let c = 0; c < shape.positions.length / 3; c++) {
            const place = new T.Vector3().fromArray(shape.positions, c * 3).applyMatrix4(m);
            const n = new T.Vector3().fromArray(shape.normals, c * 3);
            n.set(n.x / columns[0].lengthSq(), n.y / columns[1].lengthSq(), n.z / columns[2].lengthSq());
            const turned = columns[0].clone().multiplyScalar(n.x).add(columns[1].clone().multiplyScalar(n.y)).add(columns[2].clone().multiplyScalar(n.z)).normalize();
            corners.push(place.x, place.y, place.z);
            normals.push(turned.x, turned.y, turned.z);
          }
          const colour = mesh.instanceColor.array;
          out.push({ colour: [colour[b * 3], colour[b * 3 + 1], colour[b * 3 + 2]], corners, normals });
        }
        return out;
      });
      fullest = { tick, bits, packed: p, drawn };
    }
  }
  if (!fullest || fullest.bits < 100 || fullest.drawn.some((list) => !list.length)) throw new Error('the reference soil threw too little, or not every kind');
  return { source: info.source, info, row: SOIL_ROW, script, ticks: tick, readings, fullest };
}

export const RACE_FX_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-race-fx.json', import.meta.url);
/** m over the car's place: where the reference's view stands (the app hands the smoke the head's own place). */
export const RACE_FX_EYE = 1.2;
const FX_BEFORE_GO = GO_TICK - TIMING.countIn;
/**
 * The race for the race's effects: the count with the gas pressed just before Go, a hand-brake
 * drift, the game's test driver, a crash into the wall and the way back, then the driver to the line.
 */
export const RACE_FX_SCRIPT = Object.freeze([
  [(FX_BEFORE_GO - 8) / 60, 'stepPad', { stickX: 0.3 }],
  [8 / 60, 'stepPad', { rt: 1 }],
  [5, 'stepPad', { rt: 1 }],
  [0.5, 'stepPad', { rt: 1, lb: true }],
  [1.4, 'stepPad', { rt: 1, stickX: -0.85, rb: 1 }],
  [14, 'stepRaceDriver', { boost: true }],
  [3, 'stepPad', { rt: 1, stickX: 0.9 }],
  [4, 'stepPad', { rt: 0.4, stickX: 0.5, lt: 0.2 }],
  [3, 'stepDigital', { gas: true, left: true, kickdown: true }],
  [2, 'stepDigital', { reverse: true }],
  [200, 'stepRaceDriver', { boost: true }],
]);
/** A RACE_FX_SCRIPT phase as a bridge tick: [mode, a, b, c, d, e, f] (the pad's left shoulder, NOS in a race, as f; the race's test driver). */
export function raceFxCall(method, input) {
  if (method === 'stepRaceDriver') return [MODES.driver, input.boost ? 1 : 0];
  if (method === 'stepPad') return [...bridgeCall(method, input), input.lb ? 1 : 0];
  return bridgeCall(method, input);
}
/**
 * The reference's race (the game's first three rivals, this grid draw): a reading every tick of its
 * first `ticks` (the drift, the crash, the way back); the views drawn at the first tick of each thing
 * to see (to `limitTicks`), the first `viewQuads` of each smoke draw whole.
 */
export const REFERENCE_RACE_FX = Object.freeze({ rivals: 3, seed: 5, ticks: 2700, limitTicks: 60 * 150, viewQuads: 24 });

/** raceFxPacked() read out: { cleared, now, puffs [{ SMOKE_ROW }], marks [{ SKID_ROW }], sparks [{ SPARK_ROW }], flames { player, dax } (FLAME_ROW or null) }. */
export function unpackRaceFx(packed) {
  const p = packed, H = FX_HEAD.length;
  const rows = (at, n, names) => Array.from({ length: n }, (_, i) => Object.fromEntries(names.map((k, j) => [k, p[at + i * names.length + j]])));
  let at = H;
  const puffs = rows(at, p[0], SMOKE_ROW); at += p[0] * SMOKE_ROW.length;
  const marks = rows(at, p[1], SKID_ROW); at += p[1] * SKID_ROW.length;
  const sparks = rows(at, p[2], SPARK_ROW); at += p[2] * SPARK_ROW.length;
  const [player, dax] = rows(at, 2, FLAME_ROW).map((f) => (f.on ? f : null));
  if (at + 2 * FLAME_ROW.length !== p.length) throw new Error(`a race effects reading of ${p.length} numbers`);
  return { cleared: p[3] === 1, now: p[4], puffs, marks, sparks, flames: { player, dax } };
}

/** The drawn quads of one of the game's smoke meshes, the first `n` of them whole (positions, normals, uvs, colours). */
function smokeDrawn(mesh, n) {
  const quads = mesh.geometry.drawRange.count / 6, a = mesh.geometry.attributes, k = Math.min(n, quads);
  const out = (attr, w) => Array.from(attr.array.slice(0, k * 4 * w));
  return { quads, position: out(a.position, 3), normal: out(a.normal, 3), uv: out(a.uv, 2), color: out(a.color, 4) };
}

/**
 * The race's effects through the bridge as the app reads them, once a tick, for the kit's
 * JavaScriptCore replay and its drawing (RaceFxTests): each reading's head and the sum of its
 * numbers; and at a few ticks the reading whole with what the game's own views drew from it (an
 * untouched createRaceFx handed the same input, its view at the car's place RACE_FX_EYE m up): the
 * smoke's quads (the player's own and the rest), the marks' matrices, each spark's matrix and colour
 * and the flames' parts.
 */
export async function exportRaceFxReference() {
  const R = REFERENCE_RACE_FX;
  const T = await import('three');
  const { createRaceFx } = await import('../../waterfront/race/fx.js');
  const added = [], scene = { add: (...o) => added.push(...o), isScene: false };
  const camera = new T.PerspectiveCamera(60, 1.6, 0.1, 5000);
  let game = null, eye = null;
  const raceFxTap = (dt, s, view) => {
    eye = [view.position.x, (s.car?.y ?? 0) + RACE_FX_EYE, view.position.z];
    camera.position.set(...eye);
    camera.updateMatrixWorld();
    game.update(dt, s);
  };
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'), { raceFxTap });
  const info = JSON.parse(bridge.startRace(R.rivals, R.seed));
  game = createRaceFx(scene, camera, bridge.core.ground, { surface: (x, z) => bridge.core.surface.kind(x, z) });
  const fxInfo = JSON.parse(bridge.raceFxInfo());
  const sparkMesh = added.find((o) => o.name === 'race:sparks');
  const readings = [], views = [], script = [];
  let laid = 0;
  // (the views: the first tick with the player's own smoke drawn, the field's, a spray of sparks, the player's flames, Dax's, a few marks laid)
  const want = { own: null, rest: null, sparks: null, flame: null, daxFlame: null, marks: null };
  let tick = 0;
  outer: for (const [seconds, method, input] of RACE_FX_SCRIPT) {
    const call = raceFxCall(method, input), ticks = Math.round(seconds * 60);
    script.push({ ticks, call });
    for (let i = 0; i < ticks; i++) {
      if (tick >= R.limitTicks || Object.values(want).every((v) => v !== null)) break outer;
      bridge.tick(...call);
      const p = Array.from(bridge.raceFx()), fx = unpackRaceFx(p);
      if (tick < R.ticks) {
        let sum = 0;
        for (let k = FX_HEAD.length; k < p.length; k++) sum += p[k];
        readings.push([tick, ...p.slice(0, FX_HEAD.length), sum]);
      }
      const own = game.ownSmoke.geometry.drawRange.count / 6, rest = game.smoke.geometry.drawRange.count / 6;
      const now = { own: own > 30, rest: rest > 30, sparks: fx.sparks.length > 10, flame: Boolean(fx.flames.player), daxFlame: Boolean(fx.flames.dax), marks: fx.marks.length >= 4 };
      const fresh = Object.keys(want).filter((k) => now[k] && want[k] === null);
      if (fresh.length) {
        for (const k of fresh) want[k] = tick;
        const car = bridge.core.car;
        const sparks = fx.sparks.map((_, n) => { const m = new T.Matrix4(), c = new T.Color(); sparkMesh.getMatrixAt(n, m); sparkMesh.getColorAt(n, c); return { matrix: Array.from(m.elements), colour: [c.r, c.g, c.b] }; });
        const marks = fx.marks.map((_, n) => {
          const at = (laid + n) % SKID.count, m = new T.Matrix4(), c = new T.Color();
          game.marks.getMatrixAt(at, m);
          game.marks.getColorAt(at, c);
          return { at, matrix: Array.from(m.elements), born: c.r, strength: c.g };
        });
        const flames = Object.fromEntries(['player', 'dax'].map((name) => {
          const g = game.flames[name];
          return [name, g.visible ? { position: g.position.toArray(), rotationY: g.rotation.y, parts: g.children.map((c) => ({ kind: c.userData.spill ? 'spill' : c.isSprite ? 'halo' : 'cone', position: c.position.toArray(), scale: c.scale.toArray(), ...(c.userData.spill ? { opacity: c.material.opacity } : {}) })) } : null];
        }));
        views.push({ tick, shows: fresh, packed: p, eye, car: { x: car.x, y: car.y, z: car.z, heading: car.heading }, own: smokeDrawn(game.ownSmoke, R.viewQuads), rest: smokeDrawn(game.smoke, R.viewQuads), marks, laid, sparks, flames });
      }
      laid += fx.marks.length;
      tick++;
    }
  }
  if (Object.values(want).some((v) => v === null)) throw new Error(`the reference race's effects never showed ${JSON.stringify(want)}`);
  return { source: fxInfo.source, info: fxInfo, race: R, eye: RACE_FX_EYE, script, ticks: tick, start: info, readings, views };
}

export const BAY_FM_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-bay-fm.json', import.meta.url);
const BAY_FM_SCENE = new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url);
const BAY_FM_ON = BAY_FM_FLAGS.running | BAY_FM_FLAGS.voice;
/**
 * The radio along the representative drive, a display frame a tick (1/60 s): what the app tells the
 * core of its audio in each stretch. `held`: the app paused, no ticks and the radio's clock held.
 * `song`: Bay FM's music playing a song that long, `songAt` seconds into it at the stretch's start.
 * The last stretch runs to the drive's end. Along it (timed for today's quicker cab, Dec 30): the
 * host's voice turned off while the Ferry Building's line is on air (it fades); a pause; the other
 * host; music under the host (it ducks) and the sound muted while the Alcatraz line is on air (it
 * stops); the music off for 25 s and back on, joining the song where the station would be
 * (bay-fm/live.mjs), then off again for the rest, under Fort Mason's line.
 */
export const BAY_FM_SCRIPT = Object.freeze([
  { frames: 8 * 60, flags: BAY_FM_ON, host: 'a' },
  { frames: 2 * 60, flags: BAY_FM_FLAGS.running, host: 'a' },
  { frames: 23 * 60, flags: BAY_FM_ON, host: 'a' },
  { frames: 300, flags: BAY_FM_FLAGS.voice, host: 'a', held: true },
  { frames: 60 * 60, flags: BAY_FM_ON, host: 'a' },
  { frames: 1665, flags: BAY_FM_ON, host: 'b' },
  { frames: 12 * 60, flags: BAY_FM_ON | BAY_FM_FLAGS.music | BAY_FM_FLAGS.playing, host: 'b', song: 120 },
  { frames: 2 * 60, flags: BAY_FM_ON | BAY_FM_FLAGS.music | BAY_FM_FLAGS.playing | BAY_FM_FLAGS.muted, host: 'b', song: 120, songAt: 12 },
  { frames: 26 * 60, flags: BAY_FM_ON | BAY_FM_FLAGS.music | BAY_FM_FLAGS.playing, host: 'b', song: 120, songAt: 14 },
  { frames: 25 * 60, flags: BAY_FM_ON, host: 'b' },
  { frames: 50 * 60, flags: BAY_FM_ON | BAY_FM_FLAGS.music | BAY_FM_FLAGS.playing, host: 'b', song: 120, songAt: 65 },
  { frames: null, flags: BAY_FM_ON, host: 'b' },
]);

/**
 * Bay FM's host along the representative drive through the bridge, as the app calls it: a tick,
 * then bayFm for the frame, with JavaScriptCore's microtasks run after each call (a line's load is a
 * chain of promises). Every answer that was not empty, with the frame and tick it came at, and the
 * general rotation's place each time the core stored it.
 */
export async function exportBayFmReference() {
  const clips = JSON.parse(readFileSync(BAY_FM_SCENE, 'utf8')).audio.guideSeconds;
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  bridge.bayFmClips(JSON.stringify(clips));
  const calls = DRIVE.flatMap(([seconds, method, input]) => Array(Math.round(seconds * 60)).fill(bridgeCall(method, input)));
  const used = BAY_FM_SCRIPT.reduce((n, s) => n + (s.held || s.frames === null ? 0 : s.frames), 0);
  const script = BAY_FM_SCRIPT.map((s) => ({ ...s, held: Boolean(s.held), song: s.song ?? 0, songAt: s.songAt ?? 0, frames: s.frames ?? calls.length - used }));
  const drain = () => new Promise((done) => setImmediate(done));
  const outputs = [], stores = [], voices = [];
  let tick = 0, frame = 0, voiceKey = null;
  for (const s of script) for (let i = 0; i < s.frames; i++) {
    if (!s.held) { bridge.tick(...calls[tick++]); await drain(); }
    const out = bridge.bayFm(1 / 60, s.flags, s.song ? s.songAt + i / 60 : 0, s.song, s.host);
    await drain();
    if (out) outputs.push({ frame, tick, ...JSON.parse(out) });
    // The cab's own sound after the radio, as the app's DriveLoop asks it (silent while held): kept
    // each second and at each frame where a loop starts, stops or takes again, or its chain moves.
    const voice = Array.from(bridge.carVoice(1 / 60, s.held ? 1 : 0));
    const key = JSON.stringify([voice.filter((_, k) => k % CAR_VOICE.stride === 4 && k < 20), voice.slice(20), voice.filter((_, k) => k % CAR_VOICE.stride === 0 && k < 20).map((v) => v > 0)]);
    if (frame % 60 === 0 || key !== voiceKey) voices.push({ frame, voice });
    voiceKey = key;
    for (const e of JSON.parse(bridge.events())) if (e.type === 'store' && e.key === 'bayFmGuideCursor') stores.push({ frame, text: e.text });
    frame++;
  }
  if (tick !== calls.length) throw new Error(`the Bay FM script ran ${tick} of the drive's ${calls.length} ticks`);
  const drive = DRIVE.map(([seconds, method, input]) => ({ ticks: Math.round(seconds * 60), call: bridgeCall(method, input) }));
  // The song a drive starts on, picked by the game's own first-song.mjs as radio.js calls it (on a
  // device store holding the last visit's first song, which it then rewrites): a new visit, the last
  // visit on the first song, on another, on a title the list no longer has, and both ends of random.
  const titles = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8')).audio.bayFm.playlist.map((t) => t.title);
  const firstSongs = FIRST_SONG_CASES(titles).map(([last, r]) => {
    const kept = new Map(last === null ? [] : [['bayFmFirstSong', last]]);
    const index = firstSong(titles, { random: () => r, storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
    if (kept.get('bayFmFirstSong') !== titles[index]) throw Error('first-song.mjs keeps another title than it picks now');
    return { last, r, index };
  });
  return { flags: BAY_FM_FLAGS, clips, drive, script, frames: frame, ticks: tick, outputs, stores, final: bridge.core.bayFmInfo(), titles, firstSongs, carVoice: { layout: CAR_VOICE, voices } };
}
export const NOS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-nos.json', import.meta.url);
/**
 * The NOS's own sound along a street drive by pad, a display frame a tick: [frames, pad tick
 * arguments or null (the app paused: no tick, the sound silent)]. Away on the gas; a burst (the bang
 * and its jet) and a second press in it (queued: the surge as it takes over); its end (the purge); a
 * burst paused part way (the jet cut, no purge) and going on (its jet again, no second bang, then the
 * purge); then presses until the meter is empty (dry clicks). Bay FM's music plays (each bang dips it).
 */
export const NOS_SCRIPT = Object.freeze([
  [180, [0, 1, 0, 0, 0]],
  [6, [0, 1, 0, 0, 2]], [30, [0, 1, 0, 0, 0]], [6, [0, 1, 0, 0, 2]], [200, [0, 1, 0, 0, 0]],
  [6, [0, 1, 0, 0, 2]], [40, [0, 1, 0, 0, 0]], [60, null], [200, [0, 1, 0, 0, 0]],
  ...Array.from({ length: 8 }, () => [[6, [0, 1, 0, 0, 2]], [20, [0, 1, 0, 0, 0]]]).flat(),
]);
const NOS_MUSIC = BAY_FM_FLAGS.running | BAY_FM_FLAGS.music | BAY_FM_FLAGS.playing;

/**
 * NOS_SCRIPT through the bridge as the app's DriveLoop runs it: each frame the tick (when not paused),
 * Bay FM's frame (the music on, no host voice), the car's sound and the NOS's (silent while paused).
 * Kept: the NOS voice at every frame where it changes (and its first), and each frame's 'step' calls
 * of Bay FM's (radio.js dip under a bang).
 */
export function exportNosReference() {
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const voices = [], dips = [];
  let frame = 0, tick = 0, key = null;
  for (const [frames, pad] of NOS_SCRIPT) for (let i = 0; i < frames; i++) {
    if (pad) { bridge.tick(MODES.pad, ...pad); tick++; }
    const out = bridge.bayFm(1 / 60, pad ? NOS_MUSIC : NOS_MUSIC & ~BAY_FM_FLAGS.running, frame / 60, 240, 'a');
    bridge.events();
    bridge.carVoice(1 / 60, pad ? 0 : 1);
    const voice = Array.from(bridge.nosVoice(1 / 60, pad ? 0 : 1));
    const steps = out ? JSON.parse(out).calls.filter((c) => c.node === 'step') : [];
    if (steps.length) dips.push({ frame, calls: steps });
    const k = JSON.stringify(voice);
    if (k !== key) voices.push({ frame, tick, voice });
    key = k;
    frame++;
  }
  const last = voices.at(-1).voice;
  if (!(last[0] >= 3 && last[1] >= 1 && last[2] >= 1 && last[3] >= 3 && last[4] > last[0])) throw new Error(`the NOS script did not make every sound: ${last}`);
  return { layout: NOS_VOICE, flags: NOS_MUSIC, script: NOS_SCRIPT.map(([frames, pad]) => ({ frames, pad })), frames: frame, ticks: tick, voices, dips };
}

/** [last visit's first song or null, random number] for the first-song references. */
export const FIRST_SONG_CASES = (titles) => [
  [null, 0], [null, 0.5], [null, 0.999999], [titles[0], 0], [titles[0], 0.999999], [titles[3], 0.16], [titles.at(-1), 0.97], ['A song no longer on air', 0.42],
];

export const RACE_CELLS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-race-cells.json', import.meta.url);
/**
 * The race's NOS bottles moved by the game's own view (pickups-view.js createPickupsView, made by
 * game-race-cells.mjs for the course's cells on the core's ground), a drawn frame of `dt` each: hidden
 * at first (no race shown), then floating and turning; cells taken (the view told `collected`, as
 * race/index.js tells it, and no longer ready) and back again, one taken again as it pops back, one
 * back while nothing is shown. `watch`: the cells whose bottles are recorded every second frame.
 */
export const RACE_CELLS_SCRIPT = Object.freeze({ dt: 1 / 90, frames: 300, hidden: [[0, 10], [150, 170]],
  taken: [[41, 1], [61, 36], [81, 5], [127, 1]], back: [[120, 1], [160, 5], [200, 36], [250, 1]], watch: [0, 1, 5, 20, 36, 37] });

/** The far cue's shader in numbers (pickups-view.js glowMaterial, the numbers from scene.json's): GLSL's smoothstep, the ring's pulse, the core's colour. */
function cellGlowNumbers(glow) {
  const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const fades = [0, 5, 11.99, 12, 12.5, 15, 19.5, 26, 26.99, 27, 40].map((d) => [d, smoothstep(glow.near, glow.far, d)]);
  const pulses = [[0, 0, 0], [1.25, -109.2369, -94.2244], [7.5, 310.5, -1020.25], [33.3, -12, 4]].map(([t, x, z]) =>
    [t, x, z, (glow.pulseBase + glow.pulseSwing * Math.sin(t * glow.pulse + x * glow.pulseX + z * glow.pulseZ)) * glow.ringGain]);
  const core = Object.fromEntries(Object.entries(glow.colour).map(([type, rgb]) => [type, rgb.map((v) => Math.min(1, Math.max(0, v * glow.coreShade + glow.coreLift)))]));
  return { fades, pulses, core };
}

export function exportRaceCellsReference() {
  const S = RACE_CELLS_SCRIPT;
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const look = JSON.parse(readFileSync(BAY_FM_SCENE, 'utf8')).race.cell;
  const core = createDriveCore(slice);
  const cells = slice.race.cells;
  const { view } = gameRaceCells(cells, core.ground);
  const ready = new Set(cells.map((c) => c.id));
  const at = new Map(cells.map((c, i) => [c.id, i]));
  const r = (v, k) => +v.toFixed(k);
  const frames = [];
  for (let f = 0; f < S.frames; f++) {
    for (const [when, id] of S.taken) if (when === f) { ready.delete(id); view.collected(id); }
    for (const [when, id] of S.back) if (when === f) ready.add(id);
    const visible = !S.hidden.some(([a, b]) => f >= a && f < b);
    view.update(S.dt, visible, (id) => ready.has(id));
    if (!visible || f % 2) continue;
    const bottles = bottlesNow(view, cells), glows = glowsNow(view, cells);
    frames.push({ frame: f, bottles: S.watch.map((id) => {
      const b = bottles[at.get(id)];
      return b && { id, position: b.position.map((v) => r(v, 6)), turn: b.turn.map((v) => r(v, 7)), scale: r(b.scale, 7) };
    }).map((b, i) => b ?? { id: S.watch[i], hidden: true }), unlit: cells.filter((_, i) => !glows[i]).map((c) => c.id) });
  }
  return { look, cells: cells.map((c) => ({ id: c.id, kind: c.type, x: c.x, y: core.ground(c.x, c.z), z: c.z, heading: c.heading, s: c.s })), script: S, frames, glow: cellGlowNumbers(look.glow) };
}

export const GARAGE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-garage.json', import.meta.url);
/**
 * The garage script GarageTests runs through DriveCore.swift's same bridge calls: the wallet the
 * device keeps, each call ('open' a tab, 'press' a button, 'key', 'tick' n raw ticks standing,
 * 'close'), and after each what it returned, the screen, the loadout and the garage's and store's
 * events. A paint bought, a horn previewed, played and bought, a toast that goes after 2.2 s, the
 * keys round the tabs, an upgrade too dear, the Rivals tab, B.
 */
export const GARAGE_SCRIPT = Object.freeze({
  wallet: Object.freeze({ cents: 30000, rides: 2, recent: {} }),
  calls: Object.freeze([
    ['open', 'paint'], ['press', 'item:harbor-blue'], ['press', 'main'], ['tick', 1], ['press', 'main'],
    ['key', 'next'], ['press', 'item:foghorn'], ['press', 'play'], ['press', 'main'], ['tick', 1], ['tick', 140],
    ['key', 'down'], ['key', 'down'], ['key', 'press'], ['key', 'next'], ['press', 'item:brakes'], ['press', 'main'],
    ['key', 'next'], ['key', 'back'], ['tick', 1], ['open', 'horn'], ['press', 'item:stock'], ['press', 'main'], ['close'], ['tick', 1],
  ]),
  // (linear colours through the livery mask: the stock yellow, a shade of it, letters, checks, a red, an orange near it)
  texels: Object.freeze([[0.887, 0.462, 0.012], [0.44, 0.23, 0.006], [0.01, 0.01, 0.01], [0.9, 0.9, 0.9], [0.6, 0.02, 0.02], [0.8, 0.3, 0.02], [0.75, 0.5, 0.1]]),
});
/**
 * The garage through the bridge (core/progress-session.mjs over waterfront/progress): GARAGE_SCRIPT's
 * calls and what each gave; the livery mask (apply-loadout.js's, core paintTexel) of each texel under
 * each paint; each shop horn's samples at the info's rate, summed and its first and last few.
 */
export async function exportGarageReference() {
  // (JavaScriptCore runs the promises a call left before the call returns to the app: a purchase's
  // booking and grant are done when garagePress returns; here, once the call's own turn is over)
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  bridge.keep(JSON.stringify({ [WALLET_KEY]: JSON.stringify(GARAGE_SCRIPT.wallet) }));
  bridge.events();
  const steps = [];
  const kept = (events) => events.filter((e) => e.type === 'garage' || e.type === 'store');
  for (const [call, arg] of GARAGE_SCRIPT.calls) {
    let ok = null;
    if (call === 'open') ok = bridge.openGarage(arg);
    else if (call === 'press') ok = bridge.garagePress(arg);
    else if (call === 'key') ok = bridge.garageKey(arg);
    else if (call === 'close') bridge.closeGarage();
    else if (call === 'tick') for (let i = 0; i < arg; i++) { bridge.tick(MODES.raw, 0, 0, 0, 0, 0); await settle(); }
    await settle();
    steps.push({ call, arg: typeof arg === 'string' ? arg : null, n: typeof arg === 'number' ? arg : null, ok, text: JSON.parse(bridge.garageText()), loadout: JSON.parse(bridge.garageLoadout()), events: kept(JSON.parse(bridge.events())) });
  }
  const paints = PAINTS.map((p) => p.id);
  const texels = [];
  for (const id of paints) {
    const look = paintLook(id), target = linearOf(look.colour), stock = linearOf(look.stock);
    for (const c of GARAGE_SCRIPT.texels) texels.push({ paint: id, colour: look.colour, c, out: paintTexel(c, target, stock) });
  }
  const info = JSON.parse(bridge.garageInfo());
  const horns = HORNS.filter((h) => h.id !== 'stock').map((h) => {
    const samples = [...bridge.hornSamples(h.id)];
    return { id: h.id, count: samples.length, sum: samples.reduce((a, v) => a + v, 0), sumAbs: samples.reduce((a, v) => a + Math.abs(v), 0), first: samples.slice(0, 8), last: samples.slice(-8) };
  });
  return { source: 'visionos/core/progress-session.mjs over waterfront/progress (index.js, shop.mjs, garage-view.js, apply-loadout.js, horns.mjs)', script: GARAGE_SCRIPT, info, steps, texels, horns, stockHorn: bridge.hornSamples('stock').length };
}

export const PLAYGROUND_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-playground.json', import.meta.url);
/** The time the playground's best is stamped with in the reference (the app's clock, ms since 1970). */
export const PLAYGROUND_WALL = Date.UTC(2026, 11, 17, 12);
/**
 * The markers moved by the game's own view (playground/view.js, made by game-playground-view.mjs for
 * the drive's markers on the core's ground), a drawn frame of `dt` each, the eye `from` the trap's
 * marker out along +x `by` m a frame and `up` m over its ground: everything shown, then hidden
 * (`hidden`), one marker active with a target (`run`: the target `ahead` m past the eye), the
 * columns quiet (`quiet`). Every `every`th frame is recorded.
 */
export const PLAYGROUND_MARKS_SCRIPT = Object.freeze({ dt: 1 / 90, frames: 240, every: 4, from: 2, by: 6, up: 1.5, hidden: [30, 50], run: [80, 160], ahead: 140, quiet: [180, 210], high: [220, 240], highUp: 120 });

/**
 * The game's playground through the bridge, as the app drives it: the cab driven by hand (raw
 * controls, a steering law toward the route, then toward the speed trap's marker, coming to rest on
 * it) until the trap's marker offers it, the controller's A (a driving button: refused) and X (it
 * plays the trap), the 3, 2, 1 with the brakes on, then flat out through the camera at Pier 7 to the
 * result, and Drive on (X). Each tick's controls (rounded as the bridge was handed them), the keys
 * and the controller's presses after a tick (and whether the playground took them), the
 * playground's text whenever it changed in more
 * than its run clock and every 30 ticks, and the best kept (the 'store' events' text). And the
 * markers' look as the game's own view draws them (PLAYGROUND_MARKS_SCRIPT).
 */
export function exportPlaygroundReference() {
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const bridge = createBridge(sliceText), core = bridge.core;
  bridge.playgroundClock(PLAYGROUND_WALL);
  const info = JSON.parse(bridge.playgroundInfo());
  const trap = info.markers.find((m) => m.kind === 'trap');
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const toward = (p, cruise, stop) => {
    const f = core.frame(), d = Math.hypot(p.x - f.x, p.z - f.z);
    const steer = Math.max(-1, Math.min(1, wrap(Math.atan2(p.x - f.x, -(p.z - f.z)) - f.heading) * 2.5));
    const want = stop ? Math.min(cruise, Math.sqrt(Math.max(0, 6 * (d - 2)))) : cruise;
    return [f.speed < want - 0.3 ? 0.6 : f.speed > want + 0.5 ? -0.5 : 0, steer];
  };
  const inputs = [], keys = [], pads = [], texts = [], stores = [];
  let last = null;
  // (`pressed`: the text seen right after a key at that tick, apart from the one seen after the tick's step)
  const look = (pressed = false) => {
    const t = bridge.playgroundText();
    const plain = JSON.parse(t);
    if (plain?.run) plain.run = { ...plain.run, clock: null, progress: null, lines: null, target: plain.run.target && { ...plain.run.target, words: null, bearing: null } };
    const key = JSON.stringify(plain);
    if (key !== last || inputs.length % 30 === 0) texts.push({ tick: inputs.length, ...(pressed ? { pressed } : {}), text: JSON.parse(t) });
    last = key;
  };
  const tick = ([throttle, steer]) => {
    const raw = [r4(throttle), r4(steer)];
    inputs.push(raw);
    bridge.tick(MODES.raw, raw[0], raw[1], 0, 0, 0, 0);
    for (const e of JSON.parse(bridge.events())) if (e.type === 'store' && e.key === 'fog-city-playground.v1') stores.push({ tick: inputs.length, text: e.text });
    look();
  };
  const press = (key) => { keys.push({ tick: inputs.length, key }); bridge.playgroundKey(key); look(true); };
  // (the controller's new presses before the next tick: index.js padCard, which main.js's frame calls)
  const pad = (a, b, x, driving) => { const took = bridge.playgroundPad(a, b, x, driving); pads.push({ tick: inputs.length, a, b, x, driving, took }); look(true); return took; };
  const phase = () => JSON.parse(bridge.playgroundText()).phase;
  // to the trap's marker along the route, coming to rest on it, its offer up
  const at = core.route.nearest(trap.x, trap.z).s;
  while (phase() !== 1 || Math.abs(core.frame().speed) > 0.5) {
    if (inputs.length > 60 * 120) throw new Error('no offer at the trap');
    const f = core.frame(), here = core.route.nearest(f.x, f.z).s, near = Math.hypot(trap.x - f.x, trap.z - f.z) < 40;
    tick(toward(near ? trap : core.route.at(Math.min(here + 20, at)), near ? 6 : 10, near));
  }
  // (A is a driving button: it does not play the offer; the controller's X does)
  if (pad(1, 0, 0, 0) !== 0) throw new Error('A played the trap');
  tick([0, 0]);
  if (pad(0, 0, 1, 0) !== 1) throw new Error('X did not play the trap');
  // flat out through the camera, aiming past it on the line from the start (the brakes on in the count)
  const start = core.frame(), gate = core.playgroundState().hud?.target ?? null;
  const placed = { x: start.x, z: start.z };
  let aim = null;
  while (phase() !== 4) {
    if (inputs.length > 60 * 200) throw new Error('no result at the trap');
    const target = JSON.parse(bridge.playgroundText()).view.target ?? gate;
    if (!aim && target) aim = { x: target.x + (target.x - placed.x) * 0.5, z: target.z + (target.z - placed.z) * 0.5 };
    const [, steer] = toward(aim ?? core.route.at(core.route.nearest(start.x, start.z).s - 60), 45, false);
    tick([phase() === 2 ? -1 : 1, steer]);
  }
  for (let i = 0; i < 30; i++) tick([-1, 0]);
  press('x');
  for (let i = 0; i < 30; i++) tick([0, 0]);
  // the markers' look, as the game's own view draws it
  const S = PLAYGROUND_MARKS_SCRIPT;
  const game = gamePlaygroundView(info.markers, core.ground);
  const marks = [];
  for (let f = 0; f < S.frames; f++) {
    const within = ([a, b]) => f >= a && f < b;
    const eye = { x: trap.x + S.from + S.by * f, y: trap.y + (within(S.high) ? S.highUp : S.up), z: trap.z };
    const shown = { hidden: within(S.hidden), active: within(S.run) ? trap.id : null, targetAt: within(S.run) ? { x: eye.x + S.ahead, z: eye.z } : null, quiet: within(S.quiet) };
    game.update(S.dt, eye, shown);
    if (f % S.every === 0) marks.push({ frame: f, eye: [eye.x, eye.y, eye.z], shown: { ...shown, targetAt: shown.targetAt && [shown.targetAt.x, shown.targetAt.z] }, drawn: game.drawn() });
  }
  return { wall: PLAYGROUND_WALL, info, inputs, keys, pads, texts, stores, ticks: inputs.length, final: core.playgroundState(), marksScript: S, marks };
}

export const NEAR_TREES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-near-trees.json', import.meta.url);
const NEAR_TREES_SCENERY = new URL('../FogCityVision/Resources/Scenery/embarcadero/scenery.json', import.meta.url);
/**
 * The walk the near trees' reference takes, the eye `stepM` a step down the middle of its lane: the
 * course from the Ferry Building north, and the park ride past the stretch where the close-up limit
 * binds (scenery.json nearTrees.most). [way, from metre, to metre] each.
 */
export const NEAR_TREES_WALK = Object.freeze({ stepM: 3, legs: [['course', 24, 1524], ['park', 2900, 4100]] });

/**
 * Which street trees the game's own foliage layer (src/render/foliage.ts FoliageLayer, its update
 * run in Node on the pack's trees within reach of the walk, each of its species' crowns given a near,
 * a far and a close-up level as the models give them) draws near and close up as the eye walks: the
 * trees (x, z, whether its variant has a close-up level), every step of the walk, and at each step
 * where the layer picked again, the trees near and those close up (by their place in the list).
 */
export async function exportNearTreesReference() {
  const THREE = await import('three');
  const { FoliageLayer } = await import('../../src/render/foliage.ts');
  const { TREE_MODELS } = await import('../../waterfront/street-canopy/tree-crowns.js');
  const record = JSON.parse(readFileSync(NEAR_TREES_SCENERY, 'utf8')).nearTrees;
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const core = createDriveCore(slice);
  const walk = [];
  for (const [id, from, to] of NEAR_TREES_WALK.legs) {
    const way = core.ways.find((w) => w.id === id);
    for (let s = from; s <= to; s += NEAR_TREES_WALK.stepM) { const p = way.route.at(s, way.route.lane(s)); walk.push([+p.x.toFixed(3), +p.z.toFixed(3)]); }
  }
  // (the trees the walk comes within reach of, in the record's order)
  const reach = record.rule.nearM + record.rule.holdM + 10;
  const r4 = (x) => +x.toFixed(4);
  const trees = record.trees.filter((row) => walk.some(([x, z]) => Math.hypot(row[2] - x, row[4] - z) <= reach))
    .map((row) => ({ x: row[2], z: row[4], species: Number(String(row[1]).split('.')[0]) }));
  const layer = new FoliageLayer(false);
  const box = () => ({ bark: new THREE.BoxGeometry(0.3, 2, 0.3), leaves: new THREE.BoxGeometry(2, 2, 2) });
  for (const [species, names] of Object.entries(TREE_MODELS)) layer.setCrowns(Number(species), { variants: names.map(() => ({ near: box(), far: box(), hero: box() })) });
  layer.setPlacements('reference', trees.map((t) => ({ x: t.x, y: 0, z: t.z, heading: 0, scale: 1, species: t.species, tint: new THREE.Color(1, 1, 1) })));
  const placements = layer.tiles.get('placed:reference').placements;
  const steps = [];
  for (const [x, z] of walk) {
    const before = [layer.lastX, layer.lastZ];
    layer.update(x, z);
    const picked = layer.lastX !== before[0] || layer.lastZ !== before[1];
    if (!picked) { steps.push([x, z]); continue; }
    const near = [], hero = [];
    // (the layer keeps the last level of a tree it no longer looks at, past FOLIAGE_FAR_M: those are not its picks)
    placements.forEach((p, i) => {
      if (Math.hypot(x - p.x, z - p.z) > record.rule.farM) return;
      const level = layer.lastLevel.get(p);
      if (level === 0) near.push(i); else if (level === 2) hero.push(i);
    });
    steps.push([x, z, near, hero]);
  }
  return { rule: record.rule, walk: NEAR_TREES_WALK, trees: trees.map((t) => [r4(t.x), r4(t.z), TREE_MODELS[t.species] ? 1 : 0]), steps };
}

export const GROVES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-groves.json', import.meta.url);
/**
 * The walk the groves' reference takes along the park ride's way through the park's woods (where the
 * most grove trees stand near: scenery.json nearTrees.groves.most), the eye the cab's (BOATS_EYE_M
 * over the road) at the ride's pace, `stepM` a step; at metre `standAt` it stands for `stand` steps
 * of `standS` seconds, so the groves bucket again by the clock.
 */
export const GROVES_WALK = Object.freeze({ way: 'park', from: 6200, to: 7000, stepM: 6, speed: 13, standAt: 6602, stand: 6, standS: 0.35 });

/**
 * Which of Golden Gate Park's trees the game's own groves (waterfront/golden-gate-park/groves.js,
 * run in Node on the pack's grove trees: tools/game-groves.mjs) draw near as the eye walks
 * GROVES_WALK: the rule; the trees within reach of the walk [x, centre (the height their distance is
 * taken to), z, whether their variant has a fill]; and each step [x, y, z, seconds], and where the
 * groves bucketed again, the trees at the full model, at the light one, and with their fill (by
 * their place in the list).
 */
export async function exportGrovesReference() {
  const { gameGroves } = await import('./game-groves.mjs');
  const record = JSON.parse(readFileSync(NEAR_TREES_SCENERY, 'utf8')).nearTrees;
  const groves = record?.groves;
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const core = createDriveCore(slice);
  const W = GROVES_WALK, way = core.ways.find((w) => w.id === W.way);
  if (!groves) {
    // (since 24 December the ride after the race goes to Fort Point, waterfront/marina-fare.mjs: the drive reaches no part of
    // Golden Gate Park, so the pack holds none of its trees and there is no walk through them. The rule stays the game's,
    // groves.js's own, for the day a ride goes there again; the kit's replay waits, as the pack's own test does.)
    if (record?.variants && Object.keys(record.variants).some((v) => v.startsWith('park:'))) throw new Error('the pack has the park\'s tree variants but no grove trees: run node visionos/tools/capture-scenery.mjs');
    if (way && way.route.length > W.from) throw new Error(`the ${W.way} way reaches metre ${W.from} of the groves walk, but the pack holds no grove trees: run node visionos/tools/capture-scenery.mjs`);
    const { heroM, nearM, fillM, fillNear, moveM, seconds, centre, foot, fill: { drop, turn, scale } } = groveRule();
    return { rule: { heroM, nearM, fillM, fillNear, moveM, seconds, centre, foot, fill: { drop, turn, scale } }, walk: W,
      skipped: 'the drive reaches no part of Golden Gate Park (since Dec 24 the ride after the race goes to Fort Point: waterfront/marina-fare.mjs)',
      trees: [], species: [], steps: [] };
  }
  const walk = [];
  let seconds = 0;
  for (let s = W.from; s <= W.to; s += W.stepM) {
    const p = way.route.at(s, way.route.lane(s));
    const eye = [+p.x.toFixed(3), +(meshGroundHeight(core.world, p.x, p.z) + BOATS_EYE_M).toFixed(3), +p.z.toFixed(3)];
    seconds += W.stepM / W.speed;
    walk.push([...eye, +seconds.toFixed(3)]);
    if (s === W.standAt) for (let k = 0; k < W.stand; k++) { seconds += W.standS; walk.push([...eye, +seconds.toFixed(3)]); }
  }
  const { rule, heights } = groves;
  const centre = (row) => row[3] + rule.foot + rule.centre * row[7] * heights[row[1]];
  const reach = rule.nearM + 10;
  const kept = groves.trees.map((row, i) => [row, i]).filter(([row]) => walk.some(([x, , z]) => Math.hypot(row[2] - x, row[4] - z) <= reach));
  const index = new Map(kept.map(([, i], k) => [i, k]));
  const game = await gameGroves(groves.trees);
  const steps = [];
  try {
    for (const [x, y, z, t] of walk) {
      if (!game.update([x, y, z], t)) { steps.push([x, y, z, t]); continue; }
      const hero = [], near = [], fill = [];
      for (const d of game.drawn()) {
        const k = index.get(d.row);
        if (k === undefined) throw new Error(`the groves draw ${groves.trees[d.row][0]} near, out of the walk's reach`);
        (d.level === 0 ? hero : near).push(k);
        if (d.fill) fill.push(k);
      }
      steps.push([x, y, z, t, hero.sort((a, b) => a - b), near.sort((a, b) => a - b), fill.sort((a, b) => a - b)]);
    }
  } finally {
    game.done();
  }
  const r4 = (v) => +v.toFixed(4);
  return {
    rule, walk: W,
    trees: kept.map(([row]) => [r4(row[2]), r4(centre(row)), r4(row[4]), record.variants[row[1]]?.fill ? 1 : 0]),
    // (each tree's species, as its variant names it: the thin conifers' fill reaches further)
    species: kept.map(([row]) => groveVariant(row[1])?.species ?? ''),
    steps,
  };
}

export const PARK_LIFE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-park-life.json', import.meta.url);
/**
 * The park life reference's walk: along the park ride's way past Marina Green at the ride's pace,
 * the eye the cab's (BOATS_EYE_M over the road), and the groups kept: the nearest few at the end.
 */
export const PARK_LIFE_WALK = Object.freeze({ way: 'park', from: 260, to: 560, speed: 13, groups: 3 });

/**
 * The park's figures as the game draws them and as the drive lists them: the drive's park life
 * (core/park-life.mjs) and the game's own index.js (tools/game-park-life.mjs) stepped together
 * along PARK_LIFE_WALK on the slice's drawn ground; at its end, the nearest groups as the drive
 * lists them (parkLifeInfo's groups and their poses, as the app reads them) and corners of their
 * parts where the game's figures put them: [group, part (in the group's order), corner (of the
 * shape as park-figures.fcm welds it), x, y, z (the game's world), normal (as its shader turns
 * it), colour (instance colour times vertex colour, in 8-bit sRGB)].
 */
export async function exportParkLifeReference() {
  const { Color, Vector3 } = await import('three');
  const { exportParkLife } = await import('./export-scene.mjs');
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const drive = createDriveCore(slice);
  const ground = (x, z) => meshGroundHeight(drive.world, x, z);
  const core = createParkLife({ ground }), game = await gameParkLife(ground);
  const way = drive.ways.find((w) => w.id === PARK_LIFE_WALK.way).route;
  const step = PARK_LIFE_WALK.speed * DT;
  let ticks = 0, car = null;
  for (let s = PARK_LIFE_WALK.from; s <= PARK_LIFE_WALK.to; s += step) {
    const p = way.at(s, way.lane(s));
    car = { x: p.x, z: p.z, speed: PARK_LIFE_WALK.speed };
    const eye = { x: p.x, y: ground(p.x, p.z) + BOATS_EYE_M, z: p.z };
    core.step(DT, eye, car);
    game.update(DT, eye, car);
    ticks++;
  }
  // (the drive's parts are the game's, shape by shape in its drawing order)
  const want = game.figures(), got = coreFigureParts(core, PARK_SHAPES, PARK_PART);
  for (const k of PARK_SHAPES) {
    if (want[k].count !== got[k].length) throw new Error(`the game draws ${want[k].count} of park shape ${k}, the drive ${got[k].length}`);
    got[k].forEach((part, i) => {
      const m = want[k].matrices.subarray(i * 16, i * 16 + 16);
      const ref = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10], m[12], m[13], m[14]];
      if (ref.some((v, j) => Math.abs(v - part[j]) > 1e-3)) throw new Error(`park shape ${k} ${i}: the drive's part is not the game's`);
    });
  }
  // (the game's instance of each of the drive's parts: its shape's count so far, in drawing order)
  const info = core.info(), packed = core.packed();
  const instance = new Map(), seen = Object.fromEntries(PARK_SHAPES.map((k) => [k, 0]));
  const offsets = new Map();
  let o = 0;
  for (const g of info.groups) { offsets.set(g.id, o); for (const m of g.members) o += m.length * PARK_PART; }
  for (const live of core.groups.filter((g) => g.live).sort((a, b) => a.d - b.d)) {
    const g = info.groups.find((x) => x.id === live.id);
    if (!g) continue;
    let k = 0;
    for (const member of g.members) for (const [shape] of member) {
      const at = offsets.get(g.id) + k * PARK_PART;
      if (!packed.subarray(at, at + PARK_PART).every((n) => n === 0)) instance.set(`${g.id}:${k}`, seen[PARK_SHAPES[shape]]++);
      k++;
    }
  }
  const kept = [...info.groups].sort((a, b) => core.groups[a.id].d - core.groups[b.id].d).slice(0, PARK_LIFE_WALK.groups);
  const file = readFCMesh(exportParkLife().file);
  const shape = (k) => file.part(file.header.nodes.find((n) => n.name === `park-figure:${k}`).parts[0]);
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const corners = [], poses = [];
  kept.forEach((g, gi) => {
    const from = offsets.get(g.id), count = g.members.reduce((n, m) => n + m.length, 0);
    poses.push(...Array.from(packed.subarray(from, from + count * PARK_PART), r6));
    const parts = g.members.flat();
    parts.forEach(([shapeIndex], k) => {
      const i = instance.get(`${g.id}:${k}`);
      if (i === undefined || k % 5) return;
      const key = PARK_SHAPES[shapeIndex], geo = shape(key), n = geo.positions.length / 3;
      const m = want[key].matrices.subarray(i * 16, i * 16 + 16), c = want[key].colours.subarray(i * 3, i * 3 + 3);
      const X = [m[0], m[1], m[2]], Y = [m[4], m[5], m[6]], Z = [m[8], m[9], m[10]];
      const dot = (a) => a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
      for (const v of [0, Math.floor(n / 2), n - 1]) {
        const p = new Vector3(geo.positions[v * 3], geo.positions[v * 3 + 1], geo.positions[v * 3 + 2]).applyMatrix4({ elements: m });
        // (three's defaultnormal_vertex for instancing: the normal over each column's squared length, then the columns)
        const a = geo.normals[v * 3] / dot(X), b = geo.normals[v * 3 + 1] / dot(Y), d = geo.normals[v * 3 + 2] / dot(Z);
        const nrm = new Vector3(X[0] * a + Y[0] * b + Z[0] * d, X[1] * a + Y[1] * b + Z[1] * d, X[2] * a + Y[2] * b + Z[2] * d).normalize();
        const seen8 = new Color(...[0, 1, 2].map((j) => Math.min(1, Math.max(0, c[j] * geo.colors[v * 3 + j])))).convertLinearToSRGB();
        corners.push([gi, k, v, r6(p.x), r6(p.y), r6(p.z), r6(nrm.x), r6(nrm.y), r6(nrm.z), ...[seen8.r, seen8.g, seen8.b].map((x) => Math.round(x * 255))]);
      }
    });
  });
  const roundGroup = (g) => ({ ...g, members: g.members.map((m) => m.map(([shape, r, gg, b]) => [shape, r, gg, b])) });
  // The props this frame, as the drive packs them, and corners of each where the game's own instanced
  // meshes put them (its instance matrix on the kind's shape; the colour its vertex colour times the
  // instance's, in sRGB; the board's, bubbles' and strings' colours are their finishes': -1)
  const placed = game.props(), propsPacked = core.propsPacked(), propCorners = [], seenKind = {};
  const propShape = (kind) => file.part(file.header.nodes.find((n) => n.name === `park-prop:${kind}`).parts[0]);
  for (let i = 0; i < propsPacked.length / PARK_PROP; i++) {
    const kind = PARK_PROPS[propsPacked[i * PARK_PROP]];
    const at = seenKind[kind] = (seenKind[kind] ?? -1) + 1;
    if (kind === 'string') continue;
    const geo = propShape(kind), n = geo.positions.length / 3, w = placed[kind];
    const m = w.matrices.subarray(at * 16, at * 16 + 16), c = w.colours ? w.colours.subarray(at * 3, at * 3 + 3) : [1, 1, 1];
    const X = [m[0], m[1], m[2]], Y = [m[4], m[5], m[6]], Z = [m[8], m[9], m[10]];
    const dot = (a) => a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
    for (const v of [0, Math.floor(n / 3), Math.floor((2 * n) / 3), n - 1]) {
      const p = new Vector3(geo.positions[v * 3], geo.positions[v * 3 + 1], geo.positions[v * 3 + 2]).applyMatrix4({ elements: m });
      const a = geo.normals[v * 3] / dot(X), b = geo.normals[v * 3 + 1] / dot(Y), d = geo.normals[v * 3 + 2] / dot(Z);
      const nrm = new Vector3(X[0] * a + Y[0] * b + Z[0] * d, X[1] * a + Y[1] * b + Z[1] * d, X[2] * a + Y[2] * b + Z[2] * d).normalize();
      let rgb = [-1, -1, -1];
      if (geo.colors) {
        const seen8 = new Color(...[0, 1, 2].map((j) => Math.min(1, Math.max(0, c[j] * geo.colors[v * 3 + j])))).convertLinearToSRGB();
        rgb = [seen8.r, seen8.g, seen8.b].map((x) => Math.round(x * 255));
      }
      propCorners.push([i, v, r6(p.x), r6(p.y), r6(p.z), r6(nrm.x), r6(nrm.y), r6(nrm.z), ...rgb]);
    }
  }
  if (propCorners.length < 40) throw new Error(`only ${propCorners.length} prop corners at the reference's frame`);
  return {
    source: PARK_LIFE_FILE, walk: PARK_LIFE_WALK, ticks, eye: [r6(car.x), r6(car.z)],
    info: { shapes: PARK_SHAPES, hair: PARK_HAIR, part: PARK_PART, props: PARK_PROPS, prop: PARK_PROP, version: info.version, groups: kept.map(roundGroup) },
    poses, corners,
    props: { poses: Array.from(propsPacked, r6), corners: propCorners },
  };
}

export const KITES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-kites.json', import.meta.url);
/** The kites' reference frame: the page's clock (s) at the update, and the viewer (over the Green, within its reach). */
export const KITES_FRAME = Object.freeze({ time: 47.3, viewer: Object.freeze({ x: -3600, z: -1100 }) });

/**
 * Marina Green's kites as the game draws them and as the drive places them: the drive's kites
 * (core/kites.mjs) and the game's own createKites (tools/game-kites.mjs) updated at KITES_FRAME's
 * time on the slice's road ground; the drive's pieces (kitesPacked) and, where the game's meshes put
 * them: corners of each kite ([piece, corner (of the shape as kites.fcm welds it), x, y, z, normal,
 * colour (8-bit sRGB)]), the tails' corners where a piece meets one of the game's nodes ([piece,
 * corner, x, y, z, colour]), each cord's ends where the game's line segment runs ([piece, end, x, y,
 * z]) and corners of the stakes ([corner, x, y, z, normal, colour]).
 */
export async function exportKitesReference() {
  const { Color, Vector3, Matrix3, Matrix4 } = await import('three');
  const { exportKites } = await import('./export-scene.mjs');
  const { createKites, KITE_KINDS, KITE_PART, KITE_SEGMENTS, KITE_TAIL_NODES, STAKES_ORIGIN, kiteTails } = await import('../core/kites.mjs');
  const { gameKites } = await import('./game-kites.mjs');
  const { roadGround } = await import('../../waterfront/crossings/streets.mjs');
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const drive = createDriveCore(slice);
  const ground = (x, z) => roadGround(drive.world, x, z);
  const core = createKites({ ground }), game = await gameKites(ground);
  core.step(KITES_FRAME.time, KITES_FRAME.viewer);
  game.update(KITES_FRAME.time);
  const packed = core.packed(), g = game.frame();
  const file = readFCMesh((await exportKites(slice)).file);
  const shape = (kind) => file.part(file.header.nodes.find((n) => n.name === `kite-piece:${kind}`).parts[0]);
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const srgb8 = (c) => { const s = new Color(...c.map((v) => Math.min(1, Math.max(0, v)))).convertLinearToSRGB(); return [s.r, s.g, s.b].map((x) => Math.round(x * 255)); };
  const n = packed.length / KITE_PART, kindOf = (i) => KITE_KINDS[packed[i * KITE_PART]];
  // (each kite: the game's mesh matrix on its shape, the normal by the matrix's normal matrix)
  const kites = [];
  g.kites.forEach((k, i) => {
    if (kindOf(i) !== `kite-${i}`) throw new Error(`the drive's piece ${i} is not kite ${i}`);
    const geo = shape(`kite-${i}`), count = geo.positions.length / 3, m = new Matrix4().fromArray(k.matrix), nm = new Matrix3().getNormalMatrix(m);
    for (const v of [0, Math.floor(count / 3), Math.floor((2 * count) / 3), count - 1]) {
      const p = new Vector3(geo.positions[v * 3], geo.positions[v * 3 + 1], geo.positions[v * 3 + 2]).applyMatrix4(m);
      const nrm = new Vector3(geo.normals[v * 3], geo.normals[v * 3 + 1], geo.normals[v * 3 + 2]).applyMatrix3(nm).normalize();
      kites.push([i, v, r6(p.x), r6(p.y), r6(p.z), r6(nrm.x), r6(nrm.y), r6(nrm.z), ...srgb8([0, 1, 2].map((j) => geo.colors[v * 3 + j]))]);
    }
  });
  // (the tails: the game's strip holds two corners a node, up and down its half width, in its node's
  // colour; a piece that starts at a node has its corners at u 0 there, one that ends at a node at u 1)
  const ribbon = shape('tail'), cornerAt = (u, w) => {
    for (let v = 0; v < ribbon.positions.length / 3; v++) if (ribbon.positions[v * 3] === u && ribbon.positions[v * 3 + 1] === w) return v;
    throw new Error(`the tail's piece has no corner at ${u}, ${w}`);
  };
  const tails = [];
  let piece = g.kites.length;
  if (kindOf(piece) !== 'tail') throw new Error('the drive\'s tails do not follow its kites');
  kiteTails().forEach((tail, t) => {
    const at = (j, side) => (t * KITE_TAIL_NODES * 2 + j * 2 + side) * 3;
    const strip = (j, side) => g.tails.slice(at(j, side), at(j, side) + 3);
    const colour = (j) => srgb8(g.tailColours.slice(at(j, 0), at(j, 0) + 3));
    for (let j = 0; j + 1 < KITE_TAIL_NODES; j++) {
      const split = tail.colours[j] !== tail.colours[j + 1];
      const ends = split ? [[piece, j, 0], [piece + 1, j + 1, 1]] : [[piece, j, 0], [piece, j + 1, 1]];
      for (const [p, node, u] of ends) for (const [side, w] of [[0, 1], [1, -1]]) tails.push([p, cornerAt(u, w), ...strip(node, side).map(r6), ...colour(node)]);
      piece += split ? 2 : 1;
    }
  });
  if (kindOf(piece - 1) !== 'tail' || kindOf(piece) !== 'line') throw new Error('the drive\'s tail pieces are not the game\'s tails');
  // (the lines: each segment's two ends, as the game's line segments hold them)
  const lines = [];
  for (let s = 0; s < g.kites.length * KITE_SEGMENTS; s++, piece++) {
    if (kindOf(piece) !== 'line') throw new Error(`the drive's piece ${piece} is not a cord`);
    for (const end of [0, 1]) lines.push([piece, end, ...g.lines.slice(s * 6 + end * 3, s * 6 + end * 3 + 3).map(r6)]);
  }
  // (the stakes: the game's own geometry, in the world; a corner of the drive's shape is that point less STAKES_ORIGIN)
  if (kindOf(piece) !== 'stakes' || piece + 1 !== n) throw new Error('the drive\'s last piece is not the stakes');
  const made = game.stakes().geometry, stakeGeo = made.index ? made.toNonIndexed() : made;
  const sp = stakeGeo.attributes.position, sn = stakeGeo.attributes.normal, sc = stakeGeo.attributes.color, stakeShape = shape('stakes');
  const stakes = [];
  for (const i of [0, Math.floor(sp.count / 3), Math.floor((2 * sp.count) / 3), sp.count - 1]) {
    const local = [sp.getX(i) - STAKES_ORIGIN[0], sp.getY(i) - STAKES_ORIGIN[1], sp.getZ(i) - STAKES_ORIGIN[2]];
    let v = -1, best = Infinity;
    for (let k = 0; k < stakeShape.positions.length / 3; k++) {
      const d = Math.hypot(stakeShape.positions[k * 3] - local[0], stakeShape.positions[k * 3 + 1] - local[1], stakeShape.positions[k * 3 + 2] - local[2])
        + Math.hypot(stakeShape.normals[k * 3] - sn.getX(i), stakeShape.normals[k * 3 + 1] - sn.getY(i), stakeShape.normals[k * 3 + 2] - sn.getZ(i));
      if (d < best) { best = d; v = k; }
    }
    if (best > 1e-3) throw new Error(`the stakes' shape has no corner at the game's corner ${i}`);
    stakes.push([v, r6(sp.getX(i)), r6(sp.getY(i)), r6(sp.getZ(i)), r6(sn.getX(i)), r6(sn.getY(i)), r6(sn.getZ(i)), ...srgb8([sc.getX(i), sc.getY(i), sc.getZ(i)])]);
  }
  return {
    source: 'waterfront/marina-boulevard/index.js createKites', frame: KITES_FRAME,
    info: core.info(), pieces: Array.from(packed, r6), kites, tails, lines, stakes,
  };
}

export const TURF_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-turf.json', import.meta.url);
/** Every this many corners of the blades' frame is held whole (the rest by their sums). */
const TURF_SAMPLE = 397;

/**
 * The grass blades near the cab: what the game's own blade field keeps in its page at the capture's
 * points along the ways (capture-turf-tufts.mjs: how many, the digest of their ranks in its order, the
 * sums of their places), and one frame of blades at the point with the most, as the game's vertex shader
 * places them (core/grass-blades.mjs on the game's field run in Node on the scene's tufts,
 * tools/game-blades.mjs): the eye, the mesh's origin, the counts and sums of the corners, and every
 * TURF_SAMPLE-th corner whole [corner, x, y, z (from the origin), nx, ny, nz, u, v]; the first triangles' corners.
 */
export async function exportTurfReference() {
  const { readTurf, TUFT_STRIDE } = await import('./capture-turf-tufts.mjs');
  const { exportGrass } = await import('./grass-scene.mjs');
  const { gameBladeField } = await import('./game-blades.mjs');
  const { tuftBlades, clumpBlades } = await import('../core/grass-blades.mjs');
  const { record, rasters } = readTurf();
  const made = exportGrass(), grass = made.view;
  const bin = made.files.find(([name]) => name === grass.tufts.file)[1];
  // (each tuft of the scene by its place, x, z and rank, as the game's field hands them over)
  const at = new Map();
  for (let i = 0; i < grass.tufts.count; i++) at.set(`${bin.readFloatLE(i * 28)},${bin.readFloatLE(i * 28 + 8)},${bin.readFloatLE(i * 28 + 12)}`, i);
  const points = record.reference.points.map((p) => ({ way: p.way, s: p.s, lateral: p.lateral, x: p.x, z: p.z, heading: p.heading, tufts: p.tufts, digest: p.digest, sumX: p.sumX, sumZ: p.sumZ }));
  const best = points.reduce((a, b) => (b.tufts > a.tufts ? b : a));
  const game = await gameBladeField(rasters, record.lookLevel);
  let generated = -1;
  for (let k = 0; k < 1000; k++) { game.update({ x: best.x, z: best.z, heading: best.heading }, 0, 1.2); const g = game.field.info().generated; if (g === generated) break; generated = g; }
  const kept = game.frame(), n = kept.length / TUFT_STRIDE;
  if (n !== best.tufts) throw new Error(`the game's field in Node keeps ${n} tufts at ${best.way} ${best.s}, its page ${best.tufts}`);
  let groundY = 0;
  for (let i = 0; i < n; i++) groundY += kept[i * TUFT_STRIDE + 1] / n;
  const eye = [best.x + 0.37, groundY + 1.2, best.z - 0.21], grid = 64;
  const origin = [Math.round(best.x / grid) * grid, Math.round(groundY / grid) * grid, Math.round(best.z / grid) * grid];
  const blades = clumpBlades(record.geometry), { variations: V, rows: T, width: W } = grass.picture, spec = record.spec;
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const sums = [0, 0, 0, 0, 0, 0, 0, 0], samples = [], triangles = [];
  let corners = 0, drawn = 0, front = 0, indices = 0;
  for (let i = 0; i < n; i++) {
    const tuft = kept.subarray(i * TUFT_STRIDE, (i + 1) * TUFT_STRIDE);
    const index = at.get(`${tuft[0]},${tuft[2]},${tuft[6]}`);
    if (index === undefined) throw new Error('a tuft the game\'s field keeps is not one of the scene\'s');
    const leaf = bin[index * 28 + 27];
    const made = tuftBlades(tuft, blades, { focus: { x: best.x, z: best.z, heading: best.heading }, seconds: 0, eye, keep: [spec.near, spec.power, spec.radius] });
    made.forEach((b, k) => {
      if (b.height < 0.002) return;
      drawn++;
      if (b.front) front++;
      const first = corners, u = (leaf * V + Math.min(V - 1, Math.floor(b.variation * V)) + 0.5) / W;
      for (let c = 0; c < b.t.length; c++, corners++) {
        const p = [b.positions[c * 3] - origin[0], b.positions[c * 3 + 1] - origin[1], b.positions[c * 3 + 2] - origin[2]];
        const v = 1 - (0.5 + b.t[c] * (T - 1)) / T;
        [...p, ...b.normal, u, v].forEach((x, a) => { sums[a] += x; });
        if (corners % TURF_SAMPLE === 0) samples.push([corners, ...p.map(r6), ...b.normal.map(r6), r6(u), r6(v)]);
      }
      const tri = blades[k].triangles;
      for (let t = 0; t + 2 < tri.length; t += 3, indices += 3) {
        if (triangles.length < 60) triangles.push(first + tri[t], first + (b.front ? tri[t + 1] : tri[t + 2]), first + (b.front ? tri[t + 2] : tri[t + 1]));
      }
    });
  }
  return {
    source: 'waterfront/landscape/blades.js createBladeField in the game\'s page (capture-turf-tufts.mjs) and its vertex shader (core/grass-blades.mjs)',
    points,
    frame: { point: best, eye: eye.map((v) => r6(v)), origin, tufts: n, blades: drawn, front, corners, indices, sums: sums.map(r6), samples, triangles },
  };
}

export const THATCH_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-thatch.json', import.meta.url);
/** Every this many metres along the drive's ways a cab place is tried; a corner sampled whole every THATCH_SAMPLE. */
const THATCH_STEP_M = 25;
const THATCH_SAMPLE = 211;

/**
 * The coastal lawns' darker thatch among the blades near the cab (core/thatch-shade.mjs thatchMesh on the
 * exported scene's thatch.bin: run export-scene.mjs first): at the busiest cab place along the drive's
 * ways and five more spread along those with any of it, each site's layer about the place's 64 m origin:
 * its counts, the sums of its corners' x, y, z (from the origin), normals' x, y, z and u, v, every
 * THATCH_SAMPLE-th corner whole [corner, x, y, z, nx, ny, nz, u, v] and its first triangles.
 */
export async function exportThatchReference() {
  const { SCENE_DIR } = await import('./export-scene.mjs');
  const { decodeThatch } = await import('./thatch-scene.mjs');
  const { thatchMesh } = await import('../core/thatch-shade.mjs');
  const dir = SCENE_DIR('embarcadero'), scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
  if (!scene.thatch) throw new Error('the scene has no thatch: run node visionos/tools/export-scene.mjs');
  const sites = decodeThatch(scene.thatch, readFileSync(new URL(scene.thatch.data.file, dir)));
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8')), core = createDriveCore(slice);
  const r6 = (v) => Math.round(v * 1e6) / 1e6, grid = 64, radius = scene.thatch.radius;
  const tried = [];
  for (const way of core.ways) for (let s = way.from; s <= way.to; s += THATCH_STEP_M) {
    const p = way.route.at(s, 0);
    const triangles = sites.reduce((n, site) => n + thatchMesh(site, p.x, p.z, { radius }).indices.length / 3, 0);
    if (triangles) tried.push({ way: way.id, s, x: r6(p.x), z: r6(p.z), triangles });
  }
  if (!tried.length) throw new Error('no place along the ways has the thatch layer near it');
  const best = tried.reduce((a, b) => (b.triangles > a.triangles ? b : a));
  const picks = [best, ...Array.from({ length: 5 }, (_, k) => tried[Math.floor(((k + 0.5) * tried.length) / 5)]).filter((p) => p !== best)];
  const points = picks.map((p) => {
    const origin = [Math.round(p.x / grid) * grid, 0, Math.round(p.z / grid) * grid];
    const layers = [];
    for (const site of sites) {
      const m = thatchMesh(site, p.x, p.z, { radius, origin });
      if (!m.indices.length) continue;
      const sums = [0, 0, 0, 0, 0, 0, 0, 0], samples = [];
      for (let c = 0; c < m.positions.length / 3; c++) {
        const row = [m.positions[c * 3], m.positions[c * 3 + 1], m.positions[c * 3 + 2], m.normals[c * 3], m.normals[c * 3 + 1], m.normals[c * 3 + 2], m.uvs[c * 2], m.uvs[c * 2 + 1]];
        row.forEach((v, a) => { sums[a] += v; });
        if (c % THATCH_SAMPLE === 0) samples.push([c, ...row.map(r6)]);
      }
      layers.push({ id: site.id, material: site.material, corners: m.positions.length / 3, indices: m.indices.length, sums: sums.map(r6), samples, triangles: m.indices.slice(0, 90) });
    }
    return { way: p.way, s: p.s, x: p.x, z: p.z, origin, layers };
  });
  return {
    source: 'waterfront/landscape/coastal-shader.mjs amongBlades as core/thatch-shade.mjs lays it over the lawn (thatchMesh on the scene\'s thatch.bin)',
    radius, places: tried.length, points,
  };
}

export const TRAIL_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-trail-life.json', import.meta.url);
/** The joints the trail's reference gives: the top (the pelvis), the spine, the head, a hand and a foot each side. */
const TRAIL_JOINTS = Object.freeze(['Bip01_Pelvis', 'Bip01_Spine', 'Bip01_Head', 'Bip01_L_Hand', 'Bip01_R_Hand', 'Bip01_L_Foot', 'Bip01_R_Foot']);

/**
 * The Marina trail's cyclists as the game poses them (bikes.js createBicycle `pose`, its own bikes
 * built in Node by tools/game-trail-life.mjs gameCyclists), for TrailRidersTests: for each body and
 * a dozen phases and rolls, some joints' places in the bike's frame ([joint, 16 numbers,
 * column-major]), the helmet's place, the pedals', the cranks' and wheels' turns, and skinned
 * vertices ([part, vertex, x, y, z]: three's SkinnedMesh at that pose), which the kit's
 * CyclistPose and SkinFile.skinned give from the scene's pedalling keys and skins; and a packed list
 * of bikes as the drive's core tells them (core/trail-life.mjs), with what each row says.
 */
export async function exportTrailLifeReference() {
  const { gameCyclists } = await import('./game-trail-life.mjs');
  const { createTrailLife, TRAIL_ROW } = await import('../core/trail-life.mjs');
  const { TRAIL_LIFE_CORE, SCENE_DIR } = await import('./export-scene.mjs');
  const { prototypes, bikes } = await gameCyclists(2);
  const r9 = (v) => Math.round(v * 1e9) / 1e9;
  const poses = [];
  for (let n = 0; n < 2; n++) {
    const bike = bikes[n], meshes = [];
    // (bikes.js createBicycle: the frame, wheels, cranks and pedals in a `machine` group, then the contact shadow, the rider's body and the helmet)
    if (!bike.group.children.some((c) => c.getObjectByName?.('Bip01_Pelvis') && c.children[0] !== undefined)) throw new Error('the bike has no body');
    bike.group.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
    const bones = meshes[0].skeleton.bones;
    for (let k = 0; k < 12; k++) {
      const phase = k * 0.83 - 3.1 + n * 0.27, roll = k * 2.3 - 5;
      bike.pose(phase, roll);
      bike.group.updateMatrixWorld(true);
      const joints = TRAIL_JOINTS.map((name) => {
        const j = bones.findIndex((b) => b.name === name);
        if (j < 0) throw new Error(`the cyclist has no ${name}`);
        return [j, ...bones[j].matrixWorld.elements.map(r9)];
      });
      const vertices = [];
      meshes.forEach((m, part) => {
        const count = m.geometry.attributes.position.count;
        for (const v of [0, Math.floor(count / 3), Math.floor((2 * count) / 3), count - 1]) {
          const p = m.getVertexPosition(v, m.position.clone()).applyMatrix4(m.matrixWorld);
          vertices.push([part, v, r9(p.x), r9(p.y), r9(p.z)]);
        }
      });
      const [machine, , , helmet] = bike.group.children;
      const [, front, back, cranks, left, right] = machine.children;
      if (machine.position.lengthSq() !== 0 || machine.rotation.x || machine.rotation.y || machine.rotation.z) throw new Error('the bike\'s machine no longer stands at the bike\'s own place');
      poses.push({
        body: n, phase, roll, joints, vertices,
        helmet: helmet.position.toArray().map(r9), pedals: [left, right].map((p) => p.position.toArray().map(r9)),
        turns: { wheels: [front.rotation.x, back.rotation.x], cranks: cranks.rotation.x },
      });
    }
    if (prototypes[n].clip.name !== 'Pedal') throw new Error('the cyclists pedal by another clip');
  }
  // (the drive's riders a minute on, the eye by the trail's start: the bikes as the core packs them)
  const record = JSON.parse(readFileSync(new URL(TRAIL_LIFE_CORE, SCENE_DIR('embarcadero')), 'utf8'));
  const life = createTrailLife(record);
  const start = life.trail.at(200, 8), car = { x: start.x, z: start.z, heading: 0, speed: 0 };
  for (let t = 0; t < 3600; t++) life.step(1 / 60, car, car, []);
  const packed = Array.from(life.packed());
  if (!packed.length) throw new Error('no bikes near the trail\'s start a minute on');
  // (a rider thrown off: the second bike at the frame's origin, unturned, its rider knocked from behind at 9 m/s and the fall
  // run to its end by tumble.mjs (the game's), drawn by bikes.js `fallen` beside the drive's fall on the record's skeleton,
  // core/trail-falls.mjs: the first tick of each of the fall's phases and a few between)
  const { createTrailFalls } = await import('../core/trail-falls.mjs');
  const { knockOver, stepTumble } = await import('../../waterfront/promenade/tumble.mjs');
  const falls = createTrailFalls(record.bodies), fallPhase = 1.7, place = 1, thrown = bikes[place], step = 1 / 60;
  thrown.group.position.set(0, 0, 0); thrown.group.rotation.y = 0; thrown.pose(fallPhase, 0.4);
  falls.riding(place, 0, 0, 0, 0, fallPhase);
  const rider = { id: 907001, type: 'cyclist', knockable: true, rides: true, v: 0, x: 0, y: 0, z: 0, heading: 0, pointsNow: thrown.points };
  knockOver(rider, { x: 0.9, z: 2.4, heading: 0, speed: 9 }, 0);
  const env = { height: () => 0, wall: () => false, car: { x: -40, z: 2.4, heading: 0, speed: 0 }, player: null, back: true, tick: 0 };
  const skinned = [];
  thrown.group.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  const thrownBones = skinned[0].skeleton.bones, samples = [], seen = new Set();
  for (let tick = 0; rider.fall && tick < 1800; tick++) {
    thrown.fallen(rider, 0, step);
    falls.fallen(place, rider, 0, 0, 0, 0, fallPhase, step);
    const phase = rider.fall.phase;
    if (!seen.has(phase) || tick === 30 || tick === 90 || tick === 200) {
      seen.add(phase);
      thrown.group.updateMatrixWorld(true);
      const [machine, , , helmet] = thrown.group.children;
      samples.push({
        tick, phase, packed: falls.pack(place, []).map(r9), tilt: machine.rotation.z, machine: machine.position.toArray(),
        helmet: helmet.position.toArray().map(r9), helmetTurn: helmet.quaternion.toArray().map(r9),
        joints: TRAIL_JOINTS.map((name) => { const j = thrownBones.findIndex((b) => b.name === name); return [j, ...thrownBones[j].matrixWorld.elements.map(r9)]; }),
      });
    }
    env.tick++;
    stepTumble(rider, env);
  }
  if (rider.fall || !['air', 'lie', 'up', 'mood', 'back'].every((p) => seen.has(p))) throw new Error('the thrown rider\'s fall no longer runs from the throw to the walk back');
  return {
    source: 'waterfront/marina-trail/bikes.js createBicycle pose and fallen, view.js createTrailLife update (core/trail-life.mjs, core/trail-falls.mjs)',
    poses, packed, row: TRAIL_ROW,
    falls: { place, body: place % 2, phase: fallPhase, samples },
  };
}

export const CABLE_CARS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-cable-cars.json', import.meta.url);
/**
 * The cable cars: the raw calls after which the bridge's cars and crews are recorded, and the ticks
 * of index.js's own line (run on the whole city beside the core's service from the slice) at which
 * its draw is recorded for three viewers: by the Hyde & Beach table, by the Powell & Market table,
 * and at Hyde St and Bay St, where the course crosses the line (a car comes down Hyde St to it by tick 7,800).
 */
export const REFERENCE_CABLE_CARS = Object.freeze({ calls: Object.freeze([1, 600, 1800]), ticks: Object.freeze([1, 181, 600, 1500, 2700, 5400, 7800]) });

/**
 * The Powell–Hyde cable cars: what the bridge hands the app after REFERENCE_CABLE_CARS.calls raw
 * calls with the pedals up (each car's packed pose, the decks and crews), and what the game's own
 * index.js draw drew at REFERENCE_CABLE_CARS.ticks for each viewer (as cable-cars.spec-node.mjs
 * runs it: the game's line and the core's service in step, no traffic, the game's signals): the
 * cars' packed poses and crews the core had then, how many cars it drew whole and far and with each
 * board, its decks' turn, and every figure it drew (standing 0 or seated 1, its instance matrix
 * column by column, its clothes' and skin's colours in linear light).
 */
export async function exportCableCarsReference() {
  const T = await import('three');
  const { loadWorld } = await import('../../waterfront/world.mjs');
  const { roadGround } = await import('../../waterfront/crossings/streets.mjs');
  const { createCablecars } = await import('../../waterfront/cable-car/index.js');
  const turnaroundSite = await import('../../waterfront/hyde-pier/turnaround-site.mjs');
  const { signalAspect } = await import('../../src/sim/traffic-signals.ts');
  const { restoreCableLine, createCableCars } = await import('../core/cable-cars.mjs');
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const bridge = createBridge(sliceText);
  const calls = [];
  let call = 0;
  for (const at of REFERENCE_CABLE_CARS.calls) {
    while (call < at) { bridge.tick(MODES.raw, 0, 0, 0, 0, 0); call++; }
    calls.push({ call, cars: Array.from(bridge.cableCarPoses()), crew: Array.from(bridge.cableCarCrew()) });
  }
  const read = (file) => readFileSync(new URL(`../../public/tiles/sf/${file}`, import.meta.url));
  const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const ground = (x, z) => roadGround(loaded.world, x, z);
  const line = restoreCableLine(JSON.parse(sliceText).cableCars);
  const service = createCableCars(line, { ground });
  const scene = new T.Scene(), drawn = createCablecars(scene, { roads: loaded.roads, ground, site: turnaroundSite, quality: 'high' });
  const group = scene.children[0];
  const hyde = line.route.tables.find((t) => t.id === 'hyde'), powell = line.route.tables.find((t) => t.id === 'powell');
  const hydeBay = line.route.crossings.find((c) => c.street === 'Hyde St' && c.cross === 'Bay St' && c.s > line.route.outbound);
  const viewers = [{ x: hyde.x + 12, z: hyde.z - 6 }, { x: powell.x - 9, z: powell.z + 14 }, { x: hydeBay.x, z: hydeBay.z }];
  const last = REFERENCE_CABLE_CARS.ticks.at(-1), views = [];
  const m = new T.Matrix4(), m2 = new T.Matrix4();
  for (let t = 1; t <= last; t++) {
    const aspect = (node, edge) => signalAspect(loaded.intersections.controls, node, edge, t);
    drawn.update({ dt: DT, vehicles: [], people: [], aspect, driven: null });
    service.update({ dt: DT, vehicles: [], people: [], tick: t });
    service.view(viewers[0], DT);
    const take = REFERENCE_CABLE_CARS.ticks.includes(t);
    const cars = take ? Array.from(service.packed()) : null, crew = take ? Array.from(service.crew()) : null;
    viewers.forEach((v, k) => {
      drawn.view(v, k === 0 ? DT : 0);
      if (!take) return;
      if (JSON.stringify(service.state) !== JSON.stringify(drawn.state)) throw new Error(`the core's service left the game's at tick ${t}`);
      const people = [];
      for (const [kind, clothes, skin] of [[0, 9, 10], [1, 11, 12]]) {
        const cl = group.children[clothes], sk = group.children[skin];
        for (let i = 0; i < cl.count; i++) {
          cl.getMatrixAt(i, m); sk.getMatrixAt(i, m2);
          people.push([kind, ...m.elements.map(r6), ...Array.from(cl.instanceColor.array.slice(i * 3, i * 3 + 3)).map(r6), ...Array.from(sk.instanceColor.array.slice(i * 3, i * 3 + 3)).map(r6)]);
        }
      }
      views.push({
        tick: t, viewer: [v.x, v.z], cars, crew,
        drawn: { near: group.children[3].count, far: group.children[8].count, boards: [group.children[6].count, group.children[7].count], decks: [group.children[1].rotation.y, group.children[2].rotation.y].map(r6) },
        people,
      });
    });
  }
  return { source: 'waterfront/cable-car/index.js createCablecars draw, core/cable-cars.mjs', person: ['kind', 'matrix 16', 'clothes rgb', 'skin rgb'], calls, views };
}

export const CABLE_SOUNDS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-cable-sounds.json', import.meta.url);
/**
 * The cable cars' sounds: the raw calls over which the bridge's bells and crossings are recorded,
 * and where the game's audio is listened to from for each: on the source, then further off (in the
 * game's metres from the car, some up or down a hill), out past the clatter's earshot (80 m) and
 * the bell's (170 m); and the distances from the line the hum is set for.
 */
export const REFERENCE_CABLE_SOUNDS = Object.freeze({
  calls: 3600,
  listeners: Object.freeze([[0, 0, 0], [2, 0, 2], [5, 1, 3], [0, 0, 9], [20, 3, -12], [60, 0, 40], [79.5, 0, 0], [100, 0, 100], [0, -30, 165], [171, 0, 0]]),
  tracks: Object.freeze([0, 2, 4, 5, 12, 30, 44.9, 45, 60]),
});

/**
 * The Powell–Hyde cable cars' sounds: the 'cable' events the bridge hands the app over
 * REFERENCE_CABLE_SOUNDS.calls raw calls with the pedals up (and a few made up at the edges of the
 * game's rules: a clatter at and just over its least speed, a bell rung once and six times), and
 * what the game's own waterfront/cable-car/audio.js frame() schedules for each, heard from each of
 * REFERENCE_CABLE_SOUNDS.listeners: every bell strike and wheel burst (the sound bank's 'bell' and
 * 'track' clips, as the game plays them once the bank has decoded), when after the frame (s) and at
 * what level; and the level of the hum's loop (the bank's 'cable') for each distance from the line.
 */
export async function exportCableSoundsReference() {
  const { createCableAudio } = await import('../../waterfront/cable-car/audio.js');
  const { soundBank } = await import('../../waterfront/sound-bank.mjs');
  const bridge = createBridge(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const events = [];
  for (let call = 1; call <= REFERENCE_CABLE_SOUNDS.calls; call++) {
    bridge.tick(MODES.raw, 0, 0, 0, 0, 0);
    for (const event of JSON.parse(bridge.cableCarSounds())) events.push({ call, event });
  }
  const bells = events.filter((e) => e.event.kind === 'bell'), clatters = events.filter((e) => e.event.kind === 'clack');
  if (bells.length < 4 || clatters.length < 4) throw new Error(`too few cable car sounds in ${REFERENCE_CABLE_SOUNDS.calls} calls: ${bells.length} bells, ${clatters.length} crossings`);
  const at = bells[0].event;
  for (const made of [{ kind: 'clack', speed: 0.3 }, { kind: 'clack', speed: 0.31 }, { kind: 'bell', count: 1 }, { kind: 'bell', count: 6 }]) {
    events.push({ call: 0, event: { type: 'cable', kind: made.kind, id: at.id, x: at.x, y: at.y, z: at.z, ...made } });
  }
  // (a context that writes down what the game's audio schedules, and plays nothing; the bank's
  // clips stand in as the game holds them once decoded: the game asks for them by name)
  const log = [];
  let lastGain = null, humVoice = null;
  const param = (value = 0) => ({ value, setValueAtTime(v) { this.value = v; }, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { this.target = v; } });
  const node = (more) => ({ connect: (next) => next, disconnect() {}, ...more });
  const clip = (id) => ({ id, getChannelData: () => new Float32Array(0) });
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 48000,
    createGain() { const g = node({ gain: param(1) }); lastGain = g; return g; },
    createBuffer(channels, length) { const data = new Float32Array(length); return { getChannelData: () => data }; },
    createBiquadFilter() { return node({ type: '', frequency: param(), Q: param() }); },
    createBufferSource() {
      return node({
        buffer: null, loop: false, playbackRate: param(1), stop() {},
        start(when) {
          if (this.buffer?.id === 'cable') humVoice = lastGain;
          else if (this.buffer?.id) log.push([this.buffer.id === 'bell' ? 0 : 1, when, lastGain.gain.value]);
        },
      });
    },
    createOscillator() { return node({ type: '', frequency: param(), stop() {}, start() {} }); },
  };
  for (const id of ['bell', 'track', 'cable']) soundBank(ctx).clips.set(id, clip(id));
  const audio = createCableAudio(ctx, node({}));
  const r9 = (v) => Math.round(v * 1e9) / 1e9;
  const cases = [];
  for (const { call, event } of events) {
    const heard = { ...event, v: event.speed };
    for (const [dx, dy, dz] of REFERENCE_CABLE_SOUNDS.listeners) {
      log.length = 0;
      const listener = { x: event.x + dx, y: event.y + dy, z: event.z + dz };
      audio.frame({ listener, events: [heard], track: Infinity });
      cases.push({ call, event, listener: [listener.x, listener.y, listener.z], plays: log.map(([kind, when, volume]) => [kind, r9(when), r9(volume)]) });
    }
  }
  const humLevels = REFERENCE_CABLE_SOUNDS.tracks.map((track) => {
    audio.frame({ listener: { x: 0, y: 0, z: 0 }, events: [], track });
    return [track, r9(humVoice.gain.target)];
  });
  return {
    source: 'waterfront/cable-car/audio.js createCableAudio frame() playing waterfront/sound-bank.mjs clips, audio-rules.mjs earshotGain; core cableCarSounds',
    play: ['kind (0 a bell strike, 1 a wheel burst)', 'seconds after the frame', 'level'],
    calls: REFERENCE_CABLE_SOUNDS.calls, listeners: REFERENCE_CABLE_SOUNDS.listeners, cases, hum: humLevels,
  };
}

export const GREEN_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-green-visitors.json', import.meta.url);
/** The green's reference: its visits' seed, how long the camera stays and every how many ticks a visitor is sampled. */
export const REFERENCE_GREEN = Object.freeze({ seed: 1, ticks: 60 * 100, every: 41 });
/**
 * Marina Green's visitors (core/green-visitors.mjs) beside the game's own module
 * (waterfront/marina-trail/green-visitors.js run in Node, tools/game-green.mjs) through one visit on
 * the same lawn (GREEN_LAWN): every `every`-th tick one visitor with an activity laid over their
 * clips (taking each in turn), their near row (NEAR_ROW then NEAR_PLAY each), their move (GREEN_MOVE)
 * and where the game's own pose put their bones in the world (GREEN_JOINTS; null for a bone the body
 * has not). The JavaScript pose (tools/near-pose.mjs nearGreen) is held to the game's here too, for
 * the app's GreenPose follows it line for line.
 */
export async function exportGreenReference() {
  const { gameNearBodies, nearCore, writeNearClips, readNearClips } = await import('./game-near-bodies.mjs');
  const { createGreenVisitors, GREEN, GREEN_MOVE } = await import('../core/green-visitors.mjs');
  const { NEAR_ROW, NEAR_PLAY } = await import('../core/near-bodies.mjs');
  const { withGameGreen, GREEN_LAWN, GREEN_JOINTS } = await import('./game-green.mjs');
  const { nearPoser, greenActor, nearGreen, bonePlaces, multiply } = await import('./near-pose.mjs');
  const near = await gameNearBodies();
  const record = nearCore(near), poser = nearPoser(readNearClips(writeNearClips(near)));
  const R = REFERENCE_GREEN, DT = 1 / 60, [cx, cz] = GREEN.centre, view = { x: cx + 40, z: cz + 20 };
  const round = (v) => Math.round(v * 1e9) / 1e9;
  return withGameGreen(async ({ make, settle }) => {
    const game = make(GREEN_LAWN, R.seed), core = createGreenVisitors(GREEN_LAWN, { seed: R.seed, outfits: () => record.green });
    const samples = [], kinds = new Set();
    let worst = 0;
    for (let tick = 0; tick < R.ticks; tick++) {
      game.update(DT, view);
      core.step(view, DT);
      await settle(game);
      if (tick % R.every) continue;
      const moves = core.greenPacked();
      if (!moves.length) continue;
      const count = moves.length / GREEN_MOVE.length, at = (samples.length % count) * GREEN_MOVE.length;
      const move = moves.slice(at, at + GREEN_MOVE.length), id = move[0];
      const packed = core.packed(), rows = [];
      for (let i = 0; i < packed.length;) { const n = packed[i + NEAR_ROW.length - 1]; rows.push(packed.slice(i, i + NEAR_ROW.length + n * NEAR_PLAY.length)); i += NEAR_ROW.length + n * NEAR_PLAY.length; }
      const row = rows.find((r) => r[0] === id);
      // (the game's member: the same group and role as the core's)
      const group = core.info().groups.find((g) => g.members.some((m) => m.id === id)), role = group.members.find((m) => m.id === id).role;
      const theirs = game.info().groups.find((g) => g.id === group.id).members.find((m) => m.role === role);
      if (theirs.activity !== GREEN.activities[move[1]]) throw new Error(`tick ${tick}: ${id} does ${theirs.activity} in the game, ${GREEN.activities[move[1]]} here`);
      // (the JavaScript pose: the game's bones within a hundredth of a millimetre)
      const [, b, x, y, z, yaw, , , n] = row, body = poser.header.bodies[b], plays = [];
      for (let k = 0; k < n; k++) plays.push(row.slice(9 + 3 * k, 12 + 3 * k));
      const outfit = [...record.green.social, ...record.green.sport].find((o) => o.body === b);
      const locals = poser.pose(b, plays), actor = greenActor(poser.header, body, poser.pose(b, [[outfit.clips.idle[0], 0, 1]]));
      const pivot = nearGreen(poser.header, body, actor, locals, move), places = bonePlaces(body, locals);
      const c = Math.cos(-yaw), s = Math.sin(-yaw), top = new Float64Array(16), m = new Float64Array(16);
      multiply(top, 0, Float64Array.of(c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1), 0, pivot, 0);
      const named = new Map(body.skeleton.map((g, j) => [poser.header.bones[g], j]));
      const joints = GREEN_JOINTS.map((name) => {
        const there = theirs.joints[name];
        if (!there) return null;
        multiply(m, 0, top, 0, places, named.get('Bip01_' + name) * 16);
        for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(m[12 + k] - there[k]));
        return there.map(round);
      });
      kinds.add(theirs.activity);
      samples.push({ tick, row: Array.from(row), move: Array.from(move), joints });
    }
    if (worst > 1e-5) throw new Error(`the JavaScript green pose is ${worst} m off the game's`);
    for (const kind of ['dance', 'pushup', 'laugh', 'hug', 'kiss']) if (!kinds.has(kind)) throw new Error(`the green's reference visit has no ${kind}`);
    return { source: 'waterfront/marina-trail/green-visitors.js, green-poses.js, green-social.mjs', seed: R.seed, every: R.every, activities: GREEN.activities, move: GREEN_MOVE, joints: GREEN_JOINTS, samples };
  });
}

export const FAN_BODIES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-fan-bodies.json', import.meta.url);
/** The fans' bodies' reference: the race (its rivals and seed), how many ticks it runs and every how many a body is sampled, and how many are posed otherwise. */
export const REFERENCE_FAN_BODIES = Object.freeze({ rivals: 3, seed: 7, ticks: 60 * 150, every: 53, others: 8 });
/**
 * The race's nearest fans in the game's skinned crowd bodies (core/fans.mjs fanBodiesPacked) beside
 * the game's own module (waterfront/park-life/near-bodies.js run in Node, tools/game-figure-bodies.mjs)
 * through a race: every `every`-th tick the fans cheer, one fan in a body (taking each in turn), their
 * fan row (FAN_ROW), their skinned row (FAN_BODY_ROW), and where the game's own pose() put each of
 * their bones (FIGURE_BONES; null for one the body has not) with the lift draw() returned, in the
 * plain body (a print's fitted clothes are not the headset's). Then `others` of them posed otherwise
 * (toes pointed, down, not upright, the jaw open), their skinned rows saying so. The JavaScript pose
 * (tools/near-pose.mjs nearFigure) is held to the game's here too, for the app's CrowdBodyPose follows it
 * line for line.
 */
export async function exportFanBodiesReference() {
  const { gameNearBodies, nearCore, writeNearClips, readNearClips } = await import('./game-near-bodies.mjs');
  const { withGameFigureBodies, gameFigureHeights } = await import('./game-figure-bodies.mjs');
  const { nearPoser, figureActor, nearFigure, shoesOf, FIGURE_BONES } = await import('./near-pose.mjs');
  const { readSkin } = await import('./fcskin.mjs');
  const { FAN_BODY_ROW, FAN_BODY_FLAGS } = await import('../core/fans.mjs');
  const { member } = await import('./export-fans.mjs');
  const { CROWD_FILES } = await import('../../src/render/crowd-humans.ts');
  const R = REFERENCE_FAN_BODIES, near = await gameNearBodies(), record = nearCore(near), poser = nearPoser(readNearClips(writeNearClips(near)));
  const files = [...record.bodies, ...(record.runners ?? []), ...(record.visitors ?? [])].map((b) => b.file), heights = await gameFigureHeights();
  const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
  const skins = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8')).nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const round = (v) => Math.round(v * 1e9) / 1e9;
  const core = createDriveCore(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  core.cheer(readFileSync(FANS_FILE('embarcadero'), 'utf8'));
  core.nearPeople(record);
  core.startRace({ rivals: R.rivals, seed: R.seed });
  return withGameFigureBodies(async ({ make, settle, poseOf }) => {
    const posing = make(1, { shoeContact: true });
    await settle(posing, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    const samples = [], kept = [];
    let worst = 0, cheered = 0;
    // (the game's pose of one fan in their plain body, and the JavaScript pose held to it)
    const sample = (tick, f, j, row, skinned, pose, role) => {
      const [slot, b, mouth, flags] = skinned, m = { ...member({ action: f.action, seed: f.seed, slot }), look: null, role };
      const game = poseOf(posing, { m, wx: f.wx, wy: f.wy, wz: f.wz, wh: f.wh, dist: 1, pose }, { ...j, mouth });
      const header = poser.header, body = header.bodies[b], creation = poser.pose(b, []);
      const out = nearFigure(header, body, figureActor(header, body, creation), creation,
        { x: f.wx, y: f.wy, z: f.wz, heading: f.wh, H: f.d.H, height: heights.get(files[b]), joints: { ...j, mouth },
          upright: Boolean(flags & FAN_BODY_FLAGS.upright), ground: Boolean(flags & FAN_BODY_FLAGS.ground), pointL: Boolean(flags & FAN_BODY_FLAGS.pointL), pointR: Boolean(flags & FAN_BODY_FLAGS.pointR) },
        { skin: skins[b], shoes: shoesOf(skins[b]) });
      const named = new Map(body.skeleton.map((g, k) => [header.bones[g], k]));
      const bones = FIGURE_BONES.map((name) => {
        const there = game.bones.get('Bip01_' + name);
        if (!there) return null;
        const k = named.get('Bip01_' + name);
        for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(out.world[k * 16 + 12 + c] - there[12 + c]));
        return [there[12], there[13], there[14]].map(round);
      });
      worst = Math.max(worst, Math.abs(out.lift - game.lift));
      samples.push({ tick, fan: Array.from(row, round), skinned: Array.from(skinned, round), lift: round(game.lift), bones });
    };
    for (let tick = 0; tick < R.ticks; tick++) {
      const frame = core.stepRaceDriver({ boost: true });
      core.takeEvents();
      const car = { x: frame.x, y: frame.y, z: frame.z };
      if (!core.race.cheering(car) || ++cheered % R.every) continue;
      const solved = new Map();
      const rows = core.fans.packed(car, undefined, { every: true, joints: (f, j) => solved.set(f.slot, { f, j }) }), bodies = core.fans.bodies();
      const count = bodies.length / FAN_BODY_ROW.length;
      if (!count) continue;
      const at = (samples.length % count) * FAN_BODY_ROW.length, skinned = bodies.slice(at, at + FAN_BODY_ROW.length);
      const { f, j } = solved.get(skinned[0]);
      let i = 0;
      while (rows[i * FAN_ROW] !== skinned[0]) i++;
      const row = rows.slice(i * FAN_ROW, (i + 1) * FAN_ROW);
      sample(tick, f, j, row, skinned, f.pose, member({ action: f.action, seed: f.seed, slot: f.slot }).role);
      if (kept.length < R.others && samples.length % 3 === 0) kept.push({ tick, f: { ...f, d: f.d }, j, row, skinned: Array.from(skinned), pose: { ...f.pose } });
    }
    const F = FAN_BODY_FLAGS;
    for (const [n, { tick, f, j, row, skinned, pose }] of kept.entries()) {
      const [slot, b, mouth, flags] = skinned, variant = n % 4;
      const changed = variant === 0 ? { pose: { ...pose, pointL: 0.8 }, flags: flags | F.pointL, role: 'visitor', mouth }
        : variant === 1 ? { pose: { ...pose, ground: true }, flags: (flags & ~F.upright) | F.ground, role: 'visitor', mouth }
          : variant === 2 ? { pose, flags: flags & ~F.upright, role: 'runner', mouth }
            : { pose: { ...pose, pointR: 0.5 }, flags: flags | F.pointR, role: 'visitor', mouth: 0.9 };
      sample(tick, f, j, row, Float64Array.of(slot, b, changed.mouth, changed.flags), changed.pose, changed.role);
    }
    if (worst > 5e-6) throw new Error(`the JavaScript figure pose is ${worst} m off the game's`);
    if (samples.length < 100 || !samples.some((s) => s.skinned[3] & F.print)) throw new Error(`the fans' bodies' reference has ${samples.length} samples`);
    return { source: 'waterfront/race/fans-view.js createFans, waterfront/park-life/near-bodies.js createNearBodies pose', rivals: R.rivals, seed: R.seed, every: R.every,
      row: FAN_ROW, skinnedRow: FAN_BODY_ROW, flags: FAN_BODY_FLAGS, bones: FIGURE_BONES, samples };
  });
}

export const CROWD_BODIES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-crowd-bodies.json', import.meta.url);
/** The places' crowds' bodies' reference: ticks by each place (stopped, then rolling by) and every how many a chosen person is sampled. */
export const REFERENCE_CROWD_BODIES = Object.freeze({ ticks: 240, every: 13 });
/**
 * The places' crowds' nearest in the game's skinned crowd bodies (core/crowd-bodies.mjs, near-crowd.js
 * createNearCrowd's choice on a computer) beside the game's own module (park-life/near-bodies.js run in
 * Node, tools/game-figure-bodies.mjs), by Jefferson Street, the cove, the turnaround and each cable car
 * line: every `every`-th tick one chosen person (taking each in turn), their row (CROWD_BODY_ROW) and
 * where the game's own pose() put each of their bones (FIGURE_BONES; null for one the body has not) with
 * the lift draw() returned, in the plain body. The JavaScript pose (tools/near-pose.mjs nearFigure) is held
 * to the game's here too.
 */
export async function exportCrowdBodiesReference() {
  const { gameNearBodies, nearCore, writeNearClips, readNearClips } = await import('./game-near-bodies.mjs');
  const { withGameFigureBodies, gameFigureHeights } = await import('./game-figure-bodies.mjs');
  const { nearPoser, figureActor, nearFigure, shoesOf, FIGURE_BONES } = await import('./near-pose.mjs');
  const { readSkin } = await import('./fcskin.mjs');
  const { FAN_JOINTS, FAN_BODY_FLAGS } = await import('../core/fans.mjs');
  const { CROWD_BODY_ROW, CROWD_BODY_HEAD } = await import('../core/crowd-bodies.mjs');
  const { streetPoint, STREET } = await import('../../waterfront/wharf-west/jefferson-site.mjs');
  const { CROWD_FILES } = await import('../../src/render/crowd-humans.ts');
  const R = REFERENCE_CROWD_BODIES, near = await gameNearBodies(), record = nearCore(near), poser = nearPoser(readNearClips(writeNearClips(near)));
  const files = [...record.bodies, ...(record.runners ?? []), ...(record.visitors ?? [])].map((b) => b.file), heights = await gameFigureHeights();
  const bodyOf = (file) => files.indexOf(file);
  const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
  const skins = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8')).nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const round = (v) => Math.round(v * 1e9) / 1e9;
  const core = createDriveCore(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  core.populate(readFileSync(new URL('../FogCityVision/Resources/embarcadero.people.json', import.meta.url), 'utf8'));
  core.nearPeople(record);
  const [jx, jz] = streetPoint((STREET.west + STREET.east) / 2, 0);
  const places = [{ name: 'Jefferson Street', x: jx, z: jz - 14, heading: Math.PI / 2, crowd: core.jeffersonCrowd },
    { name: 'the cove', x: -2625, z: -1250, heading: -Math.PI / 2, crowd: core.aquaticLife },
    ...(core.turnaroundCrowd ? [{ name: 'the turnaround', x: core.turnaroundCrowd.centre[0] + 18, z: core.turnaroundCrowd.centre[1], heading: -Math.PI / 2, crowd: core.turnaroundCrowd }] : []),
    ...core.cableLineCrowds.map((line) => ({ name: 'a cable car line', x: line.centre[0] + 9, z: line.centre[1] + 9, heading: 0, crowd: line }))].filter((p) => p.crowd);
  return withGameFigureBodies(async ({ make, settle, poseOf }) => {
    const posing = make(1, { shoeContact: true });
    await settle(posing, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    const samples = [], header = poser.header;
    let worst = 0;
    for (const place of places) {
      core.placeCar({ x: place.x, y: core.ground(place.x, place.z), z: place.z, heading: place.heading, speed: 0 });
      for (let tick = 0; tick < R.ticks; tick++) {
        const was = core.frame();
        core.stepDigital(tick >= R.ticks / 2 && Math.abs(was.speed) < 2 ? { gas: true } : {});
        core.takeEvents();
        // (a crowd the drive never comes near, the cab put back on the course; the tick the drive sets it back)
        if (tick === 0 && Math.hypot(core.frame().x - place.x, core.frame().z - place.z) > 5) break;
        if (tick % R.every || Math.hypot(core.frame().x - was.x, core.frame().z - was.z) > 1) continue;
        const rows = place.crowd.bodies(bodyOf), count = rows.length / CROWD_BODY_ROW;
        if (!count) continue;
        const n = samples.length % count, row = rows.slice(n * CROWD_BODY_ROW, (n + 1) * CROWD_BODY_ROW);
        const [, member, b, x, y, z, heading, H, mouth, flags] = row;
        const joints = { mouth };
        let at = CROWD_BODY_HEAD.length;
        for (const [name, size] of FAN_JOINTS) { joints[name] = Array.from(row.slice(at, at + size)); at += size; }
        const e = place.crowd.cast?.[member] ?? place.crowd.plan[member].entry, F = FAN_BODY_FLAGS;
        const pose = { ground: Boolean(flags & F.ground), pointL: (flags & F.pointL) ? 1 : 0, pointR: (flags & F.pointR) ? 1 : 0 };
        const game = poseOf(posing, { m: { ...e.m, look: null }, wx: x, wy: y, wz: z, wh: heading, dist: 1, pose }, joints);
        const body = header.bodies[b], creation = poser.pose(b, []);
        const out = nearFigure(header, body, figureActor(header, body, creation), creation,
          { x, y, z, heading, H, height: heights.get(files[b]), joints, upright: Boolean(flags & F.upright), ground: pose.ground, pointL: Boolean(flags & F.pointL), pointR: Boolean(flags & F.pointR) },
          { skin: skins[b], shoes: shoesOf(skins[b]) });
        const named = new Map(body.skeleton.map((g, k) => [header.bones[g], k]));
        const bones = FIGURE_BONES.map((name) => {
          const there = game.bones.get('Bip01_' + name);
          if (!there) return null;
          const k = named.get('Bip01_' + name);
          for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(out.world[k * 16 + 12 + c] - there[12 + c]));
          return [there[12], there[13], there[14]].map(round);
        });
        worst = Math.max(worst, Math.abs(out.lift - game.lift));
        samples.push({ place: place.name, tick, row: Array.from(row, round), lift: round(game.lift), bones });
      }
    }
    if (worst > 5e-6) throw new Error(`the JavaScript figure pose is ${worst} m off the game's`);
    if (samples.length < 40 || !samples.some((s) => s.row[9] & FAN_BODY_FLAGS.ground)) throw new Error(`the crowds' bodies' reference has ${samples.length} samples`);
    return { source: 'waterfront/park-life/near-crowd.js createNearCrowd, waterfront/park-life/near-bodies.js createNearBodies pose', ticks: R.ticks, every: R.every,
      row: CROWD_BODY_ROW, head: CROWD_BODY_HEAD, flags: FAN_BODY_FLAGS, bones: FIGURE_BONES, samples };
  });
}

export const PARK_BODIES_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-park-bodies.json', import.meta.url);
export const REFERENCE_PARK_BODIES = Object.freeze({ ticks: 240, every: 31, most: 2 });
/**
 * The park's groups' and street acts' nearest in the game's skinned crowd bodies (core/park-bodies.mjs, index.js's
 * one pool) and what they hold, for the Swift kit's ParkBodiesTests: stopped by each act of tools/park-stops.mjs
 * (half the ticks, then rolling by), at every `every`th tick up to `most` of the chosen (those holding a cup or
 * something else first), each with the core's row (CROWD_BODY_ROW), where the game's own pose() puts their bones
 * (FIGURE_BONES, then the fingers of the hand holding a cup, or null) and the lift draw() returns, and their props
 * (PARK_BODY_PROP rows) with the 12 numbers the game's attachProp gives each on its body (near.held, near.palm,
 * the lift). The JavaScript mirror (nearFigure with its grip, placeBodyProp) is checked against the game first.
 */
export async function exportParkBodiesReference() {
  const { gameNearBodies, nearCore, writeNearClips, readNearClips } = await import('./game-near-bodies.mjs');
  const { withGameFigureBodies, gameFigureHeights } = await import('./game-figure-bodies.mjs');
  const { nearPoser, figureActor, nearFigure, shoesOf, placeBodyProp, FIGURE_BONES, FIGURE_FINGERS } = await import('./near-pose.mjs');
  const { readSkin } = await import('./fcskin.mjs');
  const { FAN_JOINTS, FAN_BODY_FLAGS } = await import('../core/fans.mjs');
  const { CROWD_BODY_ROW, CROWD_BODY_HEAD } = await import('../core/crowd-bodies.mjs');
  const { PARK_BODY_FLAGS, parkBodyId } = await import('../core/park-bodies.mjs');
  const { PARK_BODY_PROP, PARK_PROPS, BODY_PROP } = await import('../core/park-life.mjs');
  const { PARK_STOP_ACTS, parkStop } = await import('./park-stops.mjs');
  const { CROWD_FILES } = await import('../../src/render/crowd-humans.ts');
  const R = REFERENCE_PARK_BODIES, near = await gameNearBodies(), record = nearCore(near), poser = nearPoser(readNearClips(writeNearClips(near)));
  const files = [...record.bodies, ...(record.runners ?? []), ...(record.visitors ?? [])].map((b) => b.file), heights = await gameFigureHeights();
  const bodyOf = (file) => files.indexOf(file);
  const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
  const skins = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8')).nearBodies.bodies.map((b) => readSkin(readFileSync(new URL(b.skin, dir))));
  const round = (v) => Math.round(v * 1e9) / 1e9;
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), slice = JSON.parse(sliceText);
  const core = createDriveCore(sliceText);
  core.populate(readFileSync(new URL('../FogCityVision/Resources/embarcadero.people.json', import.meta.url), 'utf8'));
  core.nearPeople(record);
  const park = core.parkLife, cone = PARK_PROPS.indexOf('cone');
  return withGameFigureBodies(async ({ make, settle, poseOf }) => {
    const posing = make(1, { shoeContact: true });
    await settle(posing, CROWD_FILES.map((_, i) => ({ kind: 'adult', role: 'visitor', seed: 8 * i, d: null })));
    const samples = [], header = poser.header, F = FAN_BODY_FLAGS;
    let worst = 0;
    for (const activity of PARK_STOP_ACTS) {
      if (!parkStop(core, slice, activity)) continue;
      for (let tick = 0; tick < R.ticks; tick++) {
        const was = core.frame();
        core.stepDigital(tick >= R.ticks / 2 && Math.abs(was.speed) < 2 ? { gas: true } : {});
        core.takeEvents();
        if (tick % R.every || Math.hypot(core.frame().x - was.x, core.frame().z - was.z) > 1) continue;
        const rows = park.bodies(bodyOf), count = rows.length / CROWD_BODY_ROW, props = park.bodyPropsPacked();
        const propsOf = (id) => { const out = []; for (let k = 0; k < props.length; k += PARK_BODY_PROP) if (props[k + 1] === id) out.push(props.slice(k, k + PARK_BODY_PROP)); return out; };
        const picks = [];
        for (let n = 0; n < count; n++) {
          const row = rows.slice(n * CROWD_BODY_ROW, (n + 1) * CROWD_BODY_ROW);
          if (row[9] & F.print) continue;
          const mine = propsOf(parkBodyId(row[0], row[1]));
          picks.push({ row, mine, rank: (row[9] & (PARK_BODY_FLAGS.holdL | PARK_BODY_FLAGS.holdR) ? 0 : 2) - (mine.length ? 1 : 0) });
        }
        picks.sort((a, b) => a.rank - b.rank);
        for (const { row, mine } of picks.slice(0, R.most)) {
          const [group, member, b, x, y, z, heading, H, mouth, flags] = row;
          const joints = { mouth };
          let at = CROWD_BODY_HEAD.length;
          for (const [name, size] of FAN_JOINTS) { joints[name] = Array.from(row.slice(at, at + size)); at += size; }
          const e = park.frameList().find((f) => f.g.id === group && f.i === member);
          const holds = flags & PARK_BODY_FLAGS.holdL ? 'wrL' : flags & PARK_BODY_FLAGS.holdR ? 'wrR' : null;
          const pose = { ground: Boolean(flags & F.ground), pointL: (flags & F.pointL) ? 1 : 0, pointR: (flags & F.pointR) ? 1 : 0 };
          const m = { ...e.m, look: null, holds };
          const game = poseOf(posing, { m, wx: x, wy: y, wz: z, wh: heading, dist: 1, pose }, joints);
          const body = header.bodies[b], creation = poser.pose(b, []), actor = figureActor(header, body, creation);
          const out = nearFigure(header, body, actor, creation,
            { x, y, z, heading, H, height: heights.get(files[b]), joints, upright: Boolean(flags & F.upright), ground: pose.ground, pointL: Boolean(flags & F.pointL), pointR: Boolean(flags & F.pointR), holds },
            { skin: skins[b], shoes: shoesOf(skins[b]) });
          const named = new Map(body.skeleton.map((g, k) => [header.bones[g], k]));
          const side = holds ? ((holds === 'wrL') !== actor.flip ? 'L' : 'R') : null;
          const names = [...FIGURE_BONES, ...FIGURE_FINGERS.filter((n) => side && n.startsWith(side + '_'))];
          const bones = names.map((name) => {
            const there = game.bones.get('Bip01_' + name);
            if (!there) return null;
            const k = named.get('Bip01_' + name);
            for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(out.world[k * 16 + 12 + c] - there[12 + c]));
            return [there[12], there[13], there[14]].map(round);
          });
          worst = Math.max(worst, Math.abs(out.lift - game.lift));
          const placed = mine.map((p) => {
            const prop = { kind: p[0], side: p[2], type: p[3], figure: Array.from(p.slice(5, 17)), at: Array.from(p.slice(17, 20)) };
            const joint = prop.side === 0 ? 'wrL' : 'wrR', want = prop.figure.slice();
            const heldAt = new T.Vector3(), heldUp = new T.Vector3();
            if (prop.kind === BODY_PROP.held && posing.held(m, joint, heldAt, heldUp)) {
              if (prop.type === cone) heldAt.addScaledVector(heldUp, 0.05);
              const el = new T.Matrix4().compose(heldAt, new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), heldUp), new T.Vector3(1, 1, 1)).elements;
              want.splice(0, 12, ...[0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => el[i]));
            } else if (prop.kind === BODY_PROP.held || prop.kind === BODY_PROP.palm) {
              const palm = posing.palm(m, joint);
              for (let c = 0; c < 3; c++) want[9 + c] = prop.figure[9 + c] - prop.at[c] + palm[c];
            } else want[10] += game.lift;
            const mirror = placeBodyProp(prop, { actor, world: out.world, lift: out.lift }, cone);
            for (let c = 0; c < 12; c++) worst = Math.max(worst, Math.abs(mirror[c] - want[c]));
            return { row: Array.from(p, round), placed: want.map(round) };
          });
          samples.push({ act: activity, tick, row: Array.from(row, round), holds: holds ?? '', lift: round(game.lift), names, bones, props: placed });
        }
      }
    }
    if (worst > 5e-6) throw new Error(`the JavaScript figure pose or its props are ${worst} m off the game's`);
    const holding = samples.filter((s) => s.holds).length, kinds = [0, 1, 2].map((k) => samples.reduce((n, s) => n + s.props.filter((p) => p.row[0] === k).length, 0));
    if (samples.length < 60 || holding < 10 || kinds.some((n) => n < 3)) throw new Error(`the park bodies' reference has ${samples.length} samples, ${holding} holding, props ${kinds}`);
    return { source: 'waterfront/park-life/index.js skinnedFirst and attachProp, waterfront/park-life/near-bodies.js createNearBodies pose, grip, held and palm', ticks: R.ticks, every: R.every,
      row: CROWD_BODY_ROW, prop: PARK_BODY_PROP, cone, flags: { ...FAN_BODY_FLAGS, ...PARK_BODY_FLAGS }, samples };
  });
}

export const FLOW_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-flow.json', import.meta.url);
/** The display's frames a second the flow reference hears the loops' sounds at (the headset's 90 over the drive's 60 ticks). */
export const FLOW_DISPLAY = 90;

/**
 * The free-roam flow's card along FLOW_DRIVE (tools/flow-drives.mjs: the guided cab, then by hand in the traffic: 60 mph, flat out and
 * a drift banked, a crash, the guided cab again, then a near miss banked at a stand with the controller driving), through the bridge
 * as the app reads it (the frame's flowVersion moving, then flowText()), for the kit's JavaScriptCore replay (FlowCardTests); and the
 * loops' sounds the display hears on the way (`loops`: loopCues(dt) at FLOW_DISPLAY frames a second, each frame after the ticks due
 * by then, its packed rows as the app reads them, for LoopCuesTests); and the career's rank chip and the HUD's notes (`chips`, `notes`:
 * careerText() and noteText() read when the frame's careerVersion and noteVersion move, for CareerTests: the banks' XP, the new rank
 * and its note). The script is the bridge's calls: a 'steer' phase's stick is the
 * guided cab's steering of that tick, so each of its ticks is a call of its own (runs of one call are joined). Each tick the wallet's
 * answer comes before the next, as a JSContext hands it over when the call that asked returns. tests/flow.spec-node.mjs holds the
 * core's flow to the game's own, tick by tick, and tests/loop-sounds.spec-node.mjs its sounds.
 */
export async function exportFlowReference() {
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const drain = () => new Promise((resolve) => setImmediate(resolve));
  const core = createDriveCore(sliceText, { traffic: true });
  const calls = [], seen = [], heard = [], chipsSeen = [], notesSeen = [];
  let last = -1, shown = 0, lastChip = -1, lastNote = -1;
  // (the loops' sounds once a display frame, 90 a second over the 60 ticks: the frames due by each tick's end)
  const due = (frame) => Math.floor((frame * 60) / FLOW_DISPLAY);
  await runFlowDrive(core, async (frame, events, tick, method, input) => {
    calls.push(bridgeCall(method, input));
    await drain();
    if (frame.flowVersion !== last) { last = frame.flowVersion; seen.push(JSON.stringify(core.flowText())); }
    if (frame.careerVersion !== lastChip) { lastChip = frame.careerVersion; chipsSeen.push(JSON.stringify(core.careerText())); }
    if (frame.noteVersion !== lastNote) { lastNote = frame.noteVersion; notesSeen.push(JSON.stringify(core.noteText())); }
    while (due(shown + 1) <= tick + 1) {
      shown++;
      const out = core.loopCues(1 / FLOW_DISPLAY, false, false);
      if (out.cues.length || out.pulses.length) heard.push({ frame: shown, tick, out });
    }
  });
  const script = [];
  for (const call of calls) {
    const step = script[script.length - 1];
    if (step && step.call.every((v, k) => v === call[k])) step.ticks++; else script.push({ ticks: 1, call });
  }
  const bridge = createBridge(sliceText, { traffic: true });
  const at = FRAME_FIELDS.indexOf('flowVersion'), state = FRAME_FIELDS.indexOf('flow');
  const rankAt = FRAME_FIELDS.indexOf('rank'), chipAt = FRAME_FIELDS.indexOf('careerVersion'), noteAt = FRAME_FIELDS.indexOf('noteVersion');
  const cards = [], loops = [], chips = [], notes = [];
  let tick = 0, frames = 0;
  last = -1; lastChip = -1; lastNote = -1;
  for (const { ticks, call } of script) for (let i = 0; i < ticks; i++, tick++) {
    const f = bridge.tick(...call);
    bridge.events();
    await drain();
    while (due(frames + 1) <= tick + 1) {
      frames++;
      const rows = [...bridge.loopCues(1 / FLOW_DISPLAY, false, false)];
      if (rows.length) loops.push({ frame: frames, tick, rows });
    }
    // (the career's chip and the notes' card, each read when its version moves: core/career-session.mjs, core/loop-notes.mjs)
    if (f[chipAt] !== lastChip) { lastChip = f[chipAt]; chips.push({ tick, rank: f[rankAt], version: f[chipAt], chip: JSON.parse(bridge.careerText()) }); }
    if (f[noteAt] !== lastNote) { lastNote = f[noteAt]; notes.push({ tick, version: f[noteAt], ...JSON.parse(bridge.noteText()) }); }
    if (f[at] === last) continue;
    last = f[at];
    cards.push({ tick, flow: f[state], version: f[at], card: JSON.parse(bridge.flowText()) });
  }
  if (cards.length !== seen.length || cards.some((c, k) => JSON.stringify(c.card) !== seen[k])) throw new Error('the bridge\'s flow cards along the drive are not the core\'s');
  if (chips.length !== chipsSeen.length || chips.some((c, k) => JSON.stringify(c.chip) !== chipsSeen[k])) throw new Error('the bridge\'s rank chips along the drive are not the core\'s');
  if (notes.length !== notesSeen.length || notes.some(({ tick: _, ...n }, k) => JSON.stringify(n) !== notesSeen[k])) throw new Error('the bridge\'s notes along the drive are not the core\'s');
  if (!chips.some((c) => c.rank === 2 && c.chip.celebrations === 1) || !notes.some((n) => n.card?.kind === 'rank')) throw new Error('the flow reference has no new rank');
  // (the bridge's rows are the core's cues and pulses, packed: [0, the cue's number, p, delay, 0], [1, at, ms, strong, weak])
  const packed = heard.map(({ frame, tick: t, out }) => ({ frame, tick: t, rows: [...out.cues.flatMap((c) => [0, LOOP_CUES.indexOf(c.id), c.p, c.delay, 0]), ...out.pulses.flatMap((q) => [1, q.at, q.ms, q.strong, q.weak])] }));
  if (JSON.stringify(packed) !== JSON.stringify(loops)) throw new Error('the bridge\'s loop cues along the drive are not the core\'s');
  if (!['tick', 'lift', 'loss', 'bank'].every((id) => loops.some((l) => l.rows.some((v, k) => k % LOOP_ROW === 1 && l.rows[k - 1] === 0 && LOOP_CUES[v] === id)))
    || !loops.some((l) => l.rows.some((v, k) => k % LOOP_ROW === 0 && v === 1))) throw new Error('the flow reference does not hear every chain cue and a pulse');
  const states = new Set(cards.map((c) => c.card.state));
  if (['live', 'bank', 'bust', ''].some((s) => !states.has(s)) || !cards.some((c) => c.card.move === 'Drift')) throw new Error(`the flow reference shows ${[...states].join(', ')}`);
  return { source: 'waterfront/flow/index.js attachFlow and view.js createFlowView (core/flow-session.mjs); loop-sounds/index.js (core/loop-sounds.mjs); career/index.js and chip.js (core/career-session.mjs); hud-notes/ (core/loop-notes.mjs)',
    states: FLOW_CARD, ticks: tick, script, cards, loops: { display: FLOW_DISPLAY, cues: LOOP_CUES, row: LOOP_ROW, frames, rows: loops }, chips, notes };
}

/**
 * The riders' requests on two rides by hand (visionos/tests/requests.spec-node.mjs's): a wallet of three rides kept on the
 * device, a fare run's shift, the first rider asked to want no spill (a smooth ride: met, a tip), the second quiet for a
 * call (the horn 600 ticks after they got in: missed). The player's hands are the fare's own way to its stops
 * (journey.mjs tourInput, as the spec's byHand), rounded to four places and given as raw ticks; `acts` come before the
 * tick they name. The card read each time the frame's requestVersion moves, the notes each time noteVersion does, and
 * what the device was told to keep. The same rides carry the gigs (core/gigs-session.mjs: the core's own first deal, "Finish 2
 * fares" paid at the second drop-off), their line read each time the frame's gigsVersion moves.
 */
export const REQUESTS_REFERENCE = Object.freeze({ pace: 13, first: 12, horn: 600, after: 600, limitTicks: 60 * 200 });
export const REQUESTS_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-requests.json', import.meta.url);
export async function exportRequestsReference() {
  const R = REQUESTS_REFERENCE;
  const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
  const drain = () => new Promise((resolve) => setImmediate(resolve));
  const kept = { [WALLET_KEY]: JSON.stringify({ cents: 5000, rides: 3, recent: {} }) };
  // (the first paid fare is a big tipper, as big-tipper/index.js's `?bigtip=1` makes it; the second is left to the core's own dice)
  const bridge = createBridge(sliceText, { traffic: true, kept, bigtipForce: true });
  const people = bridge.populate(readFileSync(PEOPLE_FILE('embarcadero'), 'utf8'));
  bridge.startShift(JSON.stringify(kept));
  const core = bridge.core, round = (v) => Math.round(v * 1e4) / 1e4 + 0;
  const hands = () => {
    const way = core.navigation, car = core.car, near = way.nearest(car.x, car.z);
    const goal = core.shift.target() ?? way.at(Math.min(way.length - 4, near.s + 400), way.lane(near.s));
    const d = tourInput(way, car, near, goal, core.shift.standStill() ? 0 : R.pace);
    const braking = d.brake > 0.05;
    return [MODES.raw, round(braking ? (car.speed > 0.4 ? -d.brake : 0) : d.throttle), round(d.steer), braking && car.speed <= 0.4 ? 1 : 0, 0, 0];
  };
  const at = FRAME_FIELDS.indexOf('requestVersion'), noteAt = FRAME_FIELDS.indexOf('noteVersion'), tipAt = FRAME_FIELDS.indexOf('bigtipVersion'), frontAt = FRAME_FIELDS.indexOf('loopsFront');
  const gigAt = FRAME_FIELDS.indexOf('gigsVersion');
  const calls = [], acts = [], cards = [], notes = [], tips = [], fronts = [], gigs = [], stored = {}, rides = [];
  let lastCard = bridge.frame()[at], lastNote = bridge.frame()[noteAt], lastTip = bridge.frame()[tipAt], lastFront = bridge.frame()[frontAt], boarded = null, paid = 0;
  let lastGig = bridge.frame()[gigAt];
  const act = (tick, what, kind = null) => {
    acts.push({ tick, act: what, ...(kind ? { kind } : {}) });
    if (what === 'ask') { if (bridge.askRequest(kind) !== kind) throw new Error(`the rider would not ask for ${kind}`); } else if (what === 'fare') { if (!bridge.requestFare(0)) throw new Error('no ride booked'); } else bridge.horn();
  };
  let tick = 0;
  for (; tick < R.limitTicks; tick++) {
    if (tick === R.first) { act(tick, 'ask', 'spill'); act(tick, 'fare'); }
    const ride = rides.at(-1);
    if (ride?.kind === 'quiet' && ride.horn === undefined && tick >= ride.at + R.horn) { ride.horn = tick; act(tick, 'horn'); }
    const call = hands();
    calls.push(call);
    const f = bridge.tick(...call);
    for (const e of JSON.parse(bridge.events())) {
      if (e.type === 'store') stored[e.key] = e.text;
      if (e.type === 'fare' && e.phase === 'paid' && ride && ride.paid === undefined) { ride.paid = tick; paid++; if (paid === 1) act(tick + 1, 'ask', 'quiet'); }
    }
    await drain();
    const aboard = core.requestInfo().active;
    if (aboard && aboard.tripId !== boarded) { boarded = aboard.tripId; rides.push({ trip: aboard.tripId, kind: aboard.kind, at: tick }); }
    if (f[at] !== lastCard) { lastCard = f[at]; cards.push({ tick, ...JSON.parse(bridge.requestText()) }); }
    if (f[noteAt] !== lastNote) { lastNote = f[noteAt]; notes.push({ tick, ...JSON.parse(bridge.noteText()) }); }
    if (f[tipAt] !== lastTip) { lastTip = f[tipAt]; tips.push({ tick, ...JSON.parse(bridge.bigTipText()) }); }
    if (f[frontAt] !== lastFront) { lastFront = f[frontAt]; fronts.push({ tick, front: lastFront }); }
    if (f[gigAt] !== lastGig) { lastGig = f[gigAt]; gigs.push({ tick, ...JSON.parse(bridge.gigsText()) }); }
    if (rides.length === 2 && rides[1].paid !== undefined && tick >= rides[1].paid + R.after) { tick++; break; }
  }
  // (the acts are kept in the order of their ticks; the ask after the first drop-off was noted before it came)
  acts.sort((a, b) => a.tick - b.tick);
  // the record written now, as the app does when the drive leaves sight (flowFlush: the requests' too)
  bridge.flowFlush();
  for (const e of JSON.parse(bridge.events())) if (e.type === 'store') stored[e.key] = e.text;
  if (rides.map((r) => r.kind).join() !== 'spill,quiet' || rides.some((r) => r.paid === undefined)) throw new Error(`the requests reference rode ${JSON.stringify(rides)}`);
  const totals = core.requestInfo().totals;
  if (totals.kinds.spill.met !== 1 || totals.kinds.quiet.asked !== 1 || totals.kinds.quiet.met !== 0) throw new Error(`the requests reference judged ${JSON.stringify(totals)}`);
  if (!Object.keys(JSON.parse(stored[WALLET_KEY]).recent).some((id) => id.startsWith('request:'))) throw new Error('the requests reference paid no tip');
  const said = notes.map((n) => n.card?.title).filter(Boolean);
  if (!said.some((t) => t.startsWith('Met · tip ')) || !said.includes('Not this time')) throw new Error(`the requests reference said ${said.join(', ')}`);
  if (tips.map((t) => t.card?.step ?? null).join() !== 'first,then,' || tips[0].tick !== rides[0].paid) throw new Error(`the requests reference's big tipper showed ${JSON.stringify(tips)}`);
  if (!Object.keys(JSON.parse(stored[WALLET_KEY]).recent).includes('bigtip:' + rides[0].trip)) throw new Error('the requests reference paid no big tip');
  if (!fronts.some((f) => f.front === 3) || !fronts.some((f) => f.front === 2) || !fronts.some((f) => f.front === 1)) throw new Error(`the requests reference's column showed ${JSON.stringify(fronts)}`);
  const lines = gigs.map((g) => g.line).filter(Boolean);
  if (!lines.some((l) => l.title === 'Finish 2 fares' && l.count === '1/2') || !lines.some((l) => l.title === 'Finish 2 fares' && l.done && l.count === '+$120')) throw new Error(`the requests reference's gigs showed ${JSON.stringify(lines.map((l) => [l.title, l.count]))}`);
  if (!Object.keys(JSON.parse(stored[WALLET_KEY]).recent).some((id) => id.startsWith('gig:'))) throw new Error('the requests reference paid no gig');
  const script = [];
  for (const call of calls) {
    const step = script[script.length - 1];
    if (step && step.call.every((v, k) => v === call[k])) step.ticks++; else script.push({ ticks: 1, call });
  }
  return { source: 'waterfront/fare-requests/index.js attachFareRequests and card.js createCard (core/request-session.mjs); big-tipper/index.js attachBigTipper and card.js (core/bigtip-session.mjs); gigs/index.js attachGigs and tracker.js (core/gigs-session.mjs); hud-notes/ (core/loop-notes.mjs); loops/hud.js and front.mjs (core/loops-hud.mjs)',
    kept, bigtipForce: true, people, ticks: tick, rides, script, acts, cards, notes, tips, fronts, gigs, stored };
}

const text = (ref) => JSON.stringify(ref) + '\n';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let stale = false;
  for (const [file, fresh, name] of [[REFERENCE_FILE, text(exportReference()), 'reference drive'], [RACE_REFERENCE_FILE, text(exportRaceReference()), 'reference race'], [COURSE_REFERENCE_FILE, text(exportCourseReference()), 'reference course'], [GHOST_REFERENCE_FILE, text(exportGhostReference()), 'reference ghost'], [TRAFFIC_REFERENCE_FILE, text(exportTrafficReference()), 'reference traffic'], [PEOPLE_REFERENCE_FILE, text(exportPeopleReference()), 'reference people'], [FIGURES_REFERENCE_FILE, text(await exportFiguresReference()), 'reference figures'], [BAY_FM_REFERENCE_FILE, text(await exportBayFmReference()), 'reference Bay FM'], [RACE_CELLS_REFERENCE_FILE, text(exportRaceCellsReference()), 'reference race cells'], [FARES_REFERENCE_FILE, text(exportFaresReference()), 'reference fares'], [SPLASH_REFERENCE_FILE, text(splashReference()), 'reference splash'], [FANS_REFERENCE_FILE, text(exportFansReference()), 'reference fans'], [ANIMALS_REFERENCE_FILE, text(await exportAnimalsReference()), 'reference animals'], [BOATS_REFERENCE_FILE, text(await exportBoatsReference()), 'reference boats'], [AIR_TAXIS_REFERENCE_FILE, text(await exportAirTaxisReference()), 'reference air taxis'], [PUBLIC_ART_REFERENCE_FILE, text(await exportPublicArtReference()), 'reference public art'], [RIDER_LOOK_REFERENCE_FILE, text(await exportRiderLookReference()), 'reference rider look'], [NEAR_REFERENCE_FILE, text(await exportNearBodiesReference()), 'reference near bodies'], [BOARDING_REFERENCE_FILE, text(await exportBoardingReference()), 'reference boarding'], [TYRE_MARKS_REFERENCE_FILE, text(exportTyreMarksReference()), 'reference tyre marks'], [TYRE_SOIL_REFERENCE_FILE, text(exportTyreSoilReference()), 'reference tyre soil'], [RACE_FX_REFERENCE_FILE, text(await exportRaceFxReference()), 'reference race effects'], [PLAYGROUND_REFERENCE_FILE, text(exportPlaygroundReference()), 'reference playground'], [GARAGE_REFERENCE_FILE, text(await exportGarageReference()), 'reference garage'], [NEAR_TREES_REFERENCE_FILE, text(await exportNearTreesReference()), 'reference near trees'], [GROVES_REFERENCE_FILE, text(await exportGrovesReference()), 'reference groves'], [PARK_LIFE_REFERENCE_FILE, text(await exportParkLifeReference()), 'reference park life'], [KITES_REFERENCE_FILE, text(await exportKitesReference()), 'reference kites'], [TURF_REFERENCE_FILE, text(await exportTurfReference()), 'reference turf'], [THATCH_REFERENCE_FILE, text(await exportThatchReference()), 'reference thatch'], [TRAIL_REFERENCE_FILE, text(await exportTrailLifeReference()), 'reference trail life'], [CABLE_CARS_REFERENCE_FILE, text(await exportCableCarsReference()), 'reference cable cars'], [CABLE_SOUNDS_REFERENCE_FILE, text(await exportCableSoundsReference()), 'reference cable sounds'], [NOS_REFERENCE_FILE, text(exportNosReference()), 'reference NOS'], [GREEN_REFERENCE_FILE, text(await exportGreenReference()), 'reference green visitors'], [FAN_BODIES_REFERENCE_FILE, text(await exportFanBodiesReference()), 'reference fan bodies'], [CROWD_BODIES_REFERENCE_FILE, text(await exportCrowdBodiesReference()), 'reference crowd bodies'], [PARK_BODIES_REFERENCE_FILE, text(await exportParkBodiesReference()), 'reference park bodies'],
    [FLOW_REFERENCE_FILE, text(await exportFlowReference()), 'reference flow'], [REQUESTS_REFERENCE_FILE, text(await exportRequestsReference()), 'reference requests']]) {
    if (process.argv.includes('--check')) {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== fresh) { console.error(`${name} is stale: run node visionos/tools/export-reference.mjs`); stale = true; } else console.log(`${name} up to date`);
    } else { writeFileSync(file, fresh); console.log(`wrote ${fileURLToPath(file)} (${(fresh.length / 1e6).toFixed(2)} MB)`); }
  }
  if (stale) process.exit(1);
}
