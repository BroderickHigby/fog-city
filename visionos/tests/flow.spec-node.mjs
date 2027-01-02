// The game's free-roam flow on the headset (waterfront/flow: near misses, drifts, air and speed chained into a
// multiplier and banked as tips; core/flow-session.mjs) against the game's own attachFlow, run beside it in Node on
// the same game state every tick (tools/game-flow.mjs: index.js with its card on a small page):
//  - a made-up run on Marina Green Dr where every move and every end happens (tools/flow-drives.mjs madeUpRun):
//    tick by tick the chain, the record, the wallet's lines, the store and the card are the game's;
//  - a drive on the headset's core by hand in the traffic (FLOW_DRIVE: banked as the guided cab takes over, lost to
//    a crash, banked again, and banked at a stand on the controller): the core's own flow beside the game's,
//    fed the core's car and traffic and the loops' state as the core builds them, agree every tick, and its
//    record in the drive's one store is the game's;
//  - the frame carries the card's state and version, the bridge its text; a harness has no flow; and the bundle
//    the app runs gives the module's cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, FRAME_FIELDS } from '../core/drive-core.mjs';
import { createBridge } from '../core/bridge.mjs';
import { createFlowSession, FLOW_CARD, FLOW_SESSION } from '../core/flow-session.mjs';
import { gameFlow } from '../tools/game-flow.mjs';
import { madeUpRun, runFlowDrive, FLOW_DRIVE, steerInput } from '../tools/flow-drives.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { bridgeCall } from '../tools/export-reference.mjs';
import { loopState } from '../../waterfront/loops/state.mjs';
import { STORE_KEY, RECORD } from '../../waterfront/flow/record.mjs';
import { VIEW } from '../../waterfront/flow/view.js';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
/** The app's clock for these runs (the serial of a wallet line is kept above its seconds). */
const NOW = Date.UTC(2027, 0, 2, 12);
const drain = () => new Promise((resolve) => setImmediate(resolve));
const memory = () => { const kept = {}; return { kept, getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = String(v); } }; };
/** index.js info() less its page's view, and the core's less what it adds (the traffic it looked at). */
const gameInfo = (f) => { const { view, ...rest } = f.info(); return rest; };
const coreInfo = (i) => { const { near, ...rest } = i; return rest; };
const coreCard = (c) => { const { version, ...rest } = c; return rest; };

/** The game's own flow with the clock the core is given (record.mjs reads Date.now for a line's serial). */
async function withClock(fn) {
  const real = Date.now;
  Date.now = () => NOW;
  try { return await fn(); } finally { Date.now = real; }
}

test('the flow keeps the game\'s numbers', () => {
  assert.deepEqual(FLOW_SESSION, { reach: 30, bodies: 24, note: { best: 500, big: 2500 }, barSteps: 40 });
  assert.deepEqual(FLOW_CARD, ['', 'live', 'bank', 'bust', 'off']);
  assert.equal(RECORD.carry, 100);
  assert.deepEqual({ ...VIEW }, { result: 150, first: 330, off: 210 });
  assert.equal(STORE_KEY, 'fog-city-flow.v1');
});

test('a made-up run on Marina Green Dr: every move and every end, the game\'s flow and the headset\'s alike every tick', async () => {
  await withClock(async () => {
    const coreStore = memory(), gameStore = memory(), coreLines = [], gameLines = [];
    const session = createFlowSession({ roads: slice.roads, storage: coreStore, meter: { adjust: (id, c) => { coreLines.push([id, c]); } }, now: () => NOW });
    const game = gameFlow({ roads: slice.roads, storage: gameStore, meter: { adjust: (id, c) => { gameLines.push([id, c]); } } });
    const ends = new Set(), states = new Set(), labels = new Set();
    let tick = 0, lastEnd = null, moves = 0;
    for (const { g, look } of madeUpRun()) {
      session.step(g, look);
      game.flow.frame({ g, state: loopState(g, look) });
      await drain();
      tick++;
      const info = session.info(), card = session.card();
      assert.deepEqual(coreInfo(info), gameInfo(game.flow), `what the flow knows at tick ${tick}`);
      assert.deepEqual(coreCard(card), game.card(), `the card at tick ${tick}`);
      assert.equal(session.chain().live, game.flow.chain().live);
      if (info.ended && info.ended !== lastEnd) { lastEnd = info.ended; ends.add(info.ended.kind + ':' + info.ended.why); }
      states.add(card.state);
      if (card.moves !== moves) { moves = card.moves; labels.add(card.move); }
    }
    const info = session.info();
    for (const [type, n] of Object.entries(info.record.counts)) assert.ok(n >= 1, `${type} counted (${n})`);
    assert.deepEqual([...ends].sort(), ['bank:clock', 'bank:roam', 'bank:stop', 'bank:travel', 'bust:bump', 'bust:crash', 'bust:reset']);
    assert.deepEqual([...states].sort(), ['', 'bank', 'bust', 'live', 'off']);
    assert.ok(coreLines.length >= 2, `${coreLines.length} wallet lines`);
    assert.deepEqual(coreLines, gameLines, 'the wallet\'s lines');
    assert.match(coreLines[0][0], new RegExp(`^flow:${Math.floor(NOW / 1000)}$`));
    assert.deepEqual(coreStore.kept, gameStore.kept, 'the store');
    assert.equal(info.record.pending, null);
    console.log(`made-up run: ${tick} ticks, moves ${[...labels].join(', ')}; ends ${[...ends].join(', ')}; tips ${info.tips} cents in ${coreLines.length} lines`);
  });
});

test('a drive by hand in the traffic: the core\'s flow beside the game\'s own, on the core\'s car, traffic and loop state', async () => {
  await withClock(async () => {
    const gameStore = memory(), gameLines = [];
    const game = gameFlow({ roads: slice.roads, storage: gameStore, meter: { adjust: (id, c) => { gameLines.push([id, c]); } } });
    let fed = 0;
    const core = createDriveCore(sliceText, { traffic: true, flowGame: (g, look) => { fed++; game.flow.frame({ g, state: loopState(g, look) }); } });
    core.playgroundClock(NOW);
    let kept = null, lastEnd = null, moves = 0;
    const ends = [], labels = [], versions = new Set();
    const ticks = await runFlowDrive(core, async (frame, events, tick) => {
      for (const e of events) if (e.type === 'store' && e.key === STORE_KEY) kept = e.text;
      await drain();
      const info = core.flowInfo(), card = core.flowText();
      assert.deepEqual(coreInfo(info), gameInfo(game.flow), `what the flow knows at tick ${tick}`);
      assert.deepEqual(coreCard(card), game.card(), `the card at tick ${tick}`);
      assert.equal(frame.flow, FLOW_CARD.indexOf(card.state), `the frame's card at tick ${tick}`);
      versions.add(frame.flowVersion);
      if (info.ended && info.ended !== lastEnd) { lastEnd = info.ended; ends.push(info.ended.kind + ':' + info.ended.why); }
      if (card.moves !== moves) { moves = card.moves; labels.push(card.move); }
    });
    assert.equal(fed, ticks);
    const info = core.flowInfo();
    assert.ok(info.record.counts.speed >= 2 && info.record.counts.drift >= 1, JSON.stringify(info.record.counts));
    assert.deepEqual(ends, ['bank:roam', 'bust:crash', 'bank:roam', 'bank:stop']);
    assert.ok(labels.includes('Drift'), labels.join(', '));
    assert.ok(info.tips >= 500, `${info.tips} cents of tips`);
    assert.ok(gameLines.length >= 1 && info.record.pending === null, `${gameLines.length} lines, all booked`);
    assert.equal(kept, gameStore.kept[STORE_KEY], 'the record in the drive\'s store');
    assert.ok(versions.size > 20, `${versions.size} card versions`);
    console.log(`drive by hand: ${ticks} ticks, moves ${labels.join(', ')}; ends ${ends.join(', ')}; tips ${info.tips} cents`);
  });
});

test('the frame carries the card, the bridge its text, a harness has none, and the bundle\'s cards are the module\'s', async () => {
  const bridge = createBridge(sliceText, { traffic: true });
  const core = createDriveCore(sliceText, { traffic: true });
  const harness = createDriveCore(sliceText, { harness: true });
  assert.equal(harness.flowText(), null);
  assert.equal(harness.flowInfo(), null);
  assert.equal(harness.stepAssist({ gas: 1 }).flow, 0);
  assert.ok(FRAME_FIELDS.indexOf('flow') >= 0 && FRAME_FIELDS.indexOf('flowVersion') === FRAME_FIELDS.indexOf('flow') + 1);
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText, { traffic: true })', context);
  let tick = 0, shown = 0, seen = -1;
  for (const [seconds, kind, input] of FLOW_DRIVE) {
    for (let i = 0; i < Math.round(seconds * 60); i++, tick++) {
      const method = kind === 'steer' ? 'stepPad' : kind, given = kind === 'steer' ? steerInput(core, input) : input;
      const a = core[method](given), b = bundled[method](given), c = bridge.tick(...bridgeCall(method, given));
      core.takeEvents(); bundled.takeEvents(); bridge.events();
      await drain();
      assert.equal(b.flow, a.flow, `the bundle's card at tick ${tick}`);
      assert.equal(b.flowVersion, a.flowVersion, `the bundle's card version at tick ${tick}`);
      assert.equal(c[FRAME_FIELDS.indexOf('flowVersion')], a.flowVersion, `the bridge's frame at tick ${tick}`);
      if (a.flowVersion !== seen) {
        seen = a.flowVersion;
        assert.deepEqual(JSON.parse(bridge.flowText()), core.flowText(), `the bridge's card at tick ${tick}`);
        assert.equal(JSON.stringify(bundled.flowText()), JSON.stringify(core.flowText()), `the bundle's card text at tick ${tick}`);
        if (a.flow) shown++;
      }
    }
  }
  assert.ok(shown > 10, `${shown} cards shown`);
});
