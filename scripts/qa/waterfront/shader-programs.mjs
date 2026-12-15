#!/usr/bin/env node
// Shader programs of one start of the built game, counted at the moments a cold start pays for them.
//   node waterfront/build.mjs /tmp/site
//   node scripts/qa/waterfront/shader-programs.mjs /tmp/site out.json ['quality=high&weather=clear'] [--no-drive] [--real]
// Serves the site on loopback, opens it in Chromium and records every linkProgram with its two sources.
// It prints, at city-ready (the first frame), when the city round the start has settled, at the tour's
// first movement and 60 s (wall clock) later:
//   links    programs linked so far            pairs   distinct vertex + fragment source pairs
//   used     programs a draw has used (three reads a program's uniforms on its first draw; that read is
//            the call that waits for the link, and for every link queued before it)
//   spots    programs by the number of spot lights compiled into them
// and, of the programs linked by city-ready, how many the first frame used. A cold Mac start waits for
// every link queued before the first frame, used or not (Mac WebKit, 2026-12-14: 237 linked, 158 used).
//
// The cloud's software GL has no KHR_parallel_shader_compile, so the game's warm-up and shader gate would
// be off and the run would say nothing about a Mac. By default the page is told the extension exists and
// that every program is complete at once: the game then takes the same code paths as on Mac WebKit and
// the counts match it closely, but nothing here measures Metal's compile time. --real leaves GL alone.
// CHROME_PATH names the browser (a cloud container: /opt/pw-browsers/chromium).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { serveDir } from '../../serve-waterfront.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2), flags = new Set(args.filter((a) => a.startsWith('--')));
const [site, out, query = 'quality=high&weather=clear'] = args.filter((a) => !a.startsWith('--'));
const PORT = Number(process.env.PORT ?? 4187);

/** In the page: record each link with its sources, and the first read of its uniforms (its first use). */
export function recordPrograms() {
  const P = WebGL2RenderingContext.prototype, source = new WeakMap(), attached = new WeakMap(), kind = new WeakMap(), entry = new WeakMap();
  const programs = (window.__shaderPrograms = []);
  const hash = (s) => { let x = 5381; for (let i = 0; i < s.length; i++) x = (Math.imul(x, 33) ^ s.charCodeAt(i)) >>> 0; return x.toString(36); };
  const { createShader, shaderSource, attachShader, linkProgram, getProgramParameter } = P;
  P.createShader = function (type) { const s = createShader.call(this, type); kind.set(s, type); return s; };
  P.shaderSource = function (s, text) { source.set(s, text); return shaderSource.call(this, s, text); };
  P.attachShader = function (p, s) { (attached.get(p) ?? attached.set(p, []).get(p)).push(s); return attachShader.call(this, p, s); };
  P.linkProgram = function (p) {
    const e = { at: Math.round(performance.now()), pair: '', name: '', type: 'raw', spots: null, usedAt: null };
    for (const s of attached.get(p) ?? []) {
      const text = source.get(s) ?? '';
      e.pair += hash(text) + ':';
      if (kind.get(s) !== 0x8B30) continue; // the fragment shader names the material
      e.name = (text.match(/#define SHADER_NAME ([^\n]*)/)?.[1] ?? '').trim();
      e.type = text.match(/#define SHADER_TYPE (\S+)/)?.[1] ?? 'raw';
      const spots = text.match(/spotLights\[ ?(\d+) ?\]/); e.spots = spots ? Number(spots[1]) : null;
    }
    entry.set(p, e); programs.push(e);
    return linkProgram.call(this, p);
  };
  P.getProgramParameter = function (p, name) {
    const e = entry.get(p);
    if (name === 0x8B86 && e && e.usedAt === null) e.usedAt = Math.round(performance.now()); // ACTIVE_UNIFORMS
    return getProgramParameter.call(this, p, name);
  };
}
/** In the page: offer KHR_parallel_shader_compile, every program complete at once. */
export function emulateParallelCompile() {
  const P = WebGL2RenderingContext.prototype, { getExtension, getProgramParameter, getSupportedExtensions } = P;
  P.getExtension = function (name) { return name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91B1 } : getExtension.call(this, name); };
  P.getSupportedExtensions = function () { return [...(getSupportedExtensions.call(this) ?? []), 'KHR_parallel_shader_compile']; };
  P.getProgramParameter = function (p, name) { return name === 0x91B1 ? true : getProgramParameter.call(this, p, name); };
}

/** Counts of the programs linked up to `until` ms (pure). */
export function summarize(programs, until = Infinity) {
  const linked = programs.filter((p) => p.at <= until);
  const spots = {};
  for (const p of linked) if (p.spots !== null) spots[p.spots] = (spots[p.spots] ?? 0) + 1;
  return { links: linked.length, pairs: new Set(linked.map((p) => p.pair)).size, used: linked.filter((p) => p.usedAt !== null && p.usedAt <= until).length, spots };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!site || !out) { console.error('usage: shader-programs.mjs <site dir> <out.json> [query] [--no-drive] [--real]'); process.exit(2); }
  const server = await serveDir(site, PORT);
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const report = { query, emulatedParallelCompile: !flags.has('--real'), moments: [] };
  try {
    const page = await browser.newPage({ viewport: { width: 864, height: 540 } });
    page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
    await page.addInitScript(recordPrograms);
    if (!flags.has('--real')) await page.addInitScript(emulateParallelCompile);
    const search = new URLSearchParams(query); search.set('perf', '1'); // (window.__waterfront, for the drive)
    await page.goto(`http://127.0.0.1:${PORT}/?${search}`);
    const moment = async (label) => {
      const got = await page.evaluate(() => ({ now: Math.round(performance.now()), programs: window.__shaderPrograms, gate: window.__airPerf?.info?.().shaderGate ?? null, level: window.__airPerf?.info?.().level ?? null }));
      const row = { label, ms: got.now, ...summarize(got.programs), gate: got.gate && { on: got.gate.on, compiled: got.gate.compiled, later: got.gate.later, laterLeft: got.gate.laterLeft, timedOut: got.gate.timedOut } };
      report.moments.push(row); report.level = got.level; report.programs = got.programs;
      console.log(label.padEnd(16), `links ${row.links}  pairs ${row.pairs}  used ${row.used}  spots ${JSON.stringify(row.spots)}  gate ${JSON.stringify(row.gate)}`);
      return got.now;
    };
    await page.waitForFunction(() => document.body.classList.contains('city-ready'), null, { timeout: 900000 });
    const ready = await moment('city-ready');
    await page.waitForFunction(() => window.__airPerf?.info?.().ready?.cityReady, null, { timeout: 300000 }).catch(() => console.log('the city did not settle in 300 s'));
    await moment('settled');
    if (!flags.has('--no-drive')) {
      await page.waitForFunction(() => !document.getElementById('tour')?.disabled, null, { timeout: 60000 });
      await page.evaluate(() => document.getElementById('tour').click());
      await page.waitForFunction(() => Math.abs(window.__waterfront?.info().car?.speed ?? 0) > 0.5, null, { timeout: 240000 });
      await moment('first-movement');
      await page.waitForTimeout(60000);
      await moment('drive +60 s');
    }
    const early = report.programs.filter((p) => p.at <= ready);
    report.linkedByReady = { links: early.length, usedByReady: early.filter((p) => p.usedAt !== null && p.usedAt <= ready).length, usedLater: early.filter((p) => p.usedAt > ready).length, neverUsed: early.filter((p) => p.usedAt === null).length };
    console.log('linked by city-ready:', JSON.stringify(report.linkedByReady), ' level:', report.level);
  } finally { await browser.close(); server.close(); }
  writeFileSync(out, JSON.stringify(report));
}
