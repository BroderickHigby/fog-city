// The cab's head beams on the road, alone: a matched pair of pictures with the beams on and off,
// their difference (the light the beams add), how hard that light's edges are, and the frame time.
//
//   node scripts/qa/waterfront/head-beam.mjs URL NEW_DIRECTORY [--view ferry] [--weather dusk] [--quality high] [--frames 40]
//
// URL is a served waterfront page (pnpm dev: http://127.0.0.1:5173/waterfront/). Run it once on
// main and once on a branch, with the same options, and compare the two beam.json files.
// Views: ferry (the Embarcadero by the Ferry Building, level), filbert-crest (Russian Hill, a crest),
// or any ?view= start. In a cloud container set CHROME_PATH=/opt/pw-browsers/chromium; there the
// picture is drawn in software, so --quality high takes minutes and the frame time is a measure of
// shader work, not of a real GPU.
//
// hardness: over the lit road, the change in the beam's light across 6 pixels as a share of the
// light there (after a 5 pixel blur that takes out the asphalt grain). Read the median of the view
// from above: road triangles that each take the beam differently raise it. The 90th and 99th
// percentiles are the edges of lane paint, kerbs and people, which a soft beam also has: judge
// those in the *-beam.png pictures.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [origin, output, ...rest] = process.argv.slice(2);
if (!origin || !output) throw Error('Usage: node scripts/qa/waterfront/head-beam.mjs URL NEW_DIRECTORY [--view ferry] [--weather dusk] [--quality high] [--frames 40]');
const option = (name, fallback) => { const i = rest.indexOf('--' + name); return i < 0 ? fallback : rest[i + 1]; };
const view = option('view', 'ferry'), weather = option('weather', 'dusk'), quality = option('quality', ''), frames = Number(option('frames', 40));
await mkdir(output);

const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }
  : { channel: process.env.WATERFRONT_BROWSER_CHANNEL });
try {
  const viewport = { width: 960, height: 560 };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error' && /shader|webgl|program|context lost/i.test(msg.text())) errors.push(msg.text().slice(0, 400)); });
  // three announces each scene to its devtools hook: that is how this check reaches the lights.
  await page.addInitScript(() => {
    const hook = new EventTarget();
    window.__beamScenes = [];
    hook.addEventListener('observe', event => { if (event.detail?.isScene) window.__beamScenes.push(event.detail); });
    window.__THREE_DEVTOOLS__ = hook;
    let state = 614239;
    Math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  });
  const url = new URL(origin);
  url.search = new URLSearchParams({ weather, perf: '1', view, ...(quality ? { quality, texGate: '0' } : {}) });
  await page.goto(url.href);
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 600000 });
  await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important }' });
  const scene = await page.evaluate(() => {
    const car = window.__waterfront.info().car;
    const scene = window.__beamScenes.sort((a, b) => b.children.length - a.children.length)[0];
    const lit = [];
    scene.traverse(o => { if (o.isSpotLight && o.intensity > 0 && o.distance > 50) lit.push(o); });
    // The player's own two beams: the nearest pair to the car.
    const at = o => o.getWorldPosition(new o.position.constructor());
    window.__beams = lit.filter(o => Math.hypot(at(o).x - car.x, at(o).z - car.z) < 4);
    return { car: { x: car.x, y: car.y, z: car.z, heading: car.heading }, beams: window.__beams.map(o => ({ intensity: o.intensity, distance: o.distance, angle: o.angle, penumbra: o.penumbra, decay: o.decay })) };
  });
  if (!scene.beams.length) throw Error(`No lit head beam at this start (weather ${weather}): the beams are off in clear daylight`);
  const { x, y, z, heading } = scene.car, fx = Math.sin(heading), fz = -Math.cos(heading);
  const at = (ahead, up) => [x + fx * ahead, y + up, z + fz * ahead];
  const poses = { above: [...at(14, 30), ...at(14.01, 0), 55], chase: [...at(-7, 3), ...at(15, 0), 50], low: [...at(-2.5, 1.5), ...at(30, 0), 60] };
  const beams = on => page.evaluate(on => { for (const beam of window.__beams) { beam.userData.lit ??= beam.intensity; beam.intensity = on ? beam.userData.lit : 0; } }, on);
  const frameTime = n => page.evaluate(n => new Promise(resolve => {
    const times = [];
    const tick = now => { times.push(now); if (times.length > n) { const d = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b); resolve({ frames: n, medianMs: +d[d.length >> 1].toFixed(1), p90Ms: +d[Math.floor(d.length * 0.9)].toFixed(1) }); } else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
  const result = { url: url.href, view, weather, quality: quality || 'auto', viewport, browser: browser.version(), ...scene, views: {}, errors, capturedAt: new Date().toISOString() };
  for (const [id, pose] of Object.entries(poses)) {
    await page.evaluate(pose => window.__waterfront.reviewPose(pose), pose);
    await beams(true);
    await frameTime(8); // the streamed surroundings and the new pose settle
    await page.waitForLoadState('networkidle', { timeout: 120000 }).catch(() => {});
    const timing = await frameTime(frames);
    const on = await page.screenshot({ path: path.join(output, `${id}-on.png`), timeout: 600000 });
    await beams(false);
    await frameTime(4);
    const off = await page.screenshot({ path: path.join(output, `${id}-off.png`), timeout: 600000 });
    await beams(true);
    const measured = await page.evaluate(async ({ on, off, gain }) => {
      const load = async data => { const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode(); return image; };
      const [a, b] = await Promise.all([load(on), load(off)]);
      const w = a.width, h = a.height, canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const pixels = image => { context.drawImage(image, 0, 0); return context.getImageData(0, 0, w, h); };
      const lit = pixels(a).data, dark = pixels(b), light = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const r = lit[4 * i] - dark.data[4 * i], g = lit[4 * i + 1] - dark.data[4 * i + 1], bl = lit[4 * i + 2] - dark.data[4 * i + 2];
        light[i] = Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * bl);
        for (const [c, v] of [[0, r], [1, g], [2, bl]]) dark.data[4 * i + c] = Math.max(0, Math.min(255, v * gain));
        dark.data[4 * i + 3] = 255;
      }
      context.putImageData(dark, 0, 0);
      const picture = canvas.toDataURL('image/png').split(',')[1];
      const blur = new Float32Array(w * h);
      for (let yy = 2; yy < h - 2; yy++) for (let xx = 2; xx < w - 2; xx++) {
        let sum = 0;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) sum += light[(yy + j) * w + xx + i];
        blur[yy * w + xx] = sum / 25;
      }
      const sorted = Float32Array.from(blur).sort(), top = sorted[Math.floor(sorted.length * 0.995)];
      const steps = [];
      let total = 0;
      for (let yy = 5; yy < h - 5; yy++) for (let xx = 5; xx < w - 5; xx++) {
        const v = blur[yy * w + xx];
        if (v <= 0.25 * top) continue;
        total += light[yy * w + xx];
        steps.push(Math.max(Math.abs(blur[yy * w + xx + 3] - blur[yy * w + xx - 3]), Math.abs(blur[(yy + 3) * w + xx] - blur[(yy - 3) * w + xx])) / v);
      }
      steps.sort((p, q) => p - q);
      const at = q => steps.length ? +steps[Math.floor((steps.length - 1) * q)].toFixed(3) : null;
      return { picture, litPixels: steps.length, meanLight: steps.length ? +(total / steps.length).toFixed(2) : 0, hardness: { median: at(0.5), p90: at(0.9), p99: at(0.99) } };
    }, { on: on.toString('base64'), off: off.toString('base64'), gain: weather === 'night' || weather === 'blue-hour' ? 4 : 12 });
    await writeFile(path.join(output, `${id}-beam.png`), Buffer.from(measured.picture, 'base64'));
    delete measured.picture;
    result.views[id] = { pose, frame: timing, ...measured };
    console.log(id, JSON.stringify(result.views[id]));
  }
  await writeFile(path.join(output, 'beam.json'), JSON.stringify(result, null, 2));
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
} finally {
  await browser.close();
}
