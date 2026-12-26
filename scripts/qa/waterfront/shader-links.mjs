#!/usr/bin/env node
// How long the start spends building shader programs, and for which materials. WebKit (Safari, and the iPhone
// and Mac apps) lists KHR_parallel_shader_compile, but its Metal backend linked each program inside the call
// itself (WebKit bug 251514, open since 2023), so there the shader gate (waterfront/air-perf/shader-gate.js)
// cannot move that work off the main thread. This loads the game once and times every WebGL call that can wait
// for a compile, by program.
//
// It prints whether the context has the extension; the programs linked before the first frame (body.city-ready)
// and in the --after seconds that follow; the main thread's time in those calls (compile, link, status, uniform
// lookups, first use); and the slowest programs with the names of their materials.
//
// Usage (from the checkout root):
//   node waterfront/build.mjs --public-release /tmp/fog-city-site
//   node scripts/qa/waterfront/shader-links.mjs --dist /tmp/fog-city-site --webkit
// Options:
//   --dist <dir>      serve a built copy | --url <url>  a running server (add ?perf=1 yourself: it gives the names)
//   --port <n>        port for --dist (default 5141)
//   --webkit          Playwright's WebKit | --chrome  installed Google Chrome (default: Playwright's Chromium with
//                     software WebGL, CHROMIUM_PATH names another binary)
//   --after <s>       keep counting this long after the first frame (default 10)
//   --wait <s>        give up when the first frame takes longer (default 300)
//   --query <q>       extra URL parameters
//   --json <file>     also write every program's times
import { createRequire } from 'node:module';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { serveDir } from '../../serve-waterfront.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes('--' + n);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const { chromium, webkit } = createRequire(path.join(ROOT, 'package.json'))('@playwright/test');

let server = null, base = opt('url');
if (!base) {
  const dist = opt('dist');
  if (!dist) { console.error('give --dist <built site> or --url <url>'); process.exit(2); }
  const port = Number(opt('port', 5141));
  server = await serveDir(dist, port, { gzip: true });
  base = `http://127.0.0.1:${port}/?perf=1`;
}
const query = opt('query', ''), after = Number(opt('after', 10)), wait = Number(opt('wait', 300));
const browser = flag('webkit') ? await webkit.launch() : await chromium.launch(flag('chrome')
  ? { channel: 'chrome', headless: true, args: ['--mute-audio'] }
  : { executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => {
  // Time each call that can wait for the GPU process to finish a compile, by the program it is for.
  const programs = new Map(), shaders = new Map();
  let ready = null, extension = null;
  const state = (window.__shaderLinks = { programs, total: { before: {}, after: {} }, ready: () => ready, extension: () => extension });
  const entry = (program) => {
    if (!programs.has(program)) programs.set(program, { at: performance.now(), ms: {}, linked: null, beforeFrame: ready === null });
    return programs.get(program);
  };
  const add = (record, kind, ms) => {
    record.ms[kind] = (record.ms[kind] ?? 0) + ms;
    const total = state.total[ready === null ? 'before' : 'after'];
    total[kind] = (total[kind] ?? 0) + ms;
  };
  const proto = window.WebGL2RenderingContext?.prototype;
  if (!proto) return;
  const time = (name, kind, of) => {
    const call = proto[name];
    proto[name] = function (...a) {
      const t = performance.now(), out = call.apply(this, a), ms = performance.now() - t;
      const target = of(a, this);
      if (target) add(target, kind, ms);
      return out;
    };
  };
  const byProgram = (a) => (a[0] ? entry(a[0]) : null);
  const byShader = (a) => {
    if (!a[0]) return null;
    if (!shaders.has(a[0])) shaders.set(a[0], { ms: {} });
    return shaders.get(a[0]);
  };
  time('compileShader', 'compile', byShader);
  time('getShaderParameter', 'status', byShader);
  time('getShaderInfoLog', 'status', byShader);
  const attach = proto.attachShader;
  proto.attachShader = function (program, shader) {
    // Fold the shader's times into its program (three compiles both shaders, then attaches and links).
    const s = shaders.get(shader), p = entry(program);
    if (s) for (const [kind, ms] of Object.entries(s.ms)) p.ms[kind] = (p.ms[kind] ?? 0) + ms;
    shaders.set(shader, p);
    return attach.call(this, program, shader);
  };
  const link = proto.linkProgram;
  proto.linkProgram = function (program) {
    const p = entry(program), t = performance.now();
    const out = link.call(this, program);
    add(p, 'link', performance.now() - t);
    p.linked = t;
    if (extension === null) extension = Boolean(this.getExtension('KHR_parallel_shader_compile'));
    return out;
  };
  time('getProgramParameter', 'status', byProgram);
  time('getProgramInfoLog', 'status', byProgram);
  for (const name of ['getUniformLocation', 'getActiveUniform', 'getActiveAttrib', 'getAttribLocation', 'getUniformBlockIndex'])
    time(name, 'uniforms', byProgram);
  const seen = new WeakSet();
  const use = proto.useProgram;
  proto.useProgram = function (program) {
    const t = performance.now(), out = use.call(this, program);
    if (program && !seen.has(program)) { seen.add(program); add(entry(program), 'use', performance.now() - t); }
    return out;
  };
  new MutationObserver(() => {
    if (ready === null && document.body?.classList.contains('city-ready')) ready = performance.now();
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
});
await page.goto(base + (query ? (base.includes('?') ? '&' : '?') + query : ''), { waitUntil: 'commit' });
// (`--query opening=1` with ?perf=1 opens on the race grid, as a visitor's start does: its button starts the race)
const way = await (await page.waitForFunction((grid) => (document.querySelector('#intro.choosing #early-race') ? 'choose'
  : grid ? (document.querySelector('#intro.grid-start #early-race:not([hidden])') ? 'grid' : null)
  : !document.getElementById('play-assets') && document.readyState !== 'loading' ? 'direct' : null), /(^|&)opening=1\b/.test(query), { timeout: 120_000 })).jsonValue();
const pressed = way === 'choose' || way === 'grid'
  ? await page.evaluate(() => (document.querySelector('#intro #early-race').click(), performance.now())) : 0;
try {
  await page.waitForFunction(() => window.__shaderLinks?.ready() !== null, null, { timeout: wait * 1000 });
} catch (e) {
  const stuck = await page.evaluate(() => ({ body: document.body?.className ?? null, hook: Boolean(window.__shaderLinks),
    programs: window.__shaderLinks?.programs.size ?? null, status: document.getElementById('load-status')?.textContent ?? null }));
  console.error(`no first frame in ${wait} s: ` + JSON.stringify(stuck) + (errors.length ? ' page errors: ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close();
  server?.close();
  process.exit(1);
}
await page.waitForTimeout(after * 1000);
const got = await page.evaluate(() => {
  const s = window.__shaderLinks;
  // Material names from three's own program list (?perf=1: waterfront/main.js window.__fcFrameTest).
  const names = new Map((window.__fcFrameTest?.renderer.info.programs ?? []).map((p) => [p.program, p.name || p.type || '?']));
  const list = [...s.programs.entries()].map(([program, r]) => ({
    name: names.get(program) ?? '?', at: Math.round(r.at), beforeFrame: r.beforeFrame,
    ms: Object.fromEntries(Object.entries(r.ms).map(([k, v]) => [k, Math.round(v * 10) / 10])),
    total: Math.round(Object.values(r.ms).reduce((a, b) => a + b, 0) * 10) / 10,
  }));
  return { ready: s.ready(), extension: s.extension(), total: s.total, list };
});
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const seconds = (ms) => (ms / 1000).toFixed(2) + ' s';
const kinds = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + seconds(v)).join(', ');
const before = got.list.filter((p) => p.beforeFrame), later = got.list.filter((p) => !p.beforeFrame);
console.log(`${flag('webkit') ? 'WebKit' : flag('chrome') ? 'Chrome' : 'Chromium (software WebGL)'}: KHR_parallel_shader_compile ${got.extension ? 'listed' : 'not listed'}`);
console.log(`first frame ${seconds(got.ready - pressed)} after ${way === 'choose' ? 'Play Online' : 'the page opened'}`);
console.log(`before the first frame: ${before.length} programs, ${seconds(sum(got.total.before))} in these calls (${kinds(got.total.before)})`);
console.log(`in the ${after} s after it: ${later.length} programs, ${seconds(sum(got.total.after))} (${kinds(got.total.after)})`);
console.log('slowest programs before the first frame:');
for (const p of before.sort((a, b) => b.total - a.total).slice(0, 15)) console.log(`  ${String(p.total).padStart(7)} ms  ${p.name}  (${Object.entries(p.ms).map(([k, v]) => k + ' ' + v).join(', ')})`);
const byName = {};
for (const p of before) byName[p.name] = (byName[p.name] ?? 0) + p.total;
console.log('before the first frame, by material: ' + Object.entries(byName).sort((a, b) => b[1] - a[1]).map(([n, ms]) => `${n} ${Math.round(ms)}`).join(', '));
if (errors.length) console.log('page errors: ' + errors.slice(0, 5).join(' | '));
if (opt('json')) writeFileSync(opt('json'), JSON.stringify({ way, pressed, ...got }, null, 1));
await browser.close();
server?.close();
