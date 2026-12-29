#!/usr/bin/env node
// Plays the missions (waterfront/missions/) in the whole game, start to end, as a player would: from the city map, from the ring in the
// street and from the radio's call, with the game's own screen, its traffic and its streets. A computer driver has the wheel (the drivers
// of the street lab, through a pretended gamepad). It checks what a player must be able to do, and takes the pictures to look at.
//
//   node scripts/qa/waterfront/missions/play.mjs --out /tmp/missions
//     --steps map,fight,next    only these, in this order (STEPS below; default: all)
//     --size 1280x720           or --touch: a phone held sideways, 844x390
//     --url http://...          a dev server that runs already (default: it starts one of its own)
//     --hands keys              or thumbs (with --touch): the same driver presses the keys, or pulls the two sticks on the glass
//     --chapter robot-night     the story stands at this chapter: those before it are won (the step `night` needs it)
//     --trace                   a line for every half second of a drive: where the car is, what the driver does, who is after it
//     --sound                   with the game's sound: each recorded line that is heard, when, that only one voice speaks at a time, and that
//                               nobody says the same words twice within a minute of a play
//
// Software WebGL takes seconds for one picture of the whole city, so only the frames to look at are drawn; everything else runs in every
// frame. A mission takes about as long as it does for a player. Ends with 1 when a check failed or the page threw.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CHAPTERS } from '../../../../waterfront/story/story.mjs';

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const arg = (name, def = null) => { const i = process.argv.indexOf('--' + name); return i < 0 ? def : process.argv[i + 1]; }, has = (name) => process.argv.includes('--' + name);
const touch = has('touch'), sound = has('sound'), [width, height] = arg('size', touch ? '844x390' : '1280x720').split('x').map(Number), out = arg('out', '/tmp/missions');
mkdirSync(out, { recursive: true });
const live = arg('live');
let base = arg('url'), server = null;
if (!base) {
  const { createServer } = await import('vite'), root = new URL('../../../../', import.meta.url).pathname;
  server = await createServer({ root, configFile: root + 'vite.config.ts', logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } });
  await server.listen();
  base = 'http://127.0.0.1:' + server.httpServer.address().port;
}
const vite = base; if (live) base = live;
const t0 = Date.now(), log = (...a) => console.log('[' + ((Date.now() - t0) / 1000).toFixed(0).padStart(4) + ' s]', ...a);
const browser = await chromium.launch({ ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', ...(sound ? ['--autoplay-policy=no-user-gesture-required'] : []), ...(process.env.FOGCITY_SESSION ? ['--fogcity-session=' + process.env.FOGCITY_SESSION] : [])] });
const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' })).newPage(), errors = [], checks = [], pictures = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error' || /\[missions\]/.test(m.text())) errors.push(m.type() + ': ' + m.text().slice(0, 300)); });
const check = (name, ok, detail = '') => { checks.push({ name, ok: Boolean(ok), detail }); log(ok ? 'PASS' : 'FAIL', name, detail); };

// (every voice of the game is a file that is fetched, decoded and started: from its address to the moment it is heard. The loudspeaker of the
// computer stays silent.)
if (sound) await page.addInitScript(() => {
  const files = new WeakMap(), body = Response.prototype.arrayBuffer, decode = BaseAudioContext.prototype.decodeAudioData, { start } = AudioBufferSourceNode.prototype, { stop } = AudioScheduledSourceNode.prototype, on = new WeakMap();
  window.__lines = [];
  Response.prototype.arrayBuffer = async function () { const bytes = await body.call(this); files.set(bytes, this.url); return bytes; };
  BaseAudioContext.prototype.decodeAudioData = function (bytes, ...rest) { const url = files.get(bytes), out = decode.call(this, bytes, ...rest); out.then((buffer) => files.set(buffer, url), () => {}); return out; };
  AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
    const file = /\/((?:story-voices|voices|bay-fm)\/[^?]+)\.\w+/.exec(files.get(this.buffer) ?? '')?.[1], m = window.__fogMissions?.state(), from = Math.max(when, this.context.currentTime);
    if (file) { const line = { file, mission: m?.id ?? null, phase: m?.phase, t: m?.t ?? null, play: window.__plays ?? 0, seat: m?.info?.in ?? null, from, to: from + this.buffer.duration, heard: this.context.state === 'running' }; window.__lines.push(line); on.set(this, line); }
    return start.call(this, when, ...rest);
  };
  AudioScheduledSourceNode.prototype.stop = function (when = 0) { const line = on.get(this); if (line) line.to = Math.min(line.to, Math.max(when, this.context.currentTime)); return stop.call(this, when); };
});

if (arg('chapter')) await page.addInitScript((won) => localStorage.setItem('fogcity.story.v1', JSON.stringify({ tries: {}, won })), Object.fromEntries(CHAPTERS.slice(0, CHAPTERS.findIndex((c) => c.id === arg('chapter'))).map((c) => [c.id, true])));

// ---------------------------------------------------------------- the game, and the hands on it
// (scratch: the live game, with the computer driver's own files from this copy of the source)
if (live) await page.route((u) => u.origin === live && /^\/(scripts|waterfront|node_modules|src|@)/.test(u.pathname), async (route) => {
  const u = new URL(route.request().url());
  try { await route.fulfill({ response: await route.fetch({ url: vite + u.pathname + u.search }) }); } catch (e) { log('driver file', u.pathname, String(e).slice(0, 120)); await route.abort(); }
});
let joinNow = null; const joined = new Promise((r) => { joinNow = r; });
if (process.env.MPURL) await page.route('**/mp/quick*', async (route) => { await joined; await route.continue(); });
if (live) await page.route('**/mp/quick*', (route) => route.abort()); // (alone: no lobby)
const query = new URLSearchParams({ perf: '1', ...(sound ? {} : { mute: '1' }), quality: 'low', analytics: 'off', opening: '0', view: 'marina', weather: 'clear', shaderGate: '0', portrait: '1', events: 'off', ...(process.env.MPURL ? { mp: '1', mpUrl: process.env.MPURL } : {}) });
await page.goto(base + (live ? '/?' : '/waterfront/?') + query, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__waterfront?.info?.().mode === 'intro', null, { timeout: 600_000 });
await page.waitForFunction(() => { const b = document.getElementById('drive'); return b && !b.disabled && b.getClientRects().length > 0; }, null, { timeout: 240_000 });
await page.evaluate(() => document.getElementById('drive').click());
await page.waitForFunction(() => window.__waterfront.info().mode === 'driver' && window.__fogMissions, null, { timeout: 240_000 });
log('at the wheel');
await page.evaluate(async () => {
  const lab = { ...await import('/scripts/qa/waterfront/street-lab/drivers.mjs'), ...await import('/scripts/qa/waterfront/missions/heist-driver.mjs') };
  const pad = { connected: true, id: 'computer driver', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), timestamp: 0 };
  let on = false;
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => (on ? [pad] : []) });
  const key = (i, v) => { pad.buttons[i].value = v; pad.buttons[i].pressed = v > 0.05; }, W = window.__waterfront, M = window.__fogMissions;
  const DRIVERS = { ...lab, stand: () => () => () => ({ throttle: 0, steer: 0, brake: 1 }), none: () => () => () => ({ throttle: 0, steer: 0, brake: 0 }) };
  let who = null, name = '', helped = 0;
  const been = [];
  // (what the lab's drivers look at, here in the game)
  const seen = { get run() { return M.test.run; }, get chases() { return M.test.run.on()?.chases ?? []; }, hud: { get target() { return M.test.run.on()?.target ?? null; } }, places: M.test.places, blocked: M.test.blocked, lab: { traffic: M.test.traffic, ctx: { traffic: M.test.traffic } } };
  const told = [], trace = []; M.on((e) => { told.push(e); if (e.type === 'start') window.__plays = (window.__plays ?? 0) + 1; });
  W.film({ clock: true });
  /** The everyday cars within 9 m: how far ahead / to the right (m), and which way they go. */
  const beside = (c) => M.test.traffic.vehicles.filter((o) => !o.gone && !o.taken && !o.lent && Math.hypot(o.state.x - c.x, o.state.z - c.z) < 9).map((o) => {
    const dx = o.state.x - c.x, dz = o.state.z - c.z, s = Math.sin(c.heading), k = Math.cos(c.heading);
    return 'a car ' + (dx * s - dz * k).toFixed(1) + '/' + (dx * k + dz * s).toFixed(1) + ' ' + ((o.state.heading - c.heading) * 57.3).toFixed(0) + ' deg';
  }).join(', ');
  /** What the car ran into since the last line: what it was, how hard, and where. */
  let hitAt = -1;
  const knock = (i) => {
    const o = i.lastContact; if (!o || o.tick === hitAt) return '';
    hitAt = o.tick;
    return 'INTO ' + JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k, v]) => k !== 'tick' && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(1) : v])));
  };
  /** One line of the trace: the time, where, how fast, the driver's hands, and each hunter's way behind, side, speed and state. */
  const line = (hand) => {
    const i = W.info(), c = i.car, m = M.state(), h = m.info?.hunters ?? [];
    return [(m.t ?? 0).toFixed(1), Math.round(c.x) + ',' + Math.round(c.z), (c.heading * 57.3).toFixed(0) + ' deg', Math.round(c.speed * 2.237) + ' mph', 'gas ' + hand.throttle.toFixed(1) + ' wheel ' + hand.steer.toFixed(2) + ' brake ' + hand.brake,
      m.live ?? '', ...h.map((q) => (q.on ? q.mode : q.how) + ' ' + q.gap + '/' + q.d + ' ' + q.v + (q.hits ? ' hit ' + q.hits : '')), beside(c), knock(i)].filter(Boolean).join(' | ');
  };
  /** The car that the camera stands in, if it does: one of the street (a hunter is one of them), or the player's own. */
  const camera = { frames: 0, bad: 0, first: [] };
  const cameraIn = (i) => {
    const [x, y, z] = i.camera, box = (o, hl, hw, h) => {
      const dx = x - o.x, dz = z - o.z, s = Math.sin(o.heading), k = Math.cos(o.heading);
      return Math.abs(dx * s - dz * k) < hl && Math.abs(dx * k + dz * s) < hw && y > (o.y ?? 0) - 0.3 && y < (o.y ?? 0) + h;
    };
    if (box(i.car, 2.1, 0.85, 1.1)) return 'the own car';
    const v = M.test.traffic.vehicles.find((o) => !o.gone && !o.taken && Math.hypot(o.state.x - x, o.state.z - z) < 6 && box(o.state, o.model.dimensions.halfLength, o.model.dimensions.halfWidth, o.model.dimensions.bodyHeight));
    return v ? (v.lent ? 'one of the mission: ' : 'a car: ') + v.model.id : null;
  };
  const watch = () => {
    const i = W.info(), at = cameraIn(i), m = M.state(); camera.frames++;
    if (!at) return;
    camera.bad++;
    if (camera.first.length < 12 && camera.bad % 5 === 1) camera.first.push([m.id, m.phase, (m.t ?? 0).toFixed(1), at, Math.round(i.car.speed * 2.237) + ' mph', 'camera ' + Math.hypot(i.camera[0] - i.car.x, i.camera[2] - i.car.z).toFixed(1) + ' m off, ' + (i.camera[1] - i.car.y).toFixed(1) + ' up', m.info?.hunters ? 'turn ' + m.info.turn + ', cut-in ' + m.info.block + ', ' + m.info.hunters.filter((h) => h.on).map((h) => h.mode + ' ' + h.gap + '/' + h.d).join(' ') : ''].join(' | '));
  };
  window.__play = {
    told, trace, camera, resets: [],
    /** `seconds` of the game, 30 frames each, with this driver. Ends early once `until` (code of a function) says so. Returns the seconds that went by. */
    async go(seconds, driver, options, until) {
      if (name !== driver + JSON.stringify(options)) { name = driver + JSON.stringify(options); who = DRIVERS[driver](options); }
      const n = Math.round(seconds * 30), done = until ? (0, eval)('(' + until + ')') : null; on = !window.__hands;
      for (let i = 0; i < n; i++) {
        const wish = M.holds() ? null : who(W.info().car, seen), hand = typeof wish === 'function' ? wish() : { throttle: 0, steer: 0, brake: 1 };
        const back = hand.throttle < 0 || (hand.brake && W.info().car.speed > 0.4);
        if (window.__hands) window.__hands(hand, back);
        else {
          pad.axes[0] = hand.steer ? Math.sign(hand.steer) * (0.1 + 0.9 * Math.min(1, Math.abs(hand.steer))) : 0;
          key(7, Math.max(0, hand.throttle)); key(6, back ? 1 : 0);
        }
        W.tick(1 / 30); watch(); window.__watch?.();
        // (wedged between a parked car and a tree: a second after the game says "Reset", they do, and after six seconds to and fro)
        const help = document.getElementById('reset-hint'); helped = help?.getClientRects().length && !help.hidden ? helped + 1 : 0;
        const c = W.info().car; if (M.holds() || Math.abs(hand.throttle) < 0.3) been.length = 0; else been.push([c.x, c.z]);
        if (helped > 30 || (been.length > 180 && Math.hypot(c.x - been.at(-181)[0], c.z - been.at(-181)[1]) < 8)) { helped = been.length = 0; this.resets.push([M.state().id, +(M.state().t ?? 0).toFixed(1), help?.textContent.slice(0, 60) ?? '']); dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true })); dispatchEvent(new KeyboardEvent('keyup', { key: 'r', bubbles: true })); }
        if (window.__trace && i % 15 === 0 && M.state().phase === 'live') trace.push(line(hand));
        await new Promise((next) => requestAnimationFrame(next));
        if (done?.(M.state(), W.info())) return (i + 1) / 30;
      }
      return n / 30;
    },
    free() { on = false; },
    /** The player's own thumb on a button of the pad. */
    button(i, down) { on = true; key(i, down ? 1 : 0); },
  };
  // (every drawing call: the city's houses and cars go through WEBGL_multi_draw)
  const gl = document.querySelector('#world canvas').getContext('webgl2'), ext = gl.getExtension('WEBGL_multi_draw');
  const calls = [[gl, ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'blitFramebuffer', 'clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi']], [ext, ['multiDrawElementsWEBGL', 'multiDrawArraysWEBGL', 'multiDrawElementsInstancedWEBGL', 'multiDrawArraysInstancedWEBGL']]];
  window.__draws = (yes) => { for (const [o, names] of calls) if (o) for (const n of names) { if (yes) delete o[n]; else o[n] = () => {}; } };
  window.__draws(false);
});
// `--hands keys` or `--hands thumbs` (with --touch): the same driver, but it presses the keys, or pulls the two sticks on the glass.
await page.evaluate((hands) => {
  if (hands === 'keys') {
    const held = {}, hold = (key, down) => { if (Boolean(held[key]) === down) return; held[key] = down; dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key, bubbles: true, cancelable: true })); };
    let due = 0; // (a key is all or nothing: a small turn is a short press)
    window.__hands = (hand, back) => {
      due = Math.max(-1.5, Math.min(1.5, due + hand.steer)); const side = Math.abs(hand.steer) < 0.03 ? 0 : due > 0.5 ? 1 : due < -0.5 ? -1 : 0; due -= side;
      hold('a', side < 0); hold('d', side > 0); hold('w', hand.throttle > 0.3); hold('s', Boolean(back));
    };
  } else if (hands === 'thumbs') {
    const thumb = (q, id) => {
      const pad = document.querySelector(q); pad.setPointerCapture = () => {}; let box = null; // (a made-up finger can't be captured)
      return (x, y) => {
        const send = (type, a, b) => pad.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: a, clientY: b, bubbles: true, cancelable: true }));
        if (!pad.getClientRects().length) { box = null; return; }
        if (x === null) { if (box) send('pointerup', 0, 0); box = null; return; }
        if (!box) { box = pad.getBoundingClientRect(); send('pointerdown', box.x + box.width / 2, box.y + box.height / 2); }
        send('pointermove', box.x + box.width * (0.5 + x * 0.5), box.y + box.height * (0.5 - y * 0.5));
      };
    };
    const left = thumb('#touch .steer-stick', 71), right = thumb('#touch .drive-stick', 72);
    window.__hands = (hand, back) => { left(Math.max(-1, Math.min(1, hand.steer)), 0); right(0, back ? -1 : Math.max(0, hand.throttle)); };
    window.__lift = () => { left(null); right(null); }; // (a thumb that presses a button of a card has let go of its stick)
  }
}, arg('hands', 'pad'));
if (has('trace')) await page.evaluate(() => { window.__trace = true; });
const go = (seconds, driver = 'stand', options = {}, until = null) => page.evaluate(([a, b, c, d]) => window.__play.go(a, b, c, d), [seconds, driver, options, until]);
const st = () => page.evaluate(() => {
  const i = window.__waterfront.info(), m = window.__fogMissions.state(), on = window.__fogMissions.test.run.on();
  return { at: [Math.round(i.car.x), Math.round(i.car.z)], heading: i.car.heading, mph: Math.round(i.car.speed * 2.23694), id: m.id ?? null, phase: m.phase, t: m.t ?? null, stage: m.stage ?? 0, goal: m.goal, live: m.live, out: m.out, up: m.up, info: m.info, from: on?.from ?? null, map: window.__fogPlayground.mapOpen() };
});
const told = () => page.evaluate(() => window.__play.told.splice(0));
let n = 0;
/** One frame of the whole city, drawn, and what the screen shows over it. */
async function picture(name) {
  const file = out + '/' + String(++n).padStart(2, '0') + '-' + name + '.jpg';
  await page.evaluate(() => new Promise((done) => { window.__draws(true); requestAnimationFrame(() => requestAnimationFrame(() => { window.__draws(false); done(true); })); }));
  await page.screenshot({ path: file, type: 'jpeg', quality: 85 });
  pictures.push(file); log('picture', name);
}
const press = (selector, words = null) => page.evaluate(([q, w]) => { window.__lift?.(); const b = [...document.querySelectorAll(q)].find((x) => x.getClientRects().length && (!w || new RegExp(w, 'i').test(x.textContent))); b?.click(); return b ? b.textContent.trim() : null; }, [selector, words]);
const words = (selector) => page.evaluate((q) => { const o = document.querySelector(q); return o?.getClientRects().length ? o.textContent.trim() : null; }, selector);
const LIVE = '(m) => m.phase === "live"', OVER = '(m) => m.phase === "result" || !m.id', at = (t) => `(m) => !m.id || m.t >= ${t}`;
/** The start card up to "GO!", with a picture of it. */
async function begins(id, pic) {
  const waited = await go(12, 'stand', {}, '(m) => Boolean(m.id)'), s = await st();
  check(id + ' begins', s.id === id, waited.toFixed(1) + ' s');
  if (pic) { await go(4, 'stand', {}, at(-2.9)); await picture(id + '-card'); }
  return s;
}
/** Drives until it is over. `shots`: { name: code of a function (state, game info) }: a picture the first time it is true. */
async function drives(id, driver, options, seconds, shots = {}) {
  const left = Object.entries(shots); let spent = 0;
  while (spent < seconds) {
    const hit = left.length ? `(m, i) => m.phase === "result" || !m.id || ((m.phase === "live" || m.phase === "over") && [${left.map(([, f]) => '(' + f + ')').join(',')}].some((f) => f(m, i)))` : OVER;
    spent += await go(seconds - spent, driver, options, hit);
    const s = await st();
    if (s.phase === 'result' || !s.id) break;
    const which = await page.evaluate((list) => list.findIndex((f) => (0, eval)('(' + f + ')')(window.__fogMissions.state(), window.__waterfront.info())), left.map(([, f]) => f));
    if (which >= 0) await picture(id + '-' + left.splice(which, 1)[0][0]); else if (spent >= seconds) break;
  }
  const s = await st(); log(id, driver, 'after', spent.toFixed(0) + ' s', JSON.stringify(s.out));
  for (const text of await page.evaluate(() => window.__play.trace.splice(0))) log('  ', text);
  return s;
}
/** A rider is booked and waits, as they do most of the time in the game (a fare shift begins with them by itself). */
async function booked() {
  const phase = () => page.evaluate(() => window.__waterfront.info().phase ?? null);
  for (let i = 0; i < 12 && (await phase()) !== 'pickup'; i++) { await page.evaluate(() => document.getElementById('hail')?.click()); await go(1.5); }
  return phase();
}
/** The next rider sits in the car (the car is put beside them, and stands). */
async function aboard() {
  if ((await booked()) !== 'pickup') return false;
  await page.evaluate(() => { const p = window.__waterfront.info().booking.pickupPoint; window.__waterfront.placeCar(p.x, p.z, p.heading, 0); });
  await go(25, 'stand', {}, '(m, i) => i.phase === "drop"');
  return page.evaluate(() => window.__waterfront.info().phase === 'drop');
}
const wallet = () => page.evaluate(() => document.getElementById('earnings').textContent);
const home = { x: -3657, z: -1165, heading: -0.9 };
/** So many metres before one of a mission's rings, on its own street, looking at it. (Far off only where that street is straight: SoMa.) */
const SOMA = 1, ahead = (id, m, ring = 0) => page.evaluate(([id, m, ring]) => { const r = window.__fogMissions.places().filter((q) => q.mission === id)[ring].start; return { x: r.x - Math.sin(r.heading) * m, z: r.z + Math.cos(r.heading) * m, heading: r.heading, ring: r }; }, [id, m, ring]);

/** The heist, each frame: how high the land is under the boat, and how far the car is under the bridge's road. `dry()` says it. */
const watchHeist = () => page.evaluate(async () => {
  const { toBridge, modelHeight, DECK } = await import('/waterfront/heist/deck.mjs'), { ALCATRAZ_FRAME, alcatrazShore } = await import('/waterfront/heist/island.mjs');
  const W = window.__waterfront, w = window.__heist = { boat: 0, land: -99, rock: -99, deck: 0, low: 99 };
  window.__watch = () => {
    const info = window.__fogMissions.state().info, b = info?.boat, run = info?.run; if (!run || window.__fogMissions.state().phase !== 'live') return;
    if (b && (run.stage === 'out' || run.stage === 'away')) {
      w.boat++; w.land = Math.max(w.land, W.surfaceProbe([[b.x, b.z]])[0][0]);
      const [u, v] = ALCATRAZ_FRAME.toIsland(b.x, b.z); if (Math.abs(u) < 340 && Math.abs(v) < 190) w.rock = Math.max(w.rock, alcatrazShore(u, v));
    }
    if (run.stage === 'bridge') { const c = W.info().car, { t, c: side } = toBridge(c.x, c.z); if (t > DECK.south + 40 && t < DECK.north && Math.abs(side) < DECK.half + 6) { w.deck++; w.low = Math.min(w.low, c.y - modelHeight(t)); } }
  };
});
async function dry() {
  const w = await page.evaluate(() => { window.__watch = null; return window.__heist; });
  if (w.boat) check('the boat was never on land', w.land < 1 && w.rock <= 0.5, JSON.stringify([w.boat + ' frames', 'land ' + w.land.toFixed(2) + ' m', 'rocks ' + w.rock.toFixed(1)]));
  check('the car was never under the road of the bridge', w.deck > 100 && w.low > -1, JSON.stringify([w.deck + ' frames', 'lowest ' + w.low.toFixed(2) + ' m']));
}

// ---------------------------------------------------------------- what is played
const STEPS = {
  /** The mark on the city map, "Start now", the start card. */
  async map() {
    await page.keyboard.press('m'); await go(0.7);
    const spot = await page.evaluate(() => { const p = window.__fogMissions.places().find((q) => q.mission === 'getaway'), pg = window.__fogPlayground; pg.showOnMap({ x: p.start.x, z: p.start.z, k: 0.5 }); return p.start; });
    await go(0.4);
    const p = await page.evaluate((q) => window.__fogPlayground.map().project(q.x, q.z), spot);
    if (touch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
    await go(0.4); await picture('map');
    const card = await page.evaluate(() => document.getElementById('pg-map').innerText.replace(/\s+/g, ' '));
    check('the map shows the mission', /Getaway driver/.test(card) && /Lose 4 black cars!/.test(card));
    check('"Start now" is there', await press('#pg-map button', 'start now'));
    const s = await begins('getaway', true);
    check('it starts at its ring', Math.hypot(s.at[0] - spot.x, s.at[1] - spot.z) < 6, JSON.stringify(s.at));
    await go(4, 'stand', {}, at(-1.6)); await picture('getaway-stranger');
    await go(6, 'stand', {}, at(0.15)); await picture('getaway-go');
  },
  /** Four black cars, and a driver who fights back. */
  async fight() {
    if ((await st()).id !== 'getaway') { await page.evaluate(() => window.__fogMissions.play('getaway')); await begins('getaway'); }
    const s = await drives('getaway', 'fighting', { mph: 50 }, 200, { chased: '(m) => m.t > 7', beside: '(m) => m.info?.hits >= 1', out: '(m) => (m.info?.cars ?? []).includes("out")', 'cut-in': '(m) => m.info?.block === "cut"', spikes: '(m) => (m.info?.strips ?? []).length > 0', 'brake-check': '(m) => m.info?.block === "check"', flat: '(m) => m.info?.flat > 0', over: '(m) => m.phase === "over"' });
    check('a computer driver gets away', s.phase === 'result' && s.out?.won, JSON.stringify(s.out));
    await go(0.6); await picture('getaway-result');
    check('the result says the pay', /\$\d/.test(await words('#mission-result') ?? ''), (await words('#mission-result')) ?? 'no card');
    log('told', JSON.stringify(await told()));
  },
  /** "Next" on the result. */
  async next() {
    const label = await press('#mission-result button', '^next');
    check('"Next" is on the result', label, label ?? '');
    const s = await begins(label?.includes('Bomb') ? 'bomb' : 'robotaxi', true); log('next', JSON.stringify([s.id, s.at]));
  },
  /** The cab with a face, rammed until its battery is empty. */
  async robotaxi() {
    if ((await st()).id !== 'robotaxi') { await page.evaluate(() => window.__fogMissions.play('robotaxi')); await begins('robotaxi', true); }
    const s = await drives('robotaxi', 'tailing', { mph: 85 }, 260, { behind: '(m) => m.info?.far < 14 && m.t > 3', hit: '(m) => m.info?.hits >= 2', low: '(m) => m.info?.battery < 0.3' });
    check('a computer driver stops the robotaxi', s.phase === 'result' && s.out?.won, JSON.stringify(s.out));
    await go(0.6); await picture('robotaxi-result'); log('told', JSON.stringify(await told()));
  },
  /** Faster than 50, 60, 70: through the gates to the cake. */
  async bomb() {
    if ((await st()).id !== 'bomb') { await page.evaluate(() => window.__fogMissions.play('bomb')); await begins('bomb'); }
    await go(3, 'stand', {}, at(-2.6)); await picture('bomb-card'); await go(3, 'stand', {}, at(-1)); await picture('bomb-throw');
    const s = await drives('bomb', 'bold', { mph: 75 }, 170, { gate: '(m) => m.info?.gates >= 2', hot: '(m) => m.info?.burning', third: '(m) => m.stage === 2', over: '(m) => m.phase === "over"' });
    check('a computer driver keeps it above 70 to the end', s.phase === 'result' && s.out?.won, JSON.stringify(s.out));
    await go(0.6); await picture('bomb-result'); log('told', JSON.stringify(await told()));
  },
  /** Too slow: "Boom!", and "Retry" begins with the part that was lost. */
  async boom() {
    if ((await st()).phase === 'result') { await press('#mission-result .x'); await go(0.5); }
    await page.evaluate(() => window.__fogMissions.play('bomb')); await begins('bomb'); await go(8, 'stand', {}, LIVE);
    const s = await drives('bomb-slow', 'stand', {}, 40, { red: '(m) => m.info?.burning && m.info.fuse < 0.5', boom: '(m) => m.phase === "over"' });
    check('too slow is a loss', s.phase === 'result' && s.out && !s.out.won, JSON.stringify(s.out));
    check('"Retry" is the big button', /retry/i.test(await press('#mission-result button.main') ?? ''));
    await begins('bomb'); await go(8, 'stand', {}, LIVE); check('it runs again', (await st()).phase === 'live');
  },
  /** One button ends it, and nothing holds the player. */
  async stop() {
    if ((await st()).phase !== 'live') { await page.evaluate(() => window.__fogMissions.play('getaway')); await go(12, 'stand', {}, LIVE); }
    await go(3, 'bold', { mph: 40 }); const before = await wallet();
    await press('#mission-hud .stop'); await go(0.5, 'bold', { mph: 40 });
    const s = await st(); check('the × ends it at once', !s.id && !s.up?.result, JSON.stringify([s.id, s.phase]));
    check('leaving costs nothing', (await wallet()) === before, before);
    await go(4, 'bold', { mph: 40 }); const later = await st(); check('nothing else starts by itself', !later.id && later.mph > 15, later.mph + ' mph'); await picture('left');
  },
  /** Lost in the second part: "Retry" begins with that part, at its own speed. */
  async part() {
    if ((await st()).phase === 'result') { await press('#mission-result .x'); await go(0.5); }
    await page.evaluate(() => window.__fogMissions.play('bomb')); await begins('bomb');
    await go(70, 'bold', { mph: 75 }, '(m) => (m.phase === "live" && m.stage === 1) || m.phase === "over"'); const on = await st(), s = await drives('bomb-part', 'stand', {}, 40);
    check('it is lost in its second part', on.stage === 1 && s.out && !s.out.won && s.out.stage === 1, JSON.stringify([on.stage, s.out]));
    // (by its name: after a second loss the big button is the story's next chapter)
    await press('#mission-result button', 'retry'); await begins('bomb'); await go(8, 'stand', {}, LIVE); const r = await st();
    check('"Retry" begins with that part', r.stage === 1 && r.goal === 'Stay above 60!', JSON.stringify([r.stage, r.goal])); await picture('bomb-part');
  },
  /** Bay FM calls one out to whoever drives about, also on the way to a rider. */
  async offer() {
    if ((await st()).phase === 'result') { await press('#mission-result .x'); await go(0.5); }
    await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), home); await go(1);
    check('a rider waits', (await booked()) === 'pickup');
    const waited = await go(180, 'bold', { mph: 40 }, '(m) => m.up.offer'), s = await st(), text = await words('#mission-offer');
    check('the radio offers one, and it stands on the screen', s.up.offer && text, waited.toFixed(0) + ' s: ' + text); await picture('offer');
    const label = await press('#mission-offer'); await go(12, 'stand', {}, LIVE); const l = await st(); check('one press starts it', l.phase === 'live' && l.from === 'offer', JSON.stringify([label, l.id]));
    check('the rider has found another car', (await page.evaluate(() => window.__waterfront.info().phase ?? null)) === null);
  },
  /** Driving into the ring starts it: with nothing on, and on the way to a rider. Through it at speed: it is offered (not in the quiet minute after a mission), and one press starts it. */
  async ring() {
    // (it drives there: a ring does not start for a player who was put down beside it)
    const before = async (m, ring) => {
      if ((await st()).id) { await page.evaluate(() => window.__fogMissions.stop()); await go(0.5); }
      await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), await ahead('getaway', m, ring)); await go(0.6);
    };
    for (const waits of [false, true]) {
      await before(34);
      if (waits) check('a rider waits', (await booked()) === 'pickup'); else await picture('ring');
      await go(14, 'bold', { mph: 13 }, '(m) => Boolean(m.id)'); const q = await st(); check('the ring starts it' + (waits ? ' on the way to a rider' : ''), q.id === 'getaway' && q.from === 'ring', JSON.stringify([q.id, q.from]));
    }
    // (the quiet minute after a mission first: then a ring that they only drive through says nothing)
    const through = async () => { await before(150, SOMA); await go(14, 'bold', { mph: 50 }, '(m) => m.up.offer || Boolean(m.id)'); await go(1, 'bold', { mph: 50 }); return st(); };
    const soon = await through(); check('through it at speed in the quiet minute after a mission: no offer', soon.id === null && !soon.up.offer, soon.mph + ' mph');
    await go(62, 'stand', {}, '() => !window.__fogLoops.resting()');
    const q = await through(), text = await words('#mission-offer'); check('through it at speed: it is offered', q.id === null && q.up.offer && /Getaway/.test(text ?? ''), q.mph + ' mph: ' + text); await picture('ring-fast');
    await press('#mission-offer'); await go(12, 'stand', {}, LIVE); const l = await st(); check('and one press starts it there', l.id === 'getaway' && l.from === 'offer', JSON.stringify([l.id, l.from, l.at]));
  },
  /** The controller: X takes the offer (as it takes a rider), one short press of X in the mission ends nothing, and X held down ends it. */
  async pad() {
    if ((await st()).id) { await page.evaluate(() => window.__fogMissions.stop()); await go(0.5); }
    const x = (down) => page.evaluate((down) => window.__play.button(2, down), down), line = () => words('#hold-stop');
    await go(62, 'stand', {}, '() => !window.__fogLoops.resting()');
    await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), await ahead('getaway', 150, SOMA)); await go(0.6);
    // (the offer waits for a line of the radio that is on the screen: one thing at a time)
    await go(24, 'bold', { mph: 50 }, '(m) => Boolean(m.id) || (m.up.offer && document.getElementById("mission-offer").getClientRects().length > 0)'); await go(0.3, 'bold', { mph: 50 });
    const offer = await words('#mission-offer'); await picture('pad-offer');
    await x(true); await go(0.2, 'bold', { mph: 50 }); await x(false); await go(12, 'stand', {}, LIVE);
    const l = await st(); check('the controller\'s X takes the offer', l.id === 'getaway' && l.phase === 'live' && l.from === 'offer', JSON.stringify([offer, l.id, l.from]));
    await go(2, 'bold', { mph: 40 }); await x(true); await go(0.1, 'bold', { mph: 40 }); await x(false); await go(0.3, 'bold', { mph: 40 });
    const s = await st(), said = await line(); await picture('pad-line');
    check('one short press of it ends nothing, and says what to do', s.id === 'getaway' && said === 'Hold X to stop', JSON.stringify([s.id, said]));
    await go(3, 'bold', { mph: 40 }); check('the line goes again', !(await line()) && (await st()).id === 'getaway');
    await x(true); const held = await go(5, 'bold', { mph: 40 }, '(m) => !m.id'); await go(0.5, 'bold', { mph: 40 }); await x(false); await go(0.5, 'bold', { mph: 40 });
    const e = await st(); check('held down it ends the mission, and calls no rider', !e.id && !e.up?.result && (await page.evaluate(() => window.__waterfront.info().phase ?? null)) === null, held.toFixed(1) + ' s of the game, ' + e.mph + ' mph');
  },
  /** The purple line to a ring (what the results card of the ten-minute loop asks for when a mission cannot begin at once). */
  async guide() {
    if ((await st()).id) { await page.evaluate(() => window.__fogMissions.stop()); await go(0.5); }
    const from = await ahead('getaway', 150, SOMA), off = (p) => Math.hypot(p.x - from.ring.x, p.z - from.ring.z);
    await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), from); await go(0.6);
    const yes = await page.evaluate(() => window.__fogMissions.guide('getaway')); await go(1.5, 'bold', { mph: 30 });
    const [to, goal] = await page.evaluate(() => { const w = window.__fogPlayground.waypoint(), g = window.__fogPlayground.goal(); return [w && { x: w.x, z: w.z, name: w.name }, g && { ...g }]; });
    check('the purple line leads to its ring', yes && goal && to && off(to) < 3, JSON.stringify([to, goal])); await picture('guide');
    await go(30, 'bold', { mph: 30 }, `(m, i) => Math.hypot(i.car.x - ${from.ring.x}, i.car.z - ${from.ring.z}) < 42`); await go(12, 'bold', { mph: 13 }, '(m) => Boolean(m.id)'); const s = await st();
    check('and there it begins', s.id === 'getaway' && s.from === 'ring', JSON.stringify([s.id, s.from, s.at])); await go(1); await picture('guide-there');
    check('the line is gone', (await page.evaluate(() => window.__fogPlayground.goal()?.label ?? null)) === null);
  },
  /** The heist, from the pier over the bay and the bridge. `heist-ring`: from its ring; `heist-far`: asked for at the other end of the city. */
  async heist() {
    await watchHeist(); await page.evaluate(() => window.__fogMissions.play('heist')); await begins('heist', true);
    if (process.env.MPURL) { log('joins the lobby'); joinNow();
      for (let k = 0; k < 8; k++) { await go(1.5, 'heist'); await new Promise((r) => setTimeout(r, 1500)); const v = await st(), i = await page.evaluate(() => { const i = globalThis.__fogMultiplayer.info(); return { players: i.room?.players?.length, race: i.race?.phase ?? i.race, near: i.near, note: i.ui.note, room: i.room?.code }; }); log('with another driver online', JSON.stringify({ at: v.at, id: v.id, phase: v.phase, t: v.t, ...i }).slice(0, 1500)); }
      await picture('heist-online'); return; }
    const s = await drives('heist', 'heist', {}, 420, { pier: '(m) => m.t > 6', boat: '(m) => m.stage === 1 && m.info.run.t > 9', gold: '(m) => m.stage === 2 && m.info.run.crates.length >= 2', car: '(m) => m.stage === 3 && m.info.run.t > 4',
      hunted: '(m) => m.stage === 3 && m.info.hunters.some((h) => h.on && h.gap < 14)', bridge: '(m, i) => m.stage === 3 && i.car.z < -1900', over: '(m) => m.phase === "over"' });
    check('a computer driver gets the gold away', s.phase === 'result' && s.out?.won, JSON.stringify(s.out)); await go(0.6); await picture('heist-result'); log('told', JSON.stringify(await told())); await dry();
  },
  /** The bridge only, for a run with other hands (--hands keys, --hands thumbs --touch). */
  async 'heist-bridge'() {
    await watchHeist(); await page.evaluate(async () => { const { MISSIONS } = await import('/waterfront/missions/table.mjs'); window.__fogMissions.stop(); window.__fogMissions.test.run.begin(MISSIONS.find((r) => r.id === 'heist'), 0, { stage: 3 }); });
    await go(12, 'stand', {}, LIVE); const e = await drives('heist-bridge', 'heist', {}, 200, { deck: '(m, i) => i.car.z < -1900', over: '(m) => m.phase === "over"' });
    check('the bridge is driven to its end', e.out?.won, JSON.stringify(e.out)); await go(0.6); await picture('heist-bridge-result'); await dry();
  },
  /** Hard crashes into the rail of the bridge: the driver stays at the wheel, and the car that is put back stands on the deck and drives on. */
  async 'heist-rail'() {
    const begin = () => page.evaluate(async () => { const { MISSIONS } = await import('/waterfront/missions/table.mjs'); window.__fogMissions.stop(); window.__fogMissions.test.run.begin(MISSIONS.find((r) => r.id === 'heist'), 0, { stage: 3, retry: true }); });
    // (`c`: metres right of the middle of the bridge's road; the car's lane, where it is put back, is at 4.7)
    const now = () => page.evaluate(async () => { const { toBridge } = await import('/waterfront/heist/deck.mjs'), i = window.__waterfront.info(); return { mph: i.car.speed * 2.237, y: i.car.y, z: i.car.z, c: toBridge(i.car.x, i.car.z).c, out: Boolean(i.onFoot), body: i.walkingBody }; });
    const LANE = 4.7, DECK = 60, fast = '(m, i) => m.phase !== "live" || (i.car.y > 62 && i.car.x < -7400 && i.car.speed > 39)', crashes = [];
    // (the game throws nobody out before the body that walks is there)
    for (let n = 0; n < 40 && !(await now()).body; n++) await go(1, 'stand');
    check('the driver could be thrown out: the body that walks is loaded', (await now()).body, '');
    for (let n = 0; n < 6 && crashes.filter((c) => c.lost > 60).length < 2; n++) {
      if (n === 0 || (await st()).phase !== 'live' || (await now()).z < -2300) { await begin(); await go(12, 'stand', {}, LIVE); }
      await go(110, 'heist', { mph: 110 }, fast);
      if ((await st()).phase !== 'live') continue;
      const c = { from: 0, to: 999, y: 99, out: false }, look = (v) => { c.y = Math.min(c.y, v.y); c.out ||= v.out; };
      for (let i = 0; i < 25; i++) { await go(0.1, 'rail'); const v = await now(); c.from = Math.max(c.from, v.mph); c.to = Math.min(c.to, v.mph); look(v); }
      if (!crashes.length) await picture('heist-rail');
      // (it rolls out, is put back and drives on, up there)
      let on = 0; for (let i = 0; i < 20; i++) { await go(0.5, 'heist', { mph: 60 }); const v = await now(); on = Math.max(on, i > 8 && v.y > DECK ? v.mph : 0); look(v); }
      if (!crashes.length) await picture('heist-rail-after');
      crashes.push({ from: Math.round(c.from), lost: Math.round(c.from - c.to), y: Math.round(c.y), out: c.out, on: Math.round(on), phase: (await st()).phase });
    }
    // (in the street a hit that takes 45 mph at once throws the driver out: 60 and more in these two seconds and a half is always such a hit)
    check('two hard crashes into the far rail (over 60 mph lost)', crashes.filter((c) => c.lost > 60).length >= 2, JSON.stringify(crashes));
    check('the driver sits at the wheel and the car stays on the bridge, also when it is put back', crashes.length > 0 && crashes.every((c) => !c.out && c.y > DECK), JSON.stringify(crashes));
    check('and it drives on', crashes.length > 0 && crashes.every((c) => c.on > 25), JSON.stringify(crashes));
    // (R puts it back too: out of the lane first, so that a dead key shows)
    if ((await st()).phase !== 'live' || (await now()).y < DECK) { await begin(); await go(12, 'stand', {}, LIVE); }
    await go(110, 'heist', { mph: 60 }, '(m, i) => m.phase !== "live" || (i.car.y > 66 && i.car.x < -7400 && i.car.speed > 20)');
    await go(0.6, 'rail'); const off = await now(); await page.keyboard.press('r'); await go(1, 'stand'); const r = await now();
    check('R on the bridge puts it back into its lane, on the deck', Math.abs(off.c - LANE) > 1.5 && Math.abs(r.c - LANE) < 1 && r.y > DECK && !r.out, JSON.stringify({ off, r })); await picture('heist-rail-r');
  },
  /** Who stops on the bridge road is caught, and "Retry" begins there. */
  async 'heist-caught'() {
    await page.evaluate(async () => { const { MISSIONS } = await import('/waterfront/missions/table.mjs'); window.__fogMissions.stop(); window.__fogMissions.test.run.begin(MISSIONS.find((r) => r.id === 'heist'), 0, { stage: 3 }); });
    await go(12, 'stand', {}, LIVE); await go(9, 'heist'); const s = await drives('heist-caught', 'stand', {}, 60, { near: '(m) => m.bar > 0.5', caught: '(m) => m.phase === "over"' });
    check('who stops is caught', s.phase === 'result' && s.out && !s.out.won && s.out.stage === 3, JSON.stringify(s.out)); await go(0.6); await picture('heist-caught-result');
    await press('#mission-result button', '^Retry'); await go(12, 'stand', {}, LIVE); const l = await st(); check('"Retry" begins at the bridge', l.stage === 3 && l.phase === 'live', JSON.stringify([l.stage, l.goal, l.at]));
    const e = await drives('heist-bridge', 'heist', {}, 200, { hunted: '(m, i) => i.car.z < -1300 && m.info.hunters.some((h) => h.on && h.gap < 14)', deck: '(m, i) => i.car.z < -2300' }); check('and it can be won there', e.out?.won, JSON.stringify(e.out));
    await press('#mission-result .x'); await go(3); const b = await st(); check('the car is back on the streets', b.at[1] > -1100, JSON.stringify(b.at)); await picture('heist-after');
  },
  /** The screen of the boat only. */
  async 'heist-boat'() {
    await page.evaluate(async () => { const { MISSIONS } = await import('/waterfront/missions/table.mjs'); window.__fogMissions.stop(); window.__fogMissions.test.run.begin(MISSIONS.find((r) => r.id === 'heist'), 0, { stage: 1 }); });
    await go(12, 'stand', {}, LIVE); await go(7, 'heist'); await picture('heist-boat');
    const shown = await page.evaluate(() => ['#navcard', '#race-boost', '#touch [data-key="shift"]', '#touch [data-key="drift"]'].filter((q) => document.querySelector(q)?.getClientRects().length));
    check('no street map and no buttons of the car in the boat', !shown.length, shown.join(' '));
  },
  async 'heist-ring'() {
    await page.evaluate(() => window.__fogMissions.stop()); await go(0.5);
    await page.evaluate(() => { const r = window.__fogMissions.places().find((q) => q.mission === 'heist').start; window.__waterfront.placeCar(r.x - Math.sin(r.heading) * 34, r.z + Math.cos(r.heading) * 34, r.heading, 0); }); await go(0.6); await picture('heist-ring');
    await go(14, 'bold', { mph: 13 }, '(m) => Boolean(m.id)'); const q = await st(); check('its ring starts it', q.id === 'heist' && q.from === 'ring', JSON.stringify([q.id, q.from]));
    await go(12, 'stand', {}, LIVE); await go(5, 'heist'); await press('#mission-hud .stop'); await go(1); check('the × ends it', !(await st()).id);
  },
  async 'heist-far'() {
    await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 18), home); await go(1, 'bold', { mph: 40 });
    await page.evaluate(() => window.__fogMissions.play('heist', { from: 'loop' })); await go(12, 'stand', {}, LIVE); const s = await st();
    check('far from the pier the car is brought to the ring', Math.hypot(s.at[0] + 471, s.at[1] + 610) < 30, JSON.stringify(s.at));
    const e = await go(80, 'heist', {}, '(m) => m.stage === 1 || m.phase === "over"'); check('and there is time to get to the boat', (await st()).stage === 1, e.toFixed(0) + ' s'); await page.evaluate(() => window.__fogMissions.stop()); await go(1);
    const l = await st(); check('stopped in the boat, the car is on the street', Math.hypot(l.at[0] + 471, l.at[1] + 610) < 30, JSON.stringify(l.at));
  },
  /** Straight from the race into the chase, at speed (what the ten-minute loop asks for). */
  async loop() {
    if ((await st()).id) { await page.evaluate(() => window.__fogMissions.stop()); await go(0.5); }
    await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 18), { x: -3557.7, z: -1086.2, heading: -0.9 }); await go(1.2, 'bold', { mph: 45 });
    const yes = await page.evaluate(() => window.__fogMissions.play('getaway', { from: 'loop' })), before = await st(); await go(4, 'bold', { mph: 45 }, LIVE); const s = await st();
    check('right after the race it begins where the car is, and the car rolls on', yes && s.id === 'getaway' && s.phase === 'live' && s.mph > 15, JSON.stringify([before.mph, s.mph, s.at])); await picture('loop');
    const e = await drives('getaway-loop', 'fighting', { mph: 50 }, 170); check('the loop hears how it ended', !e.id || e.phase !== 'result', JSON.stringify(await told()));
  },
  /** Robot night as the story's next chapter (--chapter robot-night), begun with a rider aboard: they get out, it gets dark, and until it is light again nothing else is offered or told. Then the last race is. */
  async night() {
    if ((await st()).id) { await page.evaluate(() => window.__fogMissions.stop()); await go(0.5); }
    const phase = () => page.evaluate(() => window.__waterfront.guns.info().night.phase), next = () => page.evaluate(() => window.__fogMissions.nextChapter());
    check('Robot night is the next chapter', (await next()) === 'robot-night', await next());
    await page.evaluate((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), home); await go(1);
    check('a rider is aboard', await aboard());
    const yes = await page.evaluate(() => window.__fogMissions.play('robot-night', { from: 'story' })), waited = await go(12, 'stand', {}, '() => window.__waterfront.guns.info().night.phase !== "day"');
    check('it gets dark', yes && (await phase()) !== 'day', waited.toFixed(1) + ' s'); check('the rider is out', (await page.evaluate(() => window.__waterfront.info().phase ?? null)) === null);
    await go(12, 'bold', { mph: 40 }); await picture('night');
    await page.evaluate(() => { window.__beside = {}; window.__told = window.__fogStory?.info().said.length ?? 0; });
    const long = await go(230, 'bold', { mph: 40 }, `() => {
      const up = (q) => { const o = document.querySelector(q); return o && o.getClientRects().length ? o.textContent.trim() : null; }, B = window.__beside, night = window.__waterfront.guns.info().night.phase;
      if (night === 'dusk' || night === 'night') {
        for (const q of ['#mission-offer', '#sticky-next', '#mission-card', '#mission-result']) { const t = up(q); if (t && !B[q]) B[q] = t; }
        const said = window.__fogStory?.info().said ?? []; if (said.length > window.__told) B['a voice'] = said.at(-1).text;
      }
      return night === 'day';
    }`);
    check('it is light again', (await phase()) === 'day', long.toFixed(0) + ' s'); check('nothing else was offered or told in the dark', !Object.keys(await page.evaluate(() => window.__beside)).length, JSON.stringify(await page.evaluate(() => window.__beside)));
    check('the last race is the next chapter', (await next()) === 'last-race', await next());
    const s = await go(70, 'bold', { mph: 40 }, '(m) => m.up.offer'), text = await words('#mission-offer'); check('and it is offered', (await st()).up.offer && /Dax|race/i.test(text ?? ''), s.toFixed(0) + ' s: ' + text); await picture('last-race');
  },
};
const steps = (arg('steps') ?? 'map,fight,next,robotaxi,bomb,boom,part,stop,offer,ring,pad,guide,loop').split(',');
for (const step of steps) {
  log('---', step);
  try { await STEPS[step](); } catch (error) { check(step, false, String(error).slice(0, 200)); await picture('broken-' + step).catch(() => {}); await page.evaluate(() => window.__fogMissions.stop()).catch(() => {}); }
}
const perf = await page.evaluate(() => window.__fogLoops.info().perf?.missions ?? null);
log('cost of the missions a frame', JSON.stringify(perf)); if (errors.length) log('errors', errors.length + '\n' + [...new Set(errors)].slice(0, 10).join('\n'));
if (sound) {
  // (a line that was cut off before it began is not heard)
  const lines = (await page.evaluate(() => window.__lines)).filter((l) => l.to > l.from); for (const l of lines) log('  heard', l.from.toFixed(1), 'to', l.to.toFixed(1) + ' s', l.mission ? `${l.mission} ${l.phase} ${l.t?.toFixed(1)}${l.phase === 'card' && l.seat !== null ? ', ' + l.seat + ' in the seat' : ''}` : '-', l.file);
  const both = lines.filter((l) => lines.some((o) => o !== l && o.from <= l.from && o.to > l.from + 0.1));
  // (Robot night has no lines, and the others are silent in the dark: a play of it alone may be without a voice)
  check('voices are heard', (lines.length > 0 || steps.every((step) => step === 'night')) && lines.every((l) => l.heard), lines.length + ' lines'); check('never two at a time', !both.length, both.map((l) => l.file).join(', '));
  const again = lines.filter((l, i) => l.mission && lines.slice(i + 1).some((o) => o.file === l.file && o.play === l.play && o.t - l.t < 60));
  check('nobody says the same words twice within a minute of a play', !again.length, again.map((l) => l.file).join(', '));
}
const seenBy = await page.evaluate(() => window.__play.camera);
check('the camera never stood in a car', seenBy.bad === 0, `${seenBy.bad} of ${seenBy.frames} frames` + seenBy.first.map((l) => '\n    ' + l).join(''));
check('the page threw nothing', !errors.some((e) => e.startsWith('pageerror')));
writeFileSync(out + '/report.json', JSON.stringify({ size: [width, height], touch, checks, pictures, errors: [...new Set(errors)], perf }, null, 1));
const bad = checks.filter((c) => !c.ok); log(`${checks.length - bad.length} of ${checks.length} passed` + (bad.length ? ': ' + bad.map((c) => c.name).join('; ') : ''));
await browser.close(); await server?.close();
process.exit(bad.length ? 1 : 0);
