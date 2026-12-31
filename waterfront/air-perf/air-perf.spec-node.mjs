// air-perf: the GPU class and the frame-rate watch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mayJudge, nextStep, median, shadowEveryFor, fastInARow, fastWindow, shouldRaise } from './governor.js';
import { gpuClassLevel, qualityLevel } from '../load-time/quality.js';

test('GPU class: an Air-class Apple chip gets Medium, Pro/Max/Ultra High, integrated and software Low', () => {
  assert.equal(gpuClassLevel('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'), 'medium');
  assert.equal(gpuClassLevel('Apple M1'), 'medium');
  assert.equal(gpuClassLevel('Apple M3 Pro'), 'high');
  assert.equal(gpuClassLevel('ANGLE (Apple, ANGLE Metal Renderer: Apple M5 Max, Unspecified Version)'), 'high');
  assert.equal(gpuClassLevel('Apple M2 Ultra'), 'high');
  assert.equal(gpuClassLevel('Apple GPU', 8), 'medium');
  assert.equal(gpuClassLevel('Apple GPU', 12), 'high');
  assert.equal(gpuClassLevel('ANGLE (Intel, Intel(R) Iris(R) Plus Graphics, OpenGL 4.1)'), 'low');
  assert.equal(gpuClassLevel('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))'), 'low');
  assert.equal(gpuClassLevel('NVIDIA GeForce RTX 4070'), 'high');
  assert.equal(gpuClassLevel(''), 'high');
  assert.equal(qualityLevel('', 'Apple M2'), 'medium');
  assert.equal(qualityLevel('?quality=high', 'Apple M2'), 'high', 'the flag wins');
});

test('frame-rate watch: three slow windows step the pixel ratio first, then the look, then stop', () => {
  assert.equal(nextStep({ step: 0, slowWindows: 2, pixelRatio: 1.5 }), null);
  assert.equal(nextStep({ step: 0, slowWindows: 3, pixelRatio: 1.5 }), 'pixel-ratio');
  assert.equal(nextStep({ step: 0, slowWindows: 3, pixelRatio: 1 }), 'look');
  assert.equal(nextStep({ step: 1, slowWindows: 3, pixelRatio: 1 }), 'look');
  assert.equal(nextStep({ step: 2, slowWindows: 5, pixelRatio: 1 }), null);
  assert.equal(median([30, 10, 20]), 20);
});

test('texture gate: bitmap options follow the texture; only large images wait', async () => {
  const { bitmapOptions, gated, frameBudgetMs } = await import('./texture-gate.js');
  assert.equal(frameBudgetMs(0), 5);
  assert.equal(frameBudgetMs(1000), 13, 'a long queue gets at most 13 ms a frame');
  assert.equal(frameBudgetMs(10, 250), 60, 'a 250 ms frame may spend 60 ms');
  assert.equal(frameBudgetMs(0, 100), 30);
  assert.deepEqual(bitmapOptions({ flipY: true, premultiplyAlpha: false }), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  assert.deepEqual(bitmapOptions({ flipY: false, premultiplyAlpha: true }, false), { imageOrientation: 'from-image', premultiplyAlpha: 'premultiply', colorSpaceConversion: 'default' });
  assert.equal(gated(null), false);
  assert.equal(gated({ isDataTexture: true, image: {} }), false);
  assert.equal(gated({ image: { width: 2048, height: 2048 } }), false, 'neither an <img> nor an ImageBitmap');
});

test('shadow proxy: only the primitives of a split glTF mesh, only plain depth shadows', async () => {
  const { isPrimitiveName, plainShadow, shadowSideOf } = await import('./shadow-proxy.js');
  assert.equal(isPrimitiveName({ name: 'building' }, { name: 'building_12' }), true);
  assert.equal(isPrimitiveName({ name: 'building' }, { name: 'building_left' }), false);
  assert.equal(isPrimitiveName({ name: 'body' }, { name: 'door_FL_1' }), false);
  assert.equal(isPrimitiveName({ name: '' }, { name: '_1' }), false);
  assert.equal(plainShadow({ visible: true, alphaTest: 0 }), true);
  assert.equal(plainShadow({ visible: true, alphaTest: 0.5 }), false);
  assert.equal(plainShadow({ visible: true, alphaTest: 0, alphaMap: {} }), false);
  assert.equal(plainShadow({ visible: false, alphaTest: 0 }), false);
  assert.equal(shadowSideOf({ side: 0, shadowSide: null }), 1, 'front faces draw their back side in the depth pass');
  assert.equal(shadowSideOf({ side: 2, shadowSide: null }), 2);
});

test('start queue: near parts are built at once, far ones later, nearest first, one per pump', async () => {
  const { createStartQueue, deferStartAllowed } = await import('./start-queue.js');
  const built = [];
  const q = createStartQueue({ at: { x: 0, z: 0 } });
  let near = null, far = null;
  q.later('near', [100, 0], () => (built.push('near'), 1), (r) => { near = r; });
  q.later('far', [-4000, 0], () => (built.push('far'), 2), (r) => { far = r; }, () => built.push('far:late'));
  q.later('farther', [-6000, 0], () => (built.push('farther'), 3));
  assert.deepEqual(built, ['near']);
  assert.equal(near, 1);
  assert.equal(far, null);
  q.pump({ x: 0, z: 0 }); // (still starting: nothing)
  q.started();
  q.pump({ x: 0, z: 0 }, false); // (driving and both far from the camera: nothing)
  for (let i = 0; i < 6; i++) q.pump({ x: 0, z: 0 }, false);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(built, ['near']);
  // (?readyHold=1 waits only for the parts a drive builds from there: a phone never pumps the far ones)
  assert.equal(q.pending(), 2);
  assert.equal(q.pendingNear({ x: 0, z: 0 }), 0, 'far parts do not hold a start at the grid');
  assert.equal(q.pendingNear({ x: -5900, z: 0 }), 2, 'near parts do');
  // (the loading picture waits for a district only where the player is put into it)
  assert.equal(q.pendingHere({ x: -5900, z: 0 }), true);
  assert.equal(q.pendingHere({ x: -4900, z: 500 }), false, 'what stands farther away comes while the player drives');
  // (a queued part runs in its own task: wait for it, then one more turn so a second part would show)
  const builtTo = async (n) => { for (let i = 0; i < 2000 && built.length < n; i++) await new Promise((r) => setTimeout(r, 1)); await new Promise((r) => setImmediate(r)); };
  for (let i = 0; i < 3; i++) q.pump({ x: -5900, z: 0 }); // (menu: the one nearest the camera first)
  await builtTo(2);
  assert.deepEqual(built, ['near', 'farther']);
  for (let i = 0; i < 3; i++) q.pump({ x: -5900, z: 0 });
  await builtTo(4);
  assert.deepEqual(built, ['near', 'farther', 'far', 'far:late']);
  assert.equal(far, 2);
  assert.equal(q.pending(), 0);
  assert.equal(deferStartAllowed(new URLSearchParams('view=ferry')), true);
  assert.equal(deferStartAllowed(new URLSearchParams('trailer=drift-ferry')), false);
  assert.equal(deferStartAllowed(new URLSearchParams('sight=ferry&perf=1')), false);
  assert.equal(deferStartAllowed(new URLSearchParams('sight=ferry&deferStart=1')), true);
  assert.equal(deferStartAllowed(new URLSearchParams('deferStart=0')), false);
});

test('start queue: the parts round the start in pieces, in their order, for whoever waits for them; what fails does not stop the others', async (t) => {
  const { createStartQueue } = await import('./start-queue.js'), { inPieces } = await import('../load-time/early-game.mjs');
  const log = [], told = [];
  const q = createStartQueue({ at: { x: 0, z: 0 }, pieces: (steps) => inPieces(steps, async () => { log.push('rest'); }), failed: (name, error) => told.push([name, error.message]) });
  await q.code({ first: [[100, 0], () => Promise.resolve({ steps: function* () { log.push('first:1'); yield; log.push('first:2'); return 'one'; } })] });
  let one = null, two = null, inner = null;
  q.later('first', [100, 0], (m) => m.steps(), (r) => { one = r; q.later('inner', [200, 0], () => 'three', (r) => { inner = r; }); }, () => log.push('late'));
  q.later('bad', [100, 0], () => { throw Error('no such part'); });
  q.later('second', [100, 0], () => { log.push('second'); return 'two'; }, (r) => { two = r; });
  q.later('far', [-4000, 0], () => { log.push('far'); });
  assert.deepEqual([log, one, two], [[], null, null], 'nothing is built before somebody waits for it');
  await q.here();
  assert.deepEqual(log, ['first:1', 'rest', 'first:2', 'second']);
  assert.deepEqual([one, two, inner, q.info().atStart, q.info().failed, told], ['one', 'two', 'three', 4, 1, [['bad', 'no such part']]]);
  await q.here();
  q.started();
  assert.equal(q.pending(), 1, 'the far one waits for its turn as before');
});

test('start queue (load-time T2): a part near the start loads its code at once, a queued part after the first frame', async () => {
  const { createStartQueue } = await import('./start-queue.js');
  const loaded = [], built = [];
  const q = createStartQueue({ at: { x: 0, z: 0 } });
  const mod = (name) => () => { loaded.push(name); return Promise.resolve({ make: () => (built.push(name), name) }); };
  await q.code({ near: [[100, 0], mod('near')], far: [[-4000, 0], mod('far')] });
  assert.deepEqual(loaded, ['near'], 'only the near part loads its code before the start');
  let near = null, far = null;
  q.later('near', [100, 0], (m) => m.make(), (r) => { near = r; });
  q.later('far', [-4000, 0], (m) => m.make(), (r) => { far = r; });
  assert.equal(near, 'near');
  assert.equal(far, null);
  q.started();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(loaded, ['near'], 'nothing more before the first frame');
  q.pump({ x: 0, z: 0 }, false); // (the first frame is drawn; the camera is far from the part)
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(loaded, ['near', 'far'], 'the queued part fetches its code after the first frame');
  for (let i = 0; i < 2000 && !far; i++) { q.pump({ x: 0, z: 0 }); await new Promise((r) => setTimeout(r, 1)); }
  assert.equal(far, 'far');
  assert.deepEqual(built, ['near', 'far']);
  assert.equal(q.pending(), 0);
  // (off: every part is built at once, as before, once its code is here)
  const off = createStartQueue({ at: { x: 0, z: 0 }, enabled: false });
  const got = [];
  await off.code({ far: [[-4000, 0], () => Promise.resolve({ make: () => 'far' })] });
  off.later('far', [-4000, 0], (m) => m.make(), (r) => got.push(r));
  assert.deepEqual(got, ['far']);
});

test('start queue (load-time T2): a part whose code is late or fails to load does not hold up the other parts', async (t) => {
  const { createStartQueue } = await import('./start-queue.js');
  const warned = [];
  t.mock.method(console, 'warn', (...args) => { warned.push(String(args[0])); });
  const q = createStartQueue({ at: { x: 0, z: 0 } });
  let arrive;
  const slowCode = new Promise((ok) => { arrive = ok; });
  const sites = { slow: [-3000, 0], broken: [-3500, 0], fine: [-6000, 0] };
  await q.code({
    slow: [sites.slow, () => slowCode], // (a file that hangs)
    broken: [sites.broken, () => Promise.reject(new Error('no such file'))],
    fine: [sites.fine, () => Promise.resolve({ make: () => 'fine' })],
  });
  const built = [];
  for (const name of ['slow', 'broken', 'fine']) q.later(name, sites[name], (m) => m.make(name), (r) => built.push(r));
  q.later('plain', [-7000, 0], () => 'plain', (r) => built.push(r)); // (a part whose code is in the start's script)
  q.started();
  // (the camera stands at the slow part: it is the nearest, and the others do not wait for it)
  const pumpTo = async (n) => {
    for (let i = 0; i < 2000 && built.length < n; i++) { q.pump({ x: -3000, z: 0 }); await new Promise((r) => setTimeout(r, 1)); }
    await new Promise((r) => setTimeout(r, 10));
  };
  // (on a drive: the slow part is the only one near the camera, and no far part is built in its place)
  for (let i = 0; i < 12; i++) { q.pump({ x: -3000, z: 0 }, false); await new Promise((r) => setTimeout(r, 1)); }
  assert.deepEqual(built, [], 'a drive builds no far part while the near one waits for its code');
  assert.equal(q.info().failed, 1, 'the part whose code did not load is dropped');
  await pumpTo(2);
  assert.deepEqual(built, ['fine', 'plain'], 'the parts whose code is here are built, nearest first');
  assert.equal(q.info().failed, 1, 'the part whose code did not load is dropped');
  assert.ok(warned.some((line) => line.includes('broken')), 'and named in the console');
  assert.equal(q.pending(), 1, 'the slow part waits for its code');
  arrive({ make: (name) => name });
  await pumpTo(3);
  assert.deepEqual(built, ['fine', 'plain', 'slow']);
  assert.equal(q.pending(), 0);
  assert.equal(q.info().failed, 1);
});

test('texture gate: only maps of 2048 px or more are halved', async () => {
  const { halvedSize } = await import('./texture-gate.js');
  assert.deepEqual(halvedSize(2048, 2048), [1024, 1024]);
  assert.deepEqual(halvedSize(2048, 512), [1024, 256]);
  assert.equal(halvedSize(1024, 1024), null);
  assert.equal(halvedSize(1416, 1336), null);
});

test('Take the wheel can skip the scenery wait only on a loaded street without a forced hold', async () => {
  const { canDriveFromGrid } = await import('./ready.js');
  const city = { startupSurfaceReady: (x, z) => x === 12 && z === -5 };
  const canDrive = (query, x = 12) => canDriveFromGrid(new URLSearchParams(query), city, { x, z: -5 });
  assert.equal(canDrive(''), true);
  assert.equal(canDrive('', 10), false);
  for (const query of ['readyHold=1', 'readyAll=1', 'qa=1']) assert.equal(canDrive(query), false);
});

test('every start of a player is held until the city is ready, a chosen street too; measured pages and fixed cameras are not', async () => {
  const { readyHoldAllowed } = await import('./ready.js');
  const held = (query) => readyHoldAllowed(new URLSearchParams(query));
  for (const query of ['', 'view=castro', 'view=marina&weather=night', 'opening=0', 'perf=1&readyHold=player']) assert.equal(held(query), true, query);
  for (const query of ['perf=1', 'perf=1&view=ferry', 'sight=coit-tower', 'readyHold=0', 'fly=1']) assert.equal(held(query), false, query);
});

test('readiness (air-perf 4): ready once nothing arrives for the quiet time; a kept start begins then', async () => {
  const { createReadiness, createStartHold, playBudgetMs } = await Promise.all([import('./ready.js'), import('./texture-gate.js')])
    .then(([r, t]) => ({ ...r, playBudgetMs: t.playBudgetMs }));
  let now = 0, why = 'city';
  const ready = createReadiness({ busy: () => why, quietMs: 300, now: () => now });
  assert.equal(ready.check(), false);
  why = null; now = 100; assert.equal(ready.check(), false, 'quiet, but not long enough');
  now = 450; assert.equal(ready.check(), true);
  why = 'textures'; now = 500; assert.equal(ready.check(), false, 'busy again');
  assert.equal(ready.waitingFor, 'textures');
  assert.equal(ready.here, false, 'it is not all here yet');
  assert.deepEqual(ready.log().map(([, w]) => w), ['city', null, 'textures']);
  // (what the pictures themselves bring to an end, a part that waits for its program, is no arrival: the quiet time goes on)
  why = null; now = 520; assert.equal(ready.check(), false);
  why = 'view'; now = 900; assert.equal(ready.check(), false);
  assert.equal(ready.here, true, 'only the pictures and the graphics process still have work');
  why = null; now = 910; assert.equal(ready.check(), true);
  let isReady = false;
  const hold = createStartHold({ ready: () => isReady, maxMs: 1000, now: () => now });
  assert.equal(hold.ask('tour'), false, 'pressed early: kept');
  assert.equal(hold.take(), null);
  isReady = true;
  assert.equal(hold.take(), 'tour', 'handed back when ready');
  isReady = false; now = 2000;
  assert.equal(hold.ask('driver'), false);
  assert.equal(hold.ask('driver'), true, 'a second press starts at once');
  assert.equal(hold.ask('tour'), false); now = 3100;
  assert.equal(hold.take(), 'tour', 'never waits past maxMs');
  assert.equal(playBudgetMs(false, 500, 200), 4, 'in play the upload budget is fixed');
  assert.equal(playBudgetMs(true, 0, 16), 40);
  assert.equal(playBudgetMs(true, 0, 400), 150);
});

test('light balance (air-perf 4): the furthest spot lights sit out over the budget', async () => {
  const { overBudget } = await import('./light-balance.js');
  const lit = [{ light: 'a', score: 5 }, { light: 'b', score: 1 }, { light: 'c', score: 9 }, { light: 'd', score: 3 }];
  assert.deepEqual(overBudget(lit, 5), []);
  assert.deepEqual(overBudget(lit, 2), ['a', 'c']);
  assert.equal(lit[0].light, 'a', 'the input is not reordered');
});

test('sun shadow: drawn on every frame at every level; every second frame only when Medium asks with the flag', () => {
  for (const level of ['low', 'medium', 'high']) assert.equal(shadowEveryFor({ level }), 1, level);
  assert.equal(shadowEveryFor({ level: 'medium', flag: '2' }), 2);
  assert.equal(shadowEveryFor({ level: 'medium', flag: '1' }), 1);
  assert.equal(shadowEveryFor({ level: 'medium', flag: 'x' }), 1);
  assert.equal(shadowEveryFor({ level: 'high', flag: '2' }), 1, 'High never skips');
  assert.equal(shadowEveryFor({ level: 'medium', flag: '2', cinema: true }), 1);
  assert.equal(shadowEveryFor({ level: 'medium', flag: '2', trailer: true }), 1);
});

test('step up: five healthy windows raise a Medium page once; a hitchy or short window does not count', () => {
  const steady = Array.from({ length: 180 }, () => 16.7);
  assert.equal(fastWindow(steady), true);
  assert.equal(fastWindow(steady.map((v, i) => (i % 10 === 0 ? 40 : v))), false, 'one frame in ten over 25 ms');
  assert.equal(fastWindow(steady.map(() => 20)), false, 'median over 18 ms');
  assert.equal(fastWindow(steady.slice(0, 30)), false, 'too few frames');
  // (the still picture behind the start menu is no drive: five fast windows there raise nothing, five of a drive do)
  const windows = (list) => list.reduce((n, [fast, driving]) => fastInARow(n, { fast, driving }), 0);
  assert.equal(windows(Array(9).fill([true, false])), 0);
  assert.equal(windows([...Array(9).fill([true, false]), ...Array(5).fill([true, true])]), 5);
  assert.equal(windows([[true, true], [true, true], [false, true], [true, true]]), 1, 'a slow window begins the row again');
  const base = { level: 'medium', step: 0, raised: false, wasRaised: false, fastWindows: 5 };
  assert.equal(shouldRaise(base), true);
  assert.equal(shouldRaise({ ...base, fastWindows: 4 }), false);
  assert.equal(shouldRaise({ ...base, level: 'high' }), false);
  assert.equal(shouldRaise({ ...base, level: 'low' }), false);
  assert.equal(shouldRaise({ ...base, step: 1 }), false, 'a page that stepped down stays down');
  assert.equal(shouldRaise({ ...base, wasRaised: true }), false, 'only once in a page');
});

test('saved step: a Medium machine starts on High after a step up, and a saved lower level still wins', () => {
  const store = new Map();
  globalThis.window = {}; globalThis.localStorage = { getItem: (k) => store.get(k) ?? null };
  try {
    assert.equal(qualityLevel('', 'Apple M2'), 'medium');
    store.set('fogcity.quality.auto', 'high');
    assert.equal(qualityLevel('', 'Apple M2'), 'high');
    assert.equal(qualityLevel('', 'Intel Iris'), 'low', 'never above Medium\'s neighbour');
    store.set('fogcity.quality.auto', 'low');
    assert.equal(qualityLevel('', 'Apple M2'), 'low');
  } finally { delete globalThis.window; delete globalThis.localStorage; }
});

test('slow frames: the play budgets keep their share of a slow frame, and only a steadily slow one', async () => {
  const { createStretch } = await import('./ready.js');
  const { playBudgetMs } = await import('./texture-gate.js');
  const fast = createStretch();
  for (let i = 0; i < 20; i++) assert.equal(fast.frame(16.7), 1, 'at 60 frames a second nothing changes');
  const thirty = createStretch();
  for (let i = 0; i < 20; i++) assert.equal(thirty.frame(33), 1, 'nor at 30');
  const slow = createStretch();
  let s = 1;
  for (let i = 0; i < 7; i++) assert.equal(slow.frame(330), 1, 'not before eight frames are measured');
  s = slow.frame(330);
  assert.equal(s, 10, 'a frame ten times the base gets ten times the budget');
  assert.equal(playBudgetMs(false, 0, 330, 1, s), 40);
  // What the budgets spent is not drawing time: a wider budget does not widen the next one.
  for (let i = 0; i < 20; i++) { slow.spend(120); s = slow.frame(450); }
  assert.equal(s, 10);
  // One long frame among fast ones (a hitch) widens nothing.
  const hitch = createStretch();
  for (let i = 0; i < 30; i++) assert.equal(hitch.frame(i % 5 === 0 ? 900 : 16.7), 1);
  // The widest budget is bounded.
  const crawl = createStretch();
  for (let i = 0; i < 8; i++) s = crawl.frame(5000);
  assert.equal(s, 16);
});

test('slow frames: a picture takes its time by the clock, not by the time that the browser gives a frame', async (t) => {
  // A frame can have been given its time before the last one's loading work began. By these times such a picture took no time of its own, and one of
  // them in eight made a quick computer of one that needs two seconds a picture: its budgets fell to a few milliseconds (GitHub's release check, 2026-12-30).
  const names = ['__fcAirPhase', 'location', 'requestAnimationFrame'], was = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  let time = 0, tick = null;
  t.mock.method(performance, 'now', () => time);
  const own = [undefined, { search: '?share=0' }, (run) => { tick = run; }];
  names.forEach((name, i) => Object.defineProperty(globalThis, name, { value: own[i], configurable: true, writable: true }));
  try {
    const { phase, STRETCH_FRAMES, STRETCH_MAX } = await import('./ready.js?by-the-clock');
    for (let i = 0; i < 3 * STRETCH_FRAMES; i++) {
      time += i % 2 ? 700 : 2400; // (the pictures of a busy computer differ)
      const given = time;
      if (i % 2) { time += 1200; phase.spend(1200); } // the work that waited comes only then
      tick(given);
    }
    assert.equal(phase.stretch, STRETCH_MAX);
    assert.ok(phase.drawMs >= 700 && phase.drawMs <= 2400, `${phase.drawMs} ms`);
  } finally { names.forEach((name, i) => { if (was[i]) Object.defineProperty(globalThis, name, was[i]); else delete globalThis[name]; }); }
});

test('the view warm-up hands the compile only what the camera can see', async () => {
  const T = await import('three');
  const { inView } = await import('./start-queue.js');
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 1.6, 0.1, 1000);
  camera.position.set(0, 0, 0); camera.lookAt(0, 0, -1);
  const box = (x, z, visible = true) => { const m = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial()); m.position.set(x, 0, z); m.visible = visible; m.geometry.computeBoundingSphere(); return m; };
  const ahead = box(0, -20), behind = box(0, 20), hidden = box(0, -30, false), never = box(0, 50);
  never.frustumCulled = false; // (three always draws it)
  const group = new T.Group(); group.visible = false; group.add(box(0, -10));
  scene.add(ahead, behind, hidden, never, group);
  const got = [];
  const stand = inView(scene, camera);
  stand.traverse((o) => got.push(o));
  assert.deepEqual(got, [ahead, never]);
  assert.equal(stand.count, 2);
  // (what comes into the view later, by a stand-in: after all that the first picture shows)
  const later = box(0, 40), all = []; inView(scene, camera, [later]).traverse((o) => all.push(o));
  assert.deepEqual(all, [ahead, never, later]);
});

test('texture gate: a far picture is a quarter of its size; a small one is left alone; a GPU copy is keyed by its settings', async () => {
  const { farSize, uploadKey, FAR_M, NEAR_M } = await import('./texture-gate.js');
  assert.deepEqual(farSize(2048, 2048), [512, 512]);
  assert.deepEqual(farSize(1024, 2048), [256, 512]);
  assert.deepEqual(farSize(512, 512), [128, 128]);
  assert.equal(farSize(256, 256), null); // (not worth a second decode)
  assert.deepEqual(farSize(4096, 128), [1024, 128]); // (never under 128 px a side, never larger than it was)
  assert.ok(NEAR_M < FAR_M); // (a picture between the two keeps the size it has)
  const t = { wrapS: 1000, wrapT: 1000, magFilter: 1006, minFilter: 1008, anisotropy: 4, format: 1023, type: 1009, generateMipmaps: true, premultiplyAlpha: false, flipY: false, unpackAlignment: 4, colorSpace: 'srgb' };
  assert.equal(uploadKey(t), uploadKey({ ...t }));
  assert.notEqual(uploadKey(t), uploadKey({ ...t, anisotropy: 8 }));
  assert.notEqual(uploadKey(t), uploadKey({ ...t, colorSpace: '' }));
});

test('a queued part in steps runs a little after each frame, and all at once at the start', async () => {
  const { createStartQueue } = await import('./start-queue.js');
  const { runSteps } = await import('./steps.mjs');
  let time = 0;
  const steps = (log, n) => function* () { for (let i = 0; i < n; i++) { log.push(i); time += 3; yield; } return 'done'; };
  assert.equal(runSteps(steps([], 4)()), 'done');
  assert.equal(runSteps('finished'), 'finished');
  const q = createStartQueue({ at: { x: 0, z: 0 }, now: () => time });
  const near = [], far = [], got = [];
  q.later('near', [100, 0], steps(near, 5), (r) => got.push(r));
  assert.deepEqual([near.length, got], [5, ['done']], 'near the start: complete at once');
  q.later('far', [-1600, 0], steps(far, 9), (r) => got.push(r), () => got.push('late'));
  q.started();
  const frame = async () => { q.pump({ x: 0, z: 0 }, false); await new Promise((ok) => setTimeout(ok, 2)); };
  while (!far.length) await frame();
  assert.equal(far.length, 2, 'two steps of 3 ms fill the 4 ms of a frame');
  assert.equal(q.pending(), 1);
  assert.equal(got.length, 1, 'not handed over before it is complete');
  for (let i = 0; i < 6; i++) await frame();
  assert.deepEqual([far.length, got.slice(1), q.pending()], [9, ['done', 'late'], 0]);
});

test('a part that fails in the middle of its steps is dropped and the next one is built', async (t) => {
  const { createStartQueue } = await import('./start-queue.js');
  const told = [], q = createStartQueue({ at: { x: 0, z: 0 }, failed: (name, error) => told.push([name, error.message]) }), got = [];
  q.later('broken', [-1600, 0], function* () { yield; throw Error('no'); }, () => got.push('broken'));
  q.later('at once', [-1650, 0], () => { throw Error('nor this'); }, () => got.push('at once'));
  q.later('fine', [-1700, 0], function* () { yield; return 1; }, () => got.push('fine'));
  q.started();
  for (let i = 0; i < 20 && q.pending(); i++) { q.pump({ x: 0, z: 0 }, false); await new Promise((ok) => setTimeout(ok, 2)); }
  assert.deepEqual([got, q.info().failed, q.pending(), told], [['fine'], 2, 0, [['broken', 'no'], ['at once', 'nor this']]]);
  // (the game reports it, as each other fault it carries on through: main.js)
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /createStartQueue\(\{[^}]*failed: \(name, error\) => reportError\(/);
});

test('the rest of the city comes in a minute too on a computer that draws a picture in three seconds', async () => {
  const { jobBudget, STEP_MS, SLOW_SHARE } = await import('./start-queue.js');
  const { createStretch, STRETCH_MAX } = await import('./ready.js');
  // Quick frames keep the few milliseconds.
  for (const ms of [0, 8, 16, 33, 100, 250]) assert.equal(jobBudget(STEP_MS, ms), STEP_MS, `${ms} ms`);
  // Slower ones give more, and never more than half of the time.
  let before = 0;
  for (const ms of [300, 400, 600, 1000, 3000]) { const b = jobBudget(STEP_MS, ms); assert.ok(b > before && b <= ms * SLOW_SHARE, `${ms} ms: ${b}`); before = b; }
  // How long the work takes: 10 s of it, with the meter that the game asks.
  const city = (drawMs, work = 10000) => {
    const meter = createStretch();
    let time = 0, stretch = 1;
    for (let left = work; left > 0;) {
      const took = Math.min(left, jobBudget(STEP_MS * stretch, meter.drawMs()));
      left -= took; time += drawMs + took;
      meter.spend(took);
      stretch = meter.frame(drawMs + took);
      assert.ok(stretch <= STRETCH_MAX);
    }
    return time / 1000;
  };
  assert.ok(city(3000) < 60, `3 s a picture: ${city(3000)} s`);
  assert.ok(city(1000) < 60, `1 s a picture: ${city(1000)} s`);
  assert.ok(city(200) < 120, `0.2 s a picture: ${city(200)} s`);
  // One long picture between quick ones changes nothing.
  const meter = createStretch();
  for (const ms of [16, 16, 16, 900, 16, 16]) { meter.frame(ms); assert.equal(jobBudget(STEP_MS, meter.drawMs()), STEP_MS); }
});

test('start queue: a computer that draws a picture in seconds builds the far places in few pictures, a quick one as before', async () => {
  const { createStartQueue, HERE_M, MENU_STEP_MS, SETTLE_STEP_MS, SLOW_SHARE, STEP_MS } = await import('./start-queue.js');
  const { MENU_SHARE, phase, STRETCH_MAX } = await import('./ready.js');
  const was = { drawMs: phase.drawMs, stretch: phase.stretch, settling: phase.settling, share: phase.share };
  // (the far places of the Ferry Building's start and what each took on GitHub's slowest machine on 2026-12-30, ms: 6.2 s together)
  const FAR = [574, 291, 1423, 140, 17, 211, 128, 592, 1156, 784, 311, 119, 194, 177, 73, 17, 7], PIECE = 5;
  const picture = () => new Promise((ok) => setTimeout(ok));
  /** Pictures until all of them stand, the most time that one gave (ms), and the most parts that ended in one. `wide`: the car is
   *  parked, as in the release check. */
  const build = async ({ drawMs, stretch, wide = true, parts = FAR }) => {
    Object.assign(phase, { drawMs, stretch });
    let time = 0, n = 0, most = 0, stand = 0, together = 0;
    const q = createStartQueue({ at: { x: 20000, z: 0 }, now: () => time });
    parts.forEach((ms, i) => q.later(`far ${i}`, [i, 0], function* () { for (let left = ms; left > 0; left -= PIECE) { time += Math.min(PIECE, left); yield; } }, () => { stand++; }));
    q.started();
    for (; q.pending() && n < 3000; n++) {
      const t0 = time, before = stand;
      q.pump({ x: 0, z: 0 }, wide); await picture();
      most = Math.max(most, time - t0); together = Math.max(together, stand - before);
    }
    return { n, most, together };
  };
  try {
    // One picture in 2.4 s: with a picture of its own for every small part the far places alone took two of the check's five minutes.
    const slow = await build({ drawMs: 2400, stretch: STRETCH_MAX });
    assert.ok(slow.n <= 7, `${slow.n} pictures`);
    assert.ok(slow.most <= 2400 * SLOW_SHARE + PIECE, `${slow.most} ms of one picture`);
    // A computer that draws in time gives a far place no more than before, also after two long pictures (their middle one is long too).
    for (const drawMs of [16, 600]) {
      assert.ok((await build({ drawMs, stretch: 1, wide: false, parts: [200] })).most < STEP_MS + PIECE, `in play, ${drawMs} ms`);
      const menu = await build({ drawMs, stretch: 1, parts: [100, 1, 1, 1] });
      assert.ok(menu.most < MENU_STEP_MS + PIECE, `on the menu, ${drawMs} ms: ${menu.most} ms`);
      assert.equal(menu.together, 1, `on the menu, ${drawMs} ms: one part a picture`);
    }
    // While the start menu waits for its visitor the turns of a far place stay short, behind the photo and after it: a press is answered between two of them.
    const waiting = { drawMs: 2400, stretch: STRETCH_MAX, parts: [500] };
    Object.assign(phase, { settling: true, share: MENU_SHARE });
    assert.ok((await build(waiting)).most < SETTLE_STEP_MS * MENU_SHARE + PIECE, 'behind the photo');
    phase.settling = false;
    assert.ok((await build(waiting)).most < MENU_STEP_MS * STRETCH_MAX + PIECE, 'the city stands, and the menu still waits');
    Object.assign(phase, { settling: was.settling, share: was.share });
    // What is left of a picture goes only to a part that may have its turn now, and never in front of who waits for a job's result.
    Object.assign(phase, { drawMs: 2400, stretch: STRETCH_MAX });
    const did = [], car = { x: 0, z: 0 }, q = createStartQueue({ at: { x: 20000, z: 0 }, now: () => 0 });
    for (const [name, x] of [['a', 100], ['b', 200], ['next', HERE_M + 1], ['far', -6000], ['farther', -7000]]) q.later(name, [x, 0], () => did.push(name));
    q.started();
    for (let i = 0; i < 3; i++) { q.pump(car, true, HERE_M); await picture(); }
    assert.deepEqual(did, ['a', 'b'], 'behind the loading photo: what it waits for');
    for (let i = 0; i < 3; i++) { q.pump(car, false); await picture(); }
    assert.deepEqual(did, ['a', 'b', 'next'], 'in play: what is near');
    void q.job('the city', (function* () { yield; did.push('job'); })()).then(() => did.push('its result'));
    q.pump(car, true); await picture();
    assert.deepEqual(did.slice(3), ['job', 'its result']);
    q.pump(car, true); await picture();
    assert.deepEqual(did.slice(5), ['far', 'farther'], 'parked: all that is left, in one picture');
    // The same when the job, or the part, took more than one picture: `long` takes two seconds.
    let time = 0;
    const long = function* () { for (let ms = 0; ms < 2000; ms += PIECE) { time += PIECE; yield; } }, told = [], stood = [];
    const second = createStartQueue({ at: { x: 20000, z: 0 }, now: () => time });
    second.later('a place', [6, 0], () => told.push('a place'));
    second.started();
    void second.job('the city', long()).then(() => told.push('its result'));
    for (let i = 0; i < 3; i++) { second.pump(car, true); await picture(); }
    assert.deepEqual(told, ['its result', 'a place']);
    // The car drives off while a part is half built: what the part leaves of a picture goes to what is near the car now.
    const third = createStartQueue({ at: { x: 20000, z: 0 }, now: () => time });
    for (const [name, x, build] of [['half', 100, long], ['behind', 300], ['ahead', 8200]]) third.later(name, [x, 0], build ?? (() => {}), () => stood.push(name));
    third.started();
    third.pump(car, true); await picture();
    third.pump({ x: 8000, z: 0 }, false); await picture();
    assert.deepEqual(stood, ['half', 'ahead']);
  } finally { Object.assign(phase, was); }
});

test('start queue: behind the loading photo only the parts that it waits for have a turn', async () => {
  const { createStartQueue, HERE_M } = await import('./start-queue.js');
  const built = [], asked = [], car = { x: 0, z: 0 }, site = { here: [0, HERE_M - 1], next: [0, HERE_M + 1], far: [-6000, 0] };
  const q = createStartQueue({ at: { x: 20000, z: 0 } }); // (all of them wait)
  void q.code({ here: [site.here, async () => (asked.push('here'), {})], far: [site.far, async () => (asked.push('far'), {})] });
  for (const name of ['here', 'next', 'far']) q.later(name, site[name], () => built.push(name));
  q.started();
  const frames = async (n, parts) => { for (let i = 0; i < n; i++) { q.pump(car, true, parts); await new Promise((r) => setTimeout(r, 1)); } };
  assert.equal(q.pendingHere(car), true);
  await frames(30, HERE_M);
  assert.deepEqual([built, asked], [['here'], ['here']], 'the others take no time from it, their code neither');
  assert.deepEqual([q.pendingHere(car), q.pending()], [false, 2]);
  await frames(30, true);
  assert.deepEqual([built, asked], [['here', 'next', 'far'], ['here', 'far']]);
});

test('the game\'s own long work goes first, a little after each frame, and hands over its result or its error', async (t) => {
  const { createStartQueue } = await import('./start-queue.js');
  const { phase } = await import('./ready.js');
  let time = 0;
  const q = createStartQueue({ at: { x: 0, z: 0 }, now: () => time }), did = [];
  const work = function* (name, n) { for (let i = 0; i < n; i++) { did.push(name); time += 3; yield; } return name + ' done'; };
  q.later('far', [-1600, 0], () => did.push('far'), () => {});
  q.started();
  const frame = async (parts) => { q.pump({ x: 0, z: 0 }, false, parts); await new Promise((ok) => setTimeout(ok, 2)); };
  for (let i = 0; i < 5; i++) await frame(false);
  assert.deepEqual(did, [], 'no part before the whole city is in');
  const city = q.job('the whole city', work('city', 5)), after = q.job('after it', work('after', 1));
  assert.equal(q.pending(), 3);
  await frame(false);
  assert.deepEqual(did, ['city', 'city'], 'two steps of 3 ms fill the 4 ms of a frame');
  assert.equal(q.info().running, 'the whole city');
  for (let i = 0; i < 5; i++) await frame(false);
  assert.deepEqual([await city, await after, did.length, q.pending()], ['city done', 'after done', 6, 1]);
  assert.deepEqual([q.info().built, q.info().order, q.info().jobs.map(([name]) => name)], [0, [], ['the whole city', 'after it']]);
  const broken = q.job('broken', (function* () { yield; throw Error('no'); })());
  broken.catch(() => {});
  for (let i = 0; i < 3; i++) await frame(false);
  await assert.rejects(broken, /no/);
  assert.equal(q.info().failed, 0, 'who asked for the job has its error');
  // (?buildSteps=0: in one go, for measurements)
  t.after(() => { delete phase.whole; });
  phase.whole = true;
  did.length = 0;
  q.job('whole', work('whole', 7));
  await frame(false);
  assert.equal(did.length, 7);
  delete phase.whole;
  for (let i = 0; i < 6 && q.pending(); i++) await frame(true);
  assert.equal(did.at(-1), 'far');
});

test('a linking shader program is asked about within a small time a frame, and not at every draw', async () => {
  const { createReadyAsker } = await import('./shader-gate.js');
  let t = 0;
  const program = (linked = () => false, cost = 0.4) => ({ n: 0, isReady() { this.n++; t += cost; return linked(); } });
  const asker = createReadyAsker({ now: () => t });
  let done = false;
  const a = program(() => done);
  asker.frame();
  for (let i = 0; i < 5; i++) assert.equal(asker.ready(a), false);
  assert.equal(a.n, 1);
  for (let i = 0; i < 40; i++) { asker.frame(); asker.ready(a); }
  assert.ok(a.n >= 5 && a.n <= 9, `${a.n} questions in 40 frames`);
  done = true;
  for (let i = 0; i < 9; i++) { asker.frame(); asker.ready(a); }
  const n = a.n;
  assert.equal(asker.ready(a), true);
  assert.equal(a.n, n); // (a linked program is not asked about again)
  // many at once: the frame's time is the limit, and each gets its turn
  const many = Array.from({ length: 30 }, () => program());
  asker.frame();
  for (const p of many) asker.ready(p);
  assert.ok(many.filter((p) => p.n).length <= 3);
  for (let i = 0; i < 40; i++) { asker.frame(); for (const p of many) asker.ready(p); }
  assert.ok(many.every((p) => p.n > 0));
});

test('the first seconds of each drive have no limit on questions', async () => {
  const { createStartWindow } = await import('./shader-gate.js');
  const free = createStartWindow(5000);
  assert.equal(free(false, 0), false);
  assert.equal(free(true, 1000), true);
  assert.equal(free(true, 5999), true);
  assert.equal(free(true, 6000), false);
  assert.equal(free(false, 7000), false);
  assert.equal(free(true, 8000), true); // (back from the menu: a new drive)
});

test('in Chrome a frame stops asking once a question was slow, and asks again in the next one', async () => {
  const { createReadyAsker } = await import('./shader-gate.js');
  let t = 0, cost = 0.01;
  const programs = Array.from({ length: 40 }, () => ({ n: 0, linked: false, isReady() { this.n++; t += cost; return this.linked; } }));
  const asker = createReadyAsker({ now: () => t, turnsOff: true });
  for (let i = 0; i < 5; i++) { asker.frame(); for (const p of programs) asker.ready(p, 2); }
  assert.ok(programs.every((p) => p.n === 5)); // (quick questions: everyone, every frame)
  cost = 50;
  asker.frame();
  for (const p of programs) asker.ready(p, 2);
  assert.equal(programs.reduce((n, p) => n + p.n, 0), 201); // (one slow answer ends this frame's questions)
  cost = 0.01;
  for (const p of programs) p.linked = true;
  asker.frame();
  assert.ok(programs.every((p) => asker.ready(p, 2)));
});

test('questions about linked programs are limited only in the engine of Safari, unless the address says so', async () => {
  const { asksLimited } = await import('./shader-gate.js');
  const p = (s) => new URLSearchParams(s);
  assert.equal(asksLimited(p(''), 'Google Inc.'), false);
  assert.equal(asksLimited(p(''), 'Apple Computer, Inc.'), true);
  assert.equal(asksLimited(p('askLimit=1'), 'Google Inc.'), true);
  assert.equal(asksLimited(p('askLimit=0'), 'Apple Computer, Inc.'), false);
});

test('pictures go up in strips in every browser, unless the address says so', async () => {
  const { stripsAllowed } = await import('./governor.js');
  assert.equal(stripsAllowed(new URLSearchParams('')), true);
  assert.equal(stripsAllowed(new URLSearchParams('texStrips=0')), false);
});

test('shader gate: the menu makes linked programs ready to use, a few a frame, each one once', async () => {
  const { createPrimer } = await import('./shader-gate.js');
  let t = 0;
  const make = (linked) => ({ linked, uses: 0, asked: 0, isReady() { this.asked++; return this.linked; }, getUniforms() { this.uses++; t += 2; }, getAttributes() {} });
  const programs = Array.from({ length: 10 }, () => make(true));
  const prime = createPrimer({ now: () => t, budgetMs: 4 });
  assert.equal(prime(programs), 2); // (2 ms each, 4 ms a frame)
  for (let i = 0; i < 8; i++) prime(programs);
  assert.ok(programs.every((p) => p.uses === 1));
  // Programs that are still linking are not used, end the frame's questions, and do not stop the ones behind them.
  const waiting = Array.from({ length: 6 }, () => make(false)), late = make(true);
  const all = [...programs, ...waiting, late];
  prime(all);
  assert.equal(waiting.reduce((n, p) => n + p.asked, 0), 4);
  for (let i = 0; i < 6; i++) prime(all);
  assert.equal(late.uses, 1);
  assert.ok(waiting.every((p) => p.uses === 0));
  assert.equal(prime([]), 0);
});

test('shader gate: behind the poster the programs that a picture waited for are read right after it, the most important first', async () => {
  const { createReadAhead } = await import('./shader-gate.js');
  let t = 0;
  const taken = [], ahead = createReadAhead({ now: () => t, budgetMs: 40, take(program) { taken.push(program); t += 15; } });
  ahead.awaits('far', 2); ahead.awaits('house', 2); ahead.awaits('tower', 1); ahead.awaits('road', 0);
  ahead.awaits('house', 1); ahead.awaits('house', 2); // (a program is as important as the most important thing drawn with it)
  ahead.frame(true);
  assert.deepEqual(taken, ['road', 'house', 'tower']); // (15 ms each: the rest comes after the next picture)
  ahead.frame(true);
  assert.equal(taken.length, 3); // (that picture waited for nothing)
  ahead.awaits('far', 2);
  ahead.frame(false); // (the game is open, or the graphics process is busy)
  assert.equal(taken.length, 3);
});

test('shader gate: the menu compiles what has changed since the warm-up, and nothing twice', async () => {
  const { createLateCompiler } = await import('./shader-gate.js');
  const material = { version: 0 }, other = { version: 0 };
  const mesh = (m, more = {}) => ({ isMesh: true, material: m, children: [], geometry: { attributes: { position: 1 } }, ...more });
  const a = mesh(material), b = mesh(material), pair = mesh([material, other]), many = mesh(material, { isInstancedMesh: true });
  const scene = { children: [a, b, pair, many, { children: [] }] };
  const handed = [];
  const step = createLateCompiler({ compile: (list) => handed.push(...list), read: 3, most: 2, rest: 1 });
  for (let i = 0; i < 20; i++) step(scene);
  assert.ok(handed.includes(pair) && handed.includes(many));
  assert.equal(handed.filter((o) => o === a || o === b).length <= 1, true); // (the same material on the same kind of object)
  const n = handed.length;
  for (let i = 0; i < 20; i++) step(scene);
  assert.equal(handed.length, n);
  other.version++; // (its maps came in)
  for (let i = 0; i < 20; i++) step(scene);
  assert.deepEqual(handed.slice(n), [pair]);
});

test('graphics commands: a dark spot light is sent once, then only when it is lit; a matrix array only when it changes', async () => {
  const { skipDark, sendChanged } = await import('./uniform-thrift.js');
  let sent = 0;
  const light = { setValue() { sent++; } }, rgb = (v) => ({ color: { r: v, g: v, b: v } });
  skipDark(light);
  for (let i = 0; i < 3; i++) light.setValue(null, rgb(0));
  assert.equal(sent, 1);
  light.setValue(null, rgb(1)); light.setValue(null, rgb(1));
  assert.equal(sent, 3); // (a lit light always goes to three, which compares its numbers)
  light.setValue(null, rgb(0)); light.setValue(null, rgb(0));
  assert.equal(sent, 4);
  let arrays = 0;
  const matrices = { setValue() { arrays++; } }, value = [{ elements: new Array(16).fill(0) }];
  sendChanged(matrices);
  matrices.setValue(null, value); matrices.setValue(null, value);
  assert.equal(arrays, 1);
  value[0].elements[13] = 2;
  matrices.setValue(null, value); matrices.setValue(null, value);
  assert.equal(arrays, 2);
});

test('solid things are drawn program by program, and else in three\'s own order', async () => {
  const { byProgram } = await import('./uniform-thrift.js');
  const item = (id, material, program, z, renderOrder = 0) => ({ groupOrder: 0, renderOrder, material: { id: material, __fcProgram: program }, materialVariant: 0, z, id });
  const list = [item(1, 1, 7, 1), item(2, 2, 3, 1), item(3, 3, 7, 1), item(4, 1, 7, 0), item(5, 9, 1, 0, 2), item(6, 4, undefined, 0)];
  assert.deepEqual(list.sort(byProgram).map((i) => i.id), [6, 2, 4, 1, 3, 5]);
});

test('the road, the walls and the ground are drawn after what stands on them, also when their programs were made first', async () => {
  const { byProgram, installUniformThrift } = await import('./uniform-thrift.js');
  let sort = null;
  const programs = new Map(), props = { get: (material) => ({ currentProgram: programs.get(material) }) };
  const renderer = { properties: props, renderBufferDirect() {}, setOpaqueSort(by) { sort = by; } };
  installUniformThrift({ renderer });
  // (the order in which a start that waits for the street makes them: the street first, the car and the lamps later)
  const names = ['fc:ground', 'fc:far', 'fc:building-flat', 'fc:building', 'fc:road-uv', 'fc:road', 'fc:water', 'paint', 'lamp_cobra', 'fc:signal-pole', ''];
  const items = names.map((name, k) => {
    const material = { id: 100 - k, name };
    programs.set(material, { id: k, getUniforms: () => ({ map: {} }) });
    renderer.renderBufferDirect(null, null, null, material, null, null);
    return { groupOrder: 0, renderOrder: 0, material, materialVariant: 0, z: 1, id: k };
  });
  assert.equal(sort, byProgram);
  assert.deepEqual(items.sort(sort).map((i) => i.material.name), ['paint', 'lamp_cobra', 'fc:signal-pole', '', 'fc:road-uv', 'fc:road', 'fc:building-flat', 'fc:building', 'fc:ground', 'fc:far', 'fc:water']);
  // (a program that is made again, for another light, changes nothing of it)
  programs.set(items[8].material, { id: 50, getUniforms: () => ({ map: {} }) });
  renderer.renderBufferDirect(null, null, null, items[8].material, null, null);
  assert.equal(items.sort(sort)[8].material.name, 'fc:ground');
});

test('files on their way put the frame-rate watch off for 30 seconds, not for the whole drive', () => {
  assert.equal(mayJudge(5000, false), false);
  assert.equal(mayJudge(10000, false), true);
  assert.equal(mayJudge(20000, true), false);
  assert.equal(mayJudge(30000, true), true);
});

test('new programs go out a few at a time while the graphics process is slow, and freely when it is not', async () => {
  const { createFirstDrawPace, FIRST_PRICE, COST_MS, BEHIND_MS, PATIENCE_MS, A_SECOND } = await import('./first-draw-pace.mjs');
  const drive = (price, usual = 1) => {
    let t = 0, freeAt = 0, cost = 0, most = 0, frames = 0, left = 100;
    const pace = createFirstDrawPace({ now: () => t, fence: () => (freeAt = Math.max(freeAt, t) + cost), passed: (at) => t >= at });
    for (let i = 0; i < 5; i++) { cost = usual; pace.frame(); t += 16; }
    while (left > 0 && frames < 5000) {
      let n = 0;
      while (left > 0 && pace.may()) { left--; n++; }
      cost = usual + n * price; pace.frame(); t += 16; frames++;
      most = Math.max(most, n);
    }
    return { most, frames, left };
  };
  const stored = drive(0), cold = drive(60);
  assert.equal(stored.left, 0); assert.ok(stored.frames <= 12, `${stored.frames} frames`);
  assert.equal(cold.left, 0); assert.ok(cold.most <= COST_MS / FIRST_PRICE, `${cold.most} in one frame`);
  assert.ok(cold.frames < 100 * (60 + BEHIND_MS + 32) / 16);
  // (small programs between the dear ones do not open the gate)
  let t = 0, freeAt = 0, cost = 0, worst = 0;
  const pace = createFirstDrawPace({ now: () => t, fence: () => (freeAt = Math.max(freeAt, t) + cost), passed: (at) => t >= at });
  for (let i = 0; i < 1200; i++) { let ms = 0; while (pace.may()) ms += pace.stats.firsts % 10 < 6 ? 2 : 80; worst = Math.max(worst, ms); cost = 1 + ms; pace.frame(); t += 16; }
  assert.ok(worst <= 330, `${worst} ms in one frame`);
  // (a chip that needs a second for every frame: the city still fills, at some four a second)
  assert.ok(drive(60, 1000).frames < (PATIENCE_MS + 100 / A_SECOND * 1000 + 1000) / 16);
});

test('behind the loading photo a slow chip gets its new programs in few pictures, and a quick one no later than before', async () => {
  const { createFirstDrawPace, PHOTO_COST_MS, PHOTO_PRICE, PHOTO_AT_LEAST } = await import('./first-draw-pace.mjs');
  const { createPictureLine } = await import('./picture-line.mjs');
  // The chip needs `own` ms for the picture itself and `each` for a new program. Pictures as main.js sends them (pictureDue): ten a second when those of
  // the last one are made, else four, and none while the chip is late (picture-line.mjs). rule: at least so many a picture, and none while they are made.
  const start = (own, each, rule) => {
    let t = 0, freeAt = 0, left = 200, pictures = 0, sentAt = -1000, most = 0;
    const chip = { now: () => t, fence: () => Math.max(freeAt, t), passed: (at) => t >= at };
    const pace = createFirstDrawPace({ ...chip, costMs: () => PHOTO_COST_MS }), line = createPictureLine(chip); pace.guess(PHOTO_PRICE);
    for (; left > 0 && t < 600_000; t += 16) {
      const made = pace.made();
      if (!line.late() && (made || !rule) && t - sentAt >= (made ? 100 : 250)) {
        let n = 0; while (n < left && pace.may(rule)) n++;
        if (n < left) pace.hold();
        left -= n; sentAt = t; pictures++; most = Math.max(most, n); freeAt = Math.max(freeAt, t) + own + n * each; line.sent(true);
      }
      pace.frame();
    }
    return { s: Math.max(t, freeAt) / 1000, pictures, most };
  };
  for (const [own, each, share] of [[150, 40, .75], [300, 20, .4], [300, 40, .45], [300, 120, .7], [600, 40, .45], [8, 5], [8, 45], [30, 20], [60, 30]]) {
    const now = start(own, each, PHOTO_AT_LEAST), before = start(own, each);
    assert.ok(share ? now.s < before.s * share : now.s <= before.s + .1, `${now.s} s, before ${before.s}: a picture ${own} ms, a program ${each}`);
    if (share) assert.ok(now.most <= PHOTO_AT_LEAST && now.pictures <= 18, `${now.pictures} pictures, ${now.most} programs in one`);
  }
  // (the gate asks by this rule: shader-gate.spec-node.mjs. main.js sends no picture while they are made, but for those that the photo's end needs)
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /if \(!\(airPhase\.settling \|\| mapCovers\) \|\| everyFrame\) return true;\s*if \(airPhase\.chipMakes\?\.\(\)\) return false;/);
});

test('the menu finds one object for each program that no frame has drawn, the smallest, and puts its pictures back', async () => {
  const { createDrawPicker, withStandIns } = await import('./menu-draws.mjs');
  const T = await import('three');
  const programs = new Map(), done = new Set();
  const a = new T.MeshStandardMaterial(), b = new T.MeshStandardMaterial(), c = new T.MeshStandardMaterial();
  programs.set(a, 'A'); programs.set(b, 'B'); // (c is not compiled yet)
  const root = new T.Group();
  const big = new T.Mesh(new T.SphereGeometry(1, 64, 64), a), small = new T.Mesh(new T.BoxGeometry(), a), other = new T.Mesh(new T.BoxGeometry(), b);
  const hidden = new T.Group(); hidden.visible = false; hidden.add(new T.Mesh(new T.PlaneGeometry(), a));
  root.add(big, small, other, hidden, new T.Mesh(new T.BoxGeometry(), c));
  const picker = createDrawPicker({ programOf: (m) => programs.get(m), drawn: (p) => done.has(p), able: (o) => o.isMesh });
  assert.deepEqual(new Set(picker.frame(root).map((f) => f.object)), new Set([small, other]));
  done.add('A');
  assert.deepEqual(picker.frame(root).map((f) => f.object), [other]);
  const own = new T.Texture(); own.channel = 1; b.map = own;
  withStandIns(b, () => { assert.notEqual(b.map, own); assert.equal(b.map.channel, 1); });
  assert.equal(b.map, own);
});

test('a program that three released does not keep the start waiting, and no waiting program blocks the others', async () => {
  const { settlePending } = await import('./shader-gate.js');
  const make = (linked) => ({ program: {}, usedTimes: 1, linked });
  const isReady = (p) => p.linked;
  const gone = { ...make(false), program: undefined }, unused = { ...make(false), usedTimes: 0 };
  const pending = new Map([[gone, 0], [unused, 0]]);
  assert.equal(settlePending(pending, { isReady, now: 10, maxMs: 1000 }), 0);
  // twelve that never link stand in front of a linked one: it leaves on the second call
  for (let i = 0; i < 12; i++) pending.set(make(false), 0);
  const good = make(true); pending.set(good, 0);
  settlePending(pending, { isReady, now: 10, maxMs: 1000 });
  settlePending(pending, { isReady, now: 20, maxMs: 1000 });
  assert.equal(pending.has(good), false);
  assert.equal(pending.size, 12);
  assert.equal(settlePending(pending, { isReady, now: 1001, maxMs: 1000 }), 0);
  const waits = make(false); pending.set(waits, 0);
  assert.equal(settlePending(pending, { isReady: () => assert.fail('asked'), now: 10, maxMs: 1000, most: 0 }), 1);
});

test('the start waits for the programs that are left, for some seconds at most, and not on a chip that would not finish', async () => {
  const { createLeftOver, LEFT_MS, LEFT_LOOK_MS } = await import('./shader-gate.js');
  let t = 0;
  const now = () => t;
  /** Asks 10 times a second for ms; `rate` programs go out a second. The last answer and how many went out. */
  const run = (rule, ms, rate, from = 0) => { let yes, drawn = from; for (const end = t + ms; t < end; t += 100) { drawn += rate / 10; yes = rule.ask(100, true, drawn); } return [yes, drawn]; };
  assert.equal(createLeftOver({ now }).ask(100, false, 0), false); // stored: no wait
  assert.equal(createLeftOver({ now }).ask(0, true, 0), false);
  assert.equal(run(createLeftOver({ now }), LEFT_MS - 500, 15)[0], true);
  assert.equal(run(createLeftOver({ now }), LEFT_MS + 500, 15)[0], false);
  assert.equal(run(createLeftOver({ now }), LEFT_LOOK_MS + 500, 1)[0], false); // a slow chip
  // time in which the start waits for something else does not count
  const broken = createLeftOver({ now });
  const [, drawn] = run(broken, 1000, 15);
  broken.pause(); t += 5000;
  assert.equal(run(broken, LEFT_MS - 1500, 15, drawn)[0], true);
});

test('programs count as stored after twenty quick questions, and never again after a slow row', async () => {
  const { createStoredWatch, createFirstDrawPace, STORED_READS, MOST } = await import('./first-draw-pace.mjs');
  const watch = createStoredWatch();
  for (let i = 0; i < STORED_READS - 1; i++) watch.note(1);
  assert.equal(watch.stored(), false); // not known yet
  watch.note(1);
  assert.equal(watch.stored(), true);
  // a stored visit is not paced, whatever the markers say
  const pace = createFirstDrawPace({ fence: () => 0, passed: () => true, now: () => 0, stored: watch.stored });
  let n = 0; while (n <= MOST && pace.may()) n++;
  assert.equal(n, MOST);
  watch.note(200);
  assert.equal(watch.stored(), false);
  for (let i = 0; i < 100; i++) watch.note(0.1);
  assert.equal(watch.stored(), false);
});

test('new programs that go out while eight markers are on the way wait for a marker of their own', async () => {
  const { createFirstDrawPace } = await import('./first-draw-pace.mjs');
  let t = 0, made = 0, passedTo = 0;
  const pace = createFirstDrawPace({ fence: () => ++made, passed: (m) => m <= passedTo, now: () => t });
  for (let i = 0; i < 8; i++) { t += 16; pace.frame(); }
  pace.note(); t += 16; pace.frame(); // no ninth marker
  assert.equal(made, 8);
  passedTo = 8; t += 16;
  assert.equal(pace.clear(), false); // all eight are passed, the new program is not known to be
  pace.frame();
  assert.equal(made, 9);
  assert.equal(pace.clear(), false);
  passedTo = 9; pace.frame();
  assert.equal(pace.clear(), true);
});
