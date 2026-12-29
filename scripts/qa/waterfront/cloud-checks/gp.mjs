// Repeatable frame-time test for the waterfront game (2026-12-03).
//
//   node scripts/qa/waterfront/frame-test.mjs URL [--view=mission] [--seconds=60] [--cpu=1] [--size=640x400] [--dpr=1]
//        [--mode=tour|race [--course="Ferry Building to Marina Boulevard"]] [--out=report.json] [--extra=a=1&b=2] [--chrome [--headed]] [--profile=cpu.cpuprofile]
//
// Opens URL?view=…&perf=1&readyHold=1 (the start waits for the city, as a player's does), starts Ride Along
// (the cab drives itself through new streets) and records every frame for --seconds. With --mode=race the
// race's own test driver drives a race against the full field instead (view ferry, the course by its name in
// the course list), and the recording starts at the green light. Report:
//   - frame interval median / p95 / p99, 1 % low fps (mean fps of the slowest 1 % of frames),
//   - long frames: count over 25 ms (a 40 fps miss), 50 ms, 100 ms and 250 ms (a visible hitch),
//   - the worst frames with what ran in them (Long Animation Frames API: script, function, ms),
//   - the scripts that cost the most in long frames, summed (the hitch causes, ranked),
//   - GC pauses (CDP heap events are not exposed here; JS heap size before and after is).
// A small canvas (--size) keeps the software GPU off the critical path in the cloud, so the numbers show
// main-thread hitches (builds, uploads, compiles, GC). On a real laptop use --chrome and the full size.
// --cpu=N slows the CPU N times (Chrome DevTools throttle; fractions work). An M1 MacBook Air core is
// about half as fast as an M5 Max core (cpu2); cpu4 is a worst case. The throttle does not slow the
// GPU: gpuMs (main scene pass, EXT_disjoint_timer_query) shows how much of a frame the GPU needs.
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import fs from 'node:fs';

const args = Object.fromEntries(process.argv.slice(3).map(a => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k, v.join('=') || true]; }));
const origin = process.argv[2];
if (!origin) throw Error('Usage: node frame-test.mjs URL [--view=mission] [--seconds=60] [--cpu=1] [--size=640x400] [--out=report.json]');
const seconds = Number(args.seconds ?? 60), cpu = Number(args.cpu ?? 1), view = args.view ?? (args.mode === 'race' ? 'ferry' : 'mission');
const [width, height] = String(args.size ?? '640x400').split('x').map(Number);
const mode = args.mode ?? 'tour';

const url = new URL(origin);
url.searchParams.set('view', view); url.searchParams.set('perf', '1'); url.searchParams.set('readyHold', '1');
url.searchParams.set('weather', args.weather ?? 'clear');
if (args.extra) for (const [k, v] of new URLSearchParams(String(args.extra))) url.searchParams.set(k, v);

const browser = await chromium.launch(args.chrome ? { channel: 'chrome', headless: !args.headed } : { executablePath: process.env.FT_CHROMIUM ?? (fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(args.dpr ?? 1) });
const cdp = await page.context().newCDPSession(page);
if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
await page.addInitScript(({hz}) => {
  // paced frames: every frame hands the game 1/hz s; draws become no-ops once __noDraw is set
  const raf = window.requestAnimationFrame.bind(window); let base = null, n = 0, last = null; const cost = (window.__cost = []);
  let queue = [];
  const run = () => { const q = queue; queue = []; if (base === null) base = performance.now(); if (window.__pace) n++; const t = window.__pace ? window.__pace0 + n * 1000 / hz : (window.__pace0 = performance.now(), n = 0, window.__pace0);
    const a = performance.now(); for (const f of q) if (f) f[1](t); if (window.__pace) cost.push(performance.now() - a); };
  let id = 0; window.requestAnimationFrame = (f) => { if (!queue.length) raf(run); queue.push([++id, f]); return id; };
  window.cancelAnimationFrame = (i) => { const k = queue.findIndex(q => q && q[0] === i); if (k >= 0) queue[k] = null; };
  const P = WebGL2RenderingContext.prototype; window.__draws = 0;
  for (const k of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','drawRangeElements']) { const o = P[k]; P[k] = function (...a) { window.__draws++; if (!window.__noDraw) return o.apply(this, a); }; }
  const qp = P.getQueryParameter; P.getQueryParameter = function (q, p) { return window.__noDraw ? (p === 0x8866 ? 1 : true) : qp.call(this, q, p); };
  // Deterministic ride: the same streets each run.
  let s = 12345; Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const rec = (window.__frameRec = { on: false, t: [], loaf: [], marks: [] });
  try {
    new PerformanceObserver(list => {
      if (!rec.on) return;
      for (const e of list.getEntries()) rec.loaf.push({ start: e.startTime, dur: e.duration, block: e.blockingDuration, render: e.renderStart ? e.startTime + e.duration - e.renderStart : 0,
        style: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0,
        scripts: e.scripts.map(s => ({ dur: s.duration, fn: s.sourceFunctionName, url: (s.sourceURL || '').replace(/^.*\//, '').replace(/\?.*$/, ''), ch: s.sourceCharPosition, inv: s.invoker, type: s.invokerType, forced: s.forcedStyleAndLayoutDuration })) });
    }).observe({ type: 'long-animation-frame', buffered: false });
  } catch { rec.noLoaf = true; }
  const tick = t => { if (rec.on) rec.t.push(t); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}, {hz: Number(args.hz ?? 30)});
const t0 = Date.now();
await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype, ge = P.getExtension, gp = P.getProgramParameter, lp = P.linkProgram, at = new WeakMap();
 P.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91B1 } : ge.call(this, n); };
 P.linkProgram = function (p) { at.set(p, performance.now()); return lp.call(this, p); };
 P.getProgramParameter = function (p, k) { return k === 0x91B1 ? performance.now() - (at.get(p) ?? 0) > 120 : gp.call(this, p, k); }; });
await page.addInitScript({ path: new URL('./late-meter.js', import.meta.url).pathname });
await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype, up = (window.__up = new Map());
 for (const k of ['texSubImage2D','texImage2D','texSubImage3D','getProgramParameter','bufferSubData']) { const o = P[k]; P[k] = function (...a) { if (window.__pace) { const src = a[a.length - 1];
  const what = k.startsWith('tex') ? (src?.constructor?.name ?? 'null') + ' ' + (src?.width ?? src?.length ?? '') + 'x' + (src?.height ?? '') : k === 'getProgramParameter' ? '' + a[1] : '';
  const st = k === 'bufferSubData' ? '' : new Error().stack.split('\n').slice(2).map(l => (l.match(/at (?:async )?([\w.$]+)/)?.[1] ?? '?')).filter(n => !/^(Object|WebGL|setTexture|uploadTexture|updateTexture|upload)/.test(n)).slice(0, 7).join('<');
  const key = k + ' ' + what + ' ' + st; const v = up.get(key) ?? [0, 0]; const t = performance.now(); const r = o.apply(this, a); v[0]++; v[1] += performance.now() - t; up.set(key, v); return r; } return o.apply(this, a); }; } });
await page.goto(url.href);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 300000 });
const menuMs = Date.now() - t0;
// Let the start area settle as a player's menu does (the start waits for the city).
const cityWait = page.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return !r || r.cityReady; }, null, { timeout: 120000 }).then(() => true, () => false);
// A city that was not ready in time: no ready time, and the report says so (the frames then include the start hold).
const cityReady = await cityWait;
const readyMs = cityReady ? Date.now() - t0 : null;
const heap0 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
const record = () => page.evaluate(() => { window.__frameRec.on = true; window.__frameRec.started = performance.now(); });
if (mode !== 'race') await record();
const button = mode === 'race' ? 'drive' : mode;
await page.waitForFunction(id => !document.getElementById(id)?.disabled, button, { timeout: 120000 });
await page.evaluate(id => document.getElementById(id).click(), button);
if (mode === 'race') {
  const course = String(args.course ?? 'Ferry Building to Marina Boulevard');
  await page.waitForFunction(() => window.__waterfront.info().mode === 'driver', null, { timeout: 300000 });
  await page.evaluate(() => window.__waterfront.raceTest({ autopilot: { race: true, seed: 'field:2' } }));
  // (the list opens and the course is picked in one page call, as tests/e2e/waterfront-race.spec.ts does)
  await page.waitForFunction(name => {
    const start = document.getElementById('race-start');
    if (start.hidden || start.disabled) return false;
    start.click();
    const row = [...document.querySelectorAll('#race-courses button')].find(b => b.textContent.includes(name));
    row?.click();
    return Boolean(row);
  }, course, { timeout: 120000, polling: 500 });
  await page.waitForFunction(() => window.__waterfront.info().race.phase === 'racing', null, { timeout: 300000 });
  await record();
}
await page.evaluate(() => { window.__noDraw = !location.search.includes('keepDraw'); });
await page.waitForTimeout(Number(args.settle ?? 20) * 1000);
await page.evaluate(() => { window.__pace = true; });
await page.waitForTimeout(3000);
await page.evaluate(() => { window.__cost.length = 0; window.__draws = 0; window.__lateMeter.start(); });
if (args.profile) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
if (args.census) await page.evaluate(() => { const { renderer } = window.__fcFrameTest, ask = renderer.renderBufferDirect, C = (window.__census = { n: 0, m: new Map() }); let last = -1;
  renderer.renderBufferDirect = function (camera, sc, geometry, material, object, group) {
    const f = window.__cost.length; if (f % 20 === 0) { if (f !== last) { last = f; C.n++; }
      const names = []; for (let o = object; o; o = o.parent) if (o.name) names.push(o.name.replace(/[-_ ]?\d[\d.,_-]*/g, '#').slice(0, 34));
      const pass = sc === null || !sc.isScene ? 'shadow' : camera.isOrthographicCamera ? 'ortho' : 'color', key = pass + ' | ' + names.slice(0, 1).concat(names.slice(-3)).join(' < ');
      const sp = object.isInstancedMesh ? object.boundingSphere : geometry.boundingSphere; let px = -1;
      if (sp) { const e = object.matrixWorld.elements, k = sp.center, cam = window.__fcFrameTest.camera ?? window.__censusCam; if (pass === 'color') window.__censusCam = camera; if (cam) { const c = cam.matrixWorld.elements, d = Math.hypot(e[0]*k.x+e[4]*k.y+e[8]*k.z+e[12]-c[12], e[1]*k.x+e[5]*k.y+e[9]*k.z+e[13]-c[13], e[2]*k.x+e[6]*k.y+e[10]*k.z+e[14]-c[14]), r = sp.radius * Math.hypot(e[0], e[1], e[2]); px = d <= r ? 99999 : 2 * r / d * 450 / Math.tan(cam.fov * Math.PI / 360); } }
      (C.px ??= []).push([pass, px, object.isInstancedMesh ? 1 : 0, names[0] ?? '', names[Math.max(0, names.length - 2)] ?? '']);
      { const m = material, maps = ['map','normalMap','roughnessMap','metalnessMap','emissiveMap','aoMap','alphaMap','lightMap','bumpMap','envMap','transmissionMap','clearcoatMap'].filter(k => m[k]);
        const top = (() => { let o = object, p = object; while (o.parent && o.parent.type !== 'Scene' && o.parent.name !== 'waterfront-city') o = o.parent; return o.name || 'x' + o.id; })();
        const cls = object.isInstancedMesh ? 'inst' : object.isSkinnedMesh ? 'skin' : object.isPoints || object.isLine ? 'pts' : m.transparent ? 'blend' : maps.length ? 'tex' : m.type === 'MeshStandardMaterial' || m.type === 'MeshPhysicalMaterial' ? (Object.hasOwn(m, 'onBeforeCompile') ? 'plain+patch' : 'plain') : m.type;
        (C.cls ??= []).push([pass, cls, top, m.id, m.customProgramCacheKey?.toString().length > 80 ? 1 : 0, renderer.properties.get(m).currentProgram?.id ?? -1, m.vertexColors ? 1 : 0, m.side]); }
      const v = C.m.get(key) ?? [0, 0, new Set(), new Set()]; v[0]++; v[1] += (geometry.index?.count ?? geometry.attributes.position?.count ?? 0) * (object.count ?? 1) / 3; v[2].add(object.id); v[3].add(material.id); C.m.set(key, v); }
    return ask.call(this, camera, sc, geometry, material, object, group); }; });
await page.evaluate(() => { const { renderer } = window.__fcFrameTest, d = renderer.renderBufferDirect, props = renderer.properties, R = (window.__gp = new Map()); window.__gpDraws = 0; const f0 = window.__cost.length; window.__gpF0 = f0;
 renderer.renderBufferDirect = function (cam, sc, g, m, o, gr) { const p = props.get(m), l = p.uniformsList, b = p.currentProgram; window.__gpDraws++;
  const why = b === undefined ? 'new' : p.__version !== m.version ? 'version' : !!o.isInstancedMesh !== !!p.instancing ? 'instancing' : o.isInstancedMesh && (p.instancingColor === true) !== (o.instanceColor !== null) ? 'instColor' : !!o.isSkinnedMesh !== !!p.skinning ? 'skin' : 'lights/other';
  const r = d.call(this, cam, sc, g, m, o, gr); if (p.uniformsList !== l) { const pass = sc === null || !sc.isScene ? 'shadow' : renderer.getRenderTarget() ? 'target' : 'screen'; let q = o.name || o.type; if (o.parent) q = (o.parent.name || o.parent.type) + '/' + q;
   const k = why + (p.currentProgram === b ? ' same' : ' CHANGED') + ' ' + pass + ' | ' + (m.name || m.type) + ' | ' + q.replace(/\d+/g, '#').slice(0, 60); R.set(k, (R.get(k) ?? 0) + 1); } return r; }; });
const trace = [];
const end = Date.now() + seconds * 1000;
while (Date.now() < end) {
  await page.waitForTimeout(1000);
  trace.push(await page.evaluate(() => { const v = window.__waterfront.info(); return { t: performance.now(), x: Math.round(v.car.x), z: Math.round(v.car.z), speed: +v.car.speed.toFixed(1), mode: v.mode, race: v.race?.phase, fps: v.fps, p95: v.p95, draws: v.draws, tris: v.triangles }; }));
}
// Scene counts at the end of the drive (what three walks every frame).
const scene = await page.evaluate(() => { const t = window.__fcFrameTest; if (!t) return null;
  let objects = 0, visible = 0, meshes = 0, auto = 0, instanced = 0, instances = 0, lights = 0, casters = 0;
  t.scene.traverse(o => { objects++; if (o.matrixAutoUpdate) auto++; if (o.isMesh) { meshes++; if (o.castShadow) casters++; } if (o.isInstancedMesh) { instanced++; instances += o.count; } if (o.isLight) lights++; });
  t.scene.traverseVisible(() => visible++);
  return { objects, visible, meshes, matrixAutoUpdate: auto, instanced, instances, lights, shadowCasters: casters,
    programs: t.renderer.info.programs?.length ?? null, textures: t.renderer.info.memory.textures, geometries: t.renderer.info.memory.geometries,
    draws: t.renderer.info.render.calls, triangles: t.renderer.info.render.triangles, pixelRatio: t.renderer.getPixelRatio() }; }).catch(() => null);
if (args.census) { const f = await import('node:fs'); f.writeFileSync(String(args.census), JSON.stringify(await page.evaluate(() => ({ n: window.__census.n, px: window.__census.px, cls: window.__census.cls, info: window.__airPerf.info().level, rows: [...window.__census.m].map(([k, v]) => [k, v[0], Math.round(v[1]), v[2].size, v[3].size]) })))); }
fs.writeFileSync('/tmp/w/gp.json', JSON.stringify(await page.evaluate(() => ({ m: [...window.__gp], d: window.__gpDraws, n: window.__cost.length - window.__gpF0 }))));
let profile = null;
if (args.profile) profile = (await cdp.send('Profiler.stop')).profile;
{ const L = await page.evaluate(() => ({ l: window.__lateMeter.report(46), a: window.__airPerf.info(), c: window.__waterfront.info().car })); const f = await import('node:fs'); f.writeFileSync(args.lateOut ?? '/tmp/w/late.json', JSON.stringify(L)); const { rows, ...sum } = L.l; console.log('LATE', JSON.stringify(sum)); }
const C = await page.evaluate(() => ({ cost: window.__cost, draws: window.__draws }));
{ const v = C.cost.slice().sort((a, b) => a - b), q = p => +v[Math.floor(p * v.length)].toFixed(1); console.log(await page.evaluate(() => [...window.__up].sort((a, b) => b[1][0] - a[1][0]).slice(0, 45).map(([k, v]) => 'UP ' + v[0] + ' ' + v[1].toFixed(0) + 'ms ' + k).join('\n'))); console.log('TOP', C.cost.map((c,i)=>[Math.round(c),i]).sort((a,b)=>b[0]-a[0]).slice(0,10).join(' ')); console.log('FRAMECOST', JSON.stringify({ frames: v.length, mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1), median: q(.5), p95: q(.95), glDraws: Math.round(C.draws / v.length), objects: scene.objects, visible: scene.visible }));
  if (profile) { const f = await import('node:fs'); profile.frames = v.length; f.writeFileSync(args.profile, JSON.stringify(profile)); } await browser.close(); process.exit(0); }
const raw = await page.evaluate(() => { const r = window.__frameRec; r.on = false; return { t: r.t, loaf: r.loaf, noLoaf: r.noLoaf, started: r.started, gpuTimes: window.__frameGpu ?? null,
  air: (() => { try { const i = window.__airPerf?.info?.(); return i && { shaderGate: i.shaderGate, textureGate: i.textureGate, level: i.level, steps: i.steps }; } catch { return null; } })(),
  heap: performance.memory?.usedJSHeapSize ?? 0, gpu: (() => { try { const gl = document.createElement('canvas').getContext('webgl2'); const d = gl.getExtension('WEBGL_debug_renderer_info'); return gl.getParameter(d ? d.UNMASKED_RENDERER_WEBGL : gl.RENDERER); } catch { return null; } })() }; });
await browser.close();

const iv = []; for (let i = 1; i < raw.t.length; i++) iv.push(raw.t[i] - raw.t[i - 1]);
const sorted = iv.slice().sort((a, b) => a - b);
const pct = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
const worst1 = sorted.slice(Math.floor(sorted.length * 0.99));
const total = iv.reduce((a, b) => a + b, 0);
const r1 = x => Math.round(x * 10) / 10;
const over = ms => iv.filter(v => v > ms).length;
// Hitch causes: sum script time inside long frames by function + file.
const causes = new Map();
for (const f of raw.loaf) for (const s of f.scripts) {
  const key = `${s.fn || '(anon)'} @ ${s.url}:${s.ch}` + (s.type === 'user-callback' ? '' : ` [${s.type} ${s.inv}]`);
  const c = causes.get(key) ?? { ms: 0, n: 0, max: 0 }; c.ms += s.dur; c.n++; c.max = Math.max(c.max, s.dur); causes.set(key, c);
}
const renderMs = raw.loaf.reduce((a, f) => a + f.render, 0);
const worstFrames = raw.loaf.slice().sort((a, b) => b.dur - a.dur).slice(0, 12).map(f => ({ at: r1((f.start - raw.started) / 1000), ms: Math.round(f.dur),
  scripts: f.scripts.sort((a, b) => b.dur - a.dur).slice(0, 4).map(s => `${Math.round(s.dur)}ms ${s.fn || '(anon)'}@${s.url}:${s.ch}`) }));
const report = {
  url: url.href, cpu, size: `${width}x${height}`, seconds, gpu: raw.gpu, menuMs, readyMs, cityReady,
  frames: iv.length, fps: r1(1000 * iv.length / total), medianMs: r1(pct(0.5)), p95Ms: r1(pct(0.95)), p99Ms: r1(pct(0.99)),
  low1Fps: r1(1000 * worst1.length / worst1.reduce((a, b) => a + b, 0)), maxMs: Math.round(sorted.at(-1) ?? 0),
  over25: over(25), over50: over(50), over100: over(100), over250: over(250),
  hitchSeconds: r1(iv.filter(v => v > 50).reduce((a, b) => a + b, 0) / 1000),
  loafRenderMs: Math.round(renderMs), heapMB: [Math.round(heap0 / 1e6), Math.round(raw.heap / 1e6)],
  causes: [...causes].sort((a, b) => b[1].ms - a[1].ms).slice(0, 25).map(([k, c]) => ({ fn: k, ms: Math.round(c.ms), n: c.n, max: Math.round(c.max) })),
  worstFrames, scene, air: raw.air, trace, noLoaf: raw.noLoaf,
  gpuMs: (() => { const g = raw.gpuTimes; if (!g || g.none || !g.ms.length) return g?.none ? 'no timer queries' : null;
    const v = g.ms.slice().sort((a, b) => a - b), q = p => r1(v[Math.min(v.length - 1, Math.floor(p * v.length))]);
    return { median: q(.5), p95: q(.95), max: r1(v.at(-1)), samples: v.length, disjoint: g.lost }; })(),
};
if (profile) {
  // Self time per function (ms), and inclusive time for the top callers, from the CPU samples.
  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const dt = new Map(); for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i + 1] ?? 0) / 1000);
  const key = n => `${n.callFrame.functionName || '(anon)'} @ ${n.callFrame.url.replace(/^.*\//, '')}:${n.callFrame.lineNumber + 1}`;
  const self = new Map(), incl = new Map();
  for (const [id, ms] of dt) {
    const n = byId.get(id); self.set(key(n), (self.get(key(n)) ?? 0) + ms);
    const seen = new Set();
    for (let p = id; p != null; p = parent.get(p)) { const k = key(byId.get(p)); if (seen.has(k)) continue; seen.add(k); incl.set(k, (incl.get(k) ?? 0) + ms); }
  }
  const top = m => [...m].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, ms]) => ({ fn: k, ms: Math.round(ms) }));
  report.profile = { self: top(self), inclusive: top(incl) };
  await writeFile(String(args.profile), JSON.stringify(profile));
  console.log('self time:'); for (const r of report.profile.self.slice(0, 25)) console.log(`  ${String(r.ms).padStart(6)} ms  ${r.fn}`);
  console.log('inclusive:'); for (const r of report.profile.inclusive.slice(0, 40)) console.log(`  ${String(r.ms).padStart(6)} ms  ${r.fn}`);
}
const brief = { ...report }; delete brief.trace; delete brief.causes; delete brief.worstFrames; delete brief.air; delete brief.profile; delete brief.scene;
console.log('scene:', JSON.stringify(report.scene));
console.log(JSON.stringify(brief, null, 1));
console.log('top causes:'); for (const c of report.causes.slice(0, 15)) console.log(`  ${String(c.ms).padStart(6)} ms  n=${c.n} max=${c.max}  ${c.fn}`);
console.log('worst frames:'); for (const f of worstFrames) console.log(`  t=${f.at}s ${f.ms}ms  ${f.scripts.join(' | ')}`);
if (args.out) await writeFile(String(args.out), JSON.stringify(report, null, 1));
