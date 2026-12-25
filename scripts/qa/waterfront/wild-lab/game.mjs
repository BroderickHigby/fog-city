// A wild surprise in the full game: puts the car beside it, drives, writes what it did and takes pictures.
//   node scripts/qa/waterfront/wild-lab/game.mjs OUT trex [high|low]        (evals: the pass or fail tests of the task board)
//        (a dev server on 127.0.0.1:4321 must run)
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
const [out, id = 'trex', quality = 'low'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const { default: play } = await import('./' + (id.startsWith('evals') ? id : 'play-' + id) + '.mjs');
const t0 = Date.now(), log = (...a) => console.log('[' + ((Date.now() - t0) / 1000).toFixed(0).padStart(4) + ' s]', ...a);
const own = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ ...(existsSync(own) ? { executablePath: own } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } }), errors = [];
page.on('pageerror', (e) => { errors.push(String(e)); log('PAGE', String(e).slice(0, 300)); });
page.on('console', (m) => { if (process.env.ALL || /\[wild\]|\[loops\]|shader|Shader/i.test(m.text())) log(m.type(), m.text().slice(0, 500)); });
await page.goto('http://127.0.0.1:' + (process.env.PORT ?? 4321) + '/waterfront/?' + new URLSearchParams({ perf: '1', mute: '1', quality, analytics: 'off', weather: 'clear', ...(play.stay ? {} : { wild: id }) }), { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => { const b = document.getElementById('drive'); return window.__waterfront?.info?.().mode === 'intro' && b && !b.disabled && b.getClientRects().length > 0; }, null, { timeout: 600_000 });
log('menu');
await page.evaluate(() => document.getElementById('drive').click());
await page.waitForFunction(() => window.__waterfront.info().mode === 'driver' && window.__fogLoops, null, { timeout: 600_000 });
log('driving');
/** One drawn frame that carries `s` game seconds. */
const tick = (s) => page.evaluate((k) => new Promise((done) => { window.__waterfront.film({ clock: true }); window.__waterfront.tick(k); requestAnimationFrame(() => requestAnimationFrame(done)); }), s);
const state = () => page.evaluate(() => { const i = window.__waterfront.info(), w = window.__fogLoops.module('wild'); return { car: { x: i.car.x, z: i.car.z, v: i.car.speed, y: i.car.y, up: !i.car.grounded }, wild: w?.info(), note: window.__fogLoops.notes.info().showing?.title ?? null, cash: i.shift ?? null }; });
// (software WebGL draws about one frame a second: only the frames that become a picture are drawn)
const drawing = (on) => page.evaluate((want) => {
  const gl = document.querySelector('#world canvas')?.getContext('webgl2') ?? null;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'blitFramebuffer']) if (want) delete gl[name]; else gl[name] = () => {};
}, on);
const shot = async (name) => { await drawing(true); await tick(1 / 60); await page.screenshot({ path: out + '/' + name + '.jpg', type: 'jpeg', quality: 88, timeout: 60_000 }).catch((e) => log('no picture ' + name + ': ' + e.name)); await drawing(false); };
await drawing(false);
await play({ out, page, tick, state, shot, log });
log('page errors: ' + errors.length);
await browser.close();
