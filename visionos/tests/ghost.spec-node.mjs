// The ghost race in the visionOS drive against its source, the web game's ghost races (waterfront/ghost):
//  - JavaScriptCore has no btoa or atob, which the game packs a run with: the bundle's own
//    (core/base64.mjs) are the web's, string for string and failure for failure;
//  - a race records the player's run, the car's place every sixth tick from the green light, and
//    keeps it as the game's shelf keeps it: a faster run replaces it, a slower one does not;
//  - the next race shows it as the game's own createGhostRace, run beside the core on the same clock
//    and the same car, shows it every tick: the car where the run was (a tick ahead, for the app to
//    draw between ticks: ghostPoseAt one tick on), lifted as the fleet's cars are drawn; its tag; and
//    the line under the race's status ("Ghost +1.2 s", ahead or behind);
//  - none with the choice "No ghost", kept as the game keeps the choice; and through the bridge in
//    a context with no btoa or atob of its own, as under JavaScriptCore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { RACE_PHASES } from '../core/race-session.mjs';
import { btoa as ownBtoa, atob as ownAtob } from '../core/base64.mjs';
import { createGhostRace } from '../../waterfront/ghost/race.mjs';
import { createGhostShelf, GHOST_KEY, HZ } from '../../waterfront/ghost/run.mjs';
import { GHOST, decodeGhost, ghostPoseAt } from '../../waterfront/ghost/codec.mjs';
import { OPENING_RECORD } from '../../waterfront/sticky/board.mjs';
import { fleetDrawLift } from '../../waterfront/vehicle-ground.mjs';
import { formatTime } from '../../waterfront/profile/watch.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const GHOST_FIELDS = ['ghostOn', 'ghostX', 'ghostY', 'ghostZ', 'ghostHeading', 'ghostPitch', 'ghostLift'];
const TURN = Math.PI * 2;

test('the bundle\'s btoa and atob are the web\'s: every byte, padded or not, and the same failures', () => {
  let seed = 11;
  const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const all = String.fromCharCode(...Array.from({ length: 256 }, (_, i) => i));
  assert.equal(ownBtoa(all), btoa(all));
  assert.equal(ownAtob(btoa(all)), all);
  for (let n = 0; n < 400; n++) {
    let s = '';
    const length = Math.floor(rand() * 48);
    for (let i = 0; i < length; i++) s += String.fromCharCode(Math.floor(rand() * 256));
    const packed = btoa(s);
    assert.equal(ownBtoa(s), packed);
    for (const text of [packed, packed.replace(/=+$/, ''), packed.replace(/(.{4})/g, '$1\n ')]) assert.equal(ownAtob(text), atob(text), JSON.stringify(text));
  }
  const outcome = (f, text) => { try { return { ok: f(text) }; } catch { return { failed: true }; } };
  for (const text of ['', 'A', 'AB', 'ABC', 'ABCD', 'AB==', 'ABC=', 'A===', 'AB=', '====', 'AB=C', 'ABCDE', 'AB-_', 'AB_D', ' A B\tC\nD ', 'QQ', 'QUI', 'QUJD', 'Q', 'ÿAB', 'AB CD=', 'ABC==']) {
    assert.deepEqual(outcome(ownAtob, text), outcome(atob, text), JSON.stringify(text));
  }
  for (const text of ['Ā', 'ok€', '\ud83d']) assert.deepEqual(outcome(ownBtoa, text), outcome(btoa, text), JSON.stringify(text));
});

/**
 * One race on the opening course with the game's race test driver, from the count to the banner.
 * Beside the core, the game's own createGhostRace on the same clock (the race session's: race/index.js
 * clock()) and its own shelf over a copy of what the device kept, ticked with the car the core's race
 * ticked on (the car as the tick before left it) and asked for its frame a tick on, as the core asks.
 */
function race(kept, { boost, ghost } = {}) {
  const core = createDriveCore(json);
  core.startRace({ rivals: 3, seed: 7, kept, ...(ghost ? { ghost } : {}) });
  const session = core.race;
  const clock = () => ({ phase: session.state.phase, raceId: session.state.raceId, courseId: session.course.id,
    ticks: session.state.phase === 'racing' ? session.state.tick - session.state.startTick : 0, crossed: session.crossedAt('player') });
  const store = new Map(Object.entries(session.kept()));
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const seen = { shown: false, pose: null, label: '', line: null, tone: null };
  const twin = createGhostRace({
    race: { clock }, shelf: createGhostShelf(storage), board: () => null,
    view: { load() {}, setLabel(t) { seen.label = t; }, update(p) { seen.shown = true; seen.pose = { ...p }; }, hide() { seen.shown = false; } },
    line: { show(t, k) { seen.line = t; seen.tone = k; }, hide() { seen.line = null; seen.tone = null; } },
  });
  const ticks = [], stores = [], samples = [];
  let f = core.frame(), t = 0;
  for (const e of core.takeEvents()) if (e.type === 'store') stores.push({ tick: -1, key: e.key, text: e.text });
  do {
    const before = { x: f.x, y: f.y, z: f.z, heading: f.heading };
    f = core.stepRaceDriver({ boost });
    for (const e of core.takeEvents()) if (e.type === 'store') stores.push({ tick: t, key: e.key, text: e.text });
    twin.tick(before);
    twin.frame(1, before);
    const c = clock();
    // (the recorder's samples: every sixth tick from the green light until the line)
    if (c.phase === 'racing' && c.crossed === null && c.ticks % (HZ / GHOST.rate) === 0) samples.push({ i: c.ticks / (HZ / GHOST.rate), ...before });
    ticks.push({ t, phase: c.phase, clockTicks: c.ticks, frame: GHOST_FIELDS.map((k) => f[k]), text: core.raceText().ghost,
      twin: { frame: seen.shown ? [1, seen.pose.x, seen.pose.y, seen.pose.z, seen.pose.heading, seen.pose.pitch ?? 0, fleetDrawLift(seen.pose.x, seen.pose.z)] : [0, 0, 0, 0, 0, 0, 0],
        text: seen.line !== null || seen.label ? { line: seen.line, tone: seen.tone, label: seen.label } : null } });
    t++;
  } while (f.racePhase < RACE_PHASES.banner && t < 60 * 300);
  return { core, ticks, stores, samples, kept: session.kept(), crossed: session.crossedAt('player'), twinKept: Object.fromEntries(store) };
}

/** The run a race kept on the device: the game's ghost store, read as the game's shelf reads it. */
const runOf = (kept) => (kept[GHOST_KEY] ? JSON.parse(kept[GHOST_KEY]).runs?.[OPENING_RECORD.id] ?? null : null);

let first, faster, slower;
test('a race records the player\'s run and keeps it as the game keeps it; a faster run replaces it, a slower one does not', () => {
  // The first race on this device: nothing to race, and the run is kept at the line.
  first = race({}, { boost: false });
  assert.ok(first.ticks.every((k) => k.frame.every((v) => v === 0) && k.text === null), 'no ghost on a first race');
  const kept = first.stores.filter((s) => s.key === GHOST_KEY);
  assert.equal(kept.length, 1, 'the run is kept once');
  const ms = Math.round(+first.crossed.toFixed(2) * 1000);
  const run = runOf(first.kept);
  assert.equal(run.ms, ms, 'kept at the time the leaderboard reads (hundredths of a second)');
  // (the game's own shelf, keeping the same run in an empty store, writes the same text)
  const store = new Map();
  createGhostShelf({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }).keep(OPENING_RECORD.id, ms, run.data);
  assert.equal(kept[0].text, store.get(GHOST_KEY));
  assert.equal(first.kept[GHOST_KEY], first.twinKept[GHOST_KEY], 'the game\'s ghost race beside it kept the same run');
  // Kept the tick after the line, as the game's ghost race keeps it (the race's clock reads the crossing then).
  const line = first.ticks.findIndex((k) => k.phase !== 'racing' && k.clockTicks === 0 && k.t > 200);
  assert.ok(Math.abs(kept[0].tick - line) <= 1, `kept at tick ${kept[0].tick}, the race left 'racing' at ${line}`);
  // The run is the car's place every sixth tick from the green light, to the centimetre.
  const ghost = decodeGhost(run.data), need = Math.ceil(ms / 1000 * GHOST.rate) + 1;
  assert.ok(first.samples.length >= need - 1, 'a sample every tenth of a second to the line');
  assert.equal(ghost.count, Math.min(first.samples.length, need), 'the run ends on the first sample at or after the line');
  assert.deepEqual(first.samples.map((s) => s.i), first.samples.map((_, i) => i));
  for (const s of first.samples.slice(0, ghost.count)) {
    assert.ok(Math.abs(ghost.x[s.i] - s.x) <= 0.005 + 1e-9 && Math.abs(ghost.z[s.i] - s.z) <= 0.005 + 1e-9 && Math.abs(ghost.y[s.i] - s.y) <= 0.005 + 1e-6, `sample ${s.i}`);
    const turn = Math.abs(((ghost.heading[s.i] - s.heading) % TURN + TURN * 1.5) % TURN - TURN / 2);
    assert.ok(turn <= TURN / 65536 + 1e-9, `sample ${s.i} heading`);
  }
  console.log(`first race: ${(ms / 1000).toFixed(2)} s, ${ghost.count} samples, ${run.data.length} characters`);

  // A faster race replaces it; a slower one after that does not.
  faster = race(first.kept, { boost: true });
  const newer = runOf(faster.kept);
  assert.ok(newer.ms < run.ms, `the faster run (${newer.ms} ms against ${run.ms} ms)`);
  assert.equal(faster.stores.filter((s) => s.key === GHOST_KEY).length, 1);
  assert.equal(faster.kept[GHOST_KEY], faster.twinKept[GHOST_KEY]);
  slower = race(faster.kept, { boost: false });
  assert.equal(slower.stores.filter((s) => s.key === GHOST_KEY).length, 0, 'a slower run is not kept');
  assert.equal(slower.kept[GHOST_KEY], faster.kept[GHOST_KEY]);
  console.log(`faster race: ${(newer.ms / 1000).toFixed(2)} s; the slower one after it kept nothing`);
});

test('the next race shows the kept run as the game\'s own ghost race shows it, tick for tick: the car, its tag and its line', () => {
  assert.ok(faster && slower, 'the races above ran');
  for (const [name, r, kept] of [['the faster race', faster, first.kept], ['the slower race', slower, faster.kept]]) {
    const ghost = decodeGhost(runOf(kept).data);
    let shown = 0, lines = new Set(), tones = new Set();
    for (const k of r.ticks) {
      assert.deepEqual(k.frame, k.twin.frame, `${name}, tick ${k.t}: the car where the game's ghost race puts it`);
      assert.deepEqual(k.text, k.twin.text, `${name}, tick ${k.t}: the tag and the line`);
      if (k.frame[0]) {
        shown++;
        // (a tick ahead of the race's clock while racing; on its first sample through the grid and the count)
        const seconds = k.phase === 'racing' ? (k.clockTicks + 1) / HZ : 0;
        const p = ghostPoseAt(ghost, seconds);
        assert.deepEqual(k.frame, [1, p.x, p.y, p.z, p.heading, p.pitch, fleetDrawLift(p.x, p.z)], `${name}, tick ${k.t}`);
      }
      if (k.text?.line) { lines.add(k.text.line.replace(/[0-9.]+ s$/, 'N s')); tones.add(k.text.tone); }
    }
    const label = 'Your best · ' + formatTime(runOf(kept).ms);
    assert.ok(r.ticks.filter((k) => k.text).every((k) => k.text.label === label), `${name}: the tag reads "${label}"`);
    assert.ok(shown > 1000, `${name}: the ghost drove (${shown} ticks)`);
    console.log(`${name}: the ghost showed ${shown} ticks; lines ${[...lines].join(' | ')}; tones ${[...tones].join(', ')}`);
    assert.ok(lines.has('Ghost: Your best ' + formatTime(runOf(kept).ms)), 'its time through the count');
  }
  // Racing a faster run slower: the player is behind it, and the line says so.
  const end = slower.ticks.filter((k) => k.text?.line && k.phase === 'racing').at(-1);
  assert.equal(end.text.tone, 'behind');
  assert.match(end.text.line, /^Ghost \+[0-9]+\.[0-9] s$/);
  // Past its last sample the ghost has gone home: the car shows no more, the line runs on.
  const gone = slower.ticks.findIndex((k, i) => i > 300 && k.phase === 'racing' && !k.frame[0]);
  assert.ok(gone > 0 && slower.ticks.slice(gone).every((k) => !k.frame[0]), 'gone from the street after its line');
});

test('"No ghost" shows none, and the choice is kept as the game keeps it; through the bridge with no btoa or atob of its own', () => {
  assert.ok(first, 'the races above ran');
  const core = createDriveCore(json);
  core.startRace({ rivals: 3, seed: 7, kept: first.kept, ghost: 'off' });
  const stores = core.takeEvents().filter((e) => e.type === 'store');
  assert.deepEqual(stores.map((e) => e.key), [GHOST_KEY], 'the choice is kept at once');
  const saved = JSON.parse(stores[0].text);
  assert.equal(saved.choice, 'off');
  assert.deepEqual(saved.runs, JSON.parse(first.kept[GHOST_KEY]).runs, 'the runs stay');
  for (let t = 0; t < 400; t++) {
    const f = core.stepRaceDriver({ boost: false });
    assert.ok(GHOST_FIELDS.every((k) => f[k] === 0), `tick ${t}`);
    assert.equal(core.raceText().ghost, null);
  }
  // The same choice again keeps nothing new; "My best run" brings the ghost back.
  const again = createDriveCore(json);
  again.startRace({ rivals: 3, seed: 7, kept: { ...first.kept, [GHOST_KEY]: stores[0].text }, ghost: 'off' });
  assert.deepEqual(again.takeEvents().filter((e) => e.type === 'store'), []);
  again.startRace({ rivals: 3, seed: 7, kept: { ...first.kept, [GHOST_KEY]: stores[0].text }, ghost: 'best' });
  assert.equal(JSON.parse(again.takeEvents().find((e) => e.type === 'store').text).choice, 'best');
  assert.equal(again.stepRaceDriver({ boost: false }).ghostOn, 1);

  // Through the bridge, in a context as bare as JavaScriptCore's.
  const context = vm.createContext(Object.create(null));
  assert.equal(vm.runInContext('typeof btoa + typeof atob', context), 'undefinedundefined');
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = json;
  context.kept = JSON.stringify(first.kept);
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const modes = vm.runInContext('FogCityDriveCore.MODES', context);
  bridge.startRace(3, 7, context.kept, 'best');
  const at = GHOST_FIELDS.map((k) => FRAME_FIELDS.indexOf(k));
  const mine = createDriveCore(json);
  mine.startRace({ rivals: 3, seed: 7, kept: first.kept });
  for (let t = 0; t < 300; t++) {
    const packed = bridge.tick(modes.driver, 1), f = mine.stepRaceDriver({ boost: true });
    // (where the ghost is reads only the race's clock and the kept run, not the player's driving)
    assert.deepEqual(at.map((i) => packed[i]), GHOST_FIELDS.map((k) => f[k]), `tick ${t}`);
  }
  assert.equal(JSON.parse(bridge.raceText()).ghost.label, 'Your best · ' + formatTime(runOf(first.kept).ms));
  // The bundle's own btoa packs as the web's does.
  const bytes = String.fromCharCode(...Array.from({ length: 256 }, (_, i) => 255 - i));
  context.bytes = bytes;
  assert.equal(vm.runInContext('btoa(bytes)', context), btoa(bytes));
  assert.equal(vm.runInContext('atob(btoa(bytes)) === bytes', context), true);
});
