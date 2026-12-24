// The start song's native path (WebKit) on a real media player, outside the game: plays the first song through
// waterfront/bay-fm/first-track.mjs startNativeOpening, the way waterfront/radio.js wires it (Web Audio, the
// move fade), and reports the requests, the player's events, each move's time and the silent stretches in
// the output.
//   node scripts/qa/waterfront/song-move.mjs [--webkit | --chrome] [--block] [--port 5181]
//   --block   hold the page's main thread past the opening's end (23 s): the URL must take over at 21.8 s
// Default: the street "shows" 4 s after the press, so the rest comes and the player moves to the whole song.
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDir } from '../../serve-waterfront.mjs';

const args = process.argv.slice(2), has = name => args.includes('--' + name);
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const { chromium, webkit } = createRequire(path.join(repo, 'package.json'))('@playwright/test');

const page = `<!doctype html><meta charset="utf-8"><button id="go">go</button>
<script type="module">
import { startNativeOpening } from './first-track.mjs';
const log = window.__log = [], t = () => +(performance.now() / 1000).toFixed(3);
document.getElementById('go').addEventListener('click', () => {
  const context = new AudioContext(), player = new Audio();
  const moveGain = context.createGain(), analyser = context.createAnalyser();
  analyser.fftSize = 512;
  context.createMediaElementSource(player).connect(moveGain);
  moveGain.connect(analyser);
  analyser.connect(context.destination);
  for (const name of ['playing', 'pause', 'waiting', 'ended', 'emptied', 'loadedmetadata', 'seeked', 'error'])
    player.addEventListener(name, () => log.push([t(), name, +player.currentTime.toFixed(3), player.src.slice(0, 12)]));
  const fade = (level, seconds) => {
    const at = context.currentTime;
    moveGain.gain.cancelScheduledValues(at);
    moveGain.gain.setValueAtTime(moveGain.gain.value, at);
    moveGain.gain.linearRampToValueAtTime(level, at + seconds);
    return new Promise(resolve => setTimeout(resolve, seconds * 1000));
  };
  let cancel;
  const fallback = position => {
    log.push([t(), 'fallback', position]);
    cancel = null;
    player.src = 'song.mp3';
    if (position > 0) player.currentTime = position;
    player.play();
  };
  player.addEventListener('ended', () => { if (!cancel?.ended?.()) log.push([t(), 'NEXT SONG']); });
  cancel = startNativeOpening(player, 'song.mp3', fallback, { shown: () => !!window.__shown, fade });
  player.play().catch(error => log.push([t(), 'play rejected', error.name]));
  const data = new Float32Array(analyser.fftSize), levels = window.__levels = [];
  setInterval(() => {
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    levels.push([t(), Math.sqrt(sum / data.length), +player.currentTime.toFixed(3)]);
  }, 10);
  window.__moves = () => performance.getEntriesByName('radio move')
    .map(e => [+(e.startTime / 1000).toFixed(3), +e.duration.toFixed(1), e.detail?.at]);
});
</script>`;

const dir = await mkdtemp(path.join(os.tmpdir(), 'song-move-'));
await writeFile(path.join(dir, 'index.html'), page);
await copyFile(path.join(repo, 'waterfront/bay-fm/first-track.mjs'), path.join(dir, 'first-track.mjs'));
await copyFile(path.join(repo, 'waterfront/assets/radio/suno/all-i-want-is-tonight.mp3'), path.join(dir, 'song.mp3'));
const port = Number(opt('port', 5181));
const server = await serveDir(dir, port, { gzip: false });
const browser = has('webkit') ? await webkit.launch()
  : has('chrome') ? await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const tab = await (await browser.newContext()).newPage();
  const asks = [];
  tab.on('request', r => { if (/song\.mp3/.test(r.url())) asks.push(r.headers().range ?? 'whole'); });
  tab.on('pageerror', e => console.log('page error:', e.message));
  await tab.goto(`http://127.0.0.1:${port}/`);
  await tab.click('#go');
  if (has('block')) {
    await tab.waitForTimeout(1500);
    await tab.evaluate(() => { const end = performance.now() + 23000; while (performance.now() < end) { /* a long task */ } });
    await tab.waitForTimeout(4000);
  } else {
    await tab.waitForTimeout(4000);
    await tab.evaluate(() => { window.__shown = true; });
    await tab.waitForTimeout(5000);
  }
  const out = await tab.evaluate(() => ({ log: window.__log, moves: window.__moves(), levels: window.__levels }));
  console.log('requests:', asks.join(', '));
  console.log('moves [start s, ms, at s]:', JSON.stringify(out.moves));
  for (const row of out.log) console.log('event', JSON.stringify(row));
  // Silent stretches (level under 1e-4) after the music first sounds; none at all means no output was rendered.
  const levels = out.levels, first = levels.findIndex(r => r[1] > 1e-3), gaps = [];
  let from = null;
  for (let i = Math.max(first, 0); first >= 0 && i < levels.length; i++) {
    const quiet = levels[i][1] < 1e-4;
    if (quiet && !from) from = levels[i];
    if (!quiet && from) { gaps.push({ at: from[0], ms: Math.round((levels[i][0] - from[0]) * 1000), song: [from[2], levels[i][2]] }); from = null; }
  }
  console.log(first < 0 ? 'no output level seen (the browser rendered no audio)' : 'music from ' + levels[first][0] + ' s; silent stretches: ' + JSON.stringify(gaps));
  console.log('last sample [s, level, song s]:', JSON.stringify(levels.at(-1)));
} finally {
  await browser.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
