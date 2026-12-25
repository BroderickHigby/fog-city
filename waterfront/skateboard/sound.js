// The board's sounds, made in code: wheels on the street (louder and brighter with speed, silent in the air), the clack of
// a landing, the snap of a jump, a fall's thuds, a soft chime for points. Nothing runs between runs.

/** What the wheels sound like at `speed` (m/s): { gain, hz }. Pure. */
export function rollMix(speed, grounded) {
  const v = Math.max(0, Math.min(1, speed / 22));
  return { gain: grounded ? 0.34 * v ** 1.15 : 0, hz: 260 + 1500 * v, wind: 0.16 * v ** 2.2, windHz: 320 + 620 * v };
}

/** `audio()`: the game's street audio ({ context, output, audible() }) or null. */
export function createBoardSound(audio) {
  const a = audio?.();
  if (!a?.context || !a.output) return { frame() {}, hit() {}, chime() {}, dispose() {} };
  const { context } = a, out = context.createGain(), now = () => context.currentTime;
  out.gain.value = 0.9;
  out.connect(a.output);
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate), data = buffer.getChannelData(0);
  let seed = 0x2545f491;
  for (let i = 0; i < data.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; data[i] = seed / 2147483648 - 1; }
  const voice = (type, q) => {
    const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain();
    source.buffer = buffer; source.loop = true; filter.type = type; filter.Q.value = q; gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(out); source.start();
    return { source, filter, gain };
  };
  const wheels = voice('bandpass', 0.8), wind = voice('lowpass', 0.4);
  const audible = () => a.audible?.() !== false && context.state === 'running';
  /** A short burst of filtered noise. */
  function burst(hz, level, seconds, q = 1.4) {
    if (!audible()) return;
    const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain(), t = now();
    source.buffer = buffer; filter.type = 'bandpass'; filter.frequency.value = hz; filter.Q.value = q;
    gain.gain.setValueAtTime(level, t); gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    source.connect(filter).connect(gain).connect(out);
    source.start(t, (t * 7.3) % 1.5, seconds + 0.02);
  }
  function tone(hz, level, seconds, after = 0) {
    if (!audible()) return;
    const o = context.createOscillator(), gain = context.createGain(), t = now() + after;
    o.type = 'triangle'; o.frequency.value = hz;
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + 0.008); gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    o.connect(gain).connect(out); o.start(t); o.stop(t + seconds + 0.02);
  }
  return {
    frame(speed, grounded, on = true) {
      const m = rollMix(speed, grounded), t = now(), live = on && audible();
      wheels.gain.gain.setTargetAtTime(live ? m.gain : 0, t, grounded ? 0.05 : 0.015);
      wheels.filter.frequency.setTargetAtTime(m.hz, t, 0.08);
      wind.gain.gain.setTargetAtTime(live ? m.wind : 0, t, 0.15);
      wind.filter.frequency.setTargetAtTime(m.windHz, t, 0.15);
    },
    /** kind: 'hop' | 'land' | 'thud' | 'scrape'; `how` 0 to 1. */
    hit(kind, how = 0.5) {
      if (kind === 'hop') burst(1900, 0.5, 0.07);
      else if (kind === 'land') { burst(1300, 0.35 + 0.5 * how, 0.08); burst(210, 0.5 + 0.7 * how, 0.16, 0.9); }
      else if (kind === 'thud') burst(130, 0.6 + 0.8 * how, 0.2, 0.8);
      else burst(2600, 0.3, 0.12);
    },
    chime(step = 0) { const hz = 523 * 2 ** ([0, 4, 7, 12, 16, 19][Math.min(5, step)] / 12); tone(hz, 0.13, 0.22); tone(hz * 1.5, 0.08, 0.28, 0.05); },
    dispose() { for (const v of [wheels, wind]) { try { v.source.stop(); } catch { /* never started */ } } out.disconnect(); },
  };
}
