// The taxi's own drive sound (owner, 2026-12-04: "some sort of noise for the taxi when it's
// driving, so it still sounds good"). The earlier electric synth (src/audio/ev-synth.ts) was
// mostly road roar and whine and was taken out the day before; this one is a soft, musical
// hum: a few pure tones in a chord (root, fifth, octave, with a slightly detuned twin for
// warmth) that glide up with road speed, over a low bed of tyre noise. It is silent at a
// standstill, never louder than a quiet radio, and has no wind, no squeal and no whine.
//
// driveMix is pure (the specs and the offline render check it); SoftElectricDrive is the
// handful of Web Audio nodes that play it. It takes the same `set(params | null)` calls as the
// other voices in car-sound.mjs (params from stepPowertrain: speed in m/s, torque -1..1).

const unit = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
const fin = (v, d) => (Number.isFinite(v) ? v : d);

/** The hum's root at a standstill (Hz) and the speed that raises it an octave (m/s). */
export const ROOT_HZ = 98;
export const OCTAVE_MPS = 16;
/** The pitch stops rising at this speed (m/s): above it only the level follows. */
export const TOP_MPS = 44;
/** The chord over the root: frequency ratio and level. */
export const CHORD = Object.freeze([[1, 1], [1.004, 0.55], [1.5, 0.4], [2, 0.22]]);
/** The loudest the tones and the tyre bed get, before the game's sound bus. */
export const TONE_PEAK = 0.14;
export const TYRE_PEAK = 0.045;

/**
 * What the drive sounds like at a road speed (m/s) and motor torque (-1 regenerating .. 1
 * pulling). Pure. `rootHz` glides up with speed; `tone` and `tyre` are gains; `tyreCutoff` is
 * the tyre bed's low-pass (Hz). Everything is 0 at a standstill.
 */
export function driveMix(speed, torque = 0) {
  const v = Math.max(0, fin(speed, 0)), tq = Math.max(-1, Math.min(1, fin(torque, 0)));
  const rolling = unit(v / 2.5);
  // Pulling sings; coasting keeps a third of it; braking (regeneration) sits between.
  const effort = tq > 0 ? 0.34 + 0.66 * tq : 0.34 + 0.2 * -tq;
  return {
    rootHz: ROOT_HZ * 2 ** (Math.min(v, TOP_MPS) / OCTAVE_MPS),
    tone: TONE_PEAK * rolling * effort * (0.55 + 0.45 * unit(v / 30)),
    tyre: TYRE_PEAK * unit(v / 32) ** 1.3,
    tyreCutoff: 160 + 13 * Math.min(v, TOP_MPS),
    // The tones' own low-pass opens a little with speed, so a fast cab is brighter, not harsher.
    toneCutoff: 700 + 22 * Math.min(v, TOP_MPS),
  };
}

function tyreNoise(ctx) {
  // Brown-ish noise from a fixed generator: the same every run, with its ends faded together.
  const length = Math.round(ctx.sampleRate * 3.1), fade = 4096;
  const buffer = ctx.createBuffer(1, length - fade, ctx.sampleRate), raw = new Float32Array(length);
  let seed = 0x9e3779b9, low = 0, peak = 1e-6;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    low = 0.985 * low + 0.015 * ((seed / 2147483648) - 1) * 8;
    raw[i] = low;
    peak = Math.max(peak, Math.abs(low));
  }
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const a = i < fade ? i / fade : 1;
    data[i] = (raw[i] * a + (i < fade ? raw[length - fade + i] * (1 - a) : 0)) / peak;
  }
  return buffer;
}

export class SoftElectricDrive {
  constructor(ctx, bus) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(bus);
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.toneFilter.frequency.value = 700;
    this.toneFilter.Q.value = 0.4;
    this.toneGain = ctx.createGain();
    this.toneGain.gain.value = 0;
    this.toneFilter.connect(this.toneGain).connect(this.out);
    const chordLevel = CHORD.reduce((sum, [, level]) => sum + level, 0);
    this.tones = CHORD.map(([ratio, level]) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = ROOT_HZ * ratio;
      gain.gain.value = level / chordLevel;
      osc.connect(gain).connect(this.toneFilter);
      return { osc, ratio };
    });
    this.tyre = ctx.createBufferSource();
    this.tyre.buffer = tyreNoise(ctx);
    this.tyre.loop = true;
    this.tyreFilter = ctx.createBiquadFilter();
    this.tyreFilter.type = 'lowpass';
    this.tyreFilter.frequency.value = 160;
    this.tyreFilter.Q.value = 0.3;
    this.tyreGain = ctx.createGain();
    this.tyreGain.gain.value = 0;
    this.tyre.connect(this.tyreFilter).connect(this.tyreGain).connect(this.out);
    const t0 = ctx.currentTime;
    for (const { osc } of this.tones) osc.start(t0);
    this.tyre.start(t0);
  }

  /** Once a frame: the powertrain's params (`speed`, `torque`), or null to fade to silence. */
  set(p) {
    const t = this.ctx.currentTime;
    if (!p) { this.out.gain.setTargetAtTime(0, t, 0.15); return; }
    this.out.gain.setTargetAtTime(1, t, 0.08);
    const mix = driveMix(p.speed, p.torque);
    for (const { osc, ratio } of this.tones) osc.frequency.setTargetAtTime(mix.rootHz * ratio, t, 0.09);
    this.toneGain.gain.setTargetAtTime(mix.tone, t, 0.16);
    this.toneFilter.frequency.setTargetAtTime(mix.toneCutoff, t, 0.12);
    this.tyreGain.gain.setTargetAtTime(mix.tyre, t, 0.2);
    this.tyreFilter.frequency.setTargetAtTime(mix.tyreCutoff, t, 0.2);
  }

  dispose() {
    for (const { osc } of this.tones) { try { osc.stop(); } catch { /* Already stopped. */ } }
    try { this.tyre.stop(); } catch { /* Already stopped. */ }
    this.out.disconnect();
  }
}
