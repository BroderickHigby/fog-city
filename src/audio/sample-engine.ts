// The player car's engine from real recordings, the way racing games play engines: a set of
// loops, each holding one engine speed (rpm) at one load (on: pulling; off: closed throttle),
// built by assets/imports/engine-samples/prepare.mjs into public/audio/engine/. At any engine
// speed the two loops either side play, crossfaded at equal power on a log scale and pitched by
// playbackRate to the exact speed; the on and off sets are blended by load (equal power). Every
// gain and rate moves on a short ramp, so nothing clicks. Boost (the race meter or the kickdown)
// pushes the blend to full load and opens the top. A limiter sits last.
//
// Loading never blocks the game: `ready` resolves once every loop is fetched and decoded; until
// then the caller keeps its synthesised engine playing (waterfront/car-sound.mjs crossfades).
// Road roar, tread, wind and tyre squeal come from road-layers.ts, as for the synthesised cars.

import { everyFrame, glide, type Send } from "./glide.ts";
import { RoadLayers, type RoadParams } from "./road-layers.ts";

export interface EngineLoop {
  name: string;
  load: "on" | "off";
  /** The engine speed the loop holds, rpm (measured from its firing frequency). */
  rpm: number;
  files: { ogg: string; mp3: string };
  /** One seamless turn of the loop inside the file, s. */
  loopStartS: number;
  loopEndS: number;
}

export interface EngineSet {
  id: string;
  label: string;
  cylinders: number;
  idleRpm: number;
  redlineRpm: number;
  /** The highest engine speed the loops carry well (the top pulling loop pitched up a fifth). */
  maxRpm: number;
  loops: EngineLoop[];
}

/** How a car plays a set: a pitch factor (under 1 for a deeper, bigger-sounding engine) and tone (dB). */
export interface EngineTuning {
  pitch?: number;
  lowDb?: number;
  topDb?: number;
  trim?: number;
  /** Send every parameter on every frame, changed or not (glide.ts). */
  everyFrame?: boolean;
}

export interface SampleEngineParams extends RoadParams {
  /** Absolute road speed in metres per second. */
  speed?: number;
  /** Engine speed, rpm. */
  rpm: number;
  /** 0..1: how hard the engine pulls (blends the off set into the on set). */
  load: number;
  /** Overall engine level, as for the synthesised engine (about 0.04 to 0.08). */
  engineGain: number;
  /** 0..1: boost (race meter burst or kickdown). */
  boost?: number;
  /** The car's own idle and redline, rpm: a car that revs past the set's range is mapped into it. */
  idleRpm?: number;
  redlineRpm?: number;
}

/** Gain and rate ramps: short enough to follow a shift, long enough never to click. */
export const RAMP_S = 0.03;
/** The engine level the synthesised engine's engineGain maps to unity. */
const UNITY_GAIN = 0.06;

const clamp = (v: number, lo: number, hi: number): number => (v <= lo ? lo : v >= hi ? hi : v);
const fin = (v: number | undefined, d: number): number => (v !== undefined && Number.isFinite(v) ? v : d);

/**
 * Each loop's gain at an engine speed: the two loops either side of `rpm` (rpms sorted, rising),
 * crossfaded at equal power by the log position between them; below the first or above the last,
 * that loop alone. Pure.
 */
export function loopGains(rpm: number, rpms: readonly number[]): number[] {
  const g = rpms.map(() => 0);
  if (!rpms.length) return g;
  const r = fin(rpm, rpms[0]!);
  if (r <= rpms[0]!) { g[0] = 1; return g; }
  const last = rpms.length - 1;
  if (r >= rpms[last]!) { g[last] = 1; return g; }
  let i = 0;
  while (i < last - 1 && r > rpms[i + 1]!) i++;
  const x = clamp(Math.log(r / rpms[i]!) / Math.log(rpms[i + 1]! / rpms[i]!), 0, 1);
  g[i] = Math.cos((x * Math.PI) / 2);
  g[i + 1] = Math.sin((x * Math.PI) / 2);
  return g;
}

/** The on and off sets' levels at a load (0..1), equal power. Boost pushes it to full load. Pure. */
export function loadBlend(load: number, boost = 0): { on: number; off: number } {
  const l = Math.max(clamp(fin(load, 0), 0, 1), clamp(fin(boost, 0), 0, 1));
  return { on: Math.sin((l * Math.PI) / 2), off: Math.cos((l * Math.PI) / 2) };
}

/**
 * The engine speed a set plays for a car's engine speed. A car that revs within the set's range
 * plays it as it is; one that revs higher (a 9,000 rpm car on loops that end at 5,000) is mapped
 * linearly from its idle..redline onto the set's idle..maxRpm, so no loop is pitched past its
 * range. Pure.
 */
export function mapRpm(rpm: number, carIdle: number, carRedline: number, set: Pick<EngineSet, "idleRpm" | "maxRpm">): number {
  const r = fin(rpm, carIdle);
  if (!(carRedline > carIdle) || carRedline <= set.maxRpm) return r;
  return set.idleRpm + ((r - carIdle) * (set.maxRpm - set.idleRpm)) / (carRedline - carIdle);
}

/**
 * Leave room on the last V8 loop for the run past the tachometer stop.
 * Ease into the compression from midrange so short shifts still sound distinct.
 * At a steady redline the remaining pitch follows road speed up to 85 m/s.
 * This affects playback only, never the gearbox or the simulation.
 */
export function v8PlaybackRpm(mapped: number, speed: number | undefined, set: Pick<EngineSet, "idleRpm" | "maxRpm">): number {
  const span = set.maxRpm - set.idleRpm;
  const high = clamp(((mapped - set.idleRpm) / span - 0.5) * 2, 0, 1);
  const stretch = clamp((fin(speed, 0) - 48) / 37, 0, 1);
  return Math.min(mapped, set.maxRpm) - span * high * high * (0.17 - 0.13 * stretch);
}

/** A loop's playback rate for an engine speed. Pure. */
export function loopRate(rpm: number, loopRpm: number): number {
  return clamp(fin(rpm, loopRpm) / loopRpm, 0.25, 4);
}

/** The pitch step (cents) of each loop at the crossfade midpoints of a set: the most any loop is pitched while it is the louder one. Pure. */
export function worstPitchCents(rpms: readonly number[]): number {
  let worst = 0;
  for (let i = 0; i + 1 < rpms.length; i++) worst = Math.max(worst, 600 * Math.log2(rpms[i + 1]! / rpms[i]!));
  return worst;
}

/** Fetch and decode one loop file; Ogg Opus first where the browser plays it, else the MP3. */
async function loadBuffer(ctx: BaseAudioContext, base: string, loop: EngineLoop, preferOgg: boolean): Promise<AudioBuffer> {
  const order = preferOgg ? [loop.files.ogg, loop.files.mp3] : [loop.files.mp3, loop.files.ogg];
  let last: unknown = null;
  for (const url of order) {
    try {
      const res = await fetch(base + url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return await ctx.decodeAudioData(await res.arrayBuffer());
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function oggOpusPlays(): boolean {
  try {
    return typeof Audio !== "undefined" && new Audio().canPlayType('audio/ogg; codecs="opus"') !== "";
  } catch {
    return false;
  }
}

/** Decoded sets, shared by every engine on one audio context. */
const decodedSets = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer[]>>>();

export class SampleEngine {
  readonly engineSet: EngineSet;
  /** Resolves when every loop is decoded and playing (silently until set() is called); rejects if a loop cannot load. */
  readonly ready: Promise<void>;
  private readonly ctx: BaseAudioContext;
  /** The car's one output (read by car-sound.mjs's info()). */
  readonly out: GainNode;
  private readonly engineGain: GainNode;
  private readonly onBus: GainNode;
  private readonly offBus: GainNode;
  private readonly top: BiquadFilterNode;
  private readonly body: BiquadFilterNode;
  private readonly low: BiquadFilterNode;
  private readonly tuning: Required<EngineTuning>;
  private readonly limiter: DynamicsCompressorNode;
  private readonly road: RoadLayers;
  private readonly send: Send;
  private readonly on: { rpm: number; src: AudioBufferSourceNode | null; gain: GainNode }[] = [];
  private readonly off: { rpm: number; src: AudioBufferSourceNode | null; gain: GainNode }[] = [];
  private exhaust?: { source: AudioBufferSourceNode; gain: GainNode; rpm: number };
  private started = false;
  private disposed = false;

  constructor(ctx: BaseAudioContext, bus: AudioNode, set: EngineSet, base: string, tuning: EngineTuning = {}) {
    this.ctx = ctx;
    this.engineSet = set;
    this.tuning = { pitch: tuning.pitch ?? 1, lowDb: tuning.lowDb ?? 0, topDb: tuning.topDb ?? 0, trim: tuning.trim ?? 1, everyFrame: tuning.everyFrame ?? false };
    this.send = this.tuning.everyFrame ? everyFrame : glide;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    // Last: a limiter, so a hard boost on a loud loop never clips the mix.
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -9;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;
    this.out.connect(this.limiter).connect(bus);
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    // A wide low-mid body and a top shelf that opens on load and boost.
    this.body = ctx.createBiquadFilter();
    this.body.type = "peaking";
    this.body.frequency.value = 160;
    this.body.Q.value = 0.7;
    this.body.gain.value = 0;
    this.top = ctx.createBiquadFilter();
    this.top.type = "highshelf";
    this.top.frequency.value = set.id === "v8" ? 1650 : 2100;
    this.top.gain.value = 0;
    // The tuning's fixed tone: a low shelf for weight.
    this.low = ctx.createBiquadFilter();
    this.low.type = "lowshelf";
    this.low.frequency.value = 220;
    this.low.gain.value = this.tuning.lowDb;
    const trimGain = ctx.createGain();
    trimGain.gain.value = this.tuning.trim;
    this.onBus = ctx.createGain();
    this.offBus = ctx.createGain();
    this.onBus.connect(this.body);
    this.offBus.connect(this.body);
    this.body.connect(this.low).connect(this.top).connect(trimGain).connect(this.engineGain).connect(this.out);
    for (const l of set.loops) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(l.load === "on" ? this.onBus : this.offBus);
      (l.load === "on" ? this.on : this.off).push({ rpm: l.rpm, src: null, gain: g });
    }
    this.on.sort((a, b) => a.rpm - b.rpm);
    this.off.sort((a, b) => a.rpm - b.rpm);
    this.road = new RoadLayers(ctx, this.out, this.send);
    let per = decodedSets.get(ctx);
    if (!per) decodedSets.set(ctx, (per = new Map()));
    let buffers = per.get(set.id);
    if (!buffers) {
      const ogg = oggOpusPlays();
      buffers = Promise.all(set.loops.map((l) => loadBuffer(ctx, base, l, ogg)));
      per.set(set.id, buffers);
    }
    this.ready = buffers.then((bufs) => this.start(bufs));
  }

  /** Every loop starts at once, looping its one seamless turn; their gains stay 0 until set(). */
  private start(bufs: AudioBuffer[]): void {
    if (this.disposed || this.started) return;
    const t0 = this.ctx.currentTime;
    this.engineSet.loops.forEach((l, i) => {
      const src = this.ctx.createBufferSource();
      src.buffer = bufs[i]!;
      src.loop = true;
      src.loopStart = l.loopStartS;
      src.loopEnd = l.loopEndS;
      const slot = (l.load === "on" ? this.on : this.off).find((s) => s.rpm === l.rpm && !s.src)!;
      slot.src = src;
      src.connect(slot.gain);
      // Each loop starts at its own place in the turn, so no two share a firing pattern's phase.
      src.start(t0, l.loopStartS + ((i * 0.618) % 1) * (l.loopEndS - l.loopStartS));
    });
    // The top V8 take loses its low exhaust note as it speeds up. Reuse that
    // recording at half speed, filtering out the duplicate upper harmonics.
    if (this.engineSet.id === "v8") {
      const top = this.on.at(-1);
      if (top?.src) {
        const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
        const low = this.ctx.createBiquadFilter();
        low.type = "lowpass";
        low.frequency.value = 410;
        gain.gain.value = 0;
        source.buffer = top.src.buffer;
        source.loop = true;
        source.loopStart = top.src.loopStart;
        source.loopEnd = top.src.loopEnd;
        source.connect(low).connect(gain).connect(this.onBus);
        source.start(t0, source.loopStart);
        this.exhaust = { source, gain, rpm: top.rpm };
      }
    }
    this.started = true;
  }

  get playing(): boolean {
    return this.started;
  }

  /** This frame's parameters, or null for silence (on foot, paused). */
  set(p: SampleEngineParams | null): void {
    const t = this.ctx.currentTime;
    this.send(this.out.gain, p ? 1 : 0, t, p ? 0.08 : 0.15);
    if (!p) return;
    const s = this.engineSet;
    const mapped = mapRpm(fin(p.rpm, s.idleRpm), fin(p.idleRpm, s.idleRpm), fin(p.redlineRpm, s.redlineRpm), s);
    const playback = s.id === "v8" ? v8PlaybackRpm(mapped, p.speed, s) : mapped;
    const rpm = clamp(playback, s.idleRpm * 0.6, Math.max(s.maxRpm, s.redlineRpm) * 1.15);
    const pitch = this.tuning.pitch;
    const boost = clamp(fin(p.boost, 0), 0, 1);
    const load = clamp(fin(p.load, 0), 0, 1);
    const blend = loadBlend(load, boost);
    for (const [slots, level] of [[this.on, blend.on], [this.off, blend.off]] as const) {
      const g = loopGains(rpm, slots.map((x) => x.rpm));
      slots.forEach((x, i) => {
        const loud = g[i]! * level;
        this.send(x.gain.gain, loud, t, RAMP_S);
        // (a silent loop turns with the others: one that waits with its pitch loses step, and the level jumps when it is heard again)
        if (x.src) this.send(x.src.playbackRate, loopRate(rpm, x.rpm) * pitch, t, RAMP_S);
      });
    }
    const rev = clamp((rpm - s.idleRpm) / (Math.min(s.maxRpm, s.redlineRpm) - s.idleRpm), 0, 1);
    // The upper pulling loops already have plenty of bite. Let the exhaust carry
    // the acceleration and leave space for the radio, even under boost.
    const high = clamp((rev - 0.46) / 0.34, 0, 1);
    const edge = high * high * (3 - 2 * high);
    if (this.exhaust) {
      const e = this.exhaust;
      this.send(e.source.playbackRate, loopRate(rpm, e.rpm) * pitch * 0.5, t, RAMP_S);
      this.send(e.gain.gain, edge * (pitch < 1 ? 0.32 : 0.56), t, RAMP_S * 2);
    }
    this.send(this.body.gain, (1.5 * (1 - rev) + 2.5 * edge) * load, t, RAMP_S * 2);
    this.send(this.top.gain, this.tuning.topDb - 3 + 3 * load + 3 * boost * (1 - edge) - 5 * edge, t, RAMP_S * 2);
    this.send(this.engineGain.gain, (Math.max(0, fin(p.engineGain, 0)) / UNITY_GAIN) * (1 + 0.1 * boost) * (1 - 0.12 * edge), t, RAMP_S);
    this.road.set(p, t);
  }

  dispose(): void {
    this.disposed = true;
    for (const x of [...this.on, ...this.off]) {
      try {
        x.src?.stop();
      } catch {
        // Already stopped.
      }
    }
    this.exhaust?.source.stop();
    this.road.stop();
    this.out.disconnect();
    this.limiter.disconnect();
  }
}
