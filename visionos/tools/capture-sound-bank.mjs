// The game's sound bank clips the headset plays as they are. Since Dec 24 the web game plays one
// recorded sound bank (waterfront/sound-bank.mjs: a single mono MP3 with silent dividers,
// sound-bank.json's table of [first frame, frames] at 48 kHz for each clip): the horn street-audio.js
// loops while it is held, the motor and asphalt loops drive-sound.mjs rolls under the cab, the
// 'pressure' loop car-sound.mjs plays under a race's NOS and the 'spray' it plays off a wet road, the
// race's start beeps (gridBeep) and the cues street-audio.js `effect()` plays. The app has no MP3
// slicer that is sure to cut where Chromium's does (decoders differ in the frames they drop at the
// start), so each clip is the bank decoded in a browser for a 48 kHz context, as the game decodes
// it, and sliced as soundBank() slices it (frames scaled to the context's rate, rounded), kept as
// a WAV file at full level, committed in visionos/FogCityVision/Resources/SoundBank/ with a record
// (sound-bank.json) of what each was cut from. export-scene.mjs gives the scene these; the levels
// and rates the game plays them at stay in the core and the kit.
//
//   node visionos/tools/capture-sound-bank.mjs           decode, slice and write the clips and the record
//   node visionos/tools/capture-sound-bank.mjs --check   exit 1 if the bank or this tool changed since, or a clip did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { wav, samplesOf } from './capture-contact-synth.mjs';
import { BANK_TABLE, BANK_CODE, bankTable } from './capture-door-sounds.mjs';

const root = new URL('../../', import.meta.url);
export const BANK_DIR = new URL('visionos/FogCityVision/Resources/SoundBank/', root);
export const BANK_FILE = new URL('sound-bank.json', BANK_DIR);
export const BANK_FORMAT = 'fog-city-vision-sound-bank';
export const BANK_FORMAT_VERSION = 1;
export const SAMPLE_RATE = 48000;
const TOOL = 'visionos/tools/capture-sound-bank.mjs';
/**
 * The clips the headset plays from the bank as they are: the horn (street-audio.js horn()), the
 * motor and road loops (drive-sound.mjs SoftElectricDrive), the NOS's pressure and the wet road's
 * spray (car-sound.mjs createCarSound: core/car-voice.mjs CAR_LOOPS), the race's start beeps
 * (sound-bank.mjs gridBeep) and the cues of street-audio.js effect() and raceChime().
 */
export const BANK_CLIPS = Object.freeze(['horn', 'motor', 'asphalt', 'pressure', 'spray', 'grid', 'reward', 'pickup', 'boost', 'finish']);
export const BANK_RECORDING = () => `public/audio/${bankTable().file}`;

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the clips are cut from: the bank's table, its code, its recording, the clips asked for, and this tool. */
export function soundBankInputs() {
  return {
    [BANK_TABLE]: sha(readText(BANK_TABLE)),
    [BANK_CODE]: sha(readText(BANK_CODE)),
    [BANK_RECORDING()]: sha(readFileSync(new URL(BANK_RECORDING(), root))),
    render: sha(JSON.stringify({ clips: BANK_CLIPS, rate: SAMPLE_RATE })),
    [TOOL]: sha(readText(TOOL)),
  };
}

/**
 * Runs in the page (no closures: Playwright sends the source). The bank decoded once
 * (window.__bank) for a context at `rate`, and one clip sliced from it as sound-bank.mjs slices it.
 */
async function pageSlice({ mp3, rate, start, size, frames }) {
  if (!window.__bank) {
    const bytes = Uint8Array.from(atob(mp3), (c) => c.charCodeAt(0));
    window.__bank = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes.buffer);
  }
  const data = window.__bank, scale = data.sampleRate / 48000;
  if (Math.abs(data.length - frames * scale) > .09 * data.sampleRate) throw new Error(`a truncated bank: ${data.length} frames`);
  const from = Math.round(start * scale), count = Math.round(size * scale);
  const clip = data.getChannelData(0).subarray(from, from + count);
  const pcm = new Int16Array(clip.length);
  let peak = 0, clipped = 0;
  for (let i = 0; i < clip.length; i++) {
    const v = clip[i];
    peak = Math.max(peak, Math.abs(v));
    if (Math.abs(v) > 1) clipped++;
    pcm[i] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  }
  const out = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < out.length; i += 0x8000) binary += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return { pcm: btoa(binary), frames: clip.length, bankFrames: data.length, channels: data.numberOfChannels, rate: data.sampleRate, peak, clipped };
}

/** How long and how loud a clip is. */
export function measureBankClip({ rate, samples }) {
  let peak = 0, total = 0;
  for (const v of samples) { total += v * v; peak = Math.max(peak, Math.abs(v)); }
  return { seconds: samples.length / rate, peak, rms: Math.sqrt(total / Math.max(1, samples.length)) };
}

export async function captureSoundBank({ log = console.log } = {}) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    const bank = bankTable(), mp3 = readFileSync(new URL(BANK_RECORDING(), root)).toString('base64');
    const files = new Map(), clips = {};
    let decoded = null;
    for (const id of BANK_CLIPS) {
      if (!bank.clips[id]) throw new Error(`the sound bank has no ${id}`);
      const [start, size] = bank.clips[id];
      const got = await page.evaluate(pageSlice, { mp3, rate: SAMPLE_RATE, start, size, frames: bank.frames });
      // The clip must be the bank's own slice: its table's length, from a whole decode, one channel, not clipped.
      if (got.frames !== size || got.rate !== SAMPLE_RATE || got.channels !== 1) throw new Error(`${id}: ${got.frames} frames at ${got.rate} Hz, ${got.channels} channels; the bank's ${size} at 48 kHz, mono`);
      if (got.clipped || !(got.peak > 0.01 && got.peak <= 1)) throw new Error(`${id}: peak ${got.peak}, ${got.clipped} samples clipped`);
      decoded = got.bankFrames;
      const file = wav(Buffer.from(got.pcm, 'base64'), SAMPLE_RATE), m = measureBankClip(samplesOf(file));
      files.set(`${id}.wav`, file);
      clips[id] = {
        file: `${id}.wav`, bank: [start, size], sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE,
        ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])),
      };
      log(`${id}: ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}`);
    }
    const record = {
      format: BANK_FORMAT, formatVersion: BANK_FORMAT_VERSION,
      inputs: soundBankInputs(),
      source: `${BANK_CODE} soundBank(), sliced from ${BANK_RECORDING()} by ${BANK_TABLE}`,
      rendered: { level: 1, channels: 'mono', rate: SAMPLE_RATE, bankFrames: decoded, tableFrames: bank.frames },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and clips, checked against each other; null when there is none. */
export function readSoundBank() {
  if (!existsSync(BANK_FILE)) return null;
  const record = JSON.parse(readFileSync(BANK_FILE, 'utf8'));
  const files = new Map();
  for (const [id, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, BANK_DIR);
    if (!existsSync(url)) throw new Error(`sound bank: ${info.file} is missing (run node ${TOOL})`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`sound bank: ${info.file} is not the clip its record names (run node ${TOOL})`);
    files.set(id, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are the bank's clips now. */
export function soundBankStale() {
  let bank;
  try { bank = readSoundBank(); } catch (e) { return e.message; }
  if (!bank) return 'no clips yet';
  if (bank.record.format !== BANK_FORMAT || bank.record.formatVersion !== BANK_FORMAT_VERSION) return 'another format';
  const now = soundBankInputs();
  const changed = Object.keys({ ...now, ...bank.record.inputs }).filter((k) => now[k] !== bank.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = BANK_CLIPS.filter((id) => !bank.files.has(id));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = soundBankStale();
    if (why) { console.error(`the sound bank's clips are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`the sound bank's clips are up to date (${BANK_CLIPS.length} clips)`);
  } else {
    const started = Date.now();
    const { record, files } = await captureSoundBank();
    mkdirSync(BANK_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, BANK_DIR), bytes);
    writeFileSync(BANK_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${files.size} clips (${Math.round([...files.values()].reduce((a, b) => a + b.length, 0) / 1024)} KB) and ${fileURLToPath(BANK_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
