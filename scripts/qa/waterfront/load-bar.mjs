#!/usr/bin/env node
// Check the loading bar (waterfront/load-time/bar.js) on a real load. The bar is right when it shows
// the share of the wait until the game shows that is over: a straight line in time. This loads the
// game cold and reads the fill's position in every animation frame.
//
// It prints, for each visit:
//   game shows       seconds from Play Online to body.city-shown: the loading picture goes (from navigation on a
//                    direct start or an older build without the platform choice); all times below count from
//                    that moment. A build from before the picture waited shows the game at its first frame.
//   first frame      seconds to body.city-ready: the first frame is drawn, behind the picture
//   stage times      seconds to the 'world' mark and for each stage after it. On the reference Mac,
//                    on a fast connection, these are REFERENCE in waterfront/load-time/progress.mjs:
//                    measure them again after a change to the start.
//   bar from         when the bar was first on the page
//   worst gap        the largest distance between the bar and the straight line, in points of 100
//                    (the time before the bar is on the page counts)
//   went back        times the fill was further left than before (must be 0)
//   longest stop     the longest time the fill did not move between two frames, in seconds
//   fill and model   how far the fill was from the model's value at the same moment, in points
//   at the end       where the bar was when the game showed, before it ran to the end
//   held             on a slow start: the files the gate kept until the first frame
//                    (waterfront/load-time/after-frame.mjs), and when the last of them was in
// and once, the plan against the load: the files of waterfront/load-time/opening-plan.mjs that the
// start did not fetch, and the files it fetched that the plan does not list. Keep that list in
// step with the start (a throttled run shows best which files each part waits for).
//
// Usage (from the checkout root):
//   pnpm build:waterfront /tmp/fog-city-site
//   node scripts/qa/waterfront/load-bar.mjs --dist /tmp/fog-city-site --mbps 12
// Options:
//   --dist <dir>      serve a built copy (compressed like the public host) | --url <url>  a running server
//   --port <n>        port for --dist (default 5131)
//   --mbps <n>        limit the download speed, with 40 ms latency (default: no limit), with the browser's
//                     DevTools throttle (Chromium only; installed Chrome does not apply it to workers)
//   --line <n>        limit it on the test server instead (qa/waterfront/line.mjs, with --dist): every
//                     request of the page and its workers, also in WebKit
//   --cpu <n>         slow the main thread n times (Chrome's CPU throttle)
//   --visits <n>      loads in the same browser profile (default 2: the second one uses the stage
//                     times the first one stored; the network cache is off for both)
//   --phone           390 x 844 with touch
//   --query <q>       extra URL parameters
//   --max-gap <n>     fail when the worst gap of the last visit is more than n points
//   --chrome          use installed Google Chrome and its real GPU (default: Playwright's Chromium with
//                     software WebGL, where the first frame alone takes about ten seconds; CHROMIUM_PATH
//                     names another binary)
//   --webkit          use Playwright's WebKit, the engine of Safari (no --mbps and no --cpu there: use
//                     --line; the second visit reads from the browser's cache)
//   --json <file>     also write the samples
// Exit code 1: no bar, a bar that went back or was not removed after the game showed, a page error,
// or --max-gap.
import { serveDir } from '../../serve-waterfront.mjs';
import { createLine } from './line.mjs';
import { AFTER_FRAME } from '../../../waterfront/load-time/after-frame.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes('--' + n);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const { chromium, webkit } = createRequire(path.join(ROOT, 'package.json'))('@playwright/test');

let server = null, base = opt('url');
const lineMbps = Number(opt('line', 0));
if (lineMbps > 0 && !opt('dist')) { console.error('--line needs --dist'); process.exit(2); }
if (opt('dist')) {
  const port = Number(opt('port', 5131));
  server = await serveDir(path.resolve(opt('dist')), port, { compress: /\.(html|js|mjs|css|json|map|svg|txt|glb|bin)$/,
    line: lineMbps > 0 ? createLine({ mbps: lineMbps }) : null });
  base = `http://127.0.0.1:${port}/`;
}
if (!base) { console.error('need --dist <dir> or --url <url>'); process.exit(2); }
const query = opt('query', '');
const mbps = Number(opt('mbps', 0)), cpu = Number(opt('cpu', 0)), visits = Number(opt('visits', 2));
const maxGap = opt('max-gap') === undefined ? null : Number(opt('max-gap'));

const safari = flag('webkit');
if (safari && (mbps > 0 || cpu > 1)) { console.error('--webkit has no --mbps and no --cpu (use --line for the speed)'); process.exit(2); }
if (mbps > 0 && lineMbps > 0) { console.error('use --mbps or --line, not both'); process.exit(2); }
const browser = safari ? await webkit.launch() : await chromium.launch(flag('chrome')
  ? { channel: 'chrome', headless: true, args: ['--mute-audio'] }
  : { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext(flag('phone')
  ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
  : { viewport: { width: 1280, height: 720 } });
await context.addInitScript(() => {
  performance.setResourceTimingBufferSize(12000);
  // [ms, share on screen, share by the model, seconds the model expects, share by the model at the
  // frame's own time]. Read in animation frames: the fill's computed position is that of the frame's
  // time (document.timeline), which is the time before a long task in the first frame after it. The
  // compositor moves the fill on screen all through such a task, so the line is judged by the
  // model's value now, and the fill is checked against the model at the frame's time.
  const samples = (window.__barSamples = []);
  // (the page notes both moments itself: a busy page answers a timer late)
  const stamp = () => {
    const at = document.body?.classList;
    if (!window.__barFrameAt && at?.contains('city-ready')) window.__barFrameAt = performance.now();
    if (window.__barReadyAt || !at?.contains(window.__fcCurtain ? 'city-shown' : 'city-ready')) return;
    window.__barReadyAt = performance.now();
    window.__barAtFrame = window.__fcLoadBar?.info().shown ?? null; // (this runs before the bar hears of it)
  };
  new MutationObserver(stamp).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
  const sample = () => {
    const fill = document.querySelector('#load-bar > i');
    if (fill) {
      const moved = new DOMMatrixReadOnly(getComputedStyle(fill).transform).m41;
      const info = window.__fcLoadBar?.info();
      const frameTime = document.timeline?.currentTime;
      const then = info && typeof frameTime === 'number' ? window.__fcLoadBar.info(frameTime / 1000).shown : null;
      samples.push([Math.round(performance.now()), +(1 + moved / (fill.offsetWidth || 1)).toFixed(4), info ? +info.shown.toFixed(4) : null, info ? +info.eta.toFixed(2) : null, then === null ? null : +then.toFixed(4), typeof frameTime === 'number' ? Math.round(frameTime) : null]);
    }
    if (!window.__barReadyAt || performance.now() - window.__barReadyAt < 1500) requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
});

const errors = [], runs = [];
let planReport = null;
try {
  for (let visit = 1; visit <= visits; visit++) {
    const page = await context.newPage();
    page.setDefaultTimeout(300_000);
    page.on('pageerror', (e) => errors.push(`visit ${visit}: ${String(e).slice(0, 300)}`));
    if (!safari) {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      if (mbps > 0) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 40, downloadThroughput: mbps * 125_000, uploadThroughput: 800_000 });
      if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    }
    await page.goto(base + (query ? (base.includes('?') ? '&' : '?') + query : ''), { waitUntil: 'commit' });
    try {
      // A web visit waits at the platform choice (menu-starts/online.js): press Play Online at once, as a
      // visitor does. A direct start (or a build before the choice) asks for the city as the page opens.
      const way = await (await page.waitForFunction(() => (document.querySelector('#intro.choosing #early-race') ? 'choose'
        : !document.getElementById('play-assets') && document.readyState !== 'loading' ? 'direct' : null), null, { timeout: 120_000 })).jsonValue();
      if (way === 'choose') await page.evaluate(() => document.querySelector('#intro.choosing #early-race').click());
      await page.waitForFunction(() => window.__barReadyAt);
    } catch (e) {
      // No first frame: say where the start stopped, so a failed run on a busy machine can be read.
      const stuck = await page.evaluate(() => {
        const bar = window.__fcLoadBar?.info() ?? null;
        return {
          atS: +(performance.now() / 1000).toFixed(1), marks: window.__fcLoad?.info().detail.marks ?? [],
          gate: window.__loadGate?.stats() ?? null, bar: bar && { shown: bar.shown, eta: bar.eta, over: bar.over },
          visible: document.visibilityState, files: performance.getEntriesByType('resource').length,
          lastIn: performance.getEntriesByType('resource').sort((a, b) => b.responseEnd - a.responseEnd).slice(0, 6)
            .map((r) => [r.name.split('?')[0].split('/').slice(-2).join('/'), +(r.responseEnd / 1000).toFixed(1)]),
        };
      }).catch((err) => ({ unreadable: String(err).slice(0, 200) }));
      console.log(`visit ${visit}: no first frame. Where the start stopped: ${JSON.stringify(stuck)}`);
      errors.push(`visit ${visit}: no first frame (${String(e).split('\n')[0]})`);
      await page.close();
      break;
    }
    await page.waitForTimeout(2000);
    // (the bar must be gone now, 2 s after the frame: read before the wait for the held files)
    const left = await page.evaluate(() => ({ barLeft: Boolean(document.querySelector('#load-bar')), percentLeft: document.querySelector('#load-status')?.dataset.percent ?? null }));
    // (the files a slow start holds until the frame: give them time to come in; the run names those
    // that did not come in this time)
    await page.waitForFunction((files) => {
      const names = performance.getEntriesByType('resource').map((r) => r.name.split('?')[0]);
      return !window.__loadGate?.stats().later || files.every((file) => names.some((name) => name.endsWith('/' + file)));
    }, AFTER_FRAME, { timeout: 30_000 }).catch(() => {});
    const got = await page.evaluate(() => ({
      samples: window.__barSamples, readyAt: window.__barReadyAt, frameAt: window.__barFrameAt, atFrame: window.__barAtFrame, curtain: window.__fcCurtain?.info().log ?? null,
      marks: window.__fcLoad?.info().detail.marks ?? [], bar: window.__fcLoadBar?.info() ?? null,
      stored: localStorage.getItem('fogCityLoadBar'), plan: window.__fcOpeningPlan ?? null, gate: window.__loadGate?.stats() ?? null,
      base: new URL('.', document.baseURI).href,
      fetched: performance.getEntriesByType('resource').map((r) => [r.name, Math.round(r.responseEnd), r.transferSize || r.encodedBodySize]),
    }));
    Object.assign(got, left);
    await page.close();

    // (the bar's time 0: when the city was asked for, at Play Online; 0 on a direct start)
    const origin = (got.bar?.origin ?? 0) * 1000;
    const frame = got.readyAt - origin;
    const marks = Object.fromEntries(got.marks.map(([name, at]) => [name, at - origin]));
    const before = got.samples.map(([ms, seen, shown, eta, then, at = null]) => [ms - origin, seen, shown, eta, then, at === null ? null : at - origin]).filter(([ms]) => ms >= 0 && ms <= frame);
    // The line is judged by the model's own value (the fill follows it between frames, also while the
    // page is busy); the fill on screen is checked against the model, and must never go back.
    let worst = 0, worstAt = 0, wentBack = 0, top = 0, stop = 0, movedAt = before[0]?.[5] ?? before[0]?.[0] ?? 0, movedFrom = before[0]?.[1] ?? 0, apart = 0;
    for (const [ms, seen, shown, , then, at] of before) {
      if (seen < top - 0.003) wentBack++;
      // (a stop: the fill not 0.05 points on from where it last moved; a slow, steady fill moves less than that in one frame.
      // Timed by the frame's own clock: the first frame after a long task can carry a time from before that task, and
      // reads the fill where it was then, while the compositor moved it on screen: that is no stop.)
      const when = at ?? ms;
      if (seen > movedFrom + 0.0005) { movedAt = when; movedFrom = seen; }
      stop = Math.max(stop, when - movedAt);
      top = Math.max(top, seen);
      const model = then ?? shown;
      if (model !== null) apart = Math.max(apart, Math.abs(seen - model));
      const gap = (shown ?? seen) - ms / frame;
      if (Math.abs(gap) > Math.abs(worst)) { worst = gap; worstAt = ms; }
    }
    // (before the bar is on the page it shows nothing: that is a gap too)
    const shownFrom = before[0]?.[0] ?? frame;
    if (shownFrom / frame > Math.abs(worst)) { worst = -shownFrom / frame; worstAt = shownFrom; }
    const s = (ms) => (ms === undefined ? null : +(ms / 1000).toFixed(2));
    const isHeld = (name, file) => name.split('?')[0].endsWith('/' + file);
    const heldIn = got.fetched.filter(([name]) => AFTER_FRAME.some((file) => isHeld(name, file)));
    const heldMissing = got.gate?.later ? AFTER_FRAME.filter((file) => !heldIn.some(([name]) => isHeld(name, file))) : [];
    const run = {
      visit, shownS: s(frame), firstFrameS: s(got.frameAt - origin), behindPicture: got.curtain, playOnlineAtS: origin ? s(origin) : null, samples: before.length,
      stageTimesS: { first: s(marks.world), streets: s(marks.streets - marks.world), city: s(marks.city - marks.streets), built: s(marks.built - marks.city), playable: s(got.frameAt - origin - marks.built), shown: s(got.readyAt - got.frameAt) },
      device: got.bar ? { cpu: got.bar.cpu, bytesPerSecond: got.bar.best, learned: got.bar.learned } : null,
      shownFromS: s(shownFrom), worstGapPoints: +(worst * 100).toFixed(1), worstAtS: s(worstAt), wentBack, longestStopS: s(stop),
      fillFromModelPoints: +(apart * 100).toFixed(1), atFirstFrame: got.atFrame === null ? null : +(got.atFrame * 100).toFixed(1),
      removedAfter: !got.barLeft && got.percentLeft === null, stored: got.stored,
      heldUntilFrame: got.gate?.later ?? 0,
      // (the line's speed the gate read from the start's downloads when it chose: load-time/line-rate.mjs)
      lineMBps: got.gate?.lineRate > 0 ? +(got.gate.lineRate / 1e6).toFixed(2) : null,
      // (when the last of them was in, against the frame: only when all of them came)
      heldInAfterFrameS: got.gate?.later && !heldMissing.length ? s(Math.max(...heldIn.map(([, end]) => end)) - got.readyAt) : null,
      heldMissing,
    };
    runs.push({ ...run, raw: got.samples });
    console.log(`visit ${visit}: the game shows at ${run.shownS} s, first frame ${run.firstFrameS} s${origin ? ` after Play Online (pressed ${run.playOnlineAtS} s after the page opened)` : ''}; bar on the page from ${run.shownFromS} s; worst gap ${run.worstGapPoints} points at ${run.worstAtS} s; went back ${wentBack}; longest stop ${run.longestStopS} s; fill within ${run.fillFromModelPoints} points of the model; at ${run.atFirstFrame}% when the frame came`);
    console.log(`  stage times (s): ${JSON.stringify(run.stageTimesS)}; device ${JSON.stringify(run.device)}`);
    console.log(`  stored for the next visit: ${got.stored}`);
    // (a negative time is no fault: the hold lets its files go before the frame when the line is free, IDLE_RELEASE_MS)
    const heldLine = heldMissing.length
      ? `${AFTER_FRAME.length - heldMissing.length} of the ${AFTER_FRAME.length} files in 32 s after it, not in: ${heldMissing.join(', ')}`
      : run.heldInAfterFrameS > 0
        ? `all in ${run.heldInAfterFrameS} s after it`
        : `all in ${-run.heldInAfterFrameS} s before it (the line was free, so the hold let them go early)`;
    const lineRead = run.lineMBps === null ? '' : `; the gate read the line at ${run.lineMBps} MB/s`;
    console.log(run.heldUntilFrame ? `  held until the first frame: ${run.heldUntilFrame} files, ${heldLine}${lineRead}` : `  held until the first frame: nothing (not a slow start${lineRead})`);
    if (!before.length) errors.push(`visit ${visit}: no loading bar on the page`);
    if (wentBack) errors.push(`visit ${visit}: the bar went back ${wentBack} times`);
    if (!run.removedAfter) errors.push(`visit ${visit}: the bar was still there 2 s after the first frame`);

    if (!planReport && got.plan) {
      const planned = new Map();
      for (const [table, when] of [[got.plan.first, 'first'], [got.plan.late, 'late']]) for (const file of Object.keys(table ?? {})) planned.set(file, when);
      if (got.plan.pack) planned.set(got.plan.pack[0], 'first');
      const notWaitedFor = new Set(AFTER_FRAME.map((key) => 'city-assets/' + key)); // (asked for at the start, never waited for)
      // What the start waited for: in before the 'world' mark (first), or between it and 'city' (late).
      // (the marks count from Play Online: so does `at`; a file in before it is the menu's own, first)
      const inTime = new Map(); // file -> [part, bytes]
      for (const [name, end, bytes] of got.fetched) {
        const at = end - origin;
        if (!name.startsWith(got.base) || !(end > 0) || at > marks.built) continue;
        inTime.set(name.slice(got.base.length).split('?')[0], [at <= marks.world ? 'first' : at <= marks.city ? 'late' : 'after', bytes]);
      }
      planReport = {
        listedNotFetched: [...planned.keys()].filter((file) => !inTime.has(file)),
        otherPart: [...planned].filter(([file, when]) => inTime.has(file) && inTime.get(file)[0] !== when).map(([file, when]) => `${file} (listed ${when}, came ${inTime.get(file)[0]})`),
        fetchedNotListed: [...inTime].filter(([file, [when, bytes]]) => !planned.has(file) && !notWaitedFor.has(file) && when !== 'after' && bytes >= 64e3).sort((a, b) => b[1][1] - a[1][1]).map(([file, [when, bytes]]) => `${file} (${when}, ${Math.round(bytes / 1000)} kB)`),
      };
    }
  }
} finally {
  await browser.close();
  server?.close();
  server?.closeAllConnections?.();
}

if (planReport) {
  console.log('plan against the load (waterfront/load-time/opening-plan.mjs):');
  console.log("  listed, not in before the 'built' mark (the sky module is not loaded at low quality): " + (planReport.listedNotFetched.join(', ') || 'none'));
  console.log("  in the other part (first: before the 'world' mark, late: up to 'city', after: later): " + (planReport.otherPart.join(', ') || 'none'));
  console.log("  in before the 'city' mark, not listed (64 kB and more): " + (planReport.fetchedNotListed.join(', ') || 'none'));
} else if (runs.length) {
  console.log('the page carries no opening plan (a dev server): the bar goes by the stages alone');
}
const last = runs.at(-1);
if (maxGap !== null && last && Math.abs(last.worstGapPoints) > maxGap) errors.push(`worst gap ${last.worstGapPoints} points is more than ${maxGap}`);
if (opt('json')) writeFileSync(opt('json'), JSON.stringify({ base, mbps, line: lineMbps || null, cpu, runs, planReport, errors }, null, 1));
for (const error of errors) console.error('FAIL ' + error);
process.exit(errors.length ? 1 : 0);
