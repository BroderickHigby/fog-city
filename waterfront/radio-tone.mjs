// The Bay FM host heard over a car radio (owner, 2026-12-04: "it sounds too clear ... it needs to
// sound like it's coming over the radio"). The recordings stay clean studio takes; this chain
// colours them at playback: the narrow band of a dashboard speaker, a presence bump, the gentle
// squash of a broadcast compressor and a little tube-like saturation, with a breath of static
// under the voice while a line is on air. Web Audio only; RADIO_TONE holds every number.
export const RADIO_TONE = Object.freeze({
  /** The band a small dashboard speaker passes, Hz. */
  lowCutHz: 260,
  highCutHz: 3600,
  /** The nasal presence of a radio voice: a peak here, dB. */
  presenceHz: 1700,
  presenceDb: 4,
  /** Broadcast compression. */
  thresholdDb: -26,
  ratio: 6,
  /** Saturation drive (1 is clean). */
  drive: 2.2,
  /** Level made up after the band loss, so the host is as loud as before. */
  makeup: 0.8,
  /** Static under the voice while a line is on air (a gain; the voice peaks near 1). */
  staticLevel: 0.012,
});

/** The saturation curve: a soft tanh knee, normalised so full scale stays full scale. Pure. */
export function saturationCurve(drive = RADIO_TONE.drive, points = 1024) {
  const curve = new Float32Array(points), top = Math.tanh(drive);
  for (let i = 0; i < points; i++) curve[i] = Math.tanh(drive * ((i / (points - 1)) * 2 - 1)) / top;
  return curve;
}

/**
 * Builds the chain in front of `out` and returns { input, onAir(bool) }. A context without
 * filters (a test double, a very old browser) gets the plain path: input is `out`.
 */
export function createRadioTone(context, out, tone = RADIO_TONE) {
  if (typeof context.createBiquadFilter !== 'function' || typeof context.createDynamicsCompressor !== 'function')
    return { input: out, onAir() {}, plain: true };
  const filter = (type, hz, q, gain) => {
    const f = context.createBiquadFilter();
    f.type = type; f.frequency.value = hz; f.Q.value = q;
    if (gain !== undefined) f.gain.value = gain;
    return f;
  };
  // Two poles each side: a 24 dB an octave band, like a small speaker in a door.
  const low1 = filter('highpass', tone.lowCutHz, 0.7), low2 = filter('highpass', tone.lowCutHz, 0.7);
  const high1 = filter('lowpass', tone.highCutHz, 0.7), high2 = filter('lowpass', tone.highCutHz, 0.7);
  const presence = filter('peaking', tone.presenceHz, 1, tone.presenceDb);
  const squash = context.createDynamicsCompressor();
  squash.threshold.value = tone.thresholdDb; squash.ratio.value = tone.ratio;
  squash.knee.value = 10; squash.attack.value = 0.004; squash.release.value = 0.14;
  const makeup = context.createGain();
  makeup.gain.value = tone.makeup;
  let last = makeup;
  if (typeof context.createWaveShaper === 'function') {
    const shaper = context.createWaveShaper();
    shaper.curve = saturationCurve(tone.drive);
    shaper.oversample = '2x';
    presence.connect(shaper); shaper.connect(squash);
  } else presence.connect(squash);
  low1.connect(low2); low2.connect(high1); high1.connect(high2); high2.connect(presence);
  squash.connect(makeup); last.connect(out);
  // Static: looped noise in the same band, silent until a line is on air.
  const hiss = context.createGain();
  hiss.gain.value = 0;
  if (typeof context.createBuffer === 'function' && context.sampleRate) {
    const buffer = context.createBuffer(1, Math.round(context.sampleRate * 2), context.sampleRate), data = buffer.getChannelData(0);
    let seed = 0x51ed270b;
    for (let i = 0; i < data.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; data[i] = seed / 2147483648 - 1; }
    const noise = context.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const band = filter('bandpass', 2400, 0.6);
    noise.connect(band); band.connect(hiss); hiss.connect(out);
    noise.start();
  }
  return {
    input: low1,
    onAir(on) { hiss.gain.setTargetAtTime?.(on ? tone.staticLevel : 0, context.currentTime, on ? 0.05 : 0.25); },
    plain: false,
  };
}
