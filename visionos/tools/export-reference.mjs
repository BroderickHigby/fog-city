// The representative drive (visionos/tests/representative-drive.mjs) as bridge calls, with the
// frames the game's code gives in Node, for FogCityDriveKit's JavaScriptCore replay test
// (DriveCoreTests): the same bundle under Apple's engine must drive the same way.
//
//   node visionos/tools/export-reference.mjs           write the fixture
//   node visionos/tools/export-reference.mjs --check   exit 1 if it is stale
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DRIVE } from '../tests/representative-drive.mjs';
import { createBridge, MODES, KEYS } from '../core/bridge.mjs';
import { FRAME_FIELDS, POSE_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE } from './export-slice.mjs';

export const REFERENCE_FILE = new URL('../FogCityDriveKit/Tests/FogCityDriveKitTests/Fixtures/reference-drive.json', import.meta.url);
const EVERY = 10;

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

const text = (ref) => JSON.stringify(ref) + '\n';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fresh = text(exportReference());
  if (process.argv.includes('--check')) {
    if (!existsSync(REFERENCE_FILE) || readFileSync(REFERENCE_FILE, 'utf8') !== fresh) { console.error('reference drive is stale: run node visionos/tools/export-reference.mjs'); process.exit(1); }
    console.log('reference drive up to date');
  } else { writeFileSync(REFERENCE_FILE, fresh); console.log(`wrote ${fileURLToPath(REFERENCE_FILE)} (${(fresh.length / 1e6).toFixed(2)} MB)`); }
}
