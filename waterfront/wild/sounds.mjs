// The voices of the wild surprises, made from nothing but sums (no recording): each is computed once, when its animal
// is near, a slice at a time, and played on the game's own sound (the mute key silences it too).
const TAU = Math.PI * 2;
const RATE = 22050;

/** Noise in [-1, 1] that repeats for the same seed. */
function hiss(seed) { let r = seed >>> 0 || 1; return () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 2147483648 - 1; }; }
/** A two-pole band filter at hz with the width bw: a throat. */
function band(hz, bw) {
  const w = Math.exp((-Math.PI * bw) / RATE), a = 2 * w * Math.cos((TAU * hz) / RATE), b = -w * w, g = (1 - w) * 1.6;
  let y1 = 0, y2 = 0;
  return (x) => { const y = g * x + a * y1 + b * y2; y2 = y1; y1 = y; return y; };
}
const swell = (t, up, end, down) => Math.min(1, t / up) * Math.min(1, Math.max(0, (end - t) / down));

/** Each voice: its length (s) and its samples, one after the other. */
export const VOICES = Object.freeze({
  // a deep growl that opens up into a roar and falls off
  'trex-roar': { s: 2.7, make() {
    const n = hiss(11), f1 = band(190, 90), f2 = band(520, 160), f3 = band(1250, 420), f4 = band(75, 40);
    let p = 0, q = 0, j = 0;
    return (t) => {
      const open = swell(t, 0.35, 2.7, 1.3), rise = Math.exp(-((t - 0.75) ** 2) / 0.35);
      j += (n() - j) * 0.02;
      const hz = 46 + 58 * rise + 70 * j; p += hz / RATE; q += (hz * 0.503) / RATE;
      // (a rough edge at about 27 Hz is what makes a big animal's voice a roar)
      const rough = 0.62 + 0.38 * Math.sin(TAU * 27 * t + 9 * j), saw = 2 * (p % 1) - 1, sub = 2 * (q % 1) - 1, air = n();
      const x = (saw * 0.7 + sub * 0.6 + air * (0.25 + 0.55 * rise)) * rough;
      return Math.tanh((f1(x) * 2.6 + f2(x) * (1 + 1.6 * rise) + f3(x) * 1.1 * rise + f4(x) * 2.4) * 2.4) * open;
    };
  } },
  'trex-growl': { s: 1.1, make() {
    const n = hiss(5), f1 = band(130, 70), f2 = band(340, 120);
    let p = 0;
    return (t) => { p += (38 + 9 * t) / RATE; const x = (2 * (p % 1) - 1 + n() * 0.35) * (0.5 + 0.5 * Math.sin(TAU * 21 * t)); return Math.tanh((f1(x) * 3 + f2(x) * 1.2) * 2.2) * swell(t, 0.12, 1.1, 0.35) * 0.9; };
  } },
  'trex-snap': { s: 0.28, make() {
    const n = hiss(3), f1 = band(900, 700), f2 = band(210, 120);
    return (t) => { const k = Math.exp(-t * 46), x = n(); return Math.tanh((f1(x) * 3.4 * k + f2(x) * 4 * Math.exp(-t * 20)) * 1.8); };
  } },
  // a foot of eight tons: a dull drop with earth in it
  'trex-step': { s: 0.7, make() {
    const n = hiss(9), f = band(120, 110);
    let p = 0;
    return (t) => { p += (34 + 62 * Math.exp(-t * 26)) / RATE; return Math.tanh(Math.sin(TAU * p) * 1.7 * Math.exp(-t * 7.5) + f(n()) * 2.2 * Math.exp(-t * 15)) * Math.min(1, t * 300); };
  } },
});

/** The samples of one voice, all at once (tests). */
export function samplesOf(id, rate = RATE) {
  const v = VOICES[id], out = new Float32Array(Math.round(v.s * rate)), f = v.make();
  for (let i = 0; i < out.length; i++) out[i] = f(i / rate);
  return out;
}

/** sound(): { context, output, audible() } or null while the game has no sound yet. */
export function createWildSound(sound, voices = VOICES) {
  const ready = new Map(), work = [];
  const SLICE = 4096;
  /** Makes the voices of an animal ready, a slice a frame (about 1 ms each). */
  function want(...ids) { for (const id of ids) if (!ready.has(id) && voices[id]) { ready.set(id, null); work.push({ id, at: 0, f: voices[id].make(), data: new Float32Array(Math.round(voices[id].s * RATE)) }); } }
  function step() {
    const w = work[0];
    if (!w) return;
    const end = Math.min(w.data.length, w.at + SLICE);
    for (; w.at < end; w.at++) w.data[w.at] = w.f(w.at / RATE);
    if (w.at >= w.data.length) { ready.set(w.id, { data: w.data, buffer: null }); work.shift(); }
  }
  /** Plays one at (x, z) heard from ear { x, z, heading }: softer and duller far away, on its side of the head. */
  function play(id, { gain = 1, rate = 1, x = null, z = null, ear = null, near = 14, far = 260 } = {}) {
    const s = sound?.(), v = ready.get(id);
    if (!v || !s?.context || s.context.state !== 'running' || (s.audible && !s.audible())) return false;
    const c = s.context;
    if (!v.buffer) { v.buffer = c.createBuffer(1, v.data.length, RATE); v.buffer.copyToChannel(v.data, 0); }
    let level = gain, pan = 0, cut = 9000;
    if (ear && x !== null) {
      const d = Math.hypot(x - ear.x, z - ear.z);
      if (d > far) return false;
      level *= near / Math.max(near, d); cut = 9000 / (1 + d / 60);
      pan = Math.max(-0.8, Math.min(0.8, Math.sin(Math.atan2(x - ear.x, -(z - ear.z)) - (ear.heading ?? 0)) * Math.min(1, d / 12)));
    }
    const src = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), f = c.createBiquadFilter();
    src.buffer = v.buffer; src.playbackRate.value = rate; g.gain.value = level; p.pan.value = pan; f.type = 'lowpass'; f.frequency.value = cut;
    src.connect(f).connect(g).connect(p).connect(s.output);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); p.disconnect(); };
    src.start();
    return true;
  }
  return { want, step, play, info: () => ({ ready: [...ready].filter(([, v]) => v).map(([k]) => k), waiting: work.length }) };
}
