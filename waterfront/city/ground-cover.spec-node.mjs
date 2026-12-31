import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGroundCover, installNearCover, installFarCover } from './ground-cover.js';
import { buildWorld, cellKey } from '../../src/sim/world.ts';
import { decodeColliderPack, housesMade, openColliderPack } from '../../src/sim/pack.ts';
import { encodeWorldColliders } from '../../pipeline/lib/world-colliders.ts';
import { RoomBuilder, roomMaterial } from '../south-waterfront/shed-interior.js';

const GREY = new THREE.Color(0x8f8b82);

/** A flat ground grid, step metres, n x n cells, at height y, grey vertex colours. */
function grid(n, step, y = 10) {
  const g = new THREE.PlaneGeometry(n * step, n * step, n, n).rotateX(-Math.PI / 2).translate(n * step / 2, y, n * step / 2);
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([GREY.r, GREY.g, GREY.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const greenAt = (g, x, z) => {
  const p = g.attributes.position, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 1e-3 && Math.abs(p.getZ(i) - z) < 1e-3) return c.getY(i) > c.getX(i) * 1.2;
  throw Error('no vertex at ' + x + ',' + z);
};

test('open ground turns green; roads with their sidewalks, footprints and the shore stay paved', () => {
  const roads = { nodes: [{ id: 'a', x: 0, z: 100 }, { id: 'b', x: 200, z: 100 }],
    edges: [{ id: 'e', a: 'a', b: 'b', kind: 'residential', lanes: 2, widthM: 11, points: [[0, 100], [200, 100]] },
      // A freeway on its own deck leaves the ground under it green.
      { id: 'f', a: 'a', b: 'b', kind: 'freeway', lanes: 4, widthM: 20, points: [[0, 160], [200, 160]] }] };
  const house = { id: 'h', footprint: [[40, 30], [60, 30], [60, 50], [40, 50]] };
  const cells = new Map([[cellKey(0, 0), [house]], [cellKey(1, 0), [house]]]);
  const cover = createGroundCover({ roads, cells });
  const g = grid(20, 10);
  assert.ok(cover.tintNear(g, new THREE.Matrix4()) > 100);
  assert.equal(greenAt(g, 100, 100), false, 'carriageway');
  assert.equal(greenAt(g, 100, 110), false, 'sidewalk beside the carriageway');
  assert.equal(greenAt(g, 50, 40), false, 'inside a building footprint');
  assert.equal(greenAt(g, 150, 30), true, 'open ground');
  assert.equal(greenAt(g, 100, 160), true, 'under the freeway deck');
  const shore = grid(4, 10, 0.5);
  assert.equal(cover.tintNear(shore, new THREE.Matrix4()), 0, 'beach and shore stay as they are');
});

test('far land gets smooth normals and goes green only where few buildings stand', () => {
  const crowd = Array.from({ length: 60 }, (_, i) => ({ id: 'b' + i, footprint: [[0, 0], [1, 0], [1, 1]] }));
  const cells = new Map();
  for (let x = 0; x < 4; x++) for (let z = 0; z < 4; z++) cells.set(cellKey(x, z), crowd);
  const cover = createGroundCover({ roads: null, cells });
  const g = grid(8, 100, 50);
  cover.tintFar(g, new THREE.Matrix4(), () => true);
  const n = g.getAttribute('fcFarN');
  assert.ok(n && n.count === g.attributes.position.count);
  for (let i = 0; i < n.count; i++) assert.ok(Math.abs(n.getY(i) - 1) < 1e-6, 'flat land has an upward normal');
  assert.equal(greenAt(g, 0, 0), false, 'a crowded block keeps its street grey');
  assert.equal(greenAt(g, 700, 700), true, 'open hillside');
});

test('far land counts the houses of a packed city without making one, and gets the same green', () => {
  const flat = Array.from({ length: 51 * 51 }, () => 0);
  const bytes = encodeWorldColliders({ origin: { lat: 37.7955, lon: -122.3937 }, tileSizeM: 500, tiles: [0, 1].map((ix) => ({
    tileId: `t${ix}_0`, ix, iz: 0, ground: { x0: ix * 500, z0: 0, cellSizeM: 10, nx: 51, nz: 51, heights: flat, water: flat },
    buildings: Array.from({ length: ix ? 40 : 400 }, (_, i) => { const x = ix * 500 + (i % 20) * 24, z = Math.floor(i / 20) * 24; return { id: `201006.${String(i + 1).padStart(7, '0')}`, footprint: [[x, z], [x + 12, z], [x + 12, z + 12]], baseY: 0, topY: 9 }; }) })) });
  const green = (tiles) => { const g = grid(10, 100, 50); createGroundCover({ roads: null, cells: buildWorld(tiles).cells }).tintFar(g, new THREE.Matrix4(), () => true); return g; };
  const { tiles } = openColliderPack(bytes), packed = green(tiles), plain = green(decodeColliderPack(bytes).tiles);
  assert.deepEqual(packed.attributes.color.array, plain.attributes.color.array);
  assert.deepEqual([greenAt(packed, 200, 200), greenAt(packed, 900, 400)], [false, true]);
  assert.deepEqual(tiles.map(housesMade), [0, 0]);
});

test('the cover and interior shaders install without touching geometry, and openings carry their room', () => {
  const ground = new THREE.MeshStandardMaterial({ vertexColors: true });
  installNearCover(ground);
  assert.match(ground.customProgramCacheKey(), /wf:ground-cover:v4/);
  const far = new THREE.MeshStandardMaterial({ vertexColors: true });
  installFarCover(far);
  assert.match(far.customProgramCacheKey(), /wf:far-cover:v3/);
  const rooms = new RoomBuilder();
  rooms.opening([0, 0, 0], [4, 0, 0], [4, 5, 0], [0, 5, 0], { right: [1, 0, 0], inward: [0, 0, -1], width: 4, height: 5, x0: -10, x1: 14, roomHeight: 12, depth: 60 });
  const geo = rooms.geometry();
  assert.equal(rooms.count, 1);
  assert.deepEqual(Array.from(geo.getAttribute('roomBox').array.slice(0, 4)), [-10, 14, 12, 60]);
  assert.equal(roomMaterial().side, THREE.FrontSide);
});

// Level streets are drawn in squares of 2.5 m, the survey in squares of 10 m. With the finer ones the grass came through the paving
// beside the Ferry Building and at Taylor and Francisco Streets (issue 859).
test('a finer ground grows no grass where the survey\'s squares were paved, on real blocks of the city', async () => {
  const { world, roads } = await (await import('../race/field-table.mjs')).loadRaceCity(), cover = createGroundCover({ roads, cells: world.cells });
  const tile = (x0, z0, step) => { const g = grid(500 / step, step).translate(x0, 0, z0); cover.tintNear(g, new THREE.Matrix4()); return g; };
  /** How green the drawn ground is at (x, z), 0 to 1, read from its triangles' corners. */
  const reader = (g, x0, z0, step) => {
    const n = 500 / step + 1, c = g.attributes.color, p = g.attributes.position, green = new Float32Array(n * n);
    for (let i = 0; i < p.count; i++) green[Math.round((p.getZ(i) - z0) / step) * n + Math.round((p.getX(i) - x0) / step)] = c.getY(i) / c.getX(i) - GREY.g / GREY.r;
    return (x, z) => {
      const u = (x - x0) / step, v = (z - z0) / step, i = Math.min(n - 2, Math.floor(u)), k = Math.min(n - 2, Math.floor(v)), s = u - i, t = v - k, j = k * n + i;
      return Math.max(...(s + t <= 1 ? [j, j + 1, j + n] : [j + n + 1, j + n, j + 1]).map((q) => green[q]));
    };
  };
  const paved = [[110, 170], [-1881, -997]];
  for (const [x0, z0] of [[0, 0], [-2000, -1000], [-1500, -1000], [-1000, -500], [-2500, -1500], [-3000, -500]]) {
    const wide = reader(tile(x0, z0, 10), x0, z0, 10), fine = reader(tile(x0, z0, 2.5), x0, z0, 2.5), faults = [];
    let lawn = 0;
    for (let x = x0 + 1.3; x < x0 + 500; x += 2.5) for (let z = z0 + 1; z < z0 + 500; z += 2.5) {
      if (wide(x, z) > .01) lawn++; else if (fine(x, z) > .01) faults.push([Math.round(x), Math.round(z)]);
    }
    assert.equal(faults.length, 0, `tile ${x0}, ${z0}: grass on paved ground at ${faults.length} places, such as ${faults[0]}`);
    assert.ok(lawn > 50, `tile ${x0}, ${z0} still has its green: ${lawn}`);
    for (const [x, z] of paved) if (x >= x0 && x < x0 + 500 && z >= z0 && z < z0 + 500) assert.ok(fine(x, z) < .01, 'grass at ' + x + ', ' + z);
  }
});

test('a steep bank beside a level street stays green up to its sidewalk, and flat ground there stays paved', () => {
  const roads = { nodes: [], edges: [{ id: 'e', a: 'a', b: 'b', kind: 'residential', lanes: 2, widthM: 11, points: [[0, 38], [80, 38]] }] };
  const cover = createGroundCover({ roads }), g = grid(32, 2.5), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, 10 + Math.max(0, p.getZ(i) - 48) * .5); // (level to the north of the street, a bank to the south; the sidewalks end 9.25 m from its middle)
  cover.tintNear(g, new THREE.Matrix4());
  assert.equal(greenAt(g, 40, 52.5), true, 'the bank');
  assert.equal(greenAt(g, 40, 25), false, 'the yard as near on the other side');
  assert.equal(greenAt(g, 40, 45), false, 'the sidewalk');
});

test('the edge of a quay is no bank: the promenade stays paved to the water', async () => {
  const { roads, world, ground } = await (await import('../race/field-table.mjs')).loadRaceCity(), cover = createGroundCover({ roads, cells: world.cells });
  const near = (step, X, Z) => { // (the drawn ground 200 m round Pier 9, with its real heights)
    const g = grid(200 / step, step).translate(X, 0, Z), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)));
    cover.tintNear(g, new THREE.Matrix4());
    return g;
  };
  const wide = near(10, -400, -500), fine = near(2.5, -400, -500), c = fine.attributes.color, p = fine.attributes.position, green = new Set();
  const q = wide.attributes.position, d = wide.attributes.color;
  for (let i = 0; i < q.count; i++) if (d.getY(i) > d.getX(i) * 1.05) green.add(Math.round(q.getX(i) / 10) + ',' + Math.round(q.getZ(i) / 10));
  const faults = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / 10, z = p.getZ(i) / 10;
    if (c.getY(i) > c.getX(i) * 1.05 && ![0, 1].some((a) => [0, 1].some((b) => green.has((Math.floor(x) + a) + ',' + (Math.floor(z) + b))))) faults.push([p.getX(i), p.getZ(i)]);
  }
  assert.deepEqual(faults, []);
});
