// The taxi's rear door as the web game sounds it: waterfront/street-audio.js `passenger(event)`
// plays the door clips of its sound bank (since Dec 24 one recorded file, waterfront/sound-bank.mjs:
// public/audio/city-fx-*.mp3 sliced as sound-bank.json lists it), the door opening for the latch
// giving ('unlatch') and the door closing, slower and fuller, for the door shutting ('shut'), each
// through a lowpass of its own. A RealityKit playback controller has a gain and a speed but no filter, so
// the two sounds are taken from the game's own code in a browser rather than shaped again here:
// createStreetAudio plays each into an OfflineAudioContext, and what it renders is kept as short WAV
// files, committed in visionos/FogCityVision/Resources/DoorSounds/ with a record (door-sounds.json)
// of what they were made from and the numbers the game's player was given (clip, gain, rate,
// cutoff, pan). export-scene.mjs puts them with the cab's door; the drive core's 'door' events
// (core/fare-session.mjs, as main.js calls `streetAudio?.passenger(doorEvent)`) name the one to play.
//
// As rendered: before the pan (the game pans both 0.4 to the right, where the rear door is beside
// a seated driver; the headset hears them from the door itself), into the street's bus at 1 (the
// app plays them at the level of its other street sounds, the contact clips). Two renders can
// differ in the last bit of a sample or two, so `--check` holds the clips to their record and the
// record to the game's files; it does not render again.
//
//   node visionos/tools/capture-door-sounds.mjs           render and write the clips and the record
//   node visionos/tools/capture-door-sounds.mjs --check   exit 1 if the game's street audio or door clip changed since, or a clip did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { wav, samplesOf } from './capture-contact-synth.mjs';

const root = new URL('../../', import.meta.url);
export const DOOR_DIR = new URL('visionos/FogCityVision/Resources/DoorSounds/', root);
export const DOOR_FILE = new URL('door-sounds.json', DOOR_DIR);
export const DOOR_FORMAT = 'fog-city-vision-door-sounds';
export const DOOR_FORMAT_VERSION = 1;
export const SAMPLE_RATE = 48000;
/** The door's events, as passenger-door.mjs steps them and street-audio.js plays them. */
export const DOOR_EVENTS = Object.freeze(['unlatch', 'shut']);
/** The scene's clip id for a door event (a 'door' event's `event`). */
export const doorClip = (event) => `door-${event}`;
const STREET_AUDIO = 'waterfront/street-audio.js';
/** The game's sound bank: its table (the file and each clip's first frame and length at 48 kHz) and its player. */
export const BANK_TABLE = 'waterfront/sound-bank.json', BANK_CODE = 'waterfront/sound-bank.mjs';
export const bankTable = () => JSON.parse(readFileSync(new URL(BANK_TABLE, root), 'utf8'));
const RECORDING = `public/audio/${bankTable().file}`;
const TOOLS = ['visionos/tools/capture-door-sounds.mjs', 'visionos/tools/door-sounds-entry.mjs'];
/** The lines of street-audio.js that play the door (a test holds the record's numbers to them). */
export const PASSENGER_LINES = Object.freeze({
  unlatch: "if(event==='unlatch') play('door-open', .25, 1, 4200, .4);",
  shut: "else play('door-close', 0.26, 0.96, 1800, 0.4);",
});
/** The bank's clip each event plays (PASSENGER_LINES). */
export const passengerClip = (event) => PASSENGER_LINES[event].match(/play\('([\w-]+)'/)[1];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the clips are made from: the game's street audio, its sound bank, the rate, and this tool. */
export function doorInputs() {
  return {
    [STREET_AUDIO]: sha(readText(STREET_AUDIO)),
    [BANK_TABLE]: sha(readText(BANK_TABLE)),
    [BANK_CODE]: sha(readText(BANK_CODE)),
    [RECORDING]: sha(readFileSync(new URL(RECORDING, root))),
    render: sha(JSON.stringify({ events: DOOR_EVENTS, rate: SAMPLE_RATE })),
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
      lib: { entry: fileURLToPath(new URL('visionos/tools/door-sounds-entry.mjs', root)), name: 'FogCityDoorSounds', formats: ['iife'], fileName: () => 'door-sounds.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  // (asset-root.mjs finds the game's files from its own script's address, import.meta.url, which a
  // classic script does not have: the page serves the bundle as a script file and gives it its src)
  if (!chunk.code.includes('{}.url')) throw new Error('the bundle no longer asks for import.meta.url as {}.url: see how asset-root.mjs is bundled');
  return chunk.code.split('{}.url').join('document.currentScript.src');
}

/** Runs in the page (no closures: Playwright sends the source). The game's street audio plays one door event, rendered. */
async function pageRender({ event, rate, seconds }) {
  const { createStreetAudio } = window.FogCityDoorSounds;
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
  const from = Object.fromEntries(Object.entries(made).map(([k, v]) => [k, v.length]));
  street.passenger(event);
  const sources = made.sources.slice(from.sources), filters = made.filters.slice(from.filters), gains = made.gains.slice(from.gains), pans = made.pans.slice(from.pans);
  const asked = {
    sources: sources.length, filters: filters.length, gains: gains.length, pans: pans.length,
    clipSeconds: sources[0]?.buffer?.duration ?? null,
    gain: gains[0]?.gain.value ?? null,
    rate: sources[0]?.playbackRate.value ?? null,
    filter: filters[0]?.type ?? null,
    cutoff: filters[0]?.frequency.value ?? null,
    pan: pans[0]?.pan.value ?? null,
  };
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

/** What a clip sounds like, in numbers: how long, how loud, and how much of it is in its first tenth of a second. */
export function measureDoor({ rate, samples }) {
  let peak = 0, total = 0, early = 0;
  for (let i = 0; i < samples.length; i++) {
    const e = samples[i] * samples[i];
    total += e;
    if (i < 0.1 * rate) early += e;
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  return { seconds: samples.length / rate, peak, rms: Math.sqrt(total / samples.length), firstTenth: early / total };
}

const tidy = (v) => (typeof v === 'number' ? Number(v.toPrecision(7)) : v);

export async function captureDoorSounds({ log = console.log } = {}) {
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // Only the sound bank is served: the street audio's voices and its fallback clips answer 404 and stay silent.
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'game.test') return route.fulfill({ status: 404, body: '' });
      if (url.pathname === '/') return route.fulfill({ body: '<!doctype html><title>door sounds</title>', contentType: 'text/html' });
      if (url.pathname === '/assets/door-sounds.js') return route.fulfill({ body: code, contentType: 'text/javascript' });
      if (url.pathname === `/city-assets/audio/${bankTable().file}`) return route.fulfill({ body: readFileSync(new URL(RECORDING, root)), contentType: 'audio/mpeg' });
      return route.fulfill({ status: 404, body: '' });
    });
    await page.goto('http://game.test/');
    await page.addScriptTag({ url: 'http://game.test/assets/door-sounds.js' });
    const files = new Map(), clips = {};
    for (const event of DOOR_EVENTS) {
      const name = doorClip(event);
      const got = await page.evaluate(pageRender, { event, rate: SAMPLE_RATE, seconds: 1.5 });
      const a = got.asked, clip = passengerClip(event), frames = bankTable().clips[clip]?.[1];
      // The clip must be what the game means: the bank's door clip (its length the table's), started once, through one lowpass and one pan.
      if (a.sources !== 1 || a.filters !== 1 || a.gains !== 1 || a.pans !== 1 || a.filter !== 'lowpass' || !(Math.abs(a.clipSeconds * SAMPLE_RATE - frames) < 2))
        throw new Error(`${name}: not the game's door player (${JSON.stringify(a)}, ${clip}: ${frames} frames)`);
      let pcm = Buffer.from(got.pcm, 'base64');
      // (trim the silence after the clip, keeping 20 ms)
      let last = pcm.length / 2 - 1;
      while (last > 0 && Math.abs(pcm.readInt16LE(2 * last)) < 2) last--;
      pcm = pcm.subarray(0, 2 * Math.min(pcm.length / 2, last + 1 + Math.round(0.02 * SAMPLE_RATE)));
      const file = wav(pcm, SAMPLE_RATE), m = measureDoor(samplesOf(file));
      const played = a.clipSeconds / a.rate;
      if (got.clipped || !(m.peak > 0.01 && m.peak < 0.999) || m.seconds > played + 0.05 || m.seconds < played * 0.5)
        throw new Error(`${name}: not a door (${JSON.stringify({ ...m, clipped: got.clipped, played })})`);
      files.set(name + '.wav', file);
      clips[name] = {
        file: name + '.wav', event,
        asked: { clip, gain: tidy(a.gain), rate: tidy(a.rate), filter: a.filter, cutoff: tidy(a.cutoff), pan: tidy(a.pan), clipSeconds: tidy(a.clipSeconds) },
        sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE,
        ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v.toFixed(5))])),
      };
      log(`${name}: gain ${clips[name].asked.gain}, rate ${clips[name].asked.rate}, lowpass ${clips[name].asked.cutoff} Hz, ${m.seconds.toFixed(3)} s, peak ${m.peak.toFixed(3)}, rms ${m.rms.toFixed(4)}`);
    }
    const record = {
      format: DOOR_FORMAT, formatVersion: DOOR_FORMAT_VERSION,
      inputs: doorInputs(),
      source: `${STREET_AUDIO} passenger(event)`,
      rendered: { channels: 'mono, before the pan', rate: SAMPLE_RATE, bus: 1 },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and clips, checked against each other; null when there is none. */
export function readDoorSounds() {
  if (!existsSync(DOOR_FILE)) return null;
  const record = JSON.parse(readFileSync(DOOR_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, DOOR_DIR);
    if (!existsSync(url)) throw new Error(`door sounds: ${info.file} is missing (run node visionos/tools/capture-door-sounds.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`door sounds: ${info.file} is not the clip its record names (run node visionos/tools/capture-door-sounds.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's street audio makes now. */
export function doorSoundsStale() {
  let sounds;
  try { sounds = readDoorSounds(); } catch (e) { return e.message; }
  if (!sounds) return 'no clips yet';
  if (sounds.record.format !== DOOR_FORMAT || sounds.record.formatVersion !== DOOR_FORMAT_VERSION) return 'another format';
  const now = doorInputs();
  const changed = Object.keys({ ...now, ...sounds.record.inputs }).filter((k) => now[k] !== sounds.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = DOOR_EVENTS.map(doorClip).filter((clip) => !sounds.files.has(clip));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = doorSoundsStale();
    if (why) { console.error(`the door sounds are stale (${why}): run node visionos/tools/capture-door-sounds.mjs`); process.exit(1); }
    console.log(`door sounds up to date (${Object.keys(readDoorSounds().record.clips).length} clips)`);
  } else {
    const { record, files } = await captureDoorSounds();
    mkdirSync(DOOR_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, DOOR_DIR), bytes);
    writeFileSync(DOOR_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(DOOR_DIR)} (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes)`);
  }
}
