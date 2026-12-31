// GL calls a frame by name, in a Ride along (or race) with draws stubbed
import { chromium } from '@playwright/test';
const [view = 'ferry', quality = 'medium', secs = '15', port = '4191', extra = ''] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 480, height: 300 } });
await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype; window.__c = {}; window.__u = {}; window.__names = new WeakMap(); { const g = P.getUniformLocation; P.getUniformLocation = function (p, n) { const l = g.call(this, p, n); if (l) window.__names.set(l, n); return l; }; } window.__w = {}; window.__stub = false; window.__on = false; let last = null;
  const tag = () => { const s = new Error().stack.split('\n').slice(3, 9).map(l => l.match(/at (?:async )?([\w.$<>]+)/)?.[1] ?? '?').join('<'); return s; };
  for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k); if (typeof d.value !== 'function') continue; const o = d.value, draw = k.startsWith('draw') && k !== 'drawBuffers', sync = /^(get|check|is|read|finish|clientWait|fence)/.test(k);
    P[k] = function (...a) { if (window.__on) { window.__c[k] = (window.__c[k] ?? 0) + 1; if (sync) { const t = k + ' ' + tag(); window.__w[t] = (window.__w[t] ?? 0) + 1; } if (k.startsWith('uniform')) { const n = (window.__names.get(a[0]) ?? '?').replace(/\[\d+\]/g, '[]'); window.__u[n] = (window.__u[n] ?? 0) + 1; } } if (draw && window.__stub) return; return o.apply(this, a); }; }
  window.__frames = 0; const t = () => { window.__frames++; requestAnimationFrame(t); }; requestAnimationFrame(t); });
await page.goto(`http://127.0.0.1:${port}/?view=${view}&quality=${quality}&perf=1&readyHold=1&weather=clear&${extra}`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && !document.getElementById('tour')?.disabled, null, { timeout: 300000 });
await page.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return !r || r.cityReady; }, null, { timeout: 200000 }).catch(() => {});
await page.evaluate(() => document.getElementById('tour').click());
await page.waitForTimeout(10000); await page.evaluate(() => { window.__stub = true; }); await page.waitForTimeout(15000);
const f = await page.evaluate(() => { window.__on = true; return window.__frames; }); await page.waitForTimeout(secs * 1000);
const r = await page.evaluate(() => { window.__on = false; return [window.__frames, window.__c, window.__w, window.__u, window.__lights?.()]; }); const n = r[0] - f;
const sum = Object.values(r[1]).reduce((a, x) => a + x, 0);
console.log(view, quality, 'frames', n, 'calls/frame', (sum / n).toFixed(0));
for (const [k, v] of Object.entries(r[1]).sort((a, b) => b[1] - a[1]).slice(0, 32)) console.log((v / n).toFixed(1).padStart(8), k);
console.log('-- uniforms'); for (const [k, v] of Object.entries(r[3]).sort((a, b) => b[1] - a[1]).slice(0, 34)) console.log((v / n).toFixed(1).padStart(8), k);
console.log(JSON.stringify(await page.evaluate(() => { const out = {}; window.__fcFrameTest?.scene?.traverseVisible?.(o => { if (o.isLight) out[o.type + ' ' + (o.intensity > 0 ? 'on' : 'zero') + ' ' + (o.parent?.name || o.parent?.parent?.name || '')] = (out[o.type + ' ' + (o.intensity > 0 ? 'on' : 'zero') + ' ' + (o.parent?.name || o.parent?.parent?.name || '')] ?? 0) + 1; }); return [out, Object.keys(window.__fcFrameTest ?? {})]; })));
console.log('-- sync'); for (const [k, v] of Object.entries(r[2]).sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log((v / n).toFixed(2).padStart(8), k);
await b.close();
