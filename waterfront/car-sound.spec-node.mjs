import test from 'node:test';
import assert from 'node:assert/strict';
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
