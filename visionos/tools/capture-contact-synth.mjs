// The sounds the web game has no recording for, which it synthesises in Web Audio
// (waterfront/contact-effects/voices.js): a street sign or a cone going over (RECIPES.cone), the
// splash of the cab going into the bay (RECIPES.splash, main.js streetAudio.waterBurst), and the
// grind of the cab sliding along a wall, a car, a streetcar or a post (synthScrape) with the knock
// of a touch inside it (RECIPES.knock).
// JavaScriptCore has no Web Audio, so the sound is taken from the game's own code in a browser
// rather than made again here: createImpactVoices plays the recipe into an OfflineAudioContext,
// the knock once for each step of the strike's speed the recipe hears (drive-core.mjs
// CONTACT_SYNTH), the splash once at the speed the game gives it (SPLASH), and what it renders
// is kept as short WAV files, committed in visionos/FogCityVision/Resources/ContactSynth/ with a
// record (contact-synth.json) of what they were made from. export-scene.mjs puts them among the
// scene's contact sounds; a 'sound' event of the drive core names the one to play.
//
// As rendered: the voice at full level, inside the cab's muffling as the driver hears it (the
// recordings are muffled the same way, capture-cabin-contact.mjs), its master at 1 (the app has no
// master make-up; the recordings and this keep the balance the game gives them), before the pan
// (the headset places the sound). Two renders can
// differ in the last bit of a sample or two, so `--check` holds the clips to their record and the
// record to the game's files; it does not render again.
//
//   node visionos/tools/capture-contact-synth.mjs           render and write the clips and the record
//   node visionos/tools/capture-contact-synth.mjs --check   exit 1 if the game's voices changed since, or a clip did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CONTACT_SYNTH, CONTACT_VOICE, SYNTH_CLIPS, RENDERED_CLIPS, SPLASH, GRIND, GRIND_CLIPS, KNOCK_CLIPS } from '../core/drive-core.mjs';

const root = new URL('../../', import.meta.url);
export const SYNTH_DIR = new URL('visionos/FogCityVision/Resources/ContactSynth/', root);
export const SYNTH_FILE = new URL('contact-synth.json', SYNTH_DIR);
export const SYNTH_FORMAT = 'fog-city-vision-contact-synth';
export const SYNTH_FORMAT_VERSION = 1;
export const SAMPLE_RATE = 48000;
/** How the game's voice is asked to play it (see the top of this file). */
export const RENDER = Object.freeze({ level: 1, inCar: true, makeup: 1 });
const VOICES = 'waterfront/contact-effects/voices.js';
const TOOLS = ['visionos/tools/capture-contact-synth.mjs', 'visionos/tools/contact-synth-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/**
 * The grind's loops: rendered from `settle` s after the scrape starts (its level rises at a time
 * constant of 0.03 s), `loop` s long, the next `crossfade` s folded over the start.
 */
export const GRIND_RENDER = Object.freeze({ settle: 0.5, loop: 1.25, crossfade: 0.08 });
/**
 * The knock's throws: the speed handed to the voice seeds its dice (voices.js voice: the seed is the
 * speed times 997, mixed with the count of voices started), and the knock's band is
 * `900 + 500 * rand()`: these four put it at 962, 1087, 1212 and 1338 Hz, across its range.
 */
export const KNOCK_THROWS = Object.freeze([2.301, 0.359, 1.007, 1.654]);

/** The speed each step's clip is rendered at: the middle of the speeds that round to it. */
export const stepSpeed = (step) => (step / CONTACT_SYNTH.steps) * CONTACT_SYNTH.speed;

/** What the clips are made from: the game's voices, the steps the core names, and this tool. */
export function synthInputs() {
  return {
    [VOICES]: sha(read(VOICES)),
    steps: sha(JSON.stringify({ kind: CONTACT_SYNTH.kind, speed: CONTACT_SYNTH.speed, steps: CONTACT_SYNTH.steps, clips: SYNTH_CLIPS, rate: SAMPLE_RATE })),
    splash: sha(JSON.stringify({ kind: SPLASH.kind, speed: SPLASH.speed, clip: SPLASH.clip })),
    grind: sha(JSON.stringify({ materials: GRIND.materials, speeds: GRIND.speeds, boost: GRIND.boost, clips: GRIND_CLIPS, render: GRIND_RENDER, knocks: KNOCK_CLIPS, throws: KNOCK_THROWS, kind: GRIND.knockKind })),
    ...Object.fromEntries(TOOLS.map((t) => [t, sha(read(t))])),
  };
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root),
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/contact-synth-entry.mjs', root)), name: 'FogCityContactSynth', formats: ['iife'], fileName: () => 'contact-synth.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). One strike of `kind` at `speed`, rendered. */
async function pageRender({ kind, speed, rate, level, inCar, makeup }) {
  const { createImpactVoices } = window.FogCityContactSynth;
  const event = { kind, level, gain: level, pan: 0, behind: false, speed };
  const play = (ctx) => {
    const voices = createImpactVoices(ctx, ctx.destination, { makeup });
    const voice = voices.hit(event, 0, { inCar });
    if (!voice) throw new Error(`the game's voices played nothing for a ${kind}`);
    return { voice, info: voices.info() };
  };
  // (a first voice only to learn how long the recipe sounds: the voices seed their own noise, so the second is the same)
  const length = play(new OfflineAudioContext(2, rate / 10, rate)).voice.end + 0.05;
  const ctx = new OfflineAudioContext(2, Math.ceil(length * rate), rate);
  const { voice, info } = play(ctx);
  const buffer = await ctx.startRendering();
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  // before the pan: a centred voice is in both ears at cos(45°)
  const pcm = new Int16Array(left.length);
  let peak = 0, clipped = 0, apart = 0;
  for (let i = 0; i < left.length; i++) {
    const v = (left[i] + right[i]) / Math.SQRT2;
    peak = Math.max(peak, Math.abs(v));
    apart = Math.max(apart, Math.abs(left[i] - right[i]));
    if (Math.abs(v) > 1) clipped++;
    pcm[i] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { pcm: btoa(binary), peak, clipped, apart, end: voice.end, level: voice.level, kind: voice.kind, played: info.recorded.played, started: info.started };
}

/** Runs in the page: the voice fed one steady scrape (voices.js scrape), rendered; mono samples, before the pan, as float32. */
async function pageGrind({ material, speed, rate, seconds, inCar, makeup }) {
  const { createImpactVoices } = window.FogCityContactSynth;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const voices = createImpactVoices(ctx, ctx.destination, { makeup });
  voices.scrape({ material, key: 'render', speed, pressure: 1, gain: 1, pulse: 0, pan: 0, behind: false, distance: 0 }, 0, { inCar });
  const info = voices.info();
  const buffer = await ctx.startRendering();
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const mono = new Float32Array(left.length);
  let apart = 0;
  for (let i = 0; i < left.length; i++) {
    mono[i] = (left[i] + right[i]) / Math.SQRT2;
    apart = Math.max(apart, Math.abs(left[i] - right[i]));
  }
  const bytes = new Uint8Array(mono.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { samples: btoa(binary), apart, scraping: info.scraping, started: info.started, played: info.recorded.played };
}

/**
 * A loop from a steady render: `loop` seconds from `settle`, the `crossfade` seconds after it folded
 * over its start (equal power: the grind is noise), so its end runs on into its start. 16-bit PCM.
 */
export function foldLoop(samples, rate = SAMPLE_RATE, { settle, loop, crossfade } = GRIND_RENDER) {
  const from = Math.round(settle * rate), n = Math.round(loop * rate), x = Math.round(crossfade * rate);
  if (samples.length < from + n + x) throw new Error('the render is too short for the loop');
  const pcm = new Int16Array(n);
  let clipped = 0;
  for (let i = 0; i < n; i++) {
    let v = samples[from + i];
    if (i < x) {
      const a = (Math.PI / 2) * (i / x);
      v = v * Math.sin(a) + samples[from + n + i] * Math.cos(a);
    }
    if (Math.abs(v) > 1) clipped++;
    pcm[i] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  }
  return { pcm: Buffer.from(pcm.buffer), clipped };
}

/** 16-bit mono PCM as a WAV file. */
export function wav(pcm, rate = SAMPLE_RATE) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** A WAV file of this tool's making as samples in -1...1. */
export function samplesOf(file) {
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WAVE' || file.readUInt16LE(20) !== 1 || file.readUInt16LE(22) !== 1 || file.readUInt16LE(34) !== 16)
    throw new Error('not a 16-bit mono PCM WAV');
  const n = file.readUInt32LE(40) / 2, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = file.readInt16LE(44 + 2 * i) / 32767;
  return { rate: file.readUInt32LE(24), samples: out };
}

/** What a clip sounds like, in numbers: how long, how loud, and where its energy lies in time and pitch. */
export function measure({ rate, samples }) {
  const energy = (from, to) => { let e = 0; for (let i = Math.max(0, Math.round(from * rate)); i < Math.min(samples.length, Math.round(to * rate)); i++) e += samples[i] * samples[i]; return e; };
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const seconds = samples.length / rate, total = energy(0, seconds);
  // (zero crossings a second, halved: the pitch a struck hollow thing is heard at, roughly)
  let crossings = 0;
  const knock = Math.min(samples.length, Math.round(0.1 * rate));
  for (let i = 1; i < knock; i++) if ((samples[i - 1] < 0) !== (samples[i] < 0)) crossings++;
  return { seconds, peak, rms: Math.sqrt(total / samples.length), knockShare: energy(0, 0.11) / total, skitterShare: energy(0.11, seconds) / total, knockHz: crossings / 2 / (knock / rate) };
}

/** Zero crossings a second, halved, over a whole clip: roughly where a band of noise sits. */
export function crossingHz({ rate, samples }) {
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) if ((samples[i - 1] < 0) !== (samples[i] < 0)) crossings++;
  return crossings / 2 / (samples.length / rate);
}

export async function captureContactSynth({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    await page.addScriptTag({ content: code });
    const files = new Map(), clips = {};
    for (let step = 0; step <= CONTACT_SYNTH.steps; step++) {
      const name = CONTACT_SYNTH.clip(step), speed = stepSpeed(step);
      const got = await page.evaluate(pageRender, { kind: CONTACT_SYNTH.kind, speed, rate: SAMPLE_RATE, ...RENDER });
      let pcm = Buffer.from(got.pcm, 'base64');
      // (trim the silence after the last grain, keeping 20 ms)
      let last = pcm.length / 2 - 1;
      while (last > 0 && Math.abs(pcm.readInt16LE(2 * last)) < 4) last--;
      pcm = pcm.subarray(0, 2 * Math.min(pcm.length / 2, last + 1 + Math.round(0.02 * SAMPLE_RATE)));
      const file = wav(pcm), m = measure(samplesOf(file));
      // The clip must be what the game means: one synthesised voice of that kind at full level, no
      // recording under it, a knock and then the skitter, not clipped, the same in both ears before the pan.
      if (got.kind !== CONTACT_SYNTH.kind || got.started !== 1 || Object.keys(got.played).length || Math.abs(got.level - RENDER.level) > 1e-9) throw new Error(`${name}: not the game's synthesised voice alone (${JSON.stringify({ ...got, pcm: undefined })})`);
      if (got.clipped || got.apart > 1e-6 || !(m.peak > 0.05 && m.peak < 0.999 && m.seconds > 0.3 && m.seconds < 1.5 && m.knockShare > 0.5)) throw new Error(`${name}: not a knock (${JSON.stringify({ ...m, clipped: got.clipped, apart: got.apart })})`);
      files.set(name + '.wav', file);
      clips[name] = { file: name + '.wav', step, speed, sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE, ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])) };
      log(`${name}: ${speed} m/s, ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}, knock ${Math.round(m.knockHz)} Hz, ${(100 * m.skitterShare).toFixed(1)}% of it the skitter`);
    }
    // The splash of a cab going into the bay (main.js streetAudio.waterBurst: the voices' 'splash' at
    // the speed it names), at the voice's full level as the game levels a splash: the kind has no gain
    // of its own in voices.js KIND_GAIN, so the clip carries the voice's other-kind gain and a 'sound'
    // event plays it at the event's level alone.
    {
      if (SPLASH.kind in CONTACT_VOICE.kindGain) throw new Error('a splash has a kind gain of its own now: the clip and the event would both carry it');
      const got = await page.evaluate(pageRender, { kind: SPLASH.kind, speed: SPLASH.speed, rate: SAMPLE_RATE, ...RENDER });
      let pcm = Buffer.from(got.pcm, 'base64');
      let last = pcm.length / 2 - 1;
      while (last > 0 && Math.abs(pcm.readInt16LE(2 * last)) < 4) last--;
      pcm = pcm.subarray(0, 2 * Math.min(pcm.length / 2, last + 1 + Math.round(0.02 * SAMPLE_RATE)));
      const file = wav(pcm), m = measure(samplesOf(file)), name = SPLASH.clip;
      if (got.kind !== SPLASH.kind || got.started !== 1 || Object.keys(got.played).length || Math.abs(got.level - RENDER.level * CONTACT_VOICE.otherGain) > 1e-6) throw new Error(`${name}: not the game's synthesised voice alone (${JSON.stringify(got.played)})`);
      if (got.clipped || got.apart > 1e-6 || !(m.peak > 0.05 && m.peak < 0.999 && m.seconds > 0.4 && m.seconds < 2)) throw new Error(`${name}: not a splash (${JSON.stringify({ ...m, clipped: got.clipped, apart: got.apart })})`);
      files.set(name + '.wav', file);
      clips[name] = { file: name + '.wav', kind: SPLASH.kind, speed: SPLASH.speed, sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE, ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])) };
      log(`${name}: ${SPLASH.speed} m/s, ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}`);
    }
    // The grind: each material's loop at each step's speed, as the voice plays a steady scrape at
    // full gain and pressure inside the cab (its level there is GRIND.level of that scrape).
    for (const material of GRIND.materials) {
      for (let step = 0; step < GRIND.speeds.length; step++) {
        const name = GRIND.clip(material, step), speed = GRIND.speeds[step];
        const seconds = GRIND_RENDER.settle + GRIND_RENDER.loop + GRIND_RENDER.crossfade + 0.02;
        const got = await page.evaluate(pageGrind, { material, speed, rate: SAMPLE_RATE, seconds, inCar: RENDER.inCar, makeup: RENDER.makeup });
        // (GRIND.boost louder than the voice: the level is linear here, under the limiter's threshold)
        const raw = new Float32Array(new Uint8Array(Buffer.from(got.samples, 'base64')).buffer).map((v) => v * GRIND.boost);
        const { pcm, clipped } = foldLoop(raw);
        const file = wav(pcm), m = measure(samplesOf(file));
        // (one grind of that material, no knock and no recording in it, the same in both ears before the pan)
        if (got.scraping !== material || got.started !== 0 || Object.keys(got.played).length) throw new Error(`${name}: not the game's grind alone (${JSON.stringify({ ...got, samples: undefined })})`);
        if (clipped || got.apart > 1e-6 || !(m.peak > 0.02 && m.peak < 0.999 && m.rms > 0.004 && Math.abs(m.seconds - GRIND_RENDER.loop) < 1e-3)) throw new Error(`${name}: not a grind (${JSON.stringify({ ...m, clipped, apart: got.apart })})`);
        const level = GRIND.boost * GRIND.level({ material, speed, pressure: 1, gain: 1 });
        files.set(name + '.wav', file);
        clips[name] = { file: name + '.wav', material, step, speed, level: Number(level.toFixed(6)), loop: true, sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE, seconds: m.seconds, peak: Number(m.peak.toFixed(5)), rms: Number(m.rms.toFixed(5)), hz: Number(crossingHz(samplesOf(file)).toFixed(1)) };
        log(`${name}: ${speed} m/s, level ${level.toFixed(3)}, ${m.seconds.toFixed(3)} s loop, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}, ${Math.round(clips[name].hz)} crossings a second, halved`);
      }
    }
    // The knock inside a grind (voices.js synthScrape: `hit({ kind: 'knock', level: 1, gain, … })`), at
    // full level, at each throw: the kind has no gain of its own either, so the clip carries the
    // other-kind gain and a 'sound' event plays it at the knock's gain alone.
    if (GRIND.knockKind in CONTACT_VOICE.kindGain) throw new Error('a knock has a kind gain of its own now: the clip and the event would both carry it');
    for (let n = 0; n < KNOCK_CLIPS.length; n++) {
      const name = KNOCK_CLIPS[n], speed = KNOCK_THROWS[n];
      const got = await page.evaluate(pageRender, { kind: GRIND.knockKind, speed, rate: SAMPLE_RATE, ...RENDER });
      let pcm = Buffer.from(got.pcm, 'base64');
      let last = pcm.length / 2 - 1;
      while (last > 0 && Math.abs(pcm.readInt16LE(2 * last)) < 4) last--;
      pcm = pcm.subarray(0, 2 * Math.min(pcm.length / 2, last + 1 + Math.round(0.02 * SAMPLE_RATE)));
      const file = wav(pcm), m = measure(samplesOf(file));
      if (got.kind !== GRIND.knockKind || got.started !== 1 || Object.keys(got.played).length || Math.abs(got.level - RENDER.level * CONTACT_VOICE.otherGain) > 1e-6) throw new Error(`${name}: not the game's synthesised voice alone (${JSON.stringify(got.played)})`);
      if (got.clipped || got.apart > 1e-6 || !(m.peak > 0.05 && m.peak < 0.999 && m.seconds > 0.03 && m.seconds < 0.4)) throw new Error(`${name}: not a knock (${JSON.stringify({ ...m, clipped: got.clipped, apart: got.apart })})`);
      files.set(name + '.wav', file);
      clips[name] = { file: name + '.wav', kind: GRIND.knockKind, throw: n, speed, sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE, ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])) };
      log(`${name}: thrown at ${speed}, ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}, knock ${Math.round(m.knockHz)} Hz`);
    }
    const record = {
      format: SYNTH_FORMAT, formatVersion: SYNTH_FORMAT_VERSION,
      inputs: synthInputs(),
      kind: CONTACT_SYNTH.kind, rendered: { ...RENDER, channels: 'mono, before the pan' },
      grind: { ...GRIND_RENDER, speeds: GRIND.speeds, pressure: 1, gain: 1, boost: GRIND.boost, knockThrows: KNOCK_THROWS },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and clips, checked against each other; null when there is none. */
export function readContactSynth() {
  if (!existsSync(SYNTH_FILE)) return null;
  const record = JSON.parse(readFileSync(SYNTH_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, SYNTH_DIR);
    if (!existsSync(url)) throw new Error(`contact synth: ${info.file} is missing (run node visionos/tools/capture-contact-synth.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`contact synth: ${info.file} is not the clip its record names (run node visionos/tools/capture-contact-synth.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's voices make now. */
export function contactSynthStale() {
  let synth;
  try { synth = readContactSynth(); } catch (e) { return e.message; }
  if (!synth) return 'no clips yet';
  if (synth.record.format !== SYNTH_FORMAT || synth.record.formatVersion !== SYNTH_FORMAT_VERSION) return 'another format';
  const now = synthInputs();
  const changed = Object.keys({ ...now, ...synth.record.inputs }).filter((k) => now[k] !== synth.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = RENDERED_CLIPS.filter((clip) => !synth.files.has(clip));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = contactSynthStale();
    if (why) { console.error(`the synthesised contact clips are stale (${why}): run node visionos/tools/capture-contact-synth.mjs`); process.exit(1); }
    console.log(`synthesised contact clips up to date (${Object.keys(readContactSynth().record.clips).length} clips)`);
  } else {
    const { record, files } = await captureContactSynth();
    mkdirSync(SYNTH_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, SYNTH_DIR), bytes);
    writeFileSync(SYNTH_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(SYNTH_DIR)} (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes)`);
  }
}
