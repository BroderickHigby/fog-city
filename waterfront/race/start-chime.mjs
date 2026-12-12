// Short, springy bell notes climb G–B♭–D. The green light answers an octave up.
// Render on demand so the first tap doesn't wait for a sample fetch or decode.
const tones = { 3: 392, 2: 466.16, 1: 587.33, go: 784 };

export function startChime(cue, rate) {
  const go = cue === 'go';
  const samples = new Float32Array(Math.ceil((go ? .58 : .26) * rate));
  function bell(hz, delay, duration, level) {
    const start = Math.round(delay * rate);
    const length = Math.floor(duration * rate);
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      // A small upward scoop, rounded attack and a brighter, faster-decaying overtone.
      const angle = 2 * Math.PI * hz * (t - .0018 * (1 - Math.exp(-70 * t)));
      const env = Math.min(1, t / .005, (length - 1 - i) / (.018 * rate)) * Math.exp(-3.7 * t / duration);
      samples[start + i] += level * env * (Math.sin(angle) + .38 * Math.sin(angle / 2)
        + .33 * Math.exp(-21 * t) * Math.sin(2.01 * angle));
    }
  }
  bell(tones[cue], 0, go ? .43 : .26, .23);
  if (go) {
    bell(1174.66, .066, .31, .14);
    bell(1568, .132, .44, .105);
  }
  return samples;
}
