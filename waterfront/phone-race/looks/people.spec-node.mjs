import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILES, readPhoneRace } from '../data/read.mjs';
import { createRails, openings } from '../rails.mjs';
import { BACK_FINISH } from '../way-back.mjs';
import { createWalk, personOf } from './people-walk.mjs';

const read = (name) => readFileSync(new URL(name, import.meta.url)), rows = JSON.parse(read('./people.json')).rows, people = rows.map(personOf);
const starts = { walk: [0, 14], run: [14, 10], idle: [24, 6], clap: [30, 10], wave: [40, 8], cheer: [48, 8], fist: [56, 8] }, seconds = { walk: 1.1, run: .7, idle: 2, clap: 1, wave: 2, cheer: .8, fist: .7 };
const walk = createWalk({ starts, seconds, speed: { walk: 1.3, run: 3 } }), pose = () => ({ x: 0, y: 0, z: 0, heading: 0, from: 0, to: 0, mix: 0 });
const [pack, boundary, street, route] = FILES.map((name) => read(`../data/${name}`)), race = JSON.parse(route), data = readPhoneRace({ pack: new Uint8Array(pack), boundary: JSON.parse(boundary), street: JSON.parse(street), race });

/** The nearest place of the course: metre, metres to the right of it, and the road's own width there. */
function beside(x, z) {
  let best = Infinity, at = 0; race.points.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < best) { best = d; at = i; } });
  const [px, pz, , h, left, right] = race.points[at], lat = (x - px) * Math.cos(h) + (z - pz) * Math.sin(h);
  return { s: at * race.step, lat, over: lat < 0 ? -lat - left : lat - right };
}
const along = (p, n = 6) => (p.kind === 'stand' ? [[p.x, p.z]] : Array.from({ length: n + 1 }, (_, i) => [p.x + p.dx * p.long * i / n, p.z + p.dz * p.long * i / n]));

test('nobody is on the road, inside the rails of the course or in a side street', () => {
  assert.ok(people.length > 250 && people.length < 600, `${people.length} people`);
  const { sides } = createRails(data, data.route, { parked: JSON.parse(read('./parked.json')).rows }), gaps = openings(data);
  const away = (line, x, z) => { let best = Infinity; for (let i = 1; i < line.length; i++) { const a = line[i - 1], dx = line[i].x - a.x, dz = line[i].z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t)); } return best; };
  people.forEach((p, i) => { for (const [x, z] of along(p)) {
    const { s, lat, over } = beside(x, z);
    assert.ok(over > .4, `person ${i} is ${over.toFixed(1)} m beside the road at metre ${s}`);
    assert.ok(Math.min(...sides.map((line) => away(line, x, z))) > .7, `person ${i} at metre ${s} stands at a rail`);
    assert.ok(!gaps[lat < 0 ? 0 : 1].some(([a, b]) => s > a && s < b), `person ${i} is in the side street at metre ${s}`);
  } });
});
test('people see the race at the start, at the finish and at the corners', () => {
  const cheer = people.filter((p) => p.kind === 'stand' && /clap|wave/.test(p.clip)).map((p) => beside(p.x, p.z).s), count = (a, b) => cheer.filter((s) => s > a && s < b).length;
  assert.ok(count(race.start.s - 10, race.start.s + 70) > 10); assert.ok(count(race.finish.s - 60, race.finish.s + 30) > 10); assert.ok(count(2160, 2240) > 3 && count(4430, 4500) > 3);
});
test('the last yards of both races have people with their hands up, on both sides where there is a sidewalk', () => {
  const fans = people.filter((p) => p.clip === 'cheer' || p.clip === 'fist').map((p) => beside(p.x, p.z)), count = (a, b, side) => fans.filter((f) => f.s > a && f.s < b && f.lat * side > 0).length;
  assert.ok(count(race.finish.s - 25, race.finish.s + 15, 1) > 15); for (const side of [-1, 1]) assert.ok(count(BACK_FINISH - 60, BACK_FINISH + 40, side) > 25);
  assert.ok(fans.every((f) => f.over < 5.5), 'close to the road');
});
test('two people never stand in the same place', () => {
  const still = people.filter((p) => p.kind === 'stand');
  still.forEach((p, i) => still.slice(i + 1).forEach((q) => assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > .7)));
});
test('somebody walks at the speed of their steps, follows the floor, stops at the end and then stands', () => {
  const p = personOf(['walk', 2, 0, 10, 20, 3, 10, 0, .4, [0, 0, 4, 8, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12]]), at = (t) => ({ ...walk(p, t, t, pose()) });
  assert.ok(Math.abs(p.long - 20) < 1e-9); assert.ok(Math.abs(Math.cos(p.heading) - 1) < 1e-9, 'looks north, where it goes');
  const a = at(1), b = at(2), pace = Math.hypot(b.x - a.x, b.z - a.z); assert.ok(Math.abs(pace - 1.3 * p.size) < 1e-6);
  assert.equal(at(0).y, 3 + (0 + 0) / 100 + (p.own * 5 > 1 ? 4 * (p.own * 5 - 1) / 100 : 0)); assert.ok(Math.abs(at(30).y - 3.12) < 1e-9);
  const end = at(60); assert.deepEqual([end.x, end.z].map((v) => +v.toFixed(6)), [10, 0]); assert.ok(end.from >= 24 && end.from < 30 && end.to >= 24 && end.to < 30, 'stands');
  for (let t = 0; t < 40; t += .05) { const { from, to, mix, y } = at(t); assert.ok(from >= 0 && from < 48 && to >= 0 && to < 48 && mix >= 0 && mix <= 1 && Number.isFinite(y)); }
});
test('the file of the bodies: eight, light, and each corner has its place', () => {
  const bytes = read('./people.bin'), { clips, bodies } = JSON.parse(bytes.subarray(4, 4 + bytes.readUInt32LE(0)));
  assert.deepEqual(Object.fromEntries(clips.map(([name], i) => [name, [clips.slice(0, i).reduce((n, [, m]) => n + m, 0), clips[i][1]]])), starts);
  assert.equal(bodies.length, 8); assert.ok(rows.every((row) => row[1] >= 0 && row[1] < 8)); assert.ok(bytes.length < 1.3e6);
  for (const it of bodies) { assert.ok(it.ids / 3 > 900 && it.ids / 3 <= 1050, it.name); assert.ok(it.light / 3 > 200 && it.light / 3 < 340, `${it.name}: ${it.light / 3}`); assert.ok(it.speed[0] > 1 && it.speed[0] < 1.6 && it.speed[1] > 2 && it.speed[1] < 4); }
});
