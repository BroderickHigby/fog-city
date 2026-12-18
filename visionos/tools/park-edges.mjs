// Golden Gate Park's kerb dressing and road shoulders, made by the game's own code.
//
// Inside the park the game dresses the side streets' raised strips (waterfront/ggp-ground/kerbs.js
// dressParkWalks, which roadside.js calls for every chunk its curb stream puts up): a walk over the
// strip's top (scored concrete, or a planted verge behind a precast kerb band where the park has no
// sidewalk on that side), the kerb's face carried down under the asphalt, road grime in the gutter, and
// a verge of lawn from the back of the walk down to the ground. It also lays the park drives' shoulders,
// turf from just under the asphalt's edge down to the lawn, by 256 m tiles near the eye. The walks are
// drawn in the park's walk material (ggp-ground/walk-material.js), the verges and shoulders in its
// ground material (ground-material.js, reading the park overview where a patch reads its aerial).
//
// This runs that code here, in Node, over the same world, strips and drives the game gives it (the
// strips from the game's own curb stream, as export-scene.mjs exportSideCurbs makes them; the ground
// is main.js's terrainGround, meshGroundHeight over the city's world): the meshes are the game's own.
// capture-park-ground.mjs bakes their colour from the game's shaders; export-scene.mjs cuts them into
// the scene. Not carried: the gutters' grime (a see-through film on the road at the kerb's foot).
import * as T from 'three';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { setParkGround, dressParkWalks, inGoldenGatePark, inPanhandle } from '../../waterfront/ggp-ground/kerbs.js';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { loadWorld } from '../../waterfront/world.mjs';
import { createNeighborhoodCurbs, NEIGHBORHOOD_DEFAULTS, CHUNK_M } from '../../waterfront/neighborhood-curbs.mjs';
import { curbRoads } from '../../waterfront/presidio-frontages/site.mjs';
import { COURSE } from '../../waterfront/race/course.mjs';
import { createDriveCore, alongWays } from '../core/drive-core.mjs';
import { corridorOf, REACH_M } from './capture-scenery.mjs';

const root = new URL('../../', import.meta.url);

/** The game's names of the dressing's meshes (kerbs.js dressRun `add(...)`, buildShoulderTile). */
export const EDGE_NAMES = Object.freeze({
  walks: 'Golden Gate Park walks', verges: 'Golden Gate Park verges', gutters: 'Golden Gate Park gutters',
  shoulders: 'Golden Gate Park road shoulders',
});
/** The game's files the dressing's shape comes from (its look: capture-park-ground.mjs SOURCES). */
export const EDGE_SOURCES = Object.freeze([
  'waterfront/ggp-ground/kerbs.js', 'waterfront/ggp-ground/walk-profile.mjs', 'waterfront/ggp-ground/walks.json',
  'waterfront/ggp-ground/site.mjs', 'waterfront/curbs.mjs', 'waterfront/neighborhood-curbs.mjs', 'waterfront/roadside.js',
]);
/** A walk vertex's `ggWalk.z` at or over this is the kerb's face (kerbs.js: kind 2), drawn from the face's swatch. */
export const FACE_KIND = 1.5;

let city = null;
/**
 * The city's world and the game's curb stream over it, as main.js gives roadside.js its roads (and
 * export-scene its side kerbs), loaded once a process.
 */
export function cityCurbs() {
  city ??= (async () => {
    const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
    const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
    const markings = await loaded.streetJson('street-markings.json');
    const roads = curbRoads(loaded.roads);
    const stream = createNeighborhoodCurbs(roads, loaded.world, { route: loaded.route, markings });
    return { loaded, stream, roads, ground: (x, z) => meshGroundHeight(loaded.world, x, z) };
  })();
  return city;
}

/** The drive's ways as points every 4 m (the course, then the park ride). */
export const wayLine = (slice) => alongWays(createDriveCore(slice).ways, 4).map((p) => [p.x, p.z]);

/**
 * The curb stream's chunks the cab can have up: each within the stream's load radius of a cab within
 * COURSE.onRoute of the ways, as [cx, cz] (export-scene.mjs draws each that has strips).
 */
export function curbChunks(line) {
  const reach = NEIGHBORHOOD_DEFAULTS.loadM + COURSE.onRoute;
  const away = (x0, z0, x1, z1) => { let best = Infinity; for (const [x, z] of line) best = Math.min(best, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1))); return best; };
  const xs = line.map((p) => p[0]), zs = line.map((p) => p[1]), out = [];
  for (let cx = Math.floor((Math.min(...xs) - reach) / CHUNK_M); cx <= Math.floor((Math.max(...xs) + reach) / CHUNK_M); cx++)
    for (let cz = Math.floor((Math.min(...zs) - reach) / CHUNK_M); cz <= Math.floor((Math.max(...zs) + reach) / CHUNK_M); cz++)
      if (away(cx * CHUNK_M, cz * CHUNK_M, (cx + 1) * CHUNK_M, (cz + 1) * CHUNK_M) <= reach) out.push([cx, cz]);
  return { reach, chunks: out };
}

/** Whom the game has dress a strip segment (kerbs.js dressParkWalks, by the segment's middle): 'park', 'panhandle' or null. */
export function dressedBy(g) {
  const x = (g.a.x + g.b.x) / 2, z = (g.a.z + g.b.z) / 2;
  return inGoldenGatePark(x, z) ? 'park' : inPanhandle(x, z) ? 'panhandle' : null;
}

/** A mesh's arrays in the world (the game's meshes here are made in it), with its attribute `extra` if any. */
function arrays(mesh, extra = null) {
  const g = mesh.geometry;
  mesh.updateMatrixWorld(true);
  if (!mesh.matrixWorld.equals(new T.Matrix4())) throw new Error(`park edges: ${mesh.name} is moved`);
  const out = { positions: Float32Array.from(g.getAttribute('position').array), normals: Float32Array.from(g.getAttribute('normal').array), indices: Uint32Array.from(g.getIndex().array) };
  if (extra) out[extra] = Float32Array.from(g.getAttribute(extra).array);
  return out;
}

/** Several meshes' arrays in one, keeping only the triangles `keep(cx, cz)` keeps by their middle. */
export function joinGeometry(list, keep = () => true, extra = null) {
  const P = [], N = [], X = [], I = [];
  const size = extra ? 4 : 0;
  for (const g of list) {
    const map = new Map();
    for (let t = 0; t < g.indices.length; t += 3) {
      const c = [g.indices[t], g.indices[t + 1], g.indices[t + 2]];
      const x = (g.positions[c[0] * 3] + g.positions[c[1] * 3] + g.positions[c[2] * 3]) / 3, z = (g.positions[c[0] * 3 + 2] + g.positions[c[1] * 3 + 2] + g.positions[c[2] * 3 + 2]) / 3;
      if (!keep(x, z)) continue;
      for (const v of c) {
        let j = map.get(v);
        if (j === undefined) {
          j = P.length / 3; map.set(v, j);
          P.push(g.positions[v * 3], g.positions[v * 3 + 1], g.positions[v * 3 + 2]);
          N.push(g.normals[v * 3], g.normals[v * 3 + 1], g.normals[v * 3 + 2]);
          for (let k = 0; k < size; k++) X.push(g[extra][v * size + k]);
        }
        I.push(j);
      }
    }
  }
  const out = { positions: Float32Array.from(P), normals: Float32Array.from(N), indices: Uint32Array.from(I) };
  if (extra) out[extra] = Float32Array.from(X);
  return out;
}

let made = null;
/**
 * The game's dressing of the park's strips and its road shoulders along the drive:
 * - `chunks`: by the curb stream's key ("cx,cz"), each chunk's walks (with the game's `ggWalk`: metres
 *   along, metres across from the kerb line, kind, strip width) and verges, as dressParkWalks adds them
 *   to the chunk's mesh;
 * - `shoulders`: the shoulder tiles the game builds while the cab is on the ride (each within
 *   SHOULDER.build of an eye on the ways), their triangles whose middle is within the scenery's corridor
 *   (capture-scenery.mjs corridorOf, REACH_M), as one mesh;
 * - `dressed`: the strip segments dressed. Made once a process (kerbs.js keeps its state in its module).
 */
export async function parkEdges(slice, curbs = null) {
  if (made) return made;
  const { stream, ground } = curbs ?? (await cityCurbs());
  const line = wayLine(slice);
  const scene = new T.Group();
  const stand = (name) => Object.assign(new T.MeshBasicMaterial(), { name });
  // (the game's materials come from walk-material.js in its page; here the shapes are all that is wanted)
  const api = setParkGround(scene, (x, z) => ground(x, z), () => ({ lawn: stand('ggp-verge'), walk: stand('ggp-walk'), gutter: stand('ggp-gutter'), walkFree: stand('panhandle-walk'), panhandleLawn: stand('panhandle-verge') }));
  // the shoulders: the eye along the ways, as often as it takes the game to build every tile in reach
  for (let pass = 0; pass < 100; pass++) {
    const before = api.info().shoulderTiles;
    for (let i = 0; i < line.length; i += 12) api.update({ x: line[i][0], y: 1.2, z: line[i][1] });
    if (api.info().shoulderTiles === before) break;
    if (pass === 99) throw new Error('park edges: the shoulder tiles kept coming');
  }
  const tiles = scene.children.filter((m) => m.isMesh);
  if (tiles.some((m) => m.name !== EDGE_NAMES.shoulders)) throw new Error(`park edges: the game's scene has ${[...new Set(tiles.map((m) => m.name))].join(', ')}`);
  const corridor = corridorOf(createDriveCore(slice), slice, REACH_M);
  const shoulders = joinGeometry(tiles.map((m) => arrays(m)), corridor);
  // the strips: each chunk's, dressed as roadside.js's curb view has the game dress them
  const chunks = new Map();
  let dressed = 0;
  for (const [cx, cz] of curbChunks(line).chunks) {
    const chunk = stream.inspectChunk(cx, cz);
    if (!chunk.segments.length) continue;
    const by = chunk.segments.map(dressedBy);
    if (by.includes('panhandle')) throw new Error(`park edges: chunk ${chunk.key} has Panhandle strips (its own walk and lawn: not carried)`);
    const n = by.filter(Boolean).length;
    if (!n) continue;
    const mesh = new T.Mesh(new T.BufferGeometry(), stand('strip'));
    dressParkWalks(mesh, chunk.segments);
    const named = (name) => { const m = mesh.children.filter((c) => c.name === name); if (m.length !== 1) throw new Error(`park edges: chunk ${chunk.key} has ${m.length} "${name}"`); return m[0]; };
    if (mesh.children.length !== 3) throw new Error(`park edges: the game dressed chunk ${chunk.key} with ${mesh.children.map((c) => c.name).join(', ')}`);
    chunks.set(chunk.key, { walks: arrays(named(EDGE_NAMES.walks), 'ggWalk'), verges: arrays(named(EDGE_NAMES.verges)), segments: n });
    named(EDGE_NAMES.gutters);
    dressed += n;
  }
  if (api.info().dressedSegments !== dressed) throw new Error(`park edges: the game dressed ${api.info().dressedSegments} segments, not ${dressed}`);
  made = { chunks, shoulders, dressed, tiles: tiles.length };
  return made;
}

/** A hash of the edges' geometry (the bake's record keeps it: a change of shape asks for a new bake). */
export function edgeHash(edges) {
  const h = createHash('sha256');
  const add = (g) => { for (const k of ['positions', 'normals', 'indices', 'ggWalk']) if (g[k]) h.update(Buffer.from(g[k].buffer, g[k].byteOffset, g[k].byteLength)); };
  add(edges.shoulders);
  for (const key of [...edges.chunks.keys()].sort()) { h.update(key); add(edges.chunks.get(key).walks); add(edges.chunks.get(key).verges); }
  return h.digest('hex');
}

/** The walks' triangles that are the kerb's face (every corner of kind FACE_KIND or over), and the rest. */
export function faceSplit(walks) {
  const face = [], top = [];
  for (let t = 0; t < walks.indices.length; t += 3) {
    const c = [walks.indices[t], walks.indices[t + 1], walks.indices[t + 2]];
    (c.every((v) => walks.ggWalk[v * 4 + 2] >= FACE_KIND) ? face : top).push(t / 3);
  }
  return { face, top };
}

/**
 * The walk shader's precast kerb band (walk-material.js: `kerbBand = 1.0 - smoothstep(0.15 - lineW, 0.15 + lineW, t)`,
 * t the walk's metres across from the kerb line): its stone, 15 cm, is finer than a picture from above
 * at the walks' texels holds (0.25 m nearest the ride), so the scene draws it from a swatch, as the face.
 */
export const KERB_BAND_M = 0.15;
/**
 * The walks' triangles that are not the kerb's face, cut along the kerb band's back edge (ggWalk's t =
 * KERB_BAND_M): `band` the band's top and its chamfered nose, toward the road, and `rest` the walk or
 * verge top behind it; each a geometry as the walks' (positions, normals, ggWalk, indices), the
 * attributes carried along the cut and the normals made unit again.
 */
export function bandSplit(walks) {
  const { top } = faceSplit(walks);
  const make = () => ({ positions: [], normals: [], ggWalk: [], indices: [] });
  const band = make(), rest = make();
  const corner = (v) => [walks.positions[v * 3], walks.positions[v * 3 + 1], walks.positions[v * 3 + 2], walks.normals[v * 3], walks.normals[v * 3 + 1], walks.normals[v * 3 + 2],
    walks.ggWalk[v * 4], walks.ggWalk[v * 4 + 1], walks.ggWalk[v * 4 + 2], walks.ggWalk[v * 4 + 3]];
  // (the side of t = KERB_BAND_M kept: sign 1 the band, -1 the rest; a corner on the line is in both)
  const clip = (poly, sign) => {
    const res = [];
    for (let k = 0; k < poly.length; k++) {
      const a = poly[k], b = poly[(k + 1) % poly.length], da = sign * (a[7] - KERB_BAND_M), db = sign * (b[7] - KERB_BAND_M);
      if (da <= 0) res.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const f = da / (da - db); res.push(a.map((x, n) => x + (b[n] - x) * f)); }
    }
    return res;
  };
  const emit = (g, poly) => {
    if (poly.length < 3) return;
    let area = 0;
    for (let k = 1; k + 1 < poly.length; k++) {
      const a = poly[0], b = poly[k], c = poly[k + 1];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    }
    if (area < 1e-6) return;
    const base = g.positions.length / 3;
    for (const c of poly) {
      const l = Math.hypot(c[3], c[4], c[5]) || 1;
      g.positions.push(c[0], c[1], c[2]); g.normals.push(c[3] / l, c[4] / l, c[5] / l); g.ggWalk.push(c[6], c[7], c[8], c[9]);
    }
    for (let k = 1; k + 1 < poly.length; k++) g.indices.push(base, base + k, base + k + 1);
  };
  for (const t of top) {
    const poly = [0, 1, 2].map((k) => corner(walks.indices[t * 3 + k]));
    emit(band, clip(poly, 1)); emit(rest, clip(poly, -1));
  }
  const typed = (g) => ({ positions: Float32Array.from(g.positions), normals: Float32Array.from(g.normals), ggWalk: Float32Array.from(g.ggWalk), indices: Uint32Array.from(g.indices) });
  return { band: typed(band), rest: typed(rest) };
}

/**
 * A mesh's triangles cut by the grid of `cell` m squares: each piece { i, j, corners }, a corner being
 * [x, y, z, nx, ny, nz] (the normal carried along the cut and made unit again). `only`: the triangles to cut.
 */
export function gridPieces(g, cell, only = null) {
  const out = [];
  const clip = (poly, axis, at, sign) => {
    const res = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = (a[axis] - at) * sign, db = (b[axis] - at) * sign;
      if (da >= 0) res.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); res.push(a.map((v, k) => v + (b[k] - v) * t)); }
    }
    return res;
  };
  const list = only ?? Array.from({ length: g.indices.length / 3 }, (_, t) => t);
  for (const t of list) {
    const poly = [0, 1, 2].map((k) => { const v = g.indices[t * 3 + k]; return [g.positions[v * 3], g.positions[v * 3 + 1], g.positions[v * 3 + 2], g.normals[v * 3], g.normals[v * 3 + 1], g.normals[v * 3 + 2]]; });
    const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[2]);
    for (let i = Math.floor(Math.min(...xs) / cell); i <= Math.floor(Math.max(...xs) / cell); i++) {
      let strip = clip(clip(poly, 0, i * cell, 1), 0, (i + 1) * cell, -1);
      if (strip.length < 3) continue;
      for (let j = Math.floor(Math.min(...zs) / cell); j <= Math.floor(Math.max(...zs) / cell); j++) {
        const piece = clip(clip(strip, 2, j * cell, 1), 2, (j + 1) * cell, -1);
        if (piece.length < 3) continue;
        // (a sliver the cut leaves along a grid line, no area from above or edge on: nothing to draw)
        let area = 0;
        for (let k = 1; k + 1 < piece.length; k++) {
          const a = piece[0], b = piece[k], c = piece[k + 1];
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
        }
        if (area < 1e-6) continue;
        for (const p of piece) { const l = Math.hypot(p[3], p[4], p[5]) || 1; p[3] /= l; p[4] /= l; p[5] /= l; }
        out.push({ i, j, corners: piece });
      }
    }
  }
  return out;
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
/**
 * The scene's part of one family of edges (FCMesh arrays): `pieces` (gridPieces on the family's grid)
 * each reading its block's place in the family's atlas (`rec`: park-ground.json edges.families[family]),
 * as export-scene.mjs parkPart reads a patch's (rows from the north, v = 1 at the atlas's top). `face`
 * ({ g, tris }: the walks and their face triangles) reads the face swatch (`rec.face`) at the middle of
 * its run, by each corner's height up the face (ggWalk's width over `swatch.top` of `swatch.side`).
 * `band` ({ g }: bandSplit's band) reads the band swatch (`rec.band`) the same way, by each corner's
 * metres across from the kerb line (ggWalk's t over `bandSwatch.across`).
 */
export function edgePart(rec, pieces, { face = null, swatch = null, band = null, bandSwatch = null } = {}) {
  const { width: W, height: H } = rec.atlas;
  const blocks = new Map(rec.blocks.map((b) => [b.key, b]));
  const P = [], N = [], U = [], I = [], at = new Map();
  const vertex = (c, u, v) => {
    const p = [round(c[0], 4), round(c[1], 4), round(c[2], 4)], n = [round(c[3], 5), round(c[4], 5), round(c[5], 5)], uv = [round(u, 7), round(v, 7)];
    const key = [...p, ...n, ...uv].join(',');
    let j = at.get(key);
    if (j === undefined) { j = P.length / 3; at.set(key, j); P.push(...p); N.push(...n); U.push(...uv); }
    return j;
  };
  for (const piece of pieces) {
    const b = blocks.get(`${piece.i},${piece.j}`);
    if (!b) throw new Error(`park edges: no block ${piece.i},${piece.j} in the pictures: run node visionos/tools/capture-park-ground.mjs`);
    const idx = piece.corners.map((c) => vertex(c, (b.at[0] + (c[0] - b.bounds[0]) / b.texel) / W, 1 - (b.at[1] + (c[2] - b.bounds[1]) / b.texel) / H));
    for (let k = 1; k + 1 < idx.length; k++) if (idx[0] !== idx[k] && idx[k] !== idx[k + 1] && idx[0] !== idx[k + 1]) I.push(idx[0], idx[k], idx[k + 1]);
  }
  if (face) {
    const f = rec.face, g = face.g, u = (f.at[0] + swatch.side / 2 / f.texel) / W;
    for (const t of face.tris) for (let k = 0; k < 3; k++) {
      const v = g.indices[t * 3 + k], up = Math.min(1, Math.max(0, g.ggWalk[v * 4 + 3] / swatch.top));
      const c = [g.positions[v * 3], g.positions[v * 3 + 1], g.positions[v * 3 + 2], g.normals[v * 3], g.normals[v * 3 + 1], g.normals[v * 3 + 2]];
      I.push(vertex(c, u, 1 - (f.at[1] + (up * swatch.side) / f.texel) / H));
    }
  }
  if (band) {
    // (the band's top and nose read the band swatch at its middle along, by their metres across from the kerb line)
    const f = rec.band, g = band.g, u = (f.at[0] + bandSwatch.side / 2 / f.texel) / W;
    for (const v of g.indices) {
      const across = Math.min(1, Math.max(0, g.ggWalk[v * 4 + 1] / bandSwatch.across));
      const c = [g.positions[v * 3], g.positions[v * 3 + 1], g.positions[v * 3 + 2], g.normals[v * 3], g.normals[v * 3 + 1], g.normals[v * 3 + 2]];
      I.push(vertex(c, u, 1 - (f.at[1] + (across * bandSwatch.side) / f.texel) / H));
    }
  }
  return { positions: P, normals: N, uvs: U, indices: I };
}
