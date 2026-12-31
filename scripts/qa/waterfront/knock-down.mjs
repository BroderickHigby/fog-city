#!/usr/bin/env node
// Knock-down eval (#835): send the cab into people at a few streets, flat and steep, and measure each fallen body's
// lowest skin point (joint minus body thickness) against the drawn ground under it, the whole fall.
//   node scripts/qa/waterfront/knock-down.mjs <game origin, e.g. http://127.0.0.1:5173> [label]
// Pass (the summary's over is 0): no knocked-over person more than 5 cm into plain ground or asphalt, or more than 8 cm
// under a painted overlay (bike lanes, lane paint, road wear, rail bands): those are drawn about 12 cm over the asphalt,
// and a body lifted to them would float over the plain street beside them (#835).
//   RESIDENTS=1 aims at the neighborhood residents near each spot (else the closest pedestrians, the waterfront crowd
//   only, so a hill street away from it is not really tested, #894). PATH_PREFIX=/ for fogcity.fun. SPEED, BACK: the
//   cab's speed (m/s) and run-up (m). Each line gives start (where the fall began) and framesUnder (looks, 6 ticks apart,
//   with the lowest joint over the limit) by phase.
// Needs the ?perf=1 hooks placeCar, fallen, surfaceProbe and drawnHeight; uses the installed Google Chrome.
import { chromium } from '@playwright/test';
const [origin, label = ''] = process.argv.slice(2);
const spots = (process.env.SPOTS ? JSON.parse(process.env.SPOTS) : [['Hyde (steep)', -2282, -760], ['Taylor (steep)', -1881, -960], ['Union (steep)', -2100, -560], ['Jefferson (flat)', -1290, -1360], ['Ferry Building (flat)', 60, 120]]);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
page.on('pageerror', e => console.log('ERR', e.message));
await page.addInitScript(() => { let s = 20261230; Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); });
await page.goto(`${origin}${process.env.PATH_PREFIX ?? '/waterfront/'}?weather=clear&perf=1`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 180000 });
await page.locator('#drive').click({ timeout: 180000 }); await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 180000 });
const all = [];
for (const [name, x, z] of spots) {
  await page.evaluate(([x, z]) => { const W = window.__waterfront; for (const h of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) if (W.placeCar(x, z, h, 0)) return; }, [x, z]);
  await page.waitForTimeout(20000);
  const r = await page.evaluate(async ({ residents, speed, back }) => {
    const OVERLAY = /paint|marking|lane|wear|rail|band|crosswalk|stripe/i;
    const THICK = [0.1, 0.12, 0.13, 0.13, 0.13, 0.13, 0.06, 0.06, 0.06, 0.06, 0.08, 0.09, 0.08, 0.09];
    const W = window.__waterfront, out = []; W.advance(60);
    const home = W.info().car;
    // (RESIDENTS=1: the neighborhood residents near the car, from peopleApart(); else the closest pedestrians, which
    // are the waterfront crowd only, so on a hill street away from it they are not the people on that street)
    const near = (id) => residents ? (W.peopleApart(home.x, home.z, 60, .4, true).places ?? []).filter(p => p[4] === 'resident').map(p => ({ id: p[0], x: p[1], z: p[2], role: 'neighborhood resident', distance: Math.hypot(p[1] - home.x, p[2] - home.z) })).filter(p => id === undefined || p.id === id)
      : (W.info().pedestrians?.closest ?? []).filter(p => (id === undefined ? p.distance < 40 && p.role !== 'dog walker' : p.id === id));
    const targets = near().slice(0, 6);
    for (const t of targets) {
      const now = near(t.id)[0] ?? t;
      let placed = false;
      for (const a of [0, .6, -.6, 1.2, -1.2, Math.PI]) {
        const bx = home.x - now.x, bz = home.z - now.z, b = Math.atan2(bx, -bz) + a, sx = now.x + Math.sin(b) * back, sz = now.z - Math.cos(b) * back;
        const h = Math.atan2(now.x - sx, -(now.z - sz));
        if (W.placeCar(sx, sz, h, speed)) { placed = true; break; }
      }
      if (!placed) continue;
      let low = Infinity, worst = Infinity, at = null, fell = false, frames = 0, start = null, belowN = 0; const phases = {};
      for (let k = 0; k < 75; k++) {
        W.advance(6);
        const f = W.fallen().find(o => o.id === t.id); if (!f) continue; fell = true; frames++; if (!start) start = [+f.points[0][0].toFixed(1), +f.points[0][2].toFixed(1)]; const worstBefore = worst;
        const order = f.points.map((p, i) => [p[1] - THICK[i] - W.surfaceProbe([[p[0], p[2]]])[0][0], i]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(o => o[1]);
        const tops = W.drawnHeight(order.map(i => [f.points[i][0], f.points[i][2]]));
        order.forEach((i, n) => { const p = f.points[i]; const hits = tops[n].filter(h => !/car|street-life|sky|far|lamp|wheel|body_|bucket|tumble|person|human|crowd|walk/i.test(h[1])); if (!hits.length) return; const top = Math.max(...hits.map(h => h[0])), under = hits.find(h => h[0] === top)[1], overlay = OVERLAY.test(under), gap = p[1] - THICK[i] - top, score = gap + (overlay ? .03 : 0); if (gap < (overlay ? -.08 : -.05) && n === 0) { belowN++; phases[f.phase] = (phases[f.phase] ?? 0) + 1; } if (score < worst) { worst = score; low = gap; at = { phase: f.phase, joint: i, under, overlay, point: p.map(v => +v.toFixed(2)), hits: hits.map(h => [+(h[0] - top).toFixed(3), h[1]]).slice(0, 4) }; } });
      }
      // (start: where the fall began, x and z; framesUnder: looks, 6 ticks apart, with the lowest joint under the limit, by phase)
      out.push({ id: t.id, role: t.role, start, framesUnder: belowN, phasesUnder: phases, fell, frames, lowestSkin: Number.isFinite(low) ? +low.toFixed(3) : null, at });
      W.placeCar(home.x, home.z, home.heading, 0); W.advance(30);
    }
    return out;
  }, { residents: process.env.RESIDENTS === '1', speed: Number(process.env.SPEED ?? 11), back: Number(process.env.BACK ?? 8) });
  for (const o of r) console.log(JSON.stringify({ label, name, ...o }));
  all.push(...r.map(o => ({ name, ...o })));
}
const fell = all.filter(o => o.fell && o.lowestSkin !== null);
console.log(JSON.stringify({ label, knocked: fell.length, over: fell.filter(o => o.lowestSkin < (o.at?.overlay ? -.08 : -.05)).length, worst: Math.min(...fell.map(o => o.lowestSkin)) }));
await browser.close();
