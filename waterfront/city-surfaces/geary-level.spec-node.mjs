// Geary Boulevard at Presidio and Masonic Avenues (issue 730). Geary runs under them in a tunnel, which the city's one
// ground cannot hold: the survey left its middle lanes in a cutting with a wall at each end, and a car (or a bike on a
// trainer, which has no reverse) that drove in could neither go on nor turn. road-bench-streets.mjs lays Geary on one
// level there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { arcLengths, pointAt } from '../marine-drive/corridor.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { driveStreet } from './road-drive.mjs';
import { FILL, STREETS } from './road-bench-streets.mjs';

const city = await loadRaceCity(), { roads, ground } = city;
const middle = roads.edges.find(e => e.id === 'c6105000'), cum = arcLengths(middle.points);

test('Geary is laid as one level, its middle lanes and the streets beside them', () => {
  for (const id of Object.keys(FILL)) assert.ok(STREETS.includes(id), id);
  assert.equal(FILL.c6105000.spine, 'c6105000');
});

test("Geary's middle lanes have no step from Saint Joseph's Avenue to Wood Street", () => {
  for (let s = 0; s + 5 <= cum.at(-1); s += 1) {
    const a = pointAt(middle.points, cum, s), b = pointAt(middle.points, cum, s + 5);
    const rise = Math.abs(ground(b.x, b.z) - ground(a.x, a.z));
    assert.ok(rise < 1.2, `${rise.toFixed(2)} m in 5 m at (${Math.round(a.x)}, ${Math.round(a.z)})`);
  }
});

test('a car drives the length of the middle lanes both ways, at 20 and 30 mph, without a wall or a jump', () => {
  for (const back of [false, true]) for (const mph of [20, 30]) {
    const r = driveStreet(city, middle, { back, mph, ticks: 60 * 90 });
    assert.ok(r.whole, `${back ? 'east' : 'west'} at ${mph} mph stopped at (${Math.round(r.x)}, ${Math.round(r.z)})`);
    assert.equal(r.walls, 0, `${back ? 'east' : 'west'} at ${mph} mph met a wall`);
    assert.ok(r.air <= 6, `${back ? 'east' : 'west'} at ${mph} mph flew ${r.air} frames`);
  }
});

test('between Presidio and Masonic Geary is level from its north curb to its south curb', () => {
  for (let x = -4710; x <= -4600; x += 10) {
    let z = null;
    for (let q = 0; q < cum.at(-1) && z === null; q += .5) { const r = pointAt(middle.points, cum, q); if (r.x <= x) z = r.z; }
    const h = [];
    for (let d = -14; d <= 14; d += 2) h.push(ground(x, z + d));
    const ridge = Math.max(...h.map((y, i) => Math.abs(y - h[0] - (h.at(-1) - h[0]) * i / (h.length - 1))));
    assert.ok(ridge < .3, `${ridge.toFixed(2)} m across at x ${x}`);
  }
});
