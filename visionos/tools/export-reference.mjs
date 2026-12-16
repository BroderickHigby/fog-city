// The representative drive (visionos/tests/representative-drive.mjs) as bridge calls, with the
// frames the game's code gives in Node, for FogCityDriveKit's JavaScriptCore replay test
// (DriveCoreTests): the same bundle under Apple's engine must drive the same way. And the opening
// race with the game's race test driver at the wheel, from the grid to a stop past the line, for
// its race replay test (RaceTests). And two and a half minutes of the assisted drive among the game's
// moving traffic, to its first red light and on from it, with the traffic in sight as the app is
// told it, for its traffic replay test (TrafficTests). And the same drive with the people on the
// pavements, with where everyone stands as one number a sample, for its people replay test
// (PeopleTests).
//
//   node visionos/tools/export-reference.mjs           write the fixtures
//   node visionos/tools/export-reference.mjs --check   exit 1 if one is stale
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DRIVE } from '../tests/representative-drive.mjs';
import { createBridge, MODES, KEYS } from '../core/bridge.mjs';
import { FRAME_FIELDS, POSE_FIELDS, TRAFFIC_HEAD, WAITS } from '../core/drive-core.mjs';
import { SLICE_FILE } from './export-slice.mjs';
import { PEOPLE_FILE } from './export-people.mjs';

export const REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-drive.json', import.meta.url);
export const RACE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-race.json', import.meta.url);
export const TRAFFIC_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-traffic.json', import.meta.url);
export const PEOPLE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-people.json', import.meta.url);
const EVERY = 10;
/**
 * The reference drive among traffic: assisted at the app's middle pace (AssistState.paces[1], the
 * unattended run's), sampled every `every` ticks.
 */
export const REFERENCE_TRAFFIC = Object.freeze({ cruise: 13.41, ticks: 60 * 150, every: 30 });
/** The reference race: three of the game's field, this grid draw. */
export const REFERENCE_RACE = Object.freeze({ rivals: 3, seed: 7, limitTicks: 60 * 240 });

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
export const REFERENCE_PEOPLE = Object.freeze({ cruise: 13.41, ticks: 60 * 250, every: 30 });

/**
 * The assisted drive among the game's traffic with the people on the pavements, through the bridge
 * as the app drives it: the frames and the crowd's digest every REFERENCE_PEOPLE.every ticks, and
 * what the drive met: the ticks someone was crossing a street and the most at once, the ticks the
 * cab stood at a red light and for people, and the first tick at which the drive is no longer the
 * one without people (the cab gives way to those crossing), found beside a twin without them.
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
    if (tick % T.every === 0) { frames.push(f); digests.push(bridge.peopleDigest()); }
  }
  return { fields: FRAME_FIELDS, every: T.every, ticks: T.ticks, call, count, start, frames, digests, final: bridge.frame(), finalDigest: bridge.peopleDigest(), met };
}

const text = (ref) => JSON.stringify(ref) + '\n';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let stale = false;
  for (const [file, fresh, name] of [[REFERENCE_FILE, text(exportReference()), 'reference drive'], [RACE_REFERENCE_FILE, text(exportRaceReference()), 'reference race'], [TRAFFIC_REFERENCE_FILE, text(exportTrafficReference()), 'reference traffic'], [PEOPLE_REFERENCE_FILE, text(exportPeopleReference()), 'reference people']]) {
    if (process.argv.includes('--check')) {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== fresh) { console.error(`${name} is stale: run node visionos/tools/export-reference.mjs`); stale = true; } else console.log(`${name} up to date`);
    } else { writeFileSync(file, fresh); console.log(`wrote ${fileURLToPath(file)} (${(fresh.length / 1e6).toFixed(2)} MB)`); }
  }
  if (stale) process.exit(1);
}
