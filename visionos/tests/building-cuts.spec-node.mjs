// The walls the game takes out of its tiles' buildings where it draws fronts of its own, as
// capture-building-cuts.mjs read them from the running game, against the game's own site module
// run here on the tile's file (640 Davis: waterfront/embarcadero/davis-east-tile.mjs), and the
// city the exporter wrote without them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Group } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { DAVIS_EAST, createDavisEastTile } from '../../waterfront/embarcadero/davis-east-tile.mjs';
import { readCuts, cutStops } from '../tools/capture-building-cuts.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';

const record = readCuts('embarcadero');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));

/** The tile's building mesh as the game's loader reads it, with its ranges where city.js puts them. */
async function tileBuildings(tile) {
  const bytes = readFileSync(new URL(`../../public/tiles/sf/${tile}.glb`, import.meta.url));
  const gltf = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  gltf.scene.updateMatrixWorld(true);
  let found = null;
  gltf.scene.traverse((o) => { if (o.isMesh && o.name === 'buildings') found = o; });
  if (!found.geometry.userData.fcBuildings && Array.isArray(found.userData.buildings)) found.geometry.userData.fcBuildings = found.userData.buildings;
  return found;
}
const collapsed = (arr, from = 0, to = arr.length) => {
  const out = [];
  for (let i = from; i + 2 < to; i += 3) if (arr[i] === arr[i + 1] && arr[i] === arr[i + 2]) out.push(i / 3);
  return out;
};

test("the record read every tile mesh the game changed along the drive, each against the tile's own file", async () => {
  assert.ok(record, 'run node visionos/tools/capture-building-cuts.mjs');
  assert.ok(cutStops(slice).length >= 40, 'a stop at least every 300 m of the ways');
  const changed = record.tiles.filter((m) => m.runs.length || m.added);
  assert.ok(changed.length >= 10, `${changed.length} tile meshes changed`);
  for (const m of changed.filter((k) => k.mesh === 'buildings')) {
    const mesh = await tileBuildings(m.tile), arr = mesh.geometry.index.array;
    assert.equal(arr.length, m.fileIndexCount, `${m.tile}: the file's index`);
    assert.deepEqual(collapsed(arr), [], `${m.tile}: the file itself has no collapsed triangles`);
    for (const [first, count] of m.runs) assert.ok(first >= 0 && (first + count) * 3 <= arr.length, `${m.tile}: run ${first}+${count} in the file`);
    if (m.added) {
      const v = m.added.vertices, n = v.position.length / 3;
      assert.equal(m.added.owners.length, m.added.triangles.length);
      assert.ok(m.added.triangles.every((t) => t.every((k) => k >= 0 && k < n)), `${m.tile}: the pieces' corners are theirs`);
      assert.equal(v.facade.length, n * 4); assert.equal(v.color.length, n * v.colorSize);
    }
  }
  // (a street-spanning building's pieces, beside its tile's mesh: the streamer's own)
  assert.ok(record.tiles.some((m) => m.mesh === 'buildings:street-spans' && m.added?.owners.some((o) => /:span:/.test(o))), 'street-span pieces read');
});

test("640 Davis's surveyed walls are the ones the game's own site module takes out of tile t-1_-1", async () => {
  const mesh = await tileBuildings(DAVIS_EAST.tile), geo = mesh.geometry;
  const [, first, count] = geo.userData.fcBuildings.find(([id]) => id === DAVIS_EAST.id);
  const site = createDavisEastTile(() => Object.assign(new Group(), { userData: { setNight() {}, dispose() {} } })), group = new Group();
  site.prepare(DAVIS_EAST.tile, geo, mesh.matrixWorld, group);
  site.mount(group);
  const game = collapsed(geo.index.array, first, first + count);
  assert.ok(game.length >= 2, 'the module took the residential wall out');
  const m = record.tiles.find((k) => k.tile === DAVIS_EAST.tile && k.mesh === 'buildings');
  const read = m.runs.flatMap(([f, n]) => Array.from({ length: n }, (_, i) => f + i)).filter((t) => t * 3 >= first && t * 3 < first + count);
  assert.deepEqual(read.filter((t) => game.includes(t)), game, "the page's cuts in 640 Davis's range are the module's");
  // The rest hidden there are triangles the game kept but whose foot it set down on the street (city.js's
  // lowerFootings on today's road level: 16 mm at the equipment bay's corner since main 00232d1e), each
  // added back as the game has it and none of the module's cuts: no piece of the module's own.
  const kept = read.filter((t) => !game.includes(t)), P = m.added?.vertices.position;
  const own = (m.added?.triangles ?? []).filter((_, i) => m.added.owners[i] === DAVIS_EAST.id);
  assert.equal(own.length, kept.length, 'every other triangle hidden there is added back as the game has it');
  const e = mesh.matrixWorld.elements, pos = geo.attributes.position, idx = geo.index.array;
  const corner = (k) => { const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
  kept.forEach((t, i) => [0, 1, 2].forEach((c) => {
    const a = corner(idx[t * 3 + c]), b = own[i][c] * 3;
    assert.ok(Math.abs(P[b] - a[0]) < 1e-3 && Math.abs(P[b + 2] - a[2]) < 1e-3 && Math.abs(P[b + 1] - a[1]) < .05, `triangle ${t}: the file's, a foot moved by centimetres at most`);
  }));
});

test('the exported city leaves the cut walls out and puts the game\'s pieces in where the scenery holds the fronts', () => {
  const s = scene.city.buildingCuts;
  assert.ok(s, 'scene.json city.buildingCuts');
  assert.ok(s.left > 0 && s.left <= s.cut && s.put > 0 && s.put <= s.added);
  assert.ok(s.buildings.includes(`${DAVIS_EAST.tile}:${DAVIS_EAST.id}`), "640 Davis's walls are left out");
  // (the buildings over Davis and Drumm by the start, as the game cuts them where they span the street)
  // (Embarcadero Center's bridge over Davis, a block off the course, and Pier 39 over the Embarcadero:
  // cut where they span the street wherever they stand, their pieces being the record's)
  for (const id of ['t-1_0:201006.0000158', 't-4_-3:201006.0000037']) assert.ok(s.buildings.includes(id), `${id}, a building that spans a street, is cut as the game cuts it`);
  // the city's building triangles on 640 Davis's east edge, from its north to its south corner, up to the cap: none
  const city = readFCMesh(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/city.fcm', import.meta.url)));
  const [nx, nz] = DAVIS_EAST.north, [sx, sz] = DAVIS_EAST.south, L = Math.hypot(sx - nx, sz - nz), ux = (sx - nx) / L, uz = (sz - nz) / L;
  let onWall = 0;
  for (const node of city.header.nodes) for (const hp of node.parts) {
    if (!/^facade|^building/.test(city.header.materials[hp.material]?.name ?? '')) continue;
    const p = city.part(hp), P = p.positions, I = p.indices;
    for (let t = 0; t < I.length; t += 3) {
      let all = true;
      for (let k = 0; k < 3 && all; k++) {
        const v = I[t + k] * 3, dx = P[v] - nx, dz = P[v + 2] - nz, along = dx * ux + dz * uz, off = -dx * uz + dz * ux;
        all = Math.abs(off) < 0.05 && along > -0.05 && along < L + 0.05 && P[v + 1] > 2 && P[v + 1] < 23.3;
      }
      if (all) onWall++;
    }
  }
  assert.equal(onWall, 0, "no plain wall left in 640 Davis's surveyed face");
});
