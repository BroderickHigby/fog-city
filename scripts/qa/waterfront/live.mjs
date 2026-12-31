import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createFailedFiles, GRACE_MS } from './failed-files.mjs';
import { stillPicture, wrong } from './still-picture.mjs';

const [site, directory, expectedRevision] = process.argv.slice(2);
if (!site || !directory) throw Error('Usage: node scripts/qa/waterfront/live.mjs <site-url> <output-directory> [git-sha]');
const url = new URL(site);
await fs.mkdir(directory, { recursive: true });
const mobile = process.env.WATERFRONT_MOBILE === '1';
const software = process.env.WATERFRONT_PROFILE === 'ci-swiftshader';
const viewport = mobile ? {width: 390, height: 844} : software ? {width: 480, height: 320} : {width: 1280, height: 720};
const browser = await chromium.launch({
  channel: process.env.WATERFRONT_BROWSER_CHANNEL || undefined,
  args: ['--mute-audio', '--enable-unsafe-swiftshader', ...(software ? ['--use-angle=swiftshader'] : [])],
});
const context = await browser.newContext({
  viewport,
  isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1,
});
const results = [];
const report = {site, expectedRevision, browser: browser.version(), viewport,
  profile: software ? 'ci-swiftshader' : mobile ? 'mobile-viewport' : 'desktop', quality: software ? 'low' : 'default', results};
const saveReport = () => fs.writeFile(path.join(directory, 'latency.json'), JSON.stringify(report, null, 2));

// Renderer stalls can suspend animation frames and page timers. This deadline runs in Node.
async function bounded(task, ms, description) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(description + ' timed out after ' + ms + ' ms')), ms);
    })]);
  } finally { clearTimeout(timer); }
}

/** Close a page or the browser. Every visit is judged before that, so a busy machine that closes slowly is no fault of the
 *  game: it says so and goes on (2026-12-24: both visits were complete, and a release stopped at this). */
const close = (task, description) => bounded(task, 30000, description).catch(error => console.log('::warning title=Slow to close::' + error.message));

async function picture(page) {
  // CDP captures the compositor surface without waiting for Playwright's actionability frames.
  const session = await context.newCDPSession(page);
  try { return (await session.send('Page.captureScreenshot', {format: 'jpeg', quality: 78})).data; }
  finally { await session.detach().catch(() => {}); }
}
const savePicture = async (file, data) => fs.writeFile(file, Buffer.from(data, 'base64'));
// The picture waits for all the frames that the browser has already sent to a renderer without a graphics chip. GitHub's machines took
// 4 to 17 s for that with nothing wrong in the game (32 pictures, 2026-12-30); 15 of 40 failed releases ended only there, at 15 s.
const PICTURE_MS = 45000;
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
    const files = createFailedFiles(); // (a refused file that the game gets on a later try is no error)
    const sample = {cache, mobile, errors, recovered: files.recovered};
    results.push(sample);
    page.on('pageerror', error => errors.push(error.message));
    const open = new Map(); // requests without an end yet -> when they started
    page.on('request', request => open.set(request, Date.now()));
    page.on('requestfinished', request => open.delete(request));
    page.on('requestfailed', request => {
      open.delete(request);
      const failure = request.failure()?.errorText ?? 'request failed';
      const address = new URL(request.url());
      if (address.origin !== url.origin || failure.includes('ERR_ABORTED')) return;
      const final = files.lost(failure, address.pathname);
      if (final) errors.push(final);
    });
    page.on('response', response => {
      const address = new URL(response.url());
      if (address.origin !== url.origin) return;
      const failure = files.see(response.status(), address.pathname);
      if (failure) errors.push(failure);
      else if (response.ok() && /\.(?:glb|webp|bin|js|json|wasm|css)$/.test(address.pathname) &&
          response.headers()['content-type']?.includes('text/html')) errors.push(response.status() + ' ' + address.pathname);
    });
    const game = new URL(url);
    game.searchParams.set('perf', '1');
    game.searchParams.set('view', 'ferry');
    // Alone: the lobby puts a free player beside another driver, streets away, and the wait for the city began there anew at one
    // frame a second (2026-12-30: a good release was red after 300 s). lobby.mjs joins the lobby, in the same release job.
    game.searchParams.set('mp', '0');
    if (software) game.searchParams.set('quality', 'low');
    async function stage(name) {
      sample.stage = name;
      await saveReport();
    }
    try {
      await stage('navigate');
      const response = await page.goto(game.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
      assert.equal(response?.status(), 200);
      sample.documentRevision = await page.evaluate(() => document.querySelector('meta[name="fogcity-revision"]')?.content ?? null);
      if (expectedRevision) assert.equal(sample.documentRevision, expectedRevision, 'The loaded game HTML is stale');
      await stage('intro');
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' &&
        !window.document.getElementById('drive').disabled, null, { timeout: 180000, polling: 250 });
      sample.readyMs = await page.evaluate(() => Math.round(performance.now()));
      await stage('start driver');
      if (software) {
        // The hosted compositor can stall native click acknowledgement while uploading the city.
        // Check the actual hit target, then activate the same button through its DOM handler.
        sample.driveTarget = await bounded(page.evaluate(() => {
          const button = document.getElementById('drive');
          button.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'});
          const rect = button.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          button.focus({preventScroll: true});
          const target = {hit: hit?.id, exposed: button.contains(hit), focused: document.activeElement === button};
          if (target.exposed && target.focused && !button.disabled) button.click();
          return target;
        }), 30000, 'Activate the visible drive button');
        assert(sample.driveTarget.exposed && sample.driveTarget.focused, 'Drive button covered or unable to focus');
      } else {
        await page.locator('#drive').click();
      }
      await page.waitForFunction(() => window.__waterfront?.info().mode === 'driver', null, { timeout: 30000, polling: 100 });
      sample.drivingMs = await page.evaluate(() => Math.round(performance.now()));
      sample.ferryAtDrive = await page.evaluate(() => window.__waterfront.info().cityLoad.ferryStage);
      await stage('stream city');
      // A CPU renderer draws about one frame a second, and the city's loading is spread over frames.
      await page.waitForFunction(() => window.__waterfront?.info().cityLoad.settled, null, { timeout: software ? 300000 : 180000, polling: 500 });
      sample.settledMs = await page.evaluate(() => Math.round(performance.now()));
      // Tile readiness alone used to pass with a solid box over the entire market.
      sample.ferryAtSettlement = await page.evaluate(() => window.__waterfront.info().cityLoad.ferryStage);
      assert(['preview','detail'].includes(sample.ferryAtSettlement), 'Ferry Building is still a placeholder');
      await stage('accelerate');
      const startCar = await page.evaluate(() => window.__waterfront.info().car);
      await bounded(page.keyboard.down('ArrowUp'), 30000, 'Press accelerator');
      const metrics = await bounded(page.evaluate(async startCar => {
        const info = window.__waterfront.info();
        const frames = [];
        const start = performance.now();
        let previous = await new Promise(requestAnimationFrame);
        // The simulation caps its step. A slow renderer needs more wall time for the same travel.
        let car = startCar;
        while (previous - start < 3000 || frames.length < 6 || Math.hypot(car.x - startCar.x, car.z - startCar.z) <= 0.25) {
          const time = await new Promise(requestAnimationFrame);
          frames.push(time - previous);
          previous = time;
          if (frames.length >= 6 && time - start >= 3000) car = window.__waterfront.info().car;
          if (time - start >= 25000) break;
        }
        frames.sort((a,b) => a-b);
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
      }, startCar), 40000, 'Sampling rendered frames while accelerating');
      await bounded(page.keyboard.up('ArrowUp'), 15000, 'Release accelerator');
      Object.assign(sample, metrics);
      sample.distanceMetres = Math.round(Math.hypot(metrics.carX - startCar.x, metrics.carZ - startCar.z) * 100) / 100;
      assert(sample.distanceMetres > 0.25, 'Cab did not move while accelerating');
      assert(metrics.frameSamples >= 6, 'Fewer than six moving frame intervals');
      assert(metrics.cityTiles > 0 && metrics.triangles > 0, 'Empty city');
      assert.deepEqual(metrics.missingLandmarks, [], 'City reported missing landmarks');
      await stage('capture drive');
      const still = await bounded(stillPicture(page, () => picture(page)), PICTURE_MS, 'Capture driving screenshot');
      await savePicture(path.join(directory, cache + '.jpg'), still.data);
      sample.picture = {times: still.times, free: still.free, spread: still.spread, alike: still.alike};
      const fault = wrong(still); // (it must show what the game drew last)
      assert(!fault, 'Driving screenshot: ' + fault);
      for (const end = Date.now() + GRACE_MS; files.waiting() && Date.now() < end;) await new Promise(done => setTimeout(done, 500));
      assert.deepEqual([...errors, ...files.failed(true)], [], 'Game errors');
      if (files.recovered.length) console.log('::warning title=The site refused a file, and a later try got it::' + files.recovered.join(', '));
      await stage('complete');
      console.log(JSON.stringify(sample));
    } catch (error) {
      sample.failure = error.message;
      sample.unfinished = [...open].map(([request, at]) => `${Math.round((Date.now() - at) / 1000)} s ${request.url().slice(0, 200)}`);
      // (in the log too: "Timeout exceeded" alone does not say what the game was waiting for)
      sample.page = await bounded(page.evaluate(() => ({
        info: (({mode, driveReady, cityLoad} = {}) => ({mode, driveReady, cityLoad}))(window.__waterfront?.info()),
        failure: String(window.__waterfrontFailure ?? ''), drive: document.getElementById('drive')?.disabled,
        text: document.body.innerText.slice(0, 300),
      })), 5000, 'Read the page after the failure').catch(problem => problem.message);
      console.log('Probe failed: ' + JSON.stringify({cache, stage: sample.stage, errors, refused: files.failed(true), recovered: files.recovered, unfinished: sample.unfinished, page: sample.page}));
      await saveReport();
      try { await savePicture(path.join(directory, cache + '-failure.jpg'), await bounded(picture(page), 5000, 'Capture failure screenshot')); }
      catch (captureError) { sample.captureError = captureError.message; }
      throw error;
    } finally { await close(page.close(), 'Close page'); }
  }
} catch (error) {
  report.failure = error.message;
  throw error;
} finally {
  await saveReport();
  await close(browser.close(), 'Close browser');
}
process.exit(0); // (a browser that is still closing ends with this process)
