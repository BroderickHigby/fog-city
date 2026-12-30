// The NOS's own sound on the headset is the web game's nos-sound.mjs (core/nos-voice.mjs runs it on a
// stand-in audio graph, fed race/index.js nos() as main.js feeds it): these check what the core hands
// it and what it makes along drives that use each sound: a street burst (the bang, its jet a moment
// after, Bay FM's dip) with a second press queued in it (the surge as it takes over) and its end (the
// purge); a burst paused part way (the jet cut, no purge) and going on (its jet again, no second bang);
// presses on an empty meter (dry clicks); a race's NOS from the race car's meter; and the sounds the
// app plays, rendered by the game's own module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBridge, MODES, NOS_VOICE } from '../core/bridge.mjs';
import { createNosVoice } from '../core/nos-voice.mjs';
import { nosSoundStale, readNosSound, stereoSamples, NOS_SOUNDS, JET_ATTACK, JET_LOOP } from '../tools/capture-nos-sound.mjs';

const SLICE = readFileSync(new URL('../FogCityVision/Resources/embarcadero.slice.json', import.meta.url), 'utf8');
const SCENE = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
const DT = 1 / 60;
const MUSIC = { music: true, voice: false };

/**
 * A drive by pad, a display frame a tick as the app's DriveLoop runs it: `plan(frame)` gives the pad
 * ({ rt, a, ... }) or null (paused: no tick, the sounds silent). Returns each frame's tap (what the
 * game's NOS sound was handed), voice and Bay FM 'step' calls.
 */
function drive(frames, plan, options = {}) {
  const taps = [];
  const core = createDriveCore(SLICE, { traffic: false, nosSoundTap: (t) => taps.push(t), ...options });
  const out = [];
  for (let f = 0; f < frames; f++) {
    const pad = plan(f, core);
    if (pad) { core.stepPad(pad); core.takeEvents(); }
    const calls = core.bayFm({ dt: DT, running: Boolean(pad), on: MUSIC, music: { playing: true, at: f * DT, length: 240 } });
    core.carVoice(DT, !pad);
    const voice = core.nosVoice(DT, !pad);
    out.push({ f, state: taps.at(-1).state, voice, steps: calls.filter((c) => c.node === 'step') });
  }
  return { core, out };
}
const changed = (out, key) => out.filter((r, i) => i > 0 && r.voice[key] !== out[i - 1].voice[key]);

test('a street burst: its bang, the jet a moment after, Bay FM dipped; a press queued in it surges as it takes over; the purge at its end', () => {
  // (away on the gas for 3 s, A pressed for 6 frames, and again half a second later, then on the gas)
  const { out } = drive(560, (f) => ({ rt: 1, a: (f >= 180 && f < 186) || (f >= 216 && f < 222) }));
  const bang = changed(out, 'bangs');
  assert.equal(bang.length, 1, 'one bang');
  const b = bang[0];
  assert.equal(b.f, 180, 'the bang at the press');
  assert.deepEqual([b.state.firing, b.state.fresh, b.state.bursts], [true, true, 1], 'race/index.js nos(): a fresh burst from the street meter');
  assert.ok(b.voice.burning && b.voice.jets === 1, 'its jet');
  assert.ok(Math.abs(b.voice.jetDelay - .05) < 1e-9, `the jet 0.05 s after the bang (nos-sound.mjs startJet(t + .05)): ${b.voice.jetDelay}`);
  // (main.js onBang: radio.dip(.55 * size); radio.js dip: down to 1 - depth at once, back to 1 from .22 s on)
  const dip = out.find((r) => r.f >= 180 && r.steps.length)?.steps;
  assert.ok(dip, 'Bay FM dipped');
  assert.deepEqual(dip.map((c) => c.call), ['cancel', 'target', 'target']);
  assert.ok(Math.abs(dip[1].value - (1 - .55)) < 1e-12 && dip[1].tau === .015, 'the dip: 1 - .55, tau .015');
  assert.ok(dip[2].value === 1 && Math.abs(dip[2].at - dip[1].at - .22) < 1e-9 && dip[2].tau === .22, 'back at .22 s, tau .22');
  const surge = changed(out, 'surges');
  assert.equal(surge.length, 1, 'the queued burst surges once');
  assert.deepEqual([surge[0].state.firing, surge[0].state.fresh, surge[0].state.bursts], [true, false, 2], 'as it takes over: not fresh, a second burst');
  assert.equal(surge[0].voice.jets, 1, 'the jet burns on (no second jet)');
  assert.equal(changed(out, 'bangs').length, 1, 'no second bang');
  const surgeDip = out.find((r) => r.f >= surge[0].f && r.steps.length)?.steps;
  assert.ok(surgeDip && Math.abs(surgeDip[1].value - (1 - .55 * .5)) < 1e-12, 'the surge dips Bay FM by half as much');
  const purge = changed(out, 'purges');
  assert.equal(purge.length, 1, 'one purge');
  assert.ok(!purge[0].state.firing && !purge[0].voice.burning, 'when the burst ends, the jet with it');
  assert.ok(purge[0].f > surge[0].f, 'after the queued burst');
});

test('a burst paused part way: the jet cut with no purge, then its jet again with no second bang, and the purge at its end', () => {
  const { out } = drive(520, (f) => (f >= 220 && f < 280 ? null : { rt: 1, a: f >= 180 && f < 186 }));
  const at = (f) => out[f].voice;
  assert.ok(at(219).burning && at(219).jets === 1, 'burning before the pause');
  assert.equal(out[220].state, null, 'paused: the game\'s NOS sound is handed nothing (main.js silent)');
  assert.ok(!at(220).burning && at(220).purges === 0, 'cut at once, no purge (stopJet(t, false))');
  assert.ok(at(280).burning && at(280).jets === 2 && at(280).jetDelay === 0, 'the burst goes on: its jet again, at once');
  assert.equal(at(280).bangs, 1, 'no second bang');
  assert.equal(at(519).purges, 1, 'the purge when it ends');
});

test('presses on an empty meter: a dry click each', () => {
  // (a press every 26 frames from 3 s on: the meter's bottles go, then each press is dry)
  const { out } = drive(1200, (f) => ({ rt: 1, a: f >= 180 && (f - 180) % 26 < 6 }));
  const clicks = changed(out, 'clicks');
  assert.ok(clicks.length >= 2, `dry clicks: ${clicks.length}`);
  for (const c of clicks) {
    assert.ok(c.state.empties > out[c.f - 1].state.empties, 'race/index.js dryPress counted');
    assert.ok(!c.state.firing, 'no burst');
  }
});

test('a race\'s NOS: the race car\'s meter while the race tune drives', () => {
  const taps = [];
  const bridge = createBridge(SLICE, { nosSoundTap: (t) => taps.push(t) });
  bridge.startRace(3, 9);
  let bangs = 0, first = null;
  // (the race's test driver, its boost on, the bridge's display-frame calls after each tick)
  for (let i = 0; i < 60 * 40; i++) {
    bridge.tick(MODES.driver, 1);
    bridge.events();
    bridge.carVoice(DT, 0);
    const v = Array.from(bridge.nosVoice(DT, 0));
    if (v[0] > bangs) { bangs = v[0]; first ??= { i, state: taps.at(-1).state, voice: v }; }
  }
  assert.ok(bangs >= 1, `bangs in the race: ${bangs}`);
  assert.ok(first.state.firing && first.state.fresh, 'a fresh burst from the race car\'s meter');
  assert.equal(first.voice[NOS_VOICE.indexOf('burning')], 1, 'its jet');
  // (the street meter is not the one read in a race: its bursts stay none)
  assert.equal(bridge.core.streetBoost?.meter?.().bursts ?? 0, 0);
});

test('the bridge packs NOS_VOICE; the stand-in counts what the game\'s module makes', () => {
  assert.deepEqual([...NOS_VOICE], ['bangs', 'surges', 'clicks', 'purges', 'jets', 'burning', 'jetDelay']);
  const v = createNosVoice();
  const states = [
    { firing: false, t: 0, fresh: false, bursts: 0, empties: 0 },
    { firing: true, t: 0, fresh: true, bursts: 1, empties: 0 },
    { firing: true, t: .5, fresh: true, bursts: 1, empties: 0 },
    null,
    { firing: true, t: .6, fresh: true, bursts: 1, empties: 0 },
    { firing: false, t: 0, fresh: false, bursts: 1, empties: 0 },
    { firing: false, t: 0, fresh: false, bursts: 1, empties: 1 },
  ];
  const seen = states.map((s) => { v.frame(DT, s); return v.voice(); });
  assert.deepEqual(seen.map((s) => [s.bangs, s.surges, s.clicks, s.purges, s.jets, s.burning]), [
    [0, 0, 0, 0, 0, false], [1, 0, 0, 0, 1, true], [1, 0, 0, 0, 1, true], [1, 0, 0, 0, 1, false],
    [1, 0, 0, 0, 2, true], [1, 0, 0, 1, 2, false], [1, 0, 1, 1, 2, false],
  ]);
  assert.ok(Math.abs(seen[1].jetDelay - .05) < 1e-12 && seen[4].jetDelay === 0, 'a fresh burst\'s jet .05 s on, a heard burst\'s again at once');
});

test('the sounds the app plays are the game\'s, rendered by its own nos-sound.mjs, and in the scene', () => {
  assert.equal(nosSoundStale(), null, 'run node visionos/tools/capture-nos-sound.mjs');
  const { record, files } = readNosSound();
  assert.deepEqual(Object.keys(record.clips).sort(), [...NOS_SOUNDS].sort());
  for (const id of NOS_SOUNDS) {
    const s = stereoSamples(files.get(id));
    assert.equal(s.rate, 48000, id);
    assert.equal(SCENE.audio.nos[id], `audio/nos/${id}.wav`, `${id} in scene.json`);
  }
  const attack = stereoSamples(files.get('jet')), loop = stereoSamples(files.get('jet-loop'));
  assert.equal(attack.left.length, JET_ATTACK * 48000);
  assert.equal(loop.left.length, JET_LOOP * 48000);
  // (the jet's start runs into its loop, and its loop into itself, without a step)
  const step = (a, b) => Math.abs(a - b);
  assert.ok(step(attack.left.at(-1), loop.left[0]) < .02 && step(loop.left.at(-1), loop.left[0]) < .02, 'the jet joins');
  assert.ok(record.rendered.jet.seam < 1e-3, `the loop repeats: ${record.rendered.jet.seam}`);
});

