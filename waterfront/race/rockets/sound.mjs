// Rocket sounds, made on the fly (no files to download): a launch whoosh, a deep boom with a crackle and a thump,
// a wreck's follow-up crack, and a confetti pop. s: { ctx (AudioContext), bus (the game's output node), audible() }.
export function createRocketSound({ ctx, bus, audible = () => true }) {
  const out = bus ?? ctx.destination;
  const len = Math.floor(ctx.sampleRate * 1.6);
  const noise = ctx.createBuffer(1, len, ctx.sampleRate), d = noise.getChannelData(0);
  let seed = 11;
  for (let i = 0; i < len; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; d[i] = seed / 2147483648 - 1; }
  const ok = () => ctx.state === 'running' && (typeof audible === 'function' ? audible() : audible !== false), sounding = new Set();
  function burst({ gain, from, to, q = .8, attack = .005, hold = 0, release, type = 'lowpass', rate = 1 }) {
    const t = ctx.currentTime, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise; src.playbackRate.value = rate;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + attack + hold + release);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.setValueAtTime(gain, t + attack + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * .3);
    src.stop(t + attack + hold + release + .05); sounding.add(src); src.onended = () => sounding.delete(src);
  }
  /** A deep thump under a boom: a sine dropping from `from` Hz, felt more than heard (issue 713, "more fun"). */
  function thump(gain, from = 90) {
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(32, t + .45);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(.0002, gain), t + .01); g.gain.exponentialRampToValueAtTime(0.0001, t + .6);
    o.connect(g).connect(out); o.start(t); o.stop(t + .65); sounding.add(o); o.onended = () => sounding.delete(o);
  }
  return {
    launch(level = 1) { if (ok()) burst({ gain: .32 * level, from: 900, to: 4200, q: 1.4, attack: .01, hold: .05, release: .55, type: 'bandpass' }); },
    boom(level = 1) {
      if (!ok()) return;
      burst({ gain: .9 * level, from: 1400, to: 60, q: .7, attack: .004, hold: .04, release: 1.3 });
      burst({ gain: .25 * level, from: 5000, to: 1200, q: .5, attack: .002, release: .35, type: 'highpass', rate: 1.6 });
      thump(.8 * level);
    },
    /** A follow-up pop on a wreck: a short crack with a small thump (issue 713). */
    crack(level = 1) {
      if (!ok()) return;
      burst({ gain: .45 * level, from: 2600, to: 200, q: .9, attack: .002, hold: .01, release: .35 });
      thump(.3 * level, 70);
    },
    pop() { if (ok()) burst({ gain: .22, from: 3000, to: 800, q: 2, attack: .002, release: .18, type: 'bandpass' }); },
    /** Nothing of it sounds any more. (A sound engine that is paused plays the rest of a boom when it goes on.) */
    stop() { for (const src of sounding) src.stop(); sounding.clear(); },
  };
}
