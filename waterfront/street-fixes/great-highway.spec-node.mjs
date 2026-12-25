// The Great Highway by the beach is a divided road: two lanes each way, a planted median, lines on both sides
// of it at every block, nothing standing in a lane and no parked cars.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { correctStreetWidths } from './street-widths.mjs';
import { HIGHWAY_LINES, HIGHWAY_WIDTH } from './great-highway.mjs';
import { HIGHWAY_MEDIAN, edgeLines, medianContact, medianIslands, medianPlants } from './great-highway-median.mjs';
import { kerbSides } from '../street-life/plan.mjs';

const roads = correctStreetWidths(JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url))));
const lines = Object.values(HIGHWAY_LINES), islands = medianIslands(), contact = medianContact(islands);
const toLine = (x, z, line) => { let d = Infinity; for (let i = 1; i < line.length; i++) { const [ax, az] = line[i - 1], dx = line[i][0] - ax, dz = line[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return d; };
const nodes = new Map(roads.nodes.map((n) => [n.id, n]));
/** The cross streets of the lower Great Highway: where its blocks end. */
const street = (name) => { const e = roads.edges.find((r) => r.name === name && r.points.some(([x]) => x < -9900)); const p = e.points.reduce((a, b) => (a[0] < b[0] ? a : b)); return p[1]; };

test('two lanes each way, wide enough to drive and apart from each other', () => {
  for (const id of Object.keys(HIGHWAY_LINES)) {
    const e = roads.edges.find((r) => r.id === id);
    assert.equal(e.lanes, 2); assert.equal(e.widthM, HIGHWAY_WIDTH);
    assert.deepEqual(kerbSides(e, new Map()), [], 'no parking lane');
  }
});

for (const name of ['Pacheco St', 'Santiago St', 'Noriega St', 'Taraval St']) test(`the median and its two yellow lines pass ${name}`, () => {
  const z = street(name), near = islands.flatMap((i) => i.sections).filter((s) => Math.abs(s.z - z) < 60);
  assert.ok(near.length >= 20, `${near.length} sections at ${name}`);
  assert.ok(near.every((s) => s.half >= .6));
  for (const color of ['yellow', 'white']) assert.equal(edgeLines().filter((l) => l.color === color && l.points.some((p) => Math.abs(p[1] - z) < 12)).length, 2, color);
  assert.ok(medianPlants(islands).filter((p) => Math.abs(p.z - z) < 60).length > 20);
});

test('the island and its plants stay out of the lanes and of the junctions', () => {
  for (const { sections } of islands) for (const s of sections) {
    for (const side of [-1, 1]) for (const line of lines) assert.ok(toLine(s.x + s.nx * s.half * side, s.z + s.nz * s.half * side, line) > HIGHWAY_WIDTH / 2 + .15, `island in a lane at ${s.z.toFixed(0)}`);
    for (const n of ['n28009000', 'n27982000', 'n27981000', 'n27966000', 'n27942000', 'n32904000']) assert.ok(Math.hypot(s.x - nodes.get(n).x, s.z - nodes.get(n).z) > 24, n);
  }
  for (const p of medianPlants(islands)) assert.ok(contact(p.x, p.z) > 0, 'a plant stands on the island');
});

test('tires feel the curb on the island only', () => {
  const s = islands.at(-1).sections[40];
  assert.equal(contact(s.x, s.z), HIGHWAY_MEDIAN.curb);
  assert.equal(contact(s.x + s.nx * (s.half + .2), s.z + s.nz * (s.half + .2)), 0);
  for (const line of lines) for (const [x, z] of line) assert.equal(contact(x, z), 0);
});

test('the lines lie inside their carriageway', () => {
  for (const { id, points } of edgeLines()) for (const [x, z] of points) assert.ok(Math.abs(toLine(x, z, HIGHWAY_LINES[id]) - HIGHWAY_MEDIAN.line) < .12, `${id} ${toLine(x, z, HIGHWAY_LINES[id])}`);
});
