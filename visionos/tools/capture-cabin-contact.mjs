// The recorded kerb and crash clips, and the sound bank's landing, cone and splash, as the driver hears them. Inside the cab the web game's impact
// voice (waterfront/contact-effects/voices.js, `shade(tone, inCar)`) puts every strike through a
// lowpass, "the panels muffle the high end", and the headset's seat is that view's seat (the game's
// 'bonnet' camera; the footsteps are rendered as heard from it too). A RealityKit playback
// controller has a gain and a speed but no filter, so each recording is put through that lowpass in
// a browser's Web Audio, the filter set as the game's own voice sets it inside the cab (read from
// voices.js in Node, not copied), and kept as a WAV file, committed in
// visionos/FogCityVision/Resources/CabinContact/ with a record (cabin-contact.json) of what each was
// made from. export-scene.mjs gives the scene these in place of the recordings as they are; the
// drive core's 'sound' events name them as before. Since Dec 24 the game's recordings are its
// sound bank's (waterfront/sound-bank.mjs: one MP3, decoded once and sliced into clips by frame
// with the table in sound-bank.json; the old one-file-a-clip recordings only for an old offline
// cache), so each clip is the bank decoded and sliced as the game's own code slices it.
//
// As rendered: mono (the bank is one channel; the headset places the sound), decoded for a 48 kHz
// context as the browser decodes it for the game, at full level, filtered at the recording's own speed. The game
// filters after a layer's playback rate, so where the app plays a layer faster or slower the
// filter's corner moves with it (the plans' rates run 0.8 to 1.3: 2.4 to 3.9 kHz for its 3 kHz; a real
// jump's thud under a landing, kerb-sounds.mjs jumpThud, plays the drop and the clunk at 0.48 to 0.62,
// so there the corner falls to 1.4 to 1.9 kHz: a deep thud a shade duller than the game's).
// Each render is checked sample by sample against the Web Audio specification's lowpass. Two
// renders can differ in the last bit of a sample or two, so `--check` holds the clips to their
// record and the record to the game's files; it does not render again.
//
//   node visionos/tools/capture-cabin-contact.mjs           render and write the clips and the record
//   node visionos/tools/capture-cabin-contact.mjs --check   exit 1 if the game's voices or recordings changed since, or a clip did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CONTACT_CLIPS } from '../core/drive-core.mjs';
import { wav, samplesOf } from './capture-contact-synth.mjs';
import { createImpactVoices } from '../../waterfront/contact-effects/voices.js';

const root = new URL('../../', import.meta.url);
export const CABIN_DIR = new URL('visionos/FogCityVision/Resources/CabinContact/', root);
export const CABIN_FILE = new URL('cabin-contact.json', CABIN_DIR);
export const CABIN_FORMAT = 'fog-city-vision-cabin-contact';
export const CABIN_FORMAT_VERSION = 2;
export const SAMPLE_RATE = 48000;
const VOICES = 'waterfront/contact-effects/voices.js';
const TOOL = 'visionos/tools/capture-cabin-contact.mjs';
import { BANK_TABLE, BANK_CODE, bankTable } from './capture-door-sounds.mjs';
/** The game's recording of the contact clips: its sound bank's one MP3 (street-audio.js plays the bank's clips by name). */
export const recordingOf = () => `public/audio/${bankTable().file}`;

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** A Web Audio context that makes no sound: every node takes the calls voices.js makes and remembers what it feeds. */
function quietContext() {
  const started = [];
  const param = (v = 0) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (extra = {}) => {
    const n = { out: null, connect(to) { n.out = to; }, disconnect() {}, ...extra };
    return n;
  };
  const ctx = {
    sampleRate: SAMPLE_RATE,
    currentTime: 0,
    createBuffer: (ch, n) => ({ duration: n / SAMPLE_RATE, getChannelData: () => new Float32Array(n) }),
    createGain: () => node({ gain: param(1) }),
    createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBiquadFilter: () => node({ type: '', frequency: param(), Q: param(), gain: param() }),
    createStereoPanner: () => node({ pan: param() }),
    createOscillator: () => node({ type: '', frequency: param(), start() {}, stop() {} }),
    createBufferSource: () => {
      const s = node({ buffer: null, loop: false, playbackRate: param(1), start() { started.push(s); }, stop() {} });
      return s;
    },
  };
  return { ctx, started };
}

/**
 * The filter the game's impact voice puts a recording through inside the cab: { type, frequency, Q }
 * as voices.js sets it, for a kerb strike's recording and for the underbody loop (the same, or this throws).
 */
export function cabinShade() {
  const { ctx, started } = quietContext();
  const samples = new Map(CONTACT_CLIPS.map((clip) => [clip, { clip, duration: 0.5 }]));
  const voices = createImpactVoices(ctx, {}, { samples });
  const of = (tone) => ({ type: tone.type, frequency: tone.frequency.value, Q: tone.Q.value });
  // (a kerb strike: the clip's own gain -> the voice's sum -> its tone)
  voices.hit({ kind: 'curb', level: 1, gain: 1, speed: 6, pan: 0, behind: false }, 0, { inCar: true });
  const struck = started.find((s) => s.buffer?.clip);
  if (!struck) throw new Error("the game's voice played no recording for a kerb strike");
  const strike = of(struck.out.out.out);
  // (the underbody loop: the source -> its tone)
  voices.scrape({ key: 'floor', speed: 4, pressure: 0.5, gain: 1, pan: 0, behind: false }, 0, { inCar: true });
  const loop = started.find((s) => s.buffer?.clip === 'underbody-scrape' && s.loop);
  if (!loop) throw new Error("the game's voice played no underbody loop");
  const scrape = of(loop.out);
  if (JSON.stringify(strike) !== JSON.stringify(scrape)) throw new Error(`the strike and the loop are muffled differently: ${JSON.stringify({ strike, scrape })}`);
  if (strike.type !== 'lowpass' || !(strike.frequency > 500 && strike.frequency < 12000)) throw new Error(`not a lowpass inside the cab: ${JSON.stringify(strike)}`);
  return strike;
}

/** What the clips are made from: the game's voices, its recordings, the filter, the rate, and this tool. */
export function cabinInputs() {
  return {
    [VOICES]: sha(readText(VOICES)),
    [BANK_TABLE]: sha(readText(BANK_TABLE)),
    [BANK_CODE]: sha(readText(BANK_CODE)),
    [recordingOf()]: sha(readFileSync(new URL(recordingOf(), root))),
    render: sha(JSON.stringify({ clips: CONTACT_CLIPS, rate: SAMPLE_RATE, shade: cabinShade() })),
    [TOOL]: sha(readText(TOOL)),
  };
}

/**
 * How bright a clip is: the energy of its sample-to-sample steps over twice its energy (0 for a
 * steady level, 1 for white noise; most of it is the high end). Muffling lowers it.
 */
/** Below this a recording has next to no high end to lose (brightness). */
export const DULL = 0.002;
export function brightness(samples) {
  let e = 0, d = 0;
  for (let i = 0; i < samples.length; i++) {
    e += samples[i] * samples[i];
    if (i) d += (samples[i] - samples[i - 1]) ** 2;
  }
  return e > 0 ? d / (2 * e) : 0;
}

/**
 * Runs in the page (no closures: Playwright sends the source). One clip of the sound bank, as it is
 * and through the cab's lowpass: the bank decoded once (window.__bank) and sliced as
 * sound-bank.mjs soundBank() slices it (frames scaled to the context's rate, rounded).
 */
async function pageRender({ mp3, rate, shade, start, size, frames }) {
  if (!window.__bank) {
    const bytes = Uint8Array.from(atob(mp3), (c) => c.charCodeAt(0));
    window.__bank = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes.buffer);
  }
  const data = window.__bank, scale = data.sampleRate / 48000;
  if (Math.abs(data.length - frames * scale) > .09 * data.sampleRate) throw new Error(`a truncated bank: ${data.length} frames`);
  const from = Math.round(start * scale), count = Math.round(size * scale);
  const decoded = new OfflineAudioContext(1, 1, rate).createBuffer(1, count, data.sampleRate);
  decoded.copyToChannel(data.getChannelData(0).subarray(from, from + count), 0);
  const length = decoded.length + Math.round(0.05 * rate);
  const render = async (filtered) => {
    const ctx = new OfflineAudioContext(1, length, rate);
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    if (filtered) {
      const tone = ctx.createBiquadFilter();
      tone.type = shade.type;
      tone.frequency.value = shade.frequency;
      tone.Q.value = shade.Q;
      src.connect(tone);
      tone.connect(ctx.destination);
    } else src.connect(ctx.destination);
    src.start(0);
    return (await ctx.startRendering()).getChannelData(0);
  };
  const plain = await render(false), heard = await render(true);
  // (the specification's lowpass, the Audio EQ Cookbook's with Q in decibels, run over the plain render)
  const w0 = (2 * Math.PI * shade.frequency) / rate, alpha = Math.sin(w0) / (2 * Math.pow(10, shade.Q / 20)), cos = Math.cos(w0);
  const b0 = (1 - cos) / 2, b1 = 1 - cos, b2 = (1 - cos) / 2, a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, worst = 0, peak = 0, clipped = 0;
  const pcm = new Int16Array(heard.length);
  for (let i = 0; i < heard.length; i++) {
    const x = plain[i], y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    worst = Math.max(worst, Math.abs(y - heard[i]));
    peak = Math.max(peak, Math.abs(heard[i]));
    if (Math.abs(heard[i]) > 1) clipped++;
    pcm[i] = Math.round(Math.max(-1, Math.min(1, heard[i])) * 32767);
  }
  const out = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < out.length; i += 0x8000) binary += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return { pcm: btoa(binary), plain: Array.from(plain), channels: data.numberOfChannels, seconds: decoded.duration, bankFrames: data.length, worst, peak, clipped };
}

export async function captureCabinContact({ log = console.log } = {}) {
  const shade = cabinShade();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    const files = new Map(), clips = {};
    const bank = bankTable(), mp3 = readFileSync(new URL(recordingOf(), root)).toString('base64');
    for (const clip of CONTACT_CLIPS) {
      if (!bank.clips[clip]) throw new Error(`the sound bank has no ${clip}`);
      const [start, size] = bank.clips[clip];
      const got = await page.evaluate(pageRender, { mp3, rate: SAMPLE_RATE, shade, start, size, frames: bank.frames });
      if (got.seconds * SAMPLE_RATE !== size) throw new Error(`${clip}: ${got.seconds * SAMPLE_RATE} frames, the bank's ${size}`);
      let pcm = Buffer.from(got.pcm, 'base64');
      // (trim the silence after the sound, keeping 20 ms)
      let last = pcm.length / 2 - 1;
      while (last > 0 && Math.abs(pcm.readInt16LE(2 * last)) < 4) last--;
      pcm = pcm.subarray(0, 2 * Math.min(pcm.length / 2, last + 1 + Math.round(0.02 * SAMPLE_RATE)));
      const file = wav(pcm), heard = samplesOf(file).samples;
      const before = brightness(Float32Array.from(got.plain)), after = brightness(heard);
      // The clip must be the recording as the game's lowpass leaves it: the specification's filter
      // to a part in ten thousand, as long as the recording, not clipped, and duller than it was.
      if (got.worst > 1e-4) throw new Error(`${clip}: the browser's filter is not the specification's lowpass (${got.worst})`);
      if (got.clipped || !(got.peak > 0.01 && got.peak < 1)) throw new Error(`${clip}: peak ${got.peak}, ${got.clipped} samples clipped`);
      const seconds = heard.length / SAMPLE_RATE;
      if (seconds < got.seconds * 0.5 || seconds > got.seconds + 0.08) throw new Error(`${clip}: ${seconds} s of a ${got.seconds} s recording`);
      // (a recording with next to no high end, as the bank's kerb climbs are, stays where it was: the
      // WAV's last bit is all the change there is)
      if (!(after < before) && !(before < DULL && after < before * 1.1)) throw new Error(`${clip}: not duller (${before} to ${after})`);
      files.set(clip + '.wav', file);
      clips[clip] = {
        file: clip + '.wav', sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE, channels: got.channels, bank: [start, size],
        recordingSeconds: Number(got.seconds.toFixed(5)), seconds: Number(seconds.toFixed(5)), peak: Number(got.peak.toFixed(5)),
        brightness: { recording: Number(before.toFixed(5)), heard: Number(after.toFixed(5)) }, specWorst: Number(got.worst.toExponential(2)),
      };
      log(`${clip}: ${got.channels === 1 ? 'mono' : got.channels + ' channels'}, ${seconds.toFixed(3)} s, peak ${got.peak.toFixed(3)}, brightness ${before.toFixed(4)} -> ${after.toFixed(4)}`);
    }
    const record = {
      format: CABIN_FORMAT, formatVersion: CABIN_FORMAT_VERSION,
      inputs: cabinInputs(),
      shade, source: `${VOICES} shade(tone, inCar), as its impact voice plays a recording inside the cab`,
      rendered: { level: 1, channels: 'mono', rate: SAMPLE_RATE },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and clips, checked against each other; null when there is none. */
export function readCabinContact() {
  if (!existsSync(CABIN_FILE)) return null;
  const record = JSON.parse(readFileSync(CABIN_FILE, 'utf8'));
  const files = new Map();
  for (const [clip, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, CABIN_DIR);
    if (!existsSync(url)) throw new Error(`cabin contact: ${info.file} is missing (run node ${TOOL})`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`cabin contact: ${info.file} is not the clip its record names (run node ${TOOL})`);
    files.set(clip, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's voices and recordings make now. */
export function cabinContactStale() {
  let cabin;
  try { cabin = readCabinContact(); } catch (e) { return e.message; }
  if (!cabin) return 'no clips yet';
  if (cabin.record.format !== CABIN_FORMAT || cabin.record.formatVersion !== CABIN_FORMAT_VERSION) return 'another format';
  const now = cabinInputs();
  const changed = Object.keys({ ...now, ...cabin.record.inputs }).filter((k) => now[k] !== cabin.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = CONTACT_CLIPS.filter((clip) => !cabin.files.has(clip));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = cabinContactStale();
    if (why) { console.error(`the contact clips as heard in the cab are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`the contact clips as heard in the cab are up to date (${CONTACT_CLIPS.length} clips)`);
  } else {
    const started = Date.now();
    const { record, files } = await captureCabinContact();
    mkdirSync(CABIN_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, CABIN_DIR), bytes);
    writeFileSync(CABIN_FILE, JSON.stringify(record, null, 1) + '\n');
    const bytes = [...files.values()].reduce((a, b) => a + b.length, 0);
    console.log(`wrote ${files.size} clips (${Math.round(bytes / 1024)} KB) and ${fileURLToPath(CABIN_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
