import { createTracerSound } from './tracer-sound.mjs';
// The fight's sounds: the ray gun, what it hits and what blows up are recordings (tracer-sound.mjs); all else is made as it is needed: the other guns, the robots' own, metal struck,
// explosions, the change. s: { ctx (AudioContext), bus (the game's output node), audible() }.
export function createUprisingSound({ ctx, bus, audible = () => true }) {
  const out = bus ?? ctx.destination, len = Math.floor(ctx.sampleRate * 1.2), noise = ctx.createBuffer(1, len, ctx.sampleRate), d = noise.getChannelData(0);
  let seed = 23, voices = 0, boomed = -9;
  for (let i = 0; i < len; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; d[i] = seed / 2147483648 - 1; }
  const ok = () => ctx.state === 'running' && audible() && voices < 34;
  const env = (g, t, gain, attack, release) => { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + attack + release); };
  const count = (node) => { voices++; node.onended = () => { voices--; }; };
  // (four places to the left and right: the nodes are made once)
  const sides = new Map();
  function side(pan) { const k = Math.round(pan * 4) / 4; if (!k || !ctx.createStereoPanner) return out; let n = sides.get(k); if (!n) { n = ctx.createStereoPanner(); n.pan.value = k; n.connect(out); sides.set(k, n); } return n; }
  function burst({ gain, from, to, q = .8, attack = .002, release, type = 'lowpass', rate = 1, at = 0, pan = 0 }) {
    const t = ctx.currentTime + at, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = noise; src.playbackRate.value = rate; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + attack + release);
    env(g, t, gain, attack, release); src.connect(f).connect(g).connect(side(pan)); count(src); src.start(t, Math.random() * .3); src.stop(t + attack + release + .05);
  }
  function tone({ gain, from, to, type = 'sine', attack = .002, release, at = 0, pan = 0 }) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + attack + release);
    env(g, t, gain, attack, release); o.connect(g).connect(side(pan)); count(o); o.start(t); o.stop(t + attack + release + .05);
  }
  const near = (m) => Math.max(0, 1 - m / 60) ** 2;
  const ray = createTracerSound(ctx, out, audible);
  return {
    ray,
    fire(id, kind = null) {
      if (id === 'ray' && ray.fire(kind)) return; // (what follows is heard only until the recordings are there)
      if (!ok()) return;
      // (a round of light: an electric crack on top, a heavy thump under it, a short scream as it goes)
      if (kind === 'heavy') { burst({ gain: .8, from: 7000, to: 120, release: .5 }); tone({ gain: .85, from: 150, to: 24, attack: .004, release: .6 }); tone({ gain: .2, from: 2600, to: 110, type: 'sawtooth', release: .34 }); burst({ gain: .25, from: 6000, to: 900, q: 2, type: 'bandpass', attack: .04, release: .5 }); }
      else if (kind === 'spread') { for (let i = 0; i < 3; i++) tone({ gain: .10, from: 2300 - i * 420, to: 160, type: 'sawtooth', release: .11 + i * .03, at: i * .012 }); burst({ gain: .6, from: 6000, to: 160, release: .24 }); tone({ gain: .5, from: 170, to: 36, release: .22 }); }
      else if (id === 'ray') { const k = .94 + Math.random() * .12; burst({ gain: .40, from: 3400 * k, to: 240, release: .15, rate: .8 }); tone({ gain: .30, from: 260 * k, to: 52, release: .12 }); tone({ gain: .07, from: 1700 * k, to: 190, type: 'sawtooth', release: .08 }); burst({ gain: .10, from: 5200, to: 1400, q: 1.4, type: 'bandpass', attack: .02, release: .12 }); }
      else if (id === 'pistol') { burst({ gain: .42, from: 5200, to: 380, release: .13 }); tone({ gain: .34, from: 210, to: 48, release: .11 }); }
      else if (id === 'shotgun') { burst({ gain: .8, from: 3600, to: 110, release: .36 }); tone({ gain: .55, from: 130, to: 32, release: .26 }); burst({ gain: .12, from: 1800, to: 2600, q: 4, type: 'bandpass', release: .06, at: .32 }); burst({ gain: .14, from: 2600, to: 1500, q: 4, type: 'bandpass', release: .07, at: .43 }); }
    },
    /** A heavy shot gathers: the hum climbs. */
    gather(seconds) { if (ok()) { tone({ gain: .16, from: 90, to: 880, type: 'sawtooth', attack: seconds * .92, release: seconds * .1 }); tone({ gain: .10, from: 180, to: 2200, type: 'triangle', attack: seconds * .92, release: seconds * .1 }); } },
    /** Another kind of shot: two clicks, higher for each. */
    kind(n) { if (ok()) { burst({ gain: .22, from: 2400, to: 1700, q: 6, type: 'bandpass', release: .04 }); tone({ gain: .10, from: 420 + n * 210, to: 430 + n * 210, type: 'triangle', release: .09, at: .05 }); } },
    draw() { if (ok()) { burst({ gain: .16, from: 2200, to: 3400, q: 5, type: 'bandpass', release: .05 }); burst({ gain: .2, from: 3000, to: 1500, q: 5, type: 'bandpass', release: .07, at: .11 }); } },
    /** The change of the energy cell: out, a hiss, in, and the hum comes up. */
    reload(seconds) { if (!ok()) return; burst({ gain: .3, from: 1700, to: 900, q: 6, type: 'bandpass', release: .06, at: seconds * .14 }); burst({ gain: .10, from: 6000, to: 3000, q: 1, type: 'bandpass', attack: .03, release: .3, at: seconds * .2 });
      burst({ gain: .4, from: 1200, to: 2300, q: 6, type: 'bandpass', release: .07, at: seconds * .84 }); tone({ gain: .12, from: 160, to: 1250, type: 'sawtooth', attack: seconds * .1, release: seconds * .1, at: seconds * .82 }); },
    /** A robot's gun, from its side (from-side.mjs). */
    zap(m, pan = 0) { const l = near(m); if (l > .02 && ok()) { const k = .9 + Math.random() * .2; tone({ gain: .20 * l, from: 760 * k, to: 95, type: 'square', release: .17, pan }); tone({ gain: .16 * l, from: 1500 * k, to: 240, type: 'sawtooth', release: .12, pan }); } },
    /** The whine before it shoots: the warning. */
    charge(m, seconds, pan = 0) { const l = near(m); if (l > .04 && ok()) tone({ gain: .10 * l, from: 240, to: 1500, type: 'triangle', attack: seconds * .9, release: seconds * .12, pan }); },
    /** One that blows up: the crack, the thump in the chest, the roar, then the metal that comes down. */
    boom(m, pan = 0, size = 1) {
      // (under the recording: a blow that is felt more than heard, the deeper the larger, and a long roll after it)
      const under = Math.max(0, 1 - m / 120) ** 1.4 * Math.min(1.25, size);
      if (under > .02 && ok()) { tone({ gain: .95 * under, from: 82 / size, to: 21, attack: .006, release: .9 * size }); burst({ gain: .5 * under, from: 420, to: 45, attack: .03, release: 1.7 * size, rate: .5, at: .05 }); }
      if (ray.explosion(m, pan)) return;
      const l = Math.max(0, 1 - m / 110) ** 1.6; if (l < .01 || !ok()) return;
      const close = ctx.currentTime - boomed < .07 ? .45 : 1; boomed = ctx.currentTime; // (a chain: not all at full strength at one moment)
      burst({ gain: .85 * l * close, from: 9000, to: 900, release: .07 }); tone({ gain: 1 * l * close, from: 105, to: 26, attack: .004, release: .75 }); burst({ gain: .85 * l * close, from: 1500, to: 70, attack: .012, release: 1.05, rate: .7 });
      if (m < 45 && close === 1) for (let i = 0; i < 5; i++) { const f = 700 + Math.random() * 1900; tone({ gain: .055 * l, from: f, to: f * .96, type: 'triangle', release: .16, at: .45 + Math.random() * .9 }); }
    },
    clank(m, pan = 0, ignite = false) { if (ray.impact(m, pan, ignite)) return; const l = near(m); if (l > .02 && ok()) { const f = 900 + Math.random() * 900; tone({ gain: .1 * l, from: f, to: f * .97, type: 'triangle', release: .16 }); tone({ gain: .06 * l, from: f * 2.76, to: f * 2.7, release: .1 }); burst({ gain: .12 * l, from: 5000, to: 2500, type: 'highpass', release: .05 }); } },
    /** One part blows off: a sharp crack, and the metal rings away. */
    part(m, pan = 0) { const l = near(m); if (l > .02 && ok()) { burst({ gain: .5 * l, from: 7000, to: 500, release: .09, pan }); tone({ gain: .34 * l, from: 210, to: 60, attack: .003, release: .2, pan }); for (let i = 0; i < 2; i++) { const f = 800 + Math.random() * 1500; tone({ gain: .07 * l, from: f, to: f * .95, type: 'triangle', release: .2, at: .05 + Math.random() * .25, pan }); } } },
    crash(m, pan = 0) { const l = near(m); if (l > .01 && ok()) { burst({ gain: .5 * l, from: 2600, to: 160, release: .4, pan }); for (let i = 0; i < 5; i++) { const f = 420 + Math.random() * 1700; tone({ gain: .09 * l, from: f, to: f * .95, type: 'triangle', release: .22 + Math.random() * .2, at: i * .06 + Math.random() * .05, pan }); } } },
/** Someone changes, `m` away: something hums and tears under the skin, servos catch one after another, and it locks with a clack. */
    change(m, seconds = 1.4, pan = 0) {
      const l = Math.max(0, 1 - m / 45) ** 1.5; if (l < .04 || !ok()) return;
      const f = 95 + Math.random() * 50, end = seconds * .74;
      tone({ gain: .16 * l, from: f, to: f * 3.1, type: 'sawtooth', attack: end * .95, release: .12, pan }); tone({ gain: .11 * l, from: f * 1.42, to: f * 5.3, type: 'square', attack: end * .95, release: .1, pan });
      for (let i = 0; i < 7; i++) { const at = end * (.1 + .8 * (i + Math.random() * .7) / 7); burst({ gain: .2 * l, from: 3400 + 400 * i, to: 1500, q: 7, type: 'bandpass', release: .035, at, pan }); if (i % 2) tone({ gain: .10 * l, from: 420 + 150 * i, to: 880 + 210 * i, type: 'triangle', attack: .05, release: .1, at, pan }); }
      for (let i = 0; i < 4; i++) burst({ gain: .12 * l, from: 7000, to: 5200, q: 1, type: 'highpass', release: .05 + Math.random() * .06, at: end * (.25 + .7 * Math.random()), pan });
      burst({ gain: .5 * l, from: 2600, to: 500, release: .09, at: end, pan }); tone({ gain: .4 * l, from: 190, to: 62, release: .16, at: end, pan }); tone({ gain: .12 * l, from: 1240, to: 1190, type: 'triangle', release: .35, at: end + .01, pan });
    },
    /** A metal foot on the street: louder as it comes. */
    step(m, pan = 0) { const l = Math.max(0, 1 - m / 32) ** 2; if (l < .03 || !ok()) return; const k = .85 + Math.random() * .3; tone({ gain: .26 * l, from: 118 * k, to: 46, attack: .002, release: .07, pan }); burst({ gain: .17 * l, from: 2300 * k, to: 700, q: 2.5, type: 'bandpass', release: .035, pan }); tone({ gain: .045 * l, from: 1500 * k, to: 1430 * k, type: 'triangle', release: .06, pan }); },
    /** It gets dark: a slow tune of five hollow notes that go down, each with one beside it that is a little off, over a wind that rises. */
    omen() {
      if (!ok()) return;
      burst({ gain: .16, from: 260, to: 900, q: 3, type: 'bandpass', attack: 3.4, release: 2, rate: .6 }); tone({ gain: .20, from: 49, to: 41, attack: 2.4, release: 3.2 });
      [[440, 0], [415, .62], [349, 1.24], [330, 2.1], [233, 2.96]].forEach(([f, at], i) => { const long = i === 4 ? 2.4 : .9; tone({ gain: .20, from: f, to: f * .985, type: 'triangle', attack: .03, release: long, at }); tone({ gain: .10, from: f * 1.012, to: f * .97, attack: .09, release: long, at }); tone({ gain: .06, from: f * 2.83, to: f * 2.8, attack: .01, release: .4, at }); });
    },
    /** A wave begins: two low horns, one over the other. */
    wave() { if (ok()) for (const [f, at] of [[92, 0], [69, .42]]) { tone({ gain: .26, from: f, to: f * .97, type: 'sawtooth', attack: .05, release: .75, at }); tone({ gain: .18, from: f * 1.5, to: f * 1.45, type: 'square', attack: .05, release: .6, at }); } },
    /** An attack is coming: three low notes that sink, a heart that beats faster and faster, and a cry of metal that swells until they come. */
    warn(seconds) {
      if (!ok()) return;
      for (let i = 0; i < 3; i++) for (const [k, g] of [[1, .24], [1.414, .10], [2.01, .07]]) tone({ gain: g, from: [147, 139, 104][i] * k, to: [146, 137, 98][i] * k, type: k === 1 ? 'triangle' : 'sawtooth', attack: .04, release: i === 2 ? 1.1 : .42, at: i * .46 });
      for (let k = 0, t = .2; t < seconds - .1; k++) { tone({ gain: .5, from: 78, to: 34, release: .16, at: t }); tone({ gain: .34, from: 66, to: 32, release: .14, at: t + .15 }); t += Math.max(.3, .95 - k * .14); }
      tone({ gain: .13, from: 170, to: 1250, type: 'sawtooth', attack: seconds * .97, release: .1 }); tone({ gain: .10, from: 178, to: 1330, type: 'sawtooth', attack: seconds * .97, release: .1 });
      burst({ gain: .3, from: 500, to: 5200, q: 2, type: 'bandpass', attack: seconds * .97, release: .1 });
    },
    /** They come. */
    attack() { if (ok()) { burst({ gain: .7, from: 5200, to: 90, release: .7 }); tone({ gain: .7, from: 120, to: 28, attack: .004, release: .8 }); for (const f of [311, 329, 466]) tone({ gain: .13, from: f * 2, to: f, type: 'sawtooth', attack: .01, release: .6 }); } },
    /** He goes down: a body on the street. */
    fall() { if (ok()) { burst({ gain: .3, from: 1400, to: 300, release: .3 }); for (const [at, g] of [[.55, .6], [.72, .35]]) { tone({ gain: g, from: 105, to: 36, release: .2, at }); burst({ gain: g * .6, from: 700, to: 120, release: .14, at }); } } },
    /** The last robot of a wave is beaten. */
    held() { if (ok()) [523, 659, 784].forEach((f, i) => tone({ gain: .12, from: f, to: f, type: 'triangle', release: .3, at: .5 + i * .1 })); },
    /** A battery pack: the charge runs up. */
    pack() { if (ok()) { tone({ gain: .2, from: 220, to: 1760, type: 'sawtooth', attack: .02, release: .3 }); [880, 1320, 1760].forEach((f, i) => tone({ gain: .13, from: f, to: f * 1.01, type: 'triangle', release: .22, at: .06 + i * .07 })); } },
    /** An empty gun: a dry click. */
    dry() { if (ok()) burst({ gain: .2, from: 2600, to: 1800, q: 7, type: 'bandpass', release: .04 }); },
    struck(pan = 0) { if (ok()) { burst({ gain: .5, from: 900, to: 90, release: .2, pan }); tone({ gain: .3, from: 120, to: 45, release: .18, pan }); } },
    over() { if (ok()) { tone({ gain: .24, from: 320, to: 38, type: 'sawtooth', attack: .02, release: 1.3 }); } },
  };
}
