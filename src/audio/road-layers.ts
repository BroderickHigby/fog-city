// Road roar, tyre tread hum, wind and tyre squeal: the layers every car has under its engine or
// motor. Filtered pink noise from a 3 s table (long enough that its loop is never heard as a
// pattern), one table per audio context. The squeal is two narrow resonances whose pitch wobbles
// a little, the way a sliding tyre sings, rather than a single fixed band of hiss.

import { everyFrame, type Send } from "./glide.ts";

export interface RoadParams {
  /** Road roar low-pass cutoff, Hz. */
  roarCutoff: number;
  roarGain: number;
  /** Wind rush level (grows with the square of speed). */
  windGain?: number;
  squealGain: number;
  /** Cents on both squeal resonances (a light chirp high, a full slide lower: waterfront/drift-visuals/squeal.mjs). */
  squealPitch?: number;
}

const SMOOTH_S = 0.08;
const NOISE_S = 3;

const fin = (v: number | undefined, d: number): number => (v !== undefined && Number.isFinite(v) ? v : d);

/** Pink noise (Kellet's economy filter) from a fixed LCG: the same every run. Pure. */
export function pinkNoise(length: number, seed = 0x2545f491): Float32Array<ArrayBuffer> {
  const out = new Float32Array(length);
  let s = seed >>> 0, b0 = 0, b1 = 0, b2 = 0, peak = 1e-6;
  for (let i = 0; i < length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const w = (s / 4294967296) * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    out[i] = b0 + b1 + b2 + w * 0.1848;
    peak = Math.max(peak, Math.abs(out[i]!));
  }
  // Fade the ends into each other so the loop point has no step.
  const fade = Math.min(2048, length >> 2);
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    out[i] = out[i]! * a + out[length - fade + i]! * (1 - a);
  }
  const trimmed = out.subarray(0, length - fade);
  for (let i = 0; i < trimmed.length; i++) trimmed[i]! /= peak;
  return Float32Array.from(trimmed);
}

const tables = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext): AudioBuffer {
  let b = tables.get(ctx);
  if (!b) {
    const data = pinkNoise(Math.round(NOISE_S * ctx.sampleRate));
    b = ctx.createBuffer(1, data.length, ctx.sampleRate);
    b.copyToChannel(data, 0);
    tables.set(ctx, b);
  }
  return b;
}

export class RoadLayers {
  private readonly roarFilter: BiquadFilterNode;
  private readonly roarGain: GainNode;
  private readonly treadGain: GainNode;
  private readonly windFilter: BiquadFilterNode;
  private readonly windGain: GainNode;
  private readonly squealGain: GainNode;
  private readonly squealBands: BiquadFilterNode[] = [];
  private readonly sources: AudioScheduledSourceNode[];
  private readonly send: Send;
  /** The shared pink-noise table (the engine's intake reads it too). */
  readonly table: AudioBuffer;

  constructor(ctx: BaseAudioContext, out: AudioNode, send: Send = everyFrame) {
    this.send = send;
    const table = noise(ctx);
    this.table = table;
    const road = ctx.createBufferSource(), slide = ctx.createBufferSource();
    road.buffer = slide.buffer = table;
    road.loop = slide.loop = true;
    this.roarFilter = ctx.createBiquadFilter();
    this.roarFilter.type = "lowpass";
    this.roarFilter.frequency.value = 300;
    this.roarGain = ctx.createGain();
    this.roarGain.gain.value = 0;
    road.connect(this.roarFilter).connect(this.roarGain).connect(out);
    // Tread hum: the tyre's own band, a soft resonance near 900 Hz.
    const tread = ctx.createBiquadFilter();
    tread.type = "bandpass";
    tread.frequency.value = 900;
    tread.Q.value = 0.9;
    this.treadGain = ctx.createGain();
    this.treadGain.gain.value = 0;
    road.connect(tread).connect(this.treadGain).connect(out);
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.45;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    road.connect(this.windFilter).connect(this.windGain).connect(out);
    // Squeal: two narrow tyre resonances, their pitch wobbling a few cents.
    const wobble = ctx.createOscillator(), depth = ctx.createGain();
    wobble.frequency.value = 6.3;
    depth.gain.value = 45;
    wobble.connect(depth);
    this.squealGain = ctx.createGain();
    this.squealGain.gain.value = 0;
    for (const [hz, q, level] of [[1180, 16, 1], [2060, 20, 0.55]] as const) {
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = hz;
      f.Q.value = q;
      depth.connect(f.detune);
      this.squealBands.push(f);
      const g = ctx.createGain();
      g.gain.value = level * 3.2;
      slide.connect(f).connect(g).connect(this.squealGain);
    }
    this.squealGain.connect(out);
    const t0 = ctx.currentTime;
    road.start(t0);
    slide.start(t0, NOISE_S / 2);
    wobble.start(t0);
    this.sources = [road, slide, wobble];
  }

  /** `tread`: the tread hum's share of the roar (an electric car keeps it low). */
  set(p: RoadParams, t: number, tread = 0.55): void {
    const roar = Math.max(0, fin(p.roarGain, 0));
    this.send(this.roarFilter.frequency, Math.max(20, fin(p.roarCutoff, 300)), t, SMOOTH_S);
    this.send(this.roarGain.gain, roar * 0.8, t, SMOOTH_S);
    this.send(this.treadGain.gain, roar * tread, t, SMOOTH_S);
    const wind = Math.max(0, fin(p.windGain, 0));
    this.send(this.windGain.gain, wind, t, SMOOTH_S);
    this.send(this.windFilter.frequency, 600 + 9000 * Math.min(0.15, wind), t, SMOOTH_S);
    this.send(this.squealGain.gain, Math.max(0, fin(p.squealGain, 0)), t, 0.04);
    const cents = Math.max(-1200, Math.min(1200, fin(p.squealPitch, 0)));
    for (const f of this.squealBands) this.send(f.detune, cents, t, 0.12);
  }

  stop(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // Already stopped.
      }
    }
  }
}
