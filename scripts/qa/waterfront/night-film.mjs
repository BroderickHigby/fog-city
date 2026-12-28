#!/usr/bin/env node
// A film of a night drive, stepped frame by frame, so it is smooth on any computer.
//   node night-film.mjs --repo <fog-city checkout with node_modules> --url http://127.0.0.1:<port>/ --out <new folder>
//     [--size 1920x1080] [--quality cinema] [--fps 60] [--only embarcadero,hill] [--seconds 2] [--no-sound] [--dry] [--chromium]
// Writes <out>/<shot>.mp4 and <out>/night-drive.mp4 (needs ffmpeg), <out>/<shot>.json (the car's track). Uses its own headless Chrome:
// it opens no window. --dry drives without drawing and only prints the track.
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const has = (n) => args.includes('--' + n);
const repo = path.resolve(opt('repo', '.')), out = path.resolve(opt('out')), dry = has('dry');
const { chromium } = createRequire(path.join(repo, 'package.json'))('@playwright/test');
const [width, height] = opt('size', '1920x1080').split('x').map(Number), fps = Number(opt('fps', 60)), quality = opt('quality', 'cinema');
// start point, compass bearing (radians), street, speed (m/s), seconds, weather
const SHOTS = [
  { id: 'embarcadero', x: -420, z: -700, h: -0.6, street: 'Embarcadero', want: 17, seconds: 17, weather: 'night' },
  { id: 'hill', x: -2299.8, z: -832.1, h: 3.0, street: 'Hyde', want: 12, seconds: 13, weather: 'night' },
  { id: 'oak', x: -4100, z: 2519, h: -1.7, street: 'Oak', want: 27, seconds: 17, weather: 'night' },
  { id: 'sunset', x: -420, z: -700, h: -0.6, street: 'Embarcadero', want: 16, seconds: 13, weather: 'dusk' },
].map((s) => ({ ...s, seconds: Number(opt('seconds', s.seconds)) })).filter((s) => !opt('only') || opt('only').split(',').includes(s.id));

const ffmpeg = (...a) => new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' }).once('close', (code) => (code ? no(Error('ffmpeg ' + code)) : ok())));

await mkdir(out, { recursive: true });
const browser = await chromium.launch(has('chromium')
  ? { executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] }
  : { channel: 'chrome', headless: true, args: ['--mute-audio', '--use-angle=metal', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.setDefaultTimeout(600000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  await page.addInitScript(() => {
    let s = 12345; Math.random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    // what the game sends to the speakers goes to a recorder too
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...more) {
      const c = this.context;
      if (to === c?.destination && c instanceof AudioContext) { c.filmTap ??= c.createMediaStreamDestination(); window.__film.tap = c.filmTap; connect.call(this, c.filmTap); }
      return connect.call(this, to, ...more);
    };
    // the driver: a gamepad that follows a line down the street and keeps off the car ahead
    window.__film = { path: null, want: 0, hold: true };
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false }));
    const pad = { id: 'film', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons, vibrationActuator: null };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    navigator.getGamepads = () => {
      const f = window.__film, set = (i, v) => { buttons[i] = { value: v, pressed: v > .5, touched: v > 0 }; };
      pad.timestamp++; pad.axes[0] = 0; set(5, 0); set(7, 0);
      if (!window.__waterfront || !f.path) return [f.path ? pad : null, null, null, null];
      const car = f.car ?? window.__waterfront.info().car;
      if (f.hold) { set(5, 1); return [pad, null, null, null]; }
      const v = Math.hypot(car.speed ?? 0, car.lateral ?? 0), look = clamp(8 + .5 * v, 8, 24);
      let near = 0, best = Infinity;
      f.path.forEach((p, i) => { const d = Math.hypot(p[0] - car.x, p[1] - car.z); if (d < best) { best = d; near = i; } });
      let to = f.path[near], run = 0;
      for (let i = near + 1; i < f.path.length && run < look; i++) { run += Math.hypot(f.path[i][0] - to[0], f.path[i][1] - to[1]); to = f.path[i]; }
      const turn = Math.atan2(to[0] - car.x, -(to[1] - car.z)) - car.heading, error = Math.atan2(Math.sin(turn), Math.cos(turn));
      const steer = clamp(error * (1.5 + .06 * v) - (car.yawRate ?? 0) * .18, -1, 1);
      const want = Math.min(f.want, f.cap ?? Infinity), over = v - want;
      pad.axes[0] = steer ? Math.sign(steer) * (.1 + .9 * Math.abs(steer)) : 0;
      set(7, over > 0 ? 0 : clamp(-over * .5 + .15, 0, 1)); set(5, over > 1.5 ? clamp((over - 1.5) * .25, 0, .8) : 0);
      return [pad, null, null, null];
    };
  });
  const url = new URL(opt('url'));
  url.search = new URLSearchParams({ perf: '1', view: 'ferry', readyHold: '1', weather: SHOTS[0].weather, quality, farCity: 'force' });
  await page.goto(url.href);
  await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro');
  await page.evaluate(() => {
    const { scene, renderer } = window.__fcFrameTest, draw = renderer.render.bind(renderer);
    window.__film.skip = true;
    renderer.render = (s, c) => { if (s === scene && window.__film.skip) return; return draw(s, c); };
  });
  await page.waitForFunction(() => { const r = window.__airPerf?.info?.().ready; return !r || r.cityReady; });
  await page.waitForFunction(() => !document.getElementById('drive').disabled);
  await page.evaluate(() => document.getElementById('drive').click());
  await page.waitForFunction(() => window.__waterfront.info().mode === 'driver');
  await page.addStyleTag({ content: 'body > :not(#world):not(:has(#world)) { visibility: hidden !important }' });
  await page.evaluate(() => { window.__film.step = async (dt, draw) => {
    const W = window.__waterfront, f = window.__film, c = W.info().car;
    // slow down behind a car in this lane, or for one that crosses it
    let cap = null; const s = Math.sin(c.heading), k = Math.cos(c.heading);
    for (const v of W.vehiclesNear(c.x, c.z, 55).traffic) {
      const ahead = (v.x - c.x) * s - (v.z - c.z) * k, side = (v.x - c.x) * k + (v.z - c.z) * s;
      if (ahead > 2 && Math.abs(side) < 2.3) cap = Math.min(cap ?? Infinity, Math.max(0, v.speed * Math.cos(v.heading - c.heading)) + Math.max(0, ahead - 11) * .45);
    }
    f.cap = cap; f.skip = !draw; W.tick(dt);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { x: +c.x.toFixed(1), z: +c.z.toFixed(1), v: +c.speed.toFixed(1), hits: c.hits ?? 0, cap };
  }; });
  console.log('ready');
  let weather = SHOTS[0].weather;
  const settle = (max) => page.evaluate(async (max) => { const t = performance.now(); let calm = 0; while (performance.now() - t < max && calm < 6) { window.__waterfront.tick(.1); window.__fcFrameTest.scene.updateMatrixWorld(); await new Promise((r) => setTimeout(r, 60)); calm = window.__waterfront.info().cityLoad?.settled !== false ? calm + 1 : 0; } }, max);
  for (const shot of SHOTS) {
    if (shot.weather !== weather) { weather = shot.weather; await page.evaluate((w) => { const s = document.getElementById('weather'); s.value = w; s.dispatchEvent(new Event('change', { bubbles: true })); }, weather); }
    // the line: this street's edges, one after the other, in the right-hand lane
    const line = await page.evaluate((v) => {
      const W = window.__waterfront, edges = W.roadEdges().filter((e) => e.name?.toLowerCase().includes(v.street.toLowerCase()));
      let x = v.x, z = v.z, h = v.h; const path = []; W.film({ clock: true });
      for (let n = 0; n < 1400; n += 3) {
        let best = null;
        for (const e of edges) for (let i = 1; i < e.points.length; i++) {
          const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], L = Math.hypot(bx - ax, bz - az); if (L < 1) continue;
          const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / L / L)), px = ax + t * (bx - ax), pz = az + t * (bz - az), d = Math.hypot(px - x, pz - z);
          let dx = (bx - ax) / L, dz = (bz - az) / L, along = dx * Math.sin(h) - dz * Math.cos(h);
          if (along < 0) { if (e.oneway) continue; dx = -dx; dz = -dz; along = -along; }
          if (along < .8) continue;
          if (!best || d < best.d) best = { d, px, pz, dx, dz, w: e.widthM };
        }
        if (!best || (path.length && best.d > 14)) break;
        const off = Math.min(best.w * .2, 4); path.push([best.px - best.dz * off, best.pz + best.dx * off]);
        h = Math.atan2(best.dx, -best.dz); x = best.px + best.dx * 3; z = best.pz + best.dz * 3;
      }
      // (soft corners, no lane jumps where the width changes)
      for (let k = 0; k < 12; k++) for (let i = 1; i < path.length - 1; i++) for (const j of [0, 1]) path[i][j] = (path[i - 1][j] + 2 * path[i][j] + path[i + 1][j]) / 4;
      return path;
    }, shot);
    const length = shot.want * (shot.seconds + 2), at = (m) => { const i = Math.min(line.length - 2, Math.round(m / 3)); return { x: line[i][0], z: line[i][1], h: Math.atan2(line[i + 1][0] - line[i][0], -(line[i + 1][1] - line[i][1])) }; };
    console.log(shot.id, 'line', line.length * 3, 'm, needs', Math.round(length));
    await page.evaluate((p) => Object.assign(window.__film, { path: p, hold: true, cap: null }), line);
    const place = (p, speed) => page.evaluate(([p, s]) => window.__waterfront.placeCar(p.x, p.z, p.h, s), [p, speed]);
    // load the whole drive first, from its end back to its start
    for (let m = length; m > 60; m -= 110) { await place(at(m), 0); await settle(dry ? 300 : 9000); }
    await place(at(0), 0); await settle(dry ? 1500 : 30000);
    await page.evaluate(() => { window.__film.skip = false; });
    const start = at(2); await place(start, shot.want * .85);
    await page.evaluate((w) => Object.assign(window.__film, { want: w, hold: false }), shot.want);
    const step = (draw) => page.evaluate(([dt, draw]) => window.__film.step(dt, draw), [1 / fps, draw]);
    for (let i = 0; i < fps; i++) await step(!dry && i > fps - 12);
    const track = [], total = Math.round(shot.seconds * fps);
    const film = dry ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(out, shot.id + '.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
    for (let i = 0; i < total; i++) {
      const row = await step(!dry); if (i % Math.round(fps / 2) === 0) track.push({ t: +(i / fps).toFixed(1), ...row });
      if (film) { const shotJpeg = await page.screenshot({ type: 'jpeg', quality: 96 }); if (!film.stdin.write(shotJpeg)) await new Promise((r) => film.stdin.once('drain', r)); }
      if (i % (fps * 2) === 0) console.log(shot.id, (i / fps).toFixed(0) + ' s', row.v + ' m/s', 'hits', row.hits);
    }
    if (film) { film.stdin.end(); await new Promise((r) => film.once('close', r)); }
    await page.evaluate(() => Object.assign(window.__film, { hold: true, skip: true }));
    if (film && !has('no-sound')) {
      // the same drive once more in real time, without drawing, for the game's own sound
      await place(start, shot.want * .85);
      await page.evaluate((w) => Object.assign(window.__film, { want: w, hold: false }), shot.want);
      const sound = await page.evaluate(async (seconds) => {
        const f = window.__film; if (!f.tap) return null;
        const run = async (s) => { const t0 = performance.now(); let last = t0; while (last - t0 < s * 1000) { const now = performance.now(); await f.step(Math.min(.1, (now - last) / 1000), false); last = now; } };
        await run(1);
        const parts = [], rec = new MediaRecorder(f.tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 });
        rec.ondataavailable = (e) => parts.push(e.data);
        const done = new Promise((r) => { rec.onstop = r; }); rec.start(); await run(seconds + .3); rec.stop(); await done;
        const bytes = new Uint8Array(await new Blob(parts).arrayBuffer()); let text = '';
        for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
        return btoa(text);
      }, shot.seconds);
      await page.evaluate(() => Object.assign(window.__film, { hold: true, skip: true }));
      if (sound) {
        const wav = path.join(out, shot.id + '.webm'), silent = path.join(out, shot.id + '.mp4'), full = path.join(out, shot.id + '-sound.mp4');
        await writeFile(wav, Buffer.from(sound, 'base64'));
        await ffmpeg('-i', silent, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-af', `loudnorm=I=-16:TP=-1.5,apad,afade=t=in:d=0.25,afade=t=out:st=${Math.max(0, shot.seconds - .3)}:d=0.3`, '-t', String(shot.seconds), full);
        shot.file = shot.id + '-sound.mp4';
      } else console.log(shot.id, 'no sound was heard');
    }
    await writeFile(path.join(out, shot.id + '.json'), JSON.stringify(track));
  }
  if (!dry) {
    await writeFile(path.join(out, 'list.txt'), SHOTS.map((s) => `file '${s.file ?? s.id + '.mp4'}'`).join('\n'));
    await ffmpeg('-f', 'concat', '-safe', '0', '-i', path.join(out, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', path.join(out, 'night-drive.mp4'));
  }
  console.log('errors', JSON.stringify(errors.slice(0, 5)));
} finally { await browser.close(); }
