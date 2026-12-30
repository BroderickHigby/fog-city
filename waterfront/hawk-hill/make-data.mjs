// Bakes the Hawk Hill ride's data from public sources (SOURCES.md):
//   waterfront/hawk-hill/route.json   the ride's line every 2 m: x, z, road height, width, kind; and the ground's grid
//   public/hawk-hill/ground.bin       the Headlands' ground every 4 m (int16 decimetres, water = -32768), the road cut in
//   public/hawk-hill/cover.webp       the same ground's colour from the NAIP orthophoto
//
//   node waterfront/hawk-hill/make-data.mjs <3dep.tif> <naip.png>
// The two downloads are in SOURCES.md (request, size and SHA-256); osm-lines.json is committed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toLatLon } from '../../src/geo/project.ts';
import { parseGeoTiff } from '../../pipeline/lib/geotiff.ts';
import { DECK, modelHeight, toBridge, fromBridge } from '../heist/deck.mjs';
import { rideLine } from './make-route.mjs';
import { GRID, SIDEWALK_C, DRAWN, KIND } from './grid.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = join(here, '../..');
export const DEM_SHA256 = '0aad6a42f3274e0765262a070b73fd27d8cf8b5b0b2f719d0e02fba4d34076ab';
/** The NAIP picture's bbox and size: the same as the DEM's. */
const BOX = Object.freeze({ west: -122.545, east: -122.470, south: 37.808, north: 37.842, w: 3300, h: 1890 });

/** Where OpenStreetMap's west sidewalk has crossed the approach onto the west side (t, metres from the south tower). */
const MERGE_T = -519;
/** The footbridge over the plaza's lanes: its walk over the deck (m), and its ramps' steepest grade. */
const FOOTBRIDGE = Object.freeze({ lift: 5.4, grade: 0.085 });
/** The steepest the way comes off a deck. */
const RAMP_GRADE = 0.07;
const r2 = (v) => Math.round(v * 100) / 100;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function demSampler(path) {
  const buf = readFileSync(path);
  const sha = createHash('sha256').update(buf).digest('hex');
  if (sha !== DEM_SHA256) throw new Error(`3DEP file differs from the recorded one: ${sha}`);
  const r = parseGeoTiff(new Uint8Array(buf));
  return (x, z) => {
    const { lat, lon } = toLatLon(x, z);
    const fx = (lon - r.west) / r.dLon - 0.5, fy = (r.north - lat) / Math.abs(r.dLat) - 0.5, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const at = (a, b) => { const v = r.data[Math.max(0, Math.min(r.height - 1, b)) * r.width + Math.max(0, Math.min(r.width - 1, a))]; return v < -1000 ? 0 : v; };
    return at(i, j) * (1 - tx) * (1 - ty) + at(i + 1, j) * tx * (1 - ty) + at(i, j + 1) * (1 - tx) * ty + at(i + 1, j + 1) * tx * ty;
  };
}

/** The ride's way kinds from OpenStreetMap tags. */
function kindOf(tags) {
  if (/West Sidewalk/.test(tags?.name ?? '')) return KIND.sidewalk;
  if (tags?.highway === 'cycleway' || tags?.highway === 'path' || tags?.highway === 'pedestrian') return KIND.path;
  return KIND.road;
}
const WIDTH = { [KIND.sidewalk]: 2.7, [KIND.path]: 3.4, [KIND.road]: 6.6 };

/** Chaikin corners, then even 2 m steps. */
function evenLine(points, step = 2, passes = 2) {
  let pts = points;
  for (let k = 0; k < passes; k++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      next.push({ ...a, x: a.x * .75 + b.x * .25, z: a.z * .75 + b.z * .25 }, { ...b, kind: a.kind, up: a.up, x: a.x * .25 + b.x * .75, z: a.z * .25 + b.z * .75 });
    }
    next.push(pts.at(-1)); pts = next;
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const out = [], n = Math.round(cum.at(-1) / step);
  for (let k = 0, i = 1; k <= n; k++) {
    const s = cum.at(-1) * k / n;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const u = Math.min(1, (s - cum[i - 1]) / Math.max(1e-9, cum[i] - cum[i - 1]));
    out.push({ s, x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * u, z: pts[i - 1].z + (pts[i].z - pts[i - 1].z) * u, kind: pts[i - 1].kind, up: pts[i - 1].up && pts[i].up });
  }
  return out;
}

export function makeRoute(ways, dem) {
  const tags = new Map(ways.map((w) => [w.id, w.tags]));
  const { path } = rideLine(ways);
  // (a point's way is the way that led to it; the first takes the second's)
  const raw = path.map((p, i) => { const t = tags.get(p.way ?? path[i + 1]?.way); return { x: p.x, z: p.z, kind: kindOf(t), up: t?.bridge === 'yes' || kindOf(t) === KIND.sidewalk }; });
  // (the way onto the west sidewalk is OpenStreetMap's: it leaves the plaza on the bridge's east side and crosses the
  // lanes on a bridge to the west side; on the game's solid approach deck that crossing is on the deck itself)
  // the bridge: the sidewalk is the model's, beside its rail, at its deck height
  for (const p of raw) {
    const { t, c } = toBridge(p.x, p.z);
    if (p.kind === KIND.sidewalk && t >= MERGE_T && t <= DECK.north + 40) { const q = fromBridge(t, SIDEWALK_C); p.x = q.x; p.z = q.z; }
  }
  const line = evenLine(raw);
  // corners rounded the way a road is built (OpenStreetMap's junctions turn in a point): a [1 2 1] pass 24 times, about
  // a 7 m radius, so the walls on the inside of a turn stay clear of each other; the bridge's sidewalk stays where it is
  const held = line.map((p) => { const { t } = toBridge(p.x, p.z); return p.kind === KIND.sidewalk && t >= MERGE_T + 40 && t <= DECK.north - 10; });
  for (let pass = 0; pass < 24; pass++) {
    const xs = line.map((p) => p.x), zs = line.map((p) => p.z);
    for (let i = 1; i < line.length - 1; i++) if (!held[i]) { line[i].x = (xs[i - 1] + 2 * xs[i] + xs[i + 1]) / 4; line[i].z = (zs[i - 1] + 2 * zs[i] + zs[i + 1]) / 4; }
  }
  const onDeck = line.map((p) => { const { t, c } = toBridge(p.x, p.z); return p.kind === KIND.sidewalk && t >= DECK.south && t <= DECK.north && Math.abs(c) <= 13.4; });
  // heights: the deck on the bridge; elsewhere the bare earth's median across the way, smoothed along it
  let y = line.map((p, i) => {
    if (onDeck[i]) return modelHeight(toBridge(p.x, p.z).t) - DRAWN;
    const b = i ? Math.atan2(p.x - line[i - 1].x, -(p.z - line[i - 1].z)) : Math.atan2(line[1].x - p.x, -(line[1].z - p.z));
    const rx = Math.cos(b), rz = Math.sin(b), s = [-2, -1, 0, 1, 2].map((c) => dem(p.x + rx * c, p.z + rz * c)).sort((a, b) => a - b);
    return s[2];
  });
  // a way on a bridge (the approach viaducts): straight from the ground at one end to the other
  for (let i = 0; i < line.length; i++) {
    if (!line[i].up || onDeck[i]) continue;
    let j = i; while (j < line.length - 1 && line[j + 1].up && !onDeck[j + 1]) j++;
    const a = Math.max(0, i - 1), b = Math.min(line.length - 1, j + 1);
    for (let k = i; k <= j; k++) y[k] = y[a] + (y[b] - y[a]) * (k - a) / (b - a);
    for (let k = i; k <= j; k++) onDeck[k] = onDeck[k] || false;
    line.slice(i, j + 1).forEach((p) => { p.held = true; });
    i = j;
  }
  // off the ends of the deck the way comes down at no more than RAMP_GRADE: built up over the ground where it must be
  for (let i = 1; i < line.length; i++) {
    if (onDeck[i] && !onDeck[i - 1]) for (let k = i - 1; k >= 0 && !onDeck[k]; k--) y[k] = Math.max(y[k], y[i] - RAMP_GRADE * (i - k) * 2);
    if (!onDeck[i] && onDeck[i - 1]) for (let k = i; k < line.length && !onDeck[k]; k++) y[k] = Math.max(y[k], y[i - 1] - RAMP_GRADE * (k - i + 1) * 2);
  }
  // the way onto the west sidewalk crosses the plaza's lanes on a footbridge (OpenStreetMap way 368049578: bridge, layer
  // 1): over the lanes it stands FOOTBRIDGE.lift over the deck, with ramps at FOOTBRIDGE.grade down to the plaza and the
  // sidewalk; the game's deck is solid there, and a way drawn on it ran through the traffic lanes (MacBook test, 420 m)
  const over = line.map((p) => { const { t, c } = toBridge(p.x, p.z); return p.kind === KIND.sidewalk && t < MERGE_T && t >= DECK.south && c > SIDEWALK_C + 2.6 && c <= DECK.half + 1.5; });
  const deckAt = (p) => modelHeight(toBridge(p.x, p.z).t) - DRAWN;
  const tops = line.map((p, i) => over[i] ? deckAt(p) + FOOTBRIDGE.lift : -Infinity);
  for (let i = 0; i < line.length; i++) if (over[i]) { y[i] = tops[i]; onDeck[i] = false; line[i].held = true; line[i].span = true; }
  for (let i = 0; i < line.length; i++) {
    if (over[i]) continue;
    let top = -Infinity;
    for (let k = 0; k < line.length; k++) if (over[k]) top = Math.max(top, tops[k] - FOOTBRIDGE.grade * Math.abs(i - k) * 2);
    if (top > y[i]) { y[i] = top; onDeck[i] = false; line[i].held = true; line[i].span = true; }
  }
  const fixed = line.map((p, i) => onDeck[i] || p.held);
  for (let pass = 0; pass < 40; pass++) {
    const next = y.slice();
    for (let i = 2; i < y.length - 2; i++) if (!fixed[i]) next[i] = (y[i - 2] + 2 * y[i - 1] + 3 * y[i] + 2 * y[i + 1] + y[i + 2]) / 9;
    y = next;
  }
  const points = line.map((p, i) => [r2(p.x), r2(p.z), r2(y[i]), WIDTH[p.kind], p.kind]);
  // the road of its own begins where it leaves the ground to climb onto the bridge's deck: before that the city's own
  // streets and ground carry the riders (the city's ground there is the same survey as ours, within a few decimetres)
  let enter = onDeck.indexOf(true);
  while (enter > 0 && Math.abs(y[enter] - dem(line[enter].x, line[enter].z)) > 0.4) enter--;
  return { points, onDeck, enter, summit: points.length - 1 };
}

/** The ground every GRID.step metres, with the road's bench cut in, and the water flagged. */
export function makeGround(points, onDeck, dem) {
  const { x0, z0, step, nx, nz } = GRID, out = new Int16Array(nx * nz);
  // the road's segments by 32 m cell, for the distance to the road
  const cells = new Map(), key = (i, j) => `${i},${j}`;
  for (let k = 0; k < points.length - 1; k++) {
    if (onDeck[k] || onDeck[k + 1]) continue;
    const [ax, az] = points[k], i = Math.floor(ax / 32), j = Math.floor(az / 32);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const c = key(i + di, j + dj); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(k); }
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, z = z0 + j * step;
    let h = dem(x, z);
    if (h < 0.4) { out[j * nx + i] = -32768; continue; }
    let best = Infinity, by = 0, bw = 3;
    for (const k of cells.get(key(Math.floor(x / 32), Math.floor(z / 32))) ?? []) {
      const [ax, az, ay, aw] = points[k], [bx, bz, byy] = points[k + 1], dx = bx - ax, dz = bz - az;
      const u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), d = Math.hypot(x - ax - dx * u, z - az - dz * u);
      if (d < best) { best = d; by = ay + (byy - ay) * u; bw = aw / 2; }
    }
    // (where the way is far over or under the ground, it is a bridge or a cut: leave the ground)
    if (best < bw + 9 && Math.abs(by - h) < 7) h = h + (by - 0.25 - h) * (1 - smooth(bw + 1.2, bw + 9, best));
    out[j * nx + i] = Math.round(h * 10);
  }
  return out;
}

/** The NAIP colours over the grid, as a webp of the given width. */
function makeCover(naipPath, outPath, width = 2048) {
  const { x0, z0, step, nx, nz } = GRID;
  const a = toLatLon(x0, z0), b = toLatLon(x0 + (nx - 1) * step, z0 + (nz - 1) * step);
  const px = (lon) => (lon - BOX.west) / (BOX.east - BOX.west) * BOX.w, py = (lat) => (BOX.north - lat) / (BOX.north - BOX.south) * BOX.h;
  const cx = px(a.lon), cy = py(a.lat), cw = px(b.lon) - cx, ch = py(b.lat) - cy;
  const height = Math.round(width * (nz / nx) / 4) * 4;
  execFileSync('magick', [naipPath, '-crop', `${Math.round(cw)}x${Math.round(ch)}+${Math.round(cx)}+${Math.round(cy)}`, '+repage', '-resize', `${width}x${height}!`, '-quality', '82', outPath]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [tif, naip] = process.argv.slice(2);
  if (!tif || !naip) { console.error('node waterfront/hawk-hill/make-data.mjs <3dep.tif> <naip.png>'); process.exit(1); }
  const dem = demSampler(tif);
  const { ways } = JSON.parse(readFileSync(join(here, 'osm-lines.json'), 'utf8'));
  const { points, onDeck, enter, summit } = makeRoute(ways, dem);
  writeFileSync(join(here, 'route.json'), JSON.stringify({ about: 'make-data.mjs: x, z, road height (m), width (m), kind (0 road, 1 path, 2 bridge sidewalk); every 2 m. The ride is its own road from point `enter` to `summit`', enter, summit, points }).replace(/\],\[/g, '],\n[') + '\n');
  const ground = makeGround(points, onDeck, dem);
  mkdirSync(join(root, 'public/hawk-hill'), { recursive: true });
  writeFileSync(join(root, 'public/hawk-hill/ground.bin'), Buffer.from(ground.buffer));
  makeCover(naip, join(root, 'public/hawk-hill/cover.webp'));
  const ys = points.map((p) => p[2]);
  console.log(`route ${points.length} points, ${(points.length * 2 / 1000).toFixed(2)} km, top ${Math.max(...ys).toFixed(1)} m; ground ${GRID.nx}x${GRID.nz}`);
}
