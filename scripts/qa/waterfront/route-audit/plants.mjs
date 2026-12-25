// node scripts/qa/waterfront/route-audit/plants.mjs URL [--at=x,z;x,z] [--from=0] [--to=N] [--out=file.jsonl]
// Looks at everything planted in the running game, whoever plants it (the street trees, a park, a landmark), and fails when
// one stands inside a curb line, or when something green lies on a lane. URL: a served copy, e.g. http://127.0.0.1:5199/waterfront/
// Without --at it goes to places that together reach every street (one takes about 15 s with software drawing).
import fs from 'node:fs';
import { chromium } from '@playwright/test';
import { loadCity, streetsOf } from './city-lanes.mjs';
import { createRoadDepth } from '../../../../waterfront/street-fixes/road-depth.mjs';

const [url, ...rest] = process.argv.slice(2), opt = Object.fromEntries(rest.map((a) => a.replace(/^--/, '').split('=')));
if (!url) { console.log('usage: plants.mjs URL [--at=x,z;x,z] [--from=0] [--to=N] [--out=file.jsonl]'); process.exit(2); }
/** Metres: how far a place sees plants, how close the lanes are probed for lawns, and how deep in a street a trunk counts. */
const REACH = 450, LAWN = 90, INSIDE = 0.3;

/** Places, each on a street, that together have every street within REACH. */
function placesOver(streets) {
  let left = streets.flatMap((e) => e.points.slice(1).map(([x, z], i) => ({ x: (x + e.points[i][0]) / 2, z: (z + e.points[i][1]) / 2, h: Math.atan2(x - e.points[i][0], e.points[i][1] - z), name: e.name })));
  const out = [], near = (p, q) => Math.hypot(p.x - q.x, p.z - q.z) < REACH;
  while (left.length) { const p = left[0]; out.push(p); left = left.filter((q) => !near(p, q)); }
  // From each to the nearest one that is left: much of the city around it is loaded already.
  const path = [out.shift()];
  while (out.length) {
    const at = path.at(-1); let best = 0;
    out.forEach((q, i) => { if (Math.hypot(q.x - at.x, q.z - at.z) < Math.hypot(out[best].x - at.x, out[best].z - at.z)) best = i; });
    path.push(out.splice(best, 1)[0]);
  }
  return path;
}

/** In the page: the plants around the car as [name, x, z], and what a ray from above meets first on each probe. */
async function look({ reach, near, probes }) {
  const W = window.__waterfront, { scene } = window.__fcFrameTest, c = W.info().car, plants = [], solid = [], merged = new Map();
  const PLANT = /\b(tree|trees|bark|trunk|palm|broadleaf|cypress|pine|shrub|shrubs|hedge|eucalypt|conifer|grove|planter|bush|redwood|agave|succulent)|tree-card|foliage/i;
  const shown = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const nameOf = (o) => { const path = []; for (let p = o; p && p !== scene; p = p.parent) path.unshift((p.name || p.type).replace(/ \(.*\)/, '')); return path.join('/'); }; // (a group's list in brackets says nothing about one mesh)
  scene.updateMatrixWorld();
  const Matrix = scene.matrixWorld.constructor, m = new Matrix(), w = new Matrix();
  scene.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position || !shown(o)) return;
    const material = Array.isArray(o.material) ? o.material[0] : o.material, name = nameOf(o) + ' <' + (material?.name ?? '') + '>';
    if (!o.isInstancedMesh) {
      // (several plants baked into one shape: its corners, one for each half meter)
      if (PLANT.test(name) && !o.isBatchedMesh && !o.isSkinnedMesh) {
        const at = o.geometry.attributes.position, v = new scene.position.constructor();
        for (let i = 0; i < at.count; i++) {
          v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
          if (Math.hypot(v.x - c.x, v.z - c.z) > near) continue;
          const key = `${Math.round(v.x * 2)},${Math.round(v.z * 2)},${Math.round(v.y)}`;
          if (!merged.has(key)) merged.set(key, [name, v.x, v.z, v.y]);
        }
      }
      if (!o.isBatchedMesh && !o.geometry.attributes.roadDepth && o.name !== 'far' && material?.colorWrite !== false) solid.push(o);
      return;
    }
    if (!PLANT.test(name)) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m); w.multiplyMatrices(o.matrixWorld, m);
      const [x, y, z] = w.elements.slice(12, 15);
      if (Math.hypot(x - c.x, z - c.z) < reach && Math.abs(y - W.surfaceProbe([[x, z]])[0][0]) < 3) plants.push([name, x, z]);
    }
  });
  const three = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /deps\/three\.js/.test(n));
  const T = await import(/* @vite-ignore */ three), ray = new T.Raycaster(), down = new T.Vector3(0, -1, 0);
  ray.camera = new T.PerspectiveCamera(); ray.far = 2.6;
  const tops = probes.map(([x, z]) => { ray.set(new T.Vector3(x, W.surfaceProbe([[x, z]])[0][0] + 1.6, z), down); const hit = ray.intersectObjects(solid, false)[0]; return hit ? hit.object.name || hit.object.parent?.name || '?' : ''; });
  return { plants, tops, merged: [...merged.values()] };
}

const city = loadCity(), streets = streetsOf(city.roads), depth = createRoadDepth(city.roads);
const all = opt.at ? opt.at.split(';').map((p) => { const [x, z] = p.split(',').map(Number); return { x, z, h: 0, name: 'asked' }; }) : placesOver(streets);
const places = all.slice(Number(opt.from ?? 0), Number(opt.to ?? all.length));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--js-flags=--max-old-space-size=8192'] });
const page = await browser.newPage({ viewport: { width: 160, height: 90 } });
page.setDefaultTimeout(400000);
await page.goto(url + '?perf=1&view=ferry&readyHold=1&weather=clear&quality=high');
await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro');
await page.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return (!r || r.cityReady) && !document.getElementById('drive').disabled; });
await page.evaluate(() => document.getElementById('drive').click());
await page.waitForFunction(() => window.__waterfront.info().mode === 'driver');
// (only now: the start waits for its first drawn frames)
await page.evaluate(() => { const { scene, renderer } = window.__fcFrameTest, render = renderer.render.bind(renderer); window.__skip = true; renderer.shadowMap.enabled = false; renderer.render = (s, c) => (s === scene && window.__skip ? undefined : render(s, c)); });

let seen = 0; const faults = new Map();
for (const [n, p] of places.entries()) {
  await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.h, 0), p);
  for (let k = 0, calm = 0; k < 150 && calm < 4; k++) {
    calm = await page.evaluate(() => { for (let i = 0; i < 4; i++) window.__waterfront.tick(0.1); return window.__waterfront.info().cityLoad?.settled !== false; }) && k > 6 ? calm + 1 : 0;
    await page.waitForTimeout(60);
  }
  // (instances out of view have count 0 until a frame is drawn)
  await page.evaluate(async () => { window.__skip = false; for (let k = 0; k < 3; k++) { window.__waterfront.tick(0.02); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } window.__skip = true; });
  const probes = [];
  for (const e of streets) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], l = Math.hypot(bx - ax, bz - az), side = e.widthM / 2 - 1.2;
    for (let d = 4; d < l - 3; d += 8) for (const o of [-side, 0, side]) {
      const x = ax + (bx - ax) * d / l - (bz - az) / l * o, z = az + (bz - az) * d / l + (bx - ax) / l * o;
      if (Math.hypot(x - p.x, z - p.z) < LAWN) probes.push([x, z]);
    }
  }
  const { plants, tops, merged } = await page.evaluate(look, { reach: REACH, near: LAWN, probes }), rows = [];
  // A merged plant counts where it stands low over a lane: a crown above the traffic does not.
  const over = merged.filter(([, x, z]) => depth(x, z) > INSIDE), ground = await page.evaluate((q) => q.map((p) => window.__waterfront.surfaceProbe([p])[0][0]), over.map(([, x, z]) => [x, z]));
  over.forEach(([name, x, z, y], i) => { if (y > ground[i] + 0.2 && y < ground[i] + 1.8) rows.push({ kind: 'plant', name, x, z, in: depth(x, z) }); });
  for (const [name, x, z] of plants) { const d = depth(x, z); if (d > INSIDE) rows.push({ kind: 'plant', name, x, z, in: d }); }
  tops.forEach((name, i) => { if (/lawn|grass|turf|garden|meadow/i.test(name)) rows.push({ kind: 'lawn', name, x: probes[i][0], z: probes[i][1], in: depth(...probes[i]) }); });
  seen += plants.length;
  for (const r of rows) { r.x = +r.x.toFixed(1); r.z = +r.z.toFixed(1); r.in = +r.in.toFixed(1); const key = `${r.kind} ${Math.round(r.x)},${Math.round(r.z)}`; if (faults.has(key)) continue; faults.set(key, r); if (opt.out) fs.appendFileSync(opt.out, JSON.stringify(r) + '\n'); console.log(r.kind, r.x, r.z, `${r.in} m inside`, r.name); }
  console.log(`${n + 1}/${places.length} ${p.name}: ${plants.length} plants, ${probes.length} points on lanes`);
}
console.log(JSON.stringify({ places: places.length, plants: seen, faults: faults.size }));
await browser.close();
process.exit(faults.size ? 1 : 0);
