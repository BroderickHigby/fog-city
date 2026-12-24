// The first song from memory (waterfront/bay-fm/memory-song.mjs) in Safari's engine, outside the game, on a page as busy as
// the game's start. Records what goes to the speakers and compares it with the song, sample by sample. Each start plays
// another song of the radio, on a sound output of 48 kHz and then 44.1 kHz in turn.
//   node scripts/qa/waterfront/memory-song.mjs [webkit | chromium | chrome] [starts] [seconds of each start]
// A start fails when the page stops, when the music is silent for more than a tenth of a second after its first sound, when
// another place of the song plays than it says, or when the browser would not let the next song play.
// (The way that was live on 2026-12-24, a new source for Safari's player while it plays, went silent in 5 of 12 such starts.)
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serveDir } from '../../serve-waterfront.mjs';

const [engine = 'webkit', starts = '6', seconds = '30'] = process.argv.slice(2);
const { chromium, webkit } = createRequire(import.meta.url)('@playwright/test');
const headless = !process.env.SMOKE_HEADED; // (on a virtual screen: without a window WebKit can freeze on Linux)
const launch = () => (engine === 'webkit' ? webkit.launch({ headless })
  : chromium.launch({ headless, ...(engine === 'chrome' ? { channel: 'chrome' } : { executablePath: process.env.CHROMIUM_PATH || undefined }) }));
const port = Number(process.env.PORT ?? 5181), server = await serveDir(fileURLToPath(new URL('../../../', import.meta.url)), port, { gzip: false });
const songs = [...readFileSync(new URL('../../../waterfront/radio.js', import.meta.url), 'utf8').matchAll(/from '\.(\/assets\/radio\/[^']+\.mp3)\?url'/g)].map(([, name]) => name);

let bad = 0;
for (let n = 1; n <= Number(starts); n++) {
  const browser = await launch(), faults = [], song = songs[(n - 1) % songs.length], rate = n % 2 ? 48000 : 44100;
  try {
    const page = await browser.newPage();
    page.on('pageerror', error => faults.push(error.message));
    await page.goto(`http://127.0.0.1:${port}/scripts/qa/waterfront/memory-song.html?${new URLSearchParams({ seconds, song, rate })}`);
    await page.click('#go');
    await page.waitForFunction(() => window.__heard, undefined, { timeout: Number(seconds) * 1000 + 30000 });
    const { first, longest, silent, wrong, said, next } = await page.evaluate(() => window.__heard);
    if (first === null) faults.push('no sound');
    if (longest > .1) faults.push(`silent for ${longest.toFixed(2)} s at ${silent[0]} s`);
    if (wrong.length) faults.push(`another place plays at ${wrong.slice(0, 5).join(', ')} s`);
    if (said.some(([, name]) => name === 'error')) faults.push('it gave up');
    if (next !== 'plays') faults.push(`the next song may not play: ${next}`);
    console.log(`start ${n}, ${song.split('/').at(-1)} at ${rate} Hz: ${faults.length ? 'FAULT ' + faults.join(', ') + ' ' + JSON.stringify(said) : 'ok'}; first sound after ${first?.toFixed(2)} s, longest silence ${longest.toFixed(2)} s`);
  } catch (error) {
    faults.push(error.message);
    console.log(`start ${n}, ${song} at ${rate} Hz: FAULT the page stopped: ${error.message.split('\n')[0]}`);
  } finally { await browser.close().catch(() => {}); }
  if (faults.length) bad++;
}
server.close();
console.log(bad ? `${bad} of ${starts} starts have a fault` : `all ${starts} starts are good`);
process.exit(bad ? 1 : 0);
