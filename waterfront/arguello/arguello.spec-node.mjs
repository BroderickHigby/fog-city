// Arguello Boulevard (issue 690): the Presidio's Arguello Gate, Arsicault's line, the shop names near Clement and
// Temple Emanu-El's dome. Pure data and frame checks against the committed city data; no browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GATE_AT, GATE_EDGE, GATE_HEADING, ROAD_HALF, SIDEWALK, piers, gateSolids, ARSICAULT, ARSICAULT_LINE, ARSICAULT_WALL_X, SHOP_NAMES,
  NAME_REACH_M, toLocal, storefrontNames, TEMPLE, templeLevels,
} from './site.mjs';
import { ACTIVITIES, BAKERY_LINE } from '../park-life/activities.mjs';
import { PLAN, placeGroups } from '../park-life/places.mjs';
import { decodeColliderPack } from '../../src/sim/pack.ts';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const json = (name) => JSON.parse(readFileSync(new URL(name, tiles), 'utf8'));
const roads = json('roads.json');
const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('world.colliders.bin', tiles))));
const buildings = pack.tiles.flatMap((t) => t.buildings);

/** Distance from a point to a polyline. */
function toLine(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}
function inside(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
const near = (x, z, r) => roads.edges.filter((e) => e.points.some(([px, pz]) => Math.hypot(px - x, pz - z) < r));

test('the gate stands beside Arguello: no pier on its carriageway or on another road, walkers pass between the piers', () => {
  const [gx, gz] = GATE_AT;
  const arguello = near(gx, gz, 200).filter((e) => e.name === 'Arguello Blvd');
  assert.ok(arguello.length, 'Arguello is in the road data at the gate');
  for (const p of piers()) {
    const half = p.size.plinth / 2;
    for (const e of near(gx, gz, 120)) {
      // Arguello's own kerb; every other road with its 3 m sidewalk
      const d = toLine(p.x, p.z, e.points), clear = e.widthM / 2 + half + (e.id === GATE_EDGE.id ? 0 : SIDEWALK);
      assert.ok(d >= clear - 0.05, `${p.id} is ${d.toFixed(2)} m from ${e.name}'s centre, inside its ${e.widthM} m carriageway`);
    }
  }
  // the walls too, out to their far ends
  for (const s of gateSolids()) for (const e of near(gx, gz, 120)) {
    if (e.id === GATE_EDGE.id) continue;
    const d = toLine(s.x, s.z, e.points);
    assert.ok(d >= e.widthM / 2 + SIDEWALK + s.r, `a ${s.kind} solid is ${d.toFixed(2)} m from ${e.name}'s centre`);
  }
  // the sidewalk walking line (half the road plus 2 m, public/tiles/sf/sidewalks.json) runs between the tall and the small pier
  const walk = ROAD_HALF + 2;
  for (const side of [1, -1]) {
    const [tall, small] = ['tall', 'small'].map((k) => piers().find((p) => p.id.includes(k) && Math.sign(p.across) === side));
    const gap = Math.abs(small.across) - Math.abs(tall.across) - tall.size.plinth / 2 - small.size.plinth / 2;
    assert.ok(Math.abs(tall.across) + tall.size.plinth / 2 < walk && Math.abs(small.across) - small.size.plinth / 2 > walk, 'the walking line passes between the piers');
    assert.ok(gap >= 1.5, `walkers have ${gap.toFixed(2)} m between the piers`);
  }
  assert.ok(Number.isFinite(GATE_HEADING));
});

test('no part of the gate stands in or against a building', () => {
  const [gx, gz] = GATE_AT;
  const close = buildings.filter((b) => b.footprint.some(([x, z]) => Math.hypot(x - gx, z - gz) < 80));
  for (const s of gateSolids()) for (const b of close) {
    assert.ok(!inside(s.x, s.z, b.footprint), `a ${s.kind} solid is inside building ${b.id}`);
    const d = Math.min(...b.footprint.map((p, i) => toLine(s.x, s.z, [b.footprint.at(i - 1), p])));
    assert.ok(d > s.r + 1, `a ${s.kind} solid is ${d.toFixed(2)} m from building ${b.id}`);
  }
});

test('the car meets the gate: every pier and wall has solid circles', () => {
  const solids = gateSolids();
  for (const p of piers()) assert.ok(solids.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 0.01 && s.r > 0.4), `${p.id} has a solid`);
  assert.ok(solids.length >= piers().length + 8, 'the walls are solid too');
});

test('Arsicault: 10 or more people in a line out of the door, along the shop, outside every building, 1.2 m clear', () => {
  const plan = PLAN.find((p) => p.activity === 'bakery-queue');
  assert.ok(plan, 'the plan has the line');
  const g = placeGroups([plan])[0], spec = ACTIVITIES['bakery-queue'];
  assert.ok(Math.abs(g.x - ARSICAULT_LINE.at[0]) < 1e-9 && Math.abs(g.z - ARSICAULT_LINE.at[1]) < 1e-9, 'placed exactly');
  const ms = spec.cast().map((m, i) => ({ ...m, d: { stride: 0.7, hip: 0.9, height: 1.7, i } }));
  assert.ok(ms.length >= 10);
  const c = Math.cos(g.heading), s = Math.sin(g.heading);
  const world = (x, z) => [g.x + x * c - z * s, g.z + x * s + z * c];
  // the door is in the shop's own wall, by its storefront record
  const [dx, dz] = world(...BAKERY_LINE.door);
  assert.ok(Math.abs(dx - ARSICAULT_WALL_X) < 0.15 && Math.abs(dz - ARSICAULT.z) < 0.6, `the door at ${dx.toFixed(2)}, ${dz.toFixed(2)}`);
  const shop = buildings.filter((b) => inside(ARSICAULT_WALL_X - 3, ARSICAULT.z, b.footprint));
  assert.equal(shop.length, 1, 'one building holds the shop');
  const others = buildings.filter((b) => b.footprint.some(([x, z]) => Math.hypot(x - g.x, z - g.z) < 40));
  for (let t = 0; t < 60; t += 0.25) {
    const fr = spec.frame(g, t, ms);
    let outside = 0;
    for (const m of fr.members) {
      const [x, z] = world(m.x, m.z);
      assert.ok(Number.isFinite(x) && Number.isFinite(z));
      const inShop = inside(x, z, shop[0].footprint);
      // only the one going in and the one coming out are ever inside, and only in the shop
      for (const b of others) if (b !== shop[0]) assert.ok(!inside(x, z, b.footprint), `a member stands in building ${b.id} at t ${t}`);
      if (!inShop) outside++;
      // nobody stands in the walkers' way: 1.2 m clear between the line and the sidewalk walking line (7.7 m off Arguello)
      const centre = near(x, z, 120).filter((e) => e.name === 'Arguello Blvd').reduce((a, e) => Math.min(a, toLine(x, z, e.points)), Infinity);
      assert.ok(centre > ROAD_HALF + 2 + 1.2, `a member is ${centre.toFixed(2)} m from Arguello's centre`);
    }
    assert.ok(outside >= 10, `${outside} people outside at t ${t}`);
  }
});

test('the shops near Clement carry their real names, each on the record nearest the business', () => {
  const records = json('storefronts.json').storefronts;
  const names = json('storefront-names.json').names;
  assert.equal(names[ARSICAULT.id]?.name, 'Arsicault Bakery', 'the bakery is named by the map data already');
  const extra = storefrontNames();
  for (const [id, s] of Object.entries(SHOP_NAMES)) {
    const r = records.find((q) => q.id === id);
    assert.ok(r, `${id} is a storefront record`);
    assert.ok(!names[id], `${id} was unnamed`);
    const [x, z] = toLocal(...s.at);
    assert.ok(Math.hypot(r.x - x, r.z - z) <= NAME_REACH_M, `${s.name} is ${Math.hypot(r.x - x, r.z - z).toFixed(1)} m from its record`);
    assert.equal(extra[id].name, s.name);
  }
});

test('Temple Emanu-El: the dome replaces the square tower and reaches the record\'s top', () => {
  const tower = buildings.find((b) => b.id === TEMPLE.tower);
  assert.ok(tower, 'the tower record exists');
  assert.ok(Math.abs(tower.topY - TEMPLE.top) < 0.05 && Math.abs(tower.baseY - TEMPLE.base) < 0.05);
  const L = templeLevels();
  assert.ok(L.blockTop > TEMPLE.roof && L.drumTop > L.blockTop && L.domeTop > L.drumTop && L.lanternTop >= L.domeTop);
  assert.ok(Math.abs(L.lanternTop - TEMPLE.top) < 0.05, 'the lantern tops out at the record\'s height');
});
