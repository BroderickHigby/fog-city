// The representative drive (visionos/tests/representative-drive.mjs) as bridge calls, with the
// frames the game's code gives in Node, for FogCityDriveKit's JavaScriptCore replay test
// (DriveCoreTests): the same bundle under Apple's engine must drive the same way. And the opening
// race with the game's race test driver at the wheel, from the grid to a stop past the line, for
// its race replay test (RaceTests).
//
//   node visionos/tools/export-reference.mjs           write the fixtures
//   node visionos/tools/export-reference.mjs --check   exit 1 if one is stale
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DRIVE } from '../tests/representative-drive.mjs';
import { createBridge, MODES, KEYS } from '../core/bridge.mjs';
import { FRAME_FIELDS, POSE_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE } from './export-slice.mjs';

export const REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-drive.json', import.meta.url);
export const RACE_REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-race.json', import.meta.url);
const EVERY = 10;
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

const text = (ref) => JSON.stringify(ref) + '\n';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let stale = false;
  for (const [file, fresh, name] of [[REFERENCE_FILE, text(exportReference()), 'reference drive'], [RACE_REFERENCE_FILE, text(exportRaceReference()), 'reference race']]) {
    if (process.argv.includes('--check')) {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== fresh) { console.error(`${name} is stale: run node visionos/tools/export-reference.mjs`); stale = true; } else console.log(`${name} up to date`);
    } else { writeFileSync(file, fresh); console.log(`wrote ${fileURLToPath(file)} (${(fresh.length / 1e6).toFixed(2)} MB)`); }
  }
  if (stale) process.exit(1);
}
