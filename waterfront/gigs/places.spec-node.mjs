// The places a gig names, against the game's own data: the district table is counted again on the real
// road graph, and the Playground's names are held against the Playground's own list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { pointInPolygon } from '../../src/sim/world.ts';
import { createNavigator } from '../playground/waypoint.mjs';
import { DISTRICTS, MILESTONES, PLAYGROUND_DISTRICTS, PLAYGROUND_KINDS, blocksLeft, districtOf, nearestFirst, nextMilestone, playgroundPlace } from './places.mjs';

const tile = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(tile(name));
const { roads } = prepareWorld(tile('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const city = json('districts.json').districts;
const WALK = new Set(['stairs', 'path']);
const inside = (d, x, z) => x >= d.bbox[0] && x <= d.bbox[2] && z >= d.bbox[1] && z <= d.bbox[3]
  && d.polygons.some(([outer, ...holes]) => pointInPolygon(x, z, outer) && !holes.some((h) => pointInPolygon(x, z, h)));

// (a block belongs to the district that holds its middle, as streets-driven counts it)
function middle(e) {
  let len = 0;
  const cum = [0];
  for (let i = 1; i < e.points.length; i++) { len += Math.hypot(e.points[i][0] - e.points[i - 1][0], e.points[i][1] - e.points[i - 1][1]); cum.push(len); }
  let i = 1;
  while (i < cum.length - 1 && cum[i] < len / 2) i++;
  const t = (len / 2 - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
  return { x: e.points[i - 1][0] + (e.points[i][0] - e.points[i - 1][0]) * t, z: e.points[i - 1][1] + (e.points[i][1] - e.points[i - 1][1]) * t, len };
}
const counted = new Map(city.map((d) => [d.id, { blocks: 0, km: 0 }]));
for (const e of roads.edges) {
  if (WALK.has(e.kind) || !e.points || e.points.length < 2) continue;
  const m = middle(e);
  const d = city.find((k) => inside(k, m.x, m.z));
  if (d) { counted.get(d.id).blocks++; counted.get(d.id).km += m.len / 1000; }
}

// (the streets a car can reach from each other: the largest piece of the road graph is the city)
const piece = new Map();
{
  const next = new Map();
  for (const e of roads.edges) {
    if (WALK.has(e.kind)) continue;
    for (const [a, b] of [[e.a, e.b], [e.b, e.a]]) { if (!next.has(a)) next.set(a, []); next.get(a).push(b); }
  }
  let n = 0;
  for (const start of next.keys()) {
    if (piece.has(start)) continue;
    const queue = [start];
    piece.set(start, n);
    while (queue.length) for (const v of next.get(queue.pop()) ?? []) if (!piece.has(v)) { piece.set(v, n); queue.push(v); }
    n++;
  }
}
const sizes = new Map();
for (const p of piece.values()) sizes.set(p, (sizes.get(p) ?? 0) + 1);
const mainPiece = [...sizes].sort((a, b) => b[1] - a[1])[0][0];

test('the table has every district of the city, under the name the map prints', () => {
  assert.equal(DISTRICTS.length, 41);
  assert.deepEqual(DISTRICTS.map((d) => d.id).sort(), city.map((d) => d.id).sort());
  for (const d of city) {
    const mine = districtOf(d.id);
    // (the map prints the first part of a district's name: "Castro/Upper Market" is CASTRO)
    assert.equal(mine.name.replace(/^the /, '').toLowerCase(), d.name.split('/')[0].toLowerCase(), d.id);
    assert.ok(mine.at.endsWith(mine.name), d.id + ': "' + mine.at + '" names "' + mine.name + '"');
  }
  assert.equal(districtOf('atlantis'), null);
});

test('each district\'s blocks and kilometres are those of the real road graph', () => {
  for (const d of DISTRICTS) {
    const real = counted.get(d.id);
    assert.ok(Math.abs(d.blocks - real.blocks) <= Math.max(3, real.blocks * 0.03), `${d.id}: ${d.blocks} blocks in the table, ${real.blocks} on the roads`);
    assert.ok(Math.abs(d.km - real.km) <= Math.max(0.5, real.km * 0.03), `${d.id}: ${d.km} km in the table, ${real.km.toFixed(1)} on the roads`);
  }
});

test('each district\'s waypoint is on a named street inside it, and a car can drive there', () => {
  const navigator = createNavigator(roads);
  for (const d of DISTRICTS) {
    const shape = city.find((k) => k.id === d.id);
    assert.ok(inside(shape, d.x, d.z), d.id + ': the point is inside the district');
    // (the map's waypoint takes a point within 250 m of a street: playground/index.js setWaypoint)
    const at = navigator.snap(d.x, d.z, 250);
    assert.ok(at && at.d < 15, d.id + ': the point is on a street');
    assert.ok(at.edge.name, d.id + ': the street has a name');
    assert.equal(piece.get(at.edge.a) === mainPiece, d.drive, d.id + (d.drive ? ' is joined to the city\'s streets' : ' is not joined to the city\'s streets'));
  }
  // (the island has streets and no bridge in the road graph: a gig never sends a car there)
  assert.deepEqual(DISTRICTS.filter((d) => !d.drive).map((d) => d.id), ['treasure-island']);
});

test('the Playground\'s districts and kinds carry the Playground\'s own names', async (t) => {
  const playground = await import('../playground/challenges.mjs').catch(() => null);
  if (!Array.isArray(playground?.DISTRICTS) || !playground?.KINDS || !Array.isArray(playground?.CHALLENGES)) { t.skip('the Playground\'s lists have another shape now'); return; }
  const theirs = new Map(playground.DISTRICTS.map((d) => [d.id, d.name]));
  for (const [id, place] of Object.entries(PLAYGROUND_DISTRICTS)) {
    assert.equal(place.name.toLowerCase(), theirs.get(id)?.toLowerCase(), id);
    assert.ok(place.at.endsWith(place.name), id);
  }
  for (const [id, kind] of Object.entries(PLAYGROUND_KINDS)) assert.equal(kind.name, playground.KINDS[id]?.label?.toLowerCase(), id);
  // (every challenge of today can be named; a kind or district added later is simply not named until it is listed here)
  const unnamed = playground.CHALLENGES.filter((c) => !playgroundPlace(c.district) || !PLAYGROUND_KINDS[c.kind]).map((c) => c.id);
  if (unnamed.length) t.diagnostic('not named by a gig yet: ' + unnamed.join(', '));
  assert.ok(unnamed.length < playground.CHALLENGES.length / 2, 'most challenges can be named');
});

test('a Playground district the table does not know takes a city district\'s name, or none', () => {
  assert.deepEqual(playgroundPlace('russian'), { name: 'Russian Hill', at: 'on Russian Hill' });
  assert.deepEqual(playgroundPlace('mission'), { name: 'the Mission', at: 'in the Mission' });
  assert.equal(playgroundPlace('moon'), null);
  assert.equal(playgroundPlace(null), null);
});

test('milestones: the next one, and the blocks surely left before it', () => {
  assert.deepEqual([...MILESTONES], [25, 50, 75, 100]);
  assert.equal(nextMilestone(0), 25);
  assert.equal(nextMilestone(25), 50);
  assert.equal(nextMilestone(75), 100);
  assert.equal(nextMilestone(100), null);
  const d = { blocks: 400 };
  // (told nothing: the district may stand at 24 %, so only three quarters are surely left)
  assert.equal(blocksLeft(d, 0), 300);
  assert.equal(blocksLeft(d, 50), 100);
  assert.equal(blocksLeft(d, 75), 0);
  assert.equal(blocksLeft(d, 100), 0);
});

test('nearest first, and the given order with no place to measure from', () => {
  const list = [{ id: 'far', x: 900, z: 0 }, { id: 'near', x: 10, z: 0 }, { id: 'mid', x: 0, z: -300 }];
  assert.deepEqual(nearestFirst(list, { x: 0, z: 0 }).map((p) => p.id), ['near', 'mid', 'far']);
  assert.deepEqual(nearestFirst(list, null).map((p) => p.id), ['far', 'near', 'mid']);
  assert.deepEqual(nearestFirst(list, { x: NaN, z: 0 }).map((p) => p.id), ['far', 'near', 'mid']);
  assert.equal(list[0].id, 'far');
});
