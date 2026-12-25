// Each drivable car's own powertrain sound. The taxi is a quiet electric crossover (one fixed
// reduction gear, sampled traction motor and pavement); the Riptide
// Spider is a high-revving flat-plane V8 with a quick six-speed; the Longshore GT Roadster is a
// cross-plane V8 that burbles, with a slower six-speed and lift-off crackle. The Bay EVs use the taxi motor. Any other car (a
// street family car or one taken from traffic) is a plain inline-four with a four-speed automatic.
//
// stepPowertrain is pure (it runs in the sim step, like cab-audio.mjs's cabAudio did); its
// `cut`/`cutS` let main.js ease the torque during an upshift, and `dash` feeds the instruments.
// createCarSound holds one synth per kind of car, made when that car is first driven.
//
// Recorded engines (2026-11-29): each car can play an engine made from real recordings
// (src/audio/sample-engine.ts, loops in public/audio/engine/). ENGINES lists each car's choices,
// its default first; `?engine=<name>` picks one for the car being driven and is remembered for the
// session (`?engine=default` forgets it). The taxi defaults to the electric drive.
// The optional petrol swap and the other vehicles keep their recorded gear sets.
import { playEffect, rollingEffect } from './sound-bank.mjs';
import { VehicleSynth, engineBufferSteps, INLINE_FOUR, FLAT_PLANE_V8, CROSS_PLANE_V8 } from '../src/audio/vehicle-synth.ts';
import { MOTOR_ORDER } from '../src/audio/ev-synth.ts';
import { SoftElectricDrive } from './drive-sound.mjs';
import { SampleEngine } from '../src/audio/sample-engine.ts';
import { EV_BASES } from './fleet-tiers.mjs';
import { CITY_ASSET_ROOT } from './asset-root.mjs';
import { squealCents } from './drift-visuals/squeal.mjs';
import { ELECTRIC_LEVEL, ENGINE_ALONE, ENGINE_LEVEL, ENGINE_DUCKED } from './mix.mjs';
import { createTopEnd } from './top-end.mjs';

const ease = (n, target, dt, time) => n + (target - n) * (1 - Math.exp(-dt / time));
const unit = (n) => Math.max(0, Math.min(1, n));

/** The taxi as a petrol car: a revvy 2.3 litre inline four (the recorded engine's own speeds). */
export const TAXI_FOUR = { ...INLINE_FOUR, id: 'taxi-four', idleRpm: 900, redlineRpm: 7000, bankRpms: [900, 1350, 2000, 2900, 4100, 5600, 7000] };

const electric = { kind: 'electric', motorRpmPerMps: 280, level: 0.02, roadGain: 2.2, windGain: 1.5 };
export const POWERTRAINS = {
  taxi: electric,
  electric,
  // The taxi with a petrol engine: a six-speed automatic that holds the gears to 6,600 on a hard pull.
  'taxi-four': {
    kind: 'engine', profile: TAXI_FOUR, gears: [430, 260, 185, 145, 118, 98],
    upFull: 6600, upLight: 2600, downFull: 3600, downLight: 1300, cutS: 0.1, slip: 1500, rise: 0.1, fall: 0.08, level: 1,
  },
  'riptide-spider': {
    kind: 'engine', profile: FLAT_PLANE_V8, gears: [440, 312, 238, 186, 145, 104],
    upFull: 7700, upLight: 3400, downFull: 4500, downLight: 1900, cutS: 0.07, slip: 3600, rise: 0.075, fall: 0.06, level: 1,
  },
  // The Foschia Spider: the same kind of engine, slightly longer gears and quicker shifts. Sixth is long: about
  // 5,800 rpm at 120 mph, and NOS at 179 mph still stays under the redline (owner, 2026-12-24: "high revving at 120").
  'foschia-spider': {
    kind: 'engine', profile: FLAT_PLANE_V8, gears: [420, 300, 230, 180, 140, 103],
    upFull: 7600, upLight: 3300, downFull: 4400, downLight: 1800, cutS: 0.05, slip: 3600, rise: 0.07, fall: 0.06, level: 1,
  },
  'longshore-roadster': {
    kind: 'engine', profile: CROSS_PLANE_V8, gears: [330, 230, 170, 130, 108, 91],
    upFull: 6300, upLight: 2700, downFull: 3600, downLight: 1300, cutS: 0.14, slip: 1900, rise: 0.12, fall: 0.1, level: 1,
  },
  // A street family car (hatch, sedan, SUV, pickup, van, wagon): the old cab's inline-four and its
  // four-speed automatic ratios, shifting early on a light pedal and later on a hard pull.
  family: {
    kind: 'engine', profile: INLINE_FOUR, gears: [272, 165, 111, 73],
    upFull: 3600, upLight: 1900, downFull: 1500, downLight: 950, cutS: 0.12, slip: 430, rise: 0.17, fall: 0.13, level: 1,
  },
};

/** The powertrain a model drives with; anything unknown drives like the taxi. */
export const powertrain = (model) => POWERTRAINS[model] ?? POWERTRAINS.taxi;

/**
 * The gearbox that eases the car's pull for a moment at each upshift (main.js). It is apart from the gears one hears:
 * the races are balanced on it, so a change of the sound above must not make a car quicker or slower.
 */
const PULLS = {
  ...POWERTRAINS,
  'riptide-spider': { ...POWERTRAINS['riptide-spider'], gears: [560, 400, 300, 235, 195, 170], upFull: 8600, upLight: 4300, downFull: 5200, downLight: 2200 },
  'foschia-spider': { ...POWERTRAINS['foschia-spider'], gears: [520, 380, 290, 230, 192, 166], upFull: 8700, upLight: 4100, downFull: 5200, downLight: 2100 },
};
for (const [id, pull] of Object.entries(PULLS)) PULLS[id] = { ...pull, settle: 1 };
/** One step of that gearbox; `cut` and `cutS` say how far a shift is. Pure, takes what stepPowertrain takes. */
export const stepPull = (before, model, speed, pedal, dt, contact, kickdown = false) =>
  stepPowertrain(before, model, speed, pedal, dt, contact, kickdown, PULLS[model] ?? PULLS.taxi);

/** Each car's engine sounds, its default first. `synth`: the synthesised sound of before. */
export const ENGINES = {
  // The taxi is electric (owner, 2026-11-29): its sound is the soft hum of drive-sound.mjs (2026-12-04). `four` stays as a choice.
  taxi: ['synth', 'four'],
  'riptide-spider': ['v8-high', 'synth', 'v8-low'],
  'foschia-spider': ['v8-high', 'synth', 'v8-low'],
  'longshore-roadster': ['v8-low', 'synth', 'v8-high'],
  family: ['four', 'synth'],
  electric: ['synth'],
};
/** Recorded sets that are electric (they follow the motor, not an engine). None yet: no free recording was good enough. */
const ELECTRIC_SETS = new Set();
const STORE_KEY = 'fogcity.engine';
/** How much of the road roar plays under a recorded or synthesised engine. */
const ROAD_SHARE = 0.5;

/**
 * The engine sound asked for: `?engine=<name>` in the address (kept for the session), else the
 * one kept earlier this session, else null (each car's default). `?engine=default` forgets it.
 */
export function chosenEngine(search = globalThis.location?.search ?? '', store = globalThis.sessionStorage) {
  const asked = new URLSearchParams(search).get('engine');
  try {
    if (asked === 'default') { store?.removeItem(STORE_KEY); return null; }
    if (asked) { store?.setItem(STORE_KEY, asked); return asked; }
    return store?.getItem(STORE_KEY) ?? null;
  } catch {
    return asked && asked !== 'default' ? asked : null;
  }
}
const WANTED = chosenEngine();

/** The car a powertrain key belongs to (the taxi has two). */
export const carOf = (model) => (model === 'taxi' || model === 'taxi-four' ? 'taxi' : Object.hasOwn(ENGINES, model) ? model : 'family');

/** The engine sound a car plays: the one asked for if that car offers it, else its default. */
export function engineFor(car, wanted = WANTED) {
  const list = ENGINES[car] ?? ENGINES.family;
  return list.includes(wanted) ? wanted : list[0];
}

/**
 * The powertrain key for what the player drives (main.js `riding`): the player's own car when riding nothing: a
 * sports car (`own`, player-car.mjs), else the taxi
 * ('taxi-four' with a petrol engine sound, 'taxi' electric with `synth`), a sports
 * car's own, the family inline-four for any other car, and 'streetcar' for a streetcar (main.js
 * plays no car sound there; its numbers are the taxi's, for the dashboard only).
 */
export function powertrainFor(ride, wanted = WANTED, own = 'taxi') {
  if (!ride && own !== 'taxi' && Object.hasOwn(POWERTRAINS, own)) return own;
  if (!ride) { const e = engineFor('taxi', wanted); return e === 'synth' || ELECTRIC_SETS.has(e) ? 'taxi' : 'taxi-four'; }
  if (ride.tram) return 'streetcar';
  const id = ride.record?.model?.id;
  if (EV_BASES.has(id)) return 'electric';
  return typeof id === 'string' && Object.hasOwn(POWERTRAINS, id) && id !== 'taxi-four' ? id : 'family';
}

/** An electric car has no engine to cover the road: its road roar and wind are louder. */
const loud = (r, pt) => ({ ...r, roarGain: r.roarGain * (pt.roadGain ?? 1), windGain: r.windGain * (pt.windGain ?? 1) });

function road(v, contact) {
  const rolling = unit(v / 29);
  const wet = (contact?.wetness ?? 0) * (1 - (contact?.soft ?? 0));
  const soft = contact?.soft ?? 0;
  return {
    roarGain: 0.035 * rolling * (contact?.load ?? 1) * (1 + 0.65 * wet + 0.25 * soft),
    roarCutoff: (230 + rolling * 780) * (1 - 0.48 * soft) + wet * (320 + rolling * 760),
    windGain: 0.05 * (v / 40) ** 2,
  };
}

/**
 * One sim step of the player car's powertrain. Pure. `pedal` is the forward throttle (0 when
 * braking), `kickdown` the boost. `contact.boost` (0..1, the race meter's burst) pulls at full
 * load and lets the engine flare a little over the road speed; `contact.drift` (0..1, a race drift)
 * spins the driven wheels, so the engine flares on the throttle. Returns the next state; `params`
 * go to the car's synth (or recorded engine: `rpm`, `boost`).
 */
export function stepPowertrain(before, model, speed, pedal, dt, contact, kickdown = false, pt = powertrain(model)) {
  const v = Math.abs(speed);
  const boost = unit(contact?.boost ?? 0), drift = unit(contact?.drift ?? 0);
  const p = unit(Math.max(Math.abs(pedal), boost));
  if (boost > 0.5) kickdown = true;
  const last = before?.model === model ? before : undefined;
  const lastThrottle = last?.throttle ?? 0;
  const throttle = ease(lastThrottle, p, dt, p > lastThrottle ? (pt.kind === 'electric' ? 0.12 : 0.1) : 0.07);
  const speedChange = (v - (last?.speed ?? v)) / Math.max(0.001, dt);
  const acceleration = ease(last?.acceleration ?? 0, speedChange, dt, 0.24);
  const overrun = unit((v - 2) / 8) * (1 - throttle) * (0.4 + 0.6 * unit(-acceleration / 2));
  if (pt.kind === 'electric') {
    const rpm = v * pt.motorRpmPerMps;
    // Pulling torque follows the pedal; off the pedal at speed it regenerates, harder on a brake.
    const torque = throttle > 0.03 ? throttle * (kickdown ? 1 : 0.85) : -unit(v / 6) * (0.3 + 0.5 * unit(-acceleration / 4));
    return {
      model, kind: 'electric', gear: 0, cut: 0, cutS: 1, speed: v, acceleration, overrun, rpm, throttle, torque,
      fireHz: (rpm / 60) * MOTOR_ORDER,
      dash: { gear: 0, rpm: 850 + 4050 * Math.abs(torque) },
      params: { motorHz: rpm / 60, torque, speed: v, level: pt.level, squealGain: 0, rpm, load: Math.abs(torque), engineGain: 0.06, boost, ...loud(road(v, contact), pt) },
    };
  }
  const g = pt.gears, e = pt.profile;
  let gear = last?.gear ?? 0;
  let cut = Math.max(0, (last?.cut ?? 0) - dt);
  // (a car that has stopped gaining speed takes the next gear at 78 percent: full gas on a long straight is no scream)
  const settle = pt.settle ?? 0.78;
  const upAt = kickdown && p > 0.5 ? pt.upFull : (pt.upLight + (pt.upFull - pt.upLight) * throttle) * (settle + (1 - settle) * Math.max(1 - throttle, unit(acceleration / 4)));
  const downAt = pt.downLight + (pt.downFull - pt.downLight) * throttle;
  if (speed < 0 || v < 0.35) {
    gear = 0;
    cut = 0;
  } else if (cut === 0 && gear < g.length - 1 && v * g[gear] > upAt) {
    gear++;
    cut = pt.cutS;
  } else if (cut === 0 && gear > 0 && v * g[gear] < downAt && v * g[gear - 1] < e.redlineRpm * 0.9) {
    gear--;
  }
  const launch = unit(1 - v / 9);
  const slip = throttle * (pt.slip * launch + 250 + 0.07 * e.redlineRpm * drift) + boost * 0.04 * e.redlineRpm;
  const wheel = v * (speed < 0 ? g[0] * 0.8 : g[gear]);
  const target = Math.min(e.redlineRpm, Math.max(e.idleRpm + 500 * throttle, wheel + slip));
  const lastRpm = last?.rpm ?? e.idleRpm;
  const rpm = ease(lastRpm, target, dt, target > lastRpm ? pt.rise : pt.fall);
  const pulling = cut > 0 ? throttle * 0.2 : throttle;
  const rolling = unit(v / 29);
  return {
    model, kind: 'engine', gear, cut, cutS: pt.cutS, speed: v, acceleration, overrun, rpm, throttle,
    fireHz: (rpm / 120) * e.cylinders,
    dash: { gear, rpm: 850 + 4050 * unit((rpm - e.idleRpm) / (e.redlineRpm - e.idleRpm)) },
    params: {
      firingHz: (rpm / 120) * e.cylinders,
      rpm,
      boost,
      idleRpm: e.idleRpm,
      redlineRpm: e.redlineRpm,
      load: Math.max(boost, 0.035 + 0.79 * pulling + 0.09 * pulling * unit(acceleration / 3)),
      throttle: pulling,
      engineGain: pt.level * (0.041 + 0.03 * pulling + 0.01 * rolling + 0.006 * overrun),
      squealGain: 0,
      ...road(v, contact),
    },
  };
}

/**
 * Each recorded engine sound: the loop set it plays (public/audio/engine/manifest.json) and its
 * tuning (src/audio/sample-engine.ts EngineTuning). One V8 recording serves both sports cars:
 * 'v8-high' as recorded and bright, 'v8-low' pitched down 18% with weight and less top. The
 * trims set each one's loudness against the synth it replaces (the engine-samples judge).
 */
export const RECORDED = {
  four: { set: 'four', tuning: { trim: 0.5 } },
  'v8-high': { set: 'v8', tuning: { pitch: 1, lowDb: 0, topDb: 1.5, trim: 0.5 } },
  'v8-low': { set: 'v8', tuning: { pitch: 0.82, lowDb: 4, topDb: -4, trim: 0.45 } },
};

/**
 * A recorded engine with its synth behind it: the synth plays until the loops are decoded (or for
 * good if they fail to load), then the two crossfade (the synth's output fades in 0.15 s, the
 * loops' in 0.08 s).
 */
function recordedVoice(ctx, bus, engine, fallback, sets, base) {
  const { set: setId, tuning } = RECORDED[engine] ?? { set: engine, tuning: {} };
  let sample = null, live = false, failed = false, liveAt = null, synth = fallback;
  const ready = sets.then((m) => {
    const set = m?.sets?.[setId];
    if (!set) throw new Error(`no engine set ${setId}`);
    sample = new SampleEngine(ctx, bus, set, base, { ...tuning, everyFrame: true });
    return sample.ready.then(() => { live = true; });
  }).catch(() => { failed = true; });
  return {
    ready,
    get out() { return live ? sample.out : synth?.out; },
    get state() { return live ? 'recorded' : failed ? 'failed (synth)' : 'loading (synth)'; },
    set(p) {
      if (!live) { synth.set(p); sample?.set(null); return; }
      sample.set(p);
      if (!synth) return;
      // The synth fades out (0.15 s), then it is stopped for good, timed on the audio clock.
      liveAt ??= ctx.currentTime;
      if (ctx.currentTime - liveAt < 1.5) synth.set(null);
      else { synth.dispose(); synth = null; }
    },
    dispose() { synth?.dispose(); sample?.dispose(); },
  };
}

/**
 * How loud the engine is against its full level: all of it while the car pulls hard, less at a steady
 * speed, so the music leads on a long straight and a pull or a gear still speaks. A car that stands idles
 * a little louder than its recording, or one would not hear it at all. Pure.
 */
export const effort = (state) => (state?.kind === 'engine' ? 0.7 + 0.3 * unit(Math.abs(state.acceleration ?? 0) / 5) + 0.7 * unit(1 - (state.speed ?? 0) / 4) * (1 - state.throttle) : 1);
/** A real engine never holds one exact speed: its rpm wanders by under half a percent. Pure (`t`: seconds). */
export const wander = (t) => 1 + 0.0022 * Math.sin(t * 5.1) + 0.0016 * Math.sin(t * 13.7 + 1) + 0.001 * Math.sin(t * 31.3 + 2);

/** The engine loops of a powertrain in steps, for the menu: the click on Drive then finds them made. */
export function* carSoundSteps(ctx, model) {
  const pt = powertrain(model);
  if (pt.kind !== 'electric') yield* engineBufferSteps(ctx, pt.profile);
}

/** The player car's sound: one voice per car and engine choice, made on first use, faded when left. */
export function createCarSound(ctx, output, { base = CITY_ASSET_ROOT, wanted = WANTED, radioAudible = () => true } = {}) {
  const voices = new Map();
  // Every car plays through one tone and one level: a little more weight, less hiss, and behind the music (mix.mjs).
  const bus = ctx.createGain(), weight = ctx.createBiquadFilter(), hiss = ctx.createBiquadFilter();
  bus.gain.value = ENGINE_LEVEL;
  weight.type = 'lowshelf'; weight.frequency.value = 170; weight.gain.value = 3;
  hiss.type = 'highshelf'; hiss.frequency.value = 2600; hiss.gain.value = -6;
  bus.connect(weight).connect(hiss).connect(output);
  const spray = rollingEffect(ctx, bus, 'spray');
  let previousGear = null;
  let ducked = false, active = null, activeKey = null, sounding = false, sets = null, topEnd = null;
  const synthFor = (model) => { const pt = powertrain(model); return pt.kind === 'electric' ? new SoftElectricDrive(ctx, bus) : new VehicleSynth(ctx, bus, pt.profile); };
  const engineOf = (model) => engineFor(carOf(model), wanted);
  const keyFor = (model) => `${model}:${engineOf(model)}`;
  const voiceFor = (model) => {
    const key = keyFor(model);
    if (!voices.has(key)) {
      const engine = engineOf(model);
      if (engine === 'synth') voices.set(key, synthFor(model));
      else {
        sets ??= fetch(base + 'audio/engine/manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
        voices.set(key, recordedVoice(ctx, bus, engine, synthFor(model), sets, base));
      }
    }
    return voices.get(key);
  };
  return {
    step: stepPowertrain,
    /** Make a powertrain's voice now (a recorded engine starts loading), without sound. */
    preload(model) { voiceFor(model); },
    /** Resolves when every recorded engine made so far has loaded (or failed back to its synth). */
    ready() { return Promise.all([...voices.values()].map((v) => v.ready)).then(() => undefined); },
    /** Once a rendered frame: the state from stepPowertrain (or null for silence) and the tyre slide 0..1. */
    frame(state, tire = 0, grounded = true, wetSpray = 0) {
      // Null (on foot, on a streetcar): every voice's one output gain fades to 0, which carries the
      // engine, the road, tread and wind layers, the squeal, the warning hum and the crackle.
      if (!state) { sounding = false; spray(0); previousGear = null; topEnd?.frame(null); for (const s of voices.values()) s.set(null); return; }
      const voice = voiceFor(state.model);
      if (active && active !== voice) { active.set(null); previousGear = null; }
      if (state.kind === 'engine' && previousGear !== null && state.gear !== previousGear && state.speed > 3) {
        playEffect(ctx, bus, 'shift', .14, state.gear > previousGear ? 1.12 : .91);
      }
      previousGear = state.gear;
      spray(grounded && state.speed > 5 ? .19 * unit(wetSpray) : 0, .84 + .38 * unit(state.speed / 40));
      active = voice;
      activeKey = keyFor(state.model);
      sounding = true;
      // No tyre squeal and no wind rush (owner, 2026-12-03 and 12-04): the car is its drive sound
      // and a little road under it. `tire` is kept in the call for the day a good squeal exists.
      const level = state.kind === 'electric' ? ELECTRIC_LEVEL : ENGINE_LEVEL * effort(state) * (radioAudible() ? 1 : ENGINE_ALONE);
      bus.gain.setTargetAtTime(level * (ducked ? ENGINE_DUCKED : 1), ctx.currentTime, 0.18);
      const { rpm } = state.params;
      voice.set({ ...state.params, ...(state.kind === 'engine' && { rpm: rpm * wander(ctx.currentTime) }), grounded, speed: state.speed, squealGain: 0, squealPitch: squealCents(tire), windGain: 0,
        roarGain: grounded ? (state.params.roarGain ?? 0) * (state.kind === 'electric' ? 1 : ROAD_SHARE) : 0 });
      // (the sports cars only; made at the first drive)
      const sports = state.kind === 'engine' && Object.hasOwn(ENGINES, state.model) && state.model !== 'family';
      if (sports) topEnd ??= createTopEnd({ ctx, bus });
      topEnd?.frame(sports ? { ...state.params, speed: state.speed, gear: state.gear, cut: state.cut } : null);
    },
    /** A voice is on air: the engine steps back until it ends. */
    duck(on) { ducked = Boolean(on); },
    /** Test hook (main.js ?perf info): the voice last used, whether it plays, each voice's output gain now and state. */
    info() {
      const gains = {}, states = {};
      // (`out` is each voice's private output GainNode: read here for the test hook only)
      for (const [key, s] of voices) { gains[key] = +(s.out?.gain.value ?? 0).toFixed(4); states[key] = s.state ?? 'synth'; }
      return { topEnd: topEnd?.info() ?? null, synth: activeKey, engine: activeKey?.split(':')[1] ?? null, sounding, outGain: gains, state: states };
    },
    dispose() { spray(0); for (const s of voices.values()) s.dispose(); voices.clear(); topEnd?.dispose(); topEnd = null; hiss.disconnect(); active = null; activeKey = null; sounding = false; },
  };
}
