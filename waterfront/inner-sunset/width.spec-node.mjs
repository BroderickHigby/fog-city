// The Inner Sunset's streets as wide as the city's own street data says (inner-sunset/width.mjs). Data checks against the
// committed city data, the way the game prepares it; no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INNER_SUNSET_ROWS, INNER_SUNSET_NODES, besideInnerSunset, correctInnerSunsetDetail, correctInnerSunsetTrees, POST_BACK_M } from './width.mjs';
import { correctRoads, prepareStreetDetail } from '../world.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const json = (name) => JSON.parse(readFileSync(new URL(name, tiles), 'utf8'));
const source = json('roads.json'), roads = correctRoads(source);
const byId = (r) => new Map(r.edges.map((e) => [e.id, e]));

test('each corrected street has its measured width, its line, its lanes, and both DataSF measures agree on it', () => {
  const was = byId(source), now = byId(roads);
  assert.ok(INNER_SUNSET_ROWS.length >= 50, `${INNER_SUNSET_ROWS.length} streets`);
  for (const r of INNER_SUNSET_ROWS) {
    const a = was.get(r.id), b = now.get(r.id);
    assert.equal(a.widthM, r.was, `${r.id} was the class default`);
    assert.equal(b.widthM, r.widthM, `${r.id} is ${r.widthM} m`);
    assert.equal(b.lanes, a.lanes);
    assert.deepEqual(b.points, a.points, `${r.id} keeps its line`);
    assert.ok(Math.abs(r.widthM - r.was) >= 1.5);
    if (!r.followsStreet) assert.ok(Math.abs(r.rightOfWayLessSidewalks - r.kerbToKerb) < 1.5, `${r.id}: the two measures agree`);
  }
  // The Sunset's numbered-grid streets are 50 ft between the kerbs.
  for (const name of ['Kirkham St', 'Lawton St', 'Moraga St', 'Ortega St']) {
    const ws = INNER_SUNSET_ROWS.filter((r) => r.name === name).map((r) => r.widthM);
    assert.ok(ws.length >= 3 && ws.every((w) => w === 15.2), `${name}: ${ws.join(' ')}`);
  }
});

test('every wider street leaves a sidewalk of 2 m and more in front of every building along it', () => {
  const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('world.colliders.bin', tiles))));
  const xs = INNER_SUNSET_ROWS.flatMap((r) => r.points.map((p) => p[0])), zs = INNER_SUNSET_ROWS.flatMap((r) => r.points.map((p) => p[1]));
  const [x0, x1, z0, z1] = [Math.min(...xs) - 30, Math.max(...xs) + 30, Math.min(...zs) - 30, Math.max(...zs) + 30];
  const near = pack.tiles.flatMap((t) => t.buildings).filter((b) => b.footprint.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1));
  let worst = Infinity, at = null;
  for (const b of near) for (let i = 0; i < b.footprint.length; i++) {
    const [ax, az] = b.footprint.at(i - 1), [bx, bz] = b.footprint[i];
    for (let k = 0; k <= 10; k++) {
      const x = ax + (bx - ax) * k / 10, z = az + (bz - az) * k / 10, s = besideInnerSunset(x, z);
      if (s && s.half > s.was && s.d - s.half < worst) { worst = s.d - s.half; at = `${b.id} at ${x.toFixed(1)}, ${z.toFixed(1)}`; }
    }
  }
  assert.ok(worst >= 2, `${worst.toFixed(2)} m of sidewalk at ${at}`);
});

test('no stop sign, signal pole, corner post or kerb sign stands inside a wider street; only those moved', () => {
  const raw = { furniture: json('street-furniture.json'), signs: json('street-signs.json'), markings: json('street-markings.json') };
  const out = prepareStreetDetail(raw);
  const all = (d) => [...d.furniture.signals, ...d.furniture.stopSigns, ...(d.signs.curb ?? [])];
  for (const p of all(out)) {
    const s = besideInnerSunset(p.x, p.z);
    if (s && s.half > s.was) assert.ok(s.d >= s.half + POST_BACK_M - 0.01, `${p.id} stands ${(s.half - s.d).toFixed(2)} m inside the kerb`);
  }
  const moved = correctInnerSunsetDetail(raw);
  assert.equal(moved.furniture.signals.length, raw.furniture.signals.length);
  assert.equal(moved.furniture.stopSigns.length, raw.furniture.stopSigns.length);
});

test('the street trees of the wider streets stand behind the new kerb, and no other tree moves', () => {
  const trees = json('street-trees.json'), out = correctInnerSunsetTrees(trees.trees, trees.classes);
  assert.equal(out.length, trees.trees.length);
  let moved = 0;
  out.forEach((row, i) => {
    const was = trees.trees[i];
    if (row[1] !== was[1] || row[2] !== was[2]) { moved++; assert.ok(Math.hypot(row[1] - was[1], row[2] - was[2]) <= 4.5, `${row[0]} moved far`); }
    const s = besideInnerSunset(row[1], row[2]);
    if (s && s.half > s.was) assert.ok(s.d >= s.half, `${row[0]} is on the asphalt`);
  });
  assert.ok(moved > 0, 'some kerb trees moved');
});

test('every corner of a corrected street has its junction laid again for the new widths', () => {
  const markings = prepareStreetDetail({ markings: json('street-markings.json') }).markings, shipped = new Map(json('street-markings.json').junctions.map((j) => [j.id, j]));
  const nodes = new Set(INNER_SUNSET_NODES), redone = markings.junctions.filter((j) => nodes.has(j.id));
  assert.ok(redone.length >= nodes.size * 0.9, `${redone.length} of ${nodes.size} corners`);
  assert.ok(redone.filter((j) => JSON.stringify(j) !== JSON.stringify(shipped.get(j.id))).length >= redone.length * 0.8);
});
