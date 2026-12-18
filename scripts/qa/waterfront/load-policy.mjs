#!/usr/bin/env node
// Make waterfront/load-time/policy.json "places": where each model and texture is used, so the
// built game fetches it when the viewer nears that place (district loading, waterfront/load-time/).
//
//   node scripts/qa/waterfront/load-policy.mjs --url http://127.0.0.1:5173/waterfront/ [--write]
//   node scripts/qa/waterfront/load-policy.mjs --landmarks-only --write     (no browser: "seen" for the landmarks only)
//
// Opens the dev server with ?loadGate=learn (every glb, fetched glb and texture is tagged with its
// URL), waits until the network is quiet, and reads the scene: for each URL, the places its meshes
// and instances stand (50 m grid) and its largest size. A URL is district-loaded ("near") only when
// it is small and local:
//   - size under BIG metres (a landmark or a long pier shows from far away: it is fetched right after
//     the menu is playable, nearest first, like any URL the policy does not name);
//   - used at most MAX_POINTS grid places within SPREAD metres (a bench or a car model used all over
//     the city is fetched right after the menu is playable).
// Its radius is size x 25 m, at least 400 m and at most 1500 m (more from the air: index.js inReach).
// Kit files (policy.mjs KITS: street furniture, trees, people, shared textures) are never "near".
// "seen": where every other file stands (the landmarks of content/landmarks.json and their _far tiers, big and
// spread files, at most 40 points each): the gate fetches them nearest first right after the menu is playable.
// "start", "shuffled", "soon" and "keepWaits" are kept as written by hand. Without --write it prints the result only.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { KITS } from '../../../waterfront/load-time/policy.mjs';
import { toLocal } from '../../../src/geo/project.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const url = opt('url');
const landmarksOnly = args.includes('--landmarks-only');
if (!url && !landmarksOnly) { console.error('need --url <dev server>/waterfront/ (or --landmarks-only)'); process.exit(2); }

/** content/landmarks.json: each landmark model (and its _far tier) at its place. */
function landmarkSeen() {
  const doc = JSON.parse(readFileSync(path.join(ROOT, 'content/landmarks.json'), 'utf8'));
  const out = {};
  for (const l of doc.landmarks ?? doc) {
    if (!l.model) continue;
    const { x, z } = toLocal(l.lat, l.lon);
    const at = [[Math.round(x), Math.round(z)]];
    out[l.model] = at;
    const far = l.model.replace(/\.glb$/, '_far.glb');
    if (existsSync(path.join(ROOT, 'public', far))) out[far] = at;
  }
  return out;
}
const BIG = 80, MAX_POINTS = 40, SPREAD = 2500;
const { chromium } = createRequire(path.join(ROOT, 'package.json'))('@playwright/test');
let learned = null;
const browser = landmarksOnly ? null : await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
if (browser) try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  let last = Date.now();
  page.on('request', () => { last = Date.now(); });
  page.on('requestfinished', () => { last = Date.now(); });
  await page.goto(url + (url.includes('?') ? '&' : '?') + `view=${opt('view', 'ferry')}&loadGate=learn&mute=1`, { timeout: 180000 });
  await page.waitForFunction(() => document.body?.classList.contains('city-ready'), null, { timeout: 300000 });
  while (Date.now() - last < 6000) await page.waitForTimeout(1000);
  learned = await page.evaluate(() => window.__loadGate.learn());
} finally { await browser.close(); }

const places = {}, seen = {}, skipped = { big: [], spread: [] };
const thin = (p) => (p.length <= 40 ? p : p.filter((_, i) => i % Math.ceil(p.length / 40) === 0));
for (const [key, e] of Object.entries(learned ?? {}).sort()) {
  if (!key || key.startsWith('tiles/') || KITS.test(key)) continue; // kits: used city-wide by streaming layers
  const xs = e.p.map((p) => p[0]), zs = e.p.map((p) => p[1]);
  const spread = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  if (e.size >= BIG) { skipped.big.push(key); seen[key] = thin(e.p); continue; }
  if (e.p.length > MAX_POINTS || spread > SPREAD) { skipped.spread.push(key); seen[key] = thin(e.p); continue; }
  places[key] = { r: Math.round(Math.min(1500, Math.max(400, e.size * 25))), p: e.p };
}
const file = path.join(ROOT, 'waterfront/load-time/policy.json');
const policy = JSON.parse(readFileSync(file, 'utf8'));
console.log(`${Object.keys(learned ?? {}).length} URLs seen; near: ${Object.keys(places).length}; big (ready): ${skipped.big.length}; spread (ready): ${skipped.spread.length}`);
console.log('big:', skipped.big.join(' '));
Object.assign(seen, landmarkSeen());
console.log(`seen (nearest first after playable): ${Object.keys(seen).length}`);
if (args.includes('--write')) {
  if (!landmarksOnly) policy.places = places;
  policy.seen = landmarksOnly ? { ...(policy.seen ?? {}), ...seen } : seen;
  writeFileSync(file, JSON.stringify(policy, null, 1).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, '[$1,$2]') + '\n');
  console.log(`wrote ${path.relative(ROOT, file)}`);
}
