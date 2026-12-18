// A quiet electric drive (the yellow taxi): no files, a handful of nodes. The motor sings at its
// pole order with a little of the octave, the reduction gear meshes at its tooth order, and the
// inverter adds a thin high whine under torque; all three rise with speed, and the whine follows
// the torque (pulling or regenerating), so a lift is heard. Under 9 m/s a soft two-note
// pedestrian-warning hum plays and fades out with speed. Road, tread, wind and squeal come from
// road-layers.ts. Parameters are smoothed each frame, so nothing steps.

import { RoadLayers, type RoadParams } from "./road-layers.ts";
import { airCut } from "./vehicle-synth.ts";

export interface EvParams extends RoadParams {
  /** Motor shaft rotation, Hz. */
  motorHz: number;
  /** -1..1: pulling (positive) or regenerating (negative). */
  torque: number;
  /** Road speed, m/s. */
  speed: number;
  /** Overall level of the drive tones. */
  level: number;
}

/** Orders of the motor's rotation the tones sit at. */
export const MOTOR_ORDER = 12;
export const GEAR_ORDER = 31;
export const INVERTER_ORDER = 48;
/** The warning hum plays under this speed, m/s (about 32 km/h). */
export const AVAS_TOP_MPS = 9;

const SMOOTH_S = 0.07;
const fin = (v: number, d: number): number => (Number.isFinite(v) ? v : d);
const unit = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v);

/** The tone levels for a drive state. Pure, for the specs. */
export function evMix(p: Pick<EvParams, "torque" | "speed">): { motor: number; gear: number; inverter: number; avas: number } {
  // Regeneration sings softer than pulling.
  const torque = fin(p.torque, 0), v = Math.max(0, fin(p.speed, 0)), tq = torque > 0 ? torque : 0.35 * -torque;
  const rolling = unit(v / 4);
  return {
    motor: rolling * (0.06 + 0.94 * tq) * (0.5 + 0.5 * unit(v / 25)),
    gear: rolling * (0.04 + 0.3 * tq) * unit(v / 12),
    inverter: rolling * 0.5 * tq * (1 - 0.6 * unit(v / 35)),
    avas: v > 0.3 ? 1 - unit((v - AVAS_TOP_MPS * 0.6) / (AVAS_TOP_MPS * 0.4)) : 0.35,
  };
}

export class ElectricDriveSynth {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly motor: OscillatorNode;
  private readonly gear: OscillatorNode;
  private readonly inverter: OscillatorNode;
  private readonly motorGain: GainNode;
  private readonly gearGain: GainNode;
  private readonly inverterGain: GainNode;
  private readonly avasA: OscillatorNode;
  private readonly avasB: OscillatorNode;
  private readonly avasGain: GainNode;
  private readonly road: RoadLayers;
  private readonly sources: AudioScheduledSourceNode[];
  private readonly air: BiquadFilterNode[];

  constructor(ctx: BaseAudioContext, bus: AudioNode) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.air = airCut(ctx, bus, 18000);
    this.out.connect(this.air[0]!);
    // The cabin takes the edge off the high tones.
    const cabin = ctx.createBiquadFilter();
    cabin.type = "lowpass";
    cabin.frequency.value = 1500;
    cabin.Q.value = 0.5;
    cabin.connect(this.out);
    const tone = (harmonics: number[]): OscillatorNode => {
      const o = ctx.createOscillator();
      const real = new Float32Array(harmonics.length + 1), imag = new Float32Array(harmonics.length + 1);
      harmonics.forEach((h, i) => (imag[i + 1] = h));
      o.setPeriodicWave(ctx.createPeriodicWave(real, imag, { disableNormalization: false }));
      o.frequency.value = 0;
      return o;
    };
    const level = (src: AudioNode, to: AudioNode): GainNode => {
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(to);
      return g;
    };
    this.motor = tone([1, 0.28, 0.09]);
    this.gear = tone([1, 0.18]);
    this.inverter = tone([1]);
    this.motorGain = level(this.motor, cabin);
    this.gearGain = level(this.gear, cabin);
    this.inverterGain = level(this.inverter, cabin);
    // The warning hum: two soft notes a fifth apart, slowly breathing.
    this.avasA = tone([1, 0.4, 0.15, 0.06]);
    this.avasB = tone([1, 0.3, 0.1]);
    const avasFilter = ctx.createBiquadFilter();
    avasFilter.type = "lowpass";
    avasFilter.frequency.value = 1400;
    this.avasGain = ctx.createGain();
    this.avasGain.gain.value = 0;
    const breathe = ctx.createOscillator(), breatheDepth = ctx.createGain();
    breathe.frequency.value = 1.6;
    breatheDepth.gain.value = 0.004;
    breathe.connect(breatheDepth).connect(this.avasGain.gain);
    this.avasA.connect(avasFilter);
    const bLevel = ctx.createGain();
    bLevel.gain.value = 0.55;
    this.avasB.connect(bLevel).connect(avasFilter);
    avasFilter.connect(this.avasGain).connect(this.out);
    // The cabin booms under the road: a low shelf on the road layers.
    const boom = ctx.createBiquadFilter();
    boom.type = "lowshelf";
    boom.frequency.value = 550;
    boom.gain.value = 14;
    boom.connect(this.out);
    this.road = new RoadLayers(ctx, boom);
    this.sources = [this.motor, this.gear, this.inverter, this.avasA, this.avasB, breathe];
    for (const s of this.sources) s.start(ctx.currentTime);
  }

  set(p: EvParams | null): void {
    const t = this.ctx.currentTime;
    if (!p) {
      this.out.gain.setTargetAtTime(0, t, 0.15);
      return;
    }
    // Under drive torque the motor mounts and the reduction gear carry load into the cabin, so
    // the whole cabin sound rises when pulling and sinks on a lift or regeneration.
    const pull = Math.max(0, Math.min(1, fin(p.torque, 0)));
    this.out.gain.setTargetAtTime(3.2 * (0.62 + 0.58 * pull), t, SMOOTH_S);
    const hz = Math.max(0, fin(p.motorHz, 0));
    const lv = Math.max(0, fin(p.level, 0));
    const mix = evMix(p);
    const v = Math.max(0, fin(p.speed, 0));
    this.motor.frequency.setTargetAtTime(hz * MOTOR_ORDER, t, 0.05);
    this.gear.frequency.setTargetAtTime(hz * GEAR_ORDER, t, 0.05);
    this.inverter.frequency.setTargetAtTime(Math.min(15000, hz * INVERTER_ORDER), t, 0.05);
    this.motorGain.gain.setTargetAtTime(0.3 * lv * mix.motor, t, SMOOTH_S);
    this.gearGain.gain.setTargetAtTime(lv * 0.3 * mix.gear, t, SMOOTH_S);
    this.inverterGain.gain.setTargetAtTime(lv * 0.16 * mix.inverter, t, SMOOTH_S);
    this.avasA.frequency.setTargetAtTime(196 + 9 * v, t, 0.1);
    this.avasB.frequency.setTargetAtTime(1.5 * (196 + 9 * v), t, 0.1);
    this.avasGain.gain.setTargetAtTime(0.012 * mix.avas, t, 0.04);
    // An electric car is mostly road: its roar carries the cabin, tread and wind sit under it.
    this.road.set({ ...p, roarGain: 1.4 * p.roarGain, windGain: 0.15 * fin(p.windGain ?? 0, 0) }, t, 0.04);
  }

  dispose(): void {
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // Already stopped.
      }
    }
    this.road.stop();
    this.out.disconnect();
    this.air[1]!.disconnect();
  }
}
