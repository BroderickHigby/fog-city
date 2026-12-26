import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CORNICE, houseTrim } from './house-trim-shape.mjs';
import { doors, hash } from '../../../scripts/assets/phone-house-fronts.mjs';
import { fromPeople, SIZE } from '../../../scripts/assets/phone-plaza-places.mjs';
import { DOORS, GARAGE } from './homes.js';
import { SHAPES } from './things-shape.mjs';
import { crossings } from './road-shape.mjs';
import { palmPlaces } from './palm-shape.mjs';
import { FILES, readPhoneRace } from '../data/read.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url))), fronts = read('./house-fronts.json'), race = read('../data/route.json');
test('the trim of the houses is finite, light and in the order of the race', () => {
  const s = houseTrim(fronts); assert.ok([...s.position, ...s.normal].every(Number.isFinite) && s.color.every((v) => v >= 0 && v <= 1)); assert.ok(s.position.length / 9 < 34000, `${s.position.length / 9} triangles`);
  let end = 0, last = -1; for (const p of s.pieces) { assert.equal(p.start, end); assert.ok(p.s > last); end = p.start + p.count; last = p.s; } assert.equal(end, s.position.length / 3);
});
test('a cornice stands out from its wall, on both windings and round a corner', () => {
  for (const [points, n] of [[[0, 0, 10, 0], [0, 1]], [[10, 0, 0, 0], [0, 1]], [[0, 0, 10, 0], [0, -1]]]) {
    const s = houseTrim({ roofs: [[0, 9, 150, 140, 120, ...n, points]], doors: [] }), far = []; for (let i = 0; i < s.position.length; i += 3) far.push(s.position[i + 2] * n[1]);
    assert.ok(Math.abs(Math.max(...far) - .42) < 1e-6 && Math.min(...far) > -.26); let out = 0;
    for (let i = 0; i < s.normal.length; i += 3) if (Math.abs(s.normal[i + 2]) > .99) { assert.ok(s.normal[i + 2] * n[1] > 0, 'a face looks into the house'); out++; } assert.ok(out);
  }
  const corner = houseTrim({ roofs: [[0, 9, 150, 140, 120, 0, 1, [0, 0, 10, 0, 10, -10]]], doors: [] }), x = corner.position.filter((_, i) => i % 3 === 0); assert.ok(Math.abs(Math.max(...x) - 10 - Math.max(...CORNICE.map((c) => c[0]))) < .01);
});
test('the doors are where the wall shader draws them', () => {
  assert.ok(DOORS.includes('fcHash( vec2( at + 3.1, fcSeed * 91. ) )') && DOORS.includes('x - 1.55') && DOORS.includes('own > .22') && DOORS.includes('fract( fcSeed * 57. ) > .5'), 'looks/homes.js has changed: change doors() with it'); assert.ok(GARAGE < .5);
  assert.ok(hash(4.1, 60) >= 0 && hash(4.1, 60) < 1); const all = doors(0, 60, .4, .4); assert.ok(all.length > 3 && all.every((d) => d.u > .8 && d.u < 59.2)); assert.ok(fronts.doors.length > 150 && fronts.roofs.length > 200);
});
test('door steps and awnings stay off the road', () => {
  const { points } = race; for (const [s, x, , z, nx, nz] of fronts.doors) { let best = Infinity, p = points[0]; for (const it of points) { const d = Math.hypot(it[0] - x - nx * .9, it[1] - z - nz * .9); if (d < best) { best = d; p = it; } } assert.ok(best > Math.min(p[4], p[5]) + .3, `the door at metre ${s}`); }
});
const HILL = new Set(['shrub', 'parapet']);
test('the bare slope on Bay Street has shrubs, and a fence without gaps on its wall', () => {
  const rows = read('./plaza.json'), shrubs = rows.filter((r) => r[0] === 'shrub'), fence = rows.filter((r) => r[0] === 'parapet'); assert.ok(shrubs.length > 50 && fence.length > 20);
  for (const [i, r] of shrubs.entries()) for (const q of shrubs.slice(i + 1)) assert.ok(Math.hypot(q[1] - r[1], q[3] - r[3]) > 1.2);
  for (let i = 1; i < fence.length; i++) { const [a, b] = [fence[i - 1], fence[i]]; assert.ok(Math.hypot(b[1] - a[1], b[3] - a[3]) < 2.4, `a gap in the fence at metre ${b[6]}`); assert.ok(Math.abs(b[2] - a[2]) < .7); }
});
test('the plaza: known things, clear of the road, of people, of palms and of each other', () => {
  const rows = read('./plaza.json').filter((r) => !HILL.has(r[0])), people = read('./people.json').rows, { points } = race; assert.ok(rows.length > 100 && new Set(rows.map((r) => r[0])).size === 6); assert.equal(rows.filter((r) => r[0] === 'bollard').length, 16);
  const [pack, boundary, street] = FILES.map((name, i) => { const b = readFileSync(new URL('../data/' + name, import.meta.url)); return i ? JSON.parse(b) : new Uint8Array(b); }), data = readPhoneRace({ pack, boundary, street, race }), palms = palmPlaces(race, crossings(race, data.curbs.segments, data.world.props));
  for (const [i, [kind, x, , z, , , s]] of rows.entries()) {
    assert.ok(SHAPES[kind], kind); assert.ok(fromPeople(people, x, z) > Math.max(SIZE[kind][0], SIZE[kind][1]) + .4, `${kind} at metre ${s}: somebody walks there`);
    let best = Infinity, p = points[0]; for (const it of points) { const d = Math.hypot(it[0] - x, it[1] - z); if (d < best) { best = d; p = it; } } const side = (x - p[0]) * Math.cos(p[3]) + (z - p[1]) * Math.sin(p[3]); assert.ok(best > (side < 0 ? p[4] : p[5]) + 1.5, `${kind} at metre ${s}`);
    if (kind !== 'rail') assert.ok(palms.every((t) => Math.hypot(t.x - x, t.z - z) > SIZE[kind][1] + SIZE[kind][3] + .4), `a palm in the ${kind} at metre ${s}`);
    for (const other of rows.slice(i + 1)) assert.ok(Math.hypot(other[1] - x, other[3] - z) > (other[0] === kind ? 1.6 : 1), `${kind} and ${other[0]} at metre ${s}`);
  }
});
