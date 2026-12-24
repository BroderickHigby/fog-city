// Starts the small race again and again in Safari's engine and looks at its song: does it stand still, does the game's own watch wake it, and does the page
// answer afterwards? A page that does not answer for 25 s: the stacks of its process, and the next start.
//   node repeat-race.mjs <site url> <minutes> <seconds a start>
//   ... <site folder> <minutes> <seconds a start>: serves it itself; SONG_KB=40 sends the song at 40 kB a second, SONG_RANGES=1 answers questions for a part of it.
import { webkit, chromium, devices } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
let site = process.argv[2]; const minutes = Number(process.argv[3]), seconds = Number(process.argv[4]), began = Date.now(), engine = process.env.ENGINE === 'chromium' ? chromium : webkit;
if (!/^http/.test(site)) {
  const root = path.resolve(site), KB = Number(process.env.SONG_KB ?? 0), ranges = process.env.SONG_RANGES === '1';
  const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', mp3: 'audio/mpeg', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml' };
  http.createServer(async (q, a) => {
    let file = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!file.startsWith(root)) return a.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return a.writeHead(404).end();
    const type = TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream', size = fs.statSync(file).size, song = type === 'audio/mpeg' && size > 2e6;
    const part = song && ranges && /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''), from = part ? Number(part[1]) : 0, to = part && part[2] ? Number(part[2]) : size - 1;
    a.writeHead(part ? 206 : 200, { 'content-type': type, 'content-length': to - from + 1, ...(song && ranges ? { 'accept-ranges': 'bytes' } : {}), ...(part ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) });
    if (!song || !KB) return fs.createReadStream(file, { start: from, end: to }).pipe(a);
    const fd = fs.openSync(file, 'r'); let gone = false; q.on('close', () => { gone = true; }); a.on('close', () => { gone = true; });
    for (let at = from; at <= to && !gone;) { const n = Math.min(KB * 100, to - at + 1), b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, at); at += n; if (!a.write(b)) await new Promise((r) => { a.once('drain', r); a.once('close', r); }); await new Promise((r) => setTimeout(r, 100)); }
    fs.closeSync(fd); a.end();
  }).listen(4178, '127.0.0.1');
  site = 'http://127.0.0.1:4178/';
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), SLOW = {}, within = (ms, p) => Promise.race([p, sleep(ms).then(() => SLOW)]);
const say = (...a) => console.log('RESULT', ...a);
const sh = (cmd) => { try { return execSync(cmd, { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return String(e.stdout ?? ''); } };
const WATCH = () => {
  const log = (window.__song = []), note = (it, what) => { if (log.length < 300) log.push(`${(performance.now() / 1000).toFixed(1)} ${what} t=${it.currentTime.toFixed(2)} ready=${it.readyState} net=${it.networkState} held=${it.buffered.length ? it.buffered.end(it.buffered.length - 1).toFixed(0) : 0}`); };
  const { play, pause } = HTMLMediaElement.prototype; window.__players = new Set(); window.__wakes = 0;
  HTMLMediaElement.prototype.play = function () { if (!window.__players.has(this)) { window.__players.add(this); for (const n of ['playing', 'waiting', 'stalled', 'error', 'pause', 'seeked']) this.addEventListener(n, () => note(this, n)); } return play.call(this); };
  HTMLMediaElement.prototype.pause = function () { window.__wakes++; note(this, 'WAKE'); return pause.call(this); };
  let at = -1, since = 0; window.__stood = 0;
  setInterval(() => { const p = [...window.__players][0]; if (!p) return; const now = performance.now(); if (p.currentTime !== at) { at = p.currentTime; since = now; } else window.__stood = Math.max(window.__stood, (now - since) / 1000); }, 250);
};
const STATE = () => ({ screen: document.body?.dataset.screen, mph: Number(document.getElementById('speed')?.textContent ?? 0), song: [...(window.__players ?? [])].map((p) => +p.currentTime.toFixed(1))[0] ?? null, wakes: window.__wakes, stood: +window.__stood?.toFixed(1), log: window.__song });
const all = { starts: 0, stood: 0, wakes: 0, hangs: 0 };
for (let n = 1; Date.now() - began < minutes * 60000; n++) {
  const t0 = Date.now(), at = () => ((Date.now() - t0) / 1000).toFixed(1), browser = await engine.launch({ headless: false, ...(engine === chromium ? { executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--mute-audio', '--enable-unsafe-swiftshader'] } : {}) });
  const page = await (await browser.newContext({ ...devices['iPhone 15 landscape'], deviceScaleFactor: 1 })).newPage();
  let last = null, tapped = false, shots = 0, hung = null, due = 0, seen = 0; all.starts++;
  page.on('crash', () => say(n, 'the page crashed at', at()));
  await page.addInitScript(WATCH);
  try {
    await page.goto(new URL('race/', site).href, { waitUntil: 'commit', timeout: 60000 });
    while (Date.now() - t0 < seconds * 1000 || (due && Date.now() - due < 12000)) {
      const s = await within(25000, page.evaluate(STATE).catch((e) => ({ error: e.message })));
      if (s === SLOW) { hung = 'a question'; break; }
      if (s.screen === 'title' && !tapped) { tapped = true; await within(20000, page.locator('#go').tap().catch(() => {})); }
      if (s.wakes > seen) { seen = s.wakes; due = Date.now(); }
      last = s;
      if ((due && Date.now() - due > 1000 && shots < 3 * seen) || (s.mph >= 20 && !shots)) { shots++; if (await within(25000, page.screenshot({ timeout: 60000 }).catch(() => {})) === SLOW) { hung = 'a picture'; break; } }
      await sleep(500);
    }
  } catch (e) { say(n, 'ERROR', e.message.split('\n')[0]); }
  all.wakes += last?.wakes ?? 0; if (last?.stood >= 3) all.stood++;
  say(n, hung ? `HANG at ${at()} s, asked for ${hung}` : `fine, ${at()} s`, JSON.stringify({ ...last, log: undefined }), hung || last?.wakes ? '\n  ' + (last?.log ?? []).slice(-14).join('\n  ') : '');
  if (hung) {
    all.hangs++;
    for (const pid of sh("ps -eo pid,args | grep WebKitWebProcess | grep -v grep | awk '{print $1}'").split('\n').filter(Boolean)) {
      console.log(`STACKS of ${pid}`); const look = (more, s, lines) => sh(`sudo -E timeout ${s} gdb -p ${pid} -batch ${more} -ex "set pagination off" -ex "set print frame-arguments none" -ex "thread 1" -ex "bt 60" -ex "thread apply all -s bt 16" 2>&1 | grep -vE "^\\[New|^warning|^Reading|^Download" | cut -c1-170 | head -${lines}`);
      console.log(look('-iex "set debuginfod enabled off"', 100, 1100)); if (all.hangs === 1) console.log('WITH NAMES\n' + look('-iex "set debuginfod enabled on"', 240, 1100));
      if (all.hangs > 1) break;
    }
  }
  await within(10000, browser.close().catch(() => {}));
  sh('pkill -9 -f WebKitWebProcess; pkill -9 -f MiniBrowser');
  if (all.hangs >= 3) break;
}
say('all', JSON.stringify(all));
process.exit(0);
