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
// Use a fresh output folder for each take. Writes <out>/<id>/0000.jpg ... and <out>/film.json. Each view's frames encode with
//   ffmpeg -framerate 30 -i <out>/<id>/%04d.jpg -c:v libx264 -crf 14 -pix_fmt yuv420p <id>.mp4
// The plan file (default postcard-film.json beside this script) lists the views to film, in order, with an
// optional move per view: { "id": "...", "move": "push|pull|orbit-left|orbit-right|rise|slide-left|slide-right", "amount": 0.05 }.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { settle, viewUrl } from './postcards/capture.mjs';
import { frameDirectory, frameSize } from './reel/frames.mjs';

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

export function checkPlan(plan, views, only = null) {
  if (!Array.isArray(plan) || !plan.length) throw Error('Expected a non-empty shot list');
  const ids = new Set();
  for (const shot of plan) {
    if (!views.has(shot?.id)) throw Error('Unknown postcard view ' + shot?.id);
    if (ids.has(shot.id)) throw Error('Duplicate postcard view ' + shot.id);
    if (shot.move != null && !['push', 'pull', 'rise', 'orbit-left', 'orbit-right', 'slide-left', 'slide-right'].includes(shot.move)) throw Error('Unknown move ' + shot.move);
    if (shot.amount != null && !Number.isFinite(shot.amount)) throw Error('Invalid move amount for ' + shot.id);
    ids.add(shot.id);
  }
  if (only === null) return plan;
  if (!Array.isArray(only) || !only.length || new Set(only).size !== only.length || only.some(id => !ids.has(id))) {
    throw Error('Expected one or more unique --only IDs from the plan');
  }
  return plan.filter(p => only.includes(p.id));
}

async function waitForCity(page, pending) {
  const result = await settle(page, pending, { timeout: 120000 });
  if (result.timedOut) throw Error('The city did not settle before filming');
  return result.settleMs;
}

export async function settleAfterCull(page, pending) {
  await page.evaluate(async () => { await window.__postcard.cull(); await window.__postcard.wait(2); });
  return waitForCity(page, pending);
}

async function filmView(context, url, view, plan, opts, log) {
  const page = await context.newPage();
  const errors = [], pending = new Set();
  page.on('request', request => pending.add(request));
  page.on('requestfinished', request => pending.delete(request));
  page.on('requestfailed', request => { pending.delete(request); errors.push('request failed ' + request.url()); });
  page.on('response', response => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()); });
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  try {
    const v = { ...view, weather: plan.weather ?? view.weather, params: { ...(view.params ?? {}), quality: opts.quality, texGate: '0', ...(plan.params ?? {}), postcard: '1', postcardFilm: '1', perf: '1' } };
    const base = opts.fovScale !== 1 ? [...view.pose.slice(0, 6), Math.min(100, view.pose[6] * opts.fovScale)] : view.pose;
    const moves = Array.from({ length: opts.frames }, (_, f) => poseAt(base, plan.move, plan.amount ?? null, opts.frames > 1 ? f / (opts.frames - 1) : 0.5));
    await page.goto(viewUrl(url, { ...v, pose: moves[0] }, true), { timeout: 120000 });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { timeout: 120000 });
    await page.addStyleTag({ content: 'body > :not(#world) { visibility:hidden!important }' });
    let settleMs = await waitForCity(page, pending);
    settleMs += await settleAfterCull(page, pending);
    const wet = await page.evaluate(() => window.__waterfront.info().pavement?.wet ?? 0);
    if (wet > 0) await page.evaluate(() => window.__postcard.wait(200));
    // a few frames of the move before the first kept one, so motion blur and the wet-road mirror have a past
    const step = pose => page.evaluate(async ([pose, dt]) => {
      if (!window.__postcard.move(pose) || !window.__waterfront.tick(dt)) throw Error('The postcard camera or film clock is unavailable');
      await window.__postcard.wait(2);
    }, [pose, 1 / opts.fps]);
    for (let i = 0; i < 3; i++) await step(moves[0]);
    const dir = path.join(opts.out, view.id);
    await frameDirectory(dir);
    for (const [f, p] of moves.entries()) {
      await step(p);
      // (every 12 frames, let anything the move brought into view stream in before going on)
      if (f && f % 12 === 0) settleMs += await settleAfterCull(page, pending);
      const jpg = await page.screenshot({ type: 'jpeg', quality: 95 });
      await writeFile(path.join(dir, String(f).padStart(4, '0') + '.jpg'), jpg);
    }
    if (errors.length) throw Error(errors[0]);
    const rec = { ok: true, settleMs, ms: Date.now() - t0, errors };
    log(view.id, rec); return rec;
  } catch (e) {
    const rec = { ok: false, error: String(e.message ?? e).slice(0, 400), errors, ms: Date.now() - t0 };
    log(view.id, rec); return rec;
  } finally { await page.close().catch(() => {}); }
}

export async function film({ url, out, only = null, frames = 48, fps = 30, size = '1920x1080', quality = 'cinema', planFile = path.join(HERE, 'postcard-film.json'), jobs = 1, fovScale = 1, root = process.cwd(), log = console.log }) {
  const views = new Map(JSON.parse(await readFile(path.join(HERE, 'postcards.json'), 'utf8')).map((v) => [v.id, v]));
  const plan = checkPlan(JSON.parse(await readFile(planFile, 'utf8')), views, only);
  const [width, height] = frameSize(size, fps);
  if (![frames, jobs].every(n => Number.isSafeInteger(n) && n > 0) || !Number.isFinite(fovScale) || fovScale <= 0) {
    throw Error('Expected positive integer frames and jobs and a positive FOV scale');
  }
  await mkdir(out, { recursive: true });
  const { chromium } = createRequire(path.join(root, 'package.json'))('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', ...(process.platform === 'darwin' ? ['--ignore-gpu-blocklist', '--use-angle=metal'] : [])] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  await context.addInitScript(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} });
  await context.addInitScript({ path: path.join(HERE, 'postcards', 'page-hold.js') });
  const t0 = Date.now(), results = {};
  const line = (id, r) => log(`${String(Math.round((Date.now() - t0) / 1000)).padStart(5)} s  ${id.padEnd(28)} ${r.ok ? `${frames} frames in ${(r.ms / 1000).toFixed(0)} s${r.errors.length ? ' ' + r.errors.length + ' errors' : ''}` : 'FAILED ' + r.error}`);
  try {
    const queue = [...plan];
    const worker = async () => { while (queue.length) { const p = queue.shift(); results[p.id] = await filmView(context, url, views.get(p.id), p, { out, frames, fps, quality, fovScale }, line); } };
    await Promise.all(Array.from({ length: Math.min(plan.length, jobs) }, worker));
  } finally { await browser.close(); }
  const manifest = { url, size, frames, fps, quality, browser: undefined, filmedAt: new Date().toISOString(), seconds: +((Date.now() - t0) / 1000).toFixed(1), plan, results };
  await writeFile(path.join(out, 'film.json'), JSON.stringify(manifest, null, 1), { flag: 'wx' });
  return manifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const opt = (name, def = null) => {
    const i = args.indexOf('--' + name);
    if (i < 0) return def;
    if (!args[i + 1] || args[i + 1].startsWith('--')) throw Error('Missing --' + name + ' value');
    return args[i + 1];
  };
  const url = opt('url'); const out = opt('out');
  if (!url || !out) { console.error('usage: postcard-film.mjs --url <game url> --out <dir> [--only a,b] [--frames 48] [--size 1920x1080] [--quality cinema] [--jobs 1]'); process.exit(2); }
  const m = await film({ url, out: path.resolve(out), only: opt('only')?.split(',') ?? null, frames: +opt('frames', 48), fps: +opt('fps', 30), size: opt('size', '1920x1080'),
    quality: opt('quality', 'cinema'), planFile: opt('plan') ? path.resolve(opt('plan')) : undefined, jobs: +opt('jobs', 1), fovScale: +opt('fov-scale', 1) });
  const failed = Object.entries(m.results).filter(([, r]) => !r.ok).map(([id]) => id);
  console.log(`filmed ${Object.keys(m.results).length - failed.length} views in ${m.seconds} s${failed.length ? '; failed: ' + failed.join(', ') : ''}`);
  process.exit(failed.length ? 1 : 0);
}
