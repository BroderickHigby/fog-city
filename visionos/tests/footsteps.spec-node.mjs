// The people's footsteps. Which walkers are heard, when each one's shoe lands and how loud is the
// web game's own waterfront/promenade/footsteps.mjs, which the drive core runs each tick after the
// crowd's step, as street-audio.js runs it each frame; the sounds are the game's own player's,
// rendered from its code (tools/capture-footsteps.mjs). Here the clips are held to their record,
// each step the core gives to the walker footsteps.mjs played it for, and the bundle to the module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, CORE_VERSION } from '../core/drive-core.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFootsteps, footstepsStale, STEP_VARIANTS, STEP_PITCHES, stepClip, stepRate, CUTOFF, SAMPLE_RATE } from '../tools/capture-footsteps.mjs';
import { samplesOf } from '../tools/capture-contact-synth.mjs';
import { STEP_GAIN } from '../../src/audio/vehicle-sound.ts';

const sliceText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.slice.json', import.meta.url), 'utf8');
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');

test("the footstep clips are the game's own player's, each recording at each walker's pitch through the bonnet's lowpass", () => {
  assert.equal(footstepsStale(), null, 'run node visionos/tools/capture-footsteps.mjs');
  const { record, files } = readFootsteps();
  const names = STEP_VARIANTS.flatMap((v) => Array.from({ length: STEP_PITCHES }, (_, p) => stepClip(v, p)));
  assert.deepEqual(Object.keys(record.clips).sort(), [...names].sort());
  for (const name of names) {
    const info = record.clips[name], { rate, samples } = samplesOf(files.get(name));
    const [, variant, pitch] = name.split('-').map(Number);
    assert.equal(info.clip, `step-${variant}`);
    assert.equal(info.rate, stepRate(pitch));
    // (an AudioParam keeps a float: the rate the game asked for, to its precision)
    assert.ok(Math.abs(info.asked.rate - stepRate(pitch)) < 1e-6 && info.asked.filter === 'lowpass' && info.asked.cutoff === CUTOFF, name);
    assert.equal(rate, SAMPLE_RATE);
    // the recording at its pitch, plus no more than its trimmed tail
    const played = info.asked.clipSeconds / info.asked.rate;
    assert.ok(samples.length / rate <= played + 0.05 && samples.length / rate > played * 0.8, `${name}: ${samples.length / rate} s for ${played} s played`);
  }
  // a higher pitch is a shorter step
  assert.ok(record.clips['step-1-0'].seconds > record.clips['step-1-5'].seconds);
});

test("each footstep the core gives is the game's: the walker footsteps.mjs heard, at their pitch and its gain, within 12 m", () => {
  assert.equal(CORE_VERSION, 17);
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(recordText);
  const steps = [];
  for (let tick = 0; tick < 60 * 40; tick++) {
    // (the cab stands ten seconds, then the guided drive cruises up the Embarcadero)
    core.stepAssist({ cruise: tick < 600 ? 0 : 1 });
    const car = core.car;
    for (const e of core.takeEvents()) if (e.type === 'footstep') steps.push({ e, car: { x: car.x, z: car.z, speed: car.speed }, tick });
  }
  assert.ok(steps.length > 40, `${steps.length} steps heard in 40 s`);
  const walkers = new Set(steps.map((s) => s.e.person));
  assert.ok(walkers.size >= 4, `${walkers.size} walkers heard`);
  const paces = new Set(Object.values(STEP_GAIN));
  for (const { e, car, tick } of steps) {
    assert.equal(e.cutoff, CUTOFF);
    assert.ok(STEP_VARIANTS.includes(Number(e.clip.slice(5))), e.clip);
    // (footsteps.mjs: `.94+.025*(w.id%6)`; the walker named is the one whose pitch it is)
    assert.equal(e.rate, stepRate(e.person % 6), `tick ${tick}: person ${e.person} at ${e.rate}`);
    // (and whose distance the gain was worked out from: `step.gain*.39*max(0,1-d/12)**1.25/(1+.12*|speed|)*.66`)
    const d = Math.hypot(e.x - car.x, e.z - car.z);
    assert.ok(d < 12, `tick ${tick}: ${d} m`);
    const pace = e.gain / (0.39 * Math.max(0, 1 - d / 12) ** 1.25 / (1 + 0.12 * Math.abs(car.speed)) * 0.66);
    assert.ok([...paces].some((g) => Math.abs(pace - g) < 1e-9), `tick ${tick}: person ${e.person}'s step at ${e.gain} is no pace's (${pace})`);
    assert.ok(Number.isFinite(e.y) && e.y > -5 && e.y < 30);
  }
  // no more than four walkers' shoes heard at a time (footsteps.mjs MAX_WALKERS, chosen again every
  // 0.22 s: so at most two fours in any fifth of a second)
  for (let i = 0; i < steps.length; i++) {
    const within = new Set(steps.filter((s) => s.tick >= steps[i].tick && s.tick < steps[i].tick + 12).map((s) => s.e.person));
    assert.ok(within.size <= 4 * 2, `${within.size} walkers within 0.2 s of tick ${steps[i].tick}`);
  }
  // empty pavements: no steps
  const empty = createDriveCore(sliceText, { traffic: true });
  for (let tick = 0; tick < 600; tick++) empty.stepAssist({ cruise: 0 });
  assert.equal(empty.takeEvents().filter((e) => e.type === 'footstep').length, 0);
});

test('the bundle hears the same footsteps through the bridge in a bare JavaScript context as the module does', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  context.peopleText = recordText;
  const bundled = vm.runInContext('var bridge = FogCityDriveCore.createBridge(sliceText, { traffic: true }); bridge', context);
  const module = createBridge(sliceText, { traffic: true });
  assert.equal(vm.runInContext('bridge.populate(peopleText)', context), module.populate(recordText));
  const call = [MODES.assist, 0, 0, 0, 0, 0];
  let heard = 0;
  for (let tick = 0; tick < 900; tick++) {
    assert.deepEqual([...bundled.tick(...call)], module.tick(...call), `frame at tick ${tick}`);
    const events = module.events();
    assert.equal(bundled.events(), events, `events at tick ${tick}`);
    heard += JSON.parse(events).filter((e) => e.type === 'footstep').length;
  }
  assert.ok(heard > 10, `${heard} footsteps in 15 s`);
});

test("the scene carries every footstep clip, named by the recording and rate the core's events give", () => {
  const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
  const { record, files } = readFootsteps();
  const steps = scene.audio.footsteps;
  assert.equal(steps.cutoff, CUTOFF);
  assert.equal(steps.source, 'waterfront/promenade/footsteps.mjs');
  assert.equal(steps.clips.length, STEP_VARIANTS.length * STEP_PITCHES);
  for (const variant of STEP_VARIANTS) for (let pitch = 0; pitch < STEP_PITCHES; pitch++) {
    const name = stepClip(variant, pitch);
    const entry = steps.clips.find((c) => c.clip === `step-${variant}` && Math.abs(c.rate - stepRate(pitch)) < 1e-6);
    assert.ok(entry, name);
    assert.equal(entry.file, `audio/steps/${record.clips[name].file}`);
    // (the scene's files other than scene.json are made by the app's build, not committed: compared where they are made)
    const made = new URL(entry.file, SCENE_DIR('embarcadero'));
    if (existsSync(made)) assert.ok(readFileSync(made).equals(files.get(name)), name);
  }
});
