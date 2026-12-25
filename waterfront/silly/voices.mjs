// The silly things' sounds, made from sums (waterfront/wild/sounds.mjs plays them): clay, squeaks, balloons, a burner.
const TAU = Math.PI * 2, RATE = 22050;
function hiss(seed) { let r = seed >>> 0 || 1; return () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 2147483648 - 1; }; }
function band(hz, bw) { const w = Math.exp((-Math.PI * bw) / RATE), a = 2 * w * Math.cos((TAU * hz) / RATE), b = -w * w, g = (1 - w) * 1.6; let y1 = 0, y2 = 0; return (x) => { const y = g * x + a * y1 + b * y2; y2 = y1; y1 = y; return y; }; }
const swell = (t, up, end, down) => Math.min(1, t / up) * Math.min(1, Math.max(0, (end - t) / down));
/** A small voice: the throat of somebody a foot tall. notes: [[from s, Hz, Hz at its end, s]]. */
const chatter = (s, notes, buzz = 0.5) => ({ s, make() {
  const f1 = band(1150, 260), f2 = band(2500, 420), f3 = band(620, 160); let p = 0;
  return (t) => { let hz = 0, g = 0; for (const [at, a, b, l] of notes) if (t >= at && t < at + l) { const u = (t - at) / l; hz = a + (b - a) * u; g = Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 0.5; } if (hz) p += (hz * (1 + 0.03 * Math.sin(TAU * 31 * t))) / RATE; const x = ((2 * (p % 1) - 1) * buzz + Math.sin(TAU * p) * 0.6) * g; return Math.tanh((f1(x) * 2.6 + f2(x) * 1.7 + f3(x) * 1.6) * 1.7) * swell(t, 0.004, s, 0.03) * 0.8; };
} });

export const VOICES = Object.freeze({
  // hollow clay on a bumper: a flowerpot with a spring in it
  bonk: { s: 0.5, make() { const n = hiss(7), f = band(900, 900); let p = 0; return (t) => { p += (250 + 420 * Math.exp(-t * 30) + 60 * Math.sin(TAU * 13 * t)) / RATE; return Math.tanh((Math.sin(TAU * p) * 0.9 * Math.exp(-t * 10) + Math.sin(TAU * 1310 * t) * 0.35 * Math.exp(-t * 17) + f(n()) * 1.6 * Math.exp(-t * 70)) * 1.6) * swell(t, 0.001, 0.5, 0.1); }; } },
  clink: { s: 0.32, make: () => (t) => Math.tanh((Math.sin(TAU * 1720 * t) * Math.exp(-t * 24) + Math.sin(TAU * 2890 * t) * 0.5 * Math.exp(-t * 34) + Math.sin(TAU * 690 * t) * 0.6 * Math.exp(-t * 30)) * 0.9) * swell(t, 0.001, 0.32, 0.08) },
  eek: chatter(0.42, [[0, 520, 980, 0.13], [0.15, 900, 620, 0.24]]),
  grumble: chatter(0.95, [[0, 240, 210, 0.12], [0.16, 280, 200, 0.14], [0.34, 330, 230, 0.12], [0.5, 210, 260, 0.1], [0.64, 360, 180, 0.28]], 0.8),
  alarm: chatter(0.5, [[0, 430, 470, 0.11], [0.13, 430, 470, 0.11], [0.27, 640, 720, 0.2]]),
  crash: { s: 1.0, make: () => (t) => { let x = 0; for (let i = 0; i < 7; i++) { const u = t - i * 0.083 - 0.02 * ((i * 7) % 3); if (u > 0) x += (Math.sin(TAU * (900 + 260 * ((i * 5) % 7)) * u) * 0.7 + Math.sin(TAU * (380 + 40 * i) * u) * 0.6) * Math.exp(-u * 26); } return Math.tanh(x * 0.9) * swell(t, 0.001, 1.0, 0.2); } },
  pop: { s: 0.16, make() { const n = hiss(13), f1 = band(1500, 1500), f2 = band(420, 300); return (t) => { const x = n(); return Math.tanh((f1(x) * 3.2 * Math.exp(-t * 70) + f2(x) * 3 * Math.exp(-t * 42)) * 2.2) * swell(t, 0.0004, 0.16, 0.05); }; } },
  whee: { s: 1.5, make() { let p = 0; const f = band(1500, 500); return (t) => { p += (420 + 620 * (1 - Math.exp(-t * 2.4)) + 26 * Math.sin(TAU * 7 * t)) / RATE; const x = Math.sin(TAU * p) + 0.3 * (2 * (p % 1) - 1); return Math.tanh((x * 0.5 + f(x)) * 1.1) * swell(t, 0.05, 1.5, 0.6) * 0.7; }; } },
  burn: { s: 1.5, make() { const n = hiss(17), f1 = band(260, 300), f2 = band(900, 900); return (t) => { const x = n(); return Math.tanh((f1(x) * 3 + f2(x) * 1.2) * 1.5) * swell(t, 0.05, 1.5, 0.5); }; } },
  tada: { s: 0.9, make: () => (t) => { let x = 0; for (const [at, hz] of [[0, 784], [0.09, 988], [0.18, 1175], [0.27, 1568]]) { const u = t - at; if (u > 0) x += (Math.sin(TAU * hz * u) + 0.4 * Math.sin(TAU * hz * 3 * u) * Math.exp(-u * 9)) * Math.exp(-u * 6) * 0.45; } return Math.tanh(x) * swell(t, 0.002, 0.9, 0.2); } },
});
