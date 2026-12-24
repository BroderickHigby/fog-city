#!/usr/bin/env node
// On the Mac, beside the app with the loop player in it (arm.mjs) in an iPhone simulator that is open on the screen:
//   node scripts/qa/apple/loop/watch.mjs --device UDID --out DIR [--bundle fun.fogcity.player] [--minutes 40] [--turn 90]
// Start it first, then start the app. It reads what the player writes down (loop.page.js; the app's page can reach no
// server, so it writes to its own storage), takes the pictures, opens another app and this one again, and ends the
// page's process as iOS does when it needs the memory. DIR gets events.jsonl, pictures/ and summary.json.
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';

const run = promisify(execFile), sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const { values: o } = parseArgs({ options: { device: { type: 'string' }, out: { type: 'string' }, bundle: { type: 'string', default: 'fun.fogcity.player' }, other: { type: 'string', default: 'com.apple.Preferences' }, minutes: { type: 'string', default: '40' }, turn: { type: 'string', default: '270' } } });
if (!o.device || !o.out) { console.error('Give --device UDID and --out DIR.'); process.exit(1); }
const pictures = path.join(o.out, 'pictures'), events = path.join(o.out, 'events.jsonl'), started = Date.now(), KEY = 'fog-city.loop-test.e';
mkdirSync(pictures, { recursive: true });
const say = (...words) => console.log(new Date().toISOString().slice(11, 19), ...words);
const simctl = async (...args) => (await run('xcrun', ['simctl', ...args], { maxBuffer: 1 << 26 })).stdout;

/** The page's storage file: the newest one under the app's WebKit folder. */
let data = null;
async function storageFile() {
  data ??= (await simctl('get_app_container', o.device, o.bundle, 'data')).trim();
  const found = [];
  const walk = (dir, depth) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory() && depth < 9) walk(p, depth + 1); else if (e.name === 'localstorage.sqlite3') found.push([statSync(existsSync(p + '-wal') ? p + '-wal' : p).mtimeMs, p]); } };
  if (existsSync(path.join(data, 'Library/WebKit'))) walk(path.join(data, 'Library/WebKit'), 0);
  return found.sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
}
/** The player's events after number `after`: [[n, event]]. Read from a copy, so the page's own file is never held. */
const spare = mkdtempSync(path.join(tmpdir(), 'loop-watch-'));
async function eventsAfter(after) {
  const file = await storageFile();
  if (!file) return [];
  const copy = path.join(spare, 'storage.sqlite3');
  for (const end of ['', '-wal', '-shm']) { rmSync(copy + end, { force: true }); if (existsSync(file + end)) copyFileSync(file + end, copy + end); }
  const from = KEY + String(after).padStart(6, '0');
  const { stdout } = await run('/usr/bin/sqlite3', ['-batch', copy, `select key, hex(value) from ItemTable where key > '${from}' and key < 'fog-city.loop-test.f' order by key`], { maxBuffer: 1 << 26 });
  return stdout.split('\n').filter(Boolean).map((line) => { const at = line.indexOf('|'); return [Number(line.slice(KEY.length, at)), JSON.parse(Buffer.from(line.slice(at + 1), 'hex').toString('utf16le'))]; });
}

let shots = 0;
async function picture(name) {
  const file = path.join(pictures, String(++shots).padStart(2, '0') + '-' + name + '.jpg');
  await simctl('io', o.device, 'screenshot', '--type=jpeg', file);
  const size = (await run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file])).stdout, side = (k) => Number(size.match(new RegExp(k + ': (\\d+)'))?.[1]);
  // (a phone on its side can come out upright: turned back here)
  if (side('pixelHeight') > side('pixelWidth')) await run('sips', ['--rotate', o.turn, file]);
  return file;
}
/** The process of the page in this simulator (never one of the Mac's own Safari). */
async function pageProcess() {
  const rows = (await run('ps', ['-axo', 'pid=,ppid=,rss=,command='], { maxBuffer: 1 << 26 })).stdout.split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map(([, pid, ppid, rss, command]) => ({ pid: +pid, ppid: +ppid, rss: +rss, command }));
  const by = new Map(rows.map((r) => [r.pid, r]));
  const here = (r) => { for (let k = 0; r && k < 6; k++, r = by.get(r.ppid)) if (r.command.includes(o.device)) return true; return false; };
  return rows.filter((r) => /com\.apple\.WebKit\.WebContent/.test(r.command) && /RuntimeRoot/.test(r.command) && here(r)).sort((a, b) => b.rss - a.rss)[0] ?? null;
}
const act = {
  picture: async (e) => { await picture(e.name); },
  away: async (e) => {
    await simctl('launch', o.device, o.other);
    await sleep(4000);
    await picture('in-another-app');
    await sleep(Math.max(0, (e.seconds - 4) * 1000));
    await simctl('launch', o.device, o.bundle);
    say('back in the app after', e.seconds, 's');
  },
  kill: async () => {
    await simctl('launch', o.device, o.other);
    await sleep(6000);
    const page = await pageProcess();
    if (!page) { say('no page process found: nothing was ended'); return; }
    process.kill(page.pid, 'SIGKILL');
    say('ended the page process', page.pid, Math.round(page.rss / 1024), 'MB resident');
    await sleep(4000);
    await simctl('launch', o.device, o.bundle);
  },
};

const all = [];
let seen = 0, over = false;
// (what an earlier run wrote down stays out of this one)
try { seen = (await eventsAfter(0)).at(-1)?.[0] ?? 0; } catch { /* the app has no storage yet */ }
say('waiting for the player in', o.bundle, seen ? `(after event ${seen})` : '');
while (!over && Date.now() - started < Number(o.minutes) * 60_000) {
  let got = [];
  try { got = await eventsAfter(seen); } catch (error) { if (!/no such table|unable to open|malformed|locked|JSON/.test(String(error.message))) say('read:', String(error.message).split('\n')[0]); }
  for (const [n, e] of got) {
    seen = n;
    all.push(e);
    appendFileSync(events, JSON.stringify({ n, ...e }) + '\n');
    if (e.type !== 'look' && e.type !== 'layout') say(n, JSON.stringify(e).slice(0, 400));
    try { await act[e.type]?.(e); } catch (error) { say(e.type + ':', String(error.message).split('\n')[0]); }
    if (e.type === 'end') over = true;
  }
  await sleep(400);
}
rmSync(spare, { recursive: true, force: true });
const looks = all.filter((e) => e.type === 'look' && e.fps), of = (type) => all.filter((e) => e.type === type);
const summary = { over, ok: over && of('end').at(-1)?.ok === true, menuMs: of('menu')[0]?.ms ?? null, race: of('race')[0] ?? null, results: of('results')[0] ?? null, wentOn: of('went-on')[0] ?? null, failed: of('failed'), errors: of('page-error').map((e) => e.text),
  resets: of('reset').length, stalls: of('stalled').length, fps: looks.length ? { lowest: Math.min(...looks.map((e) => e.fps)), middle: looks.map((e) => e.fps).sort((a, b) => a - b)[looks.length >> 1], highest: Math.max(...looks.map((e) => e.fps)) } : null,
  thumbRules: [...new Set(of('layout').flatMap((e) => (e.problems ?? []).map((p) => p)))] };
writeFileSync(path.join(o.out, 'summary.json'), JSON.stringify(summary, null, 1));
say(over ? 'the player has ended' : 'time is up', JSON.stringify(summary).slice(0, 900));
process.exit(summary.ok ? 0 : 1);
