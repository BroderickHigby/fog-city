// The people's shoes on the pavement as the web game sounds them: waterfront/promenade/footsteps.mjs
// picks the four nearest walkers within 12 m of the cab and, step by step, has street-audio.js play
// one of its four recorded steps (the sound bank's step-1 ... step-4) at a pitch of the walker's
// own (`.94+.025*(w.id%6)`, six of them) through a lowpass (1450 Hz from the bonnet, the seat this
// app drives from). A RealityKit playback controller has a gain and a speed but no filter, so the
// 24 sounds a walker can make (4 recordings x 6 pitches, filtered as heard from the cab) are taken
// from the game's own code in a browser rather than shaped again here: createStreetAudio's
// `environment()` steps a walker beside the cab in an OfflineAudioContext until the game plays the
// step asked for, and what it renders is kept as a short WAV file, committed in
// visionos/FogCityVision/Resources/Footsteps/ with a record (footsteps.json) of what they were made
// from and the numbers the game's player was given (clip, gain, rate, cutoff, pan).
// export-scene.mjs puts them in the scene; the drive core's 'step' events (footsteps.mjs itself,
// run each tick) name the clip, the pitch, the gain and the walker, and the headset hears the step
// from the walker's feet.
//
// As rendered: before the gain and the pan (each step's gain is the game's, worked out by
// footsteps.mjs from the walker's pace, distance and the cab's speed; the app gives it to the
// playback controller, and the headset places the step where the walker is rather than panning
// it). Two renders can differ in the last bit of a sample, so `--check` holds the clips to their
// record and the record to the game's files; it does not render again.
//
//   node visionos/tools/capture-footsteps.mjs           render and write the clips and the record
//   node visionos/tools/capture-footsteps.mjs --check   exit 1 if the game's street audio, footsteps or step clips changed since, or a clip did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { wav, samplesOf } from './capture-contact-synth.mjs';
import { measureDoor } from './capture-door-sounds.mjs';

const root = new URL('../../', import.meta.url);
export const STEP_DIR = new URL('visionos/FogCityVision/Resources/Footsteps/', root);
export const STEP_FILE = new URL('footsteps.json', STEP_DIR);
export const STEP_FORMAT = 'fog-city-vision-footsteps';
export const STEP_FORMAT_VERSION = 1;
export const SAMPLE_RATE = 48000;
/** footsteps.mjs's recordings: the sound bank's 'step-1' ... 'step-4' (waterfront/sound-bank.mjs, since Dec 24). */
export const STEP_VARIANTS = Object.freeze([1, 2, 3, 4]);
/** The pitches a walker's id gives (`w.id%6`). */
export const STEP_PITCHES = 6;
/** The rate footsteps.mjs plays a walker's steps at, as the drive core's events carry it. */
export const stepRate = (pitch) => .94 + .025 * pitch;
/** The scene's clip id for a recording at a pitch. */
export const stepClip = (variant, pitch) => `step-${variant}-${pitch}`;
/** The line of footsteps.mjs that plays a step (a test holds this tool's numbers to it). */
export const FOOTSTEP_LINE = "play('step-'+variant,gain,.94+.025*(w.id%6),inCab?1450:3200,pan);";
/** As heard from the bonnet (street-audio.js: `cameraMode==='bonnet'`), the app's seat. */
export const CUTOFF = 1450;
const STREET_AUDIO = 'waterfront/street-audio.js';
const FOOTSTEPS = 'waterfront/promenade/footsteps.mjs';
import { BANK_TABLE, BANK_CODE, bankTable } from './capture-door-sounds.mjs';
const BANK = () => `public/audio/${bankTable().file}`;
const TOOLS = ['visionos/tools/capture-footsteps.mjs', 'visionos/tools/door-sounds-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the clips are made from: the game's street audio and footsteps, its step recordings, the rate, and this tool. */
export function footstepInputs() {
  return {
    [STREET_AUDIO]: sha(readText(STREET_AUDIO)),
    [FOOTSTEPS]: sha(readText(FOOTSTEPS)),
    [BANK_TABLE]: sha(readText(BANK_TABLE)),
    [BANK_CODE]: sha(readText(BANK_CODE)),
    [BANK()]: sha(readFileSync(new URL(BANK(), root))),
    render: sha(JSON.stringify({ variants: STEP_VARIANTS, pitches: STEP_PITCHES, rate: SAMPLE_RATE, view: 'bonnet' })),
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
      lib: { entry: fileURLToPath(new URL('visionos/tools/door-sounds-entry.mjs', root)), name: 'FogCityStreetAudio', formats: ['iife'], fileName: () => 'street-audio.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  // (asset-root.mjs finds the game's files from its own script's address, import.meta.url, which a
  // classic script does not have: the page serves the bundle as a script file and gives it its src)
  if (!chunk.code.includes('{}.url')) throw new Error('the bundle no longer asks for import.meta.url as {}.url: see how asset-root.mjs is bundled');
  return chunk.code.split('{}.url').join('document.currentScript.src');
}

/**
 * Runs in the page (no closures: Playwright sends the source). The game's street audio, with only
 * one step recording kept in its sound bank (`keep`), hears a walker of the given id stroll beside
 * the cab from the bonnet until footsteps.mjs plays that recording (its player plays nothing for a
 * clip the bank has not got); the step is rendered at the gain of 1.
 */
async function pageRender({ id, rate, seconds, keep }) {
  const { createStreetAudio, soundBank } = window.FogCityStreetAudio;
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
  const made = { sources: [], filters: [], gains: [], pans: [] };
  let decoded = 0;
  const view = new Proxy(ctx, {
    get(target, key) {
      // (the game plays only into a running context: an offline one is suspended until it renders)
      if (key === 'state') return 'running';
      if (key === 'createBufferSource') return () => { const n = target.createBufferSource(); made.sources.push(n); return n; };
      if (key === 'createBiquadFilter') return () => { const n = target.createBiquadFilter(); made.filters.push(n); return n; };
      if (key === 'createGain') return () => { const n = target.createGain(); made.gains.push(n); return n; };
      // Before the pan: the panner is a pass-through that keeps the pan the game asks for.
      if (key === 'createStereoPanner') return () => { const n = target.createGain(); n.pan = { value: 0 }; made.pans.push(n); return n; };
      if (key === 'decodeAudioData') return (data) => target.decodeAudioData(data).then((buffer) => { decoded++; return buffer; });
      const value = target[key];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const street = createStreetAudio(view, ctx.destination, () => true);
  for (let i = 0; i < 400 && !decoded; i++) await new Promise((r) => setTimeout(r, 25));
  // (then the street audio's own `.then` keeps the decoded buffer)
  await new Promise((r) => setTimeout(r, 50));
  if (!decoded) throw new Error('the sound bank never loaded');
  const bank = soundBank(view).clips;
  if (!bank.has(keep)) throw new Error(`the sound bank has no ${keep}`);
  for (const clip of [...bank.keys()]) if (clip !== keep) bank.delete(clip);
  const from = Object.fromEntries(Object.entries(made).map(([k, v]) => [k, v.length]));
  // The cab stands; the walker strolls past its side, 1.5 m off, never further than the game hears.
  const car = { x: 0, z: 0, speed: 0, heading: 0 }, viewer = { x: 0, z: 0, fx: 0, fz: -1 };
  const walker = { id, x: 1.5, z: -3, v: 1.3, heading: Math.PI, visible: true };
  const dt = 1 / 60;
  let ticks = 0;
  for (; ticks < 60 * 20 && made.sources.length === from.sources; ticks++) {
    walker.z += walker.v * dt;
    if (walker.z > 3) walker.z = -3;
    street.environment(car, [], [walker], 'clear', 'bonnet', ticks * dt, dt, viewer, []);
  }
  const sources = made.sources.slice(from.sources), filters = made.filters.slice(from.filters), gains = made.gains.slice(from.gains), pans = made.pans.slice(from.pans);
  const asked = {
    ticks,
    sources: sources.length, filters: filters.length, gains: gains.length, pans: pans.length,
    clipSeconds: sources[0]?.buffer?.duration ?? null,
    gain: gains[0]?.gain.value ?? null,
    rate: sources[0]?.playbackRate.value ?? null,
    filter: filters[0]?.type ?? null,
    cutoff: filters[0]?.frequency.value ?? null,
    pan: pans[0]?.pan.value ?? null,
  };
  // (rendered at the gain of 1: the app gives each step the game's own gain)
  if (gains[0]) gains[0].gain.value = 1;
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
  return { pcm: btoa(binary), peak, clipped, asked };
}

const tidy = (v) => (typeof v === 'number' ? Number(v.toPrecision(7)) : v);

export async function captureFootsteps({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // Only the sound bank is served (the street audio's voices and fallback clips answer 404 and
    // stay silent), and the page keeps only the step asked for: the first step the game plays is that one.
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'game.test') return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>footsteps</title>', contentType: 'text/html' });
      if (url.pathname === '/assets/street-audio.js') return route.fulfill({ body: code, contentType: 'text/javascript' });
      if (url.pathname === `/city-assets/audio/${bankTable().file}`) return route.fulfill({ body: readFileSync(new URL(BANK(), root)), contentType: 'audio/mpeg' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ url: 'http://game.test/assets/street-audio.js' });
    const files = new Map(), clips = {};
    for (const variant of STEP_VARIANTS) {
      const frames = bankTable().clips[`step-${variant}`][1];
      for (let pitch = 0; pitch < STEP_PITCHES; pitch++) {
        const name = stepClip(variant, pitch);
        // (a walker's id sets their pitch: id % 6)
        // (rendered for the whole recording at the walker's rate, and a little silence after it)
        const got = await page.evaluate(pageRender, { id: pitch, rate: SAMPLE_RATE, seconds: frames / SAMPLE_RATE / stepRate(pitch) + 0.05, keep: `step-${variant}` });
        const a = got.asked;
        // The clip must be what the game means: its step recording, started once, through one lowpass and one pan, at the walker's pitch.
        if (a.sources !== 1 || a.filters !== 1 || a.gains !== 1 || a.pans !== 1 || a.filter !== 'lowpass' || Math.abs(a.cutoff - CUTOFF) > 1e-3
          || Math.abs(a.rate - stepRate(pitch)) > 1e-6 || !(Math.abs(a.clipSeconds * SAMPLE_RATE - frames) < 2))
          throw new Error(`${name}: not the game's footstep (${JSON.stringify(a)})`);
        let pcm = Buffer.from(got.pcm, 'base64');
        // (trim the silence after the clip, keeping 20 ms)
        let last = pcm.length / 2 - 1;
        while (last > 0 && Math.abs(pcm.readInt16LE(2 * last)) < 2) last--;
        pcm = pcm.subarray(0, 2 * Math.min(pcm.length / 2, last + 1 + Math.round(0.02 * SAMPLE_RATE)));
        const file = wav(pcm, SAMPLE_RATE), m = measureDoor(samplesOf(file));
        const played = a.clipSeconds / a.rate;
        if (got.clipped || !(m.peak > 0.01 && m.peak < 0.999) || m.seconds > played + 0.05 || m.seconds < played * 0.5)
          throw new Error(`${name}: not a footstep (${JSON.stringify({ ...m, clipped: got.clipped, played })})`);
        files.set(name + '.wav', file);
        clips[name] = {
          file: name + '.wav', clip: `step-${variant}`, pitch, rate: stepRate(pitch),
          asked: { gain: tidy(a.gain), rate: tidy(a.rate), filter: a.filter, cutoff: tidy(a.cutoff), pan: tidy(a.pan), clipSeconds: tidy(a.clipSeconds) },
          sha256: sha(file), bytes: file.length, sampleRate: SAMPLE_RATE,
          ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])),
        };
        log(`${name}: rate ${clips[name].asked.rate}, lowpass ${clips[name].asked.cutoff} Hz (the game's gain ${clips[name].asked.gain}), ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}`);
      }
    }
    const record = {
      format: STEP_FORMAT, formatVersion: STEP_FORMAT_VERSION,
      inputs: footstepInputs(),
      source: `${FOOTSTEPS} update(), ${STREET_AUDIO} play()`,
      rendered: { channels: 'mono, before the gain and the pan', rate: SAMPLE_RATE, view: 'bonnet', cutoff: CUTOFF },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and clips, checked against each other; null when there is none. */
export function readFootsteps() {
  if (!existsSync(STEP_FILE)) return null;
  const record = JSON.parse(readFileSync(STEP_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, STEP_DIR);
    if (!existsSync(url)) throw new Error(`footsteps: ${info.file} is missing (run node visionos/tools/capture-footsteps.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`footsteps: ${info.file} is not the clip its record names (run node visionos/tools/capture-footsteps.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's street audio makes now. */
export function footstepsStale() {
  let sounds;
  try { sounds = readFootsteps(); } catch (e) { return e.message; }
  if (!sounds) return 'no clips yet';
  if (sounds.record.format !== STEP_FORMAT || sounds.record.formatVersion !== STEP_FORMAT_VERSION) return 'another format';
  const now = footstepInputs();
  const changed = Object.keys({ ...now, ...sounds.record.inputs }).filter((k) => now[k] !== sounds.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = STEP_VARIANTS.flatMap((v) => Array.from({ length: STEP_PITCHES }, (_, p) => stepClip(v, p))).filter((clip) => !sounds.files.has(clip));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = footstepsStale();
    if (why) { console.error(`the footsteps are stale (${why}): run node visionos/tools/capture-footsteps.mjs`); process.exit(1); }
    console.log(`footsteps up to date (${Object.keys(readFootsteps().record.clips).length} clips)`);
  } else {
    const { record, files } = await captureFootsteps();
    mkdirSync(STEP_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, STEP_DIR), bytes);
    writeFileSync(STEP_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(STEP_DIR)} (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes)`);
  }
}
