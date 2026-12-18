#!/usr/bin/env node
// node scripts/audio/build-crash-clips.mjs
//
// Cuts the game's recorded crash clips (waterfront/contact-effects/crash-sounds.mjs) from the CC0
// Freesound recordings in scripts/audio/crash-sources/ (SOURCES.md there names each one) and
// writes public/audio/crash-*.{ogg,mp3}, mono 44.1 kHz, peak -3 dBFS. No network. Needs ffmpeg.
// Each clip is one or more layers: a cut of a recording (start and length in seconds of the
// source), played at `rate`, at `db`, `delay` seconds into the clip, through an optional filter.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SRC = join(ROOT, 'scripts', 'audio', 'crash-sources');
const OUT = join(ROOT, 'public', 'audio');

export const CLIPS = {
  // A real car hood slammed shut: the body knock without the latch click before it or the room after.
  'crash-bump-1': { seconds: 0.55, layers: [{ id: '329516', start: 0.265, length: 0.6, filter: 'lowpass=f=5200' }] },
  // A sheet-metal thud pitched down to panel size, with a plastic bumper crack on top.
  'crash-bump-2': { seconds: 0.6, layers: [
    { id: '321482', start: 0.183, length: 0.75, rate: 0.78 },
    { id: '385940', start: 0.155, length: 0.3, db: -9, filter: 'highpass=f=500' },
  ] },
  // Car metal crunching (film foley) over the hood's low body thud.
  'crash-crunch-1': { seconds: 0.6, layers: [
    { id: '675475', start: 0.14, length: 0.62, filter: 'lowpass=f=7000' },
    { id: '329516', start: 0.265, length: 0.5, db: -3, filter: 'lowpass=f=900' },
  ] },
  'crash-crunch-2': { seconds: 0.85, layers: [
    { id: '675475', start: 3.87, length: 0.7, filter: 'lowpass=f=7000' },
    { id: '321482', start: 0.183, length: 0.8, rate: 0.66, db: -2, filter: 'lowpass=f=1200' },
  ] },
  // A real car hitting a real car, recorded outside, with a later crunch as the panels settle.
  'crash-heavy': { seconds: 1.5, layers: [
    { id: '346299', start: 3.645, length: 1.5 },
    { id: '675475', start: 1.375, length: 0.5, db: -9, delay: 0.11, filter: 'lowpass=f=7000' },
  ] },
  // Glass breaking and falling.
  'crash-glass': { seconds: 0.55, layers: [{ id: '806423', start: 0.022, length: 0.6, filter: 'highpass=f=700' }] },
};

function build(name, clip) {
  const inputs = [], chains = [];
  clip.layers.forEach((l, i) => {
    inputs.push('-ss', String(l.start), '-t', String(l.length), '-i', join(SRC, l.id + '.mp3'));
    const steps = ['aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=mono'];
    if (l.rate) steps.push(`asetrate=${Math.round(44100 * l.rate)}`, 'aresample=44100');
    if (l.filter) steps.push(l.filter);
    steps.push(`volume=${l.db ?? 0}dB`, 'afade=t=in:d=0.002');
    if (l.delay) steps.push(`adelay=${Math.round(l.delay * 1000)}`);
    chains.push(`[${i}:a]${steps.join(',')}[l${i}]`);
  });
  const fade = Math.min(0.35, clip.seconds * 0.45);
  const mix = `${clip.layers.map((_, i) => `[l${i}]`).join('')}amix=inputs=${clip.layers.length}:normalize=0,volume=-10dB,highpass=f=30,atrim=0:${clip.seconds},afade=t=out:st=${(clip.seconds - fade).toFixed(3)}:d=${fade.toFixed(3)}:curve=qsin`;
  const wav = join(OUT, name + '.tmp.wav');
  const run = (args) => execFileSync('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  run([...inputs, '-filter_complex', chains.join(';') + ';' + mix + '[m]', '-map', '[m]', '-c:a', 'pcm_f32le', wav]);
  // Peak to -3 dBFS (the encoders overshoot a little): measure, then apply the gain.
  const stderr = execFileSync('sh', ['-c', `ffmpeg -nostdin -hide_banner -i "${wav}" -af volumedetect -f null - 2>&1`], { encoding: 'utf8' });
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(stderr)[1]);
  const gain = `volume=${(-3 - peak).toFixed(2)}dB`;
  run(['-i', wav, '-af', gain, '-ar', '44100', '-ac', '1', '-map_metadata', '-1', '-fflags', '+bitexact', '-c:a', 'libmp3lame', '-b:a', '96k', join(OUT, name + '.mp3')]);
  run(['-i', wav, '-af', gain, '-ar', '44100', '-ac', '1', '-map_metadata', '-1', '-fflags', '+bitexact', '-c:a', 'libvorbis', '-q:a', '4', join(OUT, name + '.ogg')]);
  execFileSync('rm', [wav]);
  console.log(`${name}: ${clip.seconds} s, source peak ${peak} dB`);
}

for (const [name, clip] of Object.entries(CLIPS)) build(name, clip);
