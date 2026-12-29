// Record one race trailer shot frame by frame (reel v7: jump-field-front, taxi-wins, drift-palace).
// Loads the game with ?perf&hold=1&quality=cinema&texGate=0 plus the shot's own query, waits until the shot is staged
// and the city has settled, then holds the game clock (window.__waterfront.film({ clock: true })) and hands it
// exactly 1/fps per kept frame (tick), so water, smoke and cars move at film speed however slow the capture is.
// Two shot APIs share window.__trailer: trailer/index.js (info().phase 'ready', roll(), info().duration) and
// california-jump/index.js (info().phase 'stage', run(), info().length).
//
//   node scripts/qa/waterfront/reel/record-shot.mjs --url http://127.0.0.1:<port>/waterfront/ --query '<shot query>'
//        --out <file.mp4> [--seconds <s>] [--fps 30] [--size 1920x1080]
import { writeFile } from 'node:fs/promises';
import { frameDirectory, frameSize } from './frames.mjs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def = null) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const base = opt('url'), query = opt('query'), out = opt('out');
if (!base || !query || !out) { console.error('usage: record-shot.mjs --url <game url> --query <shot query> --out <file.mp4> [--seconds s] [--fps 30] [--size 1920x1080]'); process.exit(2); }
const fps = +opt('fps', 30), [width, height] = frameSize(opt('size', '1920x1080'), fps);
const url = new URL(base);
url.search = query.replace(/^\?/, '') + '&hold=1&quality=cinema&texGate=0';
if (!url.searchParams.has('perf')) url.searchParams.set('perf', '1');

const { chromium } = createRequire(path.join(process.cwd(), 'package.json'))('@playwright/test');
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', ...(process.platform === 'darwin' ? ['--ignore-gpu-blocklist', '--use-angle=metal'] : [])] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
await page.addInitScript(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const t0 = Date.now(), log = (m) => console.log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(5)} s  ${m}`);
const frames = path.join(path.dirname(out), path.basename(out, '.mp4') + '-frames');
try {
  log('load ' + url.href);
  await page.goto(url.href, { timeout: 180000 });
  await page.waitForFunction(() => window.__trailer?.info, null, { timeout: 180000 });
  const kind = await page.evaluate(() => (typeof window.__trailer.roll === 'function' ? 'trailer' : 'jump'));
  // staged: the trailer preset's own preload (phase 'ready'); the jump: the city settled round the stage
  if (kind === 'trailer') {
    await page.waitForFunction(() => window.__trailer.info().phase === 'ready', null, { timeout: 600000, polling: 500 });
  } else {
    // (the jump runs only in play: leave the menu with the game's own start button, then hide every overlay)
    await page.waitForSelector('#drive:not([disabled])', { timeout: 180000 });
    await page.click('#drive');
    await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 60000 });
    await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important } body { cursor:none }' });
    let last = null, same = 0;
    for (let i = 0; i < 400 && same < 4; i++) {
      await page.waitForTimeout(500);
      const k = await page.evaluate(() => {
        const w = window.__waterfront.info();
        if (!w.cityLoad?.settled) return null;
        const shot = window.__trailer.info();
        if (shot.field && (!shot.fieldCars?.length || !shot.fieldCars.every(car => car.loaded === true))) return null;
        return w.triangles + ':' + w.draws;
      });
      same = k && k === last ? same + 1 : 0; last = k;
    }
    if (same < 4) throw Error('Jump staging timed out waiting for a settled city, stable geometry and any required field cars');
    await page.waitForTimeout(3000);
  }
  const info = await checkedShotInfo();
  if (info.preload?.unsettled > 0 || info.preload?.back === false) {
    throw Error(`Trailer preload did not settle: ${JSON.stringify(info.preload)}`);
  }
  const seconds = +opt('seconds', kind === 'trailer' ? info.duration : info.length);
  log(`${kind} ${info.id ?? info.preset} staged; ${seconds} s at ${fps} fps`);
  await page.evaluate((kind) => { window.__waterfront.film({ clock: true }); return kind === 'trailer' ? window.__trailer.roll() : window.__trailer.run(); }, kind);
  const n = Math.round(seconds * fps);
  if (!Number.isSafeInteger(n) || n < 1) throw Error('Expected at least one frame');
  await frameDirectory(frames);
  for (let f = 0; f < n; f++) {
    const failure = await page.evaluate(async (dt) => {
      window.__waterfront.tick(dt);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return window.__waterfrontFailure;
    }, 1 / fps);
    checkRecovery(failure);
    await writeFile(path.join(frames, String(f).padStart(5, '0') + '.jpg'), await page.screenshot({ type: 'jpeg', quality: 95 }));
    if (f % 150 === 0) log(`frame ${f}/${n}`);
  }
  const end = await checkedShotInfo();
  execFileSync('ffmpeg', ['-loglevel', 'error', '-n', '-framerate', String(fps), '-i', path.join(frames, '%05d.jpg'), '-c:v', 'libx264', '-crf', '15', '-preset', 'slow', '-pix_fmt', 'yuv420p', out]);
  log(`wrote ${out} (${n} frames); shot errors ${JSON.stringify(end.errors ?? [])}; page errors ${errors.length}`);
} finally { await browser.close(); }

function checkRecovery(failure) {
  if (failure) throw Error(`Game recovery: ${failure.error_message ?? failure.message ?? 'unknown failure'}`);
}

async function checkedShotInfo() {
  const { info, failure } = await page.evaluate(() => ({ info: window.__trailer.info(), failure: window.__waterfrontFailure }));
  checkRecovery(failure);
  if (errors.length || info.errors?.length) {
    throw Error(`Capture failed; page errors: ${JSON.stringify(errors)}; shot errors: ${JSON.stringify(info.errors ?? [])}`);
  }
  return info;
}
