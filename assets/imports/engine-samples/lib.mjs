// DSP for the engine-sample import (prepare.mjs): decode and encode through ffmpeg, an FFT, a
// firing-frequency tracker, the phase warp that holds a recording at one exact engine speed, the
// seamless loop cut, a K-weighted loudness, and the click and seam measures. No dependencies.
import { execFileSync } from 'node:child_process';

export const RATE = 48000;

/** Decode a file to mono float at 48 kHz. `channel`: take one channel (0-based) instead of the sum. */
export function decode(file, { channel = null, start = 0, duration = null } = {}) {
  const args = ['-nostdin', '-v', 'error', '-threads', '1'];
  if (start) args.push('-ss', String(start));
  args.push('-i', file);
  if (duration) args.push('-t', String(duration));
  args.push('-vn', '-map_metadata', '-1');
  if (channel !== null) args.push('-af', `pan=mono|c0=c${channel}`);
  args.push('-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1');
  const b = execFileSync('ffmpeg', args, { maxBuffer: 1 << 30 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
}

/** Channel count and duration of a media file. */
export function probe(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=channels,sample_rate,codec_name:format=duration', '-of', 'json', file]).toString();
  const j = JSON.parse(out);
  const s = j.streams.find((x) => x.channels) ?? {};
  return { channels: s.channels, rate: +s.sample_rate, codec: s.codec_name, duration: +j.format.duration };
}

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const hanns = new Map();
const hann = (n) => {
  if (!hanns.has(n)) hanns.set(n, Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)));
  return hanns.get(n);
};

/** Power spectrum (n/2+1 bins) of x around `centre`. */
export function spectrum(x, centre, n) {
  const w = hann(n), re = new Float64Array(n), im = new Float64Array(n), s = Math.round(centre - n / 2);
  for (let i = 0; i < n; i++) re[i] = (x[s + i] ?? 0) * w[i];
  fft(re, im);
  const p = new Float64Array(n / 2 + 1);
  for (let i = 0; i <= n / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i];
  return p;
}

/**
 * The firing frequency over time: for each frame, the candidate f (fmin..fmax, 1/96 octave) whose
 * harmonics k*f stand highest over the points half-way between them (log power, harmonics up to
 * `topHz`), chosen along the whole take by dynamic programming with a cost on pitch jumps (so
 * one noisy frame cannot jump an octave). Returns frames { t, hz, score, db }.
 */
export function trackFiring(x, { fmin, fmax, hop = 480, n = 8192, topHz = 3500, maxHarm = 14, jump = 0.35, from = 0, to = x.length / RATE } = {}) {
  const grid = [];
  for (let f = fmin; f <= fmax * 1.0001; f *= 2 ** (1 / 96)) grid.push(f);
  const frames = [];
  for (let c = Math.round(from * RATE); c <= Math.round(to * RATE); c += hop) {
    const p = spectrum(x, c, n);
    const L = new Float64Array(p.length);
    let e = 0;
    for (let i = 0; i < p.length; i++) { L[i] = 10 * Math.log10(p[i] + 1e-12); e += p[i]; }
    const at = (hz) => { const b = (hz * n) / RATE, i = Math.floor(b), t = b - i; return i + 1 < L.length ? L[i] * (1 - t) + L[i + 1] * t : -120; };
    // The peak near a harmonic, not the value at its exact place: the tracker's grid is coarse.
    const peak = (hz) => { const b = (hz * n) / RATE, w = Math.max(1, b * 0.006); let m = -200; for (let i = Math.floor(b - w); i <= Math.ceil(b + w); i++) if (i > 0 && i < L.length) m = Math.max(m, L[i]); return m; };
    const score = grid.map((f) => {
      let s = 0, k = 1;
      for (; k <= maxHarm && k * f < topHz; k++) s += peak(k * f) - 0.5 * (at((k - 0.5) * f) + at((k + 0.5) * f));
      return k > 1 ? s / (k - 1) : 0;
    });
    frames.push({ t: c / RATE, score, db: 10 * Math.log10(e / (n * n) + 1e-20) });
  }
  // Viterbi: maximise score minus a cost per 1/96-octave step between frames.
  const G = grid.length, T = frames.length, cost = jump;
  const back = Array.from({ length: T }, () => new Int32Array(G));
  let acc = Float64Array.from(frames[0].score);
  const reach = 12;
  for (let t = 1; t < T; t++) {
    const next = new Float64Array(G);
    for (let g = 0; g < G; g++) {
      let best = -Infinity, arg = g;
      for (let d = -reach; d <= reach; d++) {
        const h = g + d;
        if (h < 0 || h >= G) continue;
        const v = acc[h] - cost * Math.abs(d);
        if (v > best) { best = v; arg = h; }
      }
      next[g] = best + frames[t].score[g];
      back[t][g] = arg;
    }
    acc = next;
  }
  let g = 0;
  for (let i = 1; i < G; i++) if (acc[i] > acc[g]) g = i;
  const path = new Int32Array(T);
  for (let t = T - 1; t >= 0; t--) { path[t] = g; g = back[t][g]; }
  // Refine each frame's pitch: the energy-weighted centroid of harmonic peaks near k*f.
  return frames.map((fr, t) => ({ t: fr.t, hz: grid[path[t]], score: fr.score[path[t]], db: fr.db }));
}

/**
 * Engine speed over time from the waveform's own repetition: an engine repeats itself every
 * 720 degree cycle (each cylinder once), so the normalised autocorrelation of a band-limited
 * window peaks at the cycle period 120/rpm s. Candidates are rpm values (1/96 octave) in
 * [rpmMin, rpmMax]; a Viterbi path with a cost per step keeps the track continuous. `hint`
 * ({ t, rpm }) pins where the path starts looking (within a third either side), which settles
 * the octave on a sweep. The score is the mean autocorrelation at the cycle, one turn and one
 * firing, so a lag of a few firings that is not a whole cycle cannot win. Returns frames { t, rpm, acf, db }.
 */
export function trackCycle(x, { rpmMin, rpmMax, cylinders = 4, hop = 960, from = 0, to = x.length / RATE, jump = 0.02, hint = null } = {}) {
  const y = lowpass(highpass(x, 30, 0.707, 2), 1800);
  const grid = [];
  for (let r = rpmMin; r <= rpmMax * 1.0001; r *= 2 ** (1 / 96)) grid.push(r);
  const maxLag = Math.ceil((120 * RATE) / rpmMin);
  let W = 4096;
  while (W < 2.6 * maxLag) W *= 2;
  const w = hann(W);
  // The window's own autocorrelation, to unbias the estimate at long lags.
  const wre = new Float64Array(2 * W), wim = new Float64Array(2 * W);
  for (let i = 0; i < W; i++) wre[i] = w[i];
  fft(wre, wim);
  for (let i = 0; i < 2 * W; i++) { wre[i] = wre[i] * wre[i] + wim[i] * wim[i]; wim[i] = 0; }
  fft(wre, wim);
  const wac = Float64Array.from(wre.subarray(0, maxLag + 2), (v) => v / wre[0]);
  const frames = [];
  for (let c = Math.round(from * RATE); c <= Math.round(to * RATE); c += hop) {
    const re = new Float64Array(2 * W), im = new Float64Array(2 * W), s = c - W / 2;
    let e = 0;
    for (let i = 0; i < W; i++) { const v = (y[s + i] ?? 0) * w[i]; re[i] = v; e += (x[s + i] ?? 0) ** 2; }
    fft(re, im);
    for (let i = 0; i < 2 * W; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
    fft(re, im);
    const r0 = re[0] || 1e-20;
    const acf = (lag) => { const i = Math.floor(lag), t = lag - i; const a = re[i] / r0 / wac[i], b = re[i + 1] / r0 / wac[i + 1]; return a * (1 - t) + b * t; };
    // The whole cycle, one turn and one firing must all repeat: a lag of 3 firings cannot pass.
    frames.push({ t: c / RATE, score: grid.map((r) => { const T = (120 * RATE) / r; return (acf(T) + acf(T / 2) + acf(T / cylinders)) / 3; }), db: 10 * Math.log10(e / W + 1e-20) });
  }
  const G = grid.length, T = frames.length, reach = 16;
  const back = Array.from({ length: T }, () => new Int32Array(G));
  let acc = Float64Array.from(frames[0].score);
  if (hint) {
    const t0 = frames.reduce((b, f, i) => (Math.abs(f.t - hint.t) < Math.abs(frames[b].t - hint.t) ? i : b), 0);
    if (t0 === 0) acc = acc.map((v, g) => (Math.abs(Math.log2(grid[g] / hint.rpm)) < 0.42 ? v : v - 50));
  }
  for (let t = 1; t < T; t++) {
    const next = new Float64Array(G);
    for (let g = 0; g < G; g++) {
      let best = -Infinity, arg = g;
      for (let d = -reach; d <= reach; d++) {
        const h = g + d;
        if (h < 0 || h >= G) continue;
        const v = acc[h] - jump * Math.abs(d);
        if (v > best) { best = v; arg = h; }
      }
      next[g] = best + frames[t].score[g];
      back[t][g] = arg;
    }
    acc = next;
  }
  let g = 0;
  for (let i = 1; i < G; i++) if (acc[i] > acc[g]) g = i;
  const path = new Int32Array(T);
  for (let t = T - 1; t >= 0; t--) { path[t] = g; g = back[t][g]; }
  // Parabolic refinement of each frame's peak on the rpm grid.
  return frames.map((fr, t) => {
    const k = path[t], a = fr.score[k - 1] ?? fr.score[k], b = fr.score[k], c = fr.score[k + 1] ?? fr.score[k];
    const off = a - 2 * b + c < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / (a - 2 * b + c))) : 0;
    return { t: fr.t, rpm: grid[k] * 2 ** (off / 96), acf: b, db: fr.db };
  });
}

/**
 * Follow one harmonic line through a fast rev (where a long window smears): short frames (n), each
 * frame's peak within `tol` of the last frame's, out from an anchor (anchorT, anchorHz) both
 * ways, with parabolic peak interpolation. Returns frames { t, hz, db } in time order, for
 * [from, to]; `hz` is the line's own frequency (divide by its order for the firing rate).
 */
export function followLine(x, { from, to, anchorT, anchorHz, n = 4096, hop = 240, tol = 0.05 }) {
  const step = (t, guess) => {
    const p = spectrum(x, t * RATE, n);
    const lo = Math.max(2, Math.floor((guess * (1 - tol) * n) / RATE)), hi = Math.min(p.length - 2, Math.ceil((guess * (1 + tol) * n) / RATE));
    let pb = lo;
    for (let i = lo; i <= hi; i++) if (p[i] > p[pb]) pb = i;
    const a = Math.log(p[pb - 1] + 1e-20), c = Math.log(p[pb] + 1e-20), d = Math.log(p[pb + 1] + 1e-20);
    const off = a - 2 * c + d !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - d)) / (a - 2 * c + d))) : 0;
    return { t, hz: ((pb + off) * RATE) / n, db: 10 * Math.log10(p[pb] + 1e-20) };
  };
  const dt = hop / RATE, out = [];
  let g = anchorHz;
  // Each frame's guess is the last frame's frequency carried on at the last frame's slope.
  for (let t = anchorT, prev = null; t <= to + 1e-9; t += dt) { const f = step(t, g); const slope = prev ? f.hz / prev.hz : 1; out.push(f); g = f.hz * Math.min(1.03, Math.max(0.97, slope)); prev = f; }
  g = anchorHz;
  const back = [];
  for (let t = anchorT - dt, prev = null; t >= from - 1e-9; t -= dt) { const f = step(t, g); const slope = prev ? f.hz / prev.hz : 1; back.push(f); g = f.hz * Math.min(1.03, Math.max(0.97, slope)); prev = f; }
  return [...back.reverse(), ...out];
}

/** Sharpen a coarse track: fit each frame's frequency from the strongest harmonics' peak positions. */
export function refineTrack(x, track, { n = 8192, topHz = 3000 } = {}) {
  return track.map((fr) => {
    const p = spectrum(x, fr.t * RATE, n);
    let num = 0, den = 0;
    for (let k = 1; k * fr.hz < topHz && k <= 16; k++) {
      const b = (k * fr.hz * n) / RATE, w = Math.max(1.5, b * 0.03);
      let pb = -1, pv = 0;
      for (let i = Math.floor(b - w); i <= Math.ceil(b + w); i++) if (i > 1 && i < p.length - 1 && p[i] > pv) { pv = p[i]; pb = i; }
      if (pb < 0) continue;
      const a = Math.log(p[pb - 1] + 1e-20), c = Math.log(p[pb] + 1e-20), d = Math.log(p[pb + 1] + 1e-20);
      const off = a - 2 * c + d !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - d)) / (a - 2 * c + d))) : 0;
      const hz = ((pb + off) * RATE) / n / k;
      if (Math.abs(Math.log2(hz / fr.hz)) > 0.03) continue;
      const wgt = Math.sqrt(pv) * k;
      num += hz * wgt; den += wgt;
    }
    return { ...fr, hz: den > 0 ? num / den : fr.hz };
  });
}

/** A track smoothed by a running median then a running mean (frames). */
export function smoothTrack(track, med = 5, mean = 5) {
  const hz = track.map((f) => f.hz);
  const m = hz.map((_, i) => { const w = hz.slice(Math.max(0, i - (med >> 1)), i + (med >> 1) + 1).sort((a, b) => a - b); return w[w.length >> 1]; });
  const s = m.map((_, i) => { const w = m.slice(Math.max(0, i - (mean >> 1)), i + (mean >> 1) + 1); return w.reduce((a, b) => a + b, 0) / w.length; });
  return track.map((f, i) => ({ ...f, hz: s[i] }));
}

/** Lanczos (a = 8) sample of x at fractional index p. */
export function sampleAt(x, p) {
  const a = 8, i0 = Math.floor(p);
  let s = 0, wsum = 0;
  for (let i = i0 - a + 1; i <= i0 + a; i++) {
    const d = p - i;
    const w = d === 0 ? 1 : Math.abs(d) >= a ? 0 : (a * Math.sin(Math.PI * d) * Math.sin((Math.PI * d) / a)) / (Math.PI * Math.PI * d * d);
    s += (x[i] ?? 0) * w; wsum += w;
  }
  return wsum ? s / wsum : 0;
}

/**
 * The phase warp. Given the firing-frequency track over [t0, t1], resample the take so the firing
 * phase advances at one constant rate `hz`: the result holds one exact engine speed, with every
 * firing where a steady engine would put it. Returns the warped samples (as many as the phase
 * over the window allows).
 */
export function warpToConstant(x, track, t0, t1, hz) {
  // Firing rate at every sample, by linear interpolation of the track.
  const s0 = Math.floor(t0 * RATE), s1 = Math.ceil(t1 * RATE);
  const n = s1 - s0;
  const phase = new Float64Array(n + 1);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = (s0 + i) / RATE;
    while (k < track.length - 2 && track[k + 1].t <= t) k++;
    const a = track[k], b = track[Math.min(track.length - 1, k + 1)];
    const u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    phase[i + 1] = phase[i] + (a.hz * (1 - u) + b.hz * u) / RATE;
  }
  // phase in cycles (firings). Output sample j sits at firing phase j*hz/RATE.
  const total = phase[n], outN = Math.floor((total * RATE) / hz);
  const out = new Float32Array(outN);
  let p = 0;
  for (let j = 0; j < outN; j++) {
    const want = (j * hz) / RATE;
    while (p < n - 1 && phase[p + 1] < want) p++;
    const frac = phase[p + 1] > phase[p] ? (want - phase[p]) / (phase[p + 1] - phase[p]) : 0;
    out[j] = sampleAt(x, s0 + p + frac);
  }
  return out;
}

/** Normalised cross-correlation of a[0..len) and b[0..len). */
function ncc(a, ao, b, bo, len) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < len; i++) { const u = a[ao + i], v = b[bo + i]; ab += u * v; aa += u * u; bb += v * v; }
  return ab / Math.sqrt(aa * bb + 1e-20);
}

/**
 * Cut a seamless loop from a held (warped) take: `cycleS` is one engine cycle (720 degrees). The
 * loop is `cycles` engine cycles long, its length snapped (within a third of a firing) to where
 * the take best repeats itself; the overhang after it is crossfaded into its head over `fadeCycles`
 * cycles, at a law between linear (correlated) and equal power (uncorrelated), so the wrap is
 * continuous. Returns { loop, lengthS, correlation, fadeS }.
 */
export function cutLoop(held, cycleS, cycles, fadeCycles, firingsPerCycle) {
  const nominal = cycles * cycleS * RATE;
  const fadeN = Math.round(fadeCycles * cycleS * RATE);
  const firingN = (cycleS * RATE) / firingsPerCycle;
  const search = Math.round(firingN / 3);
  if (nominal + search + fadeN >= held.length) throw new Error(`take too short: need ${(nominal + search + fadeN) / RATE} s, have ${held.length / RATE} s`);
  let bestL = Math.round(nominal), best = -2;
  for (let L = Math.round(nominal) - search; L <= Math.round(nominal) + search; L++) {
    const c = ncc(held, 0, held, L, fadeN);
    if (c > best) { best = c; bestL = L; }
  }
  const L = bestL;
  const loop = Float32Array.from(held.subarray(0, L));
  // Correlated material crossfades linearly; uncorrelated at equal power. Blend the two laws by the correlation.
  const r = Math.max(0, Math.min(1, best));
  for (let i = 0; i < fadeN; i++) {
    const u = (i + 0.5) / fadeN;
    const lin = [u, 1 - u], pow = [Math.sin((u * Math.PI) / 2), Math.cos((u * Math.PI) / 2)];
    const gi = r * lin[0] + (1 - r) * pow[0], go = r * lin[1] + (1 - r) * pow[1];
    loop[i] = held[i] * gi + held[L + i] * go;
  }
  return { loop, lengthS: L / RATE, correlation: best, fadeS: fadeN / RATE };
}

// K-weighting (ITU-R BS.1770, 48 kHz): a high shelf then a high-pass.
const K1 = { b: [1.53512485958697, -2.69169618940638, 1.19839281085285], a: [1, -1.69065929318241, 0.73248077421585] };
const K2 = { b: [1, -2, 1], a: [1, -1.99004745483398, 0.99007225036621] };
function biquad(x, { b, a }) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
/** K-weighted RMS loudness of a loop, dB (LUFS-like, ungated; the loop is run twice so the filters settle). */
export function loudnessDb(loop) {
  const twice = new Float32Array(loop.length * 2);
  twice.set(loop); twice.set(loop, loop.length);
  const y = biquad(biquad(twice, K1), K2);
  let e = 0;
  for (let i = loop.length; i < y.length; i++) e += y[i] * y[i];
  return -0.691 + 10 * Math.log10(e / loop.length + 1e-20);
}

/** A biquad high-pass (RBJ) applied in place, `passes` times. */
export function highpass(x, hz, q = 0.707, passes = 1) {
  const w = (2 * Math.PI * hz) / RATE, al = Math.sin(w) / (2 * q), c = Math.cos(w);
  const a0 = 1 + al;
  const co = { b: [(1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0], a: [1, (-2 * c) / a0, (1 - al) / a0] };
  let y = x;
  for (let k = 0; k < passes; k++) y = biquad(y, co);
  return y;
}

/** The same, low-pass. */
export function lowpass(x, hz, q = 0.707) {
  const w = (2 * Math.PI * hz) / RATE, al = Math.sin(w) / (2 * q), c = Math.cos(w);
  const a0 = 1 + al;
  return biquad(x, { b: [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0], a: [1, (-2 * c) / a0, (1 - al) / a0] });
}

/** A circular filter: the loop is run three times and the middle kept, so the filter's state wraps. */
export function circular(loop, fn) {
  const n = loop.length, three = new Float32Array(3 * n);
  three.set(loop); three.set(loop, n); three.set(loop, 2 * n);
  return Float32Array.from(fn(three).subarray(n, 2 * n));
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

/**
 * Clicks in a loop played round and round: the same rule as the engine-sound judge (a sample jump
 * over 12x the local slope level, in 256-sample blocks), on two passes so the wrap is inside.
 * Also the seam error: the jump across the wrap against the loop's own 99th-percentile sample step,
 * and the 4 to 16 kHz level across the wrap against the loop's 90th-percentile block (dB; under 0 is ordinary).
 */
export function loopChecks(loop) {
  const n = loop.length, x = new Float32Array(2 * n);
  x.set(loop); x.set(loop, n);
  const B = 256, dm = [], dr = [];
  for (let b = 0; b + B < x.length; b += B) {
    let mx = 0, r = 0;
    for (let j = b + 1; j < b + B; j++) { const d = Math.abs(x[j] - x[j - 1]); mx = Math.max(mx, d); r += d * d; }
    dm.push(mx); dr.push(Math.sqrt(r / B));
  }
  let clicks = 0;
  for (let k = 4; k < dm.length - 4; k++) if (dm[k] > 0.01 && dm[k] > 12 * median(dr.slice(k - 4, k + 5))) clicks++;
  const steps = [];
  for (let i = 1; i < n; i++) steps.push(Math.abs(loop[i] - loop[i - 1]));
  steps.sort((a, b) => a - b);
  const p99 = steps[Math.floor(0.99 * steps.length)];
  const seam = Math.abs(loop[0] - loop[n - 1]);
  // Spectral seam: the level of the 4 to 16 kHz band across the wrap against inside the loop.
  const hp = circular(loop, (y) => highpass(y, 4000, 0.707, 2));
  const w = 256, seg = (s) => { let e = 0; for (let i = 0; i < w; i++) { const v = hp[(s + i + n) % n]; e += v * v; } return e / w; };
  const across = seg(-w / 2);
  const inside = [];
  for (let s = 0; s + w < n; s += w) inside.push(seg(s));
  // Against the loop's own loudest tenth of blocks: a firing's valve tick is ordinary, a seam must not stand out from them.
  const sorted = [...inside].sort((a, b) => a - b), p90 = sorted[Math.floor(0.9 * (sorted.length - 1))];
  const seamHfDb = 10 * Math.log10((across + 1e-20) / (p90 + 1e-20));
  return { clicks: clicks / 2, seamStepRatio: seam / (p99 + 1e-12), seamHfDb };
}

/**
 * The true engine speed of a finished loop, measured on the loop played three times round (so the
 * wrap is inside): the median of the cycle tracker over the middle pass, and its spread (cents,
 * 90th percentile of the distance from the median).
 */
export function measureLoop(loop, rpm, cylinders) {
  const reps = Math.max(3, Math.ceil((1.5 * RATE) / loop.length) | 1), x = new Float32Array(loop.length * reps);
  for (let r = 0; r < reps; r++) x.set(loop, r * loop.length);
  const mid = Math.floor(reps / 2);
  const tr = trackCycle(x, { rpmMin: rpm / 1.12, rpmMax: rpm * 1.12, cylinders, from: (mid * loop.length) / RATE, to: ((mid + 1) * loop.length) / RATE, hop: 480 });
  const m = median(tr.map((f) => f.rpm));
  const cents = tr.map((f) => Math.abs(1200 * Math.log2(f.rpm / m))).sort((a, b) => a - b);
  return { rpm: m, spreadCents: cents[Math.floor(0.9 * (cents.length - 1))] };
}

/** Write a 16-bit mono WAV. */
export function wav(samples, rate = RATE) {
  const n = samples.length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

/** The tone of a signal: its power spectrum smoothed to 1/3 octave on a log grid (dB), 25 Hz to 16 kHz. */
export const ENV_HZ = Array.from({ length: 49 }, (_, i) => 25 * 2 ** (i / 5.2));
export function envelope(x, loop = false) {
  const n = 8192, acc = new Float64Array(n / 2 + 1);
  if (loop && x.length < 4 * n) { const t = new Float32Array(Math.ceil((4 * n) / x.length) * x.length); for (let i = 0; i < t.length; i++) t[i] = x[i % x.length]; x = t; }
  let k = 0;
  for (let c = n / 2; c + n / 2 <= x.length || k === 0; c += n / 4, k++) { const p = spectrum(x, Math.min(c, x.length - n / 2), n); for (let i = 0; i < p.length; i++) acc[i] += p[i]; if (c + n / 2 > x.length) break; }
  return ENV_HZ.map((f) => {
    let e = 0, m = 0;
    for (let i = Math.floor((f / 2 ** (1 / 6) * n) / RATE); i <= Math.ceil((f * 2 ** (1 / 6) * n) / RATE) && i < acc.length; i++) { e += acc[i]; m++; }
    return 10 * Math.log10(e / Math.max(1, m) / k + 1e-20);
  });
}

/** Smooth a curve on the envelope grid by a running mean of `w` points, and clamp it to +-`limit` dB. */
export function smoothCurve(c, w = 5, limit = 12) {
  return c.map((_, i) => { const s = c.slice(Math.max(0, i - (w >> 1)), i + (w >> 1) + 1); return Math.max(-limit, Math.min(limit, s.reduce((a, b) => a + b, 0) / s.length)); });
}

/** A linear-phase FIR (2047 taps) whose gain follows `curveDb` on the envelope grid. */
export function firFromCurve(curveDb, taps = 2047) {
  const n = 4096, re = new Float64Array(n), im = new Float64Array(n);
  const gainAt = (f) => {
    if (f <= ENV_HZ[0]) return curveDb[0];
    if (f >= ENV_HZ[ENV_HZ.length - 1]) return curveDb[curveDb.length - 1];
    const x = Math.log2(f / ENV_HZ[0]) * 5.2, i = Math.floor(x), t = x - i;
    return curveDb[i] * (1 - t) + curveDb[i + 1] * t;
  };
  for (let k = 0; k <= n / 2; k++) { const g = 10 ** (gainAt((k * RATE) / n) / 20); re[k] = g; if (k > 0 && k < n / 2) re[n - k] = g; }
  fft(re, im); // real, even spectrum: the impulse response is real and even (scaled by n)
  const h = new Float32Array(taps), mid = taps >> 1;
  for (let i = 0; i < taps; i++) {
    const lag = (i - mid + n) % n, w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = (re[lag] / n) * w;
  }
  return h;
}

/** Circular convolution of a loop with an odd-length linear-phase FIR (no delay, no seam). */
export function convolveCircular(loop, h) {
  const n = loop.length, mid = h.length >> 1, out = new Float32Array(n);
  let N = 1;
  while (N < n + h.length) N *= 2;
  if (N > 1 << 22) throw new Error('loop too long to filter');
  // FFT of the loop wrapped by the FIR's half length each side, then keep the middle.
  const ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
  for (let i = 0; i < n + 2 * mid; i++) ar[i] = loop[(((i - mid) % n) + n) % n];
  for (let i = 0; i < h.length; i++) br[i] = h[i];
  fft(ar, ai); fft(br, bi);
  for (let i = 0; i < N; i++) { const r = ar[i] * br[i] - ai[i] * bi[i], m = ar[i] * bi[i] + ai[i] * br[i]; ar[i] = r; ai[i] = -m; }
  fft(ar, ai); // inverse by conjugation: ifft(X) = conj(fft(conj(X))) / N
  for (let i = 0; i < n; i++) out[i] = ar[i + 2 * mid] / N;
  return out;
}

/**
 * Follow the engine speed out from an anchor (anchorT, anchorRpm) both ways, frame by frame, each
 * frame searching within `step` (a ratio) of the last for the best repeat of cycle, turn and firing
 * (the score of trackCycle), on a short window (2.2 cycles, at least 2048 samples). For fast revs
 * where a long window smears. Returns frames { t, rpm, acf } in time order over [from, to].
 */
export function followCycle(x, { from, to, anchorT, anchorRpm, cylinders = 4, hop = 240, step = 1.06 }) {
  const y = lowpass(highpass(x, 30, 0.707, 2), 2500);
  const score = (c, rpm) => {
    const T = (120 * RATE) / rpm;
    let W = 2048;
    while (W < 2.2 * T) W *= 2;
    const s = Math.round(c - W / 2), lags = [T, T / 2, T / cylinders];
    let tot = 0;
    for (const L of lags) {
      const l0 = Math.floor(L), fr = L - l0;
      let ab = 0, aa = 0, bb = 0;
      for (let i = 0; i + l0 + 1 < W; i++) {
        const a = y[s + i] ?? 0, b = (y[s + i + l0] ?? 0) * (1 - fr) + (y[s + i + l0 + 1] ?? 0) * fr;
        ab += a * b; aa += a * a; bb += b * b;
      }
      tot += ab / Math.sqrt(aa * bb + 1e-20);
    }
    return tot / lags.length;
  };
  const best = (c, prev) => {
    let br = prev, bs = -Infinity;
    for (let k = -24; k <= 24; k++) { const r = prev * step ** (k / 24); const v = score(c, r); if (v > bs) { bs = v; br = r; } }
    return { rpm: br, acf: bs };
  };
  const dt = hop / RATE, fwd = [], back = [];
  let prev = anchorRpm;
  for (let t = anchorT; t <= to + 1e-9; t += dt) { const b = best(t * RATE, prev); fwd.push({ t, ...b }); prev = b.rpm; }
  prev = fwd[0]?.rpm ?? anchorRpm;
  for (let t = anchorT - dt; t >= from - 1e-9; t -= dt) { const b = best(t * RATE, prev); back.push({ t, ...b }); prev = b.rpm; }
  return [...back.reverse(), ...fwd];
}
