// The QA ride for an agent: the same route as the owner's ride (waterfront/qa-ride), driven in a
// headless, muted browser. For every stretch it writes a left and a right screenshot with the
// place data in one JSON line, a contact sheet per street, and the automatic findings
// (waterfront/qa-ride/checks.mjs: missing building, floating wall, missing texture, sidewalk
// gap, view over budget), each with a picture aimed at it.
//
//   node scripts/qa/waterfront/qa-ride.mjs --district marina --every 40 --out ~/workspace/ai-output/qa-ride-marina
//   node scripts/qa/waterfront/qa-ride.mjs --all --every 80 --out <dir> [--resume]
//
// Options: --district <id or name> | --all · --every <metres> (40) · --out <dir> (required)
//   --url <game url ending in /waterfront/> (default: start this checkout's Vite dev server on a free port)
//   --weather clear|morning|dusk|night|fog|blue-hour (clear) · --limit <stations per district>
//   --width 960 --height 540 · --format jpeg|png (jpeg; keep the output outside the game tree)
//   --budget-tris 3000000 --budget-calls 800 (the facade harness's whole-view caps) · --no-evidence · --resume (skip stations already written)
//   --only <i,j,...> (run just these station numbers)
// Output in <out>/<district>/: stations.jsonl, findings.jsonl, FINDINGS.md, shots/, sheets/, evidence/.
// It plays no sound (--mute-audio), opens no microphone and sends nothing anywhere.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const opt = (name, fallback = null) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
const flag = (name) => args.includes('--' + name);
const outArg = opt('out');
if (!outArg || (!opt('district') && !flag('all'))) {
  console.error('Usage: node scripts/qa/waterfront/qa-ride.mjs --district <id>|--all --every <metres> --out <dir> [--url <game>/waterfront/] [--limit N] [--resume]');
  process.exit(2);
}
const out = path.resolve(outArg.replace(/^~(?=$|\/)/, os.homedir()));
if (out.startsWith(root + path.sep)) { console.error('--out must be outside the game checkout (the game tree allows no .jpg files)'); process.exit(2); }
const every = Math.max(5, Number(opt('every', '40')));
const limit = opt('limit') ? Number(opt('limit')) : Infinity;
const weather = opt('weather', 'clear');
const width = Number(opt('width', '960')), height = Number(opt('height', '540'));
const format = opt('format', 'jpeg') === 'png' ? 'png' : 'jpeg', ext = format === 'png' ? 'png' : 'jpg';
const budget = { triangles: Number(opt('budget-tris', '3000000')), calls: Number(opt('budget-calls', '800')) };
const evidence = !flag('no-evidence');
// --only 12,185: run just these station numbers (to check a finding again after a fix).
const only = opt('only') ? new Set(opt('only').split(',').map(Number)) : null;
const BUSY_PORTS = new Set([4811, 4741, 56320]);

async function freePort() {
  for (;;) {
    const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
    if (!BUSY_PORTS.has(port)) return port;
  }
}
const up = (port) => new Promise((res) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); res(true); }); s.once('error', () => res(false)); });

let server = null, url = opt('url');
if (!url) {
  const port = await freePort();
  server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--logLevel', 'error'], { cwd: root, detached: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = ''; server.stderr.on('data', (d) => { err += d; });
  for (let i = 0; i < 160 && !(await up(port)); i++) await new Promise((r) => setTimeout(r, 250));
  if (!(await up(port))) { console.error('the dev server did not start: ' + err.slice(0, 400)); process.exit(1); }
  url = `http://127.0.0.1:${port}/waterfront/`;
}
const stopServer = () => { if (server) { try { process.kill(-server.pid); } catch { try { server.kill(); } catch {} } server = null; } };
process.on('SIGINT', () => { stopServer(); process.exit(130); });

const slug = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unnamed';
const t0 = Date.now();
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--autoplay-policy=user-gesture-required'] });
const summary = { url, every, weather, districts: [] };
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const first = flag('all') ? '' : opt('district');
  console.log(`game ${url} · headless, muted · weather ${weather} · output ${out}`);
  const q = new URLSearchParams({ qa: 'ride', qaAgent: '1', qaHud: '0', qaSpeech: '0', weather });
  await page.goto(url + '?' + q);
  await page.waitForFunction(() => window.__qaRide && typeof window.__qaRide.start === 'function', null, { timeout: 180000 });
  await page.waitForFunction(() => window.__qaRide.info().active === true, null, { timeout: 180000 });
  const all = await page.evaluate(() => window.__qaRide.districts());
  let ids;
  if (flag('all')) ids = all.map((d) => d.id);
  else {
    const want = slug(first), d = all.find((x) => x.id === want || slug(x.name) === want);
    if (!d) throw Error(`no district "${first}". Districts: ${all.map((x) => x.id).join(', ')}`);
    ids = [d.id];
  }
  const settle = async () => {
    for (let i = 0; i < 80; i++) { if (await page.evaluate(() => window.__qaRide.settled())) break; await page.waitForTimeout(250); }
    await page.evaluate(() => window.__qaRide.frame());
    return page.evaluate(() => window.__qaRide.frame());
  };
  const shot = async (file) => page.screenshot({ path: file, type: format, ...(format === 'jpeg' ? { quality: 80 } : {}) });

  for (const id of ids) {
    const d = all.find((x) => x.id === id), dir = path.join(out, id);
    for (const sub of ['shots', 'sheets', 'evidence']) mkdirSync(path.join(dir, sub), { recursive: true });
    const stationsFile = path.join(dir, 'stations.jsonl');
    const done = new Map();
    if (flag('resume') && existsSync(stationsFile)) {
      for (const line of readFileSync(stationsFile, 'utf8').split('\n')) if (line) { const r = JSON.parse(line); done.set(r.i, r); }
    } else writeFileSync(stationsFile, '');
    const stations = (await page.evaluate(([dd, ev]) => window.__qaRide.stations(dd, ev), [id, every])).slice(0, limit);
    console.log(`${d.name}: ${stations.length} stations every ${every} m over ${(d.streetM / 1000).toFixed(1)} km`);
    const records = [...done.values()];
    const td = Date.now();
    for (let i = 0; i < stations.length; i++) {
      if (done.has(i) || (only && !only.has(i))) continue;
      const st = stations[i];
      try {
        const place = await page.evaluate(([s]) => window.__qaRide.goto(s, { view: 'left', pause: true }), [st.s]);
        if (i === 0) await page.waitForTimeout(1500);
        const frames = {}, sides = {};
        for (const side of ['left', 'right']) {
          await page.evaluate((v) => window.__qaRide.setView(v), side);
          frames[side] = await settle();
          const file = `shots/${String(i).padStart(4, '0')}-${side}.${ext}`;
          await shot(path.join(dir, file));
          sides[side] = { file, building: await page.evaluate(() => window.__qaRide.inspect()) };
          if (sides[side].building) delete sides[side].building.chain;
        }
        const probe = await page.evaluate(() => window.__qaRide.probe({})).catch((e) => ({ findings: [], error: String(e.message) }));
        // the budget check reads the frames measured here
        for (const side of ['left', 'right']) if (frames[side] && (frames[side].triangles > budget.triangles || frames[side].calls > budget.calls)) probe.findings.push({ check: 'over-budget', side, value: frames[side].triangles, message: `${side} view: ${frames[side].triangles.toLocaleString('en-US')} triangles, ${frames[side].calls} draw calls (budget ${budget.triangles.toLocaleString('en-US')} and ${budget.calls})` });
        const rec = { i, s: +st.s.toFixed(1), street: place.street, crossFrom: place.crossFrom, crossTo: place.crossTo, district: place.district, districtName: place.districtName,
          lat: +place.lat.toFixed(6), lon: +place.lon.toFixed(6), x: +place.x.toFixed(2), z: +place.z.toFixed(2), heading: +place.heading.toFixed(4), groundY: +place.groundY.toFixed(2),
          left: sides.left, right: sides.right, frames, findings: probe.findings, checked: probe.counts, probeMs: probe.ms, probeError: probe.error };
        appendFileSync(stationsFile, JSON.stringify(rec) + '\n');
        records.push(rec);
      } catch (e) {
        console.error(`station ${i} (${st.street}): ${e.message.split('\n')[0]}`);
        if (/Target page|crashed|closed/i.test(e.message)) throw e;
      }
      if (i % 25 === 0) console.log(`  ${i + 1}/${stations.length} ${st.street} · ${((Date.now() - td) / 1000).toFixed(0)} s`);
    }
    records.sort((a, b) => a.i - b.i);

    // Findings: one per thing (a building, a texture, a 5 m stretch of kerb), with the stations that saw it.
    const unique = new Map();
    for (const r of records) for (const f of r.findings ?? []) {
      const key = f.check === 'over-budget' ? `${f.check}:${r.i}:${f.side}` : f.building ? `${f.check}:${f.building}` : `${f.check}:${f.message.replace(/[\d.]+ m of/, '')}:${Math.round(f.at?.[0] / 5)}:${Math.round(f.at?.[2] / 5)}`;
      if (!unique.has(key)) unique.set(key, { ...f, station: r.i, street: r.street, crossFrom: r.crossFrom, crossTo: r.crossTo, shots: [r.left.file, r.right.file], seenFrom: [] });
      unique.get(key).seenFrom.push(r.i);
    }
    const findings = [...unique.values()];
    if (evidence) {
      for (const [k, f] of findings.entries()) {
        if (!f.at || f.check === 'over-budget') continue;
        const r = records.find((x) => x.i === f.station);
        await page.evaluate(([s]) => window.__qaRide.goto(s, { view: 'ahead', pause: true }), [stations[f.station].s]);
        const view = f.view ?? { at: [f.at[0], f.at[1] + 0.6, f.at[2]], from: [r.x, r.groundY + 1.75, r.z] };
        await page.evaluate(([at, from]) => window.__qaRide.aim(at, from), [view.at, view.from]);
        await settle();
        f.evidence = `evidence/${String(k).padStart(3, '0')}-${f.check}.${ext}`;
        await shot(path.join(dir, f.evidence));
      }
    }
    writeFileSync(path.join(dir, 'findings.jsonl'), findings.map((f) => JSON.stringify(f)).join('\n') + (findings.length ? '\n' : ''));

    // Contact sheets: one per street (in parts of 30 stations), left and right side by side.
    const byStreet = new Map();
    for (const r of records) { if (!byStreet.has(r.street)) byStreet.set(r.street, []); byStreet.get(r.street).push(r); }
    const sheets = [];
    const sheetPage = await browser.newPage({ viewport: { width: 1320, height: 800 }, deviceScaleFactor: 1 });
    for (const [street, rows] of byStreet) {
      for (let part = 0; part * 30 < rows.length; part++) {
        const chunk = rows.slice(part * 30, part * 30 + 30);
        const img = (f) => `data:image/${format};base64,${readFileSync(path.join(dir, f)).toString('base64')}`;
        const flagged = new Set(findings.flatMap((f) => f.seenFrom));
        const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#11191b;color:#f2ead8;font:13px -apple-system,Helvetica,sans-serif;padding:14px}h1{font-size:18px;margin:0 0 10px}.row{display:grid;grid-template-columns:200px 540px 540px;gap:8px;margin-bottom:8px;align-items:start}.row img{width:540px;display:block;border-radius:3px}.cap b{color:#f7c774}.bad{color:#ff8a7a}</style>
<h1>${street} · ${d.name} · stations ${chunk[0].i} to ${chunk.at(-1).i}${rows.length > 30 ? ` (part ${part + 1})` : ''} · left | right</h1>
${chunk.map((r) => `<div class="row"><div class="cap"><b>#${r.i}</b> ride metre ${Math.round(r.s)}<br>${r.crossFrom && r.crossTo ? `between ${r.crossFrom} and ${r.crossTo}` : r.crossFrom ?? r.crossTo ?? ''}<br>${r.lat}, ${r.lon}<br>L: ${r.left.building?.id ?? r.left.building?.objectName ?? 'nothing'} (${r.left.building?.kind ?? '-'})<br>R: ${r.right.building?.id ?? r.right.building?.objectName ?? 'nothing'} (${r.right.building?.kind ?? '-'})${flagged.has(r.i) ? `<br><span class="bad">${(r.findings ?? []).map((f) => f.check).join(', ')}</span>` : ''}</div><img src="${img(r.left.file)}"><img src="${img(r.right.file)}"></div>`).join('')}`;
        await sheetPage.setContent(html, { waitUntil: 'load' });
        const file = `sheets/${slug(street)}${rows.length > 30 ? `-${part + 1}` : ''}.${ext}`;
        await sheetPage.screenshot({ path: path.join(dir, file), fullPage: true, type: format, ...(format === 'jpeg' ? { quality: 78 } : {}) });
        sheets.push({ street, file, stations: chunk.length });
      }
    }
    await sheetPage.close();

    const counts = {};
    for (const f of findings) counts[f.check] = (counts[f.check] ?? 0) + 1;
    const md = [`# QA ride (agent) · ${d.name}`, '',
      `${records.length} stations every ${every} m over ${(d.streetM / 1000).toFixed(1)} km of street · weather ${weather} · ${((Date.now() - td) / 60000).toFixed(1)} min · ${new Date().toISOString()}`,
      '', `Findings: ${findings.length} (${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}). One finding = one thing, with the stations that saw it.`, '',
      ...findings.map((f, k) => `${k + 1}. **${f.check}** · ${f.street}${f.crossFrom ? ` near ${f.crossFrom}` : ''} · ${f.message}${f.at ? ` · at x ${f.at[0]}, z ${f.at[2]}` : ''} · station ${f.station} (seen from ${f.seenFrom.length}) · ${f.evidence ? `[picture](${f.evidence}) · ` : ''}[left](${f.shots[0]}) [right](${f.shots[1]})`),
      '', '## Contact sheets', '', ...sheets.map((s) => `- [${s.street}](${s.file}) · ${s.stations} stations`), ''];
    writeFileSync(path.join(dir, 'FINDINGS.md'), md.join('\n'));
    summary.districts.push({ id, name: d.name, stations: records.length, findings: counts, sheets: sheets.length, minutes: +((Date.now() - td) / 60000).toFixed(1), dir });
  }
  summary.pageErrors = [...new Set(errors)].slice(0, 10);
} finally {
  await browser.close();
  stopServer();
}
summary.minutes = +((Date.now() - t0) / 60000).toFixed(1);
console.log(JSON.stringify(summary));
