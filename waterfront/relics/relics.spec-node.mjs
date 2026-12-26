// The fifty relics on the real city: every place is inside the world, dry, outside every building, on or beside
// a street a car can reach from the start without a freeway (or a short clear walk from one), apart from the
// others and spread over the whole city; and every word passes the content rules.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { lintText } from '../../src/content/lint.ts';
import { toLocal } from '../../src/geo/project.ts';
import { circleHitsWall, segmentCrossesWall } from '../../src/sim/boundary.ts';
import { circleBlocked, groundWater, meshGroundHeight, pointInPolygon, segmentBlocked } from '../../src/sim/world.ts';
import { prepareWorld } from '../world.mjs';
import { RELICS, SETS } from './relics.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const districts = JSON.parse(source('districts.json')).districts;
const ground = (x, z) => meshGroundHeight(world, x, z);
/** Free roam begins here (Marina Green). */
const START = { x: -3940, z: -1205 };
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// --- the streets a car may use to get there: everything but the freeways, in one piece with the start
const nearestOnEdge = (e, x, z) => {
  let best = { d: Infinity, x: 0, z: 0 };
  for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
    if (d < best.d) best = { d, x: px, z: pz };
  }
  return best;
};
const streets = roads.edges.filter((e) => e.kind !== 'freeway');
function nearestStreet(x, z, list) {
  let best = { d: Infinity, edge: null, x: 0, z: 0 };
  for (const e of list) {
    const [ax, az] = e.points[0];
    if (Math.abs(ax - x) > 4000 || Math.abs(az - z) > 4000) continue; // (no edge is that long)
    const n = nearestOnEdge(e, x, z);
    if (n.d < best.d) best = { ...n, edge: e };
  }
  return best;
}
const reachable = (() => {
  const at = new Map();
  for (const e of streets) for (const id of [e.a, e.b]) { let l = at.get(id); if (!l) at.set(id, l = []); l.push(e); }
  const first = nearestStreet(START.x, START.z, streets).edge;
  const seen = new Set([first.a]), stack = [first.a];
  while (stack.length) {
    const id = stack.pop();
    for (const e of at.get(id) ?? []) { const o = e.a === id ? e.b : e.a; if (!seen.has(o)) { seen.add(o); stack.push(o); } }
  }
  return seen;
})();
/** Streets a car can stop on to reach a relic: no freeway, no ramp, joined to the start. */
const drivable = streets.filter((e) => e.kind !== 'ramp' && reachable.has(e.a) && reachable.has(e.b));
const districtAt = (x, z) => districts.find((d) => x >= d.bbox[0] && x <= d.bbox[2] && z >= d.bbox[1] && z <= d.bbox[3]
  && d.polygons.some((poly) => pointInPolygon(x, z, Array.isArray(poly[0][0]) ? poly[0] : poly))) ?? null;
const tiles = new Set(world.tiles.map((t) => t.tileId));

test('fifty relics in five sets of ten, each id unique and fit for a wallet id', () => {
  assert.equal(RELICS.length, 50);
  assert.equal(new Set(RELICS.map((r) => r.id)).size, 50);
  assert.deepEqual(SETS.map((s) => s.name), ['Dot-com', 'Web 2.0', 'App Rush', 'Crypto Winter', 'AI Gold Rush']);
  for (const s of SETS) {
    assert.equal(RELICS.filter((r) => r.set === s.id).length, 10, s.id);
    assert.match(s.id, /^[a-z0-9]+$/);
    assert.ok(['gold', 'mint', 'violet', 'blue', 'coral', 'pink'].includes(s.tone), s.id);
  }
  assert.equal(new Set(SETS.map((s) => s.tone)).size, 5, 'each set has its own tone');
  for (const r of RELICS) {
    assert.match(r.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, r.id);
    assert.ok(r.id.length <= 24, r.id);
    assert.ok(Number.isFinite(r.x) && Number.isFinite(r.z), r.id);
    assert.ok(r.foot === undefined || r.foot === true, r.id);
  }
  assert.equal(new Set(RELICS.map((r) => r.name)).size, 50, 'no two relics share a name');
});

test('every name, line and hint has the length its place on the screen holds', () => {
  for (const r of RELICS) {
    assert.ok(r.name.length >= 8 && r.name.length <= 30, `${r.id} name ${r.name.length}`);
    assert.ok(r.line.length >= 50 && r.line.length <= 150, `${r.id} line ${r.line.length}`);
    assert.ok(r.hint.length >= 20 && r.hint.length <= 90, `${r.id} hint ${r.hint.length}`);
    for (const k of ['name', 'line', 'hint']) {
      assert.equal(r[k], r[k].trim(), `${r.id} ${k}`);
      assert.ok(!/ {2}|[\n\t]/.test(r[k]), `${r.id} ${k}: spacing`);
    }
    assert.match(r.line, /[.!?]$/, r.id + ' line ends a sentence');
    assert.match(r.hint, /\.$/, r.id + ' hint ends a sentence');
    assert.match(r.hint, /^[A-Z]/, r.id);
  }
});

// A short list of real names that must never appear, whatever else changes: the booms' own companies and
// products. The game's full lists (src/content/blocklist.ts, denylists.ts) are checked right after.
const REAL = ['google', 'yahoo', 'netscape', 'altavista', 'geocities', 'napster', 'webvan', 'kozmo', 'pets\\.com', 'aol', 'ebay',
  'myspace', 'friendster', 'facebook', 'twitter', 'digg', 'flickr', 'tumblr', 'youtube', 'second life', 'wikipedia',
  'uber', 'lyft', 'airbnb', 'instagram', 'snapchat', 'tinder', 'juicero', 'theranos', 'wework', 'fitbit', 'groupon', 'zynga',
  'bitcoin', 'ethereum', 'dogecoin', 'coinbase', 'binance', 'ftx', 'bored ape', 'opensea',
  'openai', 'chatgpt', 'anthropic', 'claude', 'gemini', 'copilot', 'midjourney', 'nvidia', 'waymo', 'zoox',
  'apple', 'amazon', 'microsoft', 'meta', 'tesla', 'salesforce', 'oracle', 'intel', 'cisco'];
const REAL_RE = new RegExp('\\b(' + REAL.join('|') + ')\\b', 'i');

test('no real company, product or person is named, and the game\'s own content lint passes on every word', () => {
  for (const r of RELICS) {
    for (const k of ['id', 'name', 'line', 'hint']) {
      const text = k === 'id' ? r.id.replace(/-/g, ' ') : r[k];
      assert.ok(!REAL_RE.test(text), `${r.id} ${k}: a real name (${text.match(REAL_RE)?.[0]})`);
      const issues = lintText(r[k]);
      assert.deepEqual(issues.map((i) => i.message), [], `${r.id} ${k}`);
    }
  }
  for (const s of SETS) assert.deepEqual(lintText(s.name), [], s.id);
});

test('US spelling', () => {
  const british = /\b(colou?red|colour|neighbour\w*|centre|metre|kilometre|grey|favourite|honour|harbour|theatre|licence|organis\w+|realis\w+|recognis\w+|travell\w+|cancell\w+|jewell\w+|programme|tyre|kerb|aluminium|cheque|storey)\b/i;
  for (const r of RELICS) for (const k of ['name', 'line', 'hint']) assert.ok(!british.test(r[k]), `${r.id} ${k}: ${r[k].match(british)?.[0]}`);
});

test('every relic is inside the built city, in the district its card names', () => {
  for (const r of RELICS) {
    assert.ok(tiles.has('t' + Math.floor(r.x / 500) + '_' + Math.floor(r.z / 500)), r.id + ': no tile');
    const d = districtAt(r.x, r.z);
    assert.ok(d, r.id + ': in no district');
    assert.notEqual(d.id, 'treasure-island', r.id + ': no street leads to the island');
    assert.equal(r.district, d.name, r.id);
    // (1 m: the crooked block of Lombard has its own walls 2.5 m either side of the centre line)
    assert.ok(!circleHitsWall(world.walls, r.x, r.z, 1), r.id + ': in a wall (the shore, the world\'s edge, a walled street)');
  }
});

test('every relic stands on dry, nearly level ground outside every building', () => {
  for (const r of RELICS) {
    for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) assert.ok(!groundWater(world, r.x + dx, r.z + dz), `${r.id}: water at ${dx},${dz}`);
    assert.ok(!circleBlocked(world, r.x, r.z, 1.5), r.id + ': inside or against a building');
    assert.ok(Number.isFinite(ground(r.x, r.z)), r.id);
    // (the base is level: on a steep bank it would stand half in the hill)
    const slope = Math.max(Math.abs(ground(r.x + 3, r.z) - ground(r.x - 3, r.z)), Math.abs(ground(r.x, r.z + 3) - ground(r.x, r.z - 3))) / 6;
    assert.ok(slope <= 0.25, `${r.id}: slope ${slope.toFixed(2)}`);
  }
});

test('a car relic is within 8 m of a street joined to the start; a foot relic is a clear walk of at most 60 m from one', () => {
  let onFoot = 0;
  for (const r of RELICS) {
    const s = nearestStreet(r.x, r.z, drivable);
    if (!r.foot) {
      assert.ok(s.d <= 8, `${r.id}: ${s.d.toFixed(1)} m from ${s.edge?.name}`);
      // (and a car fits beside it)
      assert.ok(!circleBlocked(world, s.x, s.z, 1.2), r.id + ': the street point is blocked');
      continue;
    }
    onFoot++;
    assert.ok(s.d > 8, `${r.id}: marked foot but ${s.d.toFixed(1)} m from ${s.edge?.name}`);
    assert.ok(s.d <= 60, `${r.id}: ${s.d.toFixed(1)} m from the nearest street`);
    assert.ok(!segmentBlocked(world, s.x, s.z, r.x, r.z), r.id + ': a building stands in the way');
    assert.ok(!segmentCrossesWall(world.walls, s.x, s.z, r.x, r.z), r.id + ': a wall stands in the way');
    const steps = Math.ceil(s.d / 2);
    let last = ground(s.x, s.z);
    for (let i = 1; i <= steps; i++) {
      const x = s.x + (r.x - s.x) * i / steps, z = s.z + (r.z - s.z) * i / steps, y = ground(x, z);
      assert.ok(!groundWater(world, x, z), `${r.id}: the walk crosses water`);
      assert.ok(Math.abs(y - last) <= 1.6, `${r.id}: a ${Math.abs(y - last).toFixed(1)} m step on the walk`);
      last = y;
    }
  }
  assert.ok(onFoot >= 5 && onFoot <= 14, 'a few off the road, most on it: ' + onFoot);
});

test('relics stand at least 150 m apart', () => {
  for (let i = 0; i < RELICS.length; i++) for (let j = i + 1; j < RELICS.length; j++) {
    const d = far(RELICS[i], RELICS[j]);
    assert.ok(d >= 150, `${RELICS[i].id} and ${RELICS[j].id}: ${d.toFixed(0)} m`);
  }
});

test('none within 300 m of the start, three or four within 1.5 km of it', () => {
  const near = RELICS.filter((r) => far(r, START) <= 1500);
  for (const r of RELICS) assert.ok(far(r, START) >= 300, r.id);
  assert.ok(near.length >= 3 && near.length <= 4, near.map((r) => r.id).join(', '));
});

test('the fifty reach at least 25 districts and all four quarters of the city, west and south with their share', () => {
  const ids = new Set(RELICS.map((r) => districtAt(r.x, r.z).id));
  assert.ok(ids.size >= 25, 'districts: ' + ids.size);
  // (the city's middle: about Twin Peaks)
  const q = { NE: 0, NW: 0, SE: 0, SW: 0 };
  for (const r of RELICS) q[(r.z < 4000 ? 'N' : 'S') + (r.x < -4500 ? 'W' : 'E')]++;
  for (const [k, n] of Object.entries(q)) assert.ok(n >= 10, `${k}: ${n}`);
  assert.ok(q.NW + q.SW >= 22, 'west: ' + (q.NW + q.SW));
  assert.ok(q.SE + q.SW >= 20, 'south: ' + (q.SE + q.SW));
  // (no district holds more than five, and a set is not all in one corner)
  for (const id of ids) assert.ok(RELICS.filter((r) => districtAt(r.x, r.z).id === id).length <= 5, id);
  for (const s of SETS) {
    const mine = RELICS.filter((r) => r.set === s.id);
    assert.ok(new Set(mine.map((r) => (r.z < 4000 ? 'N' : 'S') + (r.x < -4500 ? 'W' : 'E'))).size >= 3, s.id + ' is spread');
  }
});

test('the taste rules that a list can check: the protected places hold no relic, or only a plain one', () => {
  // docs/design.md, Places: nothing in the Tenderloin, Chinatown, Japantown, the Mission or on Treasure Island.
  const none = new Set(['tenderloin', 'chinatown', 'japantown', 'mission', 'treasure-island']);
  for (const r of RELICS) assert.ok(!none.has(districtAt(r.x, r.z).id), r.id);
  // (and none in any of the protected areas the game draws itself: content/places.json)
  const areas = JSON.parse(readFileSync(new URL('../../content/places.json', import.meta.url))).protectedAreas;
  assert.ok(areas.length >= 8);
  for (const a of areas) {
    const ring = a.polygon.map(([lat, lon]) => { const p = toLocal(lat, lon); return [p.x, p.z]; });
    for (const r of RELICS) assert.ok(!pointInPolygon(r.x, r.z, ring), r.id + ' is in the protected area ' + a.id);
  }
  // In Bayview Hunters Point a line is about its object only.
  const touchy = /\b(poor|poverty|crime|criminal|polluted|pollution|toxic|homeless|rent|evict\w*|gentrif\w*|drugs?)\b/i;
  for (const r of RELICS) for (const k of ['name', 'line', 'hint']) assert.ok(!touchy.test(r[k]), `${r.id} ${k}`);
});
