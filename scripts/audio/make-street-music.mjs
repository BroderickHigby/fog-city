#!/usr/bin/env node
// node scripts/audio/make-street-music.mjs <samples dir> [--only jazz,brass] [--wav <dir>]
//
// Makes the tunes of the street bands (waterfront/street-music/): seven short loops written for this game, below as
// notes. No song of anyone else is in them. The winds, strings and guitar are recordings of single notes from
// tonejs-instruments (nbrosowsky and Makefully Studios, CC BY 3.0; credited in waterfront/credits/); the drums, buckets,
// steel pan, whistle and bass guitar are computed here.
//
// The samples are not in the repository. Get them once, each pack in a folder of its own:
//   for p in saxophone trumpet trombone tuba guitar-acoustic contrabass violin; do
//     mkdir -p samples/$p && (cd samples/$p && npm pack tonejs-instrument-$p-mp3 && tar xzf *.tgz); done
// Needs ffmpeg. The same notes give the same sound: no clock, no Math.random.
//
// A loop is written round a ring: what rings on past its end goes on at its start, so it has no seam. The file has PAD
// seconds of the ring more at each end, because an MP3 decoder may move the start by some milliseconds (index.js loops
// from PAD to PAD + length).
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const RATE = 44100, PAD = 0.12, TAU = Math.PI * 2;
const args = process.argv.slice(2), dir = args[0] && !args[0].startsWith('--') ? resolve(args[0]) : null;
const value = (name) => { const i = args.indexOf('--' + name); return i < 0 ? null : args[i + 1]; };
if (!dir) throw Error('Give the folder of the instrument samples');
const OUT = resolve(import.meta.dirname, '../../waterfront/assets/street-music');
const only = value('only')?.split(','), wavs = value('wav');

// ------------------------------------------------------------------ notes
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** 'Bb3', 'F#4' or the sample names' 'As3' as a MIDI number. */
function midi(name) {
  const [, l, acc, o] = /^([A-G])(#|s|b)?(-?\d)$/.exec(name);
  return 12 * (Number(o) + 1) + STEP[l] + (acc === 'b' ? -1 : acc ? 1 : 0);
}
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const noise = () => rnd() * 2 - 1;
/** 'Bb4:1.5 -:.5 D5' as [{ m, at, beats }]: a note and its beats (the last value stays), '-' a rest, '+' joins a chord. */
function line(text, at = 0) {
  const out = [];
  let beats = 1;
  for (const word of text.trim().split(/\s+/)) {
    if (word === '|') continue;
    const [names, b] = word.split(':');
    if (b) beats = Number(b);
    if (names !== '-') for (const n of names.split('+')) out.push({ m: midi(n), at, beats });
    at += beats;
  }
  return Object.assign(out, { end: at });
}

// ------------------------------------------------------------------ recorded notes
const packs = new Map();
function pack(name) {
  if (packs.has(name)) return packs.get(name);
  const folder = join(dir, name, 'package'), notes = readdirSync(folder).filter((f) => /^[A-G]s?\d\.mp3$/.test(f)).map((f) => {
    const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', join(folder, f), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1e9 });
    const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    let peak = 0; for (const v of all) peak = Math.max(peak, Math.abs(v));
    // (from where the note speaks: an eighth of its peak, less 4 ms)
    let from = 0; while (Math.abs(all[from]) < peak * 0.12) from++;
    const data = all.subarray(Math.max(0, from - 180));
    let sum = 0; const n = Math.min(data.length, RATE); for (let i = 0; i < n; i++) sum += data[i] ** 2;
    return { m: midi(f.slice(0, -4)), data, level: 1 / Math.max(0.02, Math.sqrt(sum / n)) };
  });
  packs.set(name, notes);
  return notes;
}

// ------------------------------------------------------------------ the ring
function ring(bpm, beats) {
  const spb = 60 / bpm, length = Math.round(beats * spb * RATE), buf = new Float32Array(length);
  const at = (beat) => Math.round(beat * spb * RATE);
  const put = (start, i, v) => { let k = (start + i) % length; if (k < 0) k += length; buf[k] += v; };
  const player = {
    length, buf, spb,
    /** A recorded note: `hold` share of its beats, `attack` and `release` s, `slide` semitones it comes up from, `shake` vibrato. */
    play(name, notes, { gain = 1, hold = 0.92, attack = 0.004, release = 0.09, slide = 0, shake = 0, swing = 0, late = 0, strum = 0, skip = 0, accent = null } = {}) {
      const samples = pack(name);
      notes.forEach((note, k) => {
        const s = samples.reduce((a, b) => (Math.abs(b.m - note.m) < Math.abs(a.m - note.m) ? b : a));
        const off = note.at % 1, beat = note.at + (swing && Math.abs(off - 0.5) < 0.01 ? swing : 0);
        const mate = strum ? notes.filter((q) => q.at === note.at && q.m < note.m).length : 0;
        const start = at(beat) + Math.round((late + strum * mate + 0.006 * noise()) * RATE);
        const dur = note.beats * hold * spb, rate = 2 ** ((note.m - s.m) / 12), total = Math.round((dur + release) * RATE);
        const g = gain * s.level * 0.12 * (0.9 + 0.2 * rnd()) * (accent ? accent(note.at, k) : 1);
        for (let i = 0, p = skip * RATE; i < total; i++) {
          const t = i / RATE, j = Math.floor(p);
          if (j + 1 >= s.data.length) break;
          const env = Math.min(1, t / attack) * (t < dur ? 1 : Math.max(0, 1 - (t - dur) / release));
          put(start, i, g * env * (s.data[j] + (s.data[j + 1] - s.data[j]) * (p - j)));
          const bend = (slide ? -slide * Math.exp(-t / 0.05) : 0) + (shake ? shake * Math.min(1, Math.max(0, t - 0.18) * 4) * Math.sin(TAU * 5.3 * t) : 0);
          p += rate * (bend ? 2 ** (bend / 12) : 1);
        }
      });
    },
    /** A computed sound at each beat of the list: voice(t, note) for `seconds`. */
    hit(beats, voice, { gain = 1, seconds = 0.3, loose = 0.004 } = {}) {
      for (const b of beats) {
        const [beat, force = 1, note] = Array.isArray(b) ? b : [b];
        const start = at(beat) + Math.round(loose * noise() * RATE), v = voice(note), n = Math.round(seconds * RATE), g = gain * force * (0.94 + 0.12 * rnd());
        for (let i = 0; i < n; i++) put(start, i, g * v(i / RATE) * Math.min(1, (n - i) / 200));
      }
    },
  };
  return player;
}
/** 'x..x' as beats: 16ths unless `step` says; X loud, x normal, o soft. */
function beatsOf(pattern, bars, step = 0.25, per = 4) {
  const out = [], p = pattern.replace(/[\s|]/g, ''), whole = p.length * step;
  for (let from = 0; from < bars * per; from += whole) [...p].forEach((c, i) => { if (c !== '.') out.push([from + i * step, c === 'X' ? 1 : c === 'x' ? 0.7 : 0.32]); });
  return out.filter(([b]) => b < bars * per);
}

// ------------------------------------------------------------------ computed instruments
/** White noise through a two-pole band around f. */
function band(f, q) {
  const w = TAU * f / RATE, a = Math.sin(w) / (2 * q), b1 = -2 * Math.cos(w), a0 = 1 + a;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = (a * x - a * x2 - b1 * y1 - (1 - a) * y2) / a0; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}
const kick = (f = 52, d = 0.16) => () => { let ph = 0; return (t) => { ph += TAU * (f + 110 * Math.exp(-t / 0.018)) / RATE; return Math.sin(ph) * Math.exp(-t / d) + 0.25 * noise() * Math.exp(-t / 0.004); }; };
const snare = (tone = 190, wires = 0.13) => () => { const hi = band(4200, 0.6), lo = band(1800, 0.8); return (t) => 0.5 * Math.sin(TAU * tone * t) * Math.exp(-t / 0.05) + (1.5 * hi(noise()) + 0.8 * lo(noise())) * Math.exp(-t / wires); };
const hat = (d = 0.03, f = 8500) => () => { const b = band(f, 1.1), c = band(f * 1.35, 2); return (t) => (b(noise()) + c(noise())) * Math.exp(-t / d); };
const crash = () => { const b = band(5200, 0.5), c = band(9000, 1); return (t) => (b(noise()) + c(noise())) * (Math.exp(-t / 0.35) * 0.8 + 0.5 * Math.exp(-t / 0.02)); };
const clap = () => { const b = band(1500, 1.3); return (t) => { const k = t < 0.03 ? Math.exp(-(t % 0.011) / 0.004) : Math.exp(-(t - 0.03) / 0.07); return 2 * b(noise()) * k; }; };
const shaker = () => { const b = band(6500, 1.2); return (t) => b(noise()) * Math.min(1, t / 0.02) * Math.exp(-Math.max(0, t - 0.02) / 0.03); };
/** A plastic bucket hit with a stick: a hollow note with odd overtones and a click. `f`: its size. */
const bucket = (f, ring_ = 0.07) => () => {
  const click = band(3100, 0.9), body = band(f * 3.1, 3);
  return (t) => Math.sin(TAU * f * t * (1 + 0.06 * Math.exp(-t / 0.01))) * Math.exp(-t / ring_) + 0.55 * Math.sin(TAU * f * 1.59 * t) * Math.exp(-t / (ring_ * 0.6))
    + 0.3 * Math.sin(TAU * f * 2.71 * t) * Math.exp(-t / (ring_ * 0.4)) + 1.6 * body(noise()) * Math.exp(-t / 0.03) + 1.3 * click(noise()) * Math.exp(-t / 0.008);
};
/** A cooking pot: a bright ring. */
const pot = (f) => () => (t) => [1, 2.32, 3.86, 5.3].reduce((s, k, i) => s + Math.sin(TAU * f * k * t) * Math.exp(-t / (0.16 / (1 + i))) / (1 + i), 0) * 0.6;
/** A steel pan: the note, its octave that blooms after the stroke, and its twelfth. */
const pan = (m) => { const f = hz(m), b = band(2600, 1); return (t) => {
  const bloom = 1 - Math.exp(-t / 0.018);
  return 0.9 * Math.sin(TAU * f * t + 0.3 * Math.sin(TAU * 5 * t)) * Math.exp(-t / 0.42) + 0.62 * bloom * Math.sin(TAU * f * 2.003 * t) * Math.exp(-t / 0.3)
    + 0.26 * bloom * Math.sin(TAU * f * 3.01 * t) * Math.exp(-t / 0.16) + 0.12 * Math.sin(TAU * f * 4.02 * t) * Math.exp(-t / 0.09) + 0.5 * b(noise()) * Math.exp(-t / 0.004); }; };
/** A plucked bass guitar: a saw whose top closes. */
const bassGuitar = (seconds) => (m) => { const f = hz(m); return (t) => { let s = 0; for (let k = 1; k <= 9; k++) s += Math.sin(TAU * f * k * t) / k * Math.exp(-t * k * 2.6) * (k === 1 ? 1 : 0.9); return s * Math.min(1, t / 0.004) * Math.exp(-t / 0.5) * Math.min(1, Math.max(0, seconds - t) * 40); }; };
/** Somebody who whistles: a pure tone with breath, a scoop and vibrato. */
function whistle(r, notes, gain) {
  for (const n of notes) {
    const seconds = n.beats * r.spb * 0.94;
    r.hit([[n.at, 1, n.m]], (m) => { const b = band(hz(m), 14); let ph = 0; return (t) => {
      ph += TAU * hz(m - 0.7 * Math.exp(-t / 0.03) + 0.16 * Math.min(1, Math.max(0, t - 0.2) * 3) * Math.sin(TAU * 5.6 * t)) / RATE;
      return (Math.sin(ph) + 0.05 * Math.sin(2 * ph) + 0.9 * b(noise())) * Math.min(1, t / 0.035) * Math.min(1, Math.max(0, seconds - t) / 0.05); }; }, { gain, seconds });
  }
}
/** Chords at the beats of a pattern: chordOf(bar) gives the notes. */
const chords = (pattern, bars, chordOf, length) => beatsOf(pattern, bars).flatMap(([at, force]) => chordOf(Math.floor(at / 4), at % 4).split('+').map((n) => ({ m: midi(n), at, beats: length * (0.7 + 0.3 * force) })));
const roots = (list, pattern) => list.flatMap((chord, bar) => pattern(chord.split('+').map(midi)).map(([at, m, beats]) => ({ at: bar * 4 + at, m, beats })));

// ------------------------------------------------------------------ the seven tunes
const TUNES = {
  /** A guitar and a saxophone: a swing blues in B flat, twelve bars. */
  jazz() {
    const r = ring(136, 48), swing = 0.16;
    const comp = ['Ab3+D4+G4', 'G3+Db4+F4', 'Ab3+D4+G4', 'Ab3+D4+F4', 'G3+Db4+F4', 'G3+Db4+E4', 'Ab3+D4+F4', 'F3+B3+E4', 'G3+Bb3+Eb4', 'A3+Eb4+G4', 'Ab3+D4+F4', 'A3+Eb4+G4'];
    r.play('guitar-acoustic', chords('....X.....x..... | ..x...X.....x...', 12, (b) => comp[b], 0.55), { gain: 0.62, hold: 0.8, strum: 0.007, swing });
    r.play('contrabass', line(`Bb1:1 D2 F2 G2 | Eb2 G2 Bb2 E2 | F2 D2 Bb1 C2 | D2 F2 Ab2 D2 | Eb2 D2 Eb2 G2 | E2 G2 Bb2 E2
      F2 Bb2 A2 Ab2 | G2 F2 D2 B1 | C2 Eb2 G2 C2 | F2 Eb2 C2 A1 | Bb1 D2 G2 F2 | C2 Eb2 F2 A1`), { gain: 0.95, hold: 0.95, release: 0.06 });
    r.play('saxophone', line(`-:.5 F4:.5 G4 Bb4 D5:1 Bb4:.5 G4:.5 | -:.5 Db5:.5 -:1 Bb4:.5 G4 F4:1 | -:.5 F4:.5 G4 Bb4 D5 F5:1 D5:.5 | Bb4:1.5 Ab4:.5 F4:1 -:1
      -:.5 Eb4:.5 G4 Bb4 Db5:1 Bb4:.5 G4:.5 | E4:.5 G4 Bb4 E4 G4:1 -:1 | D5:1.5 C5:.5 Bb4 G4 F4:1 | B4:.5 D5 F4 Ab4 G4:1 -:1
      Eb5:1.5 D5:.5 C5 Bb4 G4 Eb4 | A4:.5 C5 Eb5 C5 A4 G4 F4 Eb4 | D4:.5 F4 Bb4:2 -:1 | -:2 F4:.5 G4 A4:1`), { gain: 1.3, slide: 0.6, shake: 0.13, swing, hold: 0.9, attack: 0.012 });
    r.hit(beatsOf('x..ox..o', 12, 0.5).map(([b, f]) => [b % 1 ? b + swing : b, f]), hat(0.05, 6000), { gain: 0.5 });
    r.hit(beatsOf('....x.......x...', 12), hat(0.02, 7000), { gain: 0.6 });
    return r;
  },
  /** A New Orleans street parade: trumpets, trombone, tuba, snare and bass drum, eight bars in B flat. */
  brass() {
    const r = ring(104, 32), chord = ['Bb', 'Bb', 'Eb', 'Bb', 'Bb', 'G', 'C', 'F'];
    const tuba = { Bb: 'Bb1 Bb1 D2 F2', Eb: 'Eb2 Eb2 G2 Bb1', G: 'G1 B1 D2 G1', C: 'C2 C2 E2 G1', F: 'F1 A1 C2 F2' };
    r.play('tuba', chord.flatMap((c, bar) => { const [a, b, d, e] = tuba[c].split(' ').map(midi); return [[0, a, 0.9], [1.5, b, 0.45], [2, d, 0.8], [3, e, 0.45], [3.5, b, 0.45]].map(([at, m, beats]) => ({ at: bar * 4 + at, m, beats })); }), { gain: 1.3, hold: 0.8, attack: 0.012, release: 0.05 });
    const lead = line(`-:.5 Bb4:.5 D5 F5 G5:1 F5:.5 D5:.5 | -:.5 D5:.5 F5 D5 Bb4:1.5 -:.5 | -:.5 Eb5:.5 G5 Bb5 G5:1 Eb5:.5 C5:.5 | D5:1.5 Bb4:.5 F4:1 F4:.5 G4:.5
      Bb4:.5 D5 F5 D5 G5:1 F5:1 | B4:.5 D5 F5 G5:1.5 F5:.5 D5:.5 | E5:1 C5:.5 E5 G5:1.5 E5:.5 | F5:.5 Eb5 C5 A4 F4:1 -:1`);
    r.play('trumpet', lead, { gain: 1.05, hold: 0.85, slide: 0.35, attack: 0.008, release: 0.05, shake: 0.09 });
    // (the second trumpet a third or so under, in the chord)
    const tones = { Bb: [10, 2, 5, 8], Eb: [3, 7, 10, 1], G: [7, 11, 2, 5], C: [0, 4, 7, 10], F: [5, 9, 0, 3] };
    r.play('trumpet', lead.map((n) => { const t = tones[chord[Math.min(7, Math.floor(n.at / 4))]]; let m = n.m - 3; while (!t.includes(((m % 12) + 12) % 12)) m--; return { ...n, m }; }), { gain: 0.5, hold: 0.8, late: 0.012, attack: 0.01, release: 0.05 });
    r.play('trombone', line(`F3:2 D3:1 F3 | Bb3:3 -:1 | G3:2 Bb3:1 G3 | F3:3 -:1 | D3:1 F3 Ab3:2 | G3:1 F3 B2:2 | C3:1.5 E3:.5 Bb3:2 | A3:1 C4 F3:1.5 -:.5`), { gain: 0.8, slide: 2.4, hold: 0.95, attack: 0.02 });
    r.play('saxophone', chords('..x...x...x..... | ......x...x...x.', 8, (b) => ({ Bb: 'D4+Ab4', Eb: 'G4+Db5', G: 'B3+F4', C: 'E4+Bb4', F: 'Eb4+A4' })[chord[b]], 0.4), { gain: 0.42, hold: 0.7, attack: 0.01 });
    r.hit(beatsOf('X..x..X. ..X.X...', 8), kick(46, 0.2), { gain: 0.42, seconds: 0.5 });
    r.hit(beatsOf('ooxoxooxoxxoXoxo | ooxooxoxooxoXxxx', 8), snare(210, 0.07), { gain: 0.8, seconds: 0.25 });
    r.hit(beatsOf('....x.......x...', 8), hat(0.09, 5200), { gain: 0.9 });
    r.hit([[0, 0.8]], () => crash(), { gain: 0.9, seconds: 1.4 });
    return r;
  },
  /** Three people with plastic buckets and a cooking pot: ten bars, a groove, a break and a race to the end. */
  buckets() {
    const r = ring(118, 40);
    const low = bucket(82, 0.13), mid = bucket(176, 0.06), high = bucket(285, 0.04), part = (p, from, bars) => beatsOf(p, bars).map(([b, f]) => [b + from * 4, f]);
    const A = [[low, 'X..x..X...x.X...', 0.7], [mid, '..xo.xo.X.xo.xox', 1], [high, 'o.oox.oo.oxoo.xo', 1]], B = [[low, 'X.X...X.X.X...XX', 0.7], [mid, '..x.X.xx..x.X.xx', 1], [high, 'xoxoxoxoxoxoxoxo', 0.9]];
    for (const [set, from, bars] of [[A, 0, 4], [B, 4, 2], [A, 7, 2]]) for (const [v, p, gain] of set) r.hit(part(p, from, bars), v, { gain, seconds: 0.4 });
    // (the break: one plays, the others clap)
    r.hit(part('X..X..X...X.X.X.', 6, 1), mid, { gain: 1 }); r.hit(part('....X.......X...', 6, 1), () => clap(), { gain: 0.8 });
    r.hit(part('XxxxXxxxXxxxXxxx', 9, 1).map(([b, f], i) => [b, f * (0.4 + 0.6 * i / 16)]), mid, { gain: 1.05 });
    r.hit(part('X...X...X.X.X.X.', 9, 1), low, { gain: 1, seconds: 0.4 });
    r.hit(part('..x...x.x..x..x. | ..x...x.x.xx..x.', 0, 6), pot(1240), { gain: 0.2, seconds: 0.6 }); r.hit(part('..x...x.x..x..x.', 7, 2), pot(1240), { gain: 0.22, seconds: 0.6 });
    r.hit(part('....X.......X...', 2, 2), () => clap(), { gain: 0.6 }); r.hit(part('....X.......X...', 4, 2), () => clap(), { gain: 0.7 });
    return r;
  },
  /** One guitar and a whistled tune in G, eight bars. */
  folk() {
    const r = ring(100, 32), shape = { G: 'G2 D3 G3 B3 D4', C: 'C3 G3 C4 E4 G4', Em: 'E2 B2 G3 B3 E4', D: 'D3 A3 D4 F#4 A4', Am: 'A2 E3 A3 C4 E4' };
    ['G', 'C', 'G', 'D', 'Em', 'C', 'D', 'G'].forEach((c, bar) => {
      const [a, b, d, e, f] = shape[c].split(' ').map(midi), pick = [a, e, d, f, b, e, d, f];
      r.play('guitar-acoustic', pick.map((m, i) => ({ m, at: bar * 4 + i * 0.5, beats: i % 4 ? 1.4 : 2 })), { gain: 0.72, release: 0.3, accent: (at) => (at % 2 === 0 ? 1.25 : 0.85) });
      r.play('guitar-acoustic', [e, f].map((m) => ({ m: m + 12 > 72 ? m : m + 12, at: bar * 4 + 3, beats: 0.8 })), { gain: 0.35, strum: 0.012, release: 0.2 });
    });
    whistle(r, line(`B5:1 D6:.5 B5:.5 A5:.5 G5 A5:1 | G5:1.5 E5:.5 G5:2 | B5:1 D6:.5 E6:.5 D6 B5 A5:1 | A5:3 -:1
      G5:.5 A5 B5 D6 E6:1.5 D6:.5 | E6:1 D6:.5 C6:.5 G5:2 | A5:.5 B5 A5 F#5 D5:1 F#5:1 | G5:2.5 -:1.5`), 0.24);
    r.hit(beatsOf('x...o...x...o.o.', 8), kick(70, 0.05), { gain: 0.3 }); // (a foot on the ground)
    return r;
  },
  /** A calypso on a steel pan in F, with bass, shaker and a small drum, eight bars. */
  steel() {
    const r = ring(112, 32), c = ['F', 'F', 'Bb', 'F', 'Bb', 'F', 'C', 'F'], triad = { F: 'A4+C5+F5', Bb: 'Bb4+D5+F5', C: 'G4+Bb4+E5' }, root = { F: ['F2', 'C2'], Bb: ['Bb1', 'F2'], C: ['C2', 'G1'] };
    const hits = (notes, gain) => r.hit(notes.map((n) => [n.at, 0.85 + 0.15 * (n.at % 1 === 0), n.m]), pan, { gain, seconds: 1.3 });
    hits(line(`C6:.5 A5 F5 A5 C6:.75 D6:.75 C6:.5 | A5:.5 -:.5 F5:.5 G5 A5:.75 G5:.75 F5:.5 | D6:.5 Bb5 F5 Bb5 D6:.75 F6:.75 D6:.5 | C6:1.5 A5:.5 C6:.5 -:1.5
      D6:.5 D6 -:.5 Bb5 D6:.75 F6:.75 D6:.5 | C6:.5 C6 -:.5 A5 C6:.75 A5:.75 F5:.5 | E5:.5 G5 Bb5 C6 D6:.75 C6:.75 G5:.5 | A5:.75 G5:.75 F5:.5 F5:.5 -:1.5`), 0.36);
    hits(chords('..x...x...x...x.', 8, (b) => triad[c[b]], 0.4), 0.1);
    r.hit(c.flatMap((k, bar) => [[0, 0, 1], [1.5, 1, 0.7], [2, 0, 0.9], [3, 1, 0.8], [3.5, 0, 0.6]].map(([at, i, f]) => [bar * 4 + at, f, midi(root[k][i])])), bassGuitar(0.6), { gain: 0.38, seconds: 0.62 });
    r.hit(beatsOf('XoxoXoxoXoxoXoxo', 8), () => shaker(), { gain: 0.7, seconds: 0.12 });
    r.hit(beatsOf('X.....x.X.......', 8), kick(58, 0.12), { gain: 0.5 });
    r.hit(beatsOf('...x..x....x..xo', 8), bucket(330, 0.05), { gain: 0.24 });
    return r;
  },
  /** Funk for the dancers: drums, bass, guitar and horns, eight bars in E minor. */
  funk() {
    const r = ring(106, 32);
    r.hit(beatsOf('X..x..x...X..x.. | X..x..x...X.x...', 8), kick(50, 0.15), { gain: 0.6, seconds: 0.4 });
    r.hit(beatsOf('....X..o.o..X..o', 8), snare(200, 0.11), { gain: 0.75 });
    r.hit(beatsOf('x.xox.xox.xoxoxo', 8), hat(0.025), { gain: 0.7, seconds: 0.12 }); r.hit(beatsOf('..............x.', 8), hat(0.14), { gain: 0.6, seconds: 0.3 });
    const riff = line('E2:.75 E2:.25 -:.5 G2:.25 A2:.25 B2:.5 A2:.25 G2:.25 E2:.5 D2:.5'), turn = line('A1:.75 A1:.25 -:.5 C2:.25 D2:.25 E2:.5 G2:.25 E2:.25 D2:.5 B1:.5');
    r.hit(Array.from({ length: 8 }, (_, b) => (b % 4 === 2 ? turn : riff).map((n) => [b * 4 + n.at, 0.9, n.m])).flat(), bassGuitar(0.34), { gain: 0.32, seconds: 0.36 });
    r.play('guitar-acoustic', chords('....x..x.x..x.xx', 8, (b) => (b % 4 === 2 ? 'G4+C5+E5' : 'G4+B4+D5'), 0.2), { gain: 0.5, hold: 0.45, strum: 0.003, release: 0.03 });
    const stab = (at, notes, beats) => notes.split('+').map((n) => ({ m: midi(n), at, beats }));
    const horns = [...stab(8, 'E5+C5+G4', 0.5), ...stab(9.5, 'E5+C5+A4', 1.2), ...stab(14.5, 'D5+B4+G4', 0.35), ...stab(15, 'E5+B4+G4', 0.7), ...stab(24, 'E5+C5+G4', 0.5), ...stab(25.5, 'G5+E5+A4', 1.2), ...stab(28, 'B4+G4+D4', 0.4), ...stab(28.75, 'D5+B4+F#4', 0.4), ...stab(29.5, 'E5+B4+G4', 1.6)];
    r.play('trumpet', horns.filter((n) => n.m >= 71), { gain: 0.95, hold: 0.85, slide: 0.8, release: 0.05 }); r.play('saxophone', horns, { gain: 0.8, hold: 0.85, slide: 0.6, attack: 0.01, release: 0.05 });
    r.play('saxophone', line('-:.5 E4:.5 G4 A4 B4:1 D5:.5 B4:.5 | A4:.5 G4 E4:1 -:2', 16), { gain: 1.35, slide: 0.7, shake: 0.12, attack: 0.012 });
    return r;
  },
  /** A fiddle tune for the farmers market in D: fiddle, guitar, double bass, eight bars of eighth notes. */
  fiddle() {
    const r = ring(122, 32), c = ['D', 'D', 'G', 'A', 'D', 'G', 'A', 'D'], shape = { D: ['D3', 'A2', 'D4+F#4+A4'], G: ['G2', 'D3', 'D4+G4+B4'], A: ['A2', 'E3', 'E4+A4+C#5'] }, low = { D: ['D2', 'A1'], G: ['G1', 'D2'], A: ['A1', 'E2'] };
    c.forEach((k, bar) => {
      const [a, b, top] = shape[k], at = bar * 4;
      r.play('guitar-acoustic', [{ m: midi(a), at, beats: 0.9 }, { m: midi(b), at: at + 2, beats: 0.9 }], { gain: 0.85, release: 0.12 });
      r.play('guitar-acoustic', [1, 1.5, 3, 3.5].flatMap((o) => top.split('+').map((n) => ({ m: midi(n), at: at + o, beats: 0.4 }))), { gain: 0.42, strum: 0.006, hold: 0.8, accent: (q) => (q % 1 ? 0.6 : 1) });
      r.play('contrabass', low[k].map((n, i) => ({ m: midi(n), at: at + i * 2, beats: 1.6 })), { gain: 1.0, hold: 0.8 });
    });
    r.play('violin', line(`A5:.5 F#5 D5 F#5 A5 B5 A5 F#5 | D5 E5 F#5 A5 F#5 E5 D5:1 | B5:.5 G5 D5 G5 B5 D6 B5 G5 | A5 C#6 E6 C#6 A5 G5 E5 C#5
      D5 F#5 A5 D6 C#6 D6 A5 F#5 | G5 B5 D6 B5 G5 F#5 G5 B5 | A5 G5 F#5 E5 C#5 E5 G5 E5 | F#5 E5 D5 A4 D5:1 A5:.5 G5:.5`), { gain: 0.8, skip: 0.05, attack: 0.018, hold: 0.95, release: 0.05, slide: 0.15, accent: (at) => (at % 2 === 0 ? 1.2 : at % 1 ? 0.85 : 1) });
    r.hit(beatsOf('x...x...x...x...', 8), kick(74, 0.04), { gain: 0.26 });
    return r;
  },
};

// ------------------------------------------------------------------ the air of a street, and the file
/** Two walls and the ground a little later, on the ring: outdoors has no hall. */
function outdoors(buf) {
  const n = buf.length, out = new Float32Array(n);
  for (const [ms, g] of [[0, 1], [11, 0.2], [23, 0.17], [37, 0.12], [58, 0.1], [83, 0.07], [121, 0.045]]) { const d = Math.round(ms * RATE / 1000); for (let i = 0; i < n; i++) out[(i + d) % n] += g * buf[i]; }
  return out;
}
const wav = (data) => { const head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + data.length * 2, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length * 2, 40); return Buffer.concat([head, Buffer.from(Int16Array.from(data, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)).buffer)]); };
const loudness = (file) => Number(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary:')[1].match(/I:\s+(-?[\d.]+)/)[1]);
/** Every tune at the same loudness, its peaks rounded off. */
const LOUD = -16;

mkdirSync(OUT, { recursive: true });
const work = wavs ? resolve(wavs) : '/tmp/street-music';
mkdirSync(work, { recursive: true });
const lengths = {};
for (const [name, make] of Object.entries(TUNES)) {
  if (only && !only.includes(name)) continue;
  seed = [...name].reduce((s, c) => s * 31 + c.charCodeAt(0), 7) >>> 0;
  const r = make(), pad = Math.round(PAD * RATE), file = join(work, name + '.wav');
  let mix = outdoors(r.buf), gain = 0.2;
  const shaped = () => { const y = mix.map((v) => Math.tanh(v * gain * 1.1) / 1.1); return Float32Array.from({ length: y.length + 2 * pad }, (_, i) => y[(i - pad + y.length) % y.length]); };
  // (rounding the peaks takes some loudness: three rounds find the gain)
  for (let k = 0; k < 4; k++) { writeFileSync(file, wav(shaped())); gain *= 10 ** ((LOUD - loudness(file)) / 20); }
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', file, '-af', 'highpass=f=45', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '64k', join(OUT, name + '.mp3')]);
  lengths[name] = +(r.length / RATE).toFixed(5);
  console.log(name.padEnd(8), lengths[name] + ' s', loudness(join(OUT, name + '.mp3')) + ' LUFS', 'gain ' + gain.toFixed(2));
}
if (!only) writeFileSync(new URL('../../waterfront/street-music/lengths.json', import.meta.url), JSON.stringify({ pad: PAD, seconds: lengths }, null, 1) + '\n');
