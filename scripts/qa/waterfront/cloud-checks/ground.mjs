import { chromium } from '@playwright/test';
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 640, height: 400 } }); const bad = []; page.on('pageerror', e => bad.push(e.stack.slice(0, 400))); page.on('console', m => ['error', 'warning'].includes(m.type()) && bad.push(m.text().slice(0, 300)));
await page.addInitScript(() => { const P = WebGL2RenderingContext.prototype, at = new WeakMap(), ge = P.getExtension, gp = P.getProgramParameter, lp = P.linkProgram;
  P.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 0x91B1 } : ge.call(this, n); };
  P.getProgramParameter = function (p, k) { return k === 0x91B1 ? performance.now() - (at.get(p) ?? 0) > 120 : gp.call(this, p, k); };
  P.linkProgram = function (p) { at.set(p, performance.now()); return lp.call(this, p); }; });
await page.goto('http://127.0.0.1:4191/?view=ferry&perf=1&weather=clear&quality=' + (process.argv[3] ?? 'medium') + '&opening=0' + (process.argv[2] ?? ''));
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 300000 });
await page.waitForTimeout(8000); await page.evaluate(() => (document.getElementById('drive') ?? document.getElementById('tour')).click());
await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { timeout: 250000 });
await page.evaluate(() => window.__waterfront.placeCar);

const hits = async (tag) => { return; console.log(tag, await page.evaluate(() => { const { scene, camera, T } = window.__dbg; const r = new T.Raycaster(); const out = [];
  for (const y of [-.95, -.7, -.45, -.3]) { r.setFromCamera(new T.Vector2(.1, y), camera); const list = [];
    scene.traverseVisible((o) => { if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || !o.geometry?.attributes?.position) return; const h = []; try { o.raycast(r, h); } catch {} if (h.length) list.push([+h[0].distance.toFixed(1), (o.parent?.name || '') + '/' + (o.name || o.material?.name || o.material?.type), +h[0].point.y.toFixed(2), o.material?.transparent ? 't' : '']); });
    out.push(y + ': ' + list.sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x.join(' ')).join(' | ')); } return '\n' + out.join('\n'); })); };
const st = () => page.evaluate(() => { const i = window.__waterfront.info(); return JSON.stringify({ mode: i.mode,  eye: i.camera, air: (({ready,shaderGate:g})=>({near:ready?.near,tiles:ready?.tiles,q:g?.skipped,pace:g?.pace,sh:g?.shadows}))(window.__airPerf.info()), w: i.walking && { x: i.walking.x?.toFixed(1), z: i.walking.z?.toFixed(1), s: i.walking.speed }, car: [i.car.x | 0, i.car.z | 0, +i.car.speed.toFixed(1)] }); });
await page.keyboard.down('ArrowUp'); await page.waitForTimeout(25000); await page.keyboard.down('n'); await page.waitForTimeout(9000); await page.screenshot({ path: '/tmp/w/boost.png', timeout: 200000 }); await page.keyboard.up('n'); await page.keyboard.up('ArrowUp'); console.log(await st());
await page.keyboard.press('f', { delay: 1500 }); await page.waitForTimeout(6000); console.log(await st()); await page.screenshot({ path: '/tmp/w/foot1.png', timeout: 200000 });

import { execFileSync } from 'node:child_process';
const dump = () => page.evaluate(() => { const { scene, camera, T } = window.__dbg; const r = new T.Raycaster(); r.layers.enableAll(); const out = [];
  const o0 = camera.getWorldPosition(new T.Vector3()); 
  for (const d of [3, 8, 20]) { const f = camera.getWorldDirection(new T.Vector3()); f.y = 0; f.normalize(); r.set(o0.clone().addScaledVector(f, d).add(new T.Vector3(0, 5, 0)), new T.Vector3(0, -1, 0)); const L = [];
    scene.traverse((o) => { if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || !o.geometry?.attributes?.position) return; const h = []; const m = o.material; try { o.raycast(r, h); } catch {} if (!h.length) return; let v = true, chain = []; for (let p = o; p; p = p.parent) { v &&= p.visible; chain.push((p.name || p.type) + (p.visible ? '' : '(HIDDEN)')); } const mm = Array.isArray(m) ? m[0] : m;
      L.push({ y: +h[0].point.y.toFixed(2), v, layers: o.layers.mask, chain: chain.slice(0, 5).join('<'), mat: mm.name || mm.type, matVis: mm.visible, op: mm.opacity, cw: mm.colorWrite, range: [o.geometry.drawRange.start, o.geometry.drawRange.count], map: mm.map ? [mm.map.image?.width, mm.map.version] : null }); });
    out.push(d + ':\n' + L.sort((a, b) => b.y - a.y).slice(0, 9).map((x) => '   ' + JSON.stringify(x)).join('\n')); }
  return out.join('\n'); });
for (let n = 0; n < 60; n++) { await page.waitForTimeout(1200); const f = '/tmp/w/g/' + n + '.png'; await page.screenshot({ path: f, timeout: 200000 });
  const px = execFileSync('python3', ['-c', "import sys;from PIL import Image;m=Image.open(sys.argv[1]).convert('RGB');print(*[sum(m.getpixel(p))//3 for p in [(200,380),(420,390),(560,390)]])", f]).toString().trim(); console.log(n, px);
  if (px.split(' ').filter((v) => +v > 185).length >= 2 || n === 1) { console.log(px, await dump()); if (n > 1 && globalThis.seen++ > 1) break; globalThis.seen ??= 1; } if (n === 12) await page.keyboard.down('w'); if (n === 30) await page.keyboard.up('w'); }
await b.close();
