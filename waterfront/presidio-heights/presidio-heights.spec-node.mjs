// node --test waterfront/presidio-heights/presidio-heights.spec-node.mjs
// Presidio Heights (issue 719): the Presidio Terrace gate's solid parts on the shipped tile (clear of the roadway,
// clear of the houses, the guard inside the booth's footprint), the guard's watch and wave, the neighborhood's area
// test, its wall finishes and its hipped slate roofs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeColliderPack, housesCount, housesIn, housesMade, openColliderPack } from '../../src/sim/pack.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { heightsFinish, inPresidio } from '../../src/render/facade-finish.ts';
import { heightsRoof, hipRoof } from '../city-air/hip-roof.mjs';
import { roofPlan } from '../city-air/roof-detail.mjs';
import { ACROSS, ALONG, BOOTH_SOLID, GATE_TILE, GUARD, MAIN_PIERS, ROAD_HALF, addPresidioTerraceGate, gateLocal, gatePoint, gateRecords, inPresidioHeights, inPresidioTerrace } from './site.mjs';
import { WATCH_M, WAVE_HOLD, WAVE_M, guardPlan, headingOf, stepGuard } from './watch.mjs';

const root = new URL('../../public/tiles/sf/', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', root), 'utf8'));
const pack = new Uint8Array(fs.readFileSync(new URL(manifest.worldColliders, root)));
const tiles = decodeColliderPack(pack).tiles;
const tile = tiles.find((t) => t.tileId === GATE_TILE);
const roads = JSON.parse(fs.readFileSync(new URL('roads.json', root), 'utf8'));

const inside = (ring, x, z) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
};

test('the gate frame runs along the DataSF entrance road and its north side is north', () => {
  const edge = roads.edges.find((e) => e.id === 'c10771000');
  assert.equal(edge.name, 'Presidio Ter');
  const [x, z] = gatePoint(0, 0);
  assert.ok(Math.hypot(x - edge.points[1][0], z - edge.points[1][1]) < 0.01);
  assert.ok(Math.abs(Math.hypot(...ALONG) - 1) < 1e-9 && Math.abs(ALONG[0] * ACROSS[0] + ALONG[1] * ACROSS[1]) < 1e-9);
  assert.ok(ALONG[0] < -0.99, 'the road runs west into the oval');
  assert.ok(ACROSS[1] < -0.99, 't > 0 is north (-z)');
  const [u, t] = gateLocal(...gatePoint(12.5, -3));
  assert.ok(Math.abs(u - 12.5) < 1e-9 && Math.abs(t + 3) < 1e-9);
});

test('the gate joins a packed tile without making its houses (src/sim/pack.ts): the game starts with them packed', () => {
  const packed = openColliderPack(pack).tiles.find((t) => t.tileId === GATE_TILE), changed = addPresidioTerraceGate(packed, heightOnField);
  assert.equal(housesCount(changed), housesCount(packed) + 7);
  assert.equal(housesIn(changed, new Set(['presidio-terrace:booth'])).length, 1);
  assert.equal(addPresidioTerraceGate(changed, heightOnField), changed, 'once');
  assert.ok(housesMade(changed) <= 7, `${housesMade(changed)} houses made`);
});

test('the gate adds its solid parts to its tile once, clear of the roadway and of the houses', () => {
  assert.ok(tile, 'tile ' + GATE_TILE);
  const changed = addPresidioTerraceGate(tile, heightOnField);
  const added = changed.buildings.filter((b) => b.id.startsWith('presidio-terrace:'));
  assert.equal(added.length, 7, '2 piers, 2 side piers, 2 walls, the booth');
  assert.equal(addPresidioTerraceGate(changed, heightOnField), changed, 'once');
  const other = tiles.find((t) => t.tileId !== GATE_TILE);
  assert.equal(addPresidioTerraceGate(other, heightOnField), other, 'no other tile');
  for (const b of added) {
    assert.ok(b.topY - b.baseY > 1 && b.topY - b.baseY < 6, b.id + ' height');
    for (const [x, z] of b.footprint) {
      const [u, t] = gateLocal(x, z);
      assert.ok(Math.abs(t) >= ROAD_HALF + 0.1, `${b.id} keeps out of the roadway (t ${t.toFixed(2)})`);
      assert.ok(u > 6, `${b.id} stays off Arguello's frontage (u ${u.toFixed(2)})`);
    }
    // standing on the ground: base below it, within a metre
    const [x, z] = b.footprint[0], g = heightOnField(tile.ground, x, z);
    assert.ok(b.baseY <= g && g - b.baseY < 1, b.id + ' base at the ground');
  }
  // a car drives straight in: the middle of the roadway is clear the whole way through the gate
  for (let u = 0; u < 25; u += 0.25) for (const t of [-2.4, 0, 2.4]) {
    const [x, z] = gatePoint(u, t);
    assert.ok(!added.some((b) => inside(b.footprint, x, z)), `roadway clear at u ${u} t ${t}`);
  }
  // no part overlaps a surveyed building
  const cross = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
  const edges = (ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]]);
  for (const b of added) for (const h of tile.buildings) {
    assert.ok(!b.footprint.some(([x, z]) => inside(h.footprint, x, z)) && !h.footprint.some(([x, z]) => inside(b.footprint, x, z)), `${b.id} and ${h.id} overlap`);
    assert.ok(!edges(b.footprint).some(([p, q]) => edges(h.footprint).some(([r, w]) => cross(p, q, r, w))), `${b.id} crosses ${h.id}`);
  }
  // both sides have a tall pier
  assert.deepEqual(MAIN_PIERS.map((p) => p.side).sort(), [-1, 1]);
});

test('the guard stands inside the booth\'s solid footprint, beside the curb and out of the lane', () => {
  const [u0, u1, t0, t1] = BOOTH_SOLID;
  assert.ok(GUARD.u > u0 + 0.3 && GUARD.u < u1 && GUARD.t > t0 + 0.3 && GUARD.t < t1, 'a body\'s width inside the solid');
  assert.ok(GUARD.t > ROAD_HALF + 1, 'on the north sidewalk, not in the lane');
  const booth = gateRecords(() => 70).find((b) => b.id === 'presidio-terrace:booth');
  assert.ok(inside(booth.footprint, ...gatePoint(GUARD.u, GUARD.t)));
});

test('the guard watches the road, turns to a car within 35 m and waves to a slow one within 15 m', () => {
  const plan = guardPlan(() => 73.6);
  // at rest he faces the road: south of the curb, turned toward Arguello (east)
  const fx = Math.sin(plan.rest), fz = -Math.cos(plan.rest);
  assert.ok(fx * -ACROSS[0] + fz * -ACROSS[1] > 0.8, 'toward the road');
  assert.ok(fx * -ALONG[0] + fz * -ALONG[1] > 0.1, 'a little toward Arguello');
  const run = (player, seconds, state = null) => { for (let t = 0; t < seconds; t += 1 / 30) state = stepGuard(state, plan, player, 1 / 30); return state; };
  const at = (u, t, speed) => { const [x, z] = gatePoint(u, t); return { x, z, speed }; };
  const far = run(at(-60, -2, 10), 3);
  assert.equal(far.watching, false);
  assert.ok(Math.abs(far.heading - plan.rest) < 1e-6 && far.wave < 0.01, 'far: rest, no wave');
  // a car on Arguello 25 m away: he turns toward it (body within his turn, head the rest)
  const car = at(-8, -14, 9), watched = run(car, 2);
  assert.equal(watched.watching, true);
  const want = headingOf(car.x - plan.feet.x, car.z - plan.feet.z);
  const face = Math.atan2(Math.sin(watched.heading + watched.look - want), Math.cos(watched.heading + watched.look - want));
  assert.ok(Math.abs(face) < 0.08, 'his face is on the car: ' + face.toFixed(3));
  assert.ok(watched.wave < 0.05, 'no wave at 9 m/s and 25 m');
  // slow, close: the wave
  const slow = run(at(13, -1.5, 2), 1.5);
  assert.ok(slow.wave > 0.9, 'waves to a slow car 3 m off');
  // fast past him: no wave
  assert.ok(run(at(13, -1.5, 12), 1.5).wave < 0.05, 'no wave to a fast car');
  assert.ok(run({ ...at(13, -1.5, 0.5), lateral: 10 }, 1.5).wave < 0.05, 'no wave to a car sliding sideways fast');
  // the wave lasts at least WAVE_HOLD after a car comes and goes, then rests
  let s = run(at(13, -1.5, 2), 0.2);
  s = run(at(-60, -2, 0), WAVE_HOLD * 0.6, s);
  assert.ok(s.wave > 0.9, 'still waving');
  s = run(at(-60, -2, 0), WAVE_HOLD, s);
  assert.ok(s.wave < 0.1, 'hand down again');
  s = run(at(13, -1.5, 2), 1, s);
  assert.ok(s.wave < 0.1, 'not again at once');
  assert.ok(WATCH_M === 35 && WAVE_M === 15);
});

test('the Presidio Heights area: Washington, Spruce, Pacific and Presidio Terrace in; its neighbors out', () => {
  for (const [x, z, where] of [[-5232, 699, 'Washington at Spruce'], [-5294, 800, 'Spruce at Washington'], [-5040, 500, 'Pacific at Locust, south side'],
    [-4700, 640, 'Washington near Presidio Ave'], [-5600, 900, 'Cherry near Sacramento'], [-5900, 805, 'Presidio Terrace']]) assert.ok(inPresidioHeights(x, z), where);
  for (const [x, z, where] of [[-4300, 700, 'Pacific Heights'], [-5000, 300, 'the Presidio'], [-6100, 1200, 'Inner Richmond'], [-4900, 1300, 'Laurel Village'],
    [-5500, 1250, 'south of California St'], [-5900, 1000, 'Lake St west of Arguello']]) assert.ok(!inPresidioHeights(x, z), where);
  assert.ok(inPresidioTerrace(-5950, 820) && !inPresidioTerrace(-5700, 820));
  assert.ok(!inPresidioHeights(-5000, 100) && inPresidio(-5000, 100), 'the Presidio is the Presidio');
});

test('the neighborhood\'s walls: a third brick, the rest painted, multi-light sash, fixed per parcel', () => {
  let brick = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const f = heightsFinish('201006.' + (100000 + i), [0.5, 0.5, 0.5]);
    assert.ok(f.family === 2 || f.family === 3);
    assert.ok(f.wall.every((v) => v >= 0 && v <= 1));
    if (f.family === 2) { brick++; assert.ok(f.wall[0] > f.wall[2] * 1.4, 'brick is red'); }
    assert.deepEqual(heightsFinish('201006.' + (100000 + i), [0.2, 0.3, 0.9]).family, f.family, 'the family is the parcel\'s, whatever the tile\'s colour');
  }
  assert.ok(Math.abs(brick / N - 1 / 3) < 0.05, 'about a third brick: ' + (brick / N).toFixed(3));
});

test('houses of Presidio Heights get a steep hipped roof; towers, shops and houses elsewhere do not', () => {
  const house = (cx, cz, w = 9, d = 14, H = 10, meta = { use: 'residential' }, id = 'h') => {
    const pts = [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx + w / 2, cz + d / 2], [cx - w / 2, cz + d / 2]];
    return { b: { id, footprint: pts, baseY: 80, topY: 80 + H, meta }, pts, H, area: w * d };
  };
  const ok = house(-5232, 715);
  const roof = heightsRoof(ok.b, ok.pts, ok.H, ok.area);
  assert.ok(roof && roof.heights && roof.pitch >= 0.6 && roof.pitch <= 0.75 && Math.abs(roof.wide - 4.5) < 1e-6);
  assert.ok(roofPlan(ok.b).hip?.heights, 'roof-detail draws it');
  for (const [h, why] of [[house(-4300, 700), 'Pacific Heights'], [house(-5232, 715, 9, 14, 30), 'tall'], [house(-5232, 715, 30, 40), 'large'],
    [house(-5232, 715, 9, 14, 10, { use: 'retail' }), 'a shop'], [house(-5232, 715, 9, 14, 10, { use: 'residential', tower: 'x' }), 'a tower'], [house(-5000, 100), 'the Presidio']]) {
    assert.equal(heightsRoof(h.b, h.pts, h.H, h.area), null, why);
  }
  // the Presidio's Army roofs are as before
  const army = house(-5600, -400, 9, 14, 8, {});
  assert.equal(hipRoof(army.b, army.pts, army.H, army.area).pitch, undefined);
});
