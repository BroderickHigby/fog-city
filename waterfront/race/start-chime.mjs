// Short, springy bell notes climb G–B♭–D. The green light answers an octave up.
// Render on demand so the first tap doesn't wait for a sample fetch or decode.
import cues from './start-cues.json' with { type: 'json' };

const tones = Object.fromEntries([...cues.countdown, cues.go].map(({ cue, pitchHz }) => [cue, pitchHz]));

export function startChime(cue, rate) {
  const move = cue === 'move'; // a race move that pays (moves.mjs): two quick quiet notes up
  const go = cue === cues.go.cue;
  const samples = new Float32Array(Math.ceil((go ? .58 : move ? .3 : .26) * rate));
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
  if (move) { bell(783.99, 0, .16, .09); bell(1174.66, .07, .22, .09); return samples; }
  bell(tones[cue], 0, go ? .43 : .26, .23);
  if (go) {
    bell(1174.66, .066, .31, .14);
    bell(1568, .132, .44, .105);
  }
  return samples;
}
