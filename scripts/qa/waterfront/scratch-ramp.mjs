// node shoot.mjs OUT views.json [--url=] : places the player's car per view, shoots the chase view
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [out, file, ...o] = process.argv.slice(2);
const opt = Object.fromEntries(o.map(a => a.replace(/^--/, '').split(/=(.*)/s).slice(0, 2)));
const views = JSON.parse(fs.readFileSync(file)).filter(v => !opt.only || opt.only.split(',').includes(v.id));
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
const p = await b.newPage({ viewport: { width: Number(opt.w ?? 1280), height: Number(opt.h ?? 720) } });
p.on("crash", () => { console.log("page crashed (memory)"); process.exit(3); });
p.setDefaultTimeout(1500000);
p.on('pageerror', e => console.log('ERR', e.message.slice(0, 300)));
p.on('console', m => { if (m.type() === 'error') console.log('con', m.text().slice(0, 300)); });
await p.addInitScript(() => { let s = 12345; Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); });
const t0 = Date.now(), T = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
await p.goto(`${opt.url ?? 'http://127.0.0.1:5199/waterfront/'}?perf=1&view=${opt.view ?? 'ferry'}&weather=clear&quality=${opt.q ?? 'high'}${opt.extra ? '&' + opt.extra : ''}`);
p.on("console", m => { if (m.text().includes("ReferenceError")) { console.log("STOP", m.text().slice(0, 300)); process.exit(4); } });
console.log('REVISION', await p.evaluate(() => document.querySelector('meta[name="fogcity-revision"]')?.content));
await p.waitForFunction(() => window.__waterfront?.info().mode === 'intro');
await p.evaluate(() => { const { scene, renderer } = window.__fcFrameTest, R = renderer.render.bind(renderer);
  window.__skip = true; renderer.render = (s, c) => { if (s === scene) window.__fcCamera = c; if (s === scene && window.__skip) return; return R(s, c); }; });
console.log('intro', T()); const beat = setInterval(() => p.evaluate(() => JSON.stringify(window.__airPerf?.info?.().ready ?? null).slice(0, 300)).then((r) => console.log(T(), r)).catch(() => {}), 60000); beat.unref();
await p.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return !r || r.cityReady || (r.near?.tiles && r.near?.street && r.near?.houses); }); // (the far landmarks may come later: the drive is far from them)
await p.waitForFunction(() => !document.getElementById('drive').disabled);
await p.evaluate(() => document.getElementById('drive').click());
await p.waitForFunction(() => window.__waterfront.info().mode === 'driver');
await p.evaluate(() => { window.__skip = true; });
console.log('driver', T());
if (!opt.hud) await p.addStyleTag({ content: 'body > :not(#world):not(:has(#world)) { visibility:hidden!important }' });
let wx = 'clear';
for (const v of views) {
  try {
    const w = v.weather ?? 'clear';
    if (w !== wx) { await p.evaluate(w => { const s = document.getElementById('weather'); s.value = w; s.dispatchEvent(new Event('change')); }, w); wx = w; }
    const at = await p.evaluate(v => {
      const W = window.__waterfront; let best = null;
      if (v.free) best = { x: v.x, z: v.z, h: v.h };
      else for (const e of W.roadEdges()) { if (v.street && !e.name?.toLowerCase().includes(v.street.toLowerCase())) continue;
        for (let i = 1; i < e.points.length; i++) { const [ax, az] = e.points[i - 1], q = e.points[i], bx = q[0], bz = q[1];
          const L = Math.hypot(bx - ax, bz - az); if (L < 1) continue; const t = Math.max(.1, Math.min(.9, ((v.x - ax) * (bx - ax) + (v.z - az) * (bz - az)) / L / L));
          const x = ax + t * (bx - ax), z = az + t * (bz - az), d = Math.hypot(x - v.x, z - v.z); if (best && best.d <= d) continue;
          let dx = (bx - ax) / L, dz = (bz - az) / L; if (dx * Math.sin(v.h) - dz * Math.cos(v.h) < 0) { dx = -dx; dz = -dz; }
          const off = Math.min(e.widthM * .2, 4); best = { d, x: x - dz * off, z: z + dx * off, h: Math.atan2(dx, -dz), name: e.name, w: e.widthM }; } }
      best.ok = W.placeCar(best.x, best.z, best.h, 0, v.feet); W.film(v.film ? { clock: true, ...v.film } : { clock: true }); return best; }, v);
    const t1 = Date.now(); let n = 0, calm = 0;
    while (Date.now() - t1 < Number(opt.wait ?? 60) * 1000 && calm < 6) { await p.evaluate(() => { window.__waterfront.tick(.1); window.__fcFrameTest.scene.updateMatrixWorld(); }); await p.waitForTimeout(450); n++;
      const s = await p.evaluate(() => { const i = window.__waterfront.info(); return i.cityLoad?.settled !== false; }); calm = s && n > 8 ? calm + 1 : 0; }
    await p.evaluate(async (n) => { window.__skip = false; for (let k = 0; k < n; k++) { window.__waterfront.tick(.02); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); } }, wx === "night" || wx === "dusk" ? Number(opt.frames ?? 10) : 3); // (the night lights look for their lamps every 15th frame)
    if (opt.probe) console.log(JSON.stringify(await p.evaluate(probe => new Function('return (' + probe + ')')()(), (await import('fs')).readFileSync(opt.probe, 'utf8'))));
    const shot = (await p.screenshot({ type: 'jpeg', quality: 80 })).toString('base64'); for (let k = 0; k * 4000 < shot.length; k++) console.log('PIC', v.id, k, shot.slice(k * 4000, k * 4000 + 4000));
    const i = await p.evaluate(() => { window.__skip = true; const i = window.__waterfront.info(); return [i.draws, i.triangles, i.weather]; });
    console.log(JSON.stringify(await p.evaluate(() => { const n = window.__nightLights?.info(); return n && { level: n.level, cells: n.cells, heads: n.headsShown, pools: n.poolsShown }; })));
    console.log(T(), v.id, at.name, at.ok, Math.round(at.x), Math.round(at.z), at.h.toFixed(2), ...i);
  } catch (e) { console.log(T(), v.id, 'FAIL', e.message.slice(0, 200)); }
}

async function sweep() { const { highwayLines } = await import('../../../waterfront/highway/index.mjs'); let n = 0; const seen = new Set();
  for (const { id, at } of highwayLines()) for (let i = 2; i < at.length - 2; i += 14) {
    await p.evaluate(([x, z, h, y]) => { window.__waterfront.placeCar(x, z, h, 0, y); }, [at[i][0], at[i][1], Math.atan2(at[i + 1][0] - at[i][0], at[i][1] - at[i + 1][1]), at[i][2] + .2]);
    for (let k = 0; k < 6; k++) { await p.evaluate(() => window.__waterfront.tick(.05)); await p.waitForTimeout(120); }
    const f = await p.evaluate(list => list.flatMap(q => window.__waterfront.objectsAt(q[0], q[1], q[2]).map(o => { const { x, z } = o, dx = x - q[0], dz = z - q[1], s = dx * q[5] + dz * q[6], side = dz * q[5] - dx * q[6]; return { s, side, x, z, y: o.y, id: o.id, kind: o.kind ?? o.type, r: o.radius ?? o.r, l: q[3], rr: q[4], n: q[7] }; }).filter(o => Math.abs(o.s) < 3 && o.side > -o.l && o.side < o.rr)),
      at.slice(Math.max(1, i - 7), Math.min(at.length - 1, i + 8)).map((q, k) => { const j = Math.max(1, i - 7) + k, a = at[j - 1], b = at[j + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [q[0], q[1], q[2], q[3], q[4], (b[0] - a[0]) / l, (b[1] - a[1]) / l, j]; }));
    n++; for (const o of f) { const key = Math.round(o.x) + ',' + Math.round(o.z); if (seen.has(key)) continue; seen.add(key); console.log('IN LANE', id, o.n, o.side.toFixed(1), key, JSON.stringify({ y: o.y, id: o.id, kind: o.kind, r: o.r })); }
  }
  console.log('SWEEP done', n, 'places', seen.size, 'things'); }
if (opt.drive) for (const [id, from, to] of JSON.parse(fs.readFileSync(opt.drive))) {
  const { highwayLines } = await import('../../../waterfront/highway/index.mjs');
  const at = highwayLines().find(l => l.id === id).at, a = at[from], c = at[from + 1];
  await p.evaluate(([x, z, h, y]) => { window.__waterfront.film({ clock: true }); window.__waterfront.placeCar(x, z, h, 8, y); }, [a[0], a[1], Math.atan2(c[0] - a[0], a[1] - c[1]), a[2] + .2]);
  const r = await p.evaluate(async ([at, from, to, max]) => {
    const W = window.__waterfront, key = (c, d) => window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c, key: c.slice(3).toLowerCase(), bubbles: true }));
    let slow = 0, i = from, off = 0, log = [], t = 0, last = null, worst = 0; const held = {}; const hold = (c, d) => { if (!!held[c] !== d) { held[c] = d; key(c, d); } };
    for (; t < 1500 && i < to; t++) {
      const s = W.info().car ?? W.info(); const { x, z, y, heading, speed } = s;
      while (i < to && Math.hypot(at[i][0] - x, at[i][1] - z) < 9 + Math.abs(speed) * .4) i++;
      const w = Math.atan2(at[i][0] - x, z - at[i][1]), o = Math.atan2(Math.sin(w - heading), Math.cos(w - heading));
      hold('KeyW', speed < max); hold('KeyA', o < -.03); hold('KeyD', o > .03);
      let near = 1e9, ny = 0, nq = 0; at.forEach((q, qi) => { const d = Math.hypot(q[0] - x, q[1] - z); if (d < near) { near = d; ny = q[2]; nq = qi; } }); const n1 = at[Math.min(at.length - 1, nq + 1)], n0 = at[Math.max(0, nq - 1)], nl = Math.hypot(n1[0] - n0[0], n1[1] - n0[1]), sd = ((z - at[nq][1]) * (n1[0] - n0[0]) - (x - at[nq][0]) * (n1[1] - n0[1])) / nl; slow = Math.abs(speed) < .5 ? slow + 1 : 0; if (slow > 60) break;
      off = Math.max(off, Math.abs(y - ny)); if (t % 8 === 0) log.push([nq, +sd.toFixed(1), +y.toFixed(1), +ny.toFixed(1), +speed.toFixed(1), +o.toFixed(2)]);
      W.tick(.05); await new Promise(r => requestAnimationFrame(r));
    }
    hold('KeyW', false); hold('KeyA', false); hold('KeyD', false);
    return { seconds: t * .05, reached: i, of: to, off, log };
  }, [at, from, to, 15]);
  console.log('DRIVE', id, JSON.stringify(r)); await p.evaluate(async () => { window.__skip = false; for (let k = 0; k < 4; k++) { window.__waterfront.tick(.02); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); } window.__skip = true; }); await p.screenshot({ path: `${out}/drive-${id}.png` });
}
if (opt.sweep) await sweep();
await b.close();
