// The far city past the course's tiles: capture-far-city.mjs draws the running web game's own far
// cells (src/render/far-layer.ts, with the waterfront's edits on them) in their own far material,
// air and fog included, at the same four eyes along the course as the land round the bay;
// far-city.mjs cuts each cell on the course's tile grid and packs it with those pictures
// (far-city.fcm), and the app picks the cells as the game's street skyline picks them
// (far-selection.ts selectFarCells, far-budget.js STREET_SKYLINE) and places their vertices for the
// eye with the land's fit, without the Earth's curve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { stationEyes } from '../tools/capture-landforms.mjs';
import {
  readFarCity, farCityStale, courseCells, FAR_CITY_FORMAT, FAR_CITY_FORMAT_VERSION, PALETTE_BLOCK, TOP_MIN_NY, UNDER_WATER_Y, TEXEL,
} from '../tools/capture-far-city.mjs';
import { FAR_CITY_PACK, cutOnTiles } from '../tools/far-city.mjs';
import { LAND_FIT } from '../tools/far-land.mjs';
import { selectFarCells } from '../../src/render/far-selection.ts';
import { STREET_SKYLINE } from '../../waterfront/city/far-budget.js';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const root = new URL('../../', import.meta.url);
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('public/tiles/sf/manifest.json', root), 'utf8'));
const TILE_M = 500;
const tileOf = (x, z) => `t${Math.floor(x / TILE_M)}_${Math.floor(z / TILE_M)}`;
const courseTiles = new Set(slice.tiles.map((t) => t.tileId));

function jpegSize(bytes) {
  assert.deepEqual([bytes[0], bytes[1]], [0xff, 0xd8], 'a JPEG');
  for (let at = 2; at < bytes.length;) {
    const marker = bytes[at + 1], length = bytes.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7), channels: bytes[at + 9] };
    at += 2 + length;
  }
  throw new Error('no JPEG frame header');
}
const pngSize = (bytes) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), depth: bytes[24], type: bytes[25] });
const normalY = (p, q, r) => {
  const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  return f[1] / Math.hypot(...f);
};

test("the far city's pictures are the game's street skyline round the course as it stands now", () => {
  assert.deepEqual(farCityStale(), [], 'run node visionos/tools/capture-far-city.mjs');
  const { record } = readFarCity();
  assert.equal(record.format, FAR_CITY_FORMAT);
  assert.equal(record.formatVersion, FAR_CITY_FORMAT_VERSION);
  assert.equal(record.weather, 'clear');
  // (drawn in the game's far material with the waterfront's edits, the far-city shader's among them: a GPU's skyline)
  assert.match(record.material, /^fc:far:/);
  assert.match(record.material, /wf:far-city/);
  assert.deepEqual(record.eyes, stationEyes(slice));
  assert.deepEqual(record.selection, { ...STREET_SKYLINE });
  assert.deepEqual([record.topMinNy, record.underWaterY, record.paletteBlock], [TOP_MIN_NY, UNDER_WATER_Y, PALETTE_BLOCK]);
  // the cells the skyline picks somewhere along the drive, in the game's order (those the game's own
  // trims leave nothing above the water in drawn by none)
  const course = courseCells(slice, manifest);
  const ids = record.cells.map((c) => c.id);
  assert.deepEqual(ids, course.filter((id) => ids.includes(id)));
  assert.ok(ids.length >= 12, `${ids.length} cells`);
  assert.equal(record.errors.length, 0, `page errors: ${record.errors[0]}`);
});

test('every face of the cells above the water is kept, sorted into tops and walls, and drawn at every eye', () => {
  const { record, files, geometry } = readFarCity();
  assert.deepEqual(geometry.map((g) => g.id), record.cells.map((c) => c.id));
  for (const cell of record.cells) {
    const g = geometry.find((x) => x.id === cell.id), P = g.positions, at = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    assert.equal(g.top.length / 3, cell.top);
    assert.equal(g.walls.length / 3, cell.walls);
    // (only what lies wholly under the water is left out: the bay covers it)
    assert.deepEqual(Object.keys(cell.dropped), ['water']);
    for (const [list, up] of [[g.top, true], [g.walls, false]]) {
      for (let t = 0; t < list.length; t += 3) {
        const p = [list[t], list[t + 1], list[t + 2]].map(at);
        assert.ok(!p.every((q) => q[1] < UNDER_WATER_Y), `${cell.id}: a face under the water`);
        // (sorted on the page's own numbers: one rounded to the file's float32 may stand a hair across the line)
        const ny = normalY(...p);
        if (Math.abs(ny - TOP_MIN_NY) > 1e-4) assert.equal(ny >= TOP_MIN_NY, up, `${cell.id}: a ${up ? 'top' : 'wall'} face`);
      }
    }
    // the texel by how near the cell comes to the course; the picture from above holds every top vertex
    assert.equal(cell.texel, (TEXEL.find(([d]) => cell.near < d) ?? TEXEL[TEXEL.length - 1])[1]);
    const w = cell.width * cell.texel, h = cell.height * cell.texel;
    for (const i of g.top) assert.ok(P[i * 3] >= cell.x0 && P[i * 3] <= cell.x0 + w + 1e-3 && P[i * 3 + 2] >= cell.z0 && P[i * 3 + 2] <= cell.z0 + h + 1e-3, `${cell.id}: vertex ${i} inside its picture`);
    assert.equal(cell.stations.length, record.eyes.length);
    for (const st of cell.stations) {
      assert.equal(st.fog.length, 3);
      if (cell.top) {
        const bytes = files.get(st.top.file);
        assert.equal(sha(bytes), st.top.sha256);
        const size = jpegSize(bytes);
        assert.deepEqual([size.width, size.height, size.channels], [cell.width, cell.height, 3], st.top.file);
        assert.ok(st.top.covered > 0 && st.top.covered <= 1);
      } else assert.equal(st.top, undefined);
      if (cell.walls) {
        const bytes = files.get(st.palette.file);
        assert.equal(sha(bytes), st.palette.sha256);
        const size = pngSize(bytes);
        assert.deepEqual([size.width, size.height, size.depth, size.type], [st.palette.cols, st.palette.rows, 8, 2], `${st.palette.file}: RGB PNG`);
        // (a texel a wall, each the average of its block, and every block drawn)
        assert.ok(st.palette.cols * st.palette.rows >= cell.walls);
        assert.equal(st.palette.misses, 0, `${st.palette.file}: blocks the far material drew nothing on`);
      } else assert.equal(st.palette, undefined);
    }
  }
});

test('a triangle is cut on the tile grid into pieces that cover it, each in the tile its centre is in', () => {
  const area = (a, b, c) => Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
  // (one tile: whole; across a corner of four tiles: pieces in each, the same area)
  assert.deepEqual(cutOnTiles([10, 0, 10], [20, 0, 10], [10, 0, 20]), [{ ix: 0, iz: 0, tri: null }]);
  const tri = [[400, 5, 400], [700, 9, 450], [450, 2, 800]];
  const pieces = cutOnTiles(...tri);
  assert.deepEqual([...new Set(pieces.map((p) => `${p.ix},${p.iz}`))].sort(), ['0,0', '0,1', '1,0', '1,1']);
  assert.ok(Math.abs(pieces.reduce((s, p) => s + area(...p.tri), 0) - area(...tri)) < 1e-6);
  for (const p of pieces) {
    const cx = (p.tri[0][0] + p.tri[1][0] + p.tri[2][0]) / 3, cz = (p.tri[0][2] + p.tri[1][2] + p.tri[2][2]) / 3;
    assert.deepEqual([Math.floor(cx / TILE_M), Math.floor(cz / TILE_M)], [p.ix, p.iz]);
    for (const q of p.tri) assert.ok(q[0] >= p.ix * TILE_M - 1e-9 && q[0] <= (p.ix + 1) * TILE_M + 1e-9 && q[2] >= p.iz * TILE_M - 1e-9 && q[2] <= (p.iz + 1) * TILE_M + 1e-9);
    // (the height carried along the cut edges: on the triangle's own plane)
    const [a, b, c] = tri, n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    for (const q of p.tri) assert.ok(Math.abs(n[0] * (q[0] - a[0]) + n[1] * (q[1] - a[1]) + n[2] * (q[2] - a[2])) < 1e-6 * Math.hypot(...n) * 1000);
  }
});

test("far-city.fcm carries each cell's pieces in its pictures at every eye, the course's squares apart, as the scene records it", () => {
  const url = new URL(FAR_CITY_PACK, SCENE_DIR('embarcadero'));
  assert.ok(existsSync(url), 'run node visionos/tools/export-scene.mjs');
  const { record, files, geometry } = readFarCity();
  const file = readFCMesh(readFileSync(url)), { header } = file;
  const view = scene.farCity;
  assert.ok(view, 'scene.json has the far city');
  assert.equal(view.file, FAR_CITY_PACK);
  assert.deepEqual(view.fit, { ...LAND_FIT });
  assert.deepEqual(view.stations, record.eyes);
  assert.deepEqual(view.budget, { ...STREET_SKYLINE });
  // every cell the game picks among, with its bounds, in the manifest's order
  assert.deepEqual(view.cells, manifest.far.filter((c) => typeof c.glb === 'string').map((c) => ({ id: c.id, bbox: c.bbox })));
  const squares = new Set(slice.tiles.map((t) => `chunk_${Math.floor(t.ix / 2)}_${Math.floor(t.iz / 2)}`));
  let triangles = 0;
  for (const cell of record.cells) {
    const masses = view.masses.filter((m) => m.cell === cell.id);
    assert.ok(masses.length, `${cell.id}: pieces`);
    const g = geometry.find((x) => x.id === cell.id);
    for (const kind of ['top', 'palette']) {
      const own = masses.filter((m) => m.kind === kind);
      const want = kind === 'top' ? cell.top : cell.walls;
      if (!want) { assert.equal(own.length, 0); continue; }
      // (the pieces together: at least the cell's faces, more where the grid cut them)
      const sum = own.reduce((s, m) => s + m.triangles, 0);
      assert.ok(sum >= want, `${cell.id} ${kind}: ${sum} of ${want}`);
      for (const m of own) {
        assert.equal(m.curve, false);
        assert.deepEqual(m.materials, cell.stations.map((_, k) => `far-${cell.id}-${kind}-${k}`));
        for (const [k, name] of m.materials.entries()) {
          const mat = header.materials.find((x) => x.name === name);
          assert.equal(mat.unlit, true);
          assert.equal(mat.wrap, 'clamp');
          assert.equal(mat.filter, kind === 'palette' ? 'nearest' : undefined);
          const st = cell.stations[k], f = kind === 'top' ? st.top : st.palette;
          assert.ok(file.image(mat.baseTex).equals(files.get(f.file)), `${name}: the captured picture`);
        }
        const node = header.nodes.find((n) => n.name === m.node);
        assert.ok(node, m.node);
        assert.equal(node.parts.length, 1);
        assert.equal(header.materials[node.parts[0].material].name, m.materials[0]);
        const part = file.part(node.parts[0]);
        assert.equal(part.indices.length / 3, m.triangles);
        // where it is drawn: a piece off the course's tiles, or one for a square of the course
        if (m.chunk) assert.ok(squares.has(m.chunk), `${m.node}: ${m.chunk} is a square of the course`);
        for (let t = 0; t < part.indices.length; t += 3) {
          const p = [0, 1, 2].map((k) => Array.from(part.positions.slice(part.indices[t + k] * 3, part.indices[t + k] * 3 + 3)));
          const cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cz = (p[0][2] + p[1][2] + p[2][2]) / 3;
          const tile = tileOf(cx, cz), onCourse = courseTiles.has(tile);
          assert.equal(onCourse, Boolean(m.chunk), `${m.node}: a triangle on ${tile}`);
          if (m.chunk) assert.equal(`chunk_${Math.floor(Math.floor(cx / TILE_M) / 2)}_${Math.floor(Math.floor(cz / TILE_M) / 2)}`, m.chunk);
        }
        triangles += m.triangles;
      }
    }
    // (the top pieces' uvs from the picture from above: u east from its corner, v north)
    const top = masses.find((m) => m.kind === 'top' && !m.chunk);
    if (top) {
      const part = file.part(header.nodes.find((n) => n.name === top.node).parts[0]);
      const w = cell.width * cell.texel, h = cell.height * cell.texel;
      for (let i = 0; i < part.positions.length / 3; i += 53) {
        assert.ok(Math.abs(part.uvs[i * 2] - (part.positions[i * 3] - cell.x0) / w) < 1e-5);
        assert.ok(Math.abs(part.uvs[i * 2 + 1] - (1 - (part.positions[i * 3 + 2] - cell.z0) / h)) < 1e-5);
      }
    }
    assert.ok(g);
  }
  assert.equal(view.triangles, triangles);
});

test("the app's picking of the cells is the game's own, nearest first within the street skyline's reach", () => {
  // (the same lists the Swift FarCellSelection test holds: FarCityTests)
  const cells = scene.farCity.cells, B = scene.farCity.budget;
  const pick = (x, z, radius) => selectFarCells(cells, x, z, radius, B.maxCells).map((c) => c.id);
  const start = slice.itinerary.edges[0].points[0], finish = slice.itinerary.edges.at(-1).points.at(-1);
  assert.deepEqual([+start[0].toFixed(2), +start[1].toFixed(2)], [105.75, 192.15]);
  assert.deepEqual([+finish[0].toFixed(2), +finish[1].toFixed(2)], [-5635.49, -919.17]);
  assert.deepEqual(pick(105.75, 192.15, B.radius), ['f4_1', 'f4_2', 'f3_1', 'f3_2', 'f5_1', 'f4_0', 'f3_0', 'f5_0', 'f4_3', 'f3_3', 'f5_3', 'f2_1', 'f2_2']);
  assert.deepEqual(pick(-5635.49, -919.17, B.radius), ['f2_1', 'f1_1', 'f1_0', 'f2_2', 'f1_2', 'f3_1', 'f3_0', 'f3_2', 'f0_0', 'f0_2']);
  // FarLayer.update along the drive: what it picked stays while within the keeping reach (FarCellSelection.update)
  let shown = new Set();
  const update = (x, z) => {
    const keep = new Set(pick(x, z, B.retainRadius));
    shown = new Set([...[...shown].filter((id) => keep.has(id)), ...pick(x, z, B.radius)]);
    return [...shown].sort();
  };
  assert.deepEqual(update(105.75, 192.15), ['f2_1', 'f2_2', 'f3_0', 'f3_1', 'f3_2', 'f3_3', 'f4_0', 'f4_1', 'f4_2', 'f4_3', 'f5_0', 'f5_1', 'f5_3']);
  assert.deepEqual(update(-1800, -1500), ['f2_1', 'f2_2', 'f3_0', 'f3_1', 'f3_2', 'f3_3', 'f4_0', 'f4_1', 'f4_2', 'f4_3', 'f5_0', 'f5_1']);
  assert.deepEqual(update(-5635.49, -919.17), ['f0_0', 'f0_2', 'f1_0', 'f1_1', 'f1_2', 'f2_1', 'f2_2', 'f3_0', 'f3_1', 'f3_2', 'f3_3', 'f4_0', 'f4_1', 'f4_2']);
  // (ties by id: the cells' ids are all one shape, so Swift's plain ordering is the game's localeCompare)
  assert.ok(cells.every((c) => /^f\d_\d$/.test(c.id)));
  // every cell the app can pick along the drive was drawn, or has nothing past the course's tiles
  const { record } = readFarCity();
  const drawn = new Set(record.cells.map((c) => c.id)), course = new Set(courseCells(slice, manifest));
  for (const id of shown) assert.ok(course.has(id), id);
  assert.ok([...drawn].every((id) => course.has(id)));
});

test('each landmark records how near and far it comes to the course, and those well past the knee are placed for the eye', async () => {
  const { landFit } = await import('../tools/far-land.mjs');
  const fit = landFit(9000), a = fit.maxR - fit.knee;
  const pulled = (d) => (d > fit.knee ? fit.knee + a * (1 - Math.exp(-(d - fit.knee) / a)) : d);
  const route = slice.itinerary.edges.flatMap((e) => e.points);
  const placed = [];
  for (const l of scene.landmarks) {
    assert.ok(l.reachM && l.reachM.near <= l.reachM.far, `${l.id}: its reach`);
    // (its origin, where the game places it, lies within its reach of the course)
    const ox = l.matrix[12], oz = l.matrix[14];
    let near = Infinity, far = 0;
    for (const [x, z] of route) { const d = Math.hypot(x - ox, z - oz); near = Math.min(near, d); far = Math.max(far, d); }
    assert.ok(l.reachM.near <= near + 1 && l.reachM.far >= far - 1, `${l.id}: ${JSON.stringify(l.reachM)} round ${near.toFixed(0)}-${far.toFixed(0)}`);
    if (l.reachM.far - pulled(l.reachM.far) > 25) placed.push(l.id);
  }
  // (the app's FarLandFit.placesModel with its 25 m slack; FarCityTests holds the same)
  assert.ok(placed.includes('golden-gate-bridge') && placed.includes('sutro-tower') && placed.includes('bay-bridge-west'), placed.join(' '));
  assert.ok(!placed.includes('ferry-building'), placed.join(' '));
});
