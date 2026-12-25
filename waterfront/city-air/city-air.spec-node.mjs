import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { characterizeBuildings, parcelWall } from '../../src/render/building-character.ts';
import { buildRoofs, buildRoofsSteps, CROWN_OUT_M, edgePaint, roofPlan, cleanRing, inside } from './roof-detail.mjs';
import { armyFinish } from '../../src/render/facade-finish.ts';
import { EAVE_M, FASCIA_M, PITCH } from './hip-roof.mjs';
import { patchBuildingAir, patchRoadAir, patchFarAir, installCityAir } from './shaders.js';
import { washingtonSquareTrees, northBeachStreetTrees, WASHINGTON_SQUARE } from './trees.mjs';
import { createSharedMaterials } from '../../src/render/materials.ts';

const flat = (id, w, d, h, x = 0, z = 0, meta = {}) => ({ id, baseY: 10, topY: 10 + h, meta,
  footprint: [[x, z], [x + w, z], [x + w, z + d], [x, z + d]] });

test('a three-storey flat gets a parapet; all of it but the cornice stays over its footprint', () => {
  const b = flat('sf-flat-1', 8, 22, 11, 100, 200, { use: 'residential' });
  const { base, near, ranges } = buildRoofs([b]);
  assert.equal(ranges.length, 1);
  assert.ok(base.idx.length >= 4 * 12, 'four parapet edges, two quads each');
  const pts = cleanRing(b.footprint);
  for (const B of [base, near]) for (let i = 0; i < B.pos.length; i += 3) {
    const x = B.pos[i], y = B.pos[i + 1], z = B.pos[i + 2];
    assert.ok(y >= b.topY - 0.06 && y <= b.topY + 6, `height ${y}`);
    assert.ok(inside(pts, Math.min(Math.max(x, 100.01), 107.99), Math.min(Math.max(z, 200.01), 221.99)));
    assert.ok(x >= 100 - 1e-6 && x <= 108 + 1e-6 && z >= 200 - 1e-6 && z <= 222 + 1e-6, `(${x}, ${z}) outside the footprint`);
  }
});

test('cornices stand out from free walls only, end closed at a neighbor, and stay out of its wall', () => {
  let crowned = 0, plain = 0;
  for (let i = 0; i < 60; i++) {
    // Three in a row along x: a much lower one, the house, and one twice as tall.
    const row = [flat(`low-${i}`, 8, 20, 5, -8, 0), flat(`mid-${i}`, 8, 20, 11, 0, 0), flat(`tall-${i}`, 8, 20, 22, 8, 0)];
    const { crowns, ranges } = buildRoofs(row);
    const [, , , , , first, count] = ranges.find(([id]) => id === `mid-${i}`);
    if (!count) { plain++; continue; }
    crowned++;
    let out = 0;
    for (let k = first; k < first + count; k++) {
      const v = crowns.idx[k] * 3, x = crowns.pos[v], y = crowns.pos[v + 1], z = crowns.pos[v + 2];
      assert.ok(x <= 8 + 1e-6, `${x} in the taller neighbor`);
      assert.ok(x >= -CROWN_OUT_M - 1e-6 && z >= -CROWN_OUT_M - 1e-6 && z <= 20 + CROWN_OUT_M + 1e-6);
      assert.ok(y > 21 - 0.7 && y < 21 + 1.2, `height ${y}`);
      if (Math.abs(x - 8) < 1e-6 && z < -0.2) out++;
    }
    assert.ok(out >= 2, 'the end beside the taller house is closed');
  }
  assert.ok(crowned >= 36 && plain >= 6, `${crowned} with a cornice, ${plain} plain`);
});

test('a wall over a light well or a narrow gap has no cornice', () => {
  let bare = 0;
  for (let i = 0; i < 20; i++) {
    const { ranges, crowns } = buildRoofs([flat(`gap-${i}`, 8, 20, 12, 0, 0), flat(`other-${i}`, 8, 20, 12, 10, 0)]);
    const mine = ranges.find(([id]) => id === `gap-${i}`);
    for (let k = mine[5]; k < mine[5] + mine[6]; k++) if (Math.abs(crowns.nrm[crowns.idx[k] * 3] - 1) < 1e-6 && crowns.pos[crowns.idx[k] * 3] > 8.05) assert.fail('a cornice in the gap');
    if (mine[6]) bare++;
  }
  assert.ok(bare > 10);
});

test('no gap at a corner: the two cornices of a free corner share their mitre', () => {
  const list = Array.from({ length: 12 }, (_, i) => flat(`corner-${i}`, 10, 20, 12, i * 100, 0));
  const { crowns, ranges } = buildRoofs(list);
  const spec = ranges.find((r) => r[6] > 0), points = new Map();
  for (let k = spec[5]; k < spec[5] + spec[6]; k++) {
    const v = crowns.idx[k] * 3, key = [0, 1, 2].map((a) => crowns.pos[v + a].toFixed(3)).join(' ');
    points.set(key, (points.get(key) ?? new Set()).add([0, 2].map((a) => crowns.nrm[v + a].toFixed(2)).join(' ')));
  }
  for (const [key, normals] of points) assert.ok(normals.size >= 2, `${key} belongs to one wall only`);
});

test('a stair head stands back from the front where the roof has room, has its house\'s paint and a door', () => {
  let heads = 0;
  for (let i = 0; i < 80; i++) {
    const b = flat(`head-${i}`, 12, 24, 12), paint = [0.6, 0.2, 0.1];
    const steps = buildRoofsSteps([b], () => false, Infinity, () => paint);
    let r; do r = steps.next(); while (!r.done);
    const { base, near } = r.value, side = [];
    for (let v = 0; v < base.vertexCount; v++) if (base.pos[v * 3 + 1] > b.topY + 2.2 && base.nrm[v * 3 + 1] === 0) side.push(v);
    if (!side.length) continue;
    heads++;
    for (const v of side) {
      const x = base.pos[v * 3], z = base.pos[v * 3 + 2];
      assert.ok(Math.min(x, 12 - x, z, 24 - z) > 2.5, `(${x}, ${z}) at the edge`);
      const [red, green] = [base.col[v * 3], base.col[v * 3 + 1]];
      assert.ok(red > green * 1.2, 'the house is red');
    }
    let door = 0;
    for (let v = 0; v < near.vertexCount; v++) if (near.nrm[v * 3 + 1] === 0 && Math.abs(near.pos[v * 3 + 1] - b.topY - 2.08) < 1e-6) door++;
    assert.equal(door, 2);
  }
  assert.ok(heads > 40, String(heads));
});

test('the same parcel always gets the same roof; skipped, deck and tiny parcels get none', () => {
  const b = flat('sf-flat-2', 12, 30, 14);
  const a = buildRoofs([b]), c = buildRoofs([b]);
  assert.deepEqual(a.base.pos, c.base.pos);
  assert.deepEqual(a.near.idx, c.near.idx);
  assert.deepEqual(a.crowns.pos, c.crowns.pos);
  assert.equal(buildRoofs([b], (id) => id === 'sf-flat-2').ranges.length, 0);
  assert.equal(roofPlan({ ...b, underY: 12 }), null);
  assert.equal(roofPlan(flat('tiny', 2, 3, 10)), null);
});

test('triangle cost stays near 100 per parcel on a North Beach block', () => {
  const list = [];
  for (let i = 0; i < 200; i++) list.push(flat(`sf-nb-${i}`, 7 + (i % 4) * 2, 20 + (i % 5) * 3, 6 + (i % 6) * 3, (i % 20) * 12, Math.floor(i / 20) * 35, { use: 'residential', year: 1900 + i % 60 }));
  const { base, near, parcels } = buildRoofs(list);
  const perParcel = (base.idx.length + near.idx.length) / 3 / parcels;
  assert.ok(perParcel < 140, `triangles per parcel ${perParcel.toFixed(1)}`);
  assert.ok(base.idx.length / 3 / parcels < 90);
});

test('triangles face outward (winding matches the normals)', () => {
  const { base, near, crowns } = buildRoofs([flat('sf-tower', 30, 30, 60, 0, 0, { use: 'office' }), flat('sf-flat-3', 10, 25, 12), flat('sf-flat-9', 10, 25, 12, 40, 0)]);
  for (const B of [base, near, crowns]) for (let t = 0; t < B.idx.length; t += 3) {
    const [a, b, c] = [B.idx[t], B.idx[t + 1], B.idx[t + 2]].map((i) => [B.pos[i * 3], B.pos[i * 3 + 1], B.pos[i * 3 + 2]]);
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const i = B.idx[t] * 3;
    assert.ok(n[0] * B.nrm[i] + n[1] * B.nrm[i + 1] + n[2] * B.nrm[i + 2] >= -1e-9);
  }
});

test('a Presidio barracks gets a hipped tile roof with eaves, the same house in the city does not', () => {
  const here = flat('fed-1', 40, 14, 9, -6800, -1000), town = flat('fed-1', 40, 14, 9, -3000, -1000);
  assert.ok(roofPlan(here).hip && !roofPlan(town).hip);
  assert.equal(roofPlan({ ...here, meta: { use: 'office' } }).hip, null, 'an assessed building keeps its own roof');
  assert.equal(roofPlan(flat('fed-2', 60, 45, 9, -6800, -1000)).hip, null, 'nor a hall');
  const { base, near } = buildRoofs([here]);
  assert.equal(near.idx.length, 0);
  assert.ok(base.idx.length / 3 < 20);
  const box = (k) => { const v = base.pos.filter((_, i) => i % 3 === k); return [Math.min(...v), Math.max(...v)]; };
  const close = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} is not ${b}`));
  close(box(0), [-6800 - EAVE_M, -6760 + EAVE_M]);
  close(box(2), [-1000 - EAVE_M, -986 + EAVE_M]);
  close(box(1), [19, 19 + FASCIA_M + (7 + EAVE_M) * PITCH]);
  for (let t = 0; t < base.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(base.pos, base.idx[t + k] * 3));
    assert.ok(b.sub(a).cross(c.sub(a)).normalize().dot(new THREE.Vector3().fromArray(base.nrm, base.idx[t] * 3)) > 0.99);
  }
});

test('a Presidio barracks with wings, or as wide as a hall, has red tile roofs with a flat deck on the wide part, not a flat top', () => {
  // The whole post is one parcel: its use says nothing about a building (issue 446).
  const post = { parcel: '1300001', use: 'Miscellaneous/Mixed-Use' };
  assert.ok(roofPlan({ ...flat('fed-3', 40, 14, 9, -5500, -700), meta: post }).hip);
  const ring = [[0, 0], [60, 0], [60, 30], [46, 30], [46, 14], [14, 14], [14, 30], [0, 30]].map(([x, z]) => [x - 5500, z - 700]);
  const winged = { ...flat('fed-4', 60, 30, 12, -5500, -700), footprint: ring, meta: post };
  assert.equal(roofPlan(winged).hip, null);
  assert.equal(roofPlan(winged).wings.length, 3, 'the main block and two wings');
  const hall = { ...flat('fed-5', 60, 45, 12, -5500, -700), meta: post };
  assert.equal(roofPlan(hall).wings.length, 1);
  assert.equal(roofPlan({ ...hall, footprint: hall.footprint.map(([x, z]) => [x + 3000, z]) }).wings, null, 'the same hall in the city');
  for (const b of [winged, hall]) {
    const { base, near } = buildRoofs([b]);
    assert.equal(near.idx.length, 0, 'no equipment on a tile roof');
    const top = Math.max(...base.pos.filter((_, i) => i % 3 === 1)) - b.topY;
    assert.ok(top > 2.5 && top < 4, `${top} m`);
    for (let t = 0; t < base.idx.length; t += 3) {
      const [a, c, d] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(base.pos, base.idx[t + k] * 3));
      assert.ok(c.sub(a).cross(d.sub(a)).normalize().dot(new THREE.Vector3().fromArray(base.nrm, base.idx[t] * 3)) > 0.99);
    }
  }
});

test('Army buildings in the Presidio are white or cream; the Montgomery Street barracks are brick', () => {
  for (let i = 0; i < 40; i++) {
    const [r, g, b] = armyFinish(`201006.${i}`, [0.3, 0.2, 0.1]).wall;
    assert.ok(Math.min(r, g, b) > 0.5 && r >= b, `${[r, g, b]}`);
  }
  const [r, , b] = armyFinish('201006.0002089', [0.5, 0.5, 0.5]).wall;
  assert.ok(r > 3 * b);
});

function compiled(material) {
  const lib = THREE.ShaderLib.standard;
  const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, defines: {} };
  material.onBeforeCompile(shader, {});
  return shader;
}

test('the building, road and far edits land on the real shared shaders', () => {
  const shared = createSharedMaterials();
  const plain = compiled(shared.building).fragmentShader;
  assert.ok(patchBuildingAir(plain), 'building anchors present');
  assert.ok(patchRoadAir(compiled(shared.roadUv).fragmentShader), 'road anchors present');
  assert.equal(patchRoadAir(compiled(shared.ground).fragmentShader), null, 'the ground keeps its shader');
  // From the driver's seat this line lay in the middle of one-way halves (Sunset Boulevard).
  assert.match(patchRoadAir(compiled(shared.roadUv).fragmentShader), /yellow \*= [^;]*smoothstep\( 20\.0, 45\.0, cameraPosition\.y - vFcWorld\.y \)/, 'the far yellow line shows from the air only');
  assert.deepEqual(installCityAir(shared).sort(), ['fc:building', 'fc:building-flat', shared.roadUv.name].sort());
  const air = compiled(shared.building).fragmentShader;
  assert.match(air, /fcAirRoof\( fcSeed/);
  assert.match(air, /fcAirPulse\( g\.x/);
  assert.ok(!air.includes('    w = mix( w, avg, far );'));
  assert.match(compiled(shared.roadUv).fragmentShader, /FC_AIR_ROAD_UV/);
  assert.match(shared.building.customProgramCacheKey(), /wf:air-building:v1/);
  assert.equal(patchFarAir('void main() {}'), null);
});

test('Washington Square trees stay in the square and leave the lawn open', () => {
  const trees = washingtonSquareTrees();
  assert.ok(trees.length >= 30 && trees.length <= 70, `${trees.length} trees`);
  for (const [, x, z] of trees) {
    assert.ok(inside(WASHINGTON_SQUARE, x, z), `(${x}, ${z})`);
    assert.ok(((x + 1420) / 46) ** 2 + ((z + 594) / 30) ** 2 >= 1 || x < -1455, 'not on the open lawn');
  }
  assert.ok(trees.some((t) => t[3] === 1), 'the cypress group');
});

test('street trees sit on the sidewalks, off junctions and off existing trees', () => {
  const roads = { nodes: [{ id: 'a', x: -1400, z: -500 }, { id: 'b', x: -1200, z: -500 }],
    edges: [{ id: 'e1', a: 'a', b: 'b', name: 'Columbus Ave', widthM: 18, kind: 'arterial', points: [[-1400, -500], [-1200, -500]] }] };
  const trees = northBeachStreetTrees(roads, [[1, -1300, -489.9, 0, 8]]);
  assert.ok(trees.length > 20);
  for (const [, x, z] of trees) {
    assert.ok(Math.abs(Math.abs(z + 500) - 10.1) < 1e-6, 'kerb + 1.1 m');
    assert.ok(x > -1387 && x < -1213, 'clear of the junctions');
    assert.ok(Math.hypot(x + 1300, z + 489.9) >= 6);
  }
});

test('roofs built a few parcels a step are the roofs built at once', () => {
  const list = Array.from({ length: 40 }, (_, i) => flat('sf-step-' + i, 8 + (i % 5), 20 + (i % 7), 9 + (i % 4) * 3, i * 9, (i % 3) * 30, { use: i % 2 ? 'office' : 'residential' }));
  const whole = buildRoofs(list);
  const steps = buildRoofsSteps(list, () => false, 6);
  let pauses = 0, out;
  for (;;) { const r = steps.next(); if (r.done) { out = r.value; break; } pauses++; }
  assert.ok(pauses >= 6, `${pauses} pauses for 40 parcels`);
  assert.deepEqual(out.base.pos, whole.base.pos);
  assert.deepEqual(out.near.idx, whole.near.idx);
  assert.deepEqual(out.ranges, whole.ranges);
});

test('the outside of a roof edge has the paint of its wall; the cap, the inside and the triangles stay', () => {
  const list = [flat('sf-home-a', 8, 22, 9), flat('sf-home-b', 8, 22, 9, 8), flat('sf-block', 30, 30, 26, 60), flat('sf-tower-b', 30, 30, 70, 120, 0, { use: 'office' })];
  const paints = new Map([['sf-home-a', [0.6, 0.3, 0.2]], ['sf-home-b', [0.2, 0.5, 0.4]], ['sf-block', [0.5, 0.4, 0.3]], ['sf-tower-b', [0.3, 0.3, 0.35]]]);
  const run = (wallOf) => { const s = buildRoofsSteps(list, undefined, Infinity, wallOf); for (;;) { const r = s.next(); if (r.done) return r.value; } };
  const plain = run(null), painted = run((b) => paints.get(b.id));
  assert.deepEqual(painted.base.pos, plain.base.pos);
  assert.deepEqual(painted.base.idx, plain.base.idx);
  let faces = 0;
  for (const [id, first, count] of painted.ranges) for (let i = first; i < first + count; i++) {
    const v = painted.base.idx[i], b = list.find((o) => o.id === id), at = (B, n) => [0, 1, 2].map((k) => B[n][v * 3 + k]);
    const c = at(painted.base, 'col'), old = at(plain.base, 'col');
    if (c.every((x, k) => x === old[k])) continue;
    faces++;
    assert.equal(painted.base.nrm[v * 3 + 1], 0, 'only upright faces change');
    assert.ok(painted.base.pos[v * 3 + 1] >= b.topY - 0.06);
    // (a stair head is a box: each side has its own share of light)
    const paint = edgePaint(paints.get(id)), share = c[0] / paint[0];
    assert.ok(share > 0.8 && share < 1.001 && c.every((x, k) => Math.abs(x - paint[k] * share) < 1e-9));
  }
  assert.ok(faces >= 6 * 8, `${faces} corners`);
});

test('the paint a roof edge gets is the paint characterizeSteps gives the wall', () => {
  const g = new THREE.BoxGeometry(8, 10, 20), n = g.getAttribute('position').count, facade = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) facade.set([0.4, 0.3, 0.4, Math.abs(g.getAttribute('normal').getY(i)) > 0.5 ? 1 : 0], i * 4);
  g.setAttribute('_facade', new THREE.BufferAttribute(facade, 4));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.5), 3));
  for (const [x, z] of [[-1200, 0], [-8000, 5000], [-2000, 4000]]) for (const id of ['p1', 'p2', 'p3']) {
    g.userData.fcBuildings = [[id, 0, g.index.count]];
    const [b] = characterizeBuildings(g, new THREE.Matrix4().makeTranslation(x, 5, z), new Map());
    assert.deepEqual(parcelWall(g, id, 0, g.index.count, { x, z, height: b.height }), b.wall);
  }
});
