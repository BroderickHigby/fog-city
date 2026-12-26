#!/usr/bin/env node
// Make waterfront/load-time/policy.json "places": where each model and texture is used, so the
// built game fetches it when the viewer nears that place (district loading, waterfront/load-time/).
//
//   node scripts/qa/waterfront/load-policy.mjs --url http://127.0.0.1:5173/waterfront/ [--write]
//   node scripts/qa/waterfront/load-policy.mjs --landmarks-only --write     (no browser: "seen" for the landmarks only)
//   node scripts/qa/waterfront/load-policy.mjs --url ... --add --view ferry,marina,district-golden-gate-park --write
//                     (what the list does not know yet comes in, a line whose file is gone goes, and nothing else changes: run
//                      it when a part of the city has new pictures. Without a line here a picture comes after the whole city:
//                      at Pier 39 the shop windows came seconds after the loading picture had gone.)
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
// CHROMIUM_PATH=<browser>: use this one in place of Chrome. The pictures are not drawn (nobody looks at them).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { KITS, makeClassifier } from '../../../waterfront/load-time/policy.mjs';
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
const BIG = 80, MAX_POINTS = 40, SPREAD = 2500, QUIET_S = 10;
const { chromium } = createRequire(path.join(ROOT, 'package.json'))('@playwright/test');
let learned = null;
const browser = landmarksOnly ? null : await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: 'chrome' }), headless: true,
  args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
/** The city as it is after a start at this place, with everything loaded: { key: { p: places, size } }. */
async function learnAt(view) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(() => {
    const none = () => {}, gl = WebGL2RenderingContext.prototype, { getExtension } = gl;
    for (const draw of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) gl[draw] = none;
    gl.getExtension = function (name) {
      const it = getExtension.call(this, name);
      if (/multi_draw/i.test(name)) for (const draw in it) if (/^multiDraw/.test(draw)) it[draw] = none;
      return it;
    };
  });
  let asked = 0;
  for (const event of ['request', 'requestfinished']) page.on(event, () => { asked++; });
  await page.goto(url + (url.includes('?') ? '&' : '?') + `view=${view}&loadGate=learn&mute=1`, { timeout: 180000 });
  await page.waitForFunction(() => document.body?.classList.contains('city-ready'), null, { timeout: 300000 });
  // (all of it is in when nothing was asked for in QUIET_S seconds of the page's own time: a page that builds is not quiet)
  for (let quiet = 0, before = -1; quiet < 2 * QUIET_S; before = asked) {
    await page.evaluate(() => new Promise((r) => setTimeout(r, 500)));
    quiet = asked === before ? quiet + 1 : 0;
  }
  const found = await page.evaluate(() => window.__loadGate.learn());
  await page.close();
  return found;
}
if (browser) try {
  learned = {};
  for (const found of await Promise.all(opt('view', 'ferry').split(',').map(learnAt))) for (const [key, { p, size }] of Object.entries(found)) {
    const was = learned[key] ?? { p: [], size: 0 };
    learned[key] = { p: [...was.p, ...p.filter(([x, z]) => !was.p.some((q) => q[0] === x && q[1] === z))], size: Math.max(was.size, size) };
  }
} finally { await browser.close(); }

const places = {}, seen = {}, skipped = { big: [], spread: [] };
const MOVES = /\/assets\/cab\/|\/promenade\/runners\//; // the player's car and the people who run have no place of their own
const thin = (p) => (p.length <= 40 ? p : p.filter((_, i) => i % Math.ceil(p.length / 40) === 0));
for (const [key, e] of Object.entries(learned ?? {}).sort()) {
  if (!key || key.startsWith('tiles/') || KITS.test(key) || MOVES.test(key)) continue; // kits: used city-wide by streaming layers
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
if (args.includes('--add')) {
  // (a file that was made again under another name leaves its line behind, and the new name has none: both are repaired here)
  const gone = [policy.places, policy.seen].flatMap((list) => Object.keys(list).filter((key) => ![key, 'public/' + key].some((f) => existsSync(path.join(ROOT, f)))).map((key) => { delete list[key]; return key; }));
  console.log(`gone: ${gone.length}${gone.map((key) => '\n  ' + key).join('')}`);
  const { placesFor } = makeClassifier(policy);
  const fresh = Object.entries({ ...Object.fromEntries(Object.entries(places).map(([key, { p }]) => [key, p])), ...seen }).filter(([key]) => !placesFor(key)).sort();
  console.log(`new: ${fresh.length}\n  ${fresh.map(([key]) => key).join('\n  ')}`);
  Object.assign(policy.seen, Object.fromEntries(fresh));
} else {
  if (!landmarksOnly) policy.places = places;
  policy.seen = landmarksOnly ? { ...(policy.seen ?? {}), ...seen } : seen;
}
if (args.includes('--write')) {
  writeFileSync(file, JSON.stringify(policy, null, 1).replace(/\[\n\s+(-?[\d.]+),\n\s+(-?[\d.]+)\n\s+\]/g, '[$1,$2]') + '\n');
  console.log(`wrote ${path.relative(ROOT, file)}`);
}
