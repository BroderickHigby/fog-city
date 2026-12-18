#!/usr/bin/env node
// Where the built game's memory goes at a view: the JS heap and array buffers (from the browser),
// GPU geometry by the scene's top-level parts with their distance from the camera, and the texture
// gate's own estimate. Read-only; prints one JSON line per view and a table.
//   node scripts/qa/waterfront/memory-split.mjs <site dir> [view,view,...] [--chrome] [--json out.json]
// Views are ids from postcards.json (default: ferry-front,downtown-air-800,marina-blvd-day).
// --chrome uses the installed Google Chrome with its GPU (a Mac); without it, Playwright's Chromium
// with a software renderer (numbers for geometry and heap hold; GPU numbers do not).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { serveDir } from '../../serve-waterfront.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(HERE, '../../../package.json'))('@playwright/test');
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const json = flag('--json');
const chrome = args.includes('--chrome'); if (chrome) args.splice(args.indexOf('--chrome'), 1);
const [site, only] = args;
if (!site) { console.error('usage: memory-split.mjs <site dir> [views] [--chrome] [--json file]'); process.exit(2); }
const VIEWS = (only ?? 'ferry-front,downtown-air-800,marina-blvd-day').split(',');
const all = JSON.parse(readFileSync(path.join(HERE, 'postcards.json'), 'utf8'));
const PORT = 4191;
await serveDir(path.resolve(site), PORT, { gzip: true });

/** In the page: geometry bytes by top-level part and by distance band, plus counts. */
function tally() {
  const phase = globalThis.__fcAirPhase, scene = phase?.view?.scene, camera = phase?.view?.camera, renderer = window.__postcard?.renderer ?? null;
  if (!scene || !camera) return null;
  const eye = camera.getWorldPosition(camera.position.clone()), p = eye.clone();
  const seen = new Set(), parts = new Map(), hiddenParts = new Map(), bands = { '0-300': 0, '300-900': 0, '900-2000': 0, '2000+': 0 };
  // (the city's own root is split one level further: tiles, far cells, street life)
  const top = (o) => { const path = []; for (let n = o; n && n !== scene; n = n.parent) path.unshift(n.name || n.type); return path[0] === 'waterfront-city' && path.length > 1 ? path[0] + ' / ' + (path[1].startsWith('tile:') ? 'tile:*' + (path.length > 2 ? ' / ' + path[2] : '') : path[1]) : path[0]; };
  let total = 0, hidden = 0;
  scene.traverse((o) => {
    const g = o.geometry;
    if (!g || seen.has(g)) return;
    seen.add(g);
    let bytes = 0;
    for (const a of Object.values(g.attributes)) bytes += a.array?.byteLength ?? 0;
    if (g.index) bytes += g.index.array.byteLength;
    if (o.isInstancedMesh) bytes += o.instanceMatrix.array.byteLength + (o.instanceColor?.array.byteLength ?? 0);
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = g.boundingSphere;
    const d = s && s.radius >= 0 ? Math.max(0, p.copy(s.center).applyMatrix4(o.matrixWorld).distanceTo(eye) - s.radius * o.matrixWorld.getMaxScaleOnAxis()) : 0;
    let vis = true; for (let n = o; n; n = n.parent) if (!n.visible) { vis = false; break; }
    if (!vis) { hidden += bytes; const path = []; for (let n = o; n && n !== scene && path.length < 3; n = n.parent) path.unshift(n.name || n.type); const hk = path.join(' / '); hiddenParts.set(hk, (hiddenParts.get(hk) ?? 0) + bytes); }
    total += bytes;
    bands[d < 300 ? '0-300' : d < 900 ? '300-900' : d < 2000 ? '900-2000' : '2000+'] += bytes;
    const k = top(o), e = parts.get(k) ?? { mb: 0, n: 0, near: Infinity };
    e.mb += bytes / 1e6; e.n++; e.near = Math.min(e.near, d); parts.set(k, e);
  });
  const mb = (b) => Math.round(b / 1e6);
  const biggest = [...parts].sort((a, b) => b[1].mb - a[1].mb).slice(0, 25).map(([k, e]) => ({ part: k, mb: Math.round(e.mb), geometries: e.n, nearestM: Math.round(e.near) }));
  const hiddenBiggest = [...hiddenParts].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, b]) => ({ part: k, mb: +(b / 1e6).toFixed(1) }));
  const gate = window.__airPerf?.info().textureGate ?? null;
  const info = renderer?.info?.memory ?? null;
  return { geometryMB: mb(total), hiddenMB: mb(hidden), byDistanceMB: Object.fromEntries(Object.entries(bands).map(([k, v]) => [k, mb(v)])), geometries: seen.size, rendererMemory: info, hiddenBiggest, textureGate: gate && { shrunk: gate.shrunk, uploaded: gate.uploaded, evictedMB: gate.evictedMB }, biggest };
}

const browser = await chromium.launch(chrome ? { channel: 'chrome', headless: true } : { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = {};
for (const id of VIEWS) {
  const v = all.find((x) => x.id === id);
  if (!v) { console.error('no view', id); continue; }
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript({ path: path.join(HERE, 'postcards', 'page-hold.js') });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  const cdp = await page.context().newCDPSession(page);
  const q = new URLSearchParams({ weather: v.weather ?? 'clear', perf: '1', postcard: '1', buildingId: 'survey', reviewCamera: v.pose.join(','), quality: 'medium', ...(v.params ?? {}) });
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${PORT}/?${q}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.body?.classList.contains('city-ready'), null, { timeout: 900000, polling: 1000 });
  for (let i = 0; i < 120; i++) { await page.waitForTimeout(2000); const busy = await page.evaluate(() => { const i = window.__waterfront?.info(); let b = null; try { b = window.__airPerf.info().busy; } catch {} return !(i?.cityLoad?.settled) || b; }); if (!busy) break; }
  await page.waitForTimeout(3000);
  await cdp.send('HeapProfiler.collectGarbage');
  const heap = await cdp.send('Runtime.getHeapUsage');
  const metrics = Object.fromEntries((await cdp.send('Performance.enable').then(() => cdp.send('Performance.getMetrics'))).metrics.map((m) => [m.name, m.value]));
  const split = await page.evaluate(tally);
  const r = { seconds: Math.round((Date.now() - t0) / 1000), jsHeapUsedMB: Math.round(heap.usedSize / 1e6), jsHeapTotalMB: Math.round(heap.totalSize / 1e6), backingStoresMB: Math.round((heap.backingStorageSize ?? 0) / 1e6), domNodes: metrics.Nodes, releasedMB: await page.evaluate(() => Math.round((globalThis.__fcReleased?.bytes ?? 0) / 1e6)), errors, ...split };
  results[id] = r;
  console.log(id, JSON.stringify(r));
  await page.close();
}
await browser.close();
if (json) writeFileSync(json, JSON.stringify(results, null, 1));
for (const [id, r] of Object.entries(results)) {
  console.log(`\n${id}: heap ${r.jsHeapUsedMB} MB used, buffers ${r.backingStoresMB} MB, geometry ${r.geometryMB} MB (hidden ${r.hiddenMB}) by distance ${JSON.stringify(r.byDistanceMB)}`);
  for (const b of r.biggest ?? []) console.log(`  ${String(b.mb).padStart(5)} MB  ${String(b.nearestM).padStart(6)} m  ${b.part}`);
  console.log('  hidden:');
  for (const b of r.hiddenBiggest ?? []) console.log(`  ${String(b.mb).padStart(7)} MB  ${b.part}`);
}
process.exit(0);
