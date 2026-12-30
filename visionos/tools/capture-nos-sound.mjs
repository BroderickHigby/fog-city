// The NOS's own sounds as the web game makes them, for the headset to play. waterfront/nos-sound.mjs
// makes them on the fly in Web Audio (no files): a fresh burst's bang, a queued burst's surge, the jet
// that burns while a burst does, the purge and pops as it ends, and a dry click for a press on an empty
// meter. The app has no Web Audio, so each is rendered here by the game's own createNosSound in headless
// Chromium's OfflineAudioContext (48 kHz, stereo: the jet and the purge are panned), driven through its
// own frame() as main.js drives it, and committed in visionos/FogCityVision/Resources/NosSound/ with a
// record (nos-sound.json). core/nos-voice.mjs runs the same module on a stand-in each frame and says
// when each sound starts; the kit's NosMixer plays them.
//
// Each sound alone, from renders that differ by it only (the graph sums its sounds on one output, so
// the difference is that sound, sample for sample):
//   jet     a jet started by itself (frame() with no burst count yet: the jet of a burst that was
//           heard), rendered for 8 s: `jet.wav` its first JET_ATTACK seconds, `jet-loop.wav` the next
//           JET_LOOP (its noise, flutter and turbine all repeat every 2 s once its glides are done)
//   bang    a fresh burst on that burning jet (no second jet starts) less the jet alone
//   surge   a queued burst on it, the same way
//   purge   the burst's end (stopJet with its purge) less the silent cut (stopJet without)
//   click   a press with no full bottle, alone
//
//   node visionos/tools/capture-nos-sound.mjs           render and write the sounds and the record
//   node visionos/tools/capture-nos-sound.mjs --check   exit 1 if nos-sound.mjs or this tool changed since, or a sound did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const NOS_DIR = new URL('visionos/FogCityVision/Resources/NosSound/', root);
export const NOS_FILE = new URL('nos-sound.json', NOS_DIR);
export const NOS_FORMAT = 'fog-city-vision-nos-sound';
export const NOS_FORMAT_VERSION = 1;
export const NOS_CODE = 'waterfront/nos-sound.mjs';
const TOOL = 'visionos/tools/capture-nos-sound.mjs';
export const SAMPLE_RATE = 48000;
/** The sounds, in the order the kit's NosVoice.sounds names them. */
export const NOS_SOUNDS = Object.freeze(['bang', 'surge', 'click', 'purge', 'jet', 'jet-loop']);
/** Seconds of the jet's start kept (its glides end by 1.1 s, its level by about 2 s), then its loop's (the noise's period). */
export const JET_ATTACK = 4, JET_LOOP = 2;
/** Where each one-shot starts in its renders (s: a whole number of 128-frame quanta at 48 kHz) and how long it is kept. */
const AT = 1, KEEP = Object.freeze({ bang: 1.8, surge: 1.2, click: 0.25, purge: 1.4 });
const RENDER_S = 8;

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** What the sounds are made from: the game's module, what is rendered and this tool. */
export function nosSoundInputs() {
  return {
    [NOS_CODE]: sha(readText(NOS_CODE)),
    render: sha(JSON.stringify({ sounds: NOS_SOUNDS, rate: SAMPLE_RATE, at: AT, keep: KEEP, attack: JET_ATTACK, loop: JET_LOOP, seconds: RENDER_S })),
    [TOOL]: sha(readText(TOOL)),
  };
}

/**
 * Runs in the page (no closures: Playwright sends the source). The game's createNosSound on an
 * OfflineAudioContext, its frame() called with each state at its time (a suspend on the render's
 * clock), rendered to `seconds`. Returns both channels.
 */
async function pageRender({ code, rate, seconds, frames }) {
  const { createNosSound } = await import(`data:text/javascript;base64,${code}`);
  const ctx = new OfflineAudioContext(2, Math.round(rate * seconds), rate);
  const nos = createNosSound({ ctx, bus: ctx.destination });
  for (const [at, state] of frames) {
    if (at === 0) { nos.frame(state); continue; }
    ctx.suspend(at).then(() => { nos.frame(state); ctx.resume(); });
  }
  const out = await ctx.startRendering();
  return [Array.from(out.getChannelData(0)), Array.from(out.getChannelData(1))];
}

/** 16-bit stereo PCM WAV of two channels in -1...1. */
export function stereoWav(left, right, rate = SAMPLE_RATE) {
  const n = left.length, pcm = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), i * 4);
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/** A WAV file of stereoWav's making as its two channels in -1...1. */
export function stereoSamples(file) {
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.readUInt16LE(20) !== 1 || file.readUInt16LE(22) !== 2 || file.readUInt16LE(34) !== 16) throw new Error('not a 16-bit stereo PCM WAV');
  const n = file.readUInt32LE(40) / 4, left = new Float32Array(n), right = new Float32Array(n);
  for (let i = 0; i < n; i++) { left[i] = file.readInt16LE(44 + 4 * i) / 32767; right[i] = file.readInt16LE(46 + 4 * i) / 32767; }
  return { rate: file.readUInt32LE(24), left, right };
}

export async function captureNosSound({ log = console.log } = {}) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    const code = Buffer.from(readText(NOS_CODE)).toString('base64');
    const render = (frames) => page.evaluate(pageRender, { code, rate: SAMPLE_RATE, seconds: RENDER_S, frames });
    // (a jet started by itself: no burst count yet, so frame() takes it for a heard burst's; then the
    // count at 0, which starts nothing, so a later burst is a new one)
    const jetAlone = [[0, { firing: true, t: 0, fresh: false, bursts: null, empties: 0 }], [0.5, { firing: true, t: 0, fresh: false, bursts: 0, empties: 0 }]];
    const jet = await render(jetAlone);
    const bangJet = await render([...jetAlone, [AT, { firing: true, t: 0, fresh: true, bursts: 1, empties: 0 }]]);
    const surgeJet = await render([...jetAlone, [AT, { firing: true, t: 0, fresh: false, bursts: 1, empties: 0 }]]);
    const purged = await render([...jetAlone, [AT, { firing: false, t: 0, fresh: false, bursts: 0, empties: 0 }]]);
    const cut = await render([...jetAlone, [AT, null]]);
    const click = await render([[0, { firing: false, t: 0, fresh: false, bursts: 0, empties: 0 }], [AT, { firing: false, t: 0, fresh: false, bursts: 0, empties: 1 }]]);
    const from = Math.round(AT * SAMPLE_RATE);
    const span = (r, start, seconds) => r.map((ch) => ch.slice(start, start + Math.round(seconds * SAMPLE_RATE)));
    const less = (a, b, seconds) => a.map((ch, c) => ch.slice(from, from + Math.round(seconds * SAMPLE_RATE)).map((v, i) => v - b[c][from + i]));
    // (before the sound, the two renders are the same graph: the difference must be nothing there)
    for (const [name, a, b] of [['bang', bangJet, jet], ['surge', surgeJet, jet], ['purge', purged, cut]]) {
      const before = Math.max(...a.map((ch, c) => Math.max(...ch.slice(0, from).map((v, i) => Math.abs(v - b[c][i])))));
      if (before > 1e-6) throw new Error(`${name}: its renders differ before it starts (${before})`);
    }
    const sounds = {
      bang: less(bangJet, jet, KEEP.bang),
      surge: less(surgeJet, jet, KEEP.surge),
      click: span(click, from, KEEP.click),
      purge: less(purged, cut, KEEP.purge),
      jet: span(jet, 0, JET_ATTACK),
      'jet-loop': span(jet, Math.round(JET_ATTACK * SAMPLE_RATE), JET_LOOP),
    };
    // The loop must join itself: the jet 2 s on is the same jet (its period).
    const L = Math.round(JET_LOOP * SAMPLE_RATE), a0 = Math.round(JET_ATTACK * SAMPLE_RATE);
    let seam = 0, level = 0;
    for (let i = 0; i < 4800; i++) for (const ch of jet) { seam = Math.max(seam, Math.abs(ch[a0 + L + i] - ch[a0 + i])); level = Math.max(level, Math.abs(ch[a0 + i])); }
    if (!(seam < 0.01 * level)) throw new Error(`the jet does not repeat after ${JET_LOOP} s: ${seam} against a level of ${level}`);
    const files = new Map(), clips = {};
    for (const id of NOS_SOUNDS) {
      const [left, right] = sounds[id];
      let peak = 0, total = 0;
      for (const ch of [left, right]) for (const v of ch) { peak = Math.max(peak, Math.abs(v)); total += v * v; }
      if (!(peak > 0.005 && peak < 1)) throw new Error(`${id}: peak ${peak}`);
      const file = stereoWav(left, right);
      files.set(`${id}.wav`, file);
      clips[id] = { file: `${id}.wav`, sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE, seconds: left.length / SAMPLE_RATE,
        peak: Number(peak.toFixed(5)), rms: Number(Math.sqrt(total / (2 * left.length)).toFixed(5)) };
      log(`${id}: ${(left.length / SAMPLE_RATE).toFixed(3)} s, peak ${peak.toFixed(3)}`);
    }
    const record = {
      format: NOS_FORMAT, formatVersion: NOS_FORMAT_VERSION,
      inputs: nosSoundInputs(),
      source: `${NOS_CODE} createNosSound, rendered by its frame() on an OfflineAudioContext`,
      rendered: { channels: 'stereo', rate: SAMPLE_RATE, jet: { attack: JET_ATTACK, loop: JET_LOOP, seam: Number(seam.toExponential(3)) } },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and sounds, checked against each other; null when there is none. */
export function readNosSound() {
  if (!existsSync(NOS_FILE)) return null;
  const record = JSON.parse(readFileSync(NOS_FILE, 'utf8'));
  const files = new Map();
  for (const [id, info] of Object.entries(record.clips)) {
    const url = new URL(info.file, NOS_DIR);
    if (!existsSync(url)) throw new Error(`NOS sound: ${info.file} is missing (run node ${TOOL})`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`NOS sound: ${info.file} is not the sound its record names (run node ${TOOL})`);
    files.set(id, bytes);
  }
  return { record, files };
}

/** Why the committed sounds are stale, or null when they are the game's now. */
export function nosSoundStale() {
  let made;
  try { made = readNosSound(); } catch (e) { return e.message; }
  if (!made) return 'no sounds yet';
  if (made.record.format !== NOS_FORMAT || made.record.formatVersion !== NOS_FORMAT_VERSION) return 'another format';
  const now = nosSoundInputs();
  const changed = Object.keys({ ...now, ...made.record.inputs }).filter((k) => now[k] !== made.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.join(', ')}`;
  const missing = NOS_SOUNDS.filter((id) => !made.files.has(id));
  return missing.length ? `no sound for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = nosSoundStale();
    if (why) { console.error(`the NOS sounds are stale (${why}): run node ${TOOL}`); process.exit(1); }
    console.log(`the NOS sounds are up to date (${NOS_SOUNDS.length} sounds)`);
  } else {
    const started = Date.now();
    const { record, files } = await captureNosSound();
    mkdirSync(NOS_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, NOS_DIR), bytes);
    writeFileSync(NOS_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${files.size} sounds (${Math.round([...files.values()].reduce((a, b) => a + b.length, 0) / 1024)} KB) and ${fileURLToPath(NOS_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
