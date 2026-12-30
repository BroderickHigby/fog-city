#!/usr/bin/env node
// Visits of real Safari on this Mac to built sites, with the memory of Safari's processes, until the graphics are lost or the whole city has
// stood for a minute (issue 909: a hosted Mac with 7 GB lost the graphics while the rest of the city came). All of it goes to the log.
//   sudo safaridriver --enable
//   node scripts/qa/waterfront/safari-visits.mjs "before=/path/to/site" "now=/path/to/site?quality=low" ...     one visit each, in this order
// Never on a computer that somebody uses: it opens a Safari window.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serveDir } from '../../serve-waterfront.mjs';

const PORT = 4175, DRIVER = 4725, VISIT_S = Number(process.env.VISIT_S) || 240, STANDS_S = 45, READ_MS = 2000;
const visits = process.argv.slice(2).map((text) => { const [, name, dir, query] = /^([^=]+)=([^?]+)(\?.*)?$/.exec(text); return { name, dir, query: query ?? '' }; });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (file, args, ms = 20000) => { try { return execFileSync(file, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: ms, maxBuffer: 5e7 }).toString(); } catch (error) { return error.stdout?.toString() ?? ''; } };
const driver = spawn('safaridriver', ['-p', String(DRIVER)], { stdio: 'inherit' });
async function wd(method, route, body) {
  const r = await fetch(`http://127.0.0.1:${DRIVER}${route}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(90000) });
  const answer = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(`${method} ${route}: ${r.status} ${JSON.stringify(answer).slice(0, 1500)}`);
  return answer.value;
}

/** Opens Safari. On a machine where nobody has ever opened it the driver may wait for it in vain: then it is opened and closed by hand once, and
 *  the service through which the driver finds it begins anew. */
async function openSafari() {
  for (let i = 0; ; i++) {
    try { return '/session/' + (await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })).sessionId; } catch (error) {
      console.log(`  Safari does not open (try ${i + 1}): ${String(error).slice(0, 1500)}`);
      if (i > 2) throw error;
      run('pkill', ['-x', 'Safari']); await sleep(1500);
      if (i) run('launchctl', ['kickstart', '-k', `gui/${process.getuid()}/com.apple.webinspectord`]);
      run('open', ['-a', 'Safari', 'about:blank']); await sleep(15000);
      const windows = run('osascript', ['-e', 'tell application "System Events" to get name of every window of process "Safari"'], 15000).trim();
      console.log(`  its windows after it was opened by hand: ${windows || 'none, or nobody may ask'}`);
      run('osascript', ['-e', 'quit app "Safari"'], 15000); await sleep(4000); run('pkill', ['-x', 'Safari']); await sleep(1500);
    }
  }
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

const LISTEN = `
  window.__told = [];
  for (const kind of ['webglcontextlost', 'webglcontextrestored']) addEventListener(kind, (e) => { window.__told.push([kind.slice(5), Math.round(performance.now()), e.statusMessage || '']); }, true);
  addEventListener('error', (e) => { window.__told.push(['error', Math.round(performance.now()), String(e.message).slice(0, 160)]); });
  for (const name of ['warn', 'error']) { const say = console[name]; console[name] = (...a) => { if (window.__told.length < 60) window.__told.push([name, Math.round(performance.now()), a.map(String).join(' ').slice(0, 160)]); say.apply(console, a); }; }
  return document.readyState;`;
const READ = `
  const ask = (f) => { try { return f() ?? null; } catch (e) { return 'fault: ' + String(e).slice(0, 60); } };
  const dialog = document.getElementById('game-recovery'), body = document.body?.classList;
  return JSON.stringify({ at: Math.round(performance.now()), mode: ask(() => window.__waterfrontStatus().mode), shown: Boolean(body?.contains('city-shown')), pending: ask(() => window.__fcStartArea.info().pending),
    says: dialog?.open ? document.getElementById('recovery-message').textContent : null, buttons: dialog?.open ? [...dialog.querySelectorAll('button, a')].filter((n) => n.offsetParent).map((n) => n.textContent.trim()) : null,
    marks: ask(() => window.__fcLoad.info().detail.marks.map(([n, t]) => [n, Math.round(t)])), graphics: ask(() => window.__fcLoad.info().detail.gpu), told: window.__told ?? null,
    air: ask(() => { const { level, pixelRatio, textureGate } = window.__airPerf.info(); return { level, pixelRatio, held: textureGate?.held, evictedMB: textureGate?.evictedMB }; }), revision: document.querySelector('meta[name="fogcity-revision"]')?.content ?? null });`;

/** A small picture of the window, as text in the log (the log is all that comes home from a hosted machine). */
async function picture(session, name) {
  try {
    const file = path.join(os.tmpdir(), name); writeFileSync(file + '.png', Buffer.from(await wd('GET', `${session}/screenshot`), 'base64'));
    run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '35', '-Z', '560', file + '.png', '--out', file + '.jpg']);
    for (const part of readFileSync(file + '.jpg').toString('base64').match(/.{1,3000}/g)) console.log(`PICTURE ${name} ${part}`);
  } catch (error) { console.log(`  no picture: ${String(error).slice(0, 160)}`); }
}
/** What the system wrote about it: processes that it ended for want of memory, and what the graphics process complained of. */
function systemLog(since) {
  const words = 'eventMessage CONTAINS[c] "jetsam" OR eventMessage CONTAINS "memorystatus" OR eventMessage CONTAINS[c] "GPU Timeout" OR eventMessage CONTAINS "IOGPU" OR eventMessage CONTAINS[c] "command buffer" OR eventMessage CONTAINS[c] "context lost" OR eventMessage CONTAINS "Insufficient Memory"';
  const read = (predicate) => run('sudo', ['-n', 'log', 'show', '--style', 'compact', '--start', since, '--predicate', predicate], 90000);
  // (16 and 17: errors and faults, as digits, because nobody could say here whether the words need quotes)
  let text = read(`${words} OR (process CONTAINS "WebKit" AND (messageType == 16 OR messageType == 17))`);
  if (text.split('\n').length < 3) { console.log('  (the system log gives nothing with errors and faults: only the words now)'); text = read(words); }
  const seen = new Map();
  for (const line of text.split('\n').slice(1)) { const what = line.replace(/^\S+ \S+\s+\S+\s+/, '').replace(/0x[0-9a-f]+/gi, '0x').replace(/\d{3,}/g, 'N').slice(0, 260); if (what.trim()) seen.set(what, { n: (seen.get(what)?.n ?? 0) + 1, last: line.slice(11, 23) }); }
  const rank = (what) => (/jetsam|memorystatus|IOGPU|command buffer|Timeout|Insufficient|lost/i.test(what) ? 0 : 1);
  for (const [what, { n, last }] of [...seen].sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].n - a[1].n).slice(0, 45)) console.log(`  log ${n} times, last ${last}: ${what}`);
}

const summary = [], followed = new Set();
let closed = 0;
try {
  for (let i = 0; ; i++) { try { await wd('GET', '/status'); break; } catch (error) { if (i > 40) throw error; await sleep(250); } }
  for (const [i, { name, dir, query }] of visits.entries()) {
    const began = new Date(), since = new Date(began - began.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ');
    console.log(`\n==== visit ${i + 1}: ${name}${query} (${began.toISOString().slice(11, 19)} UTC), before it: ${machine()}`);
    const server = await serveDir(dir, PORT);
    let session = null, end = 'time was up', state = null, whole = null, peak = { page: 0, chip: 0 }, last = '', retold = '', chips = new Set(), pages = new Set();
    try {
      session = await openSafari();
      await wd('POST', `${session}/window/rect`, { x: 0, y: 0, width: 1280, height: 860 }).catch(() => {});
      const from = Date.now();
      await wd('POST', `${session}/url`, { url: `http://127.0.0.1:${PORT}/${query}` });
      await wd('POST', `${session}/execute/sync`, { script: LISTEN, args: [] });
      let pressed = false;
      for (let n = 0; Date.now() - from < VISIT_S * 1000; n++) {
        if (!pressed) pressed = await wd('POST', `${session}/execute/sync`, { script: "const b = document.querySelector('#intro.choosing #early-race'); if (b) b.click(); return Boolean(b) || Boolean(document.querySelector('#world canvas'));", args: [] });
        state = JSON.parse(await wd('POST', `${session}/execute/sync`, { script: READ, args: [] }));
        const its = memory(n % 3 === 0), marks = Array.isArray(state.marks) ? state.marks.filter(([mark]) => /got-world|city|rest|full|first|drive|tables/.test(mark)) : [], s = (Date.now() - from) / 1000;
        for (const [key, p] of Object.entries(its)) if (p?.all) peak[key] = Math.max(peak[key], p.all, p.peak ?? 0);
        if (its.chip) chips.add(its.chip.pid); if (its.page) pages.add(its.page.pid);
        const line = `mode ${state.mode}${state.shown ? ' shown' : ''}${state.pending ? ' rest pending' : ''} mark ${marks.at(-1)?.join(' ') ?? '-'}`;
        if (n % 3 === 0 || line !== last) console.log(`  ${s.toFixed(0).padStart(3)} s page ${its.page?.rss ?? '-'}${its.page?.all ? `/${its.page.all}` : ''} chip ${its.chip?.rss ?? '-'}${its.chip?.all ? `/${its.chip.all}` : ''} (${its.chip?.pid ?? 'gone'}) machine ${machine()} | ${line}`);
        last = line;
        if (state.says) { end = state.says; break; }
        if (marks.some(([mark]) => mark === 'full-world-done')) { whole ??= Date.now(); if (Date.now() - whole > STANDS_S * 1000) { end = 'the whole city stood'; break; } }
        await sleep(READ_MS);
      }
      const its = memory(true);
      for (const key of ['page', 'chip']) if (its[key]?.kinds) for (const row of its[key].kinds.split('\n').filter((row) => /\d+ [KMG]B/.test(row)).slice(0, 9)) console.log(`  ${key}: ${row.replace(/\s+/g, ' ').trim().slice(0, 120)}`);
      console.log(`  said: ${JSON.stringify(state?.told ?? []).slice(0, 2500)}`);
      console.log(`  marks: ${(state?.marks ?? []).map?.(([mark, at]) => `${mark} ${(at / 1000).toFixed(1)}`).join(', ')}`);
      console.log(`  graphics of the page: ${JSON.stringify(state?.graphics)}, ${JSON.stringify(state?.air)}, revision ${state?.revision?.slice(0, 9)}`);
      await picture(session, `${i + 1}-${name}-end`);
      if (state?.says) {
        // What does a player do now? The button. Does the game come again, and does it stay?
        console.log(`  the page says "${state.says}" with ${JSON.stringify(state.buttons)}`);
        const again = Date.now(), first = !followed.has(name + query); followed.add(name + query);
        await wd('POST', `${session}/execute/sync`, { script: "document.getElementById('retry-game').click(); return true;", args: [] });
        let back = null, drives = null, stood = null, story = 'the time was up';
        while (Date.now() - again < (first ? 210000 : 90000)) {
          await sleep(2500);
          await wd('POST', `${session}/execute/sync`, { script: "document.querySelector('#intro.choosing #early-race')?.click(); return true;", args: [] }).catch(() => {});
          back = JSON.parse(await wd('POST', `${session}/execute/sync`, { script: READ, args: [] }).catch(() => 'null')) ?? back;
          if (!drives && back?.mode === 'driver' && back.shown) { drives = Date.now(); console.log(`  after "Try again": the player drives ${((drives - again) / 1000).toFixed(0)} s later`); if (!first) { story = 'not followed further'; break; } }
          if (back?.says) { story = `it says "${back.says}" again`; break; }
          if (Array.isArray(back?.marks) && back.marks.some(([mark]) => mark === 'full-world-done')) { stood ??= Date.now(); if (Date.now() - stood > 30000) { story = 'the whole city stood for half a minute'; break; } }
        }
        const its2 = memory(true);
        retold = `; after "Try again" ${drives ? 'the player drives' : 'nobody drives'}, ${story} (${((Date.now() - again) / 1000).toFixed(0)} s)`;
        console.log(`  ${retold.slice(2)}; page ${its2.page?.all ?? '-'} MB, graphics ${its2.chip?.all ?? '-'} MB, machine ${machine()}`);
      }
    } catch (error) { end = `fault: ${String(error).slice(0, 300)}`; if (!session && ++closed > 1) { console.log('  Safari does not open here: given up'); break; } }
    const at = (mark) => { const t = Array.isArray(state?.marks) && state.marks.find(([n]) => n === mark)?.[1]; return t ? (t / 1000).toFixed(0) : '-'; };
    summary.push(`${i + 1}. ${name}${query}: ${end} (page time ${((state?.at ?? 0) / 1000).toFixed(0)} s; rest asked ${at('rest-asked')}, full world ${at('full-world')}, done ${at('full-world-done')}); most: page ${peak.page} MB, graphics ${peak.chip} MB; graphics processes ${chips.size}, pages ${pages.size}${retold}`);
    console.log('  ' + summary.at(-1));
    if (session) await wd('DELETE', session).catch(() => {});
    server.close?.(); server.closeAllConnections?.();
    systemLog(since);
    for (const folder of [path.join(os.homedir(), 'Library/Logs/DiagnosticReports'), '/Library/Logs/DiagnosticReports']) try {
      for (const file of readdirSync(folder)) if (statSync(path.join(folder, file)).mtimeMs > began.getTime()) { console.log(`  report ${file}`); if (/WebKit|Safari|Jetsam/i.test(file)) console.log('    ' + readFileSync(path.join(folder, file), 'utf8').replace(/\s+/g, ' ').slice(0, 1500)); }
    } catch { /* (no such folder) */ }
    await sleep(3000);
  }
} finally { driver.kill(); }
console.log('\n==== all visits\n' + summary.join('\n'));
process.exit(0);
