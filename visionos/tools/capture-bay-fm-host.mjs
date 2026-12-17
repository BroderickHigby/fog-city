// Bay FM's host as the driver hears it. The web game plays the host's recorded lines through its
// car-radio tone (waterfront/radio-tone.mjs createRadioTone, made by radio-host.mjs in front of the
// voice's gain: "a little bit muffled, or like it's a little bit further away ... but not like
// static", the owner, 2026-12-04): a speaker's band, a presence lift, a broadcast compressor and a
// little saturation, all Web Audio nodes. The app's audio engine has none of them as Web Audio
// makes them, so each line is put through the game's own chain in a browser (the module's text is
// loaded into the page, not copied) and kept, committed in
// visionos/FogCityVision/Resources/BayFmHost/<host>/<line>.m4a with a record (bay-fm-host.json) of
// what each was made from and how long the game's audio decodes it to be: core/bay-fm.mjs runs the
// game's host on those lengths, as the game runs it on the decoded buffer's duration.
//
// Which lines: for both hosts, every place line of the slice's guide (the places along the course)
// and every general line (the guide's idents and the like), where the game has a recording.
// As rendered: mono, decoded for a 48 kHz context as the browser decodes them for the game, through
// the tone at full level (the voice's own gain, 0.63, is the app's to apply, as the stand-in graph
// asks), 50 ms of the chain's tail kept. Kept as AAC at 96 kbit/s (ffmpeg, from the 32-bit float
// render, so a peak over full scale is kept as it is). Two renders can differ in the last bit and
// an encoder from one release to the next, so `--check` holds the clips to their record and the
// record to the game's files; it does not render again.
//
//   node visionos/tools/capture-bay-fm-host.mjs           render and write the clips and the record (needs ffmpeg)
//   node visionos/tools/capture-bay-fm-host.mjs --check   exit 1 if the game's tone, lines or recordings changed since, or a clip did
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';

const root = new URL('../../', import.meta.url);
export const HOST_DIR = new URL('visionos/FogCityVision/Resources/BayFmHost/', root);
export const HOST_FILE = new URL('bay-fm-host.json', HOST_DIR);
export const HOST_FORMAT = 'fog-city-vision-bay-fm-host';
export const HOST_FORMAT_VERSION = 1;
export const SAMPLE_RATE = 48000;
export const BITRATE = '96k';
const TONE = 'waterfront/radio-tone.mjs';
const SCRIPT = 'waterfront/bay-fm/guide-lines.json';
const TOOL = 'visionos/tools/capture-bay-fm-host.mjs';
/** The game's recording of a host's line (radio.js clipUrl: assets/radio/guide/<host>/<line id>.mp3). */
export const recordingOf = (host, id) => `waterfront/assets/radio/guide/${host}/${id}.mp3`;

const sha = (data) => createHash('sha256').update(data).digest('hex');
const readText = (path) => readFileSync(new URL(path, root), 'utf8');

/** The lines the app carries: { host: [line id] }, where the game has a recording. */
export function hostLines() {
  const script = JSON.parse(readText(SCRIPT));
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const ids = [...slice.audio.guidePlaces.map((p) => p.id), ...script.general.map((l) => l.id)];
  return Object.fromEntries(Object.keys(script.hosts).map((host) => [host, ids.filter((id) => existsSync(new URL(recordingOf(host, id), root)))]));
}

/** What the clips are made from: the game's tone and script, its recordings, the render, and this tool. */
export function hostInputs() {
  const lines = hostLines();
  return {
    [TONE]: sha(readText(TONE)),
    [SCRIPT]: sha(readText(SCRIPT)),
    ...Object.fromEntries(Object.entries(lines).flatMap(([host, ids]) => ids.map((id) => [recordingOf(host, id), sha(readFileSync(new URL(recordingOf(host, id), root)))]))),
    render: sha(JSON.stringify({ lines, rate: SAMPLE_RATE, bitrate: BITRATE })),
    [TOOL]: sha(readText(TOOL)),
  };
}

/** Runs in the page (no closures: Playwright sends the source). One line decoded, as it is and through the game's radio tone. */
async function pageRender({ mp3, rate }) {
  const { createRadioTone, RADIO_TONE } = window.__radioTone;
  const BELOW_HZ = RADIO_TONE.lowCutHz * 0.6, ABOVE_HZ = RADIO_TONE.highCutHz * 1.6;
  const bytes = Uint8Array.from(atob(mp3), (c) => c.charCodeAt(0));
  const decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(bytes.buffer);
  const length = decoded.length + Math.round(0.05 * rate);
  const render = async (toned) => {
    const ctx = new OfflineAudioContext(1, length, rate);
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    let plain = true;
    if (toned) {
      // (radio-host.mjs: `const radioTone = createRadioTone(context, voiceGain)`, `source.connect(radioTone.input)`, `radioTone.onAir(true)`)
      const tone = createRadioTone(ctx, ctx.destination);
      plain = tone.plain;
      src.connect(tone.input);
      tone.onAir(true);
    } else src.connect(ctx.destination);
    src.start(0);
    return { samples: (await ctx.startRendering()).getChannelData(0), plain };
  };
  const before = (await render(false)).samples, after = await render(true);
  // (how much of each lies well below the speaker's band, and well above it: the share of its energy
  // under BELOW_HZ and over ABOVE_HZ, each split by four one-pole sections, 24 dB an octave)
  const split = (samples, hz) => {
    const k = 1 - Math.exp((-2 * Math.PI * hz) / rate), s = [0, 0, 0, 0];
    let lowE = 0, highE = 0, total = 0;
    for (const x of samples) {
      s[0] += k * (x - s[0]); s[1] += k * (s[0] - s[1]); s[2] += k * (s[1] - s[2]); s[3] += k * (s[2] - s[3]);
      lowE += s[3] * s[3]; total += x * x;
    }
    // (above: what a cascade of four one-pole highpasses leaves)
    const hp = [0, 0, 0, 0], lp = [0, 0, 0, 0];
    for (const x of samples) {
      let v = x;
      for (let i = 0; i < 4; i++) { lp[i] += k * (v - lp[i]); hp[i] = v - lp[i]; v = hp[i]; }
      highE += v * v;
    }
    return { low: lowE / total, high: highE / total };
  };
  let peak = 0;
  for (const v of after.samples) peak = Math.max(peak, Math.abs(v));
  const f32 = new Uint8Array(after.samples.buffer, after.samples.byteOffset, after.samples.byteLength);
  let binary = '';
  for (let i = 0; i < f32.length; i += 0x8000) binary += String.fromCharCode(...f32.subarray(i, i + 0x8000));
  return {
    f32: btoa(binary), channels: decoded.numberOfChannels, seconds: decoded.duration, frames: decoded.length, peak, plain: after.plain,
    below: { recording: split(before, BELOW_HZ).low, heard: split(after.samples, BELOW_HZ).low },
    above: { recording: split(before, ABOVE_HZ).high, heard: split(after.samples, ABOVE_HZ).high },
  };
}

/** AAC in an MPEG-4 file from 32-bit float mono samples (ffmpeg; its MPEG-4 writer needs a file it can seek in). */
function encode(f32) {
  const dir = mkdtempSync(join(tmpdir(), 'bay-fm-host-')), out = join(dir, 'line.m4a');
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', 'pipe:0',
      '-c:a', 'aac', '-b:a', BITRATE, '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-f', 'ipod', out], { input: f32 });
    return readFileSync(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function captureBayFmHost({ log = console.log } = {}) {
  const lines = hostLines();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><body></body></html>');
    // (the game's own radio-tone.mjs, as a module of the page)
    await page.addScriptTag({ type: 'module', content: readText(TONE) + '\nwindow.__radioTone = { createRadioTone, RADIO_TONE };\n' });
    await page.waitForFunction(() => Boolean(window.__radioTone));
    const files = new Map(), clips = {};
    for (const [host, ids] of Object.entries(lines)) {
      clips[host] = {};
      for (const id of ids) {
        const mp3 = readFileSync(new URL(recordingOf(host, id), root)).toString('base64');
        const got = await page.evaluate(pageRender, { mp3, rate: SAMPLE_RATE });
        // The line must be the recording through the game's tone: the whole chain built, the band's
        // two ends lower than in the recording, not silent.
        if (got.plain) throw new Error(`${host}/${id}: the page's audio built the tone's plain path`);
        if (!(got.peak > 0.01)) throw new Error(`${host}/${id}: silent (peak ${got.peak})`);
        if (!(got.below.heard < got.below.recording && got.above.heard < got.above.recording))
          throw new Error(`${host}/${id}: not in the speaker's band (${JSON.stringify({ below: got.below, above: got.above })})`);
        const file = encode(Buffer.from(got.f32, 'base64'));
        const name = `${host}/${id}.m4a`;
        files.set(name, file);
        clips[host][id] = {
          file: name, sha256: sha(file), bytes: file.length, rate: SAMPLE_RATE, channels: got.channels,
          seconds: Number(got.seconds.toFixed(6)), frames: got.frames, peak: Number(got.peak.toFixed(4)),
          below: { recording: Number(got.below.recording.toExponential(2)), heard: Number(got.below.heard.toExponential(2)) },
          above: { recording: Number(got.above.recording.toExponential(2)), heard: Number(got.above.heard.toExponential(2)) },
        };
        log(`${host}/${id}: ${got.seconds.toFixed(3)} s, peak ${got.peak.toFixed(3)}, below ${got.below.recording.toFixed(3)} -> ${got.below.heard.toFixed(3)}, above ${got.above.recording.toExponential(1)} -> ${got.above.heard.toExponential(1)}, ${Math.round(file.length / 1024)} KB`);
      }
    }
    const ffmpeg = execFileSync('ffmpeg', ['-hide_banner', '-version']).toString().split('\n')[0];
    const record = {
      format: HOST_FORMAT, formatVersion: HOST_FORMAT_VERSION,
      inputs: hostInputs(),
      source: `${TONE} createRadioTone, as radio-host.mjs puts the host's recordings through it`,
      rendered: { level: 1, channels: 'mono', rate: SAMPLE_RATE, tail: 0.05, codec: 'aac', bitrate: BITRATE },
      clips,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, encoder: ffmpeg, platform: process.platform },
    };
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and clips, checked against each other; null when there is none. */
export function readBayFmHost() {
  if (!existsSync(HOST_FILE)) return null;
  const record = JSON.parse(readFileSync(HOST_FILE, 'utf8'));
  const files = new Map();
  for (const [host, lines] of Object.entries(record.clips)) {
    for (const [id, info] of Object.entries(lines)) {
      const url = new URL(info.file, HOST_DIR);
      if (!existsSync(url)) throw new Error(`Bay FM host: ${info.file} is missing (run node ${TOOL})`);
      const bytes = readFileSync(url);
      if (sha(bytes) !== info.sha256) throw new Error(`Bay FM host: ${info.file} is not the clip its record names (run node ${TOOL})`);
      files.set(`${host}/${id}`, bytes);
    }
  }
  return { record, files };
}

/** Why the committed clips are stale, or null when they are what the game's tone, script and recordings make now. */
export function bayFmHostStale() {
  let got;
  try { got = readBayFmHost(); } catch (e) { return e.message; }
  if (!got) return 'no clips yet';
  if (got.record.format !== HOST_FORMAT || got.record.formatVersion !== HOST_FORMAT_VERSION) return 'another format';
  const now = hostInputs();
  const changed = Object.keys({ ...now, ...got.record.inputs }).filter((k) => now[k] !== got.record.inputs[k]);
  if (changed.length) return `changed since the capture: ${changed.slice(0, 6).join(', ')}${changed.length > 6 ? ', ...' : ''}`;
  const missing = Object.entries(hostLines()).flatMap(([host, ids]) => ids.filter((id) => !got.files.has(`${host}/${id}`)).map((id) => `${host}/${id}`));
  return missing.length ? `no clip for ${missing.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = bayFmHostStale();
    if (why) { console.error(`Bay FM's host as heard in the cab is stale (${why}): run node ${TOOL}`); process.exit(1); }
    const lines = hostLines();
    console.log(`Bay FM's host as heard in the cab is up to date (${Object.values(lines).reduce((n, ids) => n + ids.length, 0)} lines)`);
  } else {
    const started = Date.now();
    const { record, files } = await captureBayFmHost();
    if (existsSync(HOST_DIR)) rmSync(HOST_DIR, { recursive: true });
    for (const [name, bytes] of files) {
      const url = new URL(name, HOST_DIR);
      mkdirSync(new URL('./', url), { recursive: true });
      writeFileSync(url, bytes);
    }
    writeFileSync(HOST_FILE, JSON.stringify(record, null, 1) + '\n');
    const bytes = [...files.values()].reduce((a, b) => a + b.length, 0);
    console.log(`wrote ${files.size} clips (${Math.round(bytes / 1024)} KB) and ${fileURLToPath(HOST_FILE)} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  }
}
