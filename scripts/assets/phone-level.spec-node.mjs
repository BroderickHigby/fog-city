import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { MeshoptSimplifier } from 'meshoptimizer';
import { along, backOf, CURB_M, housesOf, levelGround, levelWalk, openHills, RISE, WALK_M, WALKS } from './phone-level.mjs';
import { finder } from '../../waterfront/phone-race/looks/road-shape.mjs';

// A straight street to the east (x = metres of the race, z = metres to its right), a curb on both sides with a gap from 3,000 to 3,020,
// and a hill that climbs to the left: what the map of the city says about Bay Street, with one height every 10 m.
const race = { step: 5, points: Array.from({ length: 921 }, (_, i) => [i * 5, 0, 0, Math.PI / 2, 7.25, 7.25, 0]) };
const curb = (from, to, z) => Array.from({ length: (to - from) / 5 }, (_, i) => ({ a: { x: from + i * 5, z }, b: { x: from + i * 5 + 5, z } }));
const curbs = { segments: [-CURB_M, CURB_M].flatMap((z) => [...curb(2850, 3000, z), ...curb(3020, 3920, z)]) };
const ground = (x, z) => x * .01 + Math.max(0, -z) * .25, edge = (x) => ground(x, -CURB_M), walk = levelWalk({ race, curbs, ground });

test('metres along the street and beside it go both ways', () => {
  const { place, at } = along(race);
  for (const [s, d] of [[2900, -9], [3333.3, 12], [4100, 0]]) { const got = place(...at(s, d)); assert.ok(Math.abs(got.s - s) < 1e-6 && Math.abs(got.d - d) < 1e-6); }
  assert.equal(place(3000, 80), null);
});

test('the walk is level from the curb on, and goes back to the hill at a side street', () => {
  for (const z of [-7.3, -10, -14]) assert.ok(Math.abs(ground(3500, z) + walk.lift(3500, z) - (edge(3500) + RISE * (-z - CURB_M))) < 1e-6);
  assert.ok(walk.lift(3500, -5) === 0); // the road stays
  assert.ok(walk.lift(3010, -10) === 0); // no curb there
  assert.ok(walk.lift(4000, -10) === 0); // behind the stretch
  const [near, far] = [walk.lift(3022, -10), walk.lift(3030, -10)]; assert.ok(near < 0 && near > far);
});

/** A house: four corners of its front and four of its back, on a base `y` high. */
function house(seed, s0, s1, d0, d1, y) {
  const p = [], bu = []; for (const [s, z] of [[s0, d0], [s1, d0], [s1, d1], [s0, d1]]) for (const h of [y - 1, y + 9]) { p.push(s, h, z); bu.push(seed, y, 9, 3); }
  return { p, bu };
}
test('a house over the walk goes down until its lowest door opens on it; one that stands lower keeps its place', () => {
  const all = [house(.25, 3500, 3510, -10.5, -24, 40), house(.5, 3510, 3520, -10.5, -24, 36), house(.75, 3500, 3510, 11, 24, 36), house(.125, 3500, 3510, -31, -45, 44)];
  const rows = housesOf({ streams: { p: Float32Array.from(all.flatMap((h) => h.p)), bu: Float32Array.from(all.flatMap((h) => h.bu)) } }, walk);
  assert.deepEqual(rows.map((h) => [h.side, Math.sign(h.shift)]), [[-1, -1], [-1, 0], [1, -1]]); // (the fourth stands behind them)
  assert.ok(Math.abs(rows[0].base + rows[0].shift - edge(3500) - RISE * (10.5 - CURB_M) - WALK_M) < .02);
});

test('the ground becomes level without a tear, and the same area as before', async () => {
  await MeshoptSimplifier.ready;
  const p = [], nr = [], c = [], index = [], row = 5, count = 11; // 10 m squares from 3,450 to 3,550 and 40 m deep, as the map has them
  for (let i = 0; i < count; i++) for (let k = 0; k < row; k++) { const x = 3450 + i * 10, z = -30 + k * 10; p.push(x, ground(x, z), z); nr.push(0, 127, 0, 0); c.push(120, 130, 90, 255); }
  for (let i = 1; i < count; i++) for (let k = 1; k < row; k++) { const d = i * row + k; index.push(d - row - 1, d - row, d - 1, d - row, d, d - 1); }
  const area = (q, ids) => { let sum = 0; for (let i = 0; i < ids.length; i += 3) { const [a, b, e] = [0, 1, 2].map((n) => ids[i + n] * 3); sum += Math.abs((q[b] - q[a]) * (q[e + 2] - q[a + 2]) - (q[b + 2] - q[a + 2]) * (q[e] - q[a])) / 2; } return sum; };
  const { mesh, chunks } = levelGround({ streams: { p: Float32Array.from(p), nr: Int8Array.from(nr), c: Uint8Array.from(c) }, index }, { chunks: [[0, index.length, 0, 0, 0, 0, 0, 0, 1, 0]] }, walk), q = mesh.streams.p;
  assert.ok(Math.abs(area(q, mesh.index) - area(p, index)) < 1); assert.equal(chunks[0][1], mesh.index.length); assert.deepEqual(chunks[0].slice(8), [1, 0]);
  let level = 0;
  for (let i = 0; i < q.length; i += 3) {
    const d = -q[i + 2], flat = edge(q[i]) + RISE * (d - CURB_M), hill = ground(q[i], q[i + 2]);
    assert.ok(Math.abs(q[i + 1] - hill) < .06 || (d < backOf(-1) + .01 && Math.abs(q[i + 1] - flat) < .06), `${q[i]} ${d}: ${q[i + 1]}`);
    if (d > CURB_M + 1 && Math.abs(q[i + 1] - flat) < .06) level++;
  }
  assert.ok(level > 50); assert.ok(mesh.index.length / 3 < 1200, String(mesh.index.length / 3));
});

test('a wall holds the hill where no house stands', () => {
  const [a, b] = [house(.25, 2850, 3300, -10.5, -24, 35), house(.5, 3312, 3925, -10.5, -24, 35)], front = [0, 1, 2, 1, 3, 2];
  const { p } = { p: Float32Array.from([...a.p, ...b.p]) }, out = openHills({ streams: { p }, index: [...front, ...front.map((v) => v + 8)] }, walk, ground);
  assert.equal(out.length, 1); assert.equal(out[0].side, -1); assert.ok(Math.abs(out[0].from - 3301) < 2 && Math.abs(out[0].to - 3311) < 2);
});

test('the sidewalks of Bay Street rise by a hand from the curb to the doors, not by a hill', () => {
  const read = (name) => JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/data/' + name, import.meta.url))), near = finder(read('route.json'));
  const rises = read('street.json').curbs.flatMap((line) => line.points.map(([x, z, , , y, outerY]) => ({ at: near(x, z), by: (outerY - y) / line.width }))).filter(({ at }) => at && at.s > WALKS[0] + 30 && at.s < WALKS[1] - 30 && Math.abs(Math.abs(at.lat) - CURB_M) < .4);
  assert.ok(rises.length > 400); assert.ok(rises.filter(({ by }) => by > -.01 && by < .05).length > rises.length * .9); for (const { by } of rises) assert.ok(Math.abs(by) < .12, String(by));
});
