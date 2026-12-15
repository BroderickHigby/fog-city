#!/usr/bin/env node
// One load of the built game in real Safari, measured (macOS only; the "Waterfront Safari load" workflow).
//   sudo safaridriver --enable      (once per machine: lets safaridriver drive Safari)
//   node scripts/qa/waterfront/safari-load.mjs <site dir> <out dir> [query ...]     one load per query, in order
// Serves the site on loopback, opens it in Safari through safaridriver (plain WebDriver over HTTP, no
// extra packages), waits for the start menu, and writes what the game measured of its own load
// (waterfront/load-time/timings.js) with the memory of Safari's page and GPU processes:
//   <out dir>/safari-load.json, run-<n>.png (what Safari showed), and a table on stdout.
// Each WebDriver session starts with an empty cache, so every run is a first visit. Downloads are from
// loopback: the numbers are the browser's own work (building the city, compiling shaders), not the network.
// Never run this on a machine somebody is using: it opens a Safari window.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serveDir } from '../../serve-waterfront.mjs';

const [site, out, ...queryArgs] = process.argv.slice(2);
const queries = queryArgs.length ? queryArgs : ['quality=medium&weather=clear', 'quality=medium&weather=clear'];
if (!site || !out) { console.error('usage: safari-load.mjs <site dir> <out dir> [query ...]'); process.exit(2); }
if (process.platform !== 'darwin') { console.error('Safari runs on macOS only.'); process.exit(2); }
const SITE_PORT = 4175, DRIVER_PORT = 4725, PLAYABLE_MS = 240000, SETTLE_MS = Number(process.env.SETTLE_MS ?? 90000);
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = await serveDir(site, SITE_PORT);
const driver = spawn('safaridriver', ['-p', String(DRIVER_PORT)], { stdio: 'inherit' });
const base = `http://127.0.0.1:${DRIVER_PORT}`;
async function wd(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${JSON.stringify(j).slice(0, 400)}`);
  return j.value;
}
for (let i = 0; ; i++) { try { await wd('GET', '/status'); break; } catch (e) { if (i > 40) throw e; await sleep(250); } }

/** Resident memory (MB) of Safari's processes: the page (WebContent), the GPU process, the rest. */
function memory() {
  const rows = execFileSync('ps', ['-axo', 'pid=,rss=,comm=']).toString().split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean)
    .map(([, pid, rss, comm]) => ({ pid: Number(pid), mb: Math.round(Number(rss) / 1024), name: comm.split('/').pop() }))
    .filter((p) => /WebKit|Safari/.test(p.name) && p.mb > 20).sort((a, b) => b.mb - a.mb);
  for (const p of rows.slice(0, 3)) {
    try {
      const text = execFileSync('sudo', ['-n', 'footprint', String(p.pid)], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
      p.footprint = (text.match(/phys_footprint:\s*([\d.]+ \w+)/) ?? [])[1] ?? null;
      if (p === rows[0]) p.footprintDetail = text.split('\n').slice(0, 60); // (the page's memory by kind)
    } catch { p.footprint = null; }
  }
  return rows;
}

const PAGE_INFO = `
  const out = { load: window.__fcLoad ? window.__fcLoad.info() : null, title: document.title, bodyClass: document.body ? document.body.className : null };
  try { const air = window.__airPerf && window.__airPerf.info(); if (air) out.air = { level: air.level, source: air.source, pixelRatio: air.pixelRatio, shaderGate: air.shaderGate, textureGate: air.textureGate, ready: air.ready && { cityReady: air.ready.cityReady, waitingFor: air.ready.waitingFor, log: air.ready.log } }; out.gate = window.__loadGate && window.__loadGate.stats(); } catch (e) { out.airError = String(e); }
  return JSON.stringify(out);`;
const GPU_INFO = `
  const c = document.createElement('canvas'), gl = c.getContext('webgl2');
  if (!gl) return JSON.stringify({ webgl2: false });
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return JSON.stringify({ webgl2: true, renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), parallelCompile: Boolean(gl.getExtension('KHR_parallel_shader_compile')), cores: navigator.hardwareConcurrency, ua: navigator.userAgent, dpr: devicePixelRatio, size: [innerWidth, innerHeight] });`;

const results = [];
let failed = false;
try {
  for (let run = 1; run <= queries.length; run++) {
    const query = queries[run - 1];
    const session = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
    const s = `/session/${session.sessionId}`;
    const exec = async (script) => JSON.parse(await wd('POST', `${s}/execute/sync`, { script, args: [] }));
    const result = { run, query };
    try {
      await wd('POST', `${s}/window/rect`, { x: 0, y: 0, width: 1440, height: 900 }).catch(() => {});
      const t0 = Date.now();
      await wd('POST', `${s}/url`, { url: `http://127.0.0.1:${SITE_PORT}/?${query}` });
      await exec("document.querySelector('#intro.choosing #early-race')?.click(); return 'true';");
      result.gpu = await exec(GPU_INFO).catch((e) => ({ error: String(e) }));
      let info = null;
      while (Date.now() - t0 < PLAYABLE_MS) { info = await exec(PAGE_INFO).catch(() => null); if (info?.load?.playable) break; await sleep(500); }
      result.wallToPlayableMs = Date.now() - t0;
      result.memoryAtPlayable = memory();
      const t1 = Date.now();
      while (info?.load?.playable && !info.load.settled && Date.now() - t1 < SETTLE_MS) { await sleep(1000); info = await exec(PAGE_INFO).catch(() => info); }
      await sleep(5000);
      info = await exec(PAGE_INFO).catch(() => info);
      Object.assign(result, info ?? {});
      result.memorySettled = memory();
      try { writeFileSync(path.join(out, `run-${run}.png`), Buffer.from(await wd('GET', `${s}/screenshot`), 'base64')); } catch (e) { result.screenshotError = String(e); }
      if (!info?.load?.playable) failed = true;
    } catch (e) { result.error = String(e); failed = true; }
    results.push(result);
    await wd('DELETE', s).catch(() => {});
    await sleep(2000);
  }
} finally {
  driver.kill();
  server.close?.();
}
writeFileSync(path.join(out, 'safari-load.json'), JSON.stringify(results, null, 2));
for (const r of results) {
  const p = r.load?.playable, st = r.load?.settled;
  console.log(`\nrun ${r.run}  ?${r.query}  ${r.gpu?.renderer ?? '?'}  cores ${r.gpu?.cores}  parallel compile ${r.gpu?.parallelCompile}  quality ${r.air?.level}`);
  if (r.error) console.log('  error:', r.error);
  if (!p) { console.log('  the menu never became playable; body class:', r.bodyClass); continue; }
  console.log(`  playable ${(p.playableMs / 1000).toFixed(1)} s   main thread busy ${(p.blockedMs / 1000).toFixed(1)} s (longest ${(p.longestBlockMs / 1000).toFixed(1)} s)   shaders ${(p.shaderMs / 1000).toFixed(1)} s for ${p.programs} programs (longest ${p.longestShaderMs} ms)`);
  console.log(`  downloads ${p.requests} requests, ${p.bodyMB} MB, last at ${(p.lastResponseMs / 1000).toFixed(1)} s   first paint ${p.firstPaintMs} ms`);
  if (st) console.log(`  settled ${(st.settledMs / 1000).toFixed(1)} s   busy ${(st.blockedMs / 1000).toFixed(1)} s   shaders ${(st.shaderMs / 1000).toFixed(1)} s for ${st.programs} programs`);
  else console.log('  not settled within', SETTLE_MS / 1000, 's; waiting for:', r.air?.ready?.waitingFor);
  // what the start waited for, in order (s: reason), and the gates' counts
  if (r.air?.ready?.log) console.log('  the city waited for:', r.air.ready.log.map(([t, why]) => `${(t / 1000).toFixed(1)}: ${why ?? 'nothing'}`).join(', '));
  if (r.air?.textureGate) { const g = r.air.textureGate; console.log(`  textures: ${g.held} held, ${g.uploaded} uploaded in ${(g.uploadMs / 1000).toFixed(1)} s, ${g.evicted} pictures released (${g.evictedMB} MB), ${g.restored} decoded again, ${g.shrunk ?? 0} far ones made small, ${g.grown ?? 0} made full again; files ${JSON.stringify(r.gate ?? null)}`); }
  const d = r.load?.detail;
  if (d) {
    console.log('  script ran at', (p.startedMs / 1000).toFixed(1), 's; marks:', d.marks.map(([n, t]) => `${n} ${(t / 1000).toFixed(1)}`).join(', '));
    for (const [when, g] of [['at playable', d.gpuAtPlayable], ['at the end', d.gpu]]) if (g) console.log(`  GPU ${when}: uploads ${(g.uploadMs / 1000).toFixed(1)} s, textures ${g.textureMB} MB, render targets ${g.renderTargetMB} MB, buffers ${g.bufferMB} MB; ${g.textures.join(' | ')}`);
    console.log('  memory at playable, MB:', (r.memoryAtPlayable ?? []).slice(0, 3).map((m) => `${m.name} ${m.mb}${m.footprint ? ` (footprint ${m.footprint})` : ''}`).join(', '));
    console.log('  stalls of 250 ms or more (end s: length s):', d.stalls.map(([t, ms]) => `${(t / 1000).toFixed(1)}: ${(ms / 1000).toFixed(1)}`).join(', '));
    console.log('  shader calls of 50 ms or more (end s: ms):', d.shaderCalls.slice(0, 60).map(([t, ms, n]) => `${(t / 1000).toFixed(1)}: ${ms} ${n}`).join(', '));
  }
  for (const line of (r.memorySettled?.[0]?.footprintDetail ?? [])) console.log('    ' + line);
  console.log('  memory, MB:', (r.memorySettled ?? []).slice(0, 4).map((m) => `${m.name} ${m.mb}${m.footprint ? ` (footprint ${m.footprint})` : ''}`).join(', '));
}
process.exit(failed ? 1 : 0);
