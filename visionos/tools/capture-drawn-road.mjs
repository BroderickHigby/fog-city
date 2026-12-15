// The road the running web game draws along the drive, read from the game itself: its own
// __waterfront.drawnHeight ray casts at points across the carriageway, at stations from the Ferry
// Building to Marina Boulevard (the Bay St hill among them). The game lays each tile's ground and
// road ribbons on the ground the car drives when the tile loads (waterfront/city.js conform,
// src/render/pavement-drape.ts); export-scene.mjs does the same for the app, and
// visionos/tests/scene.spec-node.mjs holds the exported road to these heights.
//
//   node visionos/tools/capture-drawn-road.mjs     (about 6 minutes: Vite and headless Chromium)
//
// Writes visionos/tests/fixtures/drawn-road.json. Capture again when the game's ground or road
// drawing changes (the scene test then says the exported road is off the recorded one).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from './export-slice.mjs';

const root = new URL('../../', import.meta.url);
export const DRAWN_ROAD_FILE = new URL('visionos/tests/fixtures/drawn-road.json', root);
export const DRAWN_ROAD_FORMAT = 'fog-city-vision-drawn-road';
/** Route metres the game is asked at: the Embarcadero, the wharf's turns, Bay St's climb, crest and descent, the Marina. */
export const STATIONS = Object.freeze([300, 1500, 2400, 2750, 3225, 3350, 3430, 3780, 4300, 4750]);
/** At each station: points every `STEP_M` for `REACH_M` either way, at these metres from the route's line. */
const REACH_M = 60, STEP_M = 4, ACROSS = Object.freeze([-6, -3, 0, 3, 6]);
/** The game's meshes that are the road surface itself (its wear decals, paint and park lawns lie over these). */
const isSurface = (name) => name === 'ground' || name === 'roads' || /^junctions /.test(name);

async function startVite(port) {
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    { cwd: fileURLToPath(root), stdio: ['ignore', 'pipe', 'pipe'] });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/waterfront/`)).ok) return vite; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  vite.kill();
  throw new Error('vite did not start');
}

export async function captureDrawnRoad(id = 'embarcadero', { port = 5197, log = console.log } = {}) {
  const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  const core = createDriveCore(JSON.stringify(slice));
  const vite = await startVite(port);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({
    executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const t0 = Date.now(), points = [];
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    page.setDefaultTimeout(600000);
    await page.addInitScript(() => {
      // the scene as three.js announces it (three's devtools hook), to see when a place has loaded
      const cap = (window.__cap = { scenes: [] });
      const hub = new EventTarget();
      hub.addEventListener('observe', (e) => { if (e.detail?.isScene) cap.scenes.push(e.detail); });
      window.__THREE_DEVTOOLS__ = hub;
      // no drawing: the heights are read from the meshes, and a software GPU need not paint
      const P = self.WebGL2RenderingContext?.prototype;
      if (P) for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) if (P[k]) P[k] = function () {};
    });
    await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=clear&view=ferry&texGate=0`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 500 });
    await page.evaluate(() => { document.getElementById('drive')?.click(); });
    await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { polling: 500, timeout: 120000 }).catch(() => {});
    const signature = () => page.evaluate(() => {
      const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
      let n = 0, k = 0;
      scene.traverse((o) => { if (o.isMesh) { n++; if (o.isInstancedMesh) k += o.count; } });
      return `${n}:${k}`;
    });
    for (const s of STATIONS) {
      const st = core.route.at(s, core.route.lane(s));
      await page.evaluate(({ x, z, heading }) => window.__waterfront.placeCar(x, z, heading, 0), st);
      // settle: the same meshes and instance counts for three looks in a row
      let last = '', same = 0;
      for (let k = 0; k < 24 && same < 2; k++) {
        await page.waitForTimeout(1500);
        const now = await signature();
        same = now === last ? same + 1 : 0; last = now;
      }
      const asked = [];
      for (let d = s - REACH_M; d <= s + REACH_M; d += STEP_M) for (const across of ACROSS) { const p = core.route.at(d, across); asked.push([p.x, p.z]); }
      const hits = await page.evaluate((pts) => window.__waterfront.drawnHeight(pts), asked);
      let read = 0;
      asked.forEach(([x, z], i) => {
        const tops = hits[i].filter(([, name]) => isSurface(name)).map(([y]) => y);
        if (!tops.length) return;
        read += 1;
        points.push([Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000, Math.max(...tops)]);
      });
      log(`route metre ${s}: the drawn road read at ${read} of ${asked.length} points (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
  } finally {
    await browser.close();
    vite.kill();
  }
  return {
    format: DRAWN_ROAD_FORMAT,
    slice: { id: slice.sliceId, version: slice.sliceVersion },
    source: 'the running web game: __waterfront.drawnHeight (waterfront/main.js), the top of its ground, roads and junctions meshes',
    stations: STATIONS, reachM: REACH_M, stepM: STEP_M, across: ACROSS,
    points,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const road = await captureDrawnRoad(process.argv[2] ?? 'embarcadero');
  mkdirSync(new URL('./', DRAWN_ROAD_FILE), { recursive: true });
  writeFileSync(DRAWN_ROAD_FILE, JSON.stringify(road) + '\n');
  console.log(`wrote ${fileURLToPath(DRAWN_ROAD_FILE)}: ${road.points.length} points at ${road.stations.length} stations`);
}
