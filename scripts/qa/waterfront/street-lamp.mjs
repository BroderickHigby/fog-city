// Street lamp light on the road, from the cab's own chase camera: matched pictures with the lamp
// pools on and off, their difference (the light the pools add), the lamp map itself, and the frame
// times and shader program counts of the first movement, cold (straight after Start) and warm.
//
//   node scripts/qa/waterfront/street-lamp.mjs URL NEW_DIRECTORY [--view ferry] [--weather dusk] [--quality high] [--steps 4] [--stride 14]
//
// URL is a served waterfront page (pnpm dev: http://127.0.0.1:5173/waterfront/). Run it once on
// main and once on a branch with the same options; the cab stands at the same spots, the sim clock
// is held for every picture, and Math.random is seeded, so the pairs match.
// In a cloud container set CHROME_PATH=/opt/pw-browsers/chromium; there the picture is drawn in
// software, so --quality high takes minutes and a frame time measures shader work, not a real GPU.
//
// Output: pass-N-on.png, pass-N-off.png (pools off: the lamp map zeroed, the ambient street wash
// stays), pass-N-pool.png (on minus off, times 3), lamp-map.png (the map around the cab, one texel
// a metre) and lamp.json: map statistics, frame times, program counts and shader errors.
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [origin, output, ...rest] = process.argv.slice(2);
if (!origin || !output) throw Error('Usage: node scripts/qa/waterfront/street-lamp.mjs URL NEW_DIRECTORY [--view ferry] [--weather dusk] [--quality high] [--steps 4] [--stride 14]');
const option = (name, fallback) => { const i = rest.indexOf('--' + name); return i < 0 ? fallback : rest[i + 1]; };
const view = option('view', 'ferry'), weather = option('weather', 'dusk'), quality = option('quality', '');
const steps = Number(option('steps', 4)), stride = Number(option('stride', 14));
await mkdir(output);

const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }
  : { channel: process.env.WATERFRONT_BROWSER_CHANNEL });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 560 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error' && /shader|webgl|program|context lost/i.test(msg.text())) errors.push(msg.text().slice(0, 400)); });
  // three announces each scene and renderer to its devtools hook: that is how this check reaches them.
  await page.addInitScript(() => {
    const hook = new EventTarget();
    window.__lampSeen = { scenes: [], renderers: [] };
    hook.addEventListener('observe', event => {
      if (event.detail?.isScene) window.__lampSeen.scenes.push(event.detail);
      if (event.detail?.isWebGLRenderer) window.__lampSeen.renderers.push(event.detail);
    });
    window.__THREE_DEVTOOLS__ = hook;
    let state = 614239;
    Math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  });
  const url = new URL(origin);
  url.search = new URLSearchParams({ weather, perf: '1', view, ...(quality ? { quality, texGate: '0' } : {}) });
  const began = Date.now();
  await page.goto(url.href);
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 900000 });
  const loadMs = Date.now() - began;
  await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important }' });

  // The lamp map and its uniforms: a road material hands them to any shader it patches.
  const found = await page.evaluate(() => {
    const scene = window.__lampSeen.scenes.sort((a, b) => b.children.length - a.children.length)[0];
    const renderer = window.__lampSeen.renderers.at(-1);
    let uniforms = null;
    scene.traverse(o => {
      for (const m of [o.material].flat()) {
        if (uniforms || !m?.onBeforeCompile || !/road/.test(m.name ?? '')) continue;
        const shader = { vertexShader: '', fragmentShader: '#include <lights_fragment_end>', uniforms: {} };
        try { m.onBeforeCompile(shader, renderer); } catch { continue; }
        if (shader.uniforms.streetLampMap) uniforms = shader.uniforms;
      }
    });
    window.__lamp = { scene, renderer, uniforms };
    return { map: Boolean(uniforms), car: window.__waterfront.info().car };
  });
  if (!found.map) throw Error('No road material with a street lamp map in the scene');

  const frameTimes = count => page.evaluate(count => new Promise(done => {
    const at = [];
    const next = now => { at.push(now); if (at.length > count) done(at.slice(1).map((t, i) => +(t - at[i]).toFixed(1))); else requestAnimationFrame(next); };
    requestAnimationFrame(next);
  }), count);
  const programs = () => page.evaluate(() => window.__lamp.renderer?.info.programs?.length ?? null);

  // First movement, cold: Start, then the throttle held from the first driving frame.
  const before = await programs();
  await page.evaluate(() => document.getElementById('drive').click());
  await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 120000 });
  await page.keyboard.down('KeyW');
  const cold = await frameTimes(14);
  await page.keyboard.up('KeyW');
  const afterCold = await programs();

  // The pass: the cab at set spots along its start heading, the sim clock held for each picture.
  const start = found.car;
  const dx = Math.sin(start.heading), dz = -Math.cos(start.heading);
  const shots = [];
  for (let i = 0; i < steps; i++) {
    const x = start.x + dx * stride * i, z = start.z + dz * stride * i;
    await page.evaluate(([x, z, heading]) => {
      window.__waterfront.film(null);
      window.__waterfront.placeCar(x, z, heading, 0);
    }, [x, z, start.heading]);
    await page.waitForTimeout(i ? 9000 : 16000); // the chase camera settles behind the cab
    await page.evaluate(() => window.__waterfront.film({ clock: true }));
    await page.waitForTimeout(2500);
    const stats = await page.evaluate(() => {
      const { uniforms, renderer } = window.__lamp;
      const map = uniforms.streetLampMap.value, data = map.image.data;
      window.__lampKeep = data.slice();
      let clipped = 0, lit = 0, peak = 0, step = 0;
      const n = map.image.width;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const v = data[j * n + i];
        if (v) lit++;
        if (v >= 255) clipped++;
        peak = Math.max(peak, v);
        if (i) step = Math.max(step, Math.abs(v - data[j * n + i - 1]));
        if (j) step = Math.max(step, Math.abs(v - data[(j - 1) * n + i]));
      }
      return { level: +uniforms.streetLevel.value.toFixed(3), origin: uniforms.streetOrigin.value.toArray(), size: n, lit, clipped, peak, maxStepPerTexel: step,
        draws: renderer.info.render.calls, car: (({ x, y, z, heading }) => ({ x, y, z, heading }))(window.__waterfront.info().car), bytes: Array.from(data) };
    });
    await page.screenshot({ path: path.join(output, `pass-${i}-on.png`), timeout: 600000 });
    await page.evaluate(() => { const map = window.__lamp.uniforms.streetLampMap.value; map.image.data.fill(0); map.needsUpdate = true; });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(output, `pass-${i}-off.png`), timeout: 600000 });
    await page.evaluate(() => { const map = window.__lamp.uniforms.streetLampMap.value; map.image.data.set(window.__lampKeep); map.needsUpdate = true; });
    const { bytes, ...kept } = stats;
    if (i === 0) await writeFile(path.join(output, 'lamp-map.json'), JSON.stringify({ size: stats.size, origin: stats.origin, bytes }));
    shots.push(kept);
  }

  // First movement, warm: back at the start, every program already built.
  await page.evaluate(([x, z, heading]) => { window.__waterfront.film(null); window.__waterfront.placeCar(x, z, heading, 0); }, [start.x, start.z, start.heading]);
  await page.waitForTimeout(8000);
  const beforeWarm = await programs();
  await page.keyboard.down('KeyW');
  const warm = await frameTimes(14);
  await page.keyboard.up('KeyW');
  const afterWarm = await programs();

  const median = list => [...list].sort((a, b) => a - b)[list.length >> 1];
  const report = { url: url.href, loadMs, shots,
    firstMovement: { cold: { frameMs: cold, medianMs: median(cold), maxMs: Math.max(...cold), programsBefore: before, programsAfter: afterCold },
      warm: { frameMs: warm, medianMs: median(warm), maxMs: Math.max(...warm), programsBefore: beforeWarm, programsAfter: afterWarm } },
    errors };
  await writeFile(path.join(output, 'lamp.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, shots: shots.map(({ car, ...s }) => s) }, null, 1));
} finally {
  await browser.close();
}
