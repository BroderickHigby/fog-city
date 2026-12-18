// The game's ground cover on the course's tiles, laid out for its bake (capture-ground-cover.mjs) and
// for the scene (export-scene.mjs), which must agree on it.
//
// The game grows grass and scrub on every piece of a near tile's ground that is not road, sidewalk,
// plaza or under a building (waterfront/city/ground-cover.js): as a tile loads, the streamer drops its
// ground's triangles on the water (src/render/tile-streamer.ts dropWaterTriangles), then city.js's
// tintGround runs parks.ts tintParks (no park district reaches these tiles) and the cover's tintNear,
// which turns those vertices cover green; the shared ground
// material's fcGroundCover then draws grass and scrub over them in the amount their colour says, and
// shades all ground by its slope. Here the same three steps run on the same tiles, with the roads and
// buildings the game hands its city (loadWorld's road graph and world.cells), and every 10 m cell of
// the ground lattice that holds a triangle with a green corner is given a place in one picture (the
// atlas) at a texel by how near the course it comes: its own square near the course, a 50 m block's
// farther off.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { loadWorld } from '../../waterfront/world.mjs';
import { createGroundCover } from '../../waterfront/city/ground-cover.js';
import { dropWaterTriangles } from '../../src/render/tile-streamer.ts';
import { wayPoints } from '../core/slices.mjs';
import { parkShapes, tintParks } from '../../src/render/parks.ts';

const root = new URL('../../', import.meta.url);

/**
 * cellM: the ground lattice's cell; blockM: a far block (cells farther than the last `near` reach share
 * one); near / far: [reach in metres from the course, texel in metres] for cells and blocks; border:
 * texels round each place in the atlas from the ground beyond it (so filtering and the first mip levels
 * read real ground); atlasWidth: the atlas's width in texels; liftM: how far above the ground the app
 * lays the cover (the ground keeps its paving under it): under the game's lawn beds (src/render/grass.ts
 * grass-surface, 2 cm over the ground and pulled forward, in the scenery capture), which cover it in
 * the game too. The lift is not in the layout's hash: it moves no picture.
 */
export const COVER = Object.freeze({
  cellM: 10, blockM: 50, border: 2, atlasWidth: 2048, liftM: 0.01,
  near: Object.freeze([Object.freeze([40, 0.25]), Object.freeze([150, 0.5]), Object.freeze([400, 1])]),
  far: Object.freeze([Object.freeze([Infinity, 2.5])]),
});

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
let io = null;
async function reader() {
  if (io) return io;
  await MeshoptDecoder.ready;
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  return io;
}

/** A tile's ground as the game's streamer has it: world positions, normals, RGBA colours (linear, 0..1), triangles. */
async function tileGround(name) {
  const doc = await (await reader()).read(fileURLToPath(new URL(`public/tiles/sf/${name}.glb`, root)));
  for (const node of doc.getRoot().listNodes()) {
    if (node.getName() !== 'ground' || !node.getMesh()) continue;
    const [prim, ...more] = node.getMesh().listPrimitives();
    if (more.length) throw new Error(`${name}: its ground has ${more.length + 1} primitives`);
    const m = new Matrix4().fromArray(node.getWorldMatrix());
    const pos = prim.getAttribute('POSITION'), nrm = prim.getAttribute('NORMAL'), col = prim.getAttribute('COLOR_0');
    if (!pos || !nrm || !col) throw new Error(`${name}: its ground lacks positions, normals or colours`);
    const n = pos.getCount(), e = [];
    const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), colours = new Float32Array(n * 4);
    const me = m.elements, size = col.getElementSize();
    for (let i = 0; i < n; i++) {
      pos.getElement(i, e);
      positions.set([me[0] * e[0] + me[4] * e[1] + me[8] * e[2] + me[12], me[1] * e[0] + me[5] * e[1] + me[9] * e[2] + me[13], me[2] * e[0] + me[6] * e[1] + me[10] * e[2] + me[14]], i * 3);
      nrm.getElement(i, e);
      const d = [me[0] * e[0] + me[4] * e[1] + me[8] * e[2], me[1] * e[0] + me[5] * e[1] + me[9] * e[2], me[2] * e[0] + me[6] * e[1] + me[10] * e[2]], l = Math.hypot(...d) || 1;
      normals.set(d.map((v) => v / l), i * 3);
      col.getElement(i, e);
      colours.set([e[0], e[1], e[2], size === 4 ? e[3] : 1], i * 4);
    }
    return { positions, normals, colours, indices: Uint32Array.from(prim.getIndices().getArray()) };
  }
  return null;
}

/** The drive's points (the itinerary's and the park ride's streets', as the far city measures nearness), indexed by 50 m squares. */
function courseIndex(slice) {
  const grid = new Map();
  for (const p of wayPoints(slice)) {
    const k = `${Math.floor(p[0] / 50)},${Math.floor(p[1] / 50)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)).push(p);
  }
  return (x, z) => {
    const i = Math.floor(x / 50), j = Math.floor(z / 50);
    let best = Infinity;
    for (let r = 0; ; r++) {
      for (let a = i - r; a <= i + r; a++) for (let b = j - r; b <= j + r; b++) {
        if (Math.max(Math.abs(a - i), Math.abs(b - j)) !== r) continue;
        for (const p of grid.get(`${a},${b}`) ?? []) best = Math.min(best, Math.hypot(p[0] - x, p[1] - z));
      }
      // (a point in ring r is at least (r - 1) * 50 m off; once the best found is nearer than that, no farther ring holds a nearer one)
      if (best <= r * 50 || r > 400) return best;
    }
  };
}

const texelOf = (rules, d) => { const r = rules.find(([reach]) => d < reach); if (!r) throw new Error(`no texel for ${d} m`); return r[1]; };

/**
 * The cover on the slice's tiles and its atlas. Every tile's ground (dropped and tinted as the game does
 * it), which of its vertices the cover turned green, and the places in the atlas: for each, its world
 * square (x0, z0, sizeM), texel and size in texels (without the border) and its corner in the atlas
 * (ax, ay: the border's corner, rows from the top, the top row the square's north edge).
 */
export async function coverLayout(slice, { log = () => {} } = {}) {
  const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
  const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const cover = createGroundCover({ roads: loaded.roads, cells: loaded.world.cells });
  // (city.js: the districts layer the manifest names, its park districts)
  const manifest = JSON.parse(read('manifest.json'));
  const parks = parkShapes(JSON.parse(read(manifest.layers?.districts ?? 'districts.json')));
  const near = courseIndex(slice);
  const { cellM, blockM, border } = COVER, lastNear = COVER.near.at(-1)[0];
  const tiles = [], cells = new Map();
  let green = 0, vertices = 0, dropped = 0, parked = 0;
  for (const name of slice.render.tiles) {
    const g = await tileGround(name);
    if (!g) continue;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(g.positions, 3));
    geo.setAttribute('color', new BufferAttribute(Float32Array.from(g.colours), 4));
    geo.setIndex(new BufferAttribute(g.indices, 1));
    dropped += dropWaterTriangles(geo, new Matrix4());
    // city.js tintGround, as the streamer calls it after the drop
    if (parks.length) parked += tintParks(geo, new Matrix4(), parks);
    cover.tintNear(geo, new Matrix4());
    const tinted = geo.getAttribute('color').array, indices = Uint32Array.from(geo.getIndex().array);
    const greenAt = new Uint8Array(g.positions.length / 3);
    for (let i = 0; i < greenAt.length; i++) if ([0, 1, 2].some((k) => tinted[i * 4 + k] !== g.colours[i * 4 + k])) { greenAt[i] = 1; green++; }
    vertices += greenAt.length;
    for (let t = 0; t < indices.length; t += 3) {
      const c = [indices[t], indices[t + 1], indices[t + 2]];
      if (!c.some((v) => greenAt[v])) continue;
      const x = (g.positions[c[0] * 3] + g.positions[c[1] * 3] + g.positions[c[2] * 3]) / 3, z = (g.positions[c[0] * 3 + 2] + g.positions[c[1] * 3 + 2] + g.positions[c[2] * 3 + 2]) / 3;
      const key = `${Math.floor(x / cellM)},${Math.floor(z / cellM)}`;
      cells.set(key, Math.min(cells.get(key) ?? Infinity, near(x, z)));
    }
    tiles.push({ name, positions: g.positions, normals: g.normals, colours: Float32Array.from(tinted), indices, green: greenAt });
  }
  // places: near cells on their own; the rest by 50 m block
  const places = new Map();
  for (const [key, d] of cells) {
    const [i, j] = key.split(',').map(Number);
    if (d < lastNear) { places.set(`c${key}`, { kind: 'cell', x0: i * cellM, z0: j * cellM, sizeM: cellM, texel: texelOf(COVER.near, d), near: d }); continue; }
    const per = blockM / cellM, bi = Math.floor(i / per), bj = Math.floor(j / per), bk = `b${bi},${bj}`;
    const b = places.get(bk) ?? places.set(bk, { kind: 'block', x0: bi * blockM, z0: bj * blockM, sizeM: blockM, near: Infinity }).get(bk);
    b.near = Math.min(b.near, d);
  }
  for (const p of places.values()) if (p.kind === 'block') p.texel = texelOf(COVER.far, p.near);
  // shelves by size, each shelf's places in world order (north to south, then west to east), so
  // neighbours in the atlas are mostly neighbours on the ground
  const list = [...places.entries()].map(([key, p]) => ({ key, ...p, px: Math.round(p.sizeM / p.texel), near: Math.round(p.near) }));
  list.sort((a, b) => (b.px - a.px) || (a.z0 - b.z0) || (a.x0 - b.x0));
  let x = 0, y = 0, shelf = 0;
  for (const p of list) {
    const w = p.px + 2 * border;
    if (x + w > COVER.atlasWidth || (shelf && w !== shelf)) { y += shelf; x = 0; shelf = 0; }
    p.ax = x; p.ay = y; x += w; shelf = w;
  }
  const height = Math.ceil((y + shelf) / 4) * 4;
  const byKey = new Map(list.map((p) => [p.key, p])), cellPlace = new Map();
  for (const key of cells.keys()) {
    const [i, j] = key.split(',').map(Number), per = blockM / cellM;
    cellPlace.set(key, byKey.get(places.has(`c${key}`) ? `c${key}` : `b${Math.floor(i / per)},${Math.floor(j / per)}`));
  }
  const slots = list.map(({ key, kind, x0, z0, sizeM, texel, px, near: n, ax, ay }) => ({ key, kind, x0, z0, sizeM, texel, px, near: n, ax, ay }));
  const { liftM: _, ...drawn } = COVER;
  const hash = sha(JSON.stringify({ COVER: drawn, slots, green: tiles.map((t) => [t.name, sha(t.green)]) }));
  log(`ground cover: ${green} of ${vertices} vertices green, ${dropped} water triangles dropped, ${cells.size} cells in ${slots.length} places, atlas ${COVER.atlasWidth} x ${height}`);
  return { tiles, slots, atlas: { width: COVER.atlasWidth, height }, hash, stats: { green, vertices, parked, cells: cells.size, places: slots.length },
    /** The place a point's cell has (null when its cell holds no cover). */
    placeOf: (x, z) => cellPlace.get(`${Math.floor(x / cellM)},${Math.floor(z / cellM)}`) ?? null };
}

/** A point's uv in the atlas, through its place. */
export function coverUv(place, atlas, x, z) {
  const { border } = COVER;
  return [(place.ax + border + (x - place.x0) / place.texel) / atlas.width, 1 - (place.ay + border + (z - place.z0) / place.texel) / atlas.height];
}
