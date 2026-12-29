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
  // a long call over the sea: a horn that bends, with a howl on top
  'sea-roar': { s: 3.4, make() {
    const n = hiss(23), f1 = band(260, 90), f2 = band(700, 180), f3 = band(1500, 500);
    let p = 0, q = 0, j = 0;
    return (t) => {
      const bend = Math.sin(Math.min(1, t / 2.6) * Math.PI); j += (n() - j) * 0.01;
      const hz = 62 + 84 * bend + 60 * j; p += hz / RATE; q += (hz * 3.02) / RATE;
      const x = (2 * (p % 1) - 1) * 0.8 + Math.sin(TAU * q) * 0.35 * bend + n() * (0.16 + 0.3 * bend);
      return Math.tanh((f1(x) * 3 + f2(x) * (0.8 + 1.5 * bend) + f3(x) * bend) * 2.2 * (0.72 + 0.28 * Math.sin(TAU * 17 * t))) * swell(t, 0.25, 3.4, 1.4);
    };
  } },
  // cheeks filling with water: a gurgle that climbs
  'sea-gulp': { s: 1.05, make() {
    const n = hiss(31), f = band(420, 160);
    let p = 0;
    return (t) => { const bob = 0.5 + 0.5 * Math.sin(TAU * (7 + 9 * t) * t); p += (90 + 260 * t * bob) / RATE; return Math.tanh((Math.sin(TAU * p) * 0.9 * bob + f(n()) * 1.6 * bob) * 1.6) * swell(t, 0.06, 1.05, 0.2) * 0.85; };
  } },
  // tons of water coming down
  'sea-splash': { s: 1.9, make() {
    const n = hiss(41), f1 = band(500, 600), f2 = band(1900, 1600), f3 = band(110, 90);
    return (t) => { const x = n(); return Math.tanh((f1(x) * 2.2 * Math.exp(-t * 2.8) + f2(x) * 1.8 * Math.exp(-t * 2) * Math.min(1, t * 9) + f3(x) * 3 * Math.exp(-t * 5)) * 1.5) * swell(t, 0.012, 1.9, 0.6); };
  } },
  // Bigfoot in the woods: three deep, warm hoots, the last one a little higher and longer ("hoo, hoo, hoo-oo"). Low and
  // round on purpose: the long call that slid up to a high wail before scared people (Broderick, Dec 28 2026).
  'big-hoot': { s: 1.55, make() {
    const n = hiss(71), f1 = band(330, 140), f2 = band(700, 240);
    const HOOTS = [[0, 0.3, 98], [0.38, 0.3, 104], [0.76, 0.7, 112]];
    let p = 0;
    return (t) => {
      let open = 0, hz = 98;
      for (const [at, len, base] of HOOTS) { const u = (t - at) / len; if (u >= 0 && u < 1) { open = Math.sin(Math.PI * u) ** 1.4; hz = base * (1 + 0.1 * Math.sin(Math.PI * Math.min(1, u * 1.6)) - 0.06 * u); } }
      p += hz / RATE;
      const x = Math.sin(TAU * p) + 0.3 * Math.sin(TAU * 2 * p) + 0.08 * Math.sin(TAU * 3 * p) + n() * 0.03;
      return Math.tanh((x * 0.7 + f1(x) * 1.2 + f2(x) * 0.3) * 1.1) * open * 0.9;
    };
  } },
  // his hands on the back of the car
  'big-drum': { s: 0.42, make() { const n = hiss(73), f = band(700, 500); return (t) => { let x = 0; for (const at of [0, 0.2, 0.3]) { const u = t - at; if (u > 0) x += Math.sin(TAU * (128 * u - 60 * u * u)) * Math.exp(-u * 16) + f(n()) * 0.9 * Math.exp(-u * 60); } return Math.tanh(x * 1.5) * swell(t, 0.002, 0.42, 0.06); }; } },
  // a camera's shutter
  'camera-click': { s: 0.28, make() { const n = hiss(79), f = band(3600, 1800); return (t) => { let x = 0; for (const at of [0, 0.11]) { const u = t - at; if (u > 0) x += f(n()) * 3 * Math.exp(-u * 95); } return Math.tanh(x) * swell(t, 0.001, 0.28, 0.05); }; } },
  // the whale: two long notes that slide, with a groan under them
  'whale-song': { s: 3.6, make() { let p = 0, q = 0; const n = hiss(83), f = band(180, 60); return (t) => { const a = t < 1.9 ? t / 1.9 : (t - 1.9) / 1.7, first = t < 1.9; p += (first ? 190 + 150 * Math.sin(a * Math.PI) : 420 - 230 * a) / RATE; q += (first ? 62 : 74 - 16 * a) / RATE; const g = Math.sin(a * Math.PI) ** 0.6; return Math.tanh((Math.sin(TAU * p + 0.6 * Math.sin(TAU * 6 * t)) * 0.8 + Math.sin(TAU * 2 * p) * 0.22 + Math.sin(TAU * q) * 0.7 + f(n()) * 0.8) * g * 1.3) * swell(t, 0.1, 3.6, 0.5) * 0.85; }; } },
  // its breath
  'whale-blow': { s: 1.6, make() { const n = hiss(89), f1 = band(620, 700), f2 = band(2100, 1500); return (t) => { const x = n(); return Math.tanh((f1(x) * 2 + f2(x) * 1.3) * Math.exp(-t * 2.4) * 1.5) * swell(t, 0.05, 1.6, 0.6); }; } },
  // a round engine of a hundred years ago: seven cylinders, one of them late
  'plane-engine': { s: 1.25, make() { const n = hiss(97), f1 = band(130, 60), f2 = band(340, 120); let p = 0, beat = 0, e = 0; return (t) => { p += 58 / RATE; if (p >= 1) { p -= 1; beat++; e = beat % 7 === 3 ? 0.5 : 1; } const x = e * Math.exp(-p * 7) * (1 + 0.5 * n()); return Math.tanh((f1(x) * 4 + f2(x) * 2.6 + 0.25 * x) * 0.55) * swell(t, 0.09, 1.25, 0.12); }; } },
  // the same engine as it comes down over you
  'plane-dive': { s: 2.8, make() { const n = hiss(101), f1 = band(240, 120), f2 = band(700, 240); let p = 0; return (t) => { const by = 1 / (1 + Math.exp((t - 1.5) * 6)); p += (74 + 46 * by) / RATE; const q = p % 1, x = Math.exp(-q * 6) * (1 + 0.6 * n()); return Math.tanh((f1(x) * 3.4 + f2(x) * 2.6 + 0.3 * x) * 1.8) * Math.exp(-((t - 1.4) ** 2) / 0.8) * swell(t, 0.05, 2.8, 0.4); }; } },
  // a parcel caught: paper, and two bright notes
  'parcel-pop': { s: 0.7, make() { const n = hiss(103), f = band(2600, 1800); return (t) => Math.tanh(f(n()) * 2.4 * Math.exp(-t * 26) + (Math.sin(TAU * 880 * t) * Math.exp(-t * 9) + (t > 0.09 ? Math.sin(TAU * 1318 * t) * Math.exp(-(t - 0.09) * 7) : 0)) * 0.42) * swell(t, 0.002, 0.7, 0.2); } },
  // the foot gong of a cable car, struck twice
  'cable-bell': { s: 1.3, make: () => (t) => { let x = 0; for (const at of [0, 0.19]) { const u = t - at; if (u > 0) for (const [hz, g, d] of [[612, 0.5, 3.2], [1236, 0.36, 4.5], [1874, 0.22, 7], [2790, 0.16, 11]]) x += Math.sin(TAU * hz * u) * g * Math.exp(-u * d); } return Math.tanh(x * 1.1) * swell(t, 0.002, 1.3, 0.2); } },
  // steel on steel
  'cable-squeal': { s: 1.8, make() { const n = hiss(61), f1 = band(2350, 60), f2 = band(3140, 90), f3 = band(300, 260); return (t) => { const x = n(); return Math.tanh((f1(x) * 3.4 * (0.6 + 0.4 * Math.sin(TAU * 6.3 * t)) + f2(x) * 2 + f3(x) * 0.9) * 1.1) * swell(t, 0.12, 1.8, 0.7) * 0.6; }; } },
  // the saucer hanging there: three notes that beat against each other
  'ufo-hum': { s: 1.7, make: () => (t) => (Math.sin(TAU * 74 * t) * 0.5 + Math.sin(TAU * 111.7 * t + 1.5 * Math.sin(TAU * 5 * t)) * 0.35 + Math.sin(TAU * 223 * t) * 0.12 * (1 + Math.sin(TAU * 9 * t))) * swell(t, 0.15, 1.7, 0.15) * 0.8 },
  // its beam comes on: a warble that climbs
  'ufo-beam': { s: 1.5, make() { let p = 0, q = 0; return (t) => { p += (260 + 420 * t + 90 * Math.sin(TAU * 11 * t)) / RATE; q += (523 + 840 * t) / RATE; return Math.tanh(Math.sin(TAU * p) * 1.1 + Math.sin(TAU * q) * 0.35 * Math.sin(TAU * 15 * t)) * swell(t, 0.05, 1.5, 0.5) * 0.6; }; } },
  // gone: a whistle that falls away, with wind
  'ufo-zip': { s: 1.6, make() { const n = hiss(53), f = band(900, 700); let p = 0; return (t) => { p += (1900 * Math.exp(-t * 2.2) + 110) / RATE; return Math.tanh(Math.sin(TAU * p) * 0.8 + f(n()) * 1.5 * Math.exp(-t * 2)) * swell(t, 0.03, 1.6, 0.8) * 0.8; }; } },
});

/** The samples of one voice, all at once (tests). */
export function samplesOf(id, rate = RATE, voices = VOICES) {
  const v = voices[id], out = new Float32Array(Math.round(v.s * rate)), f = v.make();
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
