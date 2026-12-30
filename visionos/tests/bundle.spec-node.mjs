// The JavaScriptCore bundle the app runs (visionos/FogCityVision/Resources/DriveCore.js): it is the
// current build of the shared core, it needs nothing but the JavaScript language (no Node, no DOM),
// it drives exactly as the core module does, and it is fast enough without a JIT (apps on visionOS
// run JavaScriptCore without one).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { bundleCore, BUNDLE_FILE } from '../tools/build-core.mjs';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { runDrive, DRIVE } from './representative-drive.mjs';
import { PACE_SOURCE, slowness } from './jitless-pace.mjs';

const code = readFileSync(BUNDLE_FILE, 'utf8');
const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

/** A context with the language only, as a JSContext has (no console, process, require, timers or DOM). */
function bareCore() {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(code, context, { filename: 'DriveCore.js' });
  const api = vm.runInContext('globalThis.FogCityDriveCore', context);
  context.sliceText = json;
  return { api, context };
}

test('the committed bundle is the current build (node visionos/tools/build-core.mjs)', async () => {
  assert.equal(code, await bundleCore(), 'stale bundle: run node visionos/tools/build-core.mjs');
  assert.ok(!/three\.webgpu|three\.module/.test(code), 'no three.js in the drive core');
});

test('the bundle loads in a bare JavaScript context and drives exactly as the core module', () => {
  const { api, context } = bareCore();
  assert.equal(typeof api.createDriveCore, 'function');
  assert.deepEqual([...api.FRAME_FIELDS], FRAME_FIELDS);
  // (the app passes the slice as text, as DriveCore.swift does)
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText)', context);
  const module = createDriveCore(json);
  const want = [];
  runDrive(module, (f, e) => want.push([FRAME_FIELDS.map((k) => f[k]), JSON.stringify(e)]));
  runDrive(bundled, (f, e, t) => {
    assert.deepEqual(FRAME_FIELDS.map((k) => f[k]), want[t][0], `tick ${t}`);
    assert.equal(JSON.stringify(e), want[t][1], `tick ${t}: events`);
  });
  // (the packed frame DriveCore.swift reads)
  const packed = bundled.packed();
  assert.equal(packed.length, FRAME_FIELDS.length);
  assert.ok(packed.every(Number.isFinite));
});

test('without a JIT, a tick of the bundle stays well inside a 90 Hz frame', () => {
  const script = `${PACE_SOURCE}
    const { readFileSync } = require('node:fs');
    const vm = require('node:vm');
    const context = vm.createContext(Object.create(null));
    vm.runInContext(readFileSync(${JSON.stringify(fileURLToPath(BUNDLE_FILE))}, 'utf8'), context);
    context.sliceText = readFileSync(${JSON.stringify(fileURLToPath(SLICE_FILE('embarcadero')))}, 'utf8');
    let t = performance.now();
    const core = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText)', context);
    const init = performance.now() - t;
    const drive = ${JSON.stringify(DRIVE)};
    const times = [];
    for (const [seconds, method, input] of drive.slice(0, 6)) for (let i = 0; i < Math.round(seconds * 60); i++) {
      t = performance.now(); core[method](input); core.takeEvents(); core.renderPose(0.5, 1 / 90); times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    console.log(JSON.stringify({ pace, init, ticks: times.length, median: times[times.length >> 1], p99: times[Math.floor(times.length * 0.99)] }));`;
  const out = JSON.parse(execFileSync(process.execPath, ['--jitless', '-e', script], { encoding: 'utf8' }).trim().split('\n').at(-1));
  // (the bounds were set on a machine this one may be slower than: jitless-pace.mjs)
  const slow = slowness(out.pace);
  process.stdout.write(`jitless: init ${out.init.toFixed(0)} ms, tick median ${out.median.toFixed(3)} ms, p99 ${out.p99.toFixed(3)} ms over ${out.ticks} ticks (bounds scaled by ${slow.toFixed(2)} for this machine's pace)\n`);
  // (the app steps the sim at 60 Hz on its own thread. The bound was 2 ms until Dec 30: since Dec 24
  // the game's park life (park-life/index.js) has its street acts round the Ferry Building, a juggler,
  // a busker, a tour group, a photo stop and the rest, posed every tick near the start, which is about
  // half of a tick here now (4.4 to 5.2 ms on the machine the bounds were set on). A little over a
  // third of a 60 Hz tick; the headset's own cost is a thing to measure there.)
  assert.ok(out.median < 6 * slow, `median tick ${out.median} ms`);
  // (the slowest 1% is the F line's two cars passing each other mid-block: about 200 ticks of
  // this drive at 4 to 6.5 ms here, each car's look ahead in the game's streetcar/service.mjs
  // sweeping 60 m of rail against the other car; 0.9 ms without the streetcars, and CI's shared
  // runners take up to twice as long. It must still fit the game thread's 60 Hz tick.)
  assert.ok(out.p99 < (1000 / 60) * slow, `p99 tick ${out.p99} ms`);
  assert.ok(out.init < 15000, `init ${out.init} ms`);
});

test('the bridge DriveCore.swift calls drives the same as the core methods, and its replay fixture is fresh', async () => {
  const { exportReference, REFERENCE_FILE, bridgeCall } = await import('../tools/export-reference.mjs');
  const { context } = bareCore();
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(json);
  const pack = (f) => FRAME_FIELDS.map((k) => (Number.isFinite(f[k]) ? f[k] : 0));
  let n = 0;
  for (const [seconds, method, input] of DRIVE.slice(0, 9)) {
    const call = bridgeCall(method, input);
    for (let i = 0; i < Math.round(seconds * 60); i++, n++) {
      assert.deepEqual([...bridge.tick(...call)], pack(module[method](input)), `tick ${n} (${method})`);
      assert.deepEqual(JSON.parse(bridge.events()), module.takeEvents(), `events at tick ${n}`);
    }
    assert.deepEqual([...bridge.pose(0.5, 1 / 90)], module.renderPacked(0.5, 1 / 90), `pose after tick ${n}`);
  }
  const fresh = JSON.stringify(exportReference()) + '\n';
  assert.equal(readFileSync(REFERENCE_FILE, 'utf8'), fresh, 'stale fixture: run node visionos/tools/export-reference.mjs');
});
