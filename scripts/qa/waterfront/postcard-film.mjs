// Postcard film: short moving shots of the postcard views (postcards.json), for reels and trailers.
// Each view loads in its own page at its own weather and time, with the postcard hold (page-hold.js: seeded
// random, frame clock, game time held by the game's film clock) and the look level of --quality (default
// cinema: bloom, sun shafts, depth of field, motion blur and the film grade). Once the city has settled, the
// camera moves slowly (a push-in, or a slow orbit for air views) and every frame is shot: game time steps
// 1/fps a frame, so water, trees, traffic and people move as in real play.
//
//   node scripts/qa/waterfront/postcard-film.mjs --url http://127.0.0.1:<port>/waterfront/ --out <dir>
//        [--fov-scale 1.6 (a portrait --size 1080x1920 wants a wider vertical field)]
//        [--only id,id] [--frames 48] [--fps 30] [--size 1920x1080] [--quality cinema] [--plan <file>]
//
// Writes <out>/<id>/0000.jpg ... and <out>/film.json. Each view's frames encode with
//   ffmpeg -framerate 30 -i <out>/<id>/%04d.jpg -c:v libx264 -crf 14 -pix_fmt yuv420p <id>.mp4
// The plan file (default postcard-film.json beside this script) lists the views to film, in order, with an
// optional move per view: { "id": "...", "move": "push|pull|orbit-left|orbit-right|rise|slide-left|slide-right", "amount": 0.05 }.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { viewUrl } from './postcards/capture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The camera pose at s in [0, 1] for a view's move. pose = [ex, ey, ez, tx, ty, tz, fov]. */
export function poseAt(pose, move = 'push', amount = null, s = 0) {
  const [ex, ey, ez, tx, ty, tz, fov] = pose;
  const dx = tx - ex, dy = ty - ey, dz = tz - ez;
  const dist = Math.hypot(dx, dy, dz) || 1;
  const flat = Math.hypot(dx, dz) || 1;
  const k = s - 0.5; // centred, so the plan's pose is the middle frame
  const side = [-dz / flat, 0, dx / flat]; // right of the view direction, level (looking north (-z): east, +x)
  const out = (e) => [e[0], e[1], e[2], tx, ty, tz, fov];
  switch (move) {
    case 'pull': return out([ex - dx * (amount ?? 0.05) * k, ey - dy * (amount ?? 0.05) * k, ez - dz * (amount ?? 0.05) * k]);
    case 'slide-left': case 'slide-right': {
      const a = (amount ?? 0.04) * dist * k * (move === 'slide-left' ? -1 : 1);
      return [ex + side[0] * a, ey, ez + side[2] * a, tx + side[0] * a, ty, tz + side[2] * a, fov];
    }
    case 'rise': { const a = (amount ?? 0.03) * dist * k; return out([ex, ey + a, ez]); }
    case 'orbit-left': case 'orbit-right': {
      const ang = (amount ?? 0.06) * k * (move === 'orbit-left' ? -1 : 1);
      const c = Math.cos(ang), sn = Math.sin(ang), rx = ex - tx, rz = ez - tz;
      return out([tx + rx * c - rz * sn, ey, tz + rx * sn + rz * c]);
    }
    default: return out([ex + dx * (amount ?? 0.05) * k, ey + dy * (amount ?? 0.05) * k, ez + dz * (amount ?? 0.05) * k]);
  }
}

async function settle(page, { timeout = 120000, stable = 3, every = 300 } = {}) {
  const t0 = Date.now(); let last = null, same = 0;
  while (Date.now() - t0 < timeout) {
    await page.waitForTimeout(every);
    const i = await page.evaluate(() => { const i = window.__waterfront?.info(); let busy = null; try { busy = window.__airPerf?.info().busy ?? null; } catch {}
      return i && { mode: i.mode, settled: i.cityLoad?.settled && !busy, key: i.triangles + ':' + i.draws }; });
    if (!i || i.mode !== 'intro') { same = 0; continue; }
    const key = i.settled ? i.key : null;
    same = key && key === last ? same + 1 : 0; last = key;
    if (same >= stable) return { ms: Date.now() - t0, timedOut: false };
  }
  return { ms: Date.now() - t0, timedOut: true };
}

async function filmView(context, url, view, plan, opts, log) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  try {
    const v = { ...view, weather: plan.weather ?? view.weather, params: { ...(view.params ?? {}), quality: opts.quality, texGate: '0', ...(plan.params ?? {}) } };
    const base = opts.fovScale !== 1 ? [...view.pose.slice(0, 6), Math.min(100, view.pose[6] * opts.fovScale)] : view.pose;
    const moves = Array.from({ length: opts.frames }, (_, f) => poseAt(base, plan.move, plan.amount ?? null, opts.frames > 1 ? f / (opts.frames - 1) : 0.5));
    await page.goto(viewUrl(url, { ...v, pose: moves[0] }, true), { timeout: 120000 });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 120000 });
    await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important }' });
    let st = await settle(page);
    await page.evaluate(() => window.__postcard.cull());
    const st2 = await settle(page);
    const wet = await page.evaluate(() => window.__waterfront.info().pavement?.wet ?? 0);
    if (wet > 0) await page.evaluate(() => window.__postcard.wait(200));
    // a few frames of the move before the first kept one, so motion blur and the wet-road mirror have a past
    for (const p of [moves[0], moves[0], moves[0]]) await page.evaluate(async (p) => { window.__postcard.move(p); window.__waterfront.tick(1 / 30); await window.__postcard.wait(2); }, p);
    const dir = path.join(opts.out, view.id);
    await rm(dir, { recursive: true, force: true }); // (no frames left over from a longer earlier take)
    await mkdir(dir, { recursive: true });
    for (const [f, p] of moves.entries()) {
      await page.evaluate(async ([p, dt]) => { window.__postcard.move(p); window.__waterfront.tick(dt); await window.__postcard.wait(2); }, [p, 1 / opts.fps]);
      // (every 12 frames, let anything the move brought into view stream in before going on)
      if (f && f % 12 === 0) await page.evaluate(() => window.__postcard.cull());
      const jpg = await page.screenshot({ type: 'jpeg', quality: 95 });
      await writeFile(path.join(dir, String(f).padStart(4, '0') + '.jpg'), jpg);
    }
    const rec = { ok: true, settleMs: st.ms + st2.ms, unsettled: st.timedOut || st2.timedOut || undefined, ms: Date.now() - t0, errors };
    log(view.id, rec); return rec;
  } catch (e) {
    const rec = { ok: false, error: String(e.message ?? e).slice(0, 400), errors, ms: Date.now() - t0 };
    log(view.id, rec); return rec;
  } finally { await page.close().catch(() => {}); }
}

export async function film({ url, out, only = null, frames = 48, fps = 30, size = '1920x1080', quality = 'cinema', planFile = path.join(HERE, 'postcard-film.json'), jobs = 1, fovScale = 1, root = process.cwd(), log = console.log }) {
  const views = new Map(JSON.parse(await readFile(path.join(HERE, 'postcards.json'), 'utf8')).map((v) => [v.id, v]));
  let plan = JSON.parse(await readFile(planFile, 'utf8'));
  if (only) plan = plan.filter((p) => only.includes(p.id));
  const [width, height] = size.split('x').map(Number);
  await mkdir(out, { recursive: true });
  const { chromium } = createRequire(path.join(root, 'package.json'))('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', ...(process.platform === 'darwin' ? ['--ignore-gpu-blocklist', '--use-angle=metal'] : [])] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.addInitScript(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} });
  await context.addInitScript({ path: path.join(HERE, 'postcards', 'page-hold.js') });
  const t0 = Date.now(), results = {};
  const line = (id, r) => log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(5)} s  ${id.padEnd(28)} ${r.ok ? `${frames} frames in ${(r.ms / 1000).toFixed(0)} s${r.unsettled ? ' (not settled)' : ''}${r.errors.length ? ' ' + r.errors.length + ' errors' : ''}` : 'FAILED ' + r.error}`);
  try {
    const queue = plan.filter((p) => { if (!views.has(p.id)) { log('no postcard view named ' + p.id); return false; } return true; });
    const worker = async () => { while (queue.length) { const p = queue.shift(); results[p.id] = await filmView(context, url, views.get(p.id), p, { out, frames, fps, quality, fovScale }, line); } };
    await Promise.all(Array.from({ length: Math.max(1, jobs) }, worker));
  } finally { await browser.close(); }
  const manifest = { url, size, frames, fps, quality, browser: undefined, filmedAt: new Date().toISOString(), seconds: +((Date.now() - t0) / 1000).toFixed(1), plan, results };
  await writeFile(path.join(out, 'film.json'), JSON.stringify(manifest, null, 1));
  return manifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const opt = (name, def = null) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
  const url = opt('url'); const out = opt('out');
  if (!url || !out) { console.error('usage: postcard-film.mjs --url <game url> --out <dir> [--only a,b] [--frames 48] [--size 1920x1080] [--quality cinema] [--jobs 1]'); process.exit(2); }
  const m = await film({ url, out: path.resolve(out), only: opt('only')?.split(',') ?? null, frames: +opt('frames', 48), fps: +opt('fps', 30), size: opt('size', '1920x1080'),
    quality: opt('quality', 'cinema'), planFile: opt('plan') ? path.resolve(opt('plan')) : undefined, jobs: +opt('jobs', 1), fovScale: +opt('fov-scale', 1) });
  const failed = Object.entries(m.results).filter(([, r]) => !r.ok).map(([id]) => id);
  console.log(`filmed ${Object.keys(m.results).length - failed.length} views in ${m.seconds} s${failed.length ? '; failed: ' + failed.join(', ') : ''}`);
  process.exit(failed.length ? 1 : 0);
}
