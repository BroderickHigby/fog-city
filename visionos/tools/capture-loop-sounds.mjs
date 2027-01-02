// The loops' cues as the web game sounds them: waterfront/loop-sounds/index.js plays each cue's score
// (score.mjs SCORES: the flow chain's wooden ticks a step higher for each multiplier, the lift, the lost
// chain's fall, the bank's keys and sparkle; the gig's marimba, the rank-up's brass, the district's chord,
// the relics' thunks and pings) through voices.js createVoices on the game's sound bus. Its voices are
// WebAudio oscillators, a seeded noise buffer, biquad filters with swept cutoffs and envelopes; RealityKit
// and AVAudioEngine have nothing like them, so each score is played by the game's own cue player into an
// OfflineAudioContext (voices.js: "Works on any BaseAudioContext, so an OfflineAudioContext renders the very
// same cue") and what it renders is kept as a short WAV file, committed in
// visionos/FogCityVision/Resources/LoopSounds/ with a record (loop-sounds.json) of what they were made from
// and how many of the game's nodes each cue made. export-scene.mjs puts them in the scene's audio/loop; the
// drive core's loop cues (core/loop-sounds.mjs: the game's schedule of when each plays) name the one to play
// by its cue and its number, `<id>-<p>` (the tick at x3 is tick-3).
//
// As rendered: mono (the voices have no pan), into the game's bus at 1 with the cue's own level, as the
// end of a race's cues are (capture-finish-sounds.mjs): the app plays them in the car at the level of its
// other sounds. Kept as 32-bit float WAV, as rendered. The noise is voices.js's own fixed seed, so two
// renders differ at most in the last bit of a sample; `--check` holds the clips to their record and the
// record to the game's files; it does not render again.
//
//   node visionos/tools/capture-loop-sounds.mjs           render and write the clips and the record
//   node visionos/tools/capture-loop-sounds.mjs --check   exit 1 if the game's cues, their player or a clip changed since
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SCORES, CUE_IDS } from '../../waterfront/loop-sounds/score.mjs';
import { floatWav, floatSamplesOf, nodesOf } from './capture-finish-sounds.mjs';

const root = new URL('../../', import.meta.url);
export const LOOP_DIR = new URL('visionos/FogCityVision/Resources/LoopSounds/', root);
export const LOOP_FILE = new URL('loop-sounds.json', LOOP_DIR);
export const LOOP_FORMAT = 'fog-city-vision-loop-sounds';
export const LOOP_FORMAT_VERSION = 1;
export const SAMPLE_RATE = 48000;
/** A cue's clip by its id and number: the tick at x3 is 'tick-3'. */
export const loopClip = (id, p) => `${id}-${p}`;
/** Every score of the loops' cues (score.mjs SCORES), in CUE_IDS order, each cue's numbers in order. */
export const LOOP_SCORES = Object.freeze(CUE_IDS.flatMap((id) => SCORES[id].filter(Boolean)));
export const LOOP_SOUNDS = Object.freeze(LOOP_SCORES.map((s) => loopClip(s.id, s.p)));
/** The game's files the clips are made from. */
const SOURCES = ['waterfront/loop-sounds/voices.js', 'waterfront/loop-sounds/score.mjs', 'waterfront/loop-sounds/index.js'];
const TOOLS = ['visionos/tools/capture-loop-sounds.mjs', 'visionos/tools/loop-sounds-entry.mjs', 'visionos/tools/capture-finish-sounds.mjs'];
/** The line of loop-sounds/index.js that plays a cue (a test holds it). */
export const PLAY_LINE = 'voices.play(scoreOf(e.id, e.p), e.at);';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the clips are made from: the game's cues and their player, the rate, and this tool. */
export function loopSoundInputs() {
  return {
    ...Object.fromEntries(SOURCES.map((s) => [s, sha(readText(s))])),
    render: sha(JSON.stringify({ clips: LOOP_SOUNDS, rate: SAMPLE_RATE })),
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
      lib: { entry: fileURLToPath(new URL('visionos/tools/loop-sounds-entry.mjs', root)), name: 'FogCityLoopSounds', formats: ['iife'], fileName: () => 'loop-sounds.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). The game's cue player plays one score, rendered. */
async function pageRender({ id, p, rate }) {
  const lib = window.FogCityLoopSounds;
  const score = lib.SCORES[id][p];
  const ctx = new OfflineAudioContext(1, Math.ceil(score.seconds * rate), rate);
  const made = { sources: 0, filters: 0, gains: 0, pans: 0 };
  const view = new Proxy(ctx, {
    get(target, key) {
      if (key === 'createOscillator' || key === 'createBufferSource') return () => { made.sources++; return target[key](); };
      if (key === 'createBiquadFilter') return () => { made.filters++; return target.createBiquadFilter(); };
      if (key === 'createGain') return () => { made.gains++; return target.createGain(); };
      if (key === 'createStereoPanner' || key === 'createPanner') return () => { made.pans++; return target[key](); };
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  // (index.js sound: `voices = createVoices(context, bus)` and `voices.play(scoreOf(e.id, e.p), e.at)`, here at the clock's start)
  const voices = lib.createVoices(view, ctx.destination);
  const played = voices.play(score, 0);
  const buffer = await ctx.startRendering();
  const samples = buffer.getChannelData(0);
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { samples: btoa(binary), made, nodes: played.nodes, info: voices.info() };
}

/** What a cue sounds like, in numbers: how long, how loud, and where its loudest moment is. */
export function measureLoopCue({ rate, samples }) {
  let peak = 0, total = 0, at = 0;
  for (let i = 0; i < samples.length; i++) {
    total += samples[i] * samples[i];
    if (Math.abs(samples[i]) > peak) { peak = Math.abs(samples[i]); at = i; }
  }
  return { seconds: samples.length / rate, peak, rms: Math.sqrt(total / samples.length), peakAt: at / rate };
}

export async function captureLoopSounds({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'game.test') return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>loop sounds</title>', contentType: 'text/html' });
      if (url.pathname === '/assets/loop-sounds.js') return route.fulfill({ body: code, contentType: 'text/javascript' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ url: 'http://game.test/assets/loop-sounds.js' });
    const files = new Map(), clips = {};
    for (const score of LOOP_SCORES) {
      const name = loopClip(score.id, score.p);
      const got = await page.evaluate(pageRender, { id: score.id, p: score.p, rate: SAMPLE_RATE });
      const want = nodesOf(score);
      // The cue must be what the game means: every voice of the score made, one cue, no pan.
      if (got.info.made !== 1 || got.made.sources !== want.sources || got.made.filters !== want.filters || got.made.gains !== want.gains || got.made.pans !== 0
        || got.nodes !== want.sources + want.filters + want.gains)
        throw new Error(`${name}: not the game's cue player (${JSON.stringify({ made: got.made, want, nodes: got.nodes, info: got.info })})`);
      const raw = Buffer.from(got.samples, 'base64'), samples = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
      const file = floatWav(samples, SAMPLE_RATE), m = measureLoopCue(floatSamplesOf(file));
      // (a cue's length is its score's seconds, rounded up to a whole sample; heard, and under the bus's top)
      if (!(m.peak > 0.002 && m.peak < 1) || !samples.every(Number.isFinite) || Math.abs(m.seconds - Math.ceil(score.seconds * SAMPLE_RATE) / SAMPLE_RATE) > 1e-9)
        throw new Error(`${name}: not a loop cue (${JSON.stringify({ ...m, seconds: score.seconds })})`);
      files.set(name + '.wav', file);
      clips[name] = {
        file: name + '.wav', id: score.id, p: score.p, level: score.level, seconds: score.seconds, parts: score.parts.length, nodes: got.made,
        sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE,
        ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])),
      };
      log(`${name}: level ${score.level}, ${score.parts.length} parts, ${got.made.sources} sources, ${got.made.filters} filters, ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(4)}, rms ${m.rms.toFixed(4)}`);
    }
    const record = {
      format: LOOP_FORMAT, formatVersion: LOOP_FORMAT_VERSION,
      inputs: loopSoundInputs(),
      source: `waterfront/loop-sounds/index.js sound: ${PLAY_LINE} (voices.js createVoices on the game's bus)`,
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
export function readLoopSounds() {
  if (!existsSync(LOOP_FILE)) return null;
  const record = JSON.parse(readFileSync(LOOP_FILE, 'utf8'));
  const files = new Map();
  for (const [id, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, LOOP_DIR);
    if (!existsSync(url)) throw new Error(`loop sounds: ${info.file} is missing (run node visionos/tools/capture-loop-sounds.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`loop sounds: ${info.file} is not the clip its record names (run node visionos/tools/capture-loop-sounds.mjs)`);
    files.set(id, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's cues make now. */
export function loopSoundsStale() {
  let sounds;
  try { sounds = readLoopSounds(); } catch (e) { return e.message; }
  if (!sounds) return 'no clips yet';
  if (sounds.record.format !== LOOP_FORMAT || sounds.record.formatVersion !== LOOP_FORMAT_VERSION) return 'another format';
  const now = loopSoundInputs();
  const changed = Object.keys({ ...now, ...sounds.record.inputs }).filter((k) => now[k] !== sounds.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = LOOP_SOUNDS.filter((id) => !sounds.files.has(id));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = loopSoundsStale();
    if (why) { console.error(`the loop sounds are stale (${why}): run node visionos/tools/capture-loop-sounds.mjs`); process.exit(1); }
    console.log(`loop sounds up to date (${Object.keys(readLoopSounds().record.clips).length} clips)`);
  } else {
    const { record, files } = await captureLoopSounds();
    mkdirSync(LOOP_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, LOOP_DIR), bytes);
    writeFileSync(LOOP_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(LOOP_DIR)} (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes)`);
  }
}
