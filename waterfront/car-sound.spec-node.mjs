import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stepPowertrain, stepPull, powertrain, powertrainFor } from './car-sound.mjs';
import { referenceDriveSpeed } from '../src/sim/reference-driving.ts';
import { CROSS_PLANE_V8, FLAT_PLANE_V8, INLINE_FOUR, LOOP_PEAK, bankWeights, renderEngineLoop } from '../src/audio/vehicle-synth.ts';
import { AVAS_TOP_MPS, evMix } from '../src/audio/ev-synth.ts';
import { pinkNoise } from '../src/audio/road-layers.ts';

const DT = 1 / 60;
function run(model, seconds, pedal = 1, kickdown = true) {
  let v = 0, s;
  const trace = [];
  for (let i = 0; i < seconds * 60; i++) {
    v = referenceDriveSpeed(v, pedal, 0, DT, kickdown, true, true);
    s = stepPowertrain(s, model, v, pedal, DT, { wetness: 0, soft: 0, load: 1 }, kickdown);
    trace.push(s);
  }
  return trace;
}

test('the Riptide Spider pulls through a quick six-speed and stays under its 9,000 rpm redline', () => {
  const t = run('riptide-spider', 12);
  const top = Math.max(...t.map((s) => s.rpm));
  assert(top > 7000 && top <= FLAT_PLANE_V8.redlineRpm, `top ${top}`);
  assert(t.at(-1).gear >= 4);
  assert(t.every((s) => s.dash.rpm <= 4900 && s.cut <= s.cutS));
});

test('no scream at speed: a sports car holds 120 mph near 6,000 rpm, and 159 mph with NOS stays under the redline', () => {
  for (const model of ['foschia-spider', 'riptide-spider']) {
    let v = 0, s;
    const hold = (to, seconds, boost) => { for (let i = 0; i < seconds * 60; i++) { v = Math.min(to, v + 14 / 60); s = stepPowertrain(s, model, v, 1, DT, { boost }); } return s; };
    const fast = hold(120 / 2.237, 12, 0);
    assert(fast.gear === 5 && fast.rpm > 5400 && fast.rpm < 6700, `${model} ${fast.gear} ${fast.rpm}`);
    // (no hunting between two gears at a steady speed)
    const gears = new Set();
    for (let i = 0; i < 300; i++) { s = stepPowertrain(s, model, v, 1, DT, null); gears.add(s.gear); }
    assert.equal(gears.size, 1);
    assert(hold(159 / 2.237, 5, 1).rpm < 9000);
  }
});

test('the Longshore GT Roadster stays a low-revving V8 and idles at 750', () => {
  const t = run('longshore-roadster', 12);
  assert(Math.max(...t.map((s) => s.rpm)) <= CROSS_PLANE_V8.redlineRpm);
  assert(t.at(-1).gear >= 3);
  let s;
  for (let i = 0; i < 120; i++) s = stepPowertrain(s, 'longshore-roadster', 0, 0, DT, null);
  assert(Math.abs(s.rpm - 750) < 1 && s.gear === 0);
});

test('the taxi is electric: no shifts, a whine that rises with speed, regeneration on a lift', () => {
  const t = run('taxi', 10, 1, false);
  assert(t.every((s) => s.kind === 'electric' && s.gear === 0 && s.cut === 0));
  for (let i = 30; i < t.length; i += 30) assert(t[i].fireHz >= t[i - 30].fireHz);
  let s = t.at(-1);
  for (let i = 0; i < 60; i++) s = stepPowertrain(s, 'taxi', s.speed - 0.05, 0, DT, null);
  assert(s.torque < -0.2);
  assert.equal(powertrain('some-unknown-car'), powertrain('taxi'));
});

test('each ride its own powertrain: sports cars their own, street cars an inline-four, a streetcar the taxi numbers', () => {
  // The taxi: electric with the synthesised sound, petrol with a recorded engine (the default).
  assert.equal(powertrainFor(null, 'synth'), 'taxi');
  assert.equal(powertrainFor(null, null), 'taxi');
  assert.equal(powertrainFor(null, 'four'), 'taxi-four');
  assert.equal(powertrainFor({ record: { model: { id: 'riptide-spider' } } }), 'riptide-spider');
  assert.equal(powertrainFor({ record: { model: { id: 'longshore-roadster' } } }), 'longshore-roadster');
  assert.equal(powertrainFor({ record: { model: { id: 'cargo-van' } } }), 'family');
  assert.equal(powertrainFor({ record: { model: { id: 'streetcar' } }, tram: { id: 1 } }), 'streetcar');
  assert.equal(powertrain('family').profile, INLINE_FOUR);
  const t = run('family', 12, 1, false);
  assert(t.every((s) => s.kind === 'engine' && s.rpm <= INLINE_FOUR.redlineRpm && s.cut <= s.cutS));
  assert(t.at(-1).gear >= 2, `gear ${t.at(-1).gear}`);
});

test('the pedestrian-warning hum plays at low speed and is gone by 9 m/s', () => {
  assert.equal(evMix({ speed: 3, torque: 0.2 }).avas, 1);
  assert.equal(evMix({ speed: AVAS_TOP_MPS, torque: 0.2 }).avas, 0);
  assert(evMix({ speed: 20, torque: 1 }).motor > evMix({ speed: 20, torque: 0 }).motor * 2);
});

test('the V8 firing patterns: flat-plane banks alternate, cross-plane banks fire L R R L R L L R', () => {
  assert.deepEqual(FLAT_PLANE_V8.firing.map((f) => f.bank), [0, 1, 0, 1, 0, 1, 0, 1]);
  assert.deepEqual(CROSS_PLANE_V8.firing.map((f) => f.bank), [0, 1, 1, 0, 1, 0, 0, 1]);
  assert.deepEqual(new Set(CROSS_PLANE_V8.firing.map((f) => f.cyl)).size, 8);
});

test('the V8 loops are seamless and never clip; the bank crossfade keeps its power', () => {
  for (const e of [FLAT_PLANE_V8, CROSS_PLANE_V8]) {
    const loop = renderEngineLoop(48000, e.bankRpms[1], true, e);
    let rms = 0, peak = 0;
    for (const v of loop) { rms += v * v; peak = Math.max(peak, Math.abs(v)); }
    rms = Math.sqrt(rms / loop.length);
    assert(peak <= LOOP_PEAK + 1e-6);
    assert(Math.abs(loop[0] - loop[loop.length - 1]) < 0.5 * rms, e.id);
    for (const rpm of [e.idleRpm, 2000, 4321, e.redlineRpm]) {
      const w = bankWeights(rpm, e.bankRpms, e.idleRpm);
      assert(Math.abs(w.reduce((a, b) => a + b * b, 0) - 1) < 1e-9);
    }
  }
});

test('the road noise table loops without a step', () => {
  const n = pinkNoise(48000 * 3);
  assert(Math.abs(n[0] - n[n.length - 1]) < 0.2);
  assert(n.every((v) => Math.abs(v) <= 1));
});

test('the two Bay EVs keep their electric drive sound even when the cab has a petrol engine', () => {
  for (const id of ['bay-fastback', 'bay-crossover']) {
    const model = powertrainFor({ record: { model: { id } } }, 'four');
    assert.equal(model, 'electric');
    assert.equal(powertrain(model).kind, 'electric');
  }
});

test('the menu can make the engine loops ahead, one a step, and the synth then renders none', async () => {
  const { carSoundSteps } = await import('./car-sound.mjs');
  let made = 0;
  const ctx = { sampleRate: 8000, createBuffer: (channels, length) => { made++; return { length, copyToChannel() {} }; } };
  const model = 'riptide-spider';
  const loops = powertrain(model).profile.bankRpms.length * 2;
  let steps = 0;
  for (const run = carSoundSteps(ctx, model); !run.next().done;) steps++;
  assert.equal(steps, loops);
  const all = made;
  assert.ok(all > loops, 'the pops too');
  for (const run = carSoundSteps(ctx, model); !run.next().done;);
  assert.equal(made, all, 'made once for a context');
});

/** A pretend audio context: every node takes every call, a gain goes to its target at once. `loops`: the loops of engine `e` that were made for it. */
function pretendAudio(e) {
  const rate = 8000, lengths = new Set(e.bankRpms.map((rpm) => renderEngineLoop(rate, rpm, true, e).length));
  const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; }, setValueAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; }, cancelScheduledValues() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), detune: param(), playbackRate: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
    connect: (to) => to, disconnect() {}, start() {}, stop() {}, addEventListener() {} });
  const ctx = { sampleRate: rate, currentTime: 0, loops: 0, destination: node(), decodeAudioData: async () => ({ length: 1, duration: 4 }),
    createBuffer: (channels, length) => { if (lengths.has(length)) ctx.loops++; return { length, duration: length / rate, copyToChannel() {}, getChannelData: () => new Float32Array(length) }; } };
  for (const kind of ['Gain', 'BufferSource', 'BiquadFilter', 'WaveShaper', 'DynamicsCompressor', 'Oscillator']) ctx['create' + kind] = node;
  return ctx;
}
/** The car's sound over `pictures` pictures at 22 mph; how many loops each picture made. */
function drive(sound, ctx, model, pictures) {
  const each = [];
  let state;
  for (let i = 0; i < pictures; i++) { const before = ctx.loops; ctx.currentTime += DT; sound.frame((state = stepPowertrain(state, model, 10, 1, DT))); each.push(ctx.loops - before); }
  return each;
}
/** A computer on which one loop takes `ms`. */
const clock = (ctx, ms) => () => ctx.currentTime * 1000 + ctx.loops * ms;

test('a drive that begins before the engine loops are made: a picture makes them for 12 ms, and the engine is heard when they are there', async (t) => {
  t.mock.method(globalThis, 'fetch', () => new Promise(() => {})); // (the recorded engine is still on its way)
  const { createCarSound, carSoundSteps } = await import('./car-sound.mjs');
  for (const model of ['foschia-spider', 'family']) for (const [ms, most] of [[30, 1], [8, 2], [3, 4]]) {
    const e = powertrain(model).profile, all = e.bankRpms.length * 2, heard = (sound) => Object.values(sound.info().outGain)[0];
    const what = `${model}, ${ms} ms a loop: `;
    const ctx = pretendAudio(e), sound = createCarSound(ctx, ctx.destination, { base: '/', now: clock(ctx, ms) });
    const each = drive(sound, ctx, model, Math.ceil(all / most) - 1);
    assert.deepEqual(each, each.map(() => most), what + 'loops in each picture');
    assert.equal(heard(sound), 0, what + 'silent so far');
    drive(sound, ctx, model, 2);
    assert.equal(ctx.loops, all, what + 'each of them once');
    assert.ok(heard(sound) > 0, what + 'heard');
    // What a menu had begun goes on; what it had finished is heard in the first picture.
    for (const begun of [5, all + 1]) {
      const ctx = pretendAudio(e), menu = carSoundSteps(ctx, model), sound = createCarSound(ctx, ctx.destination, { base: '/', now: clock(ctx, ms) });
      for (let i = 0; i < begun; i++) menu.next();
      drive(sound, ctx, model, Math.max(1, Math.ceil((all - begun) / most) + 1));
      assert.equal(ctx.loops, all, `${what}${begun} from the menu, each of them once`);
      assert.ok(heard(sound) > 0, `${what}${begun} from the menu, heard`);
    }
  }
});

test('loops that two runs made between them are the ones that one run makes, sample by sample', async () => {
  const { engineBufferSteps } = await import('../src/audio/vehicle-synth.ts');
  const e = powertrain('foschia-spider').profile, ctx = { sampleRate: 8000, createBuffer: () => ({ copyToChannel(data) { this.data = data; } }) };
  const first = engineBufferSteps(ctx, e), second = engineBufferSteps(ctx, e);
  for (let i = 0; i < 5; i++) { first.next(); second.next(); }
  let step;
  do step = second.next(); while (!step.done);
  for (const [take, loaded] of [['on', true], ['off', false]]) {
    assert.deepEqual(step.value[take].map((b) => b.data), e.bankRpms.map((rpm) => renderEngineLoop(8000, rpm, loaded, e)), take);
  }
  assert.equal(first.next().value, step.value, 'the run that was left finds everything');
});

test('a recorded engine that comes first is played at once, and no more loops are made for its stand-in', async (t) => {
  const manifest = readFileSync(new URL('../public/audio/engine/manifest.json', import.meta.url));
  t.mock.method(globalThis, 'fetch', async (url) => new Response(String(url).endsWith('.json') ? manifest : new Uint8Array(8)));
  const { createCarSound } = await import('./car-sound.mjs');
  const model = 'foschia-spider', e = powertrain(model).profile, ctx = pretendAudio(e), sound = createCarSound(ctx, ctx.destination, { base: '/', now: clock(ctx, 30) });
  drive(sound, ctx, model, 3);
  const { loops } = ctx;
  assert.ok(loops > 0 && loops < e.bankRpms.length * 2);
  await sound.ready();
  drive(sound, ctx, model, 200);
  assert.deepEqual(Object.values(sound.info().state), ['recorded']);
  assert.equal(ctx.loops, loops);
});

test('the gears one hears never change how the car drives: the pull eases at the speeds the races are balanced on', () => {
  // Upshift speeds (m/s) at full gas with an even gain of 6 m/s each second.
  const want = { 'foschia-spider': [16.8, 22.9, 30, 37.9, 45.4], 'riptide-spider': [15.4, 21.5, 28.7, 36.6, 44.2] };
  for (const [model, speeds] of Object.entries(want)) {
    let v = 0, s, gear = 0;
    const got = [];
    for (let i = 0; i < 600; i++) {
      s = stepPull(s, model, v += 0.1, 1, DT, { load: 1 });
      if (s.gear > gear) { got.push(Math.round(v * 10) / 10); assert.equal(s.cut, s.cutS); }
      gear = s.gear;
    }
    assert.deepEqual(got, speeds, model);
  }
});

test('at a steady speed the gears one hears settle, at any gas', () => {
  for (const model of ['riptide-spider', 'foschia-spider', 'taxi-four', 'family']) for (let v = 2; v < 82; v += 0.5) for (const pedal of [0.3, 0.8, 1]) {
    let s, changes = 0;
    for (let i = 0; i < 600; i++) { const gear = s?.gear; s = stepPowertrain(s, model, v, pedal, 1 / 60); if (i > 240 && s.gear !== gear) changes++; }
    assert.ok(changes <= 1, `${model} at ${v} m/s, gas ${pedal}: ${changes} changes`);
  }
});

test('the road grows with speed: at 100 mph more than twice as loud as at 55, none at a stop, no wind', () => {
  const at = (mph) => run('riptide-spider', mph / 2.237).params.roarGain;
  const run = (model, v) => { let s; for (let i = 0; i < 30; i++) s = stepPowertrain(s, model, v, 1, 1 / 60, { load: 1 }); return s; };
  assert.equal(at(0), 0);
  assert.ok(at(100) > 2 * at(55));
  assert.ok(at(120) > at(100) && at(150) === at(140), 'it stops growing at the top');
});
