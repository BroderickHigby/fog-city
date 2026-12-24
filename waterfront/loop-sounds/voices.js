// The loops' cues, played: a score (score.mjs) becomes a handful of short-lived WebAudio nodes on the game's
// sound bus. One gain for the cue (its level), and for each part its oscillators (one for each note of a chord,
// two for a unison voice) or a noise source, an optional filter and an envelope. Every node stops by the cue's end and is disconnected
// when its sources have ended; nothing runs between cues. Works on any BaseAudioContext, so an
// OfflineAudioContext renders the very same cue for a check (the report's WAV files).
import { FLOOR, TAIL, pitchesOf } from './score.mjs';

/** How long a cut takes (s): a cue that starts over a ping fades the ping this fast, without a click. */
const CUT = 0.03;
const NOISE = Object.freeze([0]);

/** `context` an AudioContext or OfflineAudioContext, `output` the node the cues go into (the game's bus). */
export function createVoices(context, output) {
  let noise = null, live = 0, made = 0, nodes = 0;
  /** One second of white noise from a fixed seed (made once, on the first cue that needs it). */
  function noiseBuffer() {
    if (noise) return noise;
    const n = context.sampleRate;
    noise = context.createBuffer(1, n, context.sampleRate);
    const d = noise.getChannelData(0);
    let seed = 9;
    for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; d[i] = seed / 1073741823.5 - 1; }
    return noise;
  }
  /** A part's envelope on `param` from `t0` (the shape score.mjs envelopeAt describes). */
  function envelope(param, p, t0) {
    const top = t0 + p.attack, held = top + p.hold, low = held + p.release;
    param.setValueAtTime(0, t0);
    param.linearRampToValueAtTime(p.gain, top);
    if (p.hold > 0) param.setValueAtTime(p.gain, held);
    param.exponentialRampToValueAtTime(p.gain * FLOOR, low);
    param.linearRampToValueAtTime(0, low + TAIL);
  }

  /** Play `score` at `at` (s on the context's clock; now if earlier). Returns { end, cut(when) }. */
  function play(score, at = context.currentTime) {
    const t = Math.max(at, context.currentTime);
    const cue = context.createGain();
    cue.gain.value = score.level;
    cue.connect(output);
    const own = [cue];
    let sounding = 0;
    const ended = () => {
      if (--sounding > 0) return;
      for (const n of own) { try { n.disconnect(); } catch { /* gone already */ } }
      live--;
    };
    for (const p of score.parts) {
      const t0 = t + p.at, stop = t0 + p.attack + p.hold + p.release + TAIL;
      const env = context.createGain();
      env.gain.value = 0;
      envelope(env.gain, p, t0);
      env.connect(cue);
      own.push(env);
      let into = env;
      if (p.filter) {
        const f = context.createBiquadFilter();
        f.type = p.filter.type;
        f.Q.value = p.filter.q ?? 0.7;
        f.frequency.setValueAtTime(p.filter.hz, t0);
        if (p.filter.to) f.frequency.exponentialRampToValueAtTime(p.filter.to, t0 + p.attack + p.hold);
        f.connect(env);
        own.push(f);
        into = f;
      }
      const pitches = p.wave === 'noise' ? NOISE : pitchesOf(p), pair = p.wave !== 'noise' && p.unison ? 2 : 1;
      for (let k = 0; k < pitches.length * pair; k++) {
        let src;
        if (p.wave === 'noise') {
          src = context.createBufferSource();
          src.buffer = noiseBuffer();
          src.loop = true;
        } else {
          const f = pitches[Math.floor(k / pair)];
          src = context.createOscillator();
          src.type = p.wave;
          src.frequency.setValueAtTime(f, t0);
          if (p.glide) src.frequency.exponentialRampToValueAtTime(p.glide[0] * (f / pitches[0]), t0 + p.glide[1]);
          if (pair > 1) src.detune.value = (k % 2 ? 0.5 : -0.5) * p.unison;
        }
        src.connect(into);
        src.onended = ended;
        src.start(t0);
        src.stop(stop);
        sounding++;
        own.push(src);
      }
    }
    live++; made++; nodes += own.length;
    return {
      end: t + score.seconds,
      nodes: own.length,
      /** Fade the cue out from `when` (a cue that starts over a ping cuts the ping). */
      cut(when = context.currentTime) {
        const w = Math.max(when, context.currentTime);
        try {
          cue.gain.cancelScheduledValues(w);
          cue.gain.setValueAtTime(score.level, w);
          cue.gain.linearRampToValueAtTime(0, w + CUT);
        } catch { /* already ended */ }
      },
    };
  }

  return { play, info: () => ({ live, made, nodes }) };
}
