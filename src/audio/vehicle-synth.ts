// The player car's continuous sound, synthesised in Web Audio from no files (so no licence to
// track). The engine works the way game engines play recorded engine loops: a set of loops at
// fixed rpms, each in an on-load and an off-load take, crossfaded by rpm and pitched only a little
// around the rpm it was made at, with the load crossfading the takes. The loops are not recordings:
// each one is rendered once from physically shaped exhaust pulses, one per cylinder firing, with
// per-cylinder differences and per-pulse jitter, so the idle lopes and the note never repeats a
// single waveform. The method follows the combustion loops in Mr.doob's Slop New York (MIT,
// js/audio-synthesis.js at 819a0ad; see assets/imports/slop-new-york/README.md).
//
// Each car has an EngineProfile (firing order and angles, banks and pipes, pulse shape, filters,
// crackle): INLINE_FOUR (the default, the main game's car), FLAT_PLANE_V8 (the Riptide Spider) and
// CROSS_PLANE_V8 (the Longshore GT Roadster). The loops are built per profile.
//
// Live, on top of the loops: an exhaust resonance filter pair and a low-pass that open with load,
// a saturation stage (4x oversampled) mixed in with load, intake roar, a slow idle wander, and pops
// and crackle on a lift-off from high rpm. Road roar, tread, wind and tyre squeal come from
// road-layers.ts. Last comes the air cut, a 4th-order low-pass per profile that keeps aliasing and
// fizz out of the top octave. Parameters are smoothed each frame, so nothing clicks or steps.

import { IDLE_RPM, REDLINE_RPM, type EngineParams } from "./vehicle-sound.ts";
import { RoadLayers } from "./road-layers.ts";

export const CYLINDERS = 4;
/** An inline four fires 1-3-4-2 (0-based cylinder indexes). */
const FIRING_ORDER = [0, 2, 3, 1] as const;
/** Four-stroke cycles in every loop. The same count at every bank keeps the banks' firings in step. */
export const LOOP_CYCLES = 32;
/** The rpms the loops are made at. Neighbours are about 1.45 apart, so no loop is pitched more than about 20%. */
export const BANK_RPMS = [900, 1350, 2000, 2900, 4100, 5600] as const;
/** RMS of an on-load and an off-load loop: a closed throttle fires softer. */
export const ON_LOAD_RMS = 0.3;
export const OFF_LOAD_RMS = 0.2;
export const LOOP_PEAK = 0.95;
const LOOP_SEED = 0x46c17e;
/** One pulse's length, s: long enough for the pipe resonance to ring out. */
const PULSE_S = 0.055;

/**
 * What makes one engine sound like itself: its firings (crank angle in the 720 degree cycle,
 * cylinder, and which exhaust bank it blows into), the rpms its loops are made at, each bank's
 * pipe ring and level, and the pulse's edge. The firing pattern is the character: an inline four
 * fires evenly into one pipe; a flat-plane V8 fires each bank evenly like two fours (a high,
 * clean wail); a cross-plane V8 fires each bank unevenly (L R R L R L L R), and the two banks'
 * different pipes turn that unevenness into the low burble.
 */
export interface EngineProfile {
  id: string;
  cylinders: number;
  firing: readonly { deg: number; cyl: number; bank: number }[];
  bankRpms: readonly number[];
  idleRpm: number;
  redlineRpm: number;
  /** Each exhaust bank's pipe ring, Hz, and level. */
  pipeHz: readonly number[];
  bankLevel: readonly number[];
  shellHz: number;
  raspHz: number;
  /** Rasp level on load: the sharp edge of each pulse. */
  rasp: number;
  /** Blowdown release on load, s: shorter is a sharper pulse with more high harmonics. */
  release: number;
  /** Per-firing timing jitter (fraction of a firing interval) and off-load strength spread. */
  jitter: number;
  burble: number;
  /** Live: low-pass at idle, Hz, and how fast it opens with rpm (Hz per rpm). */
  lowpassHz: number;
  lowpassPerRpm: number;
  highpassHz: number;
  /** Level against the old inline four. */
  trim: number;
  /** How loud the lift-off pops are; 0: none. */
  crackle: number;
  /** Optional: the bark peak's centre (Hz), width and extra lift (dB) for this engine; default 520 Hz, 1.2, 0. */
  barkHz?: number;
  barkQ?: number;
  barkBoostDb?: number;
  /** Optional: the air cut's corner, Hz (default AIR_CUT_HZ). A screaming flat-plane keeps its top. */
  airHz?: number;
}

/** The last stage before the bus: a 4th-order low-pass that keeps saturation and pulse-edge
 * aliasing and noise fizz out of the top octave (two biquads, Butterworth Q in dB). */
export const AIR_CUT_HZ = 9000;
export function airCut(ctx: BaseAudioContext, to: AudioNode, hz = AIR_CUT_HZ): BiquadFilterNode[] {
  const pair = [-5.3, 2.3].map((qDb) => {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = hz;
    f.Q.value = qDb;
    return f;
  });
  pair[0]!.connect(pair[1]!).connect(to);
  return pair;
}

const evenFiring = (order: readonly number[], banks: readonly number[]) =>
  order.map((cyl, i) => ({ deg: (720 * i) / order.length, cyl, bank: banks[i]! }));

/** The old inline four (1-3-4-2, one pipe): kept as the default for the main game's car. */
export const INLINE_FOUR: EngineProfile = {
  id: "inline-four", cylinders: 4, firing: evenFiring([0, 2, 3, 1], [0, 0, 0, 0]),
  bankRpms: [900, 1350, 2000, 2900, 4100, 5600], idleRpm: IDLE_RPM, redlineRpm: REDLINE_RPM,
  pipeHz: [108], bankLevel: [1], shellHz: 420, raspHz: 1350, rasp: 0.14, release: 0.0028, jitter: 0.024, burble: 0.9,
  lowpassHz: 950, lowpassPerRpm: 0.3, highpassHz: 55, trim: 1, crackle: 1,
};

/** The Riptide Spider: a flat-plane V8 (1-5-3-7-4-8-2-6, banks alternate), revving to 9,000. */
export const FLAT_PLANE_V8: EngineProfile = {
  id: "flat-plane-v8", cylinders: 8, firing: evenFiring([0, 4, 2, 6, 3, 7, 1, 5], [0, 1, 0, 1, 0, 1, 0, 1]),
  bankRpms: [1000, 1500, 2250, 3350, 5000, 7400, 9400], idleRpm: 1000, redlineRpm: 9000,
  pipeHz: [236, 251], bankLevel: [1, 0.93], shellHz: 760, raspHz: 2300, rasp: 0.3, release: 0.0013, jitter: 0.012, burble: 0.5,
  lowpassHz: 1100, lowpassPerRpm: 0.35, highpassHz: 70, trim: 1.6, crackle: 0.45, airHz: 16000,
};

/** The Longshore GT Roadster: a cross-plane V8 (1-8-4-3-6-5-7-2, banks L R R L R L L R). */
export const CROSS_PLANE_V8: EngineProfile = {
  id: "cross-plane-v8", cylinders: 8, firing: evenFiring([0, 7, 3, 2, 5, 4, 6, 1], [0, 1, 1, 0, 1, 0, 0, 1]),
  bankRpms: [750, 1100, 1650, 2450, 3600, 5200, 6800], idleRpm: 750, redlineRpm: 6600,
  pipeHz: [128, 152], bankLevel: [1, 0.68], shellHz: 640, raspHz: 1100, rasp: 0.06, release: 0.0034, jitter: 0.03, burble: 1.3,
  lowpassHz: 520, lowpassPerRpm: 0.15, highpassHz: 80, trim: 1.4, crackle: 1.25, barkHz: 380, barkQ: 0.8, barkBoostDb: 5, airHz: 11000,
};

export const ENGINE_PROFILES: Record<string, EngineProfile> = {
  [INLINE_FOUR.id]: INLINE_FOUR, [FLAT_PLANE_V8.id]: FLAT_PLANE_V8, [CROSS_PLANE_V8.id]: CROSS_PLANE_V8,
};

/** Smoothing time constant for the level and tone parameters, s. */
const SMOOTH_S = 0.08;
/** The rpm follows faster, so an upshift's drop is a quick fall, not a slow sag. */
const RPM_SMOOTH_S = 0.05;
/** Level of the engine against the gain vehicle-sound.ts asks for: keeps it as loud as the old synth. */
const ENGINE_TRIM = 1.85;
const ENGINE_HIGHPASS_HZ = 55;

const clamp = (v: number, lo: number, hi: number): number => (v <= lo ? lo : v >= hi ? hi : v);
const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

/** Firing pulses per second: each cylinder fires once every two turns. */
export function firingHz(rpm: number): number {
  return (rpm / 60) * (CYLINDERS / 2);
}

/** A fixed LCG in 0..1, so every run renders the same loops (no Math.random in the repo's style). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** One exhaust pulse at the tailpipe, for one cylinder: blowdown, the pipe's ring, the shell's ring, the rasp. */
function pulseKernel(rate: number, cylinder: number, loaded: boolean, pipeHz: number, e: EngineProfile = INLINE_FOUR): Float32Array<ArrayBuffer> {
  const n = Math.round(PULSE_S * rate);
  const k = new Float32Array(n);
  const release = loaded ? e.release : e.release * 0.6;
  const shellHz = e.shellHz * (1 + 0.03 * cylinder);
  const fade = Math.round(0.006 * rate);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const attack = 1 - Math.exp(-t / 0.00035);
    // The blowdown push, then the rarefaction that follows it down the pipe.
    const blow = Math.exp(-t / release) - 0.4 * Math.exp(-t / 0.011);
    const pipe = Math.sin(2 * Math.PI * pipeHz * t) * Math.exp(-t / 0.011) * (loaded ? 0.55 : 0.36);
    const shell = Math.sin(2 * Math.PI * shellHz * t) * Math.exp(-t / 0.0065) * (loaded ? 0.2 : 0.1);
    const rasp = Math.sin(2 * Math.PI * e.raspHz * t + cylinder) * Math.exp(-t / 0.0018) * (loaded ? e.rasp : e.rasp * 0.22);
    k[i] = attack * (blow + pipe + shell + rasp) * Math.min(1, (n - 1 - i) / fade);
  }
  return k;
}

/** The pulse shapes depend only on the sample rate and the take, not the bank: made once. */
const kernelCache = new Map<string, Float32Array<ArrayBuffer>[]>();

/**
 * One engine loop's samples: LOOP_CYCLES four-stroke cycles at `rpm`, on load (full, harsh pulses
 * with intake roar) or off load (soft, uneven pulses with more valve tick). Pure. Every bank and
 * both takes draw the same firing times and strengths, so a crossfade between them stays in step.
 */
export function renderEngineLoop(rate: number, rpm: number, loaded: boolean, e: EngineProfile = INLINE_FOUR): Float32Array<ArrayBuffer> {
  const length = Math.round(((LOOP_CYCLES * 120) / rpm) * rate);
  const out = new Float32Array(length);
  const perCycle = e.firing.length;
  const firings = LOOP_CYCLES * perCycle;
  const interval = length / firings;
  const timing = lcg(LOOP_SEED);
  const noise = lcg(LOOP_SEED ^ 0x9e3779b9);
  // Each cylinder is a little different: its strength, its timing, its header pipe's length.
  const cyls = Array.from({ length: e.cylinders }, (_, c) => c);
  const strength = cyls.map(() => 0.86 + timing() * 0.28);
  const offset = cyls.map(() => (timing() - 0.5) * 0.05);
  const pipeHz = cyls.map((c) => {
    const bank = e.firing.find((f) => f.cyl === c)?.bank ?? 0;
    return (e.pipeHz[bank] ?? e.pipeHz[0]!) * (0.92 + timing() * 0.16);
  });
  const key = `${e.id}:${rate}:${loaded}`;
  let kernels = kernelCache.get(key);
  if (!kernels) kernelCache.set(key, (kernels = cyls.map((c) => pulseKernel(rate, c, loaded, pipeHz[c]!, e))));
  const kn = kernels[0]!.length;
  const tickN = Math.round(0.005 * rate), intakeN = Math.round(0.04 * rate);
  const noiseEnv = new Float32Array(kn), intakeEnv = new Float32Array(intakeN), tick = new Float32Array(tickN);
  for (let i = 0; i < kn; i++) {
    const t = i / rate;
    noiseEnv[i] = (1 - Math.exp(-t / 0.00035)) * Math.exp(-t / (loaded ? 0.006 : 0.004));
    if (i < intakeN) intakeEnv[i] = (1 - Math.exp(-t / 0.002)) * Math.exp(-t / 0.008) * Math.min(1, (intakeN - 1 - i) / 64);
    if (i < tickN) tick[i] = Math.sin(2 * Math.PI * 4800 * t) * Math.exp(-t / 0.0006);
  }
  // A table of low-passed noise (the combustion's roughness) and its high-passed rest (intake
  // hiss); each firing reads it from its own random place.
  const table = 1 << 16;
  const lowNoise = new Float32Array(table), highNoise = new Float32Array(table);
  let low = 0;
  for (let i = 0; i < table; i++) {
    const white = noise() * 2 - 1;
    low += (white - low) * 0.25;
    lowNoise[i] = low;
    highNoise[i] = white - low;
  }
  const mask = table - 1;
  const noiseLevel = loaded ? 0.42 : 0.6;
  const intakeLevel = loaded ? 0.22 : 0.05;
  const tickLevel = loaded ? 0.05 : 0.09;
  // Pulses are written into a padded strip, then the overhang is folded round, so the loop is seamless.
  const pad = kn;
  const strip = new Float32Array(length + 2 * pad);
  for (let f = 0; f < firings; f++) {
    const fire = e.firing[f % perCycle]!, c = fire.cyl;
    // The same three draws per firing for every bank and take.
    const jitter = (timing() - 0.5) * e.jitter;
    const swing = 0.9 + timing() * 0.2;
    const burble = 1 - e.burble / 2 + timing() * e.burble;
    const amp = strength[c]! * (e.bankLevel[fire.bank] ?? 1) * swing * (loaded ? 1 : 0.5 * burble);
    const slot = Math.floor(f / perCycle) * perCycle + (fire.deg / 720) * perCycle;
    const start = pad + Math.round((slot + offset[c]! + jitter) * interval);
    const kernel = kernels[c]!;
    const nAmp = amp * noiseLevel;
    let n0 = Math.floor(noise() * table);
    for (let i = 0; i < kn; i++) strip[start + i]! += amp * kernel[i]! + nAmp * lowNoise[(n0 + i) & mask]! * noiseEnv[i]!;
    const valve = start + Math.round(0.4 * interval), tickAmp = strength[c]! * tickLevel;
    for (let i = 0; i < tickN; i++) strip[valve + i]! += tickAmp * tick[i]!;
    const intake = start + Math.round(0.5 * interval), intakeAmp = strength[c]! * intakeLevel;
    n0 = Math.floor(noise() * table);
    for (let i = 0; i < intakeN; i++) strip[intake + i]! += intakeAmp * highNoise[(n0 + i) & mask]! * intakeEnv[i]!;
  }
  for (let j = 0; j < strip.length; j++) out[(((j - pad) % length) + length) % length]! += strip[j]!;
  normalise(out, loaded ? ON_LOAD_RMS : OFF_LOAD_RMS);
  if (loaded) {
    // Combustion under load is harsh: a soft clip adds the odd harmonics a pulling engine has.
    for (let i = 0; i < length; i++) out[i] = Math.tanh(1.7 * out[i]!);
    normalise(out, ON_LOAD_RMS);
  }
  return out;
}

/** Remove the DC and scale to an RMS, never past LOOP_PEAK. */
function normalise(data: Float32Array, rms: number): void {
  let mean = 0;
  for (let i = 0; i < data.length; i++) mean += data[i]!;
  mean /= data.length || 1;
  let energy = 0, peak = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i]! - mean;
    data[i] = v;
    energy += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  const scale = Math.min(LOOP_PEAK / Math.max(peak, 1e-6), rms / Math.max(Math.sqrt(energy / (data.length || 1)), 1e-6));
  for (let i = 0; i < data.length; i++) data[i]! *= scale;
}

/**
 * How much of each bank plays at an rpm: the two banks either side, crossfaded at equal power on a
 * log scale (so the level holds through the blend). Below the first bank or above the last, that
 * bank alone. A non-finite rpm reads as idle.
 */
export function bankWeights(rpm: number, rpms: readonly number[] = BANK_RPMS, idle = IDLE_RPM): number[] {
  const first = rpms[0]!, last = rpms[rpms.length - 1]!;
  const r = clamp(finite(rpm, idle), first, last);
  const w = rpms.map(() => 0);
  let i = 0;
  while (i < rpms.length - 2 && r > rpms[i + 1]!) i++;
  const lo = rpms[i]!, hi = rpms[i + 1]!;
  const x = clamp(Math.log(r / lo) / Math.log(hi / lo), 0, 1);
  const s = x * x * (3 - 2 * x);
  w[i] = Math.cos((s * Math.PI) / 2);
  w[i + 1] = Math.sin((s * Math.PI) / 2);
  return w;
}

/** The on-load and off-load takes' levels at a load (0..1), at equal power. Even idle carries a little load. */
export function loadWeights(load: number): { on: number; off: number } {
  const l = 0.1 + 0.9 * clamp(finite(load, 0), 0, 1);
  return { on: Math.sin((l * Math.PI) / 2), off: Math.cos((l * Math.PI) / 2) };
}

export interface Pop {
  /** Start this long into the frame, s. */
  delayS: number;
  gain: number;
  rate: number;
  variant: number;
}

/** Over this rpm a lift-off pops (unburnt fuel lighting in a hot exhaust). */
export const CRACKLE_RPM = 2400;
/** The throttle counts as lifted under this. */
const LIFT_POWER = 0.2;
/**
 * Pops start once the throttle has stayed lifted this long. An upshift's power cut (0.16 s) is
 * shorter, so a shift never pops.
 */
export const LIFT_DELAY_S = 0.22;
/** The throttle must have been at least this high just before, so cruising and coasting never pop. */
const LIFT_FROM_POWER = 0.45;
export const POP_VARIANTS = 3;
/** A pop's level against the engine loops: a crack you hear over the road, not a gunshot. */
const POP_LEVEL = 2.2;

/**
 * Pops and crackle after a lift-off from high rpm. Pure apart from its own state and a fixed
 * random sequence: step it once a frame with the rpm and the pulling power (the `throttle` of
 * EngineParams), and it returns the pops to play this frame.
 */
export class OverrunCrackle {
  private readonly rand: () => number;
  private peakPower = 0;
  private liftS = 0;
  private fired = false;
  private energy = 0;
  private untilPopS = 0;

  constructor(seed = 0x0c7ac41e) {
    this.rand = lcg(seed);
  }

  step(rpm: number, power: number, dtS: number): Pop[] {
    const r = finite(rpm, IDLE_RPM);
    const l = clamp(finite(power, 0), 0, 1);
    const dt = clamp(finite(dtS, 0), 0, 0.25);
    this.peakPower = Math.max(l, this.peakPower * Math.exp(-dt / 2.5));
    if (l < LIFT_POWER) this.liftS += dt;
    else {
      // Back on the throttle: the overrun ends at once.
      this.liftS = 0;
      this.fired = false;
      this.energy = 0;
    }
    if (!this.fired && this.liftS >= LIFT_DELAY_S && this.peakPower > LIFT_FROM_POWER && r > CRACKLE_RPM) {
      this.fired = true;
      this.energy = Math.min(1, 0.45 + (r - CRACKLE_RPM) / 3000);
      this.untilPopS = 0;
    }
    this.energy *= Math.exp(-dt / (r < 1700 ? 0.1 : 0.9));
    const pops: Pop[] = [];
    if (this.energy < 0.04) return pops;
    this.untilPopS -= dt;
    while (this.untilPopS <= 0) {
      pops.push({
        delayS: this.rand() * dt,
        gain: this.energy * (0.35 + 0.65 * this.rand()),
        rate: 0.8 + this.rand() * 0.45,
        variant: Math.floor(this.rand() * POP_VARIANTS) % POP_VARIANTS,
      });
      // Gaps widen as the overrun dies away.
      this.untilPopS += 0.03 + this.rand() * (0.08 + 0.18 * (1 - this.energy));
    }
    return pops;
  }
}

/** One exhaust pop: a sharp crack of noise with a short low thump. */
function renderPop(rate: number, variant: number): Float32Array<ArrayBuffer> {
  const n = Math.round(0.045 * rate);
  const out = new Float32Array(n);
  const rand = lcg(0x9097 + variant * 7919);
  const bodyHz = [210, 290, 360][variant % 3]!;
  let low = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const attack = 1 - Math.exp(-t / 0.0002);
    low += (rand() * 2 - 1 - low) * 0.35;
    const crack = low * Math.exp(-t / (0.0035 + variant * 0.001));
    const thump = Math.sin(2 * Math.PI * bodyHz * t) * Math.exp(-t / 0.011) * 0.6;
    out[i] = attack * (crack + thump) * Math.min(1, (n - 1 - i) / (0.004 * rate));
  }
  normalise(out, 0.25);
  return out;
}

interface EngineBuffers {
  on: AudioBuffer[];
  off: AudioBuffer[];
  pops: AudioBuffer[];
}

/** Rendered once per audio context, in steps (engineBufferSteps): every synth on that context shares them. */
const rendered = new WeakMap<BaseAudioContext, Map<string, EngineBuffers>>();

function buffers(ctx: BaseAudioContext, e: EngineProfile): EngineBuffers {
  const steps = engineBufferSteps(ctx, e);
  for (;;) { const r = steps.next(); if (r.done) return r.value; }
}

/** The loops of one engine, one loop a step (4 to 8 ms each), so that a menu can make them ahead of the drive, and a
 * drive that begins before that a few a picture: the synth then finds them ready. A run goes on where another one was left. */
export function* engineBufferSteps(ctx: BaseAudioContext, e: EngineProfile = INLINE_FOUR): Generator<void, EngineBuffers, void> {
  let per = rendered.get(ctx);
  if (!per) rendered.set(ctx, (per = new Map()));
  let made = per.get(e.id);
  if (!made) per.set(e.id, (made = { on: [], off: [], pops: [] }));
  const rate = ctx.sampleRate;
  const make = (data: Float32Array<ArrayBuffer>): AudioBuffer => {
    const b = ctx.createBuffer(1, data.length, rate);
    b.copyToChannel(data, 0);
    return b;
  };
  while (made.on.length < e.bankRpms.length) { made.on.push(make(renderEngineLoop(rate, e.bankRpms[made.on.length]!, true, e))); yield; }
  while (made.off.length < e.bankRpms.length) { made.off.push(make(renderEngineLoop(rate, e.bankRpms[made.off.length]!, false, e))); yield; }
  while (made.pops.length < POP_VARIANTS) made.pops.push(make(renderPop(rate, made.pops.length)));
  return made;
}

/** A tanh soft clip for the live saturation stage. */
function softClip(drive: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
  }
  return curve;
}

export class VehicleSynth {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly buf: EngineBuffers;
  private readonly loops: AudioBufferSourceNode[] = [];
  private readonly onGains: GainNode[] = [];
  private readonly offGains: GainNode[] = [];
  private readonly dry: GainNode;
  private readonly driveIn: GainNode;
  private readonly driveOut: GainNode;
  private readonly body: BiquadFilterNode;
  private readonly bark: BiquadFilterNode;
  private readonly engineFilter: BiquadFilterNode;
  private readonly post: BiquadFilterNode;
  private readonly engineGain: GainNode;
  private readonly wanderDepth: GainNode;
  private readonly intakeFilter: BiquadFilterNode;
  private readonly intakeGain: GainNode;
  private readonly road: RoadLayers;
  private readonly profile: EngineProfile;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly pops = new Set<AudioBufferSourceNode>();
  private readonly crackle = new OverrunCrackle();
  private readonly air: BiquadFilterNode[];
  private lastTime: number | null = null;

  constructor(ctx: BaseAudioContext, bus: AudioNode, profile: EngineProfile = INLINE_FOUR) {
    this.ctx = ctx;
    this.profile = profile;
    this.buf = buffers(ctx, profile);
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.air = airCut(ctx, bus, profile.airHz ?? AIR_CUT_HZ);
    this.out.connect(this.air[0]!);
    const t0 = ctx.currentTime;

    // Engine: the loops, a dry path and a saturated path mixed by load, the exhaust's two
    // resonances, a low-pass that opens with rpm and load, then a rumble cut and the level.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineGain.connect(this.out);
    this.post = ctx.createBiquadFilter();
    this.post.type = "highpass";
    this.post.frequency.value = profile.highpassHz;
    this.post.Q.value = 0.7;
    this.post.connect(this.engineGain);
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    this.engineFilter.frequency.value = 1200;
    this.engineFilter.Q.value = 0.6;
    this.engineFilter.connect(this.post);
    this.bark = ctx.createBiquadFilter();
    this.bark.type = "peaking";
    this.bark.frequency.value = profile.barkHz ?? 520;
    this.bark.Q.value = profile.barkQ ?? 1.2;
    this.bark.gain.value = 0;
    this.bark.connect(this.engineFilter);
    this.body = ctx.createBiquadFilter();
    this.body.type = "peaking";
    this.body.frequency.value = 130;
    this.body.Q.value = 0.9;
    this.body.gain.value = 2;
    this.body.connect(this.bark);
    const sum = ctx.createGain();
    this.dry = ctx.createGain();
    this.dry.gain.value = 1;
    this.driveIn = ctx.createGain();
    this.driveIn.gain.value = 0.3;
    this.driveOut = ctx.createGain();
    this.driveOut.gain.value = 0;
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClip(3);
    shaper.oversample = "4x";
    sum.connect(this.dry);
    this.dry.connect(this.body);
    sum.connect(this.driveIn);
    this.driveIn.connect(shaper);
    shaper.connect(this.driveOut);
    this.driveOut.connect(this.body);

    // The loops start together at the same point, and their rates stay in proportion, so every
    // bank's firings land at the same moments and a crossfade never smears them.
    this.wanderDepth = ctx.createGain();
    this.wanderDepth.gain.value = 9;
    profile.bankRpms.forEach((rpm, i) => {
      for (const [take, gains] of [[this.buf.on[i]!, this.onGains], [this.buf.off[i]!, this.offGains]] as const) {
        const src = ctx.createBufferSource();
        src.buffer = take;
        src.loop = true;
        src.playbackRate.value = profile.idleRpm / rpm;
        this.wanderDepth.connect(src.detune);
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(g);
        g.connect(sum);
        gains.push(g);
        this.loops.push(src);
      }
    });
    // An idle never sits dead still: two slow sines nudge the rpm a few cents.
    const wanderA = ctx.createOscillator(), wanderB = ctx.createOscillator();
    wanderA.frequency.value = 0.9;
    wanderB.frequency.value = 0.31;
    const halfB = ctx.createGain();
    halfB.gain.value = 0.6;
    wanderA.connect(this.wanderDepth);
    wanderB.connect(halfB);
    halfB.connect(this.wanderDepth);

    // The intake hiss: pink noise from the road layers' table, band-passed.
    const intakeSrc = ctx.createBufferSource();
    this.road = new RoadLayers(ctx, this.out);
    intakeSrc.buffer = this.road.table;
    intakeSrc.loop = true;
    intakeSrc.playbackRate.value = 1.03;
    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = "bandpass";
    this.intakeFilter.frequency.value = 800;
    this.intakeFilter.Q.value = 1.1;
    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;
    intakeSrc.connect(this.intakeFilter);
    this.intakeFilter.connect(this.intakeGain);
    this.intakeGain.connect(this.post);
    for (const s of [...this.loops, wanderA, wanderB, intakeSrc]) {
      s.start(t0);
      this.sources.push(s);
    }
  }

  /** This frame's parameters, or null for silence (on foot, paused). */
  set(p: EngineParams | null): void {
    const t = this.ctx.currentTime;
    const dt = this.lastTime === null ? 0 : Math.max(0, t - this.lastTime);
    this.lastTime = t;
    this.out.gain.setTargetAtTime(p ? 1 : 0, t, p ? SMOOTH_S : 0.15);
    if (!p) return;
    const e = this.profile;
    const rpm = clamp(finite(p.firingHz, (e.idleRpm / 120) * e.cylinders) * (120 / e.cylinders), e.idleRpm * 0.5, e.redlineRpm * 1.1);
    const load = clamp(finite(p.load, finite(p.throttle, 0)), 0, 1);
    const level = Math.max(0, finite(p.engineGain, 0)) * ENGINE_TRIM * e.trim;
    const rev = clamp((rpm - e.idleRpm) / (e.redlineRpm - e.idleRpm), 0, 1);
    const banks = bankWeights(rpm, e.bankRpms, e.idleRpm);
    const takes = loadWeights(load);
    e.bankRpms.forEach((bankRpm, i) => {
      const rate = rpm / bankRpm;
      this.loops[2 * i]!.playbackRate.setTargetAtTime(rate, t, RPM_SMOOTH_S);
      this.loops[2 * i + 1]!.playbackRate.setTargetAtTime(rate, t, RPM_SMOOTH_S);
      this.onGains[i]!.gain.setTargetAtTime(banks[i]! * takes.on, t, SMOOTH_S);
      this.offGains[i]!.gain.setTargetAtTime(banks[i]! * takes.off, t, SMOOTH_S);
    });
    this.wanderDepth.gain.setTargetAtTime(9 * (1 - rev) * (1 - 0.7 * load) + 1, t, SMOOTH_S);
    this.dry.gain.setTargetAtTime(1 - 0.4 * load, t, SMOOTH_S);
    this.driveIn.gain.setTargetAtTime(0.3 + 1.3 * load, t, SMOOTH_S);
    this.driveOut.gain.setTargetAtTime(0.45 * load, t, SMOOTH_S);
    this.body.gain.setTargetAtTime(2 + 3 * load, t, SMOOTH_S);
    this.bark.gain.setTargetAtTime(1 + 4 * load + (e.barkBoostDb ?? 0), t, SMOOTH_S);
    this.engineFilter.frequency.setTargetAtTime(Math.min(9000, e.lowpassHz + e.lowpassPerRpm * rpm + 1800 * load), t, SMOOTH_S);
    this.engineGain.gain.setTargetAtTime(level, t, SMOOTH_S);
    this.intakeFilter.frequency.setTargetAtTime(600 + 0.22 * rpm, t, SMOOTH_S);
    this.intakeGain.gain.setTargetAtTime(0.07 * load * (0.3 + rev), t, SMOOTH_S);
    this.road.set(p, t);
    // Pops follow the pulling power, not the load: a coast at speed has road load but no throttle.
    const pops = this.crackle.step(rpm, clamp(finite(p.throttle, 0), 0, 1), dt);
    if (e.crackle > 0) for (const pop of pops) this.pop({ ...pop, gain: pop.gain * e.crackle }, t);
  }

  private pop(p: Pop, t: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.buf.pops[p.variant] ?? this.buf.pops[0]!;
    src.playbackRate.value = p.rate;
    const g = this.ctx.createGain();
    g.gain.value = POP_LEVEL * p.gain;
    src.connect(g);
    // Into the rumble cut, so the pops follow the engine's level and cabin.
    g.connect(this.post);
    src.onended = () => {
      this.pops.delete(src);
      g.disconnect();
    };
    this.pops.add(src);
    src.start(t + p.delayS);
  }

  dispose(): void {
    for (const s of [...this.sources, ...this.pops]) {
      try {
        s.stop();
      } catch {
        // Already stopped.
      }
    }
    this.pops.clear();
    this.road.stop();
    this.out.disconnect();
    this.air[1]!.disconnect();
  }
}
