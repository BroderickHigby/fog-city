// Arguello Boulevard as wide as the real street (issue 690, arguello/width.mjs). Data checks against the committed
// city data, the way the game prepares it; no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ARGUELLO, ARGUELLO_LANES, ARGUELLO_EDGES, arguelloPaint, besideArguello, correctArguelloDetail, nearArguello, onPatch, stepOut, POST_BACK_M, TREE_BACK_M } from './width.mjs';
import { GATE_EDGE } from './site.mjs';
import { correctRoads, prepareStreetDetail } from '../world.mjs';
import { clearPolesOffRoad } from '../street-fixes/poles-off-road.mjs';
import { correctArguelloTrees } from './width.mjs';
import { createTreeClearance } from '../street-canopy/clearance.mjs';
import { clearStreetTree } from '../street-canopy/trunks.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const json = (name) => JSON.parse(readFileSync(new URL(name, tiles), 'utf8'));
const source = json('roads.json');
const roads = correctRoads(source);
const half = ARGUELLO.widthM / 2;
const byId = (r) => new Map(r.edges.map((e) => [e.id, e]));

test('Arguello is 16 m from kerb to kerb from Pacific Avenue to Fulton Street, on the same line, with its two lanes', () => {
  const was = byId(source), now = byId(roads);
  assert.equal(ARGUELLO.edges.length, 16);
  assert.equal(ARGUELLO.widthM, 16);
  for (const id of ARGUELLO.edges) {
    const a = was.get(id), b = now.get(id);
    assert.equal(a.name, 'Arguello Blvd');
    assert.equal(a.widthM, 11.4, `${id} was the collector default`);
    assert.equal(b.widthM, 16, `${id} is 16 m wide`);
    assert.equal(b.lanes, 2);
    assert.deepEqual(b.points, a.points, `${id} keeps its line`);
  }
  // The gate's block inside the Presidio keeps its width: the piers stand beside it.
  assert.equal(now.get(GATE_EDGE.id).widthM, was.get(GATE_EDGE.id).widthM);
  // The half is the lanes the real street has: travel, buffer, bike lane, parking.
  const { travel, buffer, bike, parking } = ARGUELLO_LANES;
  assert.equal(travel + buffer + bike + parking, half);
});

test('the wider street leaves a sidewalk of 2 m and more in front of every building along it', () => {
  const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('world.colliders.bin', tiles))));
  const near = pack.tiles.flatMap((t) => t.buildings).filter((b) => b.footprint.some(([x, z]) => x > -5850 && x < -5640 && z > 650 && z < 2400));
  let worst = Infinity, at = null;
  for (const b of near) for (let i = 0; i < b.footprint.length; i++) {
    const [ax, az] = b.footprint.at(i - 1), [bx, bz] = b.footprint[i];
    for (let k = 0; k <= 10; k++) {
      const x = ax + (bx - ax) * k / 10, z = az + (bz - az) * k / 10, s = besideArguello(x, z);
      if (s && s.d < worst) { worst = s.d; at = `${b.id} at ${x.toFixed(1)}, ${z.toFixed(1)}`; }
    }
  }
  assert.ok(worst - half >= 2, `${(worst - half).toFixed(2)} m of sidewalk at ${at}`);
});

test('the junctions, signals and paint at its corners are those of the 16 m street', () => {
  const markings = prepareStreetDetail({ markings: json('street-markings.json') }).markings;
  const nodes = new Set(ARGUELLO.nodes), shipped = new Map(json('street-markings.json').junctions.map((j) => [j.id, j]));
  const corrected = markings.junctions.filter((j) => nodes.has(j.id));
  assert.equal(corrected.length, nodes.size, 'every corner of Arguello has its junction record');
  for (const j of corrected) assert.notDeepEqual(j, shipped.get(j.id), `${j.id} was made again for the wider street`);
});

test('no stop sign, signal pole, street-name post or kerb sign stands on the new carriageway, and none is lost', () => {
  const raw = { furniture: json('street-furniture.json'), signs: json('street-signs.json') };
  const detail = prepareStreetDetail(raw);
  const kept = clearPolesOffRoad(detail, roads);
  const count = (d) => [...d.furniture.signals, ...d.furniture.stopSigns, ...d.signs.corners, ...d.signs.curb].filter((p) => besideArguello(p.x, p.z)?.d < half + 3).length;
  const before = [...raw.furniture.signals, ...raw.furniture.stopSigns, ...raw.signs.corners, ...raw.signs.curb].filter((p) => besideArguello(p.x, p.z)?.d < half + 3);
  assert.ok(before.length >= 60, `${before.length} posts beside Arguello's blocks`);
  for (const p of [...kept.furniture.signals, ...kept.furniture.stopSigns, ...kept.signs.corners, ...detail.signs.curb]) {
    const s = besideArguello(p.x, p.z);
    if (s) assert.ok(s.d >= half + POST_BACK_M - 0.01 || s.d > half + 3, `${p.id} stands ${s.d.toFixed(2)} m from the line`);
  }
  assert.ok(count({ furniture: kept.furniture, signs: { ...kept.signs, curb: detail.signs.curb } }) >= before.length - 0, 'every post beside the blocks is still there');
  const ours = new Set(ARGUELLO.nodes);
  const patches = new Map(json('street-markings.json').junctions.length && prepareStreetDetail({ markings: json('street-markings.json') }).markings.junctions.filter((j) => ours.has(j.id)).map((j) => [j.id, j]));
  for (const p of kept.signs.corners.filter((c) => ours.has(c.node))) assert.ok(!onPatch(patches.get(p.node), p.x, p.z), `${p.id} stands on its junction's asphalt`);
  assert.deepEqual(kept.removed.filter((r) => ours.has(r.id.split(':')[1])).map((r) => r.id), [], 'no post at Arguello\'s corners was taken out');
});

test('the street trees along it stand behind the new kerb, and every one of them is still standing', () => {
  const rows = json('street-trees.json');
  const beside = (list) => list.filter((r) => { const s = besideArguello(r[1], r[2]); return s && s.d < half + 3; });
  const before = beside(rows.trees), after = beside(correctArguelloTrees(rows.trees, rows.classes));
  assert.ok(before.length >= 30, `${before.length} trees beside Arguello's kerbs`);
  assert.equal(after.length, before.length);
  for (const r of after) assert.ok(besideArguello(r[1], r[2]).d >= half + TREE_BACK_M - 0.01, `tree ${r[0]} is on the carriageway`);
  const markings = prepareStreetDetail({ markings: json('street-markings.json') }).markings;
  const clear = createTreeClearance(roads, markings, null);
  const classes = rows.classes;
  const standing = after.filter((r) => clearStreetTree(clear, r, classes));
  assert.equal(standing.length, after.length, `${after.length - standing.length} of Arguello's trees would be taken off the road`);
});

test('every tree and post of the city is asked, and only those beside Arguello cost a look at its blocks: the answers stay the same', () => {
  const { trees, classes } = json('street-trees.json'), raw = { furniture: json('street-furniture.json'), signs: json('street-signs.json') };
  // The answer without the box: the question about every block (issue 507: it took a tenth of a second when the city arrived).
  const slowly = (x, z, back, corner) => {
    const at = besideArguello(x, z, corner), to = half + back;
    if (!at || at.d >= to || at.d > half + 2) return null;
    return [x + at.nx * (to - at.d), z + at.nz * (to - at.d)].map((v) => Math.round(v * 100) / 100);
  };
  const { signals, stopSigns } = raw.furniture, { corners, curb } = raw.signs;
  let asked = 0, moved = 0, inside = 0;
  const look = (x, z, back) => {
    for (const corner of [false, true]) {
      const p = stepOut(x, z, back, corner), q = slowly(x, z, back, corner);
      if (p?.[0] !== q?.[0] || p?.[1] !== q?.[1]) assert.fail(`${x}, ${z} (corner: ${corner}): ${p} and not ${q}`);
      asked++; if (q) moved++;
    }
    if (nearArguello(x, z)) inside++;
  };
  for (const p of [...signals, ...stopSigns, ...corners, ...curb]) look(p.x, p.z, POST_BACK_M);
  for (const t of trees) look(t[1], t[2], TREE_BACK_M);
  // (a net of points round the street, across the edge of the box, where no tree of today may stand)
  for (let x = -5830; x <= -5665; x += 1.5) for (let z = 655; z <= 2385; z += 1.5) look(x, z, TREE_BACK_M);
  assert.ok(asked > 400000 && moved > 1000 && inside < asked / 4, `${asked} questions, ${moved} moved, ${inside} in the box`);
  // The work itself: how often a distance is measured for the whole city's trees and posts.
  const hypot = Math.hypot;
  let measured = 0;
  Math.hypot = (...a) => { measured++; return hypot(...a); };
  try { correctArguelloTrees(trees, classes); correctArguelloDetail(raw); } finally { Math.hypot = hypot; }
  assert.ok(measured > 1000 && measured < 60000, `${measured} distances measured for ${trees.length + signals.length + stopSigns.length + corners.length + curb.length} trees and posts`);
});

test('the paint: a white line at each travel lane, a buffer, a green bike lane and a line by the parked cars, inside the kerb', () => {
  const paint = arguelloPaint(), { travel, buffer, bike } = ARGUELLO_LANES;
  const green = paint.filter(([, , k]) => k === 'green'), lines = paint.filter(([, , k]) => k === 'line');
  assert.equal(green.length, 1);
  assert.equal(lines.length, 3);
  assert.ok(Math.abs(green[0][0] - (travel + buffer)) < 0.1 && Math.abs(green[0][1] - (travel + buffer + bike)) < 0.1);
  for (const [a, b] of paint) assert.ok(a > 0.2 && b < half - ARGUELLO_LANES.parking + 0.1, 'paint lies between the centre lines and the parking lane');
  assert.ok([...ARGUELLO_EDGES].every((id) => ARGUELLO.edges.includes(id)));
});
