// The loops' sounds on the headset (waterfront/loop-sounds: the flow chain's ticks, lifts, lost chains and banks,
// and a controller's pulse at a bank; core/loop-sounds.mjs) against the game's own attachLoopSounds, run beside it in
// Node on the same chain, events and facts, display frame by display frame (tools/game-loop-sounds.mjs: index.js with
// its page, audio and pad as stand-ins):
//  - a made-up run on Marina Green Dr with every move and every end (tools/flow-drives.mjs madeUpRun), shown at 90
//    frames a second over 60 ticks a second, with Bay FM's host on air for a while, the drive paused, the sound off,
//    and the controller put down by a key and taken up again: every frame the cues played, their times and the
//    controller's pulses are the game's;
//  - a drive on the headset's core by hand in the traffic (FLOW_DRIVE, its last chain banked at a stand on the
//    controller): the core's loop sounds, fed its own flow, the loops' state it builds and the controller it reads,
//    beside the game's fed the same;
//  - the clips the app plays are the game's scores as its cue player renders them, one for each cue and number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBridge, LOOP_ROW, LOOP_CUES } from '../core/bridge.mjs';
import { createFlowSession } from '../core/flow-session.mjs';
import { createLoopSounds, LOOP_SOUNDS, LOOP_EVENTS } from '../core/loop-sounds.mjs';
import { gameFlow } from '../tools/game-flow.mjs';
import { gameLoopSounds } from '../tools/game-loop-sounds.mjs';
import { madeUpRun, runFlowDrive } from '../tools/flow-drives.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { readLoopSounds, loopSoundsStale, LOOP_SOUNDS as CLIPS, loopClip } from '../tools/capture-loop-sounds.mjs';
import { floatSamplesOf } from '../tools/capture-finish-sounds.mjs';
import { loopState } from '../../waterfront/loops/state.mjs';
import { CUE_IDS, SCORES } from '../../waterfront/loop-sounds/score.mjs';
import { PULSES } from '../../waterfront/loop-sounds/pad.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const NOW = Date.UTC(2027, 0, 2, 12);
const drain = () => new Promise((resolve) => setImmediate(resolve));
const memory = () => { const kept = {}; return { kept, getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = String(v); } }; };
/** The display's frames: 90 a second over the drive's 60 ticks a second (the ticks due by frame k). */
const DISPLAY = 90;
const ticksBy = (k) => Math.floor((k * 60) / DISPLAY);
/** A core cue as index.js logs a played one. */
const logged = (c) => ({ id: c.id, p: c.p, at: +c.at.toFixed(3) });
/** A core pulse as the game's pad plays it (at 0: now; the flow's bank has no later beat). */
const played = (p) => ({ type: 'dual-rumble', ms: p.ms, strong: p.strong, weak: p.weak, delay: 0, at: p.at });

async function withClock(fn) {
  const real = Date.now;
  Date.now = () => NOW;
  try { return await fn(); } finally { Date.now = real; }
}

test('the loop sounds keep the game\'s numbers', () => {
  // (index.js `const LINE_EVERY = 6;`, pad.js `const EVERY = 20;`: the drift guard holds the lines)
  assert.deepEqual({ ...LOOP_SOUNDS }, { lineEvery: 6, padEvery: 20 });
  assert.deepEqual([...LOOP_CUES], [...CUE_IDS]);
  assert.equal(LOOP_ROW, 5);
  assert.ok(LOOP_EVENTS.includes('flow'));
  assert.deepEqual(PULSES.bank, [{ at: 0, ms: 40, strong: 0.04, weak: 0.18 }]);
});

test('a made-up run on Marina Green Dr at 90 frames a second: the cues, their times and the pulses are the game\'s every frame', async (t0) => {
  await withClock(async () => {
    const session = createFlowSession({ roads: slice.roads, storage: memory(), meter: { adjust() {} }, now: () => NOW, emit: (type, r) => { core.on({ ...r, type }); } });
    const game = gameFlow({ roads: slice.roads, storage: memory(), meter: { adjust() {} } });
    const sounds = gameLoopSounds({ chain: () => game.flow.chain() });
    const facts = { line: false };
    const core = createLoopSounds({ chain: () => session.chain(), line: () => facts.line, pad: () => sounds.gamepad });
    // (the controller is the player's from the start: a trigger down)
    sounds.gamepad.buttons[7] = { pressed: false, value: 1 };
    const run = madeUpRun();
    let k = 0, tick = 0, t = 0, state = null, emitted = 0, done = false;
    const seen = { cues: {}, pulses: 0, behind: 0, spent: 0, dropped: 0 };
    const frameAt = async ({ paused = false, silent = false } = {}) => {
      k++;
      const dt = 1 / DISPLAY;
      t += dt;
      const ticks = paused ? 0 : ticksBy(k) - ticksBy(k - 1);
      for (let i = 0; i < ticks && !done; i++) {
        const next = run.next();
        if (next.done) { done = true; break; }
        const { g, look } = next.value;
        state = session.step(g, look);
        game.flow.frame({ g, state: loopState(g, look) });
        // (the page's bus hands flow's events to the loop sounds as they happen, within flow's frame)
        for (; emitted < game.emitted.length; emitted++) sounds.emit(...game.emitted[emitted]);
        await drain();
        tick++;
        // Bay FM's host on air for 5 s from tick 900 (over the first bank); a key puts the controller down at 2,400 and it
        // is taken up at 4,000 (before the last bank)
        facts.line = sounds.page.line = tick >= 900 && tick < 1200;
        if (tick === 2400) { sounds.gamepad.buttons[7] = { pressed: false, value: 0 }; sounds.key(); core.other(); }
        if (tick === 4000) sounds.gamepad.buttons[7] = { pressed: false, value: 1 };
      }
      sounds.page.audible = !silent;
      const gameState = paused ? { ...(state ?? {}), menu: true, hold: true } : state ?? { hold: true };
      const before = sounds.pulses.length;
      const gamePlayed = sounds.frame({ dt, ticks, t, state: gameState });
      const out = core.frame({ dt, ticks, state, silent, paused });
      assert.deepEqual(out.cues.map(logged), gamePlayed, `the cues at frame ${k} (tick ${tick})`);
      assert.deepEqual(out.pulses.map(played), sounds.pulses.slice(before), `the pulses at frame ${k} (tick ${tick})`);
      for (const c of out.cues) { seen.cues[c.id] = (seen.cues[c.id] ?? 0) + 1; assert.ok(c.delay >= 0 && c.delay <= 0.3 + 1e-9, `a cue is set at most the lookahead ahead (${c.delay})`); }
      seen.pulses += out.pulses.length;
    };
    while (!done) {
      // (the drive paused for a second at tick 1,500, the sound off for 100 ticks from 3,250, over a tick and a loss)
      if (tick === 1500 && !seen.paused) { seen.paused = true; for (let i = 0; i < DISPLAY; i++) await frameAt({ paused: true }); }
      await frameAt({ silent: tick >= 3250 && tick < 3350 });
    }
    const info = core.info(), gameInfo = sounds.sounds.info();
    assert.deepEqual(info.played, gameInfo.played, 'the cues played');
    assert.deepEqual(info.spent, gameInfo.spent, 'the cues spent unheard');
    assert.deepEqual(info.dropped, gameInfo.dropped, 'the cues that went');
    assert.deepEqual(info.last, gameInfo.last, 'the last cues');
    assert.deepEqual(info.behind, { line: gameInfo.behind.line, hold: gameInfo.behind.hold });
    assert.equal(info.pad.pulses, gameInfo.pad.pulses);
    for (const id of ['tick', 'lift', 'loss', 'bank']) assert.ok(seen.cues[id] >= 1, `${id} played (${seen.cues[id] ?? 0})`);
    assert.ok(info.dropped.tick + info.dropped.lift + info.dropped.loss + info.dropped.bank >= 1, `some cues went (${JSON.stringify(info.dropped)})`);
    assert.ok(Object.values(info.spent).some((n) => n > 0), `some were spent with the sound off (${JSON.stringify(info.spent)})`);
    assert.ok(info.behind.line > 0 && info.behind.hold > 0, `cues waited behind the host and a hold (${JSON.stringify(info.behind)})`);
    assert.ok(seen.pulses >= 1, `a bank's pulse (${seen.pulses})`);
    assert.ok(info.banks >= 2, `${info.banks} banks`);
    t0.diagnostic(`${k} frames, ${tick} ticks; played ${JSON.stringify(info.played)}, dropped ${JSON.stringify(info.dropped)}, spent ${JSON.stringify(info.spent)}, behind ${JSON.stringify(info.behind)}, pulses ${seen.pulses}`);
  });
});

test('a drive by hand in the traffic: the core\'s loop sounds beside the game\'s, on the core\'s flow, state and controller', async (t0) => {
  await withClock(async () => {
    let sounds = null;
    const core = createDriveCore(sliceText, { traffic: true });
    // (the game's sounds hear the core's bus, as index.js hears the page's: the flow's banks and the career's new rank)
    core.onGameEvent((e) => sounds?.emit(e.type, e), LOOP_EVENTS);
    core.playgroundClock(NOW);
    // (no controller until the first tick that drives with one, which connects it)
    sounds = gameLoopSounds({ chain: () => core.flowChain(), padConnected: false });
    let k = 0, t = 0, pads = 0;
    const all = { cues: [], pulses: 0 };
    const ticks = await runFlowDrive(core, async (frame, events, tick, method, input) => {
      await drain();
      // (the controller the game's pad.js finds: the one the drive reads while it drives, in the standard layout; lying
      // still while the look and pinch drive, whose touch puts it down)
      if (method === 'stepPad') {
        if (!sounds.gamepad.connected) sounds.connect();
        pads++;
        sounds.gamepad.axes[0] = input.stickX;
        sounds.gamepad.buttons[5] = { pressed: false, value: input.rb ?? 0 };
        sounds.gamepad.buttons[6] = { pressed: false, value: input.lt ?? 0 };
        sounds.gamepad.buttons[7] = { pressed: false, value: input.rt ?? 0 };
      } else {
        sounds.gamepad.axes[0] = 0;
        for (const b of [5, 6, 7]) sounds.gamepad.buttons[b] = { pressed: false, value: 0 };
        sounds.key();
      }
      // the display frames due by the next tick (90 a second over 60)
      while (ticksBy(k + 1) <= tick + 1) {
        k++;
        t += 1 / DISPLAY;
        const n = ticksBy(k) - ticksBy(k - 1);
        const state = core.loopSoundsState();
        const before = sounds.pulses.length;
        const gamePlayed = sounds.frame({ dt: 1 / DISPLAY, ticks: n, t, state: state ?? { hold: true } });
        const out = core.loopCues(1 / DISPLAY, false, false);
        assert.deepEqual(out.cues.map(logged), gamePlayed, `the cues at frame ${k} (tick ${tick})`);
        assert.deepEqual(out.pulses.map(played), sounds.pulses.slice(before), `the pulses at frame ${k} (tick ${tick})`);
        all.cues.push(...out.cues.map((c) => c.id));
        all.pulses += out.pulses.length;
      }
    });
    assert.ok(ticks > 3000);
    const info = core.loopSoundsInfo(), gameInfo = sounds.sounds.info();
    assert.deepEqual(info.played, gameInfo.played);
    assert.deepEqual(info.dropped, gameInfo.dropped);
    assert.ok(['tick', 'lift', 'loss', 'bank'].every((id) => all.cues.includes(id)), `the chain's cues: ${[...new Set(all.cues)].join(', ')}`);
    // (and the career's new rank, which the last bank brings: its brass)
    assert.ok(all.cues.includes('rank'), 'the new rank\'s cue');
    // (the banks as the guided cab takes over are not pulsed, its look and pinch having put the controller down; the
    // bank at the stand is, the controller driving, and the new rank it brings in two beats, pad.mjs PULSES.rank)
    assert.equal(all.pulses, 3, 'the bank at the stand and the new rank pulse the controller');
    assert.ok(pads > 1000, `${pads} ticks with the controller`);
    assert.equal(info.pad.pulses, gameInfo.pad.pulses, 'the pulses');
    t0.diagnostic(`${k} frames, ${ticks} ticks; played ${JSON.stringify(info.played)}, dropped ${JSON.stringify(info.dropped)}, pulses ${all.pulses}`);
  });
});

test('the bridge packs the cues and pulses; a harness has no loop sounds', () => {
  const bridge = createBridge(sliceText, {});
  assert.deepEqual([...bridge.loopCues(1 / 90, false, false)], []);
  const core = createDriveCore(sliceText, {});
  assert.equal(core.loopCues(1 / 90, false, false).cues.length, 0);
  const harness = createDriveCore(sliceText, { harness: true });
  assert.equal(harness.loopCues(1 / 90, false, false), null);
  assert.equal(harness.loopSoundsInfo(), null);
});

test('the clips are the game\'s scores as its cue player renders them, one for each cue and number', () => {
  assert.equal(loopSoundsStale(), null, 'the clips are up to date');
  const { record, files } = readLoopSounds();
  const want = CUE_IDS.flatMap((id) => SCORES[id].filter(Boolean).map((s) => loopClip(id, s.p)));
  assert.deepEqual([...CLIPS], want);
  assert.deepEqual(Object.keys(record.clips), want);
  for (const name of want) {
    const info = record.clips[name], score = SCORES[info.id][info.p];
    const { rate, samples } = floatSamplesOf(files.get(name));
    assert.equal(rate, 48000);
    assert.equal(samples.length, Math.ceil(score.seconds * rate), `${name}'s length`);
    assert.equal(info.level, score.level);
    let peak = 0;
    for (const v of samples) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 0.002 && peak < 1, `${name} is heard (${peak})`);
  }
});
