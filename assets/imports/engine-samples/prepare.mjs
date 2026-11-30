#!/usr/bin/env node
// Builds the recorded engine loop sets (public/audio/engine/) from the CC0 recordings listed in
// manifest.json. For each loop: decode the source (two microphones of the same take are mixed),
// measure the engine speed over the chosen window from the firing frequency, warp the window so
// the firing phase advances at one constant rate (the loop holds one exact engine speed), cut a
// whole number of 720 degree engine cycles with the overhang crossfaded into the head (seamless
// wrap), match the microphone's tone to the set, level it by K-weighted loudness, check it (clicks,
// seam, true engine speed and its spread), and encode Ogg Opus and an MP3 fallback, each with a
// copy of the loop's tail before it and its head after it, so a decoder's start delay never
// breaks the loop (loopStartS..loopEndS is always one whole, seamless turn).
//
//   node assets/imports/engine-samples/prepare.mjs [--raw <dir with fs-<id>/preview-hq.mp3>] [--only four,v8-high]
//
// Raw downloads stay out of git (raw/ is ignored); manifest.json records each one's URL and hash.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  RATE, decode, trackCycle, followLine, smoothTrack, warpToConstant, cutLoop, loudnessDb, highpass, lowpass, circular,
  loopChecks, measureLoop, envelope, smoothCurve, firFromCurve, convolveCircular, wav,
} from './lib.mjs';

const BASE = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.resolve(BASE, '../../..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const RAW = path.resolve(arg('raw', path.join(BASE, 'raw')));
const ONLY = arg('only', null)?.split(',');
const OUT = path.join(REPO, 'public/audio/engine');
const WORK = arg('work', null);
const acquired = JSON.parse(fs.readFileSync(path.join(BASE, 'manifest.json'), 'utf8'));
const bySound = Object.fromEntries(acquired.files.map((f) => [f.soundId, f]));

/** Seconds of the loop copied before and after it in each file (covers any decoder start delay). */
const MARGIN_S = 0.06;

// ---------------------------------------------------------------------------------------------
// The plan. A loop: load 'on' (pulling) or 'off' (closed throttle / no load); src: [[soundId,
// gain]] mixed sample-aligned (only microphones of one take); from..to: the source window (s);
// track: 'cycle' (steady: the cycle tracker within a third of `rpm`) or a harmonic line followed
// from an anchor ({ at, order }: the line at `order` x rpm/60); mic: the tone match applied
// ('d6', '4062' or none for a two-microphone blend); maxS: the longest loop kept.
// ---------------------------------------------------------------------------------------------
export const SETS = {
  four: {
    label: 'Inline four, 2.3 litre, sixteen valves (dynamometer)',
    cylinders: 4, idleRpm: 900, redlineRpm: 7000,
    loops: [
      { load: 'off', rpm: 1040, src: [['162515', 1], ['162516', 1]], from: 0.4, to: 8.0, track: 'cycle', maxS: 3.2 },
      { load: 'off', rpm: 2430, src: [['162518', 1], ['162519', 1]], from: 0.3, to: 3.8, track: 'cycle', maxS: 2.4 },
      { load: 'off', rpm: 6300, src: [['162521', 1], ['162522', 1]], from: 0.15, to: 1.85, track: 'cycle', maxS: 1.4 },
      { load: 'on', rpm: 1290, src: [['162506', 1], ['162507', 1]], from: 0.15, to: 1.8, track: 'cycle', maxS: 1.4, deriveOff: true },
      { load: 'on', rpm: 1700, src: [['162504', 1]], from: 6.62, to: 7.12, track: { at: 6.85, order: 2 }, mic: 'd6', maxS: 0.5, deriveOff: true },
      { load: 'on', rpm: 2150, src: [['162504', 1]], from: 5.95, to: 6.45, track: { at: 6.2, order: 2 }, mic: 'd6', maxS: 0.5 },
      { load: 'on', rpm: 2557, src: [['162509', 1], ['162510', 1]], from: 0.3, to: 4.6, track: 'cycle', maxS: 2.4 },
      { load: 'on', rpm: 3400, src: [['162504', 1]], from: 3.95, to: 4.5, track: { at: 4.2, order: 2 }, mic: 'd6', maxS: 0.5, deriveOff: true },
      { load: 'on', rpm: 4500, src: [['162502', 1]], from: 1.22, to: 1.75, track: { at: 1.5, order: 2 }, mic: '4062', maxS: 0.45, deriveOff: true },
      { load: 'on', rpm: 6208, src: [['162512', 1], ['162513', 1]], from: 0.15, to: 1.55, track: 'cycle', maxS: 1.3 },
    ],
  },
  // One clean recording of a flat-plane V8 revved standing still, a stereo recorder above the
  // engine. Its slow revs give steady loops to 2,800 rpm and the top of one blip 4,300; the
  // closed-throttle loops over idle are derived from the pulling ones (see deriveOff). The
  // free revs carry little load, so 'on' here is an open throttle without road load.
  v8: {
    label: 'Flat-plane V8, 3.6 litre (standing, free revs)',
    cylinders: 8, idleRpm: 1000, redlineRpm: 8500,
    loops: [
      { load: 'off', rpm: 1080, src: [['241083', 1]], from: 20.4, to: 26.0, track: 'cycle', maxS: 3.0 },
      { load: 'on', rpm: 1640, src: [['241083', 1]], from: 12.45, to: 13.95, track: 'cycle', maxS: 1.2, deriveOff: true },
      { load: 'on', rpm: 2380, src: [['241083', 1]], from: 14.95, to: 15.7, track: 'cycle', maxS: 0.6, deriveOff: true },
      { load: 'on', rpm: 2770, src: [['241083', 1]], from: 7.45, to: 8.2, track: 'cycle', maxS: 0.6, deriveOff: true },
      { load: 'on', rpm: 4300, src: [['241083', 1]], from: 8.52, to: 8.78, track: 'cycle', maxS: 0.25, deriveOff: true },
    ],
  },
};

// ---------------------------------------------------------------------------------------------

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const decoded = new Map();
function source(id) {
  if (!decoded.has(id)) {
    const rec = bySound[id];
    if (!rec) throw new Error(`sound ${id} is not in manifest.json`);
    const file = path.join(RAW, rec.rawPath);
    const b = fs.readFileSync(file);
    if (sha(b) !== rec.sha256) throw new Error(`${rec.rawPath}: hash differs from manifest.json`);
    decoded.set(id, highpass(decode(file), 25, 0.707, 2));
  }
  return decoded.get(id);
}
function mix(src) {
  const parts = src.map(([id, g]) => [source(id), g]);
  const n = Math.min(...parts.map(([x]) => x.length));
  const out = new Float32Array(n);
  // Equal K-weighted share per microphone, so a close exhaust microphone does not bury the other.
  for (const [x, g] of parts) {
    const share = g / 10 ** (loudnessDb(x.subarray(0, n)) / 20);
    for (let i = 0; i < n; i++) out[i] += x[i] * share;
  }
  return out;
}

/** Firing-rate track (Hz) over [from, to] for a loop spec. */
function firingTrack(x, spec, cyl) {
  const pad = 0.25, from = Math.max(0, spec.from - pad), to = Math.min(x.length / RATE, spec.to + pad);
  if (spec.track === 'cycle') {
    const tr = trackCycle(x, { rpmMin: spec.rpm / 1.15, rpmMax: spec.rpm * 1.15, cylinders: cyl, from, to, hop: 480 });
    return smoothTrack(tr.map((f) => ({ t: f.t, hz: (f.rpm * cyl) / 120 })), 9, 9);
  }
  const { at, order, n = 4096 } = spec.track;
  const line = followLine(x, { from, to, anchorT: at, anchorHz: (spec.rpm / 60) * order, n });
  return smoothTrack(line.map((f) => ({ t: f.t, hz: ((f.hz / order) * 60 * cyl) / 120 })), 7, 15);
}

/** The K-weighted loudness a loop is set to: louder with engine speed, a closed throttle 7 dB down. */
export function targetLoudness(load, rpm, set) {
  const rev = Math.max(0, Math.min(1, Math.log(rpm / set.idleRpm) / Math.log(set.redlineRpm / set.idleRpm)));
  return load === 'on' ? -21 + 6 * rev : -28 + 5 * rev;
}

function encode(samples, file, codec) {
  const tmp = file + '.tmp.wav';
  fs.writeFileSync(tmp, wav(samples));
  const enc = codec === 'opus'
    ? ['-c:a', 'libopus', '-b:a', '56k', '-vbr', 'on', '-application', 'audio', '-frame_duration', '20']
    : ['-c:a', 'libmp3lame', '-b:a', '80k'];
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-threads', '1', '-i', tmp, '-map_metadata', '-1', '-ac', '1', '-ar', '48000', ...enc, '-fflags', '+bitexact', '-flags:a', '+bitexact', file]);
  fs.rmSync(tmp);
  const b = fs.readFileSync(file);
  return { bytes: b.length, sha256: sha(b) };
}

/**
 * A loop from one microphone is matched to the set's tone: the target is the smoothed envelope of
 * the set's blended (two-microphone) loops of the same load, interpolated at this loop's engine
 * speed on a log scale; the correction is smoothed over about an octave and held within 15 dB.
 */
function toneMatch(loop, load, rpm, refs) {
  const same = refs.filter((r) => r.load === load).sort((a, b) => a.rpm - b.rpm);
  const norm = (e) => { const m = e.slice(10, 42).reduce((s, v) => s + v, 0) / 32; return e.map((v) => v - m); };
  let lo = same[0], hi = same[same.length - 1];
  for (let i = 0; i + 1 < same.length; i++) if (same[i].rpm <= rpm && same[i + 1].rpm >= rpm) { lo = same[i]; hi = same[i + 1]; }
  const u = hi.rpm > lo.rpm ? Math.max(0, Math.min(1, Math.log(rpm / lo.rpm) / Math.log(hi.rpm / lo.rpm))) : 0;
  const target = norm(lo.env).map((v, i) => v * (1 - u) + norm(hi.env)[i] * u);
  const own = norm(envelope(loop, true));
  return firFromCurve(smoothCurve(target.map((v, i) => v - own[i]), 7, 15));
}

function build(setId, set) {
  const refs = [], derived = [];
  const dir = path.join(OUT, setId);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  if (WORK) { fs.rmSync(path.join(WORK, setId), { recursive: true, force: true }); fs.mkdirSync(path.join(WORK, setId), { recursive: true }); }
  const cyl = set.cylinders, loops = [];
  // Blended (reference) loops first, so the single-microphone loops can be matched to them.
  for (const spec of [...set.loops.filter((l) => !l.mic), ...set.loops.filter((l) => l.mic)]) {
    const x = mix(spec.src);
    const track = firingTrack(x, spec, cyl);
    const inWin = track.filter((f) => f.t >= spec.from && f.t <= spec.to);
    const meanHz = inWin.reduce((s, f) => s + f.hz, 0) / inWin.length;
    const spanCents = 1200 * Math.log2(Math.max(...inWin.map((f) => f.hz)) / Math.min(...inWin.map((f) => f.hz)));
    const held = warpToConstant(x, track, spec.from, spec.to, meanHz);
    const cycleS = cyl / meanHz;
    const heldS = held.length / RATE;
    // As many whole cycles as fit with a quarter of the loop (at least two cycles) left to crossfade.
    const fadeCycles = Math.max(2, Math.round((Math.min(spec.maxS, heldS * 0.78) / cycleS) * 0.25));
    const cycles = Math.max(2, Math.floor(Math.min(spec.maxS / cycleS, (heldS - 0.02) / cycleS - fadeCycles - 0.4)));
    let { loop, lengthS, correlation, fadeS } = cutLoop(held, cycleS, cycles, fadeCycles, cyl);
    loop = circular(loop, (y) => lowpass(highpass(y, 32, 0.707, 2), 15500));
    if (spec.mic) loop = convolveCircular(loop, toneMatch(loop, spec.load, (120 * cycles) / (loop.length / RATE), refs));
    const rpm = (120 * cycles) / lengthS;
    const target = targetLoudness(spec.load, rpm, set);
    let gain = 10 ** ((target - loudnessDb(loop)) / 20);
    let peak = 0;
    for (const v of loop) peak = Math.max(peak, Math.abs(v));
    if (peak * gain > 0.89) gain = 0.89 / peak; // -1 dBFS ceiling
    for (let i = 0; i < loop.length; i++) loop[i] *= gain;
    const checks = loopChecks(loop);
    const measured = measureLoop(loop, rpm, cyl);
    const name = `${spec.load}-${Math.round(rpm)}`;
    // The file: tail margin, the loop, head margin (all one circular signal).
    const m = Math.round(MARGIN_S * RATE), n = loop.length, file = new Float32Array(n + 2 * m);
    for (let i = 0; i < file.length; i++) file[i] = loop[(((i - m) % n) + n) % n];
    const ogg = encode(file, path.join(dir, name + '.ogg'), 'opus');
    const mp3 = encode(file, path.join(dir, name + '.mp3'), 'mp3');
    if (WORK) { fs.mkdirSync(path.join(WORK, setId), { recursive: true }); fs.writeFileSync(path.join(WORK, setId, name + '.wav'), wav(loop)); }
    const rec = {
      name, load: spec.load, rpm: +rpm.toFixed(1), measuredRpm: Math.round(measured.rpm), spreadCents: +measured.spreadCents.toFixed(1),
      files: { ogg: `audio/engine/${setId}/${name}.ogg`, mp3: `audio/engine/${setId}/${name}.mp3` },
      loopStartS: MARGIN_S, loopEndS: +(MARGIN_S + n / RATE).toFixed(6), lengthS: +(n / RATE).toFixed(4), cycles,
      loudnessDb: +loudnessDb(loop).toFixed(2), peakDb: +(20 * Math.log10(loop.reduce((m, v) => Math.max(m, Math.abs(v)), 0))).toFixed(2),
      clicks: checks.clicks, seamStepRatio: +checks.seamStepRatio.toFixed(3), seamHfDb: +checks.seamHfDb.toFixed(2),
      seamCorrelation: +correlation.toFixed(3), fadeS: +fadeS.toFixed(4), sourceSpanCents: +spanCents.toFixed(1),
      bytes: { ogg: ogg.bytes, mp3: mp3.bytes }, sha256: { ogg: ogg.sha256, mp3: mp3.sha256 },
      source: { sounds: spec.src.map(([id]) => id), fromS: spec.from, toS: spec.to, mic: spec.mic ?? (spec.src.length > 1 ? 'blend' : 'as recorded') },
    };
    loops.push(rec);
    if (!spec.mic) refs.push({ load: spec.load, rpm, env: envelope(loop, true) });
    if (spec.deriveOff) derived.push({ spec, loop: Float32Array.from(loop), rpm, cycles, rec });
    console.error(`${setId} ${name}: ${rec.lengthS}s ${cycles} cycles, measured ${rec.measuredRpm} rpm (spread ${rec.spreadCents} c, source span ${rec.sourceSpanCents} c), clicks ${rec.clicks}, seam ${rec.seamStepRatio} / ${rec.seamHfDb} dB, r ${rec.seamCorrelation}`);
  }
  // Closed-throttle loops where no recording holds that speed: the pulling loop, matched to the
  // tone of the set's real closed-throttle loops (interpolated by engine speed) and set to the
  // closed-throttle loudness. Marked `derived`.
  for (const { spec, loop: onLoop, rpm, cycles, rec: onRec } of derived) {
    let loop = convolveCircular(onLoop, toneMatch(onLoop, 'off', rpm, refs));
    const gain = Math.min(10 ** ((targetLoudness('off', rpm, set) - loudnessDb(loop)) / 20), 0.89 / loop.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9));
    for (let i = 0; i < loop.length; i++) loop[i] *= gain;
    const checks = loopChecks(loop), measured = measureLoop(loop, rpm, cyl);
    const name = `off-${Math.round(rpm)}`;
    const m = Math.round(MARGIN_S * RATE), n = loop.length, file = new Float32Array(n + 2 * m);
    for (let i = 0; i < file.length; i++) file[i] = loop[(((i - m) % n) + n) % n];
    const ogg = encode(file, path.join(dir, name + '.ogg'), 'opus');
    const mp3 = encode(file, path.join(dir, name + '.mp3'), 'mp3');
    if (WORK) fs.writeFileSync(path.join(WORK, setId, name + '.wav'), wav(loop));
    loops.push({
      ...onRec, name, load: 'off', derived: `from ${onRec.name}: tone matched to the real closed-throttle loops`, measuredRpm: Math.round(measured.rpm), spreadCents: +measured.spreadCents.toFixed(1),
      files: { ogg: `audio/engine/${setId}/${name}.ogg`, mp3: `audio/engine/${setId}/${name}.mp3` },
      loudnessDb: +loudnessDb(loop).toFixed(2), peakDb: +(20 * Math.log10(loop.reduce((mm, v) => Math.max(mm, Math.abs(v)), 0))).toFixed(2),
      clicks: checks.clicks, seamStepRatio: +checks.seamStepRatio.toFixed(3), seamHfDb: +checks.seamHfDb.toFixed(2),
      bytes: { ogg: ogg.bytes, mp3: mp3.bytes }, sha256: { ogg: ogg.sha256, mp3: mp3.sha256 },
    });
    console.error(`${setId} ${name} (derived): measured ${Math.round(measured.rpm)} rpm, clicks ${checks.clicks}, seam ${checks.seamStepRatio.toFixed(3)}`);
  }
  const authors = [...new Set(loops.flatMap((l) => l.source.sounds.map((id) => bySound[id].author)))];
  const onTop = Math.max(...loops.filter((l) => l.load === 'on').map((l) => l.rpm));
  return {
    id: setId, label: set.label, cylinders: cyl, idleRpm: set.idleRpm, redlineRpm: set.redlineRpm,
    // The highest engine speed the loops carry (the top pulling loop pitched up a fifth of itself).
    maxRpm: Math.round(onTop * 1.2), loops,
    credit: authors.map((a) => {
      const recs = acquired.files.filter((f) => f.author === a);
      return { author: a, licence: recs[0].licence, pages: [...new Set(loops.flatMap((l) => l.source.sounds).filter((id) => bySound[id].author === a).map((id) => bySound[id].page))] };
    }),
    bytes: { ogg: loops.reduce((s, l) => s + l.bytes.ogg, 0), mp3: loops.reduce((s, l) => s + l.bytes.mp3, 0) },
  };
}

const manifestPath = path.join(OUT, 'manifest.json');
const old = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { sets: {} };
const out = { schema: 1, note: 'Recorded engine loop sets, built by assets/imports/engine-samples/prepare.mjs. Each loop holds one engine speed (rpm) at one load; loopStartS..loopEndS is one seamless turn.', sets: { ...old.sets } };
for (const [id, set] of Object.entries(SETS)) {
  if (ONLY && !ONLY.includes(id)) continue;
  out.sets[id] = build(id, set);
  out.sets[id].loops.sort((a, b) => (a.load === b.load ? a.rpm - b.rpm : a.load < b.load ? -1 : 1));
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(manifestPath, JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify(Object.fromEntries(Object.entries(out.sets).map(([k, s]) => [k, { loops: s.loops.length, ogg: s.bytes.ogg, mp3: s.bytes.mp3 }]))));
