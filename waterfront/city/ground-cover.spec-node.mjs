import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { roadHalfWidth, sidewalkWidth } from '../../src/render/roads.ts';
import { createGroundCover, installNearCover, installFarCover } from './ground-cover.js';
import { cellKey } from '../../src/sim/world.ts';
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

test('the cover and interior shaders install without touching geometry, and openings carry their room', () => {
  const ground = new THREE.MeshStandardMaterial({ vertexColors: true });
  installNearCover(ground);
  assert.match(ground.customProgramCacheKey(), /wf:ground-cover:v12/);
  const far = new THREE.MeshStandardMaterial({ vertexColors: true });
  installFarCover(far);
  assert.match(far.customProgramCacheKey(), /wf:far-cover:v10/);
  const rooms = new RoomBuilder();
  rooms.opening([0, 0, 0], [4, 0, 0], [4, 5, 0], [0, 5, 0], { right: [1, 0, 0], inward: [0, 0, -1], width: 4, height: 5, x0: -10, x1: 14, roomHeight: 12, depth: 60 });
  const geo = rooms.geometry();
  assert.equal(rooms.count, 1);
  assert.deepEqual(Array.from(geo.getAttribute('roomBox').array.slice(0, 4)), [-10, 14, 12, 60]);
  assert.equal(roomMaterial().side, THREE.FrontSide);
});

test('grass comes up to the back of the sidewalk beside open land, and never between houses or on a plaza', () => {
  const roads = { nodes: [], edges: [{ id: 'e', kind: 'residential', lanes: 2, widthM: 11, points: [[-100, 100], [500, 100]] }] };
  // houses on both sides west of x = 100, open land east of it
  const rows = [];
  for (let x = 0; x < 100; x += 10) for (const z of [112, 76]) rows.push({ id: `${x},${z}`, footprint: [[x, z], [x + 9.8, z], [x + 9.8, z + 12], [x, z + 12]] });
  const cells = new Map();
  for (let i = -1; i < 5; i++) for (let j = 0; j < 5; j++) cells.set(cellKey(i, j), rows);
  const strip = (options) => { const g = grid(20, 10); createGroundCover({ roads, cells, ...options }).tintNear(g, new THREE.Matrix4()); return g; };
  const g = strip(), p = g.attributes.position, v = g.attributes.fcVerge;
  const at = (x, z) => { for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 1e-3 && Math.abs(p.getZ(i) - z) < 1e-3) return [v.getX(i), v.getY(i)]; throw Error('no vertex'); };
  const back = roadHalfWidth(roads.edges[0]) + sidewalkWidth(roads.edges[0]) + 0.25;
  for (const z of [90, 100, 110, 120]) { const [open, d] = at(150, z); assert.equal(open, 1, `open land at z ${z}`); assert.ok(Math.abs(d - Math.min(14, Math.abs(z - 100) - back)) < 1e-4, `${d} m from the sidewalk at z ${z}`); }
  for (const z of [90, 100, 110]) assert.equal(at(50, z)[0], 0, `between the houses at z ${z}`);
  assert.equal(strip({ grassToWalk: false }).attributes.fcVerge, undefined);
  globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  installNearCover(material);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vFcVerge = fcVerge;/);
  assert.match(shader.fragmentShader, /varying vec2 vFcVerge;[\s\S]+vFcVerge\.x > 0\.5/);
});

test('no strip of grass on the quay of Fisherman’s Wharf and Pier 39', () => {
  const roads = { nodes: [], edges: [{ id: 'j', kind: 'residential', lanes: 2, widthM: 11, points: [[-2091, -1389], [-1802, -1434], [-1681, -1470]] }] };
  const g = grid(40, 40), at = new THREE.Matrix4().makeTranslation(-2050, 0, -1600);
  createGroundCover({ roads }).tintNear(g, at);
  const p = g.attributes.position, v = g.attributes.fcVerge;
  let inland = 0;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) - 2050, z = p.getZ(i) - 1600, line = -1389 - (x + 2091) * 45 / 289; // the middle of Jefferson Street
    if (x > -1810) continue;
    if (z < line - 1 && v) assert.equal(v.getX(i), 0, `grass on the quay at ${x}, ${z}`);
    if (z > line + 25 && v?.getX(i)) inland++;
  }
  assert.ok(inland > 0, 'open land on the other side still gets its grass');
});

test('no grass grows between a house and its sidewalk, and a lawn away from houses stays', async () => {
  const { createVerge } = await import('./verge.mjs'), verge = createVerge();
  verge.addRoad(0, 0, 100, 0, 9);                                   // sidewalk's back at z = 9
  const house = (x, z) => x > 20 && x < 40 && z > 16 && z < 30;      // its wall 7 m behind it
  assert.ok(verge.front(30, 12, house));
  assert.ok(!verge.front(60, 12, house), 'open ground beside the street');
  assert.ok(!verge.front(30, 36, house), 'the yard behind the house');
});

test('a steep bank beside a street is green up to the house on it; a level front and a street that climbs are not', async () => {
  const { createVerge } = await import('./verge.mjs'), verge = createVerge();
  verge.addRoad(0, 0, 100, 0, 9);
  const house = (x, z) => x > 20 && x < 40 && z > 26 && z < 40;
  assert.ok(verge.bank(30, 16, 0, 0.5, house), 'the ground rises from the street');
  assert.ok(!verge.bank(30, 16, 0, 0.1, house), 'a level front');
  assert.ok(!verge.bank(30, 16, 0.5, 0, house), 'the slope of the street itself');
  assert.ok(verge.bank(30, 16, 0.15, 0, house, true), 'its foot, whichever way it falls');
  assert.ok(!verge.bank(30, 20, 0, 0.5, (x, z) => z > 10 && z < 17), 'a house between it and the street');
});
