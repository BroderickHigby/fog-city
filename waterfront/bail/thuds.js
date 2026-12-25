// The thuds of a body that tumbles down a street, made in code: a short burst of low noise. Nothing runs between two thuds.

/** `audio()`: the game's street audio ({ context, output, audible() }) or null. */
export function createThuds(audio) {
  const a = audio?.();
  if (!a?.context || !a.output) return { hit() {}, dispose() {} };
  const { context } = a, out = context.createGain();
  out.gain.value = 0.9;
  out.connect(a.output);
  const buffer = context.createBuffer(1, context.sampleRate / 2, context.sampleRate), data = buffer.getChannelData(0);
  let seed = 0x2545f491;
  for (let i = 0; i < data.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; data[i] = seed / 2147483648 - 1; }
  return {
    /** how hard: 0 to 1. */
    hit(how = 0.5) {
      if (a.audible?.() === false || context.state !== 'running') return;
      const source = context.createBufferSource(), filter = context.createBiquadFilter(), gain = context.createGain(), t = context.currentTime;
      source.buffer = buffer; filter.type = 'bandpass'; filter.frequency.value = 130; filter.Q.value = 0.8;
      gain.gain.setValueAtTime(0.6 + 0.8 * how, t); gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      source.connect(filter).connect(gain).connect(out);
      source.start(t, (t * 7.3) % 0.25, 0.22);
    },
    dispose() { out.disconnect(); },
  };
}
