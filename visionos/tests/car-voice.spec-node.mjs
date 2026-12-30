// The cab's own sound on the headset is the web game's car-sound.mjs (core/car-voice.mjs runs it on
// a stand-in audio graph, fed as main.js feeds it): these check that what the core hands the app is
// what the game's graph asks of its loops and its bus, frame by frame, along drives that use each of
// them: a free drive that pulls away, coasts, stops and goes again; Bay FM's music and its host; a
// pause; a race's NOS; and a wet road. The levels and rates are restated from drive-sound.mjs and
// car-sound.mjs (the drift guard holds those lines), so a change in how the voice reads its graph shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBridge, MODES, CAR_VOICE, BAY_FM_FLAGS } from '../core/bridge.mjs';
import { createCarVoice, CAR_LOOPS } from '../core/car-voice.mjs';
import { driveMix } from '../../waterfront/drive-sound.mjs';
import { stepPowertrain, powertrainFor } from '../../waterfront/car-sound.mjs';
import { SONG_GAP_SECONDS } from '../../waterfront/bay-fm/song-gap.mjs';
import { ELECTRIC_LEVEL, ENGINE_DUCKED } from '../../waterfront/mix.mjs';
import bank from '../../waterfront/sound-bank.json' with { type: 'json' };

const SLICE = readFileSync(new URL('../FogCityVision/Resources/embarcadero.slice.json', import.meta.url), 'utf8');
const DT = 1 / 60;
const unit = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const near = (a, b, what, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);
const MOTOR = CAR_LOOPS.indexOf('motor'), ROAD = CAR_LOOPS.indexOf('asphalt'), NOS = CAR_LOOPS.indexOf('pressure'), SPRAY = CAR_LOOPS.indexOf('spray');

/** What drive-sound.mjs SoftElectricDrive.set and car-sound.mjs frame ask of each loop for a state (null: silence). */
function expected(state, { grounded, spray }) {
  if (!state) return null;
  const mix = driveMix(state.speed, state.params.torque), speed = unit(state.speed / 55);
  const roar = grounded ? state.params.roarGain ?? 0 : 0;
  return {
    motor: [mix.tone * 1.8, .72 + .73 * speed + .06 * Math.max(0, state.params.torque)],
    asphalt: [grounded ? Math.min(.15, roar ?? mix.tyre) : 0, .8 + .48 * speed],
    pressure: [unit(state.params.boost ?? 0) * .21, .88 + .28 * unit(state.speed / 50)],
    spray: [grounded && state.speed > 5 ? .19 * unit(spray) : 0, .84 + .38 * unit(state.speed / 40)],
  };
}

/** Checks a frame's loops against what the game's graph asks: a loop asked for plays at its level and rate; one not asked for fades (.025) or is gone. */
function checkLoops(loops, want, at) {
  CAR_LOOPS.forEach((id, i) => {
    const got = loops[i], [level, rate] = want ? want[id] : [0, 0];
    if (level > .0001) {
      near(got.level, level, `${at}: ${id} level`);
      near(got.rate, rate, `${at}: ${id} rate`);
      assert.equal(got.levelTau, .045, `${at}: ${id} level's time constant`);
      assert.equal(got.rateTau, .08, `${at}: ${id} rate's time constant`);
    } else {
      assert.equal(got.level, 0, `${at}: ${id} silent`);
      assert.ok(got.levelTau === .025 || got.levelTau === 0, `${at}: ${id} fades out (.025) or has stopped`);
    }
  });
}

test('a free drive: the motor and road loops at the levels and rates the taxi\'s drive sets, a new take after each stop', () => {
  const taps = [];
  const core = createDriveCore(SLICE, { carSoundTap: (t) => taps.push(t) });
  let lastTakes = null, starts = 0, wasMoving = false, airborne = 0;
  for (let i = 0; i < 1500; i++) {
    // (6 s of full throttle, 3 s coasting, braking to a stop, standing 2 s, away again)
    const pedal = i < 360 ? { rt: 1 } : i < 540 ? {} : i < 900 ? { lt: 1 } : i < 1020 ? {} : { rt: 1 };
    core.stepPad({ stickX: 0, rt: pedal.rt ?? 0, lt: pedal.lt ?? 0, rb: 0 });
    core.bayFm({ dt: DT, running: true, on: { voice: false }, music: {} }, {});
    const { loops, chain } = core.carVoice(DT, false);
    const tap = taps.at(-1);
    assert.ok(tap.state, 'the car\'s sound has the engine');
    if (!tap.grounded) airborne++;
    checkLoops(loops, expected(tap.state, tap), `frame ${i}`);
    near(chain.drive, 1, 'the drive plays'); assert.equal(chain.driveTau, .08);
    assert.equal(chain.bus, 1, 'no radio and no voice: the car at its own level');
    const moving = loops[MOTOR].level > 0;
    if (moving && !wasMoving) starts++;
    wasMoving = moving;
    if (lastTakes) for (let k = 0; k < 2; k++) assert.ok(loops[k].take >= lastTakes[k], 'takes only count up');
    lastTakes = loops.map((l) => l.take);
  }
  assert.ok(starts >= 2, `the motor started ${starts} times (away, then away again after the stop)`);
  assert.equal(lastTakes[MOTOR], starts, 'each start of the motor is a new take from its first frame');
  assert.ok(lastTakes[ROAD] >= 2, 'and of the road');
  assert.equal(lastTakes[NOS] + lastTakes[SPRAY], 0, 'no NOS and no spray in a dry free drive');
  assert.ok(airborne < 60, `the drive stays on the road (${airborne} frames in the air)`);
});

test('the drive\'s synth hum and tyre bed stay silent while the bank\'s loops play, as the game mutes them once the bank has loaded', () => {
  const voice = createCarVoice();
  let engine = null;
  for (let i = 0; i < 600; i++) {
    engine = stepPowertrain(engine, powertrainFor(null), Math.min(30, i * 0.1), 1, DT, { load: 1 }, false);
    voice.frame(DT, engine);
    assert.deepEqual(voice.synth(), [0, 0], `frame ${i}: the tones' and the tyre bed's gains`);
  }
  assert.ok(voice.loops()[MOTOR].level > 0.2 && voice.loops()[ROAD].level > 0.1, 'the loops play instead');
  for (const id of CAR_LOOPS) assert.ok(bank.clips[id], `the bank has the ${id} loop`);
});

test('Bay FM: the car steps back under the music (and for 12 s while a song is on its way) and further under the host\'s voice', () => {
  const bridge = createBridge(SLICE);
  const read = () => {
    const v = bridge.carVoice(DT, 0), c = CAR_LOOPS.length * CAR_VOICE.stride;
    return { bus: v[c + 2], busTau: v[c + 3] };
  };
  const on = BAY_FM_FLAGS.running;
  const frames = (n, flags, check) => { for (let i = 0; i < n; i++) { bridge.tick(MODES.pad, 0, .4, 0, 0, 0, 0); bridge.bayFm(DT, flags, i / 60, 200, 'a'); check(read(), i); } };
  // (no music, no host: the car's own level)
  frames(60, on, (r) => assert.equal(r.bus, 1));
  // (the music plays: ELECTRIC_LEVEL, down at .08)
  frames(120, on | BAY_FM_FLAGS.music | BAY_FM_FLAGS.playing, (r) => { assert.equal(r.bus, ELECTRIC_LEVEL); assert.equal(r.busTau, .08); });
  // (the music on but not playing, a song on its way: still stepped back for SONG_GAP_SECONDS, then back up at .32)
  let upAt = null;
  frames(Math.round((SONG_GAP_SECONDS + 1) * 60), on | BAY_FM_FLAGS.music, (r, i) => {
    if (r.bus === 1 && upAt === null) { upAt = i; assert.equal(r.busTau, .32); }
    if (upAt === null) assert.equal(r.bus, ELECTRIC_LEVEL);
  });
  assert.ok(upAt !== null && Math.abs(upAt / 60 - SONG_GAP_SECONDS) < 0.05, `the car came back up after ${upAt / 60} s`);
  // (the host's lines on air, the car under them at ENGINE_DUCKED, down at .08 and back up at .32: lines
  // this core has no recording of, so only their captions are on air; a recording playing is the radio
  // heard too, radio-host.mjs audible(), and the car is at ELECTRIC_LEVEL x ENGINE_DUCKED, as below)
  let ducked = 0, lines = 0, was = false;
  frames(60 * 40, on | BAY_FM_FLAGS.voice, (r) => {
    const under = Math.abs(r.bus - ENGINE_DUCKED) < 1e-12;
    if (!under) assert.equal(r.bus, 1);
    assert.equal(r.busTau, under ? .08 : .32);
    if (under) ducked++;
    if (under && !was) lines++;
    was = under;
  });
  assert.ok(ducked > 60 && lines >= 1, `under the host's lines: ${ducked} frames, ${lines} lines`);
  // (both: car-sound.mjs multiplies them)
  const voice = createCarVoice({ radioAudible: () => true });
  const engine = stepPowertrain(null, powertrainFor(null), 10, 1, DT, { load: 1 }, false);
  voice.frame(DT, engine, { duck: true });
  near(voice.chain().bus, ELECTRIC_LEVEL * ENGINE_DUCKED, 'the music and a voice on air');
});

test('paused or held, the game\'s car sound is handed no engine: the drive fades out and every loop stops', () => {
  const core = createDriveCore(SLICE);
  for (let i = 0; i < 240; i++) { core.stepPad({ stickX: 0, rt: 1, lt: 0, rb: 0 }); core.carVoice(DT, false); }
  assert.ok(core.carVoice(DT, false).loops[MOTOR].level > 0, 'the motor plays');
  const { loops, chain } = core.carVoice(DT, true);
  assert.equal(chain.drive, 0); assert.equal(chain.driveTau, .15, 'the drive fades at .15 (SoftElectricDrive.set(null))');
  for (const id of CAR_LOOPS) { const l = loops[CAR_LOOPS.indexOf(id)]; assert.equal(l.level, 0, `${id} silent`); }
  assert.equal(loops[MOTOR].levelTau, .025, 'the motor fades out as rollingEffect stops it');
  // (rollingEffect stops a loop .15 s after it fades it: after that it is gone)
  for (let i = 0; i < 10; i++) core.carVoice(DT, true);
  assert.equal(core.carVoice(DT, true).loops[MOTOR].levelTau, 0, 'stopped');
  const take = core.carVoice(DT, true).loops[MOTOR].take;
  core.stepPad({ stickX: 0, rt: 1, lt: 0, rb: 0 });
  const back = core.carVoice(DT, false).loops[MOTOR];
  assert.equal(back.take, take + 1, 'driving again starts the motor\'s loop afresh');
});

test('a race\'s NOS plays the pressure loop at the level and rate car-sound.mjs gives the boost', () => {
  const taps = [];
  const bridge = createBridge(SLICE, { carSoundTap: (t) => taps.push(t) });
  bridge.startRace(3, 9);
  let firing = 0, stops = 0, was = false;
  for (let i = 0; i < 2400; i++) {
    bridge.tick(MODES.driver, 1);
    bridge.bayFm(DT, BAY_FM_FLAGS.running, 0, 0, 'a');
    const v = bridge.carVoice(DT, 0), tap = taps.at(-1);
    const loops = CAR_LOOPS.map((id, k) => ({ level: v[k * 5], levelTau: v[k * 5 + 1], rate: v[k * 5 + 2], rateTau: v[k * 5 + 3], take: v[k * 5 + 4] }));
    checkLoops(loops, expected(tap.state, tap), `race frame ${i}`);
    const on = loops[NOS].level > 0;
    if (on) firing++;
    if (was && !on) stops++;
    was = on;
  }
  assert.ok(firing > 120, `the pressure loop played ${firing} frames`);
  assert.ok(stops >= 1, 'and stopped when the burst ended');
});

test('a wet road: the wheels\' spray loop as car-sound.mjs plays it over 5 m/s on the ground', () => {
  const taps = [];
  const core = createDriveCore(SLICE, { wetness: 1, carSoundTap: (t) => taps.push(t) });
  let sprayed = 0;
  for (let i = 0; i < 600; i++) {
    core.stepPad({ stickX: 0, rt: i < 420 ? 1 : 0, lt: i >= 420 ? 1 : 0, rb: 0 });
    const { loops } = core.carVoice(DT, false), tap = taps.at(-1);
    checkLoops(loops, expected(tap.state, tap), `wet frame ${i}`);
    if (loops[SPRAY].level > 0) sprayed++;
  }
  assert.ok(sprayed > 60, `the spray played ${sprayed} frames`);
});

test('the bridge packs the voice in CAR_VOICE\'s layout', () => {
  const bridge = createBridge(SLICE);
  for (let i = 0; i < 120; i++) bridge.tick(MODES.pad, 0, 1, 0, 0, 0, 0);
  const packed = bridge.carVoice(DT, 0);
  assert.ok(packed instanceof Float64Array);
  assert.equal(packed.length, CAR_VOICE.length);
  assert.deepEqual(CAR_VOICE.loops, CAR_LOOPS);
  // (the same core asked again in the same frame state: one more frame of the same engine)
  const { loops, chain } = bridge.core.carVoice(DT, false);
  loops.forEach((l, k) => assert.deepEqual(Array.from(packed.slice(k * 5, k * 5 + 5)), [l.level, l.levelTau, l.rate, l.rateTau, l.take]));
  assert.deepEqual(Array.from(packed.slice(20)), [chain.drive, chain.driveTau, chain.bus, chain.busTau]);
});
