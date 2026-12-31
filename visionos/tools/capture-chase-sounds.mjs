// The getaway's chase as the web game sounds it: missions/chase/index.js plays its three cues
// (missions/chase/sounds.mjs HONK, the hunter's double horn before a ram; SCREECH, tyres that slide; BUMP,
// metal on metal) through street-events/sound.js createSound at the hunter's place, the level carried
// down with distance (sound.js carry). As the end of a race's cues (capture-finish-sounds.mjs), they are
// a handful of WebAudio oscillators, a seeded noise buffer and swept biquad filters, which RealityKit and
// AVAudioEngine have nothing like; so they are taken from the game's own code in a browser: createSound
// plays each into an OfflineAudioContext "in the car" (no point: near 1, at the cue's own level), and
// what it renders is kept as short 32-bit float WAV files in
// visionos/FogCityVision/Resources/ChaseSounds/ with a record (chase-sounds.json). export-scene.mjs puts
// them in the scene's audio/chase with each cue's level; the drive core's 'street-sound' events name the
// cue and give its level as sound.js plays it (`score.level * near * gain`), so the app plays a clip at
// that level over the cue's own.
//
//   node visionos/tools/capture-chase-sounds.mjs           render and write the clips and the record
//   node visionos/tools/capture-chase-sounds.mjs --check   exit 1 if the game's chase cues, its cue player or a clip changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HONK, SCREECH, BUMP } from '../../waterfront/missions/chase/sounds.mjs';
import { SAMPLE_RATE, floatWav, floatSamplesOf, nodesOf, measureCue } from './capture-finish-sounds.mjs';

const root = new URL('../../', import.meta.url);
export const CHASE_DIR = new URL('visionos/FogCityVision/Resources/ChaseSounds/', root);
export const CHASE_FILE = new URL('chase-sounds.json', CHASE_DIR);
export const CHASE_FORMAT = 'fog-city-vision-chase-sounds';
export const CHASE_FORMAT_VERSION = 1;
/** The chase's cues (missions/chase/sounds.mjs), by their ids: a 'street-sound' event's `id`. */
export const CHASE_SCORES = Object.freeze([HONK, SCREECH, BUMP]);
export const CHASE_SOUNDS = Object.freeze(CHASE_SCORES.map((s) => s.id));
/** The game's files the clips are made from. */
const SOURCES = ['waterfront/missions/chase/sounds.mjs', 'waterfront/street-events/sound.js', 'waterfront/street-events/sounds.mjs',
  'waterfront/loop-sounds/voices.js', 'waterfront/loop-sounds/score.mjs'];
const TOOLS = ['visionos/tools/capture-chase-sounds.mjs', 'visionos/tools/chase-sounds-entry.mjs', 'visionos/tools/capture-finish-sounds.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the clips are made from: the game's chase cues and its cue player, the rate, and the tools. */
export function chaseSoundInputs() {
  return {
    ...Object.fromEntries(SOURCES.map((s) => [s, sha(readText(s))])),
    render: sha(JSON.stringify({ scores: CHASE_SOUNDS, rate: SAMPLE_RATE })),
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
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/chase-sounds-entry.mjs', root)), name: 'FogCityChaseSounds', formats: ['iife'], fileName: () => 'chase-sounds.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). The game's cue player plays one cue in the car, rendered. */
async function pageRender({ id, rate }) {
  const lib = window.FogCityChaseSounds;
  const score = [lib.HONK, lib.SCREECH, lib.BUMP].find((s) => s.id === id);
  const ctx = new OfflineAudioContext(1, Math.ceil(score.seconds * rate), rate);
  const made = { sources: 0, filters: 0, gains: 0, pans: 0 };
  const view = new Proxy(ctx, {
    get(target, key) {
      if (key === 'state') return 'running';
      if (key === 'createOscillator' || key === 'createBufferSource') return () => { made.sources++; return target[key](); };
      if (key === 'createBiquadFilter') return () => { made.filters++; return target.createBiquadFilter(); };
      if (key === 'createGain') return () => { made.gains++; return target.createGain(); };
      if (key === 'createStereoPanner' || key === 'createPanner') return () => { made.pans++; return target[key](); };
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  // (missions/chase/index.js: `sound.play(HONK, at)`; here at no point, so near 1: the cue at its own level)
  const sound = lib.createSound({ audio: () => ({ context: view, output: ctx.destination, audible: () => true }) }, { car: () => null });
  sound.play(score);
  const info = sound.info();
  const buffer = await ctx.startRendering();
  const samples = buffer.getChannelData(0);
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { samples: btoa(binary), made, played: info.played };
}

export async function captureChaseSounds({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'game.test') return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>chase sounds</title>', contentType: 'text/html' });
      if (url.pathname === '/assets/chase-sounds.js') return route.fulfill({ body: code, contentType: 'text/javascript' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ url: 'http://game.test/assets/chase-sounds.js' });
    const files = new Map(), clips = {};
    for (const score of CHASE_SCORES) {
      const got = await page.evaluate(pageRender, { id: score.id, rate: SAMPLE_RATE });
      const want = nodesOf(score);
      if (got.played !== 1 || got.made.sources !== want.sources || got.made.filters !== want.filters || got.made.gains !== want.gains || got.made.pans !== 0)
        throw new Error(`${score.id}: not the game's cue player (${JSON.stringify({ made: got.made, want, played: got.played })})`);
      const raw = Buffer.from(got.samples, 'base64'), samples = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
      const file = floatWav(samples, SAMPLE_RATE), m = measureCue(floatSamplesOf(file));
      if (!(m.peak > 0.01 && m.peak < 2) || !samples.every(Number.isFinite) || Math.abs(m.seconds - Math.ceil(score.seconds * SAMPLE_RATE) / SAMPLE_RATE) > 1e-9)
        throw new Error(`${score.id}: not a chase cue (${JSON.stringify({ ...m, seconds: score.seconds })})`);
      files.set(score.id + '.wav', file);
      clips[score.id] = {
        file: score.id + '.wav', level: score.level, seconds: score.seconds, parts: score.parts.length, nodes: got.made,
        sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE,
        ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])),
      };
      log(`${score.id}: level ${score.level}, ${score.parts.length} parts, ${got.made.sources} sources, ${got.made.filters} filters, ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}`);
    }
    const record = {
      format: CHASE_FORMAT, formatVersion: CHASE_FORMAT_VERSION,
      inputs: chaseSoundInputs(),
      source: 'waterfront/missions/chase/index.js: sound.play(HONK | SCREECH | BUMP, at) (street-events/sound.js createSound; rendered in the car, near 1)',
      rendered: { channels: 'mono', sample: '32-bit float', rate: SAMPLE_RATE, bus: 1 },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and clips, checked against each other; null when there is none. */
export function readChaseSounds() {
  if (!existsSync(CHASE_FILE)) return null;
  const record = JSON.parse(readFileSync(CHASE_FILE, 'utf8'));
  const files = new Map();
  for (const [id, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, CHASE_DIR);
    if (!existsSync(url)) throw new Error(`chase sounds: ${info.file} is missing (run node visionos/tools/capture-chase-sounds.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`chase sounds: ${info.file} is not the clip its record names (run node visionos/tools/capture-chase-sounds.mjs)`);
    files.set(id, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's chase makes now. */
export function chaseSoundsStale() {
  let sounds;
  try { sounds = readChaseSounds(); } catch (e) { return e.message; }
  if (!sounds) return 'no clips yet';
  if (sounds.record.format !== CHASE_FORMAT || sounds.record.formatVersion !== CHASE_FORMAT_VERSION) return 'another format';
  const now = chaseSoundInputs();
  const changed = Object.keys({ ...now, ...sounds.record.inputs }).filter((k) => now[k] !== sounds.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = CHASE_SOUNDS.filter((id) => !sounds.files.has(id));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = chaseSoundsStale();
    if (why) { console.error(`the chase sounds are stale (${why}): run node visionos/tools/capture-chase-sounds.mjs`); process.exit(1); }
    console.log(`chase sounds up to date (${Object.keys(readChaseSounds().record.clips).length} clips)`);
  } else {
    const { record, files } = await captureChaseSounds();
    mkdirSync(CHASE_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, CHASE_DIR), bytes);
    writeFileSync(CHASE_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(CHASE_DIR)} (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes)`);
  }
}
