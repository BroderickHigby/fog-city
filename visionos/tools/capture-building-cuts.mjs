// The walls the web game takes out of its city tiles' buildings where it draws a front of its own.
//
// waterfront/city.js hands each tile's building mesh, as it streams in, to a row of site modules
// (prepareBuildingGeometry, and the fronts' mount on the tile's readiness): the Agriculture
// Building's and the Hotel's corners, 640 Davis, the piers' bulkheads (9, 15, 17, 19 and their
// gates and gables, the cannery, the Jefferson display), the harbour's dining room and office, the
// south waterfront's half passage, and whatever comes next. Each finds the tile's surveyed walls its
// model replaces and collapses their triangles in the mesh's index (`index.setX(i + 1, index.getX(i))`,
// as davis-east-tile.mjs and pier-wing-site.mjs do), then adds its model. The street scenery holds
// those models (capture-scenery.mjs); the app's city is the same tiles' buildings, read from their
// files, so without this the old walls stood where the models stand: the same wall drawn twice, in
// flickering stripes where they lie in one plane (640 Davis's brick side at course metre 700), and
// the plain wall in front where the model's face is set back.
//
// Some modules cut a wall short instead (the harbour office keeps its walls below the bands it
// re-skins; Pier 17 and the half passage rebuild a stretch): they splice new triangles, on new
// vertices, into the building's range of the index. And footprints that span a street are cut by
// the streamer into pieces of their own (src/render/street-spans.ts: the building's range
// collapsed, the pieces in a mesh `buildings:street-spans` beside the tile's).
//
// This runs the game in Chromium, stands the taxi along the drive's ways (every third scenery
// station, each way's last too: the game streams its tiles within 320 m of the car, so every tile
// within the scenery's reach is up at one of them), lets it settle, and reads every loaded tile's
// building meshes. Where one differs from the tile's file (read here through the game's own
// loader), the two indices are walked side by side: a triangle the game collapsed (its three
// corners one vertex) is a cut, one the file does not have is an addition. The record keeps, by
// tile and mesh, the cut triangles as runs of the file's own triangle numbers, and the additions
// with the building each belongs to and the new corners (world position and normal, colour, the
// facade attribute, uv), which export-scene.mjs leaves out of and adds to the city (where the
// scenery holds the game's front there).
//
//   node visionos/tools/capture-building-cuts.mjs           capture and write the record (about 12 minutes)
//   node visionos/tools/capture-building-cuts.mjs --check   exit 1 if the game's files, the route or this tool changed since
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { corridorKey, stations, SCENERY_DIR } from './capture-scenery.mjs';
import { createTileLoader } from '../../src/render/gltf-loader.ts';

const root = new URL('../../', import.meta.url);
const ROOT_PATH = fileURLToPath(root);
export const CUTS_FORMAT = 'fog-city-vision-building-cuts';
export const CUTS_FORMAT_VERSION = 2;
export const CUTS_FILE = (id) => new URL('building-cuts.json', SCENERY_DIR(id));
const TOOL = 'visionos/tools/capture-building-cuts.mjs';
/** The game's folders whose code and tiles decide the cuts, and this tool. */
const INPUTS = ['waterfront', 'src/render', 'src/io', 'src/geo', 'public/tiles/sf', TOOL];
/** A stop every this many of the scenery's stations along each way (100 m apart). */
const STOP_EVERY = 3;

/** Git object ids of the inputs: the committed trees of the game's folders, this tool's file as it is. */
export function cutInputs() {
  const out = {};
  for (const path of INPUTS) {
    try {
      out[path] = execFileSync('git', path.endsWith('.mjs') ? ['hash-object', path] : ['rev-parse', `HEAD:${path}`], { cwd: ROOT_PATH, encoding: 'utf8' }).trim();
    } catch { out[path] = null; }
  }
  return out;
}

/** Where the taxi stands: every STOP_EVERY-th scenery station of each way, and each way's last. */
export function cutStops(slice) {
  const { list } = stations(slice);
  return list.filter((st, i) => i % STOP_EVERY === 0 || list[i + 1]?.way !== st.way);
}

/**
 * Runs in the game's page (no closures: Playwright sends the source). Every loaded tile's mesh that
 * carries building ranges: its tile, name, index and vertex counts and how many of its triangles
 * are collapsed.
 */
function pageMeshes() {
  const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
  const out = [];
  scene.traverse((o) => {
    const g = o.geometry;
    if (!o.isMesh || !g?.index || !Array.isArray(g.userData?.fcBuildings)) return;
    let tile = o;
    while (tile && !/^tile:/.test(tile.name)) tile = tile.parent;
    if (!tile) return;
    const arr = g.index.array;
    let collapsed = 0;
    for (let i = 0; i + 2 < arr.length; i += 3) if (arr[i] === arr[i + 1] && arr[i] === arr[i + 2]) collapsed++;
    out.push({ tile: tile.name.slice(5), mesh: o.name, indexCount: arr.length, vertexCount: g.attributes.position.count, collapsed });
  });
  return out;
}

/**
 * Runs in the game's page: one tile mesh as the game has it now: its index, its building ranges, and
 * its vertices (position and normal in the world, colour, the facade attribute, uv).
 */
function pageMesh({ tile, mesh }) {
  const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
  const group = scene.getObjectByName(`tile:${tile}`);
  let o = null;
  group?.traverse((k) => { if (!o && k.isMesh && k.name === mesh && Array.isArray(k.geometry?.userData?.fcBuildings)) o = k; });
  if (!o) return null;
  o.updateMatrixWorld(true);
  const g = o.geometry, e = o.matrixWorld.elements, a = g.attributes, n = a.position.count;
  // (normals by the matrix itself: the tiles' matrices are rotations and translations)
  const P = [], N = [], C = [], F = [], U = [];
  for (let v = 0; v < n; v++) {
    const x = a.position.getX(v), y = a.position.getY(v), z = a.position.getZ(v);
    P.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    if (a.normal) { const p = a.normal.getX(v), q = a.normal.getY(v), r = a.normal.getZ(v); N.push(e[0] * p + e[4] * q + e[8] * r, e[1] * p + e[5] * q + e[9] * r, e[2] * p + e[6] * q + e[10] * r); }
    if (a.color) for (let c = 0; c < a.color.itemSize; c++) C.push(a.color.getComponent(v, c));
    if (a._facade) for (let c = 0; c < 4; c++) F.push(a._facade.getComponent(v, c));
    if (a.uv) U.push(a.uv.getX(v), a.uv.getY(v));
  }
  return {
    index: Array.from(g.index.array), ranges: g.userData.fcBuildings.map((r) => [...r]),
    vertices: { position: P, normal: a.normal ? N : null, color: a.color ? C : null, colorSize: a.color?.itemSize ?? 0, facade: a._facade ? F : null, uv: a.uv ? U : null },
  };
}

/** A tile's meshes as its file has them, through the game's own tile loader (as city.js streams it): index, ranges, world positions. */
async function fileMeshes(tile) {
  const bytes = readFileSync(new URL(`public/tiles/sf/${tile}.glb`, root));
  const gltf = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  gltf.scene.updateMatrixWorld(true);
  const out = new Map();
  gltf.scene.traverse((o) => {
    if (!o.isMesh || !o.geometry.index) return;
    const p = o.geometry.attributes.position, e = o.matrixWorld.elements, position = new Float64Array(p.count * 3);
    for (let v = 0; v < p.count; v++) {
      const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
      position.set([e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]], v * 3);
    }
    out.set(o.name, { index: o.geometry.index.array, vertexCount: p.count, ranges: o.userData.buildings ?? o.geometry.userData.fcBuildings ?? [], position });
  });
  return out;
}

/**
 * The game's mesh against the file's, building by building (the ranges both carry). A building the
 * game no longer ranges (the streamer cut it where it spans a street) is hidden whole. One whose range
 * kept its size is compared triangle for triangle: a collapsed one, or one the game re-pointed, is
 * hidden, and a re-pointed one that still has area is added as the game has it. One whose range grew
 * or shrank (the game spliced pieces in) is hidden whole and the game's triangles of it added. What
 * the game holds outside every range (a street-spans mesh is all its own) is added. Additions carry
 * their corners as the game has them, so a vertex it moved goes with them; a triangle the game kept
 * whose corner it moved (city.js's newer tile corrections set some buildings' feet on the street:
 * 0.125 m at t-10_-3) is hidden and added as the game has it, as a re-pointed one is.
 */
export function diffMesh(file, game) {
  const O = file?.index ?? [], F = game.index, v = game.vertices;
  const hide = [], add = [], owners = [];
  const tri = (A, t) => [A[t * 3], A[t * 3 + 1], A[t * 3 + 2]];
  const flat = (t) => t[0] === t[1] && t[0] === t[2];
  /** The file's vertex `k` is not where the game has it. */
  const moved = (k) => Math.hypot(v.position[k * 3] - file.position[k * 3], v.position[k * 3 + 1] - file.position[k * 3 + 1], v.position[k * 3 + 2] - file.position[k * 3 + 2]) > 0.001;
  const gameRanges = new Map(game.ranges.map(([id, first, count]) => [id, [first, count]]));
  const inRange = new Uint8Array(F.length / 3), keptFile = new Set();
  for (const [id, first, count] of file?.ranges ?? []) {
    const g = gameRanges.get(id);
    if (!g) { for (let t = first / 3; t < (first + count) / 3; t++) hide.push(t); continue; }
    for (let t = g[0] / 3; t < (g[0] + g[1]) / 3; t++) inRange[t] = 1;
    if (g[1] === count) {
      for (let k = 0; k < count / 3; k++) {
        const a = tri(O, first / 3 + k), b = tri(F, g[0] / 3 + k);
        if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && !a.some(moved)) { a.forEach((x) => keptFile.add(x)); continue; }
        hide.push(first / 3 + k);
        if (!flat(b)) { add.push(b); owners.push(id); }
      }
    } else {
      for (let t = first / 3; t < (first + count) / 3; t++) hide.push(t);
      for (let t = g[0] / 3; t < (g[0] + g[1]) / 3; t++) { const b = tri(F, t); if (!flat(b)) { add.push(b); owners.push(id); } }
    }
  }
  // (the game's own ranges the file does not have, and what lies outside every range)
  const fileIds = new Set((file?.ranges ?? []).map(([id]) => id));
  for (const [id, [first, count]] of gameRanges) {
    if (fileIds.has(id)) continue;
    for (let t = first / 3; t < (first + count) / 3; t++) { inRange[t] = 1; const b = tri(F, t); if (!flat(b)) { add.push(b); owners.push(id); } }
  }
  const covered = (file?.ranges ?? []).reduce((n, [, , count]) => n + count, 0);
  if (file && covered !== O.length) throw new Error(`the file's ranges hold ${covered} of its ${O.length} indices`);
  for (let t = 0; t < F.length / 3; t++) if (!inRange[t]) { const b = tri(F, t); if (!flat(b)) { add.push(b); owners.push(null); } }
  for (const k of keptFile) {
    const d = Math.hypot(v.position[k * 3] - file.position[k * 3], v.position[k * 3 + 1] - file.position[k * 3 + 1], v.position[k * 3 + 2] - file.position[k * 3 + 2]);
    if (d > 0.001) throw new Error(`the game moved vertex ${k} under a triangle it kept, by ${d.toFixed(3)} m`);
  }
  // the additions' corners as the game has them, each once
  const used = new Map(), out = { position: [], normal: v.normal ? [] : null, color: v.color ? [] : null, colorSize: v.colorSize, facade: v.facade ? [] : null, uv: v.uv ? [] : null };
  const r = (x, k) => Math.round(x * 10 ** k) / 10 ** k;
  const ref = (k) => {
    if (!used.has(k)) {
      used.set(k, used.size);
      out.position.push(...v.position.slice(k * 3, k * 3 + 3).map((x) => r(x, 4)));
      out.normal?.push(...v.normal.slice(k * 3, k * 3 + 3).map((x) => r(x, 5)));
      out.color?.push(...v.color.slice(k * v.colorSize, (k + 1) * v.colorSize).map((x) => r(x, 5)));
      out.facade?.push(...v.facade.slice(k * 4, k * 4 + 4).map((x) => r(x, 5)));
      out.uv?.push(...v.uv.slice(k * 2, k * 2 + 2).map((x) => r(x, 5)));
    }
    return used.get(k);
  };
  const triangles = add.map((t) => t.map(ref));
  hide.sort((a, b) => a - b);
  const runs = [];
  for (const t of hide) { const last = runs[runs.length - 1]; if (last && last[0] + last[1] === t) last[1]++; else if (!last || last[0] + last[1] < t) runs.push([t, 1]); }
  return { runs, added: triangles.length ? { triangles, owners, vertices: out } : null };
}

async function startVite(port) {
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT_PATH, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  vite.stdout.on('data', (d) => { log += d; });
  vite.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/waterfront/`); if (r.ok) return vite; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  vite.kill();
  throw new Error(`vite did not start:\n${log}`);
}

/** The cuts of every tile the game streams along the drive, as the page reads them. */
export async function captureCuts(id = 'embarcadero', { port = 5197, log = console.log, limit = Infinity } = {}) {
  const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  const stops = cutStops(slice).slice(0, limit);
  const vite = await startVite(port);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({
    executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const t0 = Date.now(), tiles = new Map(), files = new Map();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    page.setDefaultTimeout(600000);
    await page.addInitScript(() => {
      // the scene as three.js announces it (three's devtools hook); no drawing: nobody sees the frames
      const cap = (window.__cap = { scenes: [] });
      const hub = new EventTarget();
      hub.addEventListener('observe', (e) => { if (e.detail?.isScene) cap.scenes.push(e.detail); });
      window.__THREE_DEVTOOLS__ = hub;
      const P = self.WebGL2RenderingContext?.prototype;
      if (P) for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) if (P[k]) P[k] = function () {};
    });
    await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=clear&view=ferry`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 500 });
    log(`game at the menu after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await page.evaluate(() => document.getElementById('drive')?.click());
    await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { polling: 500, timeout: 120000 }).catch(() => {});
    const signature = () => page.evaluate(() => {
      const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
      let n = 0, k = 0;
      scene.traverse((o) => { if (o.isMesh) { n++; if (o.isInstancedMesh) k += o.count; } });
      return `${n}:${k}`;
    });
    for (const [i, st] of stops.entries()) {
      await page.evaluate(({ x, z, heading }) => window.__waterfront.placeCar(x, z, heading, 0), st);
      // settle: the same meshes and instance counts for three looks in a row
      let last = '', same = 0;
      for (let k = 0; k < 24 && same < 2; k++) {
        await page.waitForTimeout(1500);
        const now = await signature();
        same = now === last ? same + 1 : 0; last = now;
      }
      for (const m of await page.evaluate(pageMeshes)) {
        const key = `${m.tile}|${m.mesh}`, had = tiles.get(key);
        // (a mesh met again: the same counts as when it was read; the game's cuts are the same each time it streams a tile)
        if (had) {
          if (had.indexCount !== m.indexCount || had.collapsed !== m.collapsed) throw new Error(`${key}: the game cut its buildings differently at two stops`);
          continue;
        }
        if (!files.has(m.tile)) files.set(m.tile, await fileMeshes(m.tile));
        const file = files.get(m.tile).get(m.mesh) ?? null;
        const game = await page.evaluate(pageMesh, { tile: m.tile, mesh: m.mesh });
        if (!game) throw new Error(`${key}: gone from the scene while read`);
        let d;
        try { d = diffMesh(file, game); } catch (err) {
          writeFileSync(`/tmp/cuts-${m.tile}-${m.mesh.replace(/\W/g, '_')}.json`, JSON.stringify({ file: file ? { ...file, index: Array.from(file.index), position: Array.from(file.position) } : null, game }));
          throw new Error(`${key}: ${err.message}`);
        }
        tiles.set(key, { tile: m.tile, mesh: m.mesh, indexCount: m.indexCount, collapsed: m.collapsed, fileIndexCount: file?.index.length ?? 0, runs: d.runs, added: d.added });
      }
      log(`stop ${i + 1}/${stops.length} at ${st.way === 'course' ? 'route' : st.way} metre ${st.s.toFixed(0)}: ${tiles.size} tile meshes read (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
  } finally {
    await browser.close();
    vite.kill();
  }
  const list = [...tiles.values()].sort((a, b) => (a.tile + a.mesh < b.tile + b.mesh ? -1 : 1));
  return { slice, list, seconds: (Date.now() - t0) / 1000 };
}

export function readCuts(id = 'embarcadero') {
  const file = CUTS_FILE(id);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/** Why the committed record no longer answers for the game's files and route ([] when it does). */
export function cutsStale(id = 'embarcadero') {
  const committed = readCuts(id);
  if (!committed) return ['building-cuts.json missing'];
  const now = cutInputs(), slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  return [
    ...(committed.format !== CUTS_FORMAT || committed.formatVersion !== CUTS_FORMAT_VERSION ? ['another format'] : []),
    ...Object.keys(now).filter((k) => committed.capturedFrom?.[k] !== now[k]).map((k) => `${k} changed`),
    ...(committed.slice?.corridor !== corridorKey(slice) ? ['the slice\'s route changed'] : []),
  ];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const id = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? 'embarcadero';
  if (process.argv.includes('--check')) {
    const stale = cutsStale(id);
    if (stale.length) { console.error(`building cuts of ${id} are stale (${stale.join(', ')}): run node ${TOOL}`); process.exit(1); }
    const r = readCuts(id);
    console.log(`building cuts up to date (${r.tiles.length} tile meshes read, ${r.triangles} triangles cut and ${r.added} added in ${r.tiles.filter((t) => t.runs.length || t.added).length})`);
  } else {
    // (--stops=<n>: the first n stops only, a trial: the record is written to /tmp)
    const limit = Number(process.argv.find((a) => a.startsWith('--stops='))?.slice(8) ?? Infinity);
    const { slice, list, seconds } = await captureCuts(id, { limit });
    const record = {
      format: CUTS_FORMAT, formatVersion: CUTS_FORMAT_VERSION,
      slice: { id: slice.sliceId, corridor: corridorKey(slice) },
      capturedFrom: cutInputs(),
      source: 'waterfront/city.js prepareBuildingGeometry and the fronts\' mount: the triangles each site module collapses in a tile\'s building mesh',
      triangles: list.reduce((n, m) => n + m.runs.reduce((k, r) => k + r[1], 0), 0),
      added: list.reduce((n, m) => n + (m.added?.triangles.length ?? 0), 0),
      tiles: list,
    };
    const out = Number.isFinite(limit) ? new URL('file:///tmp/building-cuts-trial.json') : CUTS_FILE(id);
    writeFileSync(out, JSON.stringify(record) + '\n');
    const cut = list.filter((m) => m.runs.length || m.added);
    console.log(`wrote ${fileURLToPath(out)} in ${seconds.toFixed(0)} s: ${list.length} tile meshes, ${record.triangles} triangles cut and ${record.added} added in ${cut.length} (${cut.map((m) => `${m.tile} ${m.mesh} -${m.runs.reduce((k, r) => k + r[1], 0)} +${m.added?.triangles.length ?? 0}`).join(', ')})`);
  }
}
