// The end of a race as the web game sounds it: waterfront/finish/index.js plays the place's score
// (look.mjs finishLook: TRIUMPH for first, PODIUM for second and third, HOME for the rest: brass
// calls in D major over a crowd's bands of noise) through street-events/sound.js createSound, "in the
// car" (no point, so no carry), on the game's sound bus. Its voices (loop-sounds/voices.js) are a
// handful of WebAudio oscillators, a seeded noise buffer, biquad filters with swept cutoffs and
// envelopes; RealityKit and AVAudioEngine have nothing like them, so the three cues are taken from the
// game's own code in a browser rather than shaped again here: createSound plays each into an
// OfflineAudioContext (voices.js: "Works on any BaseAudioContext, so an OfflineAudioContext renders the
// very same cue"), and what it renders is kept as short WAV files, committed in
// visionos/FogCityVision/Resources/FinishSounds/ with a record (finish-sounds.json) of what they were
// made from and how many of the game's nodes each cue made. export-scene.mjs puts them in the scene's
// audio/finish; the drive core's 'finish-show' event names the one to play (`score`).
//
// As rendered: mono (the voices have no pan), into the game's bus at 1 with the cue's own level (the
// app plays them in the car beside its race chimes, at the level of its other sounds). TRIUMPH's whole
// chord peaks over 1 there (1.21: six detuned saws at 0.62 of 0.34 over the crowd), which the game's
// bus (BUS_LEVEL, 0.48) and its limiter take down (mix.mjs, menu-starts/grid.js openRadio); so the
// clips are kept as 32-bit float WAV, as rendered, never clipped. The noise is voices.js's own fixed
// seed, so two renders differ at most in the last bit of a sample; `--check` holds the clips to their
// record and the record to the game's files; it does not render again.
//
//   node visionos/tools/capture-finish-sounds.mjs           render and write the clips and the record
//   node visionos/tools/capture-finish-sounds.mjs --check   exit 1 if the game's finish, its cue player or a clip changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { TRIUMPH, PODIUM, HOME } from '../../waterfront/finish/look.mjs';
import { voicesOf } from '../../waterfront/loop-sounds/score.mjs';

const root = new URL('../../', import.meta.url);
export const FINISH_DIR = new URL('visionos/FogCityVision/Resources/FinishSounds/', root);
export const FINISH_FILE = new URL('finish-sounds.json', FINISH_DIR);
export const FINISH_FORMAT = 'fog-city-vision-finish-sounds';
export const FINISH_FORMAT_VERSION = 1;
export const SAMPLE_RATE = 48000;
/** The scores of the end of a race (look.mjs), by their ids: the 'finish-show' event's `score`. */
export const FINISH_SCORES = Object.freeze([TRIUMPH, PODIUM, HOME]);
export const FINISH_SOUNDS = Object.freeze(FINISH_SCORES.map((s) => s.id));
/** The game's files the clips are made from. */
const SOURCES = ['waterfront/finish/look.mjs', 'waterfront/finish/index.js', 'waterfront/street-events/sound.js', 'waterfront/street-events/sounds.mjs',
  'waterfront/loop-sounds/voices.js', 'waterfront/loop-sounds/score.mjs'];
const TOOLS = ['visionos/tools/capture-finish-sounds.mjs', 'visionos/tools/finish-sounds-entry.mjs'];
/** The line of finish/index.js that plays the place's score (a test holds it). */
export const PLAY_LINE = 'sound.play(look.score);';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the clips are made from: the game's finish and its cue player, the rate, and this tool. */
export function finishSoundInputs() {
  return {
    ...Object.fromEntries(SOURCES.map((s) => [s, sha(readText(s))])),
    render: sha(JSON.stringify({ scores: FINISH_SOUNDS, rate: SAMPLE_RATE })),
    ...Object.fromEntries(TOOLS.map((t) => [t, sha(readText(t))])),
  };
}

/** A mono 32-bit float WAV file (WAVE_FORMAT_IEEE_FLOAT) of these samples. */
export function floatWav(samples, rate = SAMPLE_RATE) {
  const data = Buffer.from(new Float32Array(samples).buffer), header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(3, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(32, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** A float WAV file of this tool's making as its samples. */
export function floatSamplesOf(file) {
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WAVE' || file.readUInt16LE(20) !== 3 || file.readUInt16LE(22) !== 1 || file.readUInt16LE(34) !== 32)
    throw new Error('not a 32-bit float mono WAV');
  const n = file.readUInt32LE(40) / 4, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = file.readFloatLE(44 + 4 * i);
  return { rate: file.readUInt32LE(24), samples: out };
}

/** How many of each node voices.js makes for a score: per part an envelope (and a filter if it has one), per voice a source; one gain for the cue. */
export function nodesOf(score) {
  return {
    sources: score.parts.reduce((n, p) => n + (p.wave === 'noise' ? 1 : voicesOf(p)), 0),
    filters: score.parts.filter((p) => p.filter).length,
    gains: 1 + score.parts.length,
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
      lib: { entry: fileURLToPath(new URL('visionos/tools/finish-sounds-entry.mjs', root)), name: 'FogCityFinishSounds', formats: ['iife'], fileName: () => 'finish-sounds.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). The game's cue player plays one score in the car, rendered. */
async function pageRender({ id, rate }) {
  const lib = window.FogCityFinishSounds;
  const score = [lib.TRIUMPH, lib.PODIUM, lib.HOME].find((s) => s.id === id);
  const ctx = new OfflineAudioContext(1, Math.ceil(score.seconds * rate), rate);
  const made = { sources: 0, filters: 0, gains: 0, pans: 0 };
  const view = new Proxy(ctx, {
    get(target, key) {
      // (the game plays only into a running context: an offline one is suspended until it renders)
      if (key === 'state') return 'running';
      if (key === 'createOscillator' || key === 'createBufferSource') return () => { made.sources++; return target[key](); };
      if (key === 'createBiquadFilter') return () => { made.filters++; return target.createBiquadFilter(); };
      if (key === 'createGain') return () => { made.gains++; return target.createGain(); };
      if (key === 'createStereoPanner' || key === 'createPanner') return () => { made.pans++; return target[key](); };
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  // (finish/index.js: `createSound(ctx, { car: () => null })`, and `sound.play(look.score)`: in the car, no point)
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

/** What a cue sounds like, in numbers: how long, how loud, and how much of it is in its first half second (the calls) and after its second second (the crowd dying away). */
export function measureCue({ rate, samples }) {
  let peak = 0, total = 0, early = 0, late = 0;
  for (let i = 0; i < samples.length; i++) {
    const e = samples[i] * samples[i];
    total += e;
    if (i < 0.5 * rate) early += e;
    if (i >= 2 * rate) late += e;
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  return { seconds: samples.length / rate, peak, rms: Math.sqrt(total / samples.length), firstHalf: early / total, afterTwo: late / total };
}

export async function captureFinishSounds({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'game.test') return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>finish sounds</title>', contentType: 'text/html' });
      if (url.pathname === '/assets/finish-sounds.js') return route.fulfill({ body: code, contentType: 'text/javascript' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ url: 'http://game.test/assets/finish-sounds.js' });
    const files = new Map(), clips = {};
    for (const score of FINISH_SCORES) {
      const got = await page.evaluate(pageRender, { id: score.id, rate: SAMPLE_RATE });
      const want = nodesOf(score);
      // The cue must be what the game means: played once, every voice of the score made, no pan.
      if (got.played !== 1 || got.made.sources !== want.sources || got.made.filters !== want.filters || got.made.gains !== want.gains || got.made.pans !== 0)
        throw new Error(`${score.id}: not the game's cue player (${JSON.stringify({ made: got.made, want, played: got.played })})`);
      const raw = Buffer.from(got.samples, 'base64'), samples = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
      const file = floatWav(samples, SAMPLE_RATE), m = measureCue(floatSamplesOf(file));
      // (a cue's length is its score's seconds, rounded up to a whole sample; and loud, but nothing like a wall of noise)
      if (!(m.peak > 0.02 && m.peak < 2) || !samples.every(Number.isFinite) || Math.abs(m.seconds - Math.ceil(score.seconds * SAMPLE_RATE) / SAMPLE_RATE) > 1e-9)
        throw new Error(`${score.id}: not a finish cue (${JSON.stringify({ ...m, seconds: score.seconds })})`);
      files.set(score.id + '.wav', file);
      clips[score.id] = {
        file: score.id + '.wav', level: score.level, seconds: score.seconds, parts: score.parts.length, nodes: got.made,
        sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE,
        ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])),
      };
      log(`${score.id}: level ${score.level}, ${score.parts.length} parts, ${got.made.sources} sources, ${got.made.filters} filters, ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}`);
    }
    const record = {
      format: FINISH_FORMAT, formatVersion: FINISH_FORMAT_VERSION,
      inputs: finishSoundInputs(),
      source: `waterfront/finish/index.js show: ${PLAY_LINE} (street-events/sound.js createSound, in the car)`,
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
export function readFinishSounds() {
  if (!existsSync(FINISH_FILE)) return null;
  const record = JSON.parse(readFileSync(FINISH_FILE, 'utf8'));
  const files = new Map();
  for (const [id, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, FINISH_DIR);
    if (!existsSync(url)) throw new Error(`finish sounds: ${info.file} is missing (run node visionos/tools/capture-finish-sounds.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`finish sounds: ${info.file} is not the clip its record names (run node visionos/tools/capture-finish-sounds.mjs)`);
    files.set(id, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's finish makes now. */
export function finishSoundsStale() {
  let sounds;
  try { sounds = readFinishSounds(); } catch (e) { return e.message; }
  if (!sounds) return 'no clips yet';
  if (sounds.record.format !== FINISH_FORMAT || sounds.record.formatVersion !== FINISH_FORMAT_VERSION) return 'another format';
  const now = finishSoundInputs();
  const changed = Object.keys({ ...now, ...sounds.record.inputs }).filter((k) => now[k] !== sounds.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = FINISH_SOUNDS.filter((id) => !sounds.files.has(id));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = finishSoundsStale();
    if (why) { console.error(`the finish sounds are stale (${why}): run node visionos/tools/capture-finish-sounds.mjs`); process.exit(1); }
    console.log(`finish sounds up to date (${Object.keys(readFinishSounds().record.clips).length} clips)`);
  } else {
    const { record, files } = await captureFinishSounds();
    mkdirSync(FINISH_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, FINISH_DIR), bytes);
    writeFileSync(FINISH_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(FINISH_DIR)} (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes)`);
  }
}
