#!/usr/bin/env node
// Foot slide and frozen poses (#834, "people walk like roller skaters"): record the feet of every detailed crowd body
// near the cab, frame by frame, and measure
//  - slide: the planted foot's least speed over the street in each 1.2 s the body walks (a real step: near 0), and
//  - frozen: a body that keeps moving over the street while its pose does not change (feet fixed to the hips).
//   node scripts/qa/waterfront/foot-slide.mjs <game origin> [seconds=40] [cpu slow-down=1] [place=wharf]
// cpu slow-down 4 to 6 gives the 10 to 20 fps of a busy Mac at speed. Uses the installed Google Chrome.
import { chromium } from '@playwright/test';
const [origin, secs = '40', cpu = '1', view = 'wharf'] = process.argv.slice(2);
// FRAMES=<file>: measure frames recorded before (DUMP=<file>) instead of opening the game.
const frames = process.env.FRAMES ? JSON.parse((await import('node:fs')).readFileSync(process.env.FRAMES, 'utf8')) : await record();
async function record() {
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('ERR', e.message));
await page.addInitScript(() => { let s = 20261230; Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); });
await page.goto(`${origin}/waterfront/?view=${view}&weather=clear&perf=1`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 180000 });
await page.locator('#drive').click({ timeout: 180000 });
await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 180000 });
await page.waitForFunction(() => window.__waterfront.info().cityLoad?.settled, null, { timeout: 150000, polling: 2000 });
if (+cpu > 1) { const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: +cpu }); }
await page.waitForTimeout(3000);
const frames = await page.evaluate((ms) => new Promise((done) => {
  const out = [], end = performance.now() + ms;
  const tick = () => { out.push(window.__waterfront.bodyFeet()); if (performance.now() < end) requestAnimationFrame(tick); else done(out); };
  requestAnimationFrame(tick);
}), +secs * 1000);
await browser.close();
if (process.env.DUMP) (await import('node:fs')).writeFileSync(process.env.DUMP, JSON.stringify(frames));

return frames;
}
// ---- per body: in each 1.2 s it moves over 0.2 m/s, the least speed of each foot over the ground. A real step stops
// the planted foot (about 0); a foot that never stops while the body goes on is skating. The slower foot of the two is
// the planted one; the larger of the two least speeds is reported, so one foot that never stops counts.
const tracks = new Map();
for (const f of frames) for (const b of f.bodies) (tracks.get(b.uuid) ?? tracks.set(b.uuid, []).get(b.uuid)).push({ t: f.t, ...b });
const windows = [], frozen = [];
let movingWindows = 0;
for (const tr of tracks.values()) {
  for (let i = 0; i + 3 < tr.length;) {
    let j = i; while (j < tr.length - 1 && tr[j].t - tr[i].t < 1.2) j++;
    if (tr[j].t - tr[i].t < 1) { i = j + 1; continue; }
    const body = Math.hypot(tr[j].x - tr[i].x, tr[j].z - tr[i].z) / (tr[j].t - tr[i].t);
    if (body > .2) {
      movingWindows++;
      const least = [0, 1].map((s) => { let lo = Infinity; for (let k = i + 1; k <= j; k++) { const a = tr[k - 1], b = tr[k], dt = b.t - a.t; if (dt <= 0 || dt > .6) continue; lo = Math.min(lo, Math.hypot(b.feet[s][0] - a.feet[s][0], b.feet[s][2] - a.feet[s][2]) / dt); } return lo; });
      // Frozen: the body goes on while each foot, seen from the body, stays within 5 mm.
      const rel = (k, s) => [tr[k].feet[s][0] - tr[k].x, tr[k].feet[s][2] - tr[k].z];
      const still = [0, 1].every((s) => { let most = 0; for (let k = i + 1; k <= j; k++) { const a = rel(i, s), b = rel(k, s); most = Math.max(most, Math.hypot(a[0] - b[0], a[1] - b[1])); } return most < .005; });
      if (still) frozen.push({ t: tr[i].t, body, motion: tr[i].motion, activity: tr[i].activity });
      windows.push({ slide: Math.max(...least), body, kind: tr[i].activity ?? tr[i].motion });
    }
    i = j;
  }
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(3) : null; };
const dts = frames.slice(1).map((f, i) => f.t - frames[i].t), fps = +(1 / q(dts, .5)).toFixed(1);
const byKind = {}; for (const o of windows) (byKind[o.kind] ??= []).push(o);
console.log(JSON.stringify({
  fps, p95FrameMs: Math.round(q(dts, .95) * 1000), bodies: tracks.size, movingWindows,
  plantedFootCmS: { median: Math.round(q(windows.map((o) => o.slide), .5) * 100), p90: Math.round(q(windows.map((o) => o.slide), .9) * 100) },
  skatingWindows: windows.filter((o) => o.slide > .3 && o.slide > .4 * o.body).length,
  byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, { n: v.length, bodyMS: q(v.map((o) => o.body), .5), footCmS: Math.round(q(v.map((o) => o.slide), .5) * 100), footP90CmS: Math.round(q(v.map((o) => o.slide), .9) * 100) }])),
  frozenWindows: frozen.length, frozenSample: frozen.slice(0, 5),
}));
