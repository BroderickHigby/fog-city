import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { STREET_TABLES } from '../../../waterfront/load-time/street-tables.mjs';

if (!process.argv[2]) throw Error('Pass the standalone waterfront build directory.');
const directory = path.resolve(process.argv[2]);
const base = '/releases/waterfront/';
const server = await preview({
  configFile: false, root: path.dirname(directory), publicDir: false, base, build: {outDir: directory},
  preview: {host: '127.0.0.1', port: 0, open: false},
});
let browser;
try {
  const { port } = server.httpServer.address();
  const origin = 'http://127.0.0.1:' + port;
  const launch = process.env.WATERFRONT_BROWSER_CHANNEL ? {channel: process.env.WATERFRONT_BROWSER_CHANNEL} : {};
  browser = await chromium.launch({...launch, args: ['--enable-unsafe-swiftshader']});
  const page = await browser.newPage({viewport: {width: 480, height: 320}, isMobile: true, hasTouch: true, deviceScaleFactor: 1});
  const locations = new Set();
  const requests = new Set();
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  // An attempted fallback can fail before the server sends a response.
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === origin && url.protocol === 'http:') requests.add(url.pathname);
  });
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.protocol !== 'http:' || url.origin !== origin) return;
    locations.add(url.pathname);
    if (response.status() >= 400 || !url.pathname.startsWith(base)) failures.push(response.status() + ' ' + url.pathname);
    if (url.pathname.includes('/city-assets/') && response.headers()['content-type']?.includes('text/html'))
      failures.push('Received HTML for ' + url.pathname);
  });
  await page.goto(origin + base + '?perf=1&quality=low&view=ferry', {waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, {timeout: 180000});
  await page.getByRole('button', {name: 'Take the wheel'}).dispatchEvent('click', {detail: 1});
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'driver', null, {timeout: 30000});
  // A stale fixed-width game canvas used to scale down the whole phone HUD after rotation.
  for (const viewport of [{width: 568, height: 320}, {width: 320, height: 568}]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(({width, height}) => {
      const canvas = document.querySelector('#world canvas');
      return canvas.width === width && canvas.height === height && canvas.clientWidth === width
        && Math.abs(window.visualViewport.scale - 1) < .01;
    }, viewport, {timeout: 30000});
  }
  // The start-area street pack (its gzip or its Brotli copy), then the rest of the city; never the citywide fallback file.
  const packs = [...locations].filter(path => path.startsWith(base + 'assets/') && /\/streets-start-[a-f0-9]{16}(\.br)?\.bin$/.test(path));
  assert.equal(packs.length, 1, 'exactly one start-area collision pack');
  assert(!requests.has(base + 'city-assets/tiles/sf/world.colliders.bin'), 'unexpected fallback to the citywide collision pack');
  for (const name of ['street-tables', 'walk-0', 'walk-1'])
    assert([...locations].some(url => url.startsWith(base + 'assets/' + name + '-')), name);
  for (const file of STREET_TABLES)
    assert(!requests.has(base + 'city-assets/tiles/sf/' + file), 'unexpected fallback to ' + file);
  for (const i of [0, 1])
    assert(!requests.has(base + 'city-assets/models/humanoid-vat-adult-lod' + i + '.bin'), 'unexpected animation fallback');
  assert([...locations].some(url => url.startsWith(base + 'city-assets/models/') && url.endsWith('.glb')));
  const credits = await page.request.get(origin + base + 'north-beach/credits.html');
  assert.equal(credits.status(), 200);
  for (const [, link] of (await credits.text()).matchAll(/href="([^"]*city-assets\/[^"]+)"/g)) {
    const absolute = new URL(link, credits.url());
    assert(absolute.pathname.startsWith(base + 'city-assets/'), absolute.href);
    const response = await page.request.head(absolute.href);
    assert(response.ok() && !response.headers()['content-type']?.includes('text/html'), absolute.href);
  }
  assert.deepEqual(failures, []);
  console.log('Nested waterfront build entered driver mode and served assets and storefront credits under ' + base);
} finally {
  await browser?.close();
  await server.close();
}
