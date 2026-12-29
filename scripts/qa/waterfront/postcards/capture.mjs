// Postcard capture: headless and muted, with the postcard hold (page-hold.js). Views with the same
// weather share a page load: the page opens at the first view's camera, and the game's
// window.__waterfront.reviewPose() moves the review camera to each next view (at most `perPage` views
// in a page, in the order of postcards.json). Each view is shot once the city has settled there.
// Writes <out>/<id>.png and <out>/capture.json ({ viewport, browser, url, views: { id: { triangles, draws, ... } } }).
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VIEWPORT = Object.freeze({ width: 1120, height: 660 });
/**
 * Moving things the hold cannot freeze to the same state on every load, hidden in every view.
 * Strings match an object name prefix; "/.../" is a regular expression. Empty: the hold freezes all of them.
 */
export const MOVERS = Object.freeze([]);

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The page URL of a view: its weather, its camera (the game's ?perf review camera) and the postcard hold. */
export function viewUrl(origin, view, hold = true) {
  const url = new URL(origin);
  url.search = new URLSearchParams({ weather: view.weather, perf: '1', ...(hold ? { postcard: '1' } : {}), buildingId: 'survey',
    reviewCamera: view.pose.join(','), view: view.start ?? 'ferry', ...(view.sight ? { sight: view.sight } : {}), ...(view.cab ? { cab: view.cab } : {}), ...(view.params ?? {}) });
  return url.href;
}

/**
 * Pages: views that load the same game URL apart from the camera (weather, start, cab, extra
 * parameters) go in one page, in file order, at most `perPage` to a page.
 */
export function pagesOf(views, perPage = 8) {
  const groups = new Map();
  for (const v of views) {
    const key = JSON.stringify([v.weather, v.start ?? 'ferry', v.sight ?? null, v.cab ?? null, v.params ?? null]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }
  const pages = [];
  for (const list of groups.values()) {
    const n = Math.ceil(list.length / Math.max(1, perPage)), size = Math.ceil(list.length / n);
    for (let i = 0; i < list.length; i += size) pages.push(list.slice(i, i + size));
  }
  return pages;
}

/** Wait until the city is settled: streamed tiles and far cells in, no request in flight, and the
 * triangle and draw counts unchanged over `stable` checks in a row with frames drawn between them. */
export async function settle(page, pending, { timeout = 60000, stable = 3, every = 250 } = {}) {
  const start = Date.now();
  let last = null, same = 0, info = null, frame = -1;
  while (Date.now() - start < timeout) {
    await page.waitForTimeout(every);
    info = await page.evaluate(() => {
      const i = window.__waterfront?.info();
      // (and nothing still arriving for the picture: textures waiting for their upload or their full size, shader programs)
      let busy = null; try { busy = window.__airPerf?.info().busy ?? null; } catch { busy = null; }
      return i && { mode: i.mode, settled: i.cityLoad?.settled && !busy, triangles: i.triangles, draws: i.draws, frames: window.__postcard?.frames ?? null };
    });
    if (!info || info.mode !== 'intro') { same = 0; continue; }
    if (info.frames !== null && info.frames < frame + 5) continue;
    frame = info.frames ?? frame;
    const key = info.settled && pending.size === 0 ? info.triangles + ':' + info.draws : null;
    same = key && key === last ? same + 1 : 0;
    last = key;
    if (same >= stable) return { ...info, settleMs: Date.now() - start, timedOut: false };
  }
  return { ...info, settleMs: Date.now() - start, timedOut: true };
}

/** Shoot the views of one page; returns { id: record }. */
async function shootPage(context, origin, views, out, { hold, movers, log }) {
  const page = await context.newPage();
  const errors = [], pending = new Set(), records = {};
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /shader|webgl|context lost/i.test(m.text())) errors.push(m.text()); });
  page.on('request', (r) => pending.add(r));
  page.on('requestfinished', (r) => pending.delete(r));
  page.on('requestfailed', (r) => { pending.delete(r); errors.push('request failed ' + r.url()); });
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(new URL(origin).origin)) errors.push(r.status() + ' ' + r.url()); });
  let t0 = Date.now(), current = null;
  try {
    await page.goto(viewUrl(origin, views[0], hold), { timeout: 60000 });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 60000 });
    await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important }' });
    const introMs = Date.now() - t0;
    for (const [k, view] of views.entries()) {
      current = view;
      if (k > 0) {
        t0 = Date.now();
        const moved = await page.evaluate((pose) => { window.__postcard.release(); return window.__postcard.move(pose); }, view.pose);
        if (!moved) throw Error('the game has no window.__waterfront.reviewPose(): capture with --per-page 1');
      }
      errors.length = 0;
      let loaded = await settle(page, pending);
      // (2026-12-04) The culling lists meshes every 120 frames, so a mesh that came in last (a far landmark placed
      // after the start) is first drawn by cull() below, and its textures then arrive while the clock stands still:
      // they would never upload (texture-gate.js releases a map nobody asked for once it is 3 s old). So the
      // meshes are listed now and the city settles once more before the hold.
      if (hold) {
        await page.evaluate(() => window.__postcard.cull());
        const again = await settle(page, pending);
        loaded = { ...again, settleMs: loaded.settleMs + again.settleMs, timedOut: loaded.timedOut || again.timedOut };
      }
      // The wet-road mirror (dusk and fog) eases its plane and fade over frames and lists the road
      // surfaces every 90 frames: on a wet road, 200 more frames before the hold let it come to rest.
      const wet = hold ? await page.evaluate(() => window.__waterfront.info().pavement?.wet ?? 0) : 0;
      if (wet > 0) await page.evaluate(() => window.__postcard.wait(200));
      let held = null, hidden = null, shown = null, culled = null, steady = null;
      if (hold) {
        held = await page.evaluate(() => window.__postcard.hold());
        hidden = await page.evaluate((p) => window.__postcard.hide(p), [...movers, ...(view.hide ?? [])]);
        if (view.show?.length) shown = await page.evaluate((n) => window.__postcard.show(n), view.show);
        // The culling lists meshes every 120 frames: list them now, then wait for 20 frames with the same counts.
        culled = await page.evaluate(() => window.__postcard.cull());
        steady = await page.evaluate(() => window.__postcard.steady(20, 900));
        // Game time stands at 0 s: a mirror that renders again only after 0.14 s of game time (the
        // lagoon and harbor reflections) still shows its first frame. Two steps of 0.2 s redraw it.
        steady = await page.evaluate(async () => { for (const s of [0.2, 0.2]) { window.__waterfront.tick(s); await window.__postcard.wait(3); } return window.__postcard.steady(10, 600); });
      } else await page.waitForTimeout(400);
      const info = await page.evaluate(() => { const i = window.__waterfront.info(), p = i.pavement; return { camera: i.camera, weather: i.weather, draws: i.draws, triangles: i.triangles, settled: i.cityLoad?.settled, landmarksMissing: i.cityLoad?.landmarksMissing ?? [], texSmall: globalThis.__fcTexSmall?.().filter((t) => t.d < 900), texGate: (() => { try { const g = window.__airPerf.info().textureGate; return g && { shrunk: g.shrunk, grown: g.grown, waiting: g.waiting, stale: g.stale }; } catch { return null; } })(), wetRoad: p && { state: p.state, step: p.step, weight: p.weight, gate: p.gate, plane: p.plane, frames: p.frames, frameP75: p.frameP75 } }; });
      // Two screenshots in a row must match: a frame caught while the canvas is being presented can mix two frames.
      let png = await page.screenshot(), shots = 1;
      for (; shots < 5; shots++) {
        await page.evaluate(() => window.__postcard?.wait(2));
        const again = await page.screenshot();
        if (again.equals(png)) break;
        png = again;
      }
      const file = path.join(out, view.id + '.png');
      await writeFile(file + '.tmp', png);
      await rename(file + '.tmp', file);
      const off = Math.hypot(...info.camera.map((n, i) => n - view.pose[i]));
      const own = [...errors];
      if (info.weather !== view.weather) own.push('weather is ' + info.weather);
      if (off > 0.15) own.push('camera is ' + off.toFixed(2) + ' m from the pose');
      records[view.id] = { ...info, requestedPose: view.pose, page: views[0].id, inPage: k, introMs: k ? undefined : introMs, settleMs: loaded.settleMs,
        unsettled: loaded.timedOut || (steady && !steady.steady) || undefined, ms: Date.now() - t0, held, hidden, shown, culled, steadyFrames: steady?.frames, shots: shots + 1, errors: own, pngSha256: digest(png) };
      log(view.id, records[view.id]);
    }
  } catch (error) {
    const message = String(error.message ?? error).slice(0, 600);
    for (const view of views.slice(current ? views.indexOf(current) : 0)) if (!records[view.id]) { records[view.id] = { error: message, errors: [...errors], page: views[0].id }; log(view.id, records[view.id]); }
  } finally { await page.close().catch(() => {}); }
  return records;
}

/**
 * capture({ url, out, views, only, jobs, perPage, hold }): shoots every view; returns the manifest.
 * The browser is the system Chrome (the game's capture.mjs uses it too), headless, muted, one browser
 * context (its HTTP cache) for every page, `jobs` pages at once.
 */
export async function capture({ url, out, views: viewsFile = path.join(HERE, '..', 'postcards.json'), only = null, jobs = 2, perPage = 8, hold = true, movers = MOVERS, root = process.cwd(), log = console.log }) {
  const recipe = await readFile(viewsFile, 'utf8');
  let views = JSON.parse(recipe);
  if (only) views = views.filter((v) => only.includes(v.id));
  await mkdir(out, { recursive: true });
  const { chromium } = createRequire(path.join(root, 'package.json'))('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
  const manifest = { viewport: VIEWPORT, browser: browser.version(), url, hold, perPage, movers: [...movers], recipe: digest(recipe), viewsFile, capturedAt: new Date().toISOString(), views: {} };
  const t0 = Date.now();
  const line = (id, r) => log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s  ${id.padEnd(26)} ${r.error ? 'FAILED ' + r.error.split('\n')[0] : `${(r.triangles ?? 0).toLocaleString('en-US').padStart(10)} tris ${String(r.draws).padStart(4)} draws ${(r.ms / 1000).toFixed(1).padStart(5)} s${r.unsettled ? ' (not settled)' : ''}${r.errors?.length ? ' ' + r.errors.length + ' errors' : ''}`}`);
  // Each page starts with empty local and session storage, then the postcard hold.
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  await context.addInitScript(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} });
  await context.addInitScript({ path: path.join(HERE, 'page-hold.js') });
  try {
    // Largest pages first, so the workers finish together.
    const queue = pagesOf(views, hold ? perPage : 1).sort((a, b) => b.length - a.length);
    const worker = async () => {
      while (queue.length) {
        const pageViews = queue.shift();
        let records = await shootPage(context, url, pageViews, out, { hold, movers, log: line });
        // (one more try for views that failed, each in a fresh page: a dev server that re-bundles a
        // dependency reloads the page once)
        for (const v of pageViews) {
          if (!records[v.id]?.error) continue;
          const again = await shootPage(context, url, [v], out, { hold, movers, log: line });
          records = { ...records, [v.id]: { ...again[v.id], firstTry: records[v.id].error.slice(0, 200) } };
        }
        Object.assign(manifest.views, records);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
  } finally { await browser.close(); }
  manifest.order = views.map((v) => v.id);
  manifest.viewDefs = views;
  manifest.seconds = +((Date.now() - t0) / 1000).toFixed(1);
  await writeFile(path.join(out, 'capture.json'), JSON.stringify(manifest, null, 1));
  return manifest;
}
