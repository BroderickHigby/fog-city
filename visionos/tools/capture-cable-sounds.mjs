// The cable cars as the web game sounds them (waterfront/cable-car/audio.js createCableAudio): the
// gripman's bell, the wheels' clatter over a crossing (four a car: each axle of each truck) and the
// cable's hum in its slot (one looped voice for the whole line). Since Dec 24 the game plays its sound
// bank's recordings for them (waterfront/sound-bank.mjs: 'bell', 'track' and the looped 'cable'), its
// old synthesis only the fallback until the bank has decoded. They are taken from the game's own code
// in a browser rather than played again here: the page serves the bank, waits for the game's own
// decoding and slicing, createCableAudio plays into an OfflineAudioContext and what it renders is
// kept as WAV files, committed in
// visionos/FogCityVision/Resources/CableSounds/ with a record (cable-sounds.json) of what they were
// made from. export-scene.mjs puts them in the scene (audio.cable); the app plays the bell and the
// clatter for the core's cable car sounds (DriveCore.cableCarSounds, the game's `events()`) and the
// hum at the game's earshot from the line.
//
// As rendered, with the listener on the source (the game's earshot gain 1; the app gives each its
// earshot as the game does, audio-rules.mjs), into the game's sound bus at 1, mono:
//   bell      one strike, the bank's bell at the 0.3 x 1.3 the game strikes it with (a ring of
//             `count` strikes is the app's to space 0.32 s apart, as frame() does)
//   clack-0   one wheel's burst, the bank's track clip at the 0.22 the game gives it (the app plays
//             it for each axle at the game's times)
//   hum       the hum at full earshot (the bank's cable loop at 0.13), one whole turn of its loop
//             taken after its level has settled, so it loops without a seam as the game loops it
// Two renders can differ in the last bit of a sample or two, so `--check` holds the clips to their
// record and the record to the game's files; it does not render again.
//
//   node visionos/tools/capture-cable-sounds.mjs           render and write the clips and the record
//   node visionos/tools/capture-cable-sounds.mjs --check   exit 1 if the game's cable car sounds changed since, or a clip did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { wav, samplesOf } from './capture-contact-synth.mjs';

const root = new URL('../../', import.meta.url);
export const CABLE_SOUNDS_DIR = new URL('visionos/FogCityVision/Resources/CableSounds/', root);
export const CABLE_SOUNDS_FILE = new URL('cable-sounds.json', CABLE_SOUNDS_DIR);
export const CABLE_SOUNDS_FORMAT = 'fog-city-vision-cable-sounds';
export const CABLE_SOUNDS_FORMAT_VERSION = 2;
export const SAMPLE_RATE = 48000;
/** The clatter's takes: the bank's one recording of a wheel's burst. */
export const CLACK_TAKES = 1;
/** The hum's loop: from when (s, once its level has settled), one turn of the bank's 'cable' clip. */
export const HUM = Object.freeze({ from: 1 });
/** audio.js frame(): a bell's strikes apart (s), at most four; the clatter's spacing: the axles 0.84 m apart, the trucks 4.7 m (at the car's speed, over 0.3 m/s only). */
export const CABLE_PLAY = Object.freeze({ strikeGap: 0.32, strikes: 4, axleM: 0.84, truckM: 4.7, clackMinV: 0.3 });
const AUDIO = 'waterfront/cable-car/audio.js';
const RULES = 'waterfront/cable-car/audio-rules.mjs';
const TOOLS = ['visionos/tools/capture-cable-sounds.mjs', 'visionos/tools/cable-sounds-entry.mjs'];
import { BANK_TABLE, BANK_CODE, bankTable } from './capture-door-sounds.mjs';
const BANK = () => `public/audio/${bankTable().file}`;

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the clips are made from: the game's cable car sounds and their earshot rules, the render, and this tool. */
export function cableSoundInputs() {
  return {
    [AUDIO]: sha(readText(AUDIO)),
    [RULES]: sha(readText(RULES)),
    [BANK_TABLE]: sha(readText(BANK_TABLE)),
    [BANK_CODE]: sha(readText(BANK_CODE)),
    [BANK()]: sha(readFileSync(new URL(BANK(), root))),
    render: sha(JSON.stringify({ rate: SAMPLE_RATE, takes: CLACK_TAKES, hum: HUM })),
    ...Object.fromEntries(TOOLS.map((t) => [t, sha(readText(t))])),
  };
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root),
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    // (the bundle's own address, where the game's sound bank finds its recording: an IIFE has no import.meta)
    define: { 'import.meta.url': JSON.stringify('http://game.test/assets/cable-sounds.js') },
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/cable-sounds-entry.mjs', root)), name: 'FogCityCableSounds', formats: ['iife'], fileName: () => 'cable-sounds.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/**
 * Runs in the page (no closures: Playwright sends the source). The game's cable car sounds play one
 * sound into an offline context, heard on its source, once the game's sound bank has decoded: `bell`
 * (one strike), `clack` (the first axle's burst: at the slowest speed the game clatters, the next axle
 * comes 2.8 s later, past the render) or `hum` (the line's hum at full earshot).
 */
async function pageRender({ sound, rate, seconds }) {
  const { createCableAudio, soundBank } = window.FogCityCableSounds;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
  const made = { oscillators: 0, sources: 0, filters: [] };
  const view = new Proxy(ctx, {
    get(target, key) {
      // (the game plays only into a running context: an offline one is suspended until it renders)
      if (key === 'state') return 'running';
      if (key === 'createOscillator') return () => { made.oscillators++; return target.createOscillator(); };
      if (key === 'createBufferSource') return () => { made.sources++; return target.createBufferSource(); };
      if (key === 'createBiquadFilter') return () => { const n = target.createBiquadFilter(); made.filters.push(n); return n; };
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  const audio = createCableAudio(view, bus);
  // (the audio asks for the bank as it is made: its clips are there once the game's decoding resolves)
  if (!(await soundBank(view).ready)) throw new Error('the sound bank never loaded');
  const clipFrames = Object.fromEntries([...soundBank(view).clips].map(([id, b]) => [id, b.length]));
  const base = { oscillators: made.oscillators, sources: made.sources, filters: made.filters.length };
  const listener = { x: 0, y: 0, z: 0 };
  if (sound === 'hum') audio.frame({ listener, events: [], track: 0 });
  else if (sound === 'bell') audio.frame({ listener, events: [{ kind: 'bell', x: 0, y: 0, z: 0, count: 1 }], track: Infinity });
  else audio.frame({ listener, events: [{ kind: 'clack', x: 0, y: 0, z: 0, v: 0.30001 }], track: Infinity });
  const asked = { oscillators: made.oscillators - base.oscillators, sources: made.sources - base.sources, filters: made.filters.slice(base.filters).map((f) => [f.type, f.frequency.value, f.Q.value]) };
  // (the hum's voice is made with the audio: silent until frame() turns it up, then held there)
  const buffer = await ctx.startRendering();
  const samples = buffer.getChannelData(0);
  const pcm = new Int16Array(samples.length);
  let peak = 0, clipped = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    peak = Math.max(peak, Math.abs(v));
    if (Math.abs(v) > 1) clipped++;
    pcm[i] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { pcm: btoa(binary), peak, clipped, asked, info: audio.info(), clipFrames };
}

/** What a clip sounds like, in numbers: how long, how loud. */
export function measureClip({ rate, samples }) {
  let peak = 0, total = 0;
  for (const v of samples) { total += v * v; peak = Math.max(peak, Math.abs(v)); }
  return { seconds: samples.length / rate, peak, rms: Math.sqrt(total / Math.max(1, samples.length)) };
}

/** Trim a rendered clip's silence after it, keeping 20 ms. */
function trim(pcm) {
  let last = pcm.length / 2 - 1;
  while (last > 0 && Math.abs(pcm.readInt16LE(2 * last)) < 2) last--;
  return pcm.subarray(0, 2 * Math.min(pcm.length / 2, last + 1 + Math.round(0.02 * SAMPLE_RATE)));
}

export async function captureCableSounds({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'game.test') return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>cable car sounds</title>', contentType: 'text/html' });
      if (url.pathname === '/assets/cable-sounds.js') return route.fulfill({ body: code, contentType: 'text/javascript' });
      if (url.pathname === `/city-assets/audio/${bankTable().file}`) return route.fulfill({ body: readFileSync(new URL(BANK(), root)), contentType: 'audio/mpeg' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ url: 'http://game.test/assets/cable-sounds.js' });
    const files = new Map(), clips = {};
    const table = bankTable().clips, loop = table.cable[1];
    const take = async (name, sound, seconds, check) => {
      const got = await page.evaluate(pageRender, { sound, rate: SAMPLE_RATE, seconds });
      // (the bank as the game sliced it: every clip its table's length)
      for (const [id, [, frames]] of Object.entries(table)) if (got.clipFrames[id] !== frames) throw new Error(`the bank's ${id} has ${got.clipFrames[id]} frames, its table ${frames}`);
      check(got.asked, got.info);
      let pcm = Buffer.from(got.pcm, 'base64');
      if (sound === 'hum') pcm = pcm.subarray(2 * HUM.from * SAMPLE_RATE, 2 * (HUM.from * SAMPLE_RATE + loop));
      else pcm = trim(pcm);
      const file = wav(pcm, SAMPLE_RATE), m = measureClip(samplesOf(file));
      if (got.clipped || !(m.peak > 0.005 && m.peak < 0.999)) throw new Error(`${name}: not a cable car sound (${JSON.stringify({ ...m, clipped: got.clipped })})`);
      files.set(`${name}.wav`, file);
      clips[name] = {
        file: `${name}.wav`, sound, clip: { bell: 'bell', clack: 'track', hum: 'cable' }[sound], filters: got.asked.filters.map(([type, f, q]) => [type, Number(f.toFixed(2)), Number(q.toFixed(3))]),
        sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE,
        ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])),
      };
      log(`${name}: ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(4)}, rms ${m.rms.toFixed(5)}`);
    };
    // (the bell: frame() strikes once for a count of 1, the bank's bell and nothing synthesised)
    await take('bell', 'bell', table.bell[1] / SAMPLE_RATE + 0.1, (a, info) => { if (a.oscillators !== 0 || a.sources !== 1 || a.filters.length || info.bells !== 1) throw new Error(`bell: not the game's strike (${JSON.stringify(a)})`); });
    for (let k = 0; k < CLACK_TAKES; k++) {
      await take(`clack-${k}`, 'clack', table.track[1] / SAMPLE_RATE + 0.1, (a, info) => {
        // (frame() starts four bursts for a clatter; at 0.3 m/s the second comes at 2.8 s, past this render)
        if (a.sources !== 4 || a.filters.length || a.oscillators || info.clacks !== 1) throw new Error(`clack: not the game's clatter (${JSON.stringify(a)})`);
      });
    }
    // (the hum: the bank's loop asked for, its synthesised voice held silent)
    await take('hum', 'hum', HUM.from + loop / SAMPLE_RATE + 0.1, (a, info) => { if (a.sources !== 1 || a.oscillators || !(info.hum === 0)) throw new Error(`hum: not the game's hum (${JSON.stringify(a)}, ${JSON.stringify(info)})`); });
    const record = {
      format: CABLE_SOUNDS_FORMAT, formatVersion: CABLE_SOUNDS_FORMAT_VERSION,
      inputs: cableSoundInputs(),
      source: `${AUDIO} createCableAudio frame()`,
      rendered: { channels: 'mono', rate: SAMPLE_RATE, bus: 1, heard: 'on the source (earshot gain 1)' },
      play: CABLE_PLAY,
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

export function readCableSounds() {
  if (!existsSync(CABLE_SOUNDS_FILE)) return null;
  const record = JSON.parse(readFileSync(CABLE_SOUNDS_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, CABLE_SOUNDS_DIR);
    if (!existsSync(url)) throw new Error(`cable car sounds: ${info.file} is missing (run node visionos/tools/capture-cable-sounds.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`cable car sounds: ${info.file} is not the clip its record names (run node visionos/tools/capture-cable-sounds.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's cable car sounds make now. */
export function cableSoundsStale() {
  let sounds;
  try { sounds = readCableSounds(); } catch (e) { return e.message; }
  if (!sounds) return 'no clips yet';
  if (sounds.record.format !== CABLE_SOUNDS_FORMAT || sounds.record.formatVersion !== CABLE_SOUNDS_FORMAT_VERSION) return 'another format';
  const now = cableSoundInputs();
  const changed = Object.keys({ ...now, ...sounds.record.inputs }).filter((k) => now[k] !== sounds.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const want = ['bell', 'hum', ...Array.from({ length: CLACK_TAKES }, (_, k) => `clack-${k}`)];
  const missing = want.filter((clip) => !sounds.files.has(clip));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = cableSoundsStale();
    if (why) { console.error(`the cable car sounds are stale (${why}): run node visionos/tools/capture-cable-sounds.mjs`); process.exit(1); }
    console.log(`cable car sounds up to date (${Object.keys(readCableSounds().record.clips).length} clips)`);
  } else {
    const { record, files } = await captureCableSounds();
    mkdirSync(CABLE_SOUNDS_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, CABLE_SOUNDS_DIR), bytes);
    writeFileSync(CABLE_SOUNDS_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(CABLE_SOUNDS_DIR)} (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes)`);
  }
}
