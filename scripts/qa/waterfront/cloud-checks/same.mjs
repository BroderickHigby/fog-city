// same picture with and without the thrift, in frozen moments of a ride
import { chromium } from '@playwright/test'; import fs from 'node:fs';
const [view = 'ferry', quality = 'medium', weather = 'clear'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 640, height: 400 } }); page.on('pageerror', e => console.log('ERR', e.message));
await page.goto(`http://127.0.0.1:4191/?view=${view}&quality=${quality}&perf=1&readyHold=1&weather=${weather}`);
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro' && !document.getElementById('tour')?.disabled, null, { timeout: 300000 });
await page.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return !r || r.cityReady; }, null, { timeout: 200000 }).catch(() => {});
await page.evaluate(() => { const R = window.__fcFrameTest.renderer; const o = R.render; window.__cam = null; R.render = function (s, c) { if (s === window.__fcFrameTest.scene && c.isPerspectiveCamera && c.far > 5000) window.__cam = c; return o.apply(this, arguments); }; document.getElementById('tour').click(); });
for (let i = 0; i < 2; i++) {
  await page.waitForTimeout(22000);
  const r = await page.evaluate(() => { const { renderer: R, scene } = window.__fcFrameTest, cam = window.__cam, gl = R.getContext(), c = R.domElement, w = c.width, h = c.height;
    const shot = () => { R.setRenderTarget(null); R.shadowMap.needsUpdate = false; R.render(scene, cam); const p = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
    const url = () => c.toDataURL('image/png');
    shot(); shot(); const on = shot(), pic = url(), again = shot();
    const undo = []; for (const p of R.info.programs) { const l = p.getUniforms().map.spotLights; if (l) for (const x of Object.values(l.map)) if (Object.hasOwn(x, 'setValue')) { const s = x.setValue; delete x.setValue; undo.push(() => { x.setValue = s; }); } }
    const sort = window.__fcSort; R.setOpaqueSort(null); const off = shot(), pic2 = url(); undo.forEach(f => f());
    const diff = (a, b) => { let n = 0, m = 0; for (let k = 0; k < a.length; k += 4) { const d = Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2])); if (d > 1) n++; m = Math.max(m, d); } return [n, m]; };
    const out = { noise: diff(on, again), changed: diff(on, off), undone: undo.length, pic, pic2 }; return out; });
  fs.writeFileSync(`/tmp/w/same-${view}-${i}a.png`, Buffer.from(r.pic.split(',')[1], 'base64')); fs.writeFileSync(`/tmp/w/same-${view}-${i}b.png`, Buffer.from(r.pic2.split(',')[1], 'base64')); delete r.pic; delete r.pic2;
  console.log(view, i, JSON.stringify(r));
  await page.reload ? 0 : 0;
  await page.evaluate(() => { const R = window.__fcFrameTest.renderer; /* sort back on */ R.setOpaqueSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || (a.material.id === b.material.id ? 0 : (a.material.__fcProgram ?? 0) - (b.material.__fcProgram ?? 0) || a.material.id - b.material.id) || a.materialVariant - b.materialVariant || a.z - b.z || a.id - b.id); });
}
await b.close();
