// The far city for the app's far view (far-city.fcm): the far cells the game draws round the course,
// as its page had them (capture-far-city.mjs: the hulls and ground after the game's own trims), in the
// pictures the capture rendered from the game's far material, one set for each eye along the course.
//
//   top      the ground and the roofs: uv from the cell's picture from above (u east from its corner,
//            v north), the lattice's corners shared
//   palette  the walls: each triangle on a vertex trio of its own, its uvs on its own texel of the palette
//
// The game draws a far cell everywhere its streamed tiles are not (far-layer.ts FAR_DISCARD, a mask of
// the tiles in the scene). The app's tiles are the course's own, drawn by 1 km squares within the
// city's reach of the cab (scene.json city.drawM): so each cell is cut on the 500 m tile grid, what lies
// off the course's tiles is one piece, shown when the game's skyline picks the cell (far-selection.ts
// selectFarCells, far-budget.js STREET_SKYLINE), and what lies on a tile of the course is a piece for
// that tile's square, shown only while the app does not draw that square. Every vertex stands where the
// game has it, in true metres; the app places them for the eye with the land's fit (far-land.mjs
// LAND_FIT) where they lie past its knee, so that the far city and the land round the bay stand in
// the same order along every view ray, without the land's curvature (the game's far city has none).
import { readFarCity } from './capture-far-city.mjs';
import { stationEyes } from './capture-landforms.mjs';
import { LAND_FIT } from './far-land.mjs';
import { writeFCMesh } from './fcmesh.mjs';
import { readFileSync } from 'node:fs';
import { STREET_SKYLINE } from '../../waterfront/city/far-budget.js';

const root = new URL('../../', import.meta.url);
export const FAR_CITY_PACK = 'far-city.fcm';
const TILE_M = 500;
/** The app's city squares (export-scene.mjs CITY_CHUNK_M): a tile's square is `chunk_<i>_<j>`. */
const CHUNK_TILES = 2;
const chunkOf = (ix, iz) => `chunk_${Math.floor(ix / CHUNK_TILES)}_${Math.floor(iz / CHUNK_TILES)}`;

/** Clip a polygon [[x, y, z], ...] to lo <= p[axis] <= hi. */
function clip(poly, axis, lo, hi) {
  const cut = (pts, inside, at) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) { const t = (at - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
    }
    return out;
  };
  return cut(cut(poly, (p) => p[axis] >= lo, lo), (p) => p[axis] <= hi, hi);
}

/** Twice a triangle's area. */
const twiceArea = (p, q, r) => {
  const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  return Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
};

/**
 * A triangle cut on the tile grid: [{ ix, iz, tri: [[x,y,z] x3] | null }] (null: the whole triangle,
 * which lies in one tile; otherwise its pieces, fanned, each in the tile its centre lies in).
 */
export function cutOnTiles(a, b, c, tileM = TILE_M) {
  const xs = [a[0], b[0], c[0]], zs = [a[2], b[2], c[2]];
  const i0 = Math.floor(Math.min(...xs) / tileM), i1 = Math.floor(Math.max(...xs) / tileM);
  const j0 = Math.floor(Math.min(...zs) / tileM), j1 = Math.floor(Math.max(...zs) / tileM);
  if (i0 === i1 && j0 === j1) return [{ ix: i0, iz: j0, tri: null }];
  const out = [];
  for (let i = i0; i <= i1; i++) {
    const column = clip([a, b, c], 0, i * tileM, (i + 1) * tileM);
    if (column.length < 3) continue;
    for (let j = j0; j <= j1; j++) {
      const piece = clip(column, 2, j * tileM, (j + 1) * tileM);
      if (piece.length < 3) continue;
      const cx = piece.reduce((s, p) => s + p[0], 0) / piece.length, cz = piece.reduce((s, p) => s + p[2], 0) / piece.length;
      // (a piece on a grid line belongs to the one tile its centre is in)
      if (Math.floor(cx / tileM) !== i || Math.floor(cz / tileM) !== j) continue;
      // (the clip can repeat a corner where a side runs along a grid line: a fan triangle with no
      // area there sits on the line, so in neither tile; it draws nothing and is left out)
      for (let k = 1; k + 1 < piece.length; k++) {
        const tri = [piece[0], piece[k], piece[k + 1]];
        if (twiceArea(...tri) > 1e-9) out.push({ ix: i, iz: j, tri });
      }
    }
  }
  return out;
}

const faceNormal = (p, q, r) => {
  const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], len = Math.hypot(...f) || 1;
  return f.map((v) => v / len);
};

/** far-city.fcm and the scene's record of it; null when nothing was captured. */
export async function farCityPack(slice) {
  const got = readFarCity();
  if (!got) return null;
  const { record, files, geometry } = got;
  const eyes = stationEyes(slice);
  if (JSON.stringify(eyes) !== JSON.stringify(record.eyes)) throw new Error('far city: the course moved since its pictures were drawn (run node visionos/tools/capture-far-city.mjs)');
  const manifest = JSON.parse(readFileSync(new URL('public/tiles/sf/manifest.json', root), 'utf8'));
  const courseTiles = new Set(slice.tiles.map((t) => `${t.ix},${t.iz}`));
  const images = [], materials = [], nodes = [], masses = [], cells = [];
  const stats = { cut: 0, onTiles: 0, triangles: 0, vertices: 0 };
  for (const cell of record.cells) {
    const geo = geometry.find((g) => g.id === cell.id);
    if (!geo || geo.top.length / 3 !== cell.top || geo.walls.length / 3 !== cell.walls) throw new Error(`far city: ${cell.id}'s geometry is not the one its pictures were drawn on`);
    if (!manifest.far.some((c) => c.id === cell.id)) throw new Error(`far city: ${cell.id} is not among the game's far cells`);
    const P = geo.positions, at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    // (the pictures, one material a kind and eye, shared by every piece of the cell)
    const made = new Map();
    const looks = (kind) => made.get(kind) ?? made.set(kind, cell.stations.map((st, k) => {
      const f = kind === 'top' ? st.top : st.palette;
      images.push({ bytes: files.get(f.file), mime: f.file.endsWith('.jpg') ? 'image/jpeg' : 'image/png', name: f.file });
      const name = `far-${cell.id}-${kind}-${k}`;
      materials.push({ name, base: [1, 1, 1, 1], baseTex: images.length - 1, unlit: true, wrap: 'clamp', ...(kind === 'palette' ? { filter: 'nearest' } : {}), farCell: cell.id, station: k });
      return { name, index: materials.length - 1 };
    })).get(kind);
    // pieces by where they are drawn: off the course's tiles (key '') or on one of its squares
    const groups = new Map();
    const group = (key) => groups.get(key) ?? groups.set(key, { top: { positions: [], uvs: [], indices: [], shared: new Map() }, walls: { positions: [], uvs: [], indices: [] } }).get(key);
    const w = cell.width * cell.texel, h = cell.height * cell.texel;
    const topUv = (p) => [(p[0] - cell.x0) / w, 1 - (p[2] - cell.z0) / h];
    const placeOf = (ix, iz) => (courseTiles.has(`${ix},${iz}`) ? chunkOf(ix, iz) : '');
    for (let t = 0; t < geo.top.length; t += 3) {
      const ids = [geo.top[t], geo.top[t + 1], geo.top[t + 2]], pts = ids.map(at);
      for (const piece of cutOnTiles(...pts)) {
        const key = placeOf(piece.ix, piece.iz), g = group(key).top;
        if (piece.tri) stats.cut++;
        if (key) stats.onTiles++;
        const corners = piece.tri ?? pts;
        corners.forEach((p, k) => {
          // (a whole triangle's corners stay shared with its neighbours in the same piece group)
          const shareKey = piece.tri ? null : ids[k];
          let v = shareKey == null ? undefined : g.shared.get(shareKey);
          if (v === undefined) {
            v = g.positions.length / 3;
            g.positions.push(...p); g.uvs.push(...topUv(p));
            if (shareKey != null) g.shared.set(shareKey, v);
          }
          g.indices.push(v);
        });
      }
    }
    const cols = cell.stations[0].palette?.cols ?? 1, rows = cell.stations[0].palette?.rows ?? 1;
    for (let t = 0; t < geo.walls.length; t += 3) {
      const n = t / 3, u = ((n % cols) + 0.5) / cols, v = 1 - (Math.floor(n / cols) + 0.5) / rows;
      const pts = [geo.walls[t], geo.walls[t + 1], geo.walls[t + 2]].map(at);
      for (const piece of cutOnTiles(...pts)) {
        const key = placeOf(piece.ix, piece.iz), g = group(key).walls;
        if (piece.tri) stats.cut++;
        if (key) stats.onTiles++;
        for (const p of piece.tri ?? pts) { g.indices.push(g.positions.length / 3); g.positions.push(...p); g.uvs.push(u, v); }
      }
    }
    for (const [key, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
      for (const kind of ['top', 'walls']) {
        const part = g[kind];
        if (!part.indices.length) continue;
        const n = part.positions.length / 3, normals = new Float32Array(n * 3);
        if (kind === 'top') for (let i = 0; i < n; i++) normals[i * 3 + 1] = 1;
        else for (let i = 0; i < part.indices.length; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => part.indices[i + k]), f = faceNormal(...[a, b, c].map((v) => part.positions.slice(v * 3, v * 3 + 3)));
          for (const v of [a, b, c]) normals.set(f, v * 3);
        }
        const list = looks(kind === 'top' ? 'top' : 'palette');
        const node = `far-${cell.id}-${kind}${key ? `-${key}` : ''}`;
        nodes.push({ name: node, parts: [{ material: list[0].index, positions: Float32Array.from(part.positions), normals, uvs: Float32Array.from(part.uvs), indices: Uint32Array.from(part.indices) }] });
        let near = Infinity, far = 0;
        for (const e of eyes) for (let i = 0; i < n; i++) {
          const d = Math.hypot(part.positions[i * 3] - e[0], part.positions[i * 3 + 2] - e[2]);
          if (d < near) near = d; if (d > far) far = d;
        }
        masses.push({ id: node.slice(4), node, cell: cell.id, ...(key ? { chunk: key } : {}), kind: kind === 'top' ? 'top' : 'palette', curve: false,
          materials: list.map((l) => l.name), vertices: n, triangles: part.indices.length / 3, nearM: Math.round(near), farM: Math.round(far) });
        stats.triangles += part.indices.length / 3; stats.vertices += n;
      }
    }
  }
  // (every cell the game picks among, those with nothing drawn too: the picking's places are theirs)
  for (const c of manifest.far) if (typeof c.glb === 'string') cells.push({ id: c.id, bbox: c.bbox });
  const bytes = writeFCMesh({ materials, images, nodes, meta: { kind: 'far-city' } });
  return {
    bytes,
    view: {
      file: FAR_CITY_PACK, source: "the game's far cells (src/render/far-layer.ts) as its page draws them, in the pictures of visionos/tools/capture-far-city.mjs (Resources/FarCity)",
      stations: eyes, fit: LAND_FIT, weather: record.weather, budget: STREET_SKYLINE, cells, masses,
      cut: { tileM: TILE_M, chunkTiles: CHUNK_TILES, pieces: stats.cut, onCourseTiles: stats.onTiles }, triangles: stats.triangles, vertices: stats.vertices,
    },
  };
}
