import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [site, directory, expectedRevision] = process.argv.slice(2);
if (!site || !directory) throw Error('Usage: node scripts/qa/waterfront/live.mjs <site-url> <output-directory> [git-sha]');
const url = new URL(site);
await fs.mkdir(directory, { recursive: true });
const mobile = process.env.WATERFRONT_MOBILE === '1';
const browser = await chromium.launch({
  channel: process.env.WATERFRONT_BROWSER_CHANNEL || undefined,
  args: ['--mute-audio', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
  isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1,
});
const results = [];
const report = {site, expectedRevision, browser: browser.version(), results};
try {
  if (expectedRevision) {
    const release = new URL('release.json', url);
    release.searchParams.set('revision', expectedRevision);
    // New deployments can reach different edges a few seconds apart.
    const deadline = Date.now() + 120000;
    let observed = 'No response';
    while (Date.now() < deadline) {
      try {
        const response = await context.request.get(release.href, {timeout: Math.min(10000, deadline - Date.now())});
        observed = response.ok() ? (await response.text()).slice(0, 120).trim() : 'HTTP ' + response.status();
        if (response.ok() && JSON.parse(observed).revision === expectedRevision) {
          report.markerRevision = expectedRevision;
          break;
        }
      } catch (error) {
        observed = error.message;
      }
      await new Promise(resolve => setTimeout(resolve, Math.min(5000, Math.max(0, deadline - Date.now()))));
    }
    assert.equal(report.markerRevision, expectedRevision, 'Public release marker did not match: ' + observed);
  }
  await context.addInitScript(() => performance.setResourceTimingBufferSize(8000));
  for (const cache of ['cold', 'warm']) {
    const page = await context.newPage();
    const errors = [];
    const sample = {cache, mobile, errors};
    results.push(sample);
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => {
      const failure = request.failure()?.errorText ?? 'request failed';
      if (new URL(request.url()).origin === url.origin && !failure.includes('ERR_ABORTED')) errors.push(failure + ' ' + request.url());
    });
    page.on('response', response => {
      const address = new URL(response.url());
      if (address.origin !== url.origin) return;
      if (response.status() >= 400 || (/\.(?:glb|webp|bin|js|json|wasm|css)$/.test(address.pathname) &&
          response.headers()['content-type']?.includes('text/html'))) {
        errors.push(response.status() + ' ' + address.pathname);
      }
    });
    const game = new URL(url);
    game.searchParams.set('perf', '1');
    game.searchParams.set('view', 'ferry');
    try {
      const response = await page.goto(game.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
      assert.equal(response?.status(), 200);
      sample.documentRevision = await page.evaluate(() => document.querySelector('meta[name="fogcity-revision"]')?.content ?? null);
      if (expectedRevision) assert.equal(sample.documentRevision, expectedRevision, 'The loaded game HTML is stale');
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' &&
        !window.document.getElementById('drive').disabled, null, { timeout: 180000, polling: 250 });
      sample.readyMs = await page.evaluate(() => Math.round(performance.now()));
      await page.locator('#drive').click();
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'driver', null, { timeout: 30000, polling: 100 });
      sample.drivingMs = await page.evaluate(() => Math.round(performance.now()));
      await page.waitForFunction(() => window.__waterfront?.info().cityLoad.settled, null, { timeout: 180000, polling: 500 });
      sample.settledMs = await page.evaluate(() => Math.round(performance.now()));
      const startCar = await page.evaluate(() => window.__waterfront.info().car);
      await page.keyboard.down('ArrowUp');
      const metrics = await page.evaluate(async () => {
        const info = window.__waterfront.info();
        const frames = [];
        const start = performance.now();
        let previous = await new Promise(requestAnimationFrame);
        while (previous - start < 3000 || frames.length < 6) {
          const time = await new Promise(requestAnimationFrame);
          frames.push(time - previous);
          previous = time;
        }
        frames.sort((a,b) => a-b);
        const car = window.__waterfront.info().car;
        const nav = performance.getEntriesByType('navigation')[0];
        const resources = performance.getEntriesByType('resource');
        return {
          carX: car.x, carZ: car.z,
          navigationTtfbMs: Math.round(nav.responseStart - nav.startTime),
          firstContentfulPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
          transferBytes: resources.reduce((total, resource) => total + resource.transferSize, nav.transferSize),
          resources: resources.length, cityTiles: info.cityLoad.drawn.length, missingLandmarks: info.cityLoad.landmarksMissing,
          triangles: info.triangles, draws: info.draws, frameSamples: frames.length,
          frameMedianMs: Math.round(frames[Math.floor(frames.length / 2)] * 10) / 10,
          frameP95Ms: Math.round(frames[Math.ceil(frames.length * .95) - 1] * 10) / 10,
        };
      });
      await page.keyboard.up('ArrowUp');
      Object.assign(sample, metrics);
      sample.distanceMetres = Math.round(Math.hypot(metrics.carX - startCar.x, metrics.carZ - startCar.z) * 100) / 100;
      await page.screenshot({path: path.join(directory, cache + '.jpg'), type: 'jpeg', quality: 78});
      console.log(JSON.stringify(sample));
      assert(sample.distanceMetres > 0.25, 'Cab did not move while accelerating');
      assert(metrics.cityTiles > 0 && metrics.triangles > 0, 'Empty city');
      assert.deepEqual(metrics.missingLandmarks, [], 'City reported missing landmarks');
      assert.deepEqual(errors, [], 'Game errors');
    } catch (error) {
      sample.failure = error.message;
      await page.screenshot({path: path.join(directory, cache + '-failure.jpg'), timeout: 5000}).catch(() => {});
      throw error;
    } finally { await page.close(); }
  }
} catch (error) {
  report.failure = error.message;
  throw error;
} finally {
  await fs.writeFile(path.join(directory, 'latency.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
