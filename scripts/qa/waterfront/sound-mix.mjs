#!/usr/bin/env node
// node scripts/qa/waterfront/sound-mix.mjs [--out <dir>] [--model foschia-spider] [--song <mp3>] [--trim <the song's own level in radio.js>] [--steady 30,70,120]
//
// How loud is each part of the website game's sound? Plays the game's own sound code (car-sound.mjs, nos-sound.mjs,
// radio-tone.mjs, the levels of mix.mjs) along a scripted drive, off line and in seconds, and prints the loudness of
// each part in LUFS. With --out it keeps the WAV files, so two versions can be heard and compared. Not in the drive:
// crashes, Dax's lines, and the steps the music and the engine take back under a voice. Needs ffmpeg.
// The drive: 4 s idle, full gas, NOS at 16 s (one bottle) and 19 s (two), off the gas at 26 s.
// With --steady: 5 s at each of these speeds (mph) in place of that drive, full gas all the time (the loudest engine).
import { createServer } from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '..', '..', '..'), RADIO = join(ROOT, 'waterfront', 'assets', 'radio');
const value = (name, d) => { const i = process.argv.indexOf('--' + name); return i < 0 ? d : process.argv[i + 1]; };
const work = mkdtempSync(join(tmpdir(), 'sound-mix-')), out = resolve(value('out', work));
const song = resolve(value('song', join(RADIO, 'suno', 'dancing-all-night.mp3'))), line = join(RADIO, 'guide', 'a', 'bay-bridge.mp3');
mkdirSync(out, { recursive: true });

const steady = value('steady', '').split(',').filter(Boolean).map(Number);
const drive = steady.flatMap((mph) => Array.from({ length: 5 * 60 }, () => [mph / 2.23694, 1, 0]));
for (let i = 0, v = 0; !steady.length && i < 34 * 60; i++) {
  const t = i / 60, gas = t >= 4 && t < 26 ? 1 : 0, nos = (t >= 16 && t < 17) || (t >= 19 && t < 21) ? 1 : 0;
  v = gas ? v + (v < 27 ? 14.7 : Math.max(-3, Math.min(9, ((nos ? 80 : 67) - v) * 0.55))) / 60 : Math.max(0, v - 6 / 60);
  drive.push([v, gas, nos]);
}

await build({ configFile: false, root: import.meta.dirname, logLevel: 'error', publicDir: false,
  build: { outDir: work, emptyOutDir: false, minify: false, lib: { entry: join(import.meta.dirname, 'sound-mix.page.js'), formats: ['es'], fileName: () => 'page.js' } } });
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost').pathname.replace('/city-assets/', '/');
  if (url.startsWith('/save/')) {
    const parts = [];
    request.on('data', (d) => parts.push(d)).on('end', () => {
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', '-', join(out, url.slice(6) + '.wav')], { input: Buffer.concat(parts) });
      response.end();
    });
    return;
  }
  if (url === '/') { response.setHeader('content-type', 'text/html'); response.end('<script type="module" src="/page.js"></script>'); return; }
  const file = { '/page.js': join(work, 'page.js'), '/song.mp3': song, '/line.mp3': line }[url] ?? join(ROOT, 'public', url);
  if (!existsSync(file)) { response.statusCode = 404; response.end(); return; }
  if (url === '/page.js') response.setHeader('content-type', 'text/javascript');
  createReadStream(file).pipe(response);
}).listen(0, '127.0.0.1');
await new Promise((done) => server.on('listening', done));
const browser = await chromium.launch(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
await Promise.all(['engine', 'nos', 'music', 'host', 'all'].map(async (part) => {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.render);
  await page.evaluate((o) => window.render(o), { drive, part, model: value('model', 'foschia-spider'), song: '/song.mp3', trim: Number(value('trim', 1)), line: '/line.mp3', lineAt: 10.5 });
}));
await browser.close();
server.close();

/** Loudness (LUFS) of `seconds` of a part from `from`. */
function loudness(part, from, seconds) {
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(from), '-t', String(seconds), '-i', join(out, part + '.wav'), '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const found = Number(log.slice(log.lastIndexOf('Summary:')).match(/I:\s+(-?[\d.]+)/)?.[1]);
  return found > -69 ? found.toFixed(1) : '-';
}
const rows = steady.length ? steady.map((mph, i) => [`${mph} mph`, 5 * i + 2.5, 2.8]) : [['idle', 1, 3], ['pulling away', 4.5, 2], ['full gas, steady', 12, 4], ['NOS', 16.5, 1], ['NOS, two bottles', 19.5, 2], ['off the gas', 27, 4]];
console.log(['LUFS'.padEnd(18), 'engine', 'nos', 'music', 'host', 'all'].join('\t'));
for (const [name, from, seconds] of rows) console.log([name.padEnd(18), ...['engine', 'nos', 'music', 'host', 'all'].map((p) => loudness(p, from, seconds))].join('\t'));
if (out !== work) console.log(`WAV files: ${out} (${readdirSync(out).filter((f) => f.endsWith('.wav')).join(', ')})`);
