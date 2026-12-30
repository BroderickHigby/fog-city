#!/usr/bin/env node
// Visits of real Safari on this Mac to built sites WITHOUT its driver (which does not find Safari on GitHub's Intel Macs): the page itself says every
// two seconds how it is and gets its orders with the answer (press Start race, press the button after lost graphics). Beside it the memory of
// Safari's processes, until the graphics are lost or the whole city has stood for a while (issue 909). All of it goes to the log.
//   node scripts/qa/waterfront/safari-by-hand.mjs "before=/path/to/site" "now=/path/to/site?quality=low" ...     one visit each, in this order
//   OPEN="command" opens another browser with the address, LOSE_S=60 takes the graphics away after that time (tries of this script)
// Never on a computer that somebody uses: it opens and ends Safari.
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

const PORT = 4175, VISIT_S = Number(process.env.VISIT_S) || 360, STANDS_S = Number(process.env.STANDS_S) || 45, QUIET_S = 75, { OPEN } = process.env, LOSE_S = Number(process.env.LOSE_S) || Infinity;
const visits = process.argv.slice(2).map((text) => { const [, name, dir, query] = /^([^=]+)=([^?]+)(\?.*)?$/.exec(text); return { name, dir, query: query ?? '' }; });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (file, args, ms = 20000) => { try { return execFileSync(file, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: ms, maxBuffer: 5e7 }).toString(); } catch (error) { return error.stdout?.toString() ?? ''; } };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.jpg': 'image/jpeg', '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

/** Runs in the page, before everything else. */
function inPage() {
  const send = window.fetch.bind(window), told = [], at = () => Math.round(performance.now());
  // (as with a driver: the start is the Ferry Building, and the game keeps the moments of its start)
  Object.defineProperty(navigator, 'webdriver', { get: () => true });
  for (const kind of ['webglcontextlost', 'webglcontextrestored']) addEventListener(kind, (e) => { told.push([kind.slice(5), at(), e.statusMessage || '']); }, true);
  addEventListener('error', (e) => { told.push(['error', at(), String(e.message).slice(0, 160)]); });
  for (const name of ['warn', 'error']) { const say = console[name]; console[name] = (...a) => { if (told.length < 60) told.push([name, at(), a.map(String).join(' ').slice(0, 200)]); say.apply(console, a); }; }
  let chip = null, frames = 0;
  (function frame() { frames++; requestAnimationFrame(frame); })();
  const ask = (f) => { try { return f() ?? null; } catch (e) { return 'fault: ' + String(e).slice(0, 60); } };
  const state = () => {
    const dialog = document.getElementById('game-recovery'), body = document.body?.classList;
    chip ??= ask(() => { const gl = document.createElement('canvas').getContext('webgl2'), known = gl?.getExtension('WEBGL_debug_renderer_info'); return gl ? gl.getParameter(known?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : 'no WebGL 2'; });
    return { at: at(), chip, frames, hidden: document.hidden, menu: Boolean(document.querySelector('#intro.choosing #early-race')), mode: ask(() => window.__waterfrontStatus().mode), shown: Boolean(body?.contains('city-shown')),
      says: dialog?.open ? document.getElementById('recovery-message').textContent : null, buttons: dialog?.open ? [...dialog.querySelectorAll('button, a')].filter((n) => n.offsetParent).map((n) => n.textContent.trim()) : null,
      marks: ask(() => window.__fcLoad.info().detail.marks.map(([n, t]) => [n, Math.round(t)])), told, revision: document.querySelector('meta[name="fogcity-revision"]')?.content ?? null,
      air: ask(() => { const { level, pixelRatio, textureGate } = window.__airPerf.info(); return { level, pixelRatio, held: textureGate?.held, evictedMB: textureGate?.evictedMB }; }) };
  };
  setTimeout(async function turn() {
    const order = await send('/__said', { method: 'POST', body: JSON.stringify(state()) }).then((r) => r.json()).catch(() => null);
    if (order?.press) document.querySelector('#intro.choosing #early-race')?.click();
    if (order?.again) document.getElementById('retry-game')?.click();
    if (order?.lose) document.querySelector('#world canvas')?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    setTimeout(turn, 2000);
  }, 1000);
}

/** The built site, with inPage() in its first page, and an ear for what the page says. */
function serve(dir, port, heard) {
  const root = path.resolve(dir);
  const server = createServer((req, res) => {
    if (req.method === 'POST') { let text = ''; req.on('data', (d) => { text += d; }); req.on('end', () => { let order = {}; try { order = heard(JSON.parse(text)) ?? {}; } catch { /* (half a message) */ } res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(order)); }); return; }
    let file = path.join(root, decodeURIComponent(req.url.split('?')[0])), size = 0;
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    try { if (statSync(file).isDirectory()) file = path.join(file, 'index.html'); size = statSync(file).size; } catch { res.writeHead(404); return res.end(); }
    const headers = { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
    if (file === path.join(root, 'index.html')) { res.writeHead(200, headers); return res.end(readFileSync(file, 'utf8').replace(/<head>/i, () => `<head><script>(${inPage})()</script>`)); }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? ''), start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    res.writeHead(range ? 206 : 200, { ...headers, 'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
    if (!size) return res.end();
    createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}

/** The processes that matter: the page with the most memory, and Safari's graphics. MB held in memory (rss) and all that is theirs, packed or on the disk too (footprint). */
function memory(full) {
  const rows = run('ps', ['-axo', 'pid=,rss=,comm=']).split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean).map(([, pid, rss, name]) => ({ pid: Number(pid), rss: Math.round(rss / 1024), name }));
  const most = (what) => rows.filter(({ name }) => what.test(name)).sort((a, b) => b.rss - a.rss)[0] ?? null, its = { page: most(/WebKit\.WebContent/), chip: most(/WebKit\.GPU/) };
  if (full) for (const p of Object.values(its)) if (p) {
    const text = run('sudo', ['-n', 'footprint', String(p.pid)]), mb = (name) => { const m = new RegExp(name + ':\\s*([\\d.]+) (\\w+)').exec(text); return m ? Math.round(m[1] * ({ KB: 1 / 1024, GB: 1024 }[m[2]] ?? 1)) : null; };
    p.all = mb('phys_footprint'); p.peak = mb('phys_footprint_peak'); p.kinds = text;
  }
  return its;
}
const machine = () => run('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level', 'kern.memorystatus_level', 'vm.swapusage']).trim().split('\n').join(' | ').replace(/\s+/g, ' ').replace(/ \(encrypted\)/, '');

/** A small picture of the screen, as text in the log (the log is all that comes home from a hosted machine). */
function picture(name) {
  const file = path.join(os.tmpdir(), name);
  run('screencapture', ['-x', file + '.png']);
  run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '35', '-Z', '640', file + '.png', '--out', file + '.jpg']);
  try { for (const part of readFileSync(file + '.jpg').toString('base64').match(/.{1,3000}/g)) console.log(`PICTURE ${name} ${part}`); } catch { console.log('  no picture: nobody may look at this screen'); }
}
/** What the system wrote about it: processes that it ended for want of memory, and what the graphics process complained of. */
function systemLog(since) {
  const text = run('sudo', ['-n', 'log', 'show', '--style', 'compact', '--start', since, '--predicate', '(process CONTAINS "WebKit" AND (messageType == 16 OR messageType == 17)) OR eventMessage CONTAINS[c] "GPU Timeout" OR eventMessage CONTAINS "Insufficient Memory" OR eventMessage CONTAINS[c] "command buffer" OR eventMessage CONTAINS[c] "context lost" OR (eventMessage CONTAINS[c] "jetsam" AND eventMessage CONTAINS "WebKit")'], 90000), seen = new Map();
  for (const line of text.split('\n').slice(1)) { const what = line.replace(/^\S+ \S+\s+\S+\s+/, '').replace(/0x[0-9a-f]+/gi, '0x').replace(/\d{3,}/g, 'N').slice(0, 260); if (what.trim() && !/not memory-managed|CONVERT_MEMLIMIT|coalition/.test(what)) seen.set(what, { n: (seen.get(what)?.n ?? 0) + 1, last: line.slice(11, 23) }); }
  const rank = (what) => (/command buffer|Timeout|Insufficient|lost|kill/i.test(what) ? 0 : 1);
  for (const [what, { n, last }] of [...seen].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].n - a[1].n).slice(0, 25)) console.log(`  log ${n} times, last ${last}: ${what}`);
}
async function ends() { if (OPEN) return; run('osascript', ['-e', 'quit app "Safari"'], 15000); await sleep(3000); run('pkill', ['-x', 'Safari']); await sleep(3000); }

if (!OPEN) spawn('caffeinate', ['-dimsu', '-t', '3600'], { stdio: 'ignore' }).on('error', () => {}).unref(); // (a screen that sleeps shows no pictures)
const summary = [];
for (const [i, { name, dir, query }] of visits.entries()) {
  const began = new Date(), since = new Date(began - began.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' '), port = PORT + i;
  console.log(`\n==== visit ${i + 1}: ${name}${query} (${began.toISOString().slice(11, 19)} UTC), before it: ${machine()}`);
  let state = null, spoke = 0, pressed = 0, again = 0, order = {}, end = 'time was up', whole = 0, drives = 0, last = '', story = '', loads = 0, lost = false;
  const peak = { page: 0, chip: 0 }, chips = new Set(), pages = new Set();
  // (a port of its own for each visit: Safari then knows nothing of the visits before)
  const server = await serve(dir, port, (said) => { if (state && said.at < state.at) loads++; state = said; spoke = Date.now(); if (said.menu && !(said.shown && said.mode === 'driver')) { pressed ||= Date.now(); return { press: true }; } const now = order; order = {}; return now; });
  const address = `http://127.0.0.1:${port}/${query}`, from = Date.now(), s = () => (Date.now() - from) / 1000;
  const child = OPEN ? spawn('bash', ['-c', `${OPEN} '${address}'`], { stdio: 'ignore', detached: true }) : null;
  if (!OPEN) run('open', ['-F', '-a', 'Safari', address]);
  for (let n = 0; s() < VISIT_S; n++) {
    await sleep(2000);
    const its = memory(n % 3 === 0), marks = Array.isArray(state?.marks) ? state.marks.filter(([mark]) => /got-world|city|rest|full|first|drive|tables/.test(mark)) : [];
    for (const [key, p] of Object.entries(its)) if (p?.all) peak[key] = Math.max(peak[key], p.all, p.peak ?? 0);
    if (its.chip) chips.add(its.chip.pid); if (its.page) pages.add(its.page.pid);
    if (n === 6 && !state) { console.log('  the page has said nothing for 14 s'); picture(`${i + 1}-${name}-silent`); }
    if (!state) { if (s() > 60) { end = 'the page never spoke'; break; } continue; }
    if (state.mode === 'driver' && state.shown && !drives) { drives = Date.now(); console.log(`  the car drives ${((drives - pressed) / 1000).toFixed(1)} s after the press`); picture(`${i + 1}-${name}-drives`); }
    if (s() > LOSE_S && !lost && !again) { lost = true; order = { lose: true }; }
    const line = `mode ${state.mode}${state.shown ? ' shown' : ''}${state.hidden ? ' HIDDEN' : ''} mark ${marks.at(-1)?.join(' ') ?? '-'}`;
    if (n % 3 === 0 || line !== last) console.log(`  ${s().toFixed(0).padStart(3)} s page ${its.page?.rss ?? '-'}${its.page?.all ? `/${its.page.all}` : ''} chip ${its.chip?.rss ?? '-'}${its.chip?.all ? `/${its.chip.all}` : ''} (${its.chip?.pid ?? 'gone'}) machine ${machine()} | ${line}, ${state.frames} pictures`);
    last = line;
    if (Date.now() - spoke > QUIET_S * 1000) { end = `the page has said nothing for ${QUIET_S} s`; break; }
    if (state.says && !again) {
      console.log(`  ${s().toFixed(0)} s: the page says "${state.says}" with ${JSON.stringify(state.buttons)}; page ${its.page?.all ?? its.page?.rss} MB, graphics ${its.chip?.all ?? its.chip?.rss} MB; said ${JSON.stringify(state.told).slice(0, 2500)}`);
      console.log(`  marks: ${(state.marks ?? []).map?.(([mark, t]) => `${mark} ${(t / 1000).toFixed(1)}`).join(', ')}; ${JSON.stringify(state.air)}`);
      picture(`${i + 1}-${name}-stopped`);
      end = `${state.says} (${(state.at / 1000).toFixed(0)} s after the page was opened)`; again = Date.now(); order = { again: true }; drives = 0; whole = 0; story = '; after the button: nobody drives'; await sleep(6000); continue;
    }
    if (again && drives > again && story.endsWith('nobody drives')) story = `; after the button the player drives ${((drives - again) / 1000).toFixed(0)} s later`;
    if (again && state.says && drives > again) { story += `, then it says "${state.says}" again after ${((Date.now() - again) / 1000).toFixed(0)} s`; break; }
    if (marks.some(([mark]) => mark === 'full-world-done')) { whole ||= Date.now(); if (Date.now() - whole > STANDS_S * 1000) { if (again) story += ', the whole city stood'; else end = 'the whole city stood'; break; } }
  }
  const its = memory(true), at = (mark) => { const t = Array.isArray(state?.marks) && state.marks.find(([n]) => n === mark)?.[1]; return t ? (t / 1000).toFixed(0) : '-'; };
  for (const key of ['page', 'chip']) if (its[key]?.kinds) for (const row of its[key].kinds.split('\n').filter((r) => /\d+ [KMG]B/.test(r)).slice(0, 8)) console.log(`  ${key}: ${row.replace(/\s+/g, ' ').trim().slice(0, 120)}`);
  console.log(`  draws with ${state?.chip}; ${JSON.stringify(state?.air)}; revision ${state?.revision?.slice(0, 9)}; said ${JSON.stringify(state?.told ?? []).slice(0, 1800)}`);
  console.log(`  marks: ${(state?.marks ?? []).map?.(([mark, t]) => `${mark} ${(t / 1000).toFixed(1)}`).join(', ')}`);
  picture(`${i + 1}-${name}-end`);
  summary.push(`${i + 1}. ${name}${query}: ${end} (rest asked ${at('rest-asked')}, full world ${at('full-world')}, done ${at('full-world-done')}); most: page ${peak.page} MB, graphics ${peak.chip} MB; graphics processes ${chips.size}, pages ${pages.size}, loaded again ${loads}${story}`);
  console.log('  ' + summary.at(-1));
  await ends(); if (child) { try { process.kill(-child.pid); } catch { /* (gone) */ } }
  server.close(); server.closeAllConnections();
  if (!OPEN) systemLog(since);
  for (const folder of [path.join(os.homedir(), 'Library/Logs/DiagnosticReports'), '/Library/Logs/DiagnosticReports']) try {
    for (const file of readdirSync(folder)) if (/WebKit|Safari|Jetsam/i.test(file) && statSync(path.join(folder, file)).mtimeMs > began.getTime()) console.log(`  report ${file}: ${readFileSync(path.join(folder, file), 'utf8').replace(/\s+/g, ' ').slice(0, 1200)}`);
  } catch { /* (no such folder) */ }
  if (end === 'the page never spoke' && !summary.some((line) => !/never spoke/.test(line)) && summary.length > 1) { console.log('  Safari does not come to the page here: given up'); break; }
}
console.log('\n==== all visits\n' + summary.join('\n'));
process.exit(0);
