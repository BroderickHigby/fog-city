// A pretend AudioContext for the specs (Node has no WebAudio): it records every node made, every connection,
// start, stop and automation call, and refuses an exponential ramp to zero as the real one does.
// run(t) moves its clock and ends the sources whose stop time has come.

export function fakeAudio({ state = 'running', sampleRate = 48000 } = {}) {
  const made = [];
  const param = (value = 0) => ({
    value, calls: [],
    setValueAtTime(v, t) { this.calls.push(['set', v, t]); },
    linearRampToValueAtTime(v, t) { this.calls.push(['lin', v, t]); },
    exponentialRampToValueAtTime(v, t) { if (!(v > 0)) throw new RangeError('exponential ramp to ' + v); this.calls.push(['exp', v, t]); },
    setTargetAtTime(v, t, k) { this.calls.push(['target', v, t, k]); },
    cancelScheduledValues(t) { this.calls.push(['cancel', t]); },
  });
  function node(kind, extra = {}) {
    const n = { kind, to: [], disconnected: false, connect(x) { this.to.push(x); return x; }, disconnect() { this.disconnected = true; }, ...extra };
    made.push(n);
    return n;
  }
  const source = (kind, extra) => node(kind, { startAt: null, stopAt: null, ended: false, onended: null, start(t = 0) { this.startAt = t; }, stop(t = 0) { this.stopAt = t; }, ...extra });
  const ctx = {
    state, sampleRate, currentTime: 0, made,
    destination: node('destination'),
    createGain: () => node('gain', { gain: param(1) }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(350), Q: param(1) }),
    createOscillator: () => source('osc', { type: 'sine', frequency: param(440), detune: param(0) }),
    createBufferSource: () => source('buffer', { buffer: null, loop: false }),
    createBuffer: (channels, length, rate) => { const data = new Float32Array(length); return { length, sampleRate: rate, numberOfChannels: channels, getChannelData: () => data }; },
    /** Move the clock to `t`: every source stopped by then ends (its onended runs). */
    run(t) {
      ctx.currentTime = t;
      for (const n of made) if ((n.kind === 'osc' || n.kind === 'buffer') && n.stopAt !== null && n.stopAt <= t && !n.ended) { n.ended = true; n.onended?.(); }
    },
    of: (kind) => made.filter((n) => n.kind === kind),
  };
  return ctx;
}
