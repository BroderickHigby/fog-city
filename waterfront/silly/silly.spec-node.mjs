import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { KINDS_OF, along, clearOfPeople, createSpots, skyBalloons } from './spots.mjs';
import { comesIn, createTroupe, needs, sides } from './troupe.mjs';
import { HAUNTS, hauntAt, streetAt, streetsOf } from './haunts.mjs';
import { VOICES } from './voices.mjs';
import { samplesOf } from '../wild/sounds.mjs';
import { placeGroups } from '../park-life/places.mjs';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
const spotOf = (kind, more = {}) => ({ id: 't', serial: 0, kind, x: 0, z: 0, dx: 0, dz: -1, side: 1, width: 11.4, h: 0.37, ...more });
/** Drives a car north over the troupe at v m/s, `off` metres to the side; returns what happened. */
function drive(kind, { v = 15, off = null, s = 14, mine = true, from = 60 } = {}) {
  const spot = spotOf(kind), at = sides(spot)[0], it = createTroupe(spot, { at }), car = { x: off ?? at, y: 0, z: from, heading: 0, speed: v, mine }, said = [];
  let alarm = null, touch = null, t = 0;
  for (; t < s; t += 1 / 30) {
    car.z -= v / 30;
    for (const e of it.step(1 / 30, [car])) { said.push({ ...e, t }); if (e.type === 'alarm') alarm ??= t; if (['bonk', 'grab', 'confetti'].includes(e.type)) touch ??= t; }
  }
  return { it, said, alarm, touch, car, n: (type) => said.filter((e) => e.type === type).length };
}

// Points spread over the city, one in each of these districts.
const FROM = { Embarcadero: [150, 250], NorthBeach: [-1300, -400], Marina: [-3800, -900], PacificHeights: [-3700, 400], Richmond: [-7000, 1700], Sunset: [-8300, 4600], Mission: [-2200, 4200], Castro: [-3700, 3800], Bayview: [300, 7300], Excelsior: [-3000, 8000], SoMa: [-800, 1900], Haight: [-4500, 2900] };
const byNode = new Map();
for (const e of roads.edges) for (const n of [e.a, e.b]) { if (!byNode.has(n)) byNode.set(n, []); byNode.get(n).push(e); }
/** A drive of `far` metres from (x, z) that mostly goes straight on: points 12 m apart. */
function route(x, z, far, rand) {
  let node = null, best = Infinity;
  for (const n of roads.nodes) { const d = Math.hypot(n.x - x, n.z - z); if (d < best && byNode.get(n.id)?.some((e) => e.kind === 'residential' || e.kind === 'arterial')) { best = d; node = n.id; } }
  const out = []; let gone = 0, last = null, dir = [rand() - 0.5, rand() - 0.5];
  while (gone < far) {
    const can = byNode.get(node).filter((e) => !['freeway', 'ramp', 'alley', 'other'].includes(e.kind) && (e !== last || byNode.get(node).length === 1));
    if (!can.length) { last = null; if (!byNode.get(node).length) break; dir = [rand() - 0.5, rand() - 0.5]; node = byNode.get(node)[0].a === node ? byNode.get(node)[0].b : byNode.get(node)[0].a; continue; }
    const rated = can.map((e) => { const p = e.a === node ? e.points : [...e.points].reverse(), k = [p[1][0] - p[0][0], p[1][1] - p[0][1]], l = Math.hypot(...k) || 1; return { e, p, k: (k[0] * dir[0] + k[1] * dir[1]) / l / (Math.hypot(...dir) || 1) + rand() * 0.9 }; }).sort((a, b) => b.k - a.k);
    const { e, p } = rated[0]; let l = 0; for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    for (let s = 0; s < l; s += 12) out.push(along(p, s));
    gone += l; const a = p[p.length - 2], b = p[p.length - 1]; dir = [b[0] - a[0], b[1] - a[1]]; node = e.a === node ? e.b : e.a; last = e;
  }
  return out;
}
const dice = (n) => () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };

test('two minutes of driving pass at least three silly things, in every district', () => {
  const worst = {};
  for (const [name, [x, z]] of Object.entries(FROM)) for (let n = 1; n <= 8; n++) {
    const spots = createSpots(roads, n * 7717); spots.build();
    const met = new Set();
    for (const p of route(x, z, 15.6 * 120, dice(n * 31))) for (const s of spots.near(p.x, p.z, 40)) met.add(s.id);
    worst[name] = Math.min(worst[name] ?? 99, met.size);
  }
  for (const [name, n] of Object.entries(worst)) assert.ok(n >= 3, name + ' has only ' + n + ' on one of eight drives: ' + JSON.stringify(worst));
});
test('two drives over the same streets are different, and so is the way back', () => {
  const [a, b] = [1, 2].map((n) => { const s = createSpots(roads, n); s.build(); return s; }), key = (l) => l.map((s) => s.id + s.kind).sort().join();
  assert.notEqual(key(a.near(-3800, -900, 600)), key(b.near(-3800, -900, 600)));
  const first = a.near(-3800, -900, 600); for (const s of first) a.left(s.id);
  assert.notEqual(key(a.near(-3800, -900, 600)), key(first));
  assert.deepEqual(new Set(a.near(-3800, 1200, 2500).map((s) => s.kind)), new Set(KINDS_OF));
});
test('they stand clear of the corners, and what they need is on their street', () => {
  const s = createSpots(roads, 5); s.build();
  for (const p of s.near(-3000, 1500, 1500)) for (const at of sides(p)) { assert.ok(Math.abs(at) <= p.width / 2); for (const c of needs(p, at)) assert.ok(Math.hypot(c.x - p.x, c.z - p.z) < 14); }
});
test('each kind sees the car come at least half a second before it is there', () => {
  for (const kind of KINDS_OF) { const r = drive(kind); assert.ok(r.alarm !== null, kind); assert.ok(r.touch === null || r.touch - r.alarm > 0.5, kind + ' ' + r.alarm + ' ' + r.touch); }
});
test('a gnome that is hit flies, bounces, gets up and complains', () => {
  for (const kind of ['march', 'tower', 'ring']) {
    const r = drive(kind, { s: 16 });
    assert.ok(r.n('bonk') >= 1, kind); assert.ok(r.n('clink') >= 1, kind); assert.ok(r.n('grumble') >= 1, kind);
    for (const g of r.it.gnomes) { assert.ok(['play', 'back', 'cross'].includes(g.mode), kind + ' ' + g.mode); assert.ok(g.y > -0.01 && g.y < 3.2 && Math.hypot(g.x, g.z) < 130, kind + ' ' + JSON.stringify(g)); }
  }
});
test('the row is in the middle of the street when a car comes at 35 or at 60 mph', () => {
  for (const v of [15.6, 26.8]) for (const off of [0, -2.8]) { const r = drive('crossing', { v, off, from: 160, s: 16 }); assert.ok(r.n('bonk') >= 1, v + ' at ' + off); }
});
test('the tower falls whole and pays once; nothing pays when the car stays away', () => {
  const r = drive('tower'); assert.equal(r.n('crash'), 1); assert.equal(r.n('score'), 1);
  for (const kind of KINDS_OF) { const far = drive(kind, { off: 40 }); assert.equal(far.n('score'), 0, kind); assert.equal(far.n('bonk'), 0, kind); }
});
test('the arch pops in paper, and the rest of it flies away', () => {
  const r = drive('arch', { off: 0, s: 30 }); assert.equal(r.n('confetti'), 1); assert.ok(r.n('pop') >= 5); assert.ok(r.it.balloons.every((b) => b.hide));
});
test('too many balloons carry their gnome off', () => {
  const r = drive('bunch', { s: 12 }), g = r.it.gnomes[0]; assert.equal(r.n('sail'), 1); assert.equal(r.n('pop'), 3); assert.ok(g.y > 20, 'only ' + g.y);
});
test('the rope pulls its hot air balloon along, then lets go', () => {
  const r = drive('rope', { s: 7 }); assert.equal(r.n('grab'), 1); assert.ok(r.it.ship.z < -20, 'at ' + r.it.ship.z); assert.equal(r.it.ship.mode, 'free'); assert.ok(r.it.ship.y > 10);
});
test('traffic never hits one: they leap aside', () => {
  for (const kind of KINDS_OF) { const r = drive(kind, { mine: false, v: 9 }); assert.equal(r.said.filter((e) => e.type === 'bonk').length, 0, kind); assert.equal(r.n('score'), 0, kind); }
});
test('a car that turns away or stands is no alarm', () => {
  assert.equal(comesIn({ x: 0, z: 0, heading: 0, speed: 0 }, 0, -10), Infinity);
  assert.equal(comesIn({ x: 0, z: 0, heading: Math.PI, speed: 20 }, 0, -30), Infinity);
  assert.ok(comesIn({ x: 0, z: 0, heading: 0, speed: 20 }, 0, -30) < 1.5);
});
test('balloons are in the sky everywhere, high over the roofs, and they drift', () => {
  for (const [x, z] of Object.values(FROM)) { const list = skyBalloons(x, z, 100, 3); assert.ok(list.length >= 5); assert.ok(list.every((b) => b.up > 85)); }
  const a = skyBalloons(0, 0, 0, 3)[0], b = skyBalloons(0, 0, 10, 3).find((k) => k.id === a.id); assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 15);
});
test('the Sasquatch has a street to run along in at least five other woods', () => {
  const ok = HAUNTS.filter((h) => { const edges = streetsOf(roads, h); return edges.filter((e) => { const m = along(e.points, 20); return streetAt(edges, m.x, m.z); }).length >= 3; });
  assert.ok(ok.length >= 9, ok.map((h) => h.id).join());
  assert.equal(hauntAt(0, 0), null);
  const h = HAUNTS[0], edges = streetsOf(roads, h), s = edges.map((e) => streetAt(edges, e.points[0][0], e.points[0][1])).find(Boolean);
  for (let i = 1; i < s.points.length; i++) assert.ok(Math.hypot(s.points[i][0] - s.points[i - 1][0], s.points[i][1] - s.points[i - 1][1]) < 400);
});
test('every sound has a body and does not clip', () => {
  for (const id of Object.keys(VOICES)) { const d = samplesOf(id, 22050, VOICES); let top = 0; for (const v of d) { assert.ok(Number.isFinite(v)); top = Math.max(top, Math.abs(v)); } assert.ok(top > 0.15 && top <= 1, id + ' ' + top); }
});
test('they keep 40 feet from every group of people in the parks and on the sidewalks', () => {
  const groups = placeGroups(), g = groups[0];
  assert.equal(clearOfPeople(groups, [{ x: g.x + 12, z: g.z }]), false); assert.equal(clearOfPeople([g], [{ x: g.x + 12.5, z: g.z }]), true); assert.equal(clearOfPeople(null, [{ x: 0, z: 0 }]), true);
  // (most of the places are still free: the streets do not run empty)
  const s = createSpots(roads, 5); s.build(); const all = s.near(-4000, 0, 4000), free = all.filter((o) => sides(o).some((at) => clearOfPeople(groups, needs(o, at))));
  assert.ok(free.length > all.length * 0.85, free.length + ' of ' + all.length);
});
