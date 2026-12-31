#!/usr/bin/env node
// Real Safari on a hosted Mac visits built sites by turns, each visit with graphics programs that the machine has never seen, like a new player's
// (safari-waits-page.js writes a number into them). How long does the page wait for Safari's graphics process, for what, and what does that
// process do then? (Issue 909: Safari gives the graphics up after 15 s.)
//   sudo safaridriver --enable
//   MINUTES=80 node scripts/qa/waterfront/safari-waits.mjs "main=/path/to/site" "limit=/path/to/site" ...
// Only on a hosted machine: it ends Safari and opens its window. All of it goes to the log. HANDS=1, or a machine where the driver finds no
// Safari: it opens Safari by the system's `open`, and the page asks for its scripts itself.
import { spawn, execFile, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveDir } from '../../serve-waterfront.mjs';

const PORT = 4175, VISIT_S = Number(process.env.VISIT_S) || 300, PLAYS_S = Number(process.env.PLAYS_S) || 125, READ_MS = 2000, MINUTES = Number(process.env.MINUTES) || 80, LEAST_MIN = Number(process.env.LEAST_MIN) || 6, TRY = Boolean(process.env.TRY);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (file, args, ms = 20000) => { try { return execFileSync(file, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: ms, maxBuffer: 5e7 }).toString(); } catch (error) { return error.stdout?.toString() ?? ''; } };
const later = (file, args, ms = 15000) => new Promise((done) => execFile(file, args, { timeout: ms, maxBuffer: 5e7 }, (_, out, said) => done(String(out || said || ''))));
const s = (ms) => (ms / 1000).toFixed(1);
const ASIDE = 'until its answer'; // (safari-waits-page.js names a picture so that is opened while the page goes on)

/** The heaviest way down in each thread of a `sample` text: [thread, readings, names from the outside to the inside]. */
export function heavyWays(text) {
  const threads = [];
  let stack = null;
  for (const line of text.split('\n')) {
    if (/^(Total number in stack|Sort by top of stack|Binary Images)/.test(line)) break;
    const head = /^\s*(\d+) (Thread_\S+.*)$/.exec(line);
    if (head) { const root = { col: -1, n: Number(head[1]), name: head[2].trim(), kids: [] }; threads.push(root); stack = [root]; continue; }
    const row = /^([\s+!:|]*)(\d+) (.+?)(?:  \(in ([^)]*)\).*)?$/.exec(line);
    if (!row || !stack) continue;
    const node = { col: row[1].length, n: Number(row[2]), name: row[3].trim() + (row[4] ? ` (${row[4]})` : ''), kids: [] };
    while (stack.at(-1).col >= node.col) stack.pop();
    stack.at(-1).kids.push(node); stack.push(node);
  }
  return threads.map((root) => {
    const names = [];
    for (let at = root; at.kids.length;) { at = at.kids.reduce((a, b) => (b.n > a.n ? b : a)); if (at.n * 3 < root.n) break; names.push(at.name); }
    return [root.name, root.n, names];
  });
}
const IDLE = /^(mach_msg2?(_overwrite)?_trap|__workq_kernreturn|__psynch_cvwait|kevent_(id|qos)|semaphore_(timed)?wait_trap|__semwait_signal|start_wqthread|__select|__sigsuspend)/;
/** What the graphics process does now, in a few lines: the threads that work, and those of WebGL and of drawing also when they wait. */
function saidBySample(text) {
  const ways = heavyWays(text).map(([thread, n, names]) => ({ thread, n, names, idle: IDLE.test(names.at(-1) ?? ''), ours: /GraphicsContextGL|RenderingBackend|ANGLE|Metal|WebGL/i.test(thread + names.join(' ')) }));
  return ways.filter(({ idle, ours }) => !idle || ours).sort((a, b) => a.idle - b.idle).slice(0, 6).map(({ thread, names, idle }) => `${idle ? 'waits' : 'works'}: ${thread.slice(0, 70)}: ${names.slice(-12).map((name) => name.replace(/\(.*?\)(?= \()|<.*>/g, '').slice(0, 62)).join(' > ')}`);
}

/** The processes that matter: the page with the most memory, and Safari's graphics. MB held in memory (rss) and all that is theirs (footprint). */
function memory(full, chrome = false) {
  const rows = run('ps', ['-axww', '-o', chrome ? 'pid=,rss=,command=' : 'pid=,rss=,comm=']).split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean).map(([, pid, rss, name]) => ({ pid: Number(pid), rss: Math.round(rss / 1024), name }));
  const most = (what) => rows.filter(({ name }) => what.test(name)).sort((a, b) => b.rss - a.rss)[0] ?? null, its = chrome ? { page: most(/--type=renderer/), chip: most(/--type=gpu-process/) } : { page: most(/WebKit\.WebContent/), chip: most(/WebKit\.GPU/) };
  if (full) for (const p of Object.values(its)) if (p) {
    const text = run('sudo', ['-n', 'footprint', String(p.pid)]), mb = (name) => { const m = new RegExp(name + ':\\s*([\\d.]+) (\\w+)').exec(text); return m ? Math.round(m[1] * ({ KB: 1 / 1024, GB: 1024 }[m[2]] ?? 1)) : null; };
    p.all = mb('phys_footprint'); p.peak = mb('phys_footprint_peak');
  }
  return its;
}
const machine = () => run('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level', 'kern.memorystatus_level', 'vm.swapusage']).trim().split('\n').join(' | ').replace(/\s+/g, ' ').replace(/total = \S+ | \(encrypted\)|free = \S+/g, '').trim();

/** Metal keeps the graphics programs that it has made in folders of this name, one for each process that draws. (Only looked at: when a study emptied
 *  them all, the system's own programs crashed and Safari gave no session any more.) */
const stores = () => run('sudo', ['-n', 'find', '/private/var/folders', '-maxdepth', '8', '-type', 'd', '-name', 'com.apple.metal*', '-prune', '-print'], 60000).split('\n').filter((folder) => /WebKit|Safari/i.test(folder))
  .map((folder) => ({ folder, kb: Number(run('sudo', ['-n', 'du', '-sk', folder]).split(/\s/)[0]) || 0 }));
const stored = () => { const list = stores(); return `${list.reduce((sum, { kb }) => sum + kb, 0)} KB in ${list.length} folders`; };

async function endSafari() {
  if (hands) { run('osascript', ['-e', 'quit app "Safari"'], 15000); await sleep(2000); }
  run('pkill', ['-x', 'Safari']);
  for (let i = 0; i < 32 && run('pgrep', ['-x', 'Safari']).trim(); i++) { if (i === 20) run('pkill', ['-9', '-x', 'Safari']); await sleep(250); }
  for (let i = 0; i < 20 && run('pgrep', ['-f', 'com.apple.WebKit.GPU']).trim(); i++) await sleep(250); // (its helpers go by themselves)
}
let driver = null, port = 0, ports = 0, ends = true, hands = Boolean(process.env.HANDS);
const wd = async (method, route, body) => {
  const r = await fetch(route.startsWith('http') ? route : `http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(90000) });
  const answer = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(`${method} ${route}: ${r.status} ${JSON.stringify(answer).slice(0, 420)}`);
  return answer.value;
};
/** A session with Safari. A machine that has just begun may need some tries. */
async function openSafari(most) {
  let ended = false;
  for (let tries = 1; ; tries++) {
    const from = Date.now();
    try {
      if (!driver) {
        port = 4725 + (ports++ % 200); driver = spawn('safaridriver', ['-p', String(port)], { stdio: 'inherit' });
        for (let i = 0; ; i++) { try { await wd('GET', '/status'); break; } catch (error) { if (i > 40) throw error; await sleep(250); } }
      }
      const session = '/session/' + (await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId;
      if (tries > 1) { ends = ended; console.log(`  a session at try ${tries}; ${ends ? 'Safari was ended before it' : 'Safari was left running, and so it will be between two visits'}`); }
      return session;
    } catch (error) {
      console.log(`  no session after ${s(Date.now() - from)} s: ${String(error).slice(0, 460)}\n    there: ${run('ps', ['-axo', 'pid=,etime=,pcpu=,comm=']).split('\n').filter((row) => /Safari|WebKit|webinspectord|MTLCompiler/.test(row)).map((row) => row.trim().replace(/\/.*\//, '')).join(', ')}`);
      if (tries === 1) picture('no session');
      driver?.kill(); driver = null;
      if (tries >= most) throw error;
      ended = tries % 2 === 1; if (ended) await endSafari();
      await sleep(4000);
    }
  }
}
/** A session with Chrome on the same Mac: its pictures come from Metal, too. (A machine without it: its visits are left out.) */
let chrome = null;
async function openChrome() {
  if (chrome?.missing) throw Error('no Chrome here');
  try {
    if (!chrome) {
      const at = 4500 + Math.floor(Math.random() * 200), folder = process.env.CHROMEWEBDRIVER;
      chrome = { door: `http://127.0.0.1:${at}`, driver: spawn(folder ? path.join(folder, 'chromedriver') : 'chromedriver', [`--port=${at}`], { stdio: 'inherit' }).on('error', (error) => console.log(`  ${error}`)) };
      for (let i = 0; ; i++) { try { await wd('GET', `${chrome.door}/status`); break; } catch (error) { if (i > 40) throw error; await sleep(250); } }
    }
    const args = ['--window-size=1280,860', '--window-position=0,0', '--no-first-run', '--no-default-browser-check', '--ignore-gpu-blocklist', '--use-angle=metal', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'];
    const session = `${chrome.door}/session/${(await wd('POST', `${chrome.door}/session`, { capabilities: { alwaysMatch: { browserName: 'chrome', 'goog:chromeOptions': { args } } } })).sessionId}`;
    await wd('POST', `${session}/goog/cdp/execute`, { cmd: 'Emulation.setFocusEmulationEnabled', params: { enabled: true } }).catch((error) => console.log(`  its window may not be in front: ${String(error).slice(0, 160)}`));
    return session;
  } catch (error) { if (!chrome?.worked) { chrome?.driver?.kill(); chrome = { missing: true }; } throw error; }
}
const byHand = () => { hands = true; console.log('  Safari gives no session here: from now on it is opened by hand, and the page asks for its scripts itself'); return null; };
/** The page's POSTs: each brings the answer to the last script and stays open until the next one is there. */
function byPost(server) {
  const [serve] = server.listeners('request'), orders = [], given = new Map();
  let page = null, ids = 0;
  const hand = () => { if (!page || !orders.length) return; const { id, script, ...its } = orders.shift(), res = page; page = null; given.set(id, its); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id, script })); };
  server.removeAllListeners('request');
  server.on('request', async (req, res) => {
    if (req.url !== '/__study') return serve(req, res);
    let text = ''; for await (const part of req) text += part;
    const said = JSON.parse(text || 'null'), its = given.get(said?.id);
    if (!said) { for (const { done } of given.values()) done(null); given.clear(); } // (a page that has just begun)
    else { given.delete(said.id); if (said.error) its?.fail(Error(said.error)); else its?.done(said.value); }
    page = res; res.on('close', () => { if (page === res) page = null; }); hand();
  });
  return (script) => new Promise((done, fail) => { orders.push({ id: ++ids, script, done, fail }); setTimeout(() => fail(Error('the page has said nothing for 90 s')), 90000).unref(); hand(); });
}
/** The screen as a line of text in the log: PICTURE name data (nobody has to download a file to see it). */
function picture(name) {
  const file = path.join(os.tmpdir(), 'screen.jpg');
  run('screencapture', ['-x', '-t', 'jpg', file]); run('sips', ['-Z', '900', '-s', 'formatOptions', '45', file]);
  try { console.log(`PICTURE ${name.replace(/\s/g, '-')} ${readFileSync(file).toString('base64')}`); } catch { console.log('  (no picture of the screen)'); }
}

const READ = `
  const ask = (f) => { try { return f() ?? null; } catch (e) { return null; } };
  const dialog = document.getElementById('game-recovery'), body = document.body?.classList, study = window.__study;
  return JSON.stringify({ at: Math.round(performance.now()), hidden: document.hidden, mode: ask(() => window.__waterfrontStatus().mode), shown: Boolean(body?.contains('city-shown')), pending: ask(() => window.__fcStartArea.info().pending),
    says: dialog?.open ? document.getElementById('recovery-message').textContent : null, buttons: dialog?.open ? [...dialog.querySelectorAll('button, a')].filter((n) => n.offsetParent).map((n) => n.textContent.trim()) : null,
    marks: ask(() => window.__fcLoad.info().detail.marks.map(([n, t]) => [n, Math.round(t)])), graphics: ask(() => window.__fcLoad.info().detail.gpu), long: study?.long.length ?? 0, gaps: study?.gaps ?? null, told: study?.told ?? null, photo: study?.shown ?? null, pace: study?.pace ?? null, still: study?.still ?? null,
    air: ask(() => { const { level, pixelRatio, textureGate, steps, lastMedian } = window.__airPerf.info(); return { level, pixelRatio, steps, lastMedian, waiting: textureGate?.waiting, forced: textureGate?.forced }; }), revision: document.querySelector('meta[name="fogcity-revision"]')?.content ?? null });`;

// (In a trial: a worker like the game's, which stands still for 1.5 s.)
const TRIAL_WORKER = `const url = URL.createObjectURL(new Blob(['onmessage = async ({ data }) => { const out = await createImageBitmap(data, { resizeWidth: 2, resizeHeight: 2 }), until = performance.now() + 1500; while (performance.now() < until); postMessage({ out }, [out]); };'], { type: 'text/javascript' })), own = new Worker(url);
  URL.revokeObjectURL(url); own.onmessage = ({ data }) => window.__study.told.push(['the trial worker sent a picture', data.out.width]); own.postMessage(new ImageData(4, 4)); return true;`;

/** What the system wrote about it: Safari's own words when it gives the graphics process up, and what that process complained of. */
function systemLog(since) {
  const words = ['GPUProcess', 'RemoteGraphicsContextGL', 'RemoteRenderingBackend', 'IOGPU', 'Insufficient Memory', 'memorystatus'].map((word) => `eventMessage CONTAINS "${word}"`).concat(['unresponsive', 'timed out', 'GPU Timeout', 'command buffer', 'context lost'].map((word) => `eventMessage CONTAINS[c] "${word}"`)).join(' OR ');
  const text = run('sudo', ['-n', 'log', 'show', '--style', 'compact', '--start', since, '--predicate', `(${words}) AND (process CONTAINS "WebKit" OR process CONTAINS "Safari" OR process == "kernel")`], 90000);
  const seen = new Map();
  for (const line of text.split('\n').slice(1)) { const what = line.replace(/^\S+ \S+\s+/, '').replace(/0x[0-9a-f]+/gi, '0x').replace(/\d{3,}/g, 'N').slice(0, 300); if (what.trim()) seen.set(what, { n: (seen.get(what)?.n ?? 0) + 1, last: line.slice(11, 23) }); }
  const rank = (what) => (/unresponsive|terminat|exited|crash|timed out|Timeout|lost/i.test(what) ? 0 : /adding another exec|MEMORYSTATUS_CMD/.test(what) ? 2 : 1);
  for (const [what, { n, last }] of [...seen].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].n - a[1].n).slice(0, 24)) console.log(`  log ${n} times, last ${last}: ${what}`);
  if (!seen.size) console.log('  the system log says nothing about it');
}

let plain = false;
async function visit(n, { name, dir, query, page, browser }, calm = false) { // (calm: nobody looks into the graphics process or counts its memory during the visit)
  console.log(`\n==== visit ${n}: ${name}${query} (${new Date().toISOString().slice(11, 19)} UTC)`);
  const inChrome = browser === 'chrome', byself = hands && !inChrome, number = plain ? 0 : 1e6 + Math.floor(Math.random() * 7e6);
  if (ends) await endSafari();
  console.log(`  the programs' number ${number}; Metal's store for Safari ${stored()}; machine ${machine()}`);
  const began = new Date(), since = new Date(began - began.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' '), chips = new Set(), pages = new Set(), peak = { page: 0, chip: 0 };
  let session = null, server = null, post = null, end = 'time was up', state = null, study = null, whole = null, last = '', asked = 0, looked = 0, looks = 0, told = '';
  const js = async (script) => { asked = Date.now(); try { return await (post ? post(script) : wd('POST', `${session}/execute/sync`, { script, args: [] })); } finally { asked = 0; } };
  // Nobody answers for three seconds: who works on this machine, and what does the graphics process do?
  const watch = setInterval(() => { if (asked && Date.now() - asked >= 3000 && looked !== asked && looks < 6 && !calm && !inChrome) { looked = asked; void look(); } }, 500);
  const look = async () => {
    looks++;
    const at = Date.now(), file = path.join(os.tmpdir(), `look-${n}-${looks}.txt`);
    const busy = (await later('ps', ['-Aro', 'pcpu=,comm='])).split('\n').filter((row) => row.trim()).slice(0, 7).map((row) => row.trim().replace(/^(\S+)\s+.*\//, '$1 ')).join(', '), chip = memory(false).chip?.pid;
    const said = chip ? await later('sudo', ['-n', 'sample', String(chip), '1', '5', '-mayDie', '-file', file], 40000) : 'no graphics process';
    let lines = []; try { lines = saidBySample(readFileSync(file, 'utf8')); } catch (error) { lines = [`no sample: ${error.code ?? error}, ${said.trim().replace(/\s+/g, ' ').slice(0, 160)}`]; }
    console.log(`  LOOK ${looks} (${new Date(at).toISOString().slice(11, 19)}): ${looked ? `the page is silent for ${s(at - looked)} s` : 'a trial'}; processor: ${busy}${lines.map((line) => `\n    ${line}`).join('')}`);
  };
  try {
    if (inChrome) { session = await openChrome(); chrome.worked = true; } else if (!hands) session = await openSafari(5).catch(byHand);
    if (session) await wd('POST', `${session}/window/rect`, { x: 0, y: 0, width: 1280, height: 860 }).catch(() => {});
    writeFileSync(path.join(dir, 'index.html'), page.replace('const NUMBER = 0;', `const NUMBER = ${number};`).replace('const HANDS = false;', `const HANDS = ${byself};`).replace('const SHOT = false;', `const SHOT = ${!calm && /^(zero|fixed|four)$/.test(name)};`));
    const door = PORT + (byself ? n : 0), address = `http://127.0.0.1:${door}/${query}`; // (by hand Safari keeps what a site stored: a door of its own for each visit)
    server = await serveDir(dir, door); if (byself) post = byPost(server);
    const from = Date.now(); let pressed = false;
    if (byself) run('open', ['-F', '-a', 'Safari', address]); else await wd('POST', `${session}/url`, { url: address });
    for (let i = 0; Date.now() - from < VISIT_S * 1000; i++) {
      if (!pressed) pressed = await js("const b = document.querySelector('#intro.choosing #early-race'); if (b) b.click(); return Boolean(b) || Boolean(document.querySelector('#world canvas'));");
      state = JSON.parse(await js(READ)) ?? state ?? {};
      const its = memory(i % 4 === 0 && !calm, inChrome), marks = state.marks ?? [];
      for (const [key, p] of Object.entries(its)) if (p?.all) peak[key] = Math.max(peak[key], p.all, p.peak ?? 0);
      if (its.chip) chips.add(its.chip.pid); if (its.page) pages.add(its.page.pid);
      const line = `mode ${state.mode}${state.shown ? ' shown' : ''}${state.hidden ? ' HIDDEN' : ''}${state.pending ? ' rest pending' : ''} mark ${marks.at(-1)?.join(' ') ?? '-'}`;
      if (line !== last || JSON.stringify(state.told) !== told) console.log(`  ${((Date.now() - from) / 1000).toFixed(0).padStart(3)} s page ${its.page?.rss ?? '-'}/${its.page?.all ?? '-'} chip ${its.chip?.rss ?? '-'}/${its.chip?.all ?? '-'} (${its.chip?.pid ?? 'gone'}) | ${line} | waits ${state.long}, silences ${(state.gaps ?? []).filter(([, ms]) => ms >= 3000).map(([at, ms]) => `${s(ms)} at ${s(at)}`).join(', ') || 'none'}${state.told?.length ? ` | told ${JSON.stringify(state.told).slice(0, 300)}` : ''}`);
      last = line; told = JSON.stringify(state.told);
      if (TRY && n === 1 && i === 1) { await look(); picture('visit 1'); await js(TRIAL_WORKER); }
      if (state.says) { end = `it says "${state.says}" with ${JSON.stringify(state.buttons)}`; break; }
      if (marks.some(([mark]) => mark === 'full-world-done')) { whole ??= Date.now(); if (state.photo ? state.at - state.photo > PLAYS_S * 1000 : Date.now() - whole > 60000) { end = `the game stood for ${s(state.at - (state.photo ?? state.at))} s after the photo`; break; } }
      await sleep(READ_MS);
    }
    study = JSON.parse(await js('return JSON.stringify(window.__study?.check() ?? null);'));
    // (one picture of the game, in lines of 60,000 letters: PICTURE name-with-its-size part/parts data)
    const [size, data] = String(await js("return window.__shot ?? '';").catch(() => '')).split(' '), parts = data?.match(/.{1,60000}/g) ?? [];
    parts.forEach((part, k) => console.log(`PICTURE ${name}-${n}-${size} ${k + 1}/${parts.length} ${part}`));
    const its = memory(true, inChrome);
    console.log(`  at the end: page ${its.page?.all ?? '-'} MB (at most ${its.page?.peak ?? '-'}), graphics ${its.chip?.all ?? '-'} MB (at most ${its.chip?.peak ?? '-'}); Metal's store for Safari ${stored()}; programs with the number ${study?.numbered?.[0]}, without ${study?.numbered?.[1]}; of ${study?.checked} programs refused ${study?.refused}${study?.why ? `: ${study.why}` : ''}`);
    if (study?.refused && !plain) { plain = true; console.log('  A PROGRAM WAS REFUSED: from now on the texts stay as they are, and only the first visit of each site is like a new player\'s.'); }
    if (state?.says && !followed.has(name)) {
      // What does a player do now? The button. Does the game come again?
      followed.add(name); const again = Date.now(); let back = null, drives = null;
      await js("document.getElementById('retry-game').click(); return true;");
      while (Date.now() - again < 120000) {
        await sleep(2500); await js("document.querySelector('#intro.choosing #early-race')?.click(); return true;").catch(() => {});
        back = JSON.parse(await js(READ).catch(() => 'null')) ?? back;
        if (!drives && back?.mode === 'driver' && back.shown) { drives = Date.now(); console.log(`  after "Try again": the player drives ${s(drives - again)} s later, ${JSON.stringify(back.air)}`); }
        if (back?.says) { console.log(`  after "Try again": it says "${back.says}" again, ${s(Date.now() - again)} s later`); break; }
      }
      if (!drives) console.log(`  after "Try again": nobody drives, ${JSON.stringify(back).slice(0, 300)}`);
    }
  } catch (error) { end = `fault: ${String(error).slice(0, 300)}`; }
  clearInterval(watch);
  const marks = state?.marks ?? [], at = (mark) => { const t = marks.find(([one]) => one === mark)?.[1]; return t ? s(t) : '-'; };
  console.log(`  marks: ${marks.map(([mark, t]) => `${mark} ${s(t)}`).join(', ')}`);
  console.log(`  graphics of the page: ${JSON.stringify(state?.graphics)}, ${JSON.stringify(state?.air)}, revision ${state?.revision?.slice(0, 9)}, told ${JSON.stringify(state?.told ?? []).slice(0, 900)}`);
  const long = study?.long ?? [], stands = long.filter(([call]) => !call.endsWith(ASIDE)), aside = long.filter(([call]) => call.endsWith(ASIDE)), most = (list, count) => [...list].sort((a, b) => b[2] - a[2]).slice(0, count);
  if (aside.length) console.log(`  pictures that were opened beside the page for over 1 s: ${aside.length}; ${most(aside, 3).map(([, from, ms]) => `${s(ms)} s at ${s(from)}`).join(', ')}`);
  for (const [call, from, ms, sent, where] of most(stands, 16).sort((a, b) => a[1] - b[1])) console.log(`  WAIT ${s(ms)} s at ${s(from)} in ${call}; sent since the last answer ${JSON.stringify(sent)}; after mark ${where?.mark}; photo ${where?.photo}`);
  const kinds = study?.kinds ?? [];
  console.log(`  programs that met another kind of picture (Metal makes them again): ${kinds.reduce((sum, [, , n]) => sum + n, 0)}; ${kinds.filter(([, , n]) => n > 2).map(([from, to, n, kind]) => `${n} at ${s(from)}${to - from > 100 ? ` to ${s(to)}` : ''} (${kind})`).join('; ').slice(0, 1800)}`);
  console.log(`  its workers: pictures opened ${study?.worker?.done} of ${study?.worker?.asked}, longest ${s(study?.worker?.most ?? 0)} s; stood still for over 1 s: ${(study?.worker?.still ?? []).map(([from, ms]) => `${s(ms)} at ${s(from)}`).join(', ') || 'never'}`);
  console.log(`  silences over 1 s: ${(study?.gaps ?? state?.gaps ?? []).map(([from, ms]) => `${s(ms)} at ${s(from)}`).join(', ') || 'none'}`);
  console.log(`  time in calls of 8 ms and more: ${Object.entries(study?.by ?? {}).sort((a, b) => b[1].ms - a[1].ms).slice(0, 12).map(([call, { n: times, ms, most }]) => `${call} ${times} times ${s(ms)} s, longest ${s(most)}`).join('; ')}; pictures opened by the page ${JSON.stringify(study?.bitmaps)}`);
  if (session) await wd('DELETE', session).catch(() => {});
  server?.closeAllConnections?.(); server?.close?.();
  if (!inChrome) systemLog(since);
  for (const folder of [path.join(os.homedir(), 'Library/Logs/DiagnosticReports'), '/Library/Logs/DiagnosticReports']) try {
    for (const file of readdirSync(folder)) if (statSync(path.join(folder, file)).mtimeMs > began.getTime()) { console.log(`  report ${file}`); if (/WebKit|Safari|Jetsam/i.test(file)) console.log('    ' + readFileSync(path.join(folder, file), 'utf8').replace(/\s+/g, ' ').slice(0, 1200)); }
  } catch { /* (no such folder) */ }
  const longest = stands.reduce((a, b) => (b[2] > a[2] ? b : a), ['no call', 0, 0]), silent = (study?.gaps ?? state?.gaps ?? []).reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]), lost = (state?.told ?? []).filter(([kind]) => kind === 'webglcontextlost').map(([, t]) => s(t));
  const pace = study?.pace ?? state?.pace ?? [], half = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
  console.log(`  pictures a second: ${pace.map(([t, n]) => `${n} to ${t}`).join(', ')}`);
  const change = (state?.told ?? []).find(([kind]) => kind === 'look'), after = change ? (study?.gaps ?? state?.gaps ?? []).filter(([from]) => from >= change[1] - 1500 && from < change[1] + 25000).reduce((sum, [, ms]) => sum + ms, 0) : 0;
  const calmFrom = ((change?.[1] ?? 0) + 20000) / 1000, later5 = change ? pace.filter(([t]) => t >= calmFrom + 5).map(([, n]) => n) : [], before5 = change ? pace.filter(([t]) => t * 1000 <= change[1] && t * 1000 > (state?.photo ?? 0) + 10000).map(([, n]) => n) : [];
  // (Chrome's page does not wait for its graphics process: there a stop is a time without a picture.)
  const stills = study?.still ?? state?.still ?? [], noPicture = change ? stills.filter(([from, ms]) => from + ms >= change[1] && from < change[1] + 25000).reduce((most, [, ms]) => Math.max(most, ms), 0) : 0;
  console.log(`  times without a picture, 1 s and more: ${stills.filter(([, ms]) => ms >= 1000).map(([from, ms]) => `${s(ms)} at ${s(from)}`).join(', ').slice(0, 900) || 'none'}`);
  const row = { n, name, noPicture, before: half(before5), pace: later5.length > 4 ? half(later5) : 0, wait: longest[2], silent: silent[1], after, lost: lost.length, says: Boolean(state?.says), text: `${n}. ${name}${calm ? ' (nobody looks)' : ''}: ${end}; photo gone at ${s(state?.photo ?? 0)}; ${change ? `the look changed at ${s(change[1])} (${change[2]}), ${s(change[1] - (state?.photo ?? 0))} s after the photo, then silent for ${s(after)} s in the 25 s after it, longest time without a picture ${s(noPicture)} s` : 'the look did not change'}; built ${at('built')}, playable ${at('playable')}, full world ${at('full-world-done')}; longest wait ${s(longest[2])} s in ${longest[0]}${longest[3] ? ` (links open ${longest[3].open})` : ''}; longest silence ${s(silent[1])} s at ${s(silent[0])}; graphics lost ${lost.join(', ') || 'never'}; pictures a second before the change ${half(before5)}, from 20 s after it on ${later5.length > 4 ? half(later5) : '-'}; most: page ${peak.page} MB, graphics ${peak.chip} MB; graphics processes ${chips.size}, pages ${pages.size}` };
  console.log('  ' + row.text);
  return row;
}

/** The real site as a player gets it. Nothing of ours is in its page but a counter of its pictures, put in from outside when the page is there. */
const LIVE = process.env.LIVE_SITE || 'https://fogcity.fun/';
const COUNTER = `if (window.__seen) return true;
  const seen = window.__seen = { shown: null, still: [], pace: [], steps: [], lost: [] }; let last = performance.now(), five = last, n = 0;
  addEventListener('webglcontextlost', () => seen.lost.push(Math.round(performance.now())), true);
  requestAnimationFrame(function each() {
    const now = performance.now(); requestAnimationFrame(each); n++;
    if (seen.shown === null && document.body.classList.contains('city-shown')) seen.shown = Math.round(now);
    if (now - last >= 1000) seen.still.push([Math.round(last), Math.round(now - last)]);
    if (now - five >= 5000) { seen.pace.push([Math.round(now / 1000), Math.round(n / (now - five) * 10000) / 10]); five = now; n = 0; }
    last = now;
  });
  setInterval(() => { try {
    const { level, step, raised, pixelRatio } = window.__airPerf.info(), { msaa, ao } = window.__look.settings;
    const is = level + ', step ' + step + (raised ? ' up' : '') + ', smoothing ' + msaa + ', shade ' + (ao && ao.on ? ao.samples : 0) + ', pixel ratio ' + pixelRatio;
    if (seen.steps.at(-1)?.[1] !== is) seen.steps.push([Math.round(performance.now()), is]);
  } catch (e) { /* (the game is not there yet) */ } }, 1000);
  return true;`;
async function live(n, { name, browser }) {
  console.log(`\n==== visit ${n}: ${name}, ${LIVE} as a player gets it (${new Date().toISOString().slice(11, 19)} UTC)`);
  const inChrome = browser === 'chrome', began = new Date(), since = new Date(began - began.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ');
  let session = null, state = {}, seen = { shown: null, still: [], pace: [], steps: [], lost: [] }, end = 'time was up', pressed = false;
  if (ends && !inChrome) await endSafari();
  try {
    session = inChrome ? await openChrome() : await openSafari(3); if (inChrome) chrome.worked = true;
    const js = (script) => wd('POST', `${session}/execute/sync`, { script, args: [] }), from = Date.now();
    await wd('POST', `${session}/window/rect`, { x: 0, y: 0, width: 1280, height: 860 }).catch(() => {});
    await wd('POST', `${session}/url`, { url: `${LIVE}?mute=1&mp=0&board=0&analytics=off` });
    while (Date.now() - from < VISIT_S * 1000) {
      await js(COUNTER);
      if (!pressed) pressed = await js("const b = document.querySelector('#intro.choosing #early-race'); if (b) b.click(); return Boolean(b) || Boolean(document.querySelector('#world canvas'));");
      state = JSON.parse(await js(READ)) ?? state; seen = JSON.parse(await js('return JSON.stringify(window.__seen);')) ?? seen;
      if (state.says) { end = `it says "${state.says}" with ${JSON.stringify(state.buttons)}`; break; }
      if (seen.shown !== null && state.at - seen.shown > PLAYS_S * 1000) { end = `the game stood for ${s(state.at - seen.shown)} s after the photo`; break; }
      await sleep(READ_MS);
    }
  } catch (error) { end = `fault: ${String(error).slice(0, 300)}`; }
  if (session) await wd('DELETE', session).catch(() => {});
  if (!inChrome) systemLog(since);
  const shown = seen.shown ?? Infinity, stills = seen.still.filter(([from, ms]) => from + ms > shown), longest = stills.reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]);
  console.log(`  marks: ${(state.marks ?? []).map(([mark, t]) => `${mark} ${s(t)}`).join(', ')}\n  graphics of the page: ${JSON.stringify(state.graphics)}\n  its steps: ${seen.steps.map(([t, is]) => `${s(t)} ${is}`).join(' | ')}`);
  console.log(`  pictures a second: ${seen.pace.map(([t, k]) => `${k} to ${t}`).join(', ')}\n  times without a picture, 1 s and more: ${seen.still.map(([from, ms]) => `${s(ms)} at ${s(from)}`).join(', ') || 'none'}`);
  const text = `${n}. ${name}: ${end}; revision ${state.revision?.slice(0, 9)}; photo gone at ${s(seen.shown ?? 0)}; at the end ${seen.steps.at(-1)?.[1]}; longest time without a picture after the photo ${longest[1] ? `${s(longest[1])} s, ${s(longest[0] - shown)} s after it` : 'under 1 s'}; graphics lost ${seen.lost.map(s).join(', ') || 'never'}`;
  console.log('  ' + text);
  return { n, name, noPicture: longest[1], before: 0, pace: 0, wait: 0, silent: 0, after: 0, lost: seen.lost.length, says: Boolean(state.says), text };
}

const followed = new Set();
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (!process.env.GITHUB_ACTIONS) { console.error('Only on a hosted machine: this ends Safari.'); process.exit(1); }
  const sites = process.argv.slice(2).map((text) => { const [, name, dir, query] = /^([^=]+)=([^?]+)(\?.*)?$/.exec(text), [folder, its = 'whole'] = dir.split('#'), [part, browser = 'safari'] = its.split('@'); const level = /^\?auto=(\w+)$/.exec(query ?? '')?.[1] ?? ''; return { name, dir: folder, part, browser, level, query: level ? '' : query ?? '' }; });
  // The page's own part goes in front of all scripts of each site.
  const part = readFileSync(new URL('./safari-waits-page.js', import.meta.url), 'utf8');
  for (const site of sites) {
    if (site.dir === 'live') continue;
    const text = readFileSync(path.join(site.dir, 'index.html'), 'utf8'), head = text.indexOf('<head>');
    if (head < 0) throw Error(`${site.name}: no <head> in its page`);
    site.page = `${text.slice(0, head + 6)}<script>${part.replace(/<\/script/g, '<\\/script').replace("const PART = 'whole';", `const PART = '${site.part}';`).replace("const LEVEL = '';", `const LEVEL = '${site.level}';`)}</script>${text.slice(head + 6)}`;
    for (const place of ['const NUMBER = 0;', 'const HANDS = false;', 'const SHOT = false;', `const PART = '${site.part}';`, `const LEVEL = '${site.level}';`]) if (!site.page.includes(place)) throw Error(`the page part has no place for ${place}`);
  }
  spawn('caffeinate', ['-dimsu', '-t', String(MINUTES * 60 + 1200)], { stdio: 'ignore' }).on('error', () => {}).unref(); // (a screen that sleeps shows no pictures)
  const first = Date.now(), session = hands ? null : await openSafari(4).catch(byHand);
  if (session) { await wd('DELETE', session).catch(() => {}); console.log(`Safari gives a session after ${s(Date.now() - first)} s`); }
  { // (The first look into a process reads the names of all the system's libraries, for longer than a visit has: it is done before the first visit.)
    const began = Date.now(), file = '/tmp/first-look.txt', said = await later('sudo', ['-n', 'sample', String(memory(false).chip?.pid ?? process.pid), '1', '5', '-mayDie', '-file', file], 150000);
    let size = 0; try { size = statSync(file).size; } catch { /* the line says so */ }
    console.log(`the first look into a process took ${s(Date.now() - began)} s: ${size ? 'there' : said.trim().replace(/\s+/g, ' ').slice(0, 160)}`);
  }
  const start = Date.now(), rows = [];
  for (let n = 0; Date.now() - start < (MINUTES - LEAST_MIN) * 60000 || n < sites.length; n++) {
    // (The first round is looked at, the others are left alone. The live site is opened once: only then is it a first visit.)
    const again = sites.filter(({ dir }) => dir !== 'live'), site = n < sites.length ? sites[n] : again[(n - sites.length) % again.length];
    if (!site) break;
    rows.push(await (site.dir === 'live' ? live : visit)(n + 1, site, n >= sites.length));
  }
  console.log('\n==== all visits\n' + rows.map(({ text }) => text).join('\n'));
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
  for (const name of new Set(sites.map((site) => site.name))) { const its = rows.filter((row) => row.name === name); console.log(`${name}: ${its.length} visits, graphics lost in ${its.filter(({ lost }) => lost).length}, the player saw words in ${its.filter(({ says }) => says).length}; pictures a second before the change ${middle(its.map(({ before }) => before).filter(Boolean))}, after it ${middle(its.map(({ pace }) => pace).filter(Boolean))}; longest time without a picture in the 25 s after the change: middle ${s(middle(its.map(({ noPicture }) => noPicture)))} s, most ${s(Math.max(0, ...its.map(({ noPicture }) => noPicture)))} s; silent after the change of the look: middle ${s(middle(its.map(({ after }) => after)))} s, most ${s(Math.max(0, ...its.map(({ after }) => after)))} s; longest wait in one call: middle ${s(middle(its.map(({ wait }) => wait)))} s, most ${s(Math.max(0, ...its.map(({ wait }) => wait)))} s; longest silence: middle ${s(middle(its.map(({ silent }) => silent)))} s, most ${s(Math.max(0, ...its.map(({ silent }) => silent)))} s`); }
  driver?.kill(); chrome?.driver?.kill(); process.exit(0);
}
