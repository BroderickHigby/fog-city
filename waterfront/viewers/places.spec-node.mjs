// The viewers and their landmarks on the real city (the world the game builds: prepareWorld). Every landmark stands
// where the game's own sources put it and carries an allowed name; every viewer stands on open, dry ground off the
// road, a walker gets there from the street, and it sees each of its landmarks (terrain and buildings in the way
// checked along the line of sight).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { toLatLon, toLocal } from '../../src/geo/project.ts';
import { circleBlocked, groundWater, meshGroundHeight, pointInPolygon, cellKey } from '../../src/sim/world.ts';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { prepareWorld } from '../world.mjs';
import { SIGHT } from '../playground/kinds/photo.mjs';
import { AREA_SIGHTS } from '../playground/areas/index.mjs';
import { MARIN_ELEVATION } from '../art/marin-elevation.mjs';
import { telescopes } from '../coit-park/plaza.js';
import { LANDMARKS, VIEWERS, markById, marksOf, viewerById } from './places.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const districts = JSON.parse(source('districts.json')).districts;
const ground = (x, z) => meshGroundHeight(world, x, z);
const DEG = 180 / Math.PI;
const bearing = (ax, az, bx, bz) => (Math.atan2(bx - ax, -(bz - az)) * DEG + 360) % 360;
const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// Where each landmark comes from: a photo sight (within 0.5 m, or within its half width: the bridge's middle), an
// area sight, a district of the city (the point inside it) or a landform beyond the city (the point in its box).
const FROM = {
  goldenGate: ['sight', 'goldenGate'], bayBridge: ['sight', 'bayBridge'], alcatraz: ['sight', 'alcatraz'], coit: ['sight', 'coit'],
  pyramid: ['sight', 'transamerica'], sutro: ['sight', 'sutro'], deYoung: ['sight', 'deYoung'], ferry: ['sight', 'ferry'],
  cityHall: ['sight', 'cityHall'], palace: ['sight', 'palace'], ladies: ['sight', 'ladies'], grace: ['sight', 'grace'], lombard: ['sight', 'lombard'],
  dutchWindmill: ['area', 'dutchWindmill'], stIgnatius: ['area', 'stIgnatius'], stMarys: ['area', 'stMarys'],
  missionDolores: ['area', 'missionDolores'], loneMountain: ['area', 'loneMountain'],
  twinPeaks: ['district', 'Twin Peaks'], bernal: ['district', 'Bernal Heights'], ggPark: ['district', 'Golden Gate Park'],
  treasure: ['district', 'Treasure Island'], oceanBeach: ['district', 'Sunset/Parkside'],
  angel: ['land', 'angel'], mountTam: ['land', 'marin'], headlands: ['land', 'marin'], diablo: ['land', 'diablo'], sanBruno: ['land', 'san-bruno'],
};

/** A landform's box [south, west, north, east] (degrees), read from art/landforms.js (it loads three.js and textures). */
function landBox(id) {
  if (id === 'marin') return MARIN_ELEVATION.bounds;
  const text = readFileSync(new URL('../art/landforms.js', import.meta.url), 'utf8');
  const m = text.match(new RegExp("id: '" + id + "', bbox: \\[([-\\d., ]+)\\]"));
  assert.ok(m, 'landform ' + id);
  return m[1].split(',').map(Number);
}

test('every landmark stands where the game\'s own sources put it', () => {
  const area = new Map(AREA_SIGHTS.map((s) => [s.id, s]));
  assert.deepEqual(Object.keys(FROM).sort(), LANDMARKS.map((m) => m.id).sort());
  for (const m of LANDMARKS) {
    const [kind, id] = FROM[m.id];
    if (kind === 'sight' || kind === 'area') {
      const s = kind === 'sight' ? SIGHT[id] : area.get(id);
      assert.ok(s, m.id + ': ' + kind + ' ' + id);
      const p = toLocal(s.lat, s.lon), off = Math.hypot(p.x - m.x, p.z - m.z);
      assert.ok(m.id === 'goldenGate' ? off < m.half : off < 0.5, m.id + ' is ' + off.toFixed(1) + ' m from its sight');
    } else if (kind === 'district') {
      const d = districts.find((q) => q.name === id);
      assert.ok(d && d.polygons.some((poly) => pointInPolygon(m.x, m.z, poly[0])), m.id + ' in ' + id);
    } else {
      const [s, w, n, e] = landBox(id), p = toLatLon(m.x, m.z);
      assert.ok(p.lat > s && p.lat < n && p.lon > w && p.lon < e, m.id + ' in the landform ' + id);
    }
  }
  // the bridge's point is on the bridge: the middle of the main span, between the towers
  const gg = markById('goldenGate'), south = toLocal(37.8108, -122.4775), north = toLocal(37.8267, -122.4793);
  assert.ok(Math.abs(Math.hypot(gg.x - south.x, gg.z - south.z) - Math.hypot(gg.x - north.x, gg.z - north.z)) < 120);
  // Ocean Beach is on the sand: dry land within 250 m of the city's west shore
  const ob = markById('oceanBeach'), sunset = districts.find((q) => q.name === 'Sunset/Parkside');
  const shore = Math.min(...sunset.polygons.flatMap((poly) => poly.flatMap((ring) => ring.filter(([, z]) => Math.abs(z - ob.z) < 300).map(([x]) => x))));
  assert.equal(groundWater(world, ob.x, ob.z), false);
  assert.ok(ob.x - shore > 0 && ob.x - shore < 250, 'Ocean Beach is ' + (ob.x - shore).toFixed(0) + ' m from the shore');
});

test('the names: real places only, never a company\'s name; two made-up names each, never a real one', () => {
  const real = new Set(LANDMARKS.map((m) => m.name.toLowerCase()));
  assert.equal(real.size, LANDMARKS.length);
  assert.equal(new Set(LANDMARKS.map((m) => m.id)).size, LANDMARKS.length);
  const COMPANY = /salesforce|oracle|transamerica|google|apple|meta\b|tesla|waymo|uber|lyft|openai/i;
  for (const m of LANDMARKS) {
    assert.ok(m.name.length <= 26, m.name);
    assert.ok(!COMPANY.test(m.name), m.name);
    assert.equal(m.fakes.length, 2, m.id);
    for (const f of m.fakes) {
      assert.ok(f.length <= 40 && f.length >= 6, f);
      assert.ok(!real.has(f.toLowerCase()), f + ' is a real landmark\'s name');
      assert.ok(!COMPANY.test(f), f);
      assert.ok(/^[A-Za-z][A-Za-z .,'-]+$/.test(f), f);
    }
    assert.ok(['bridge', 'island', 'tower', 'building', 'church', 'hill', 'mountain', 'street', 'beach', 'park'].includes(m.kind), m.kind);
    assert.ok(m.half > 0 && m.top > 0, m.id);
  }
});

test('every place lies within the city\'s frame: the viewers in the city, the landmarks in sight of it', () => {
  const inCity = (x, z) => districts.some((d) => d.polygons.some((poly) => pointInPolygon(x, z, poly[0])));
  for (const v of VIEWERS) {
    assert.ok(inCity(v.x, v.z), v.id + ' in one of the city\'s districts');
    assert.ok(Number.isFinite(v.facing) && v.facing >= 0 && v.facing < 2 * Math.PI, v.id);
  }
  for (const m of LANDMARKS) assert.ok(Math.hypot(m.x, m.z) < 50000, m.id + ' within 50 km of the Ferry Building');
  // every landmark is seen from some viewer, and no viewer names a landmark it lacks
  const used = new Set(VIEWERS.flatMap((v) => v.marks));
  assert.deepEqual([...used].sort(), LANDMARKS.map((m) => m.id).sort());
  for (const v of VIEWERS) assert.equal(marksOf(v).length, v.marks.length, v.id);
  assert.equal(viewerById('twin').place, 'Twin Peaks');
  assert.equal(viewerById('nowhere'), null);
  assert.equal(markById('nowhere'), null);
  assert.ok(VIEWERS.length >= 5 && VIEWERS.length <= 8);
});

// The tallest building over a point, or -Infinity (the colliders' footprints, by cell).
function roofAt(x, z) {
  const key = cellKey(Math.floor(x / 50), Math.floor(z / 50));
  const list = world.cells.get(key);
  if (!list) return -Infinity;
  const box = world.cellBoxes.get(key);
  let top = -Infinity;
  for (let i = 0; i < list.length; i++) {
    const k = i * 4;
    if (x < box[k] || x > box[k + 2] || z < box[k + 1] || z > box[k + 3]) continue;
    if (list[i].topY > top && pointInPolygon(x, z, list[i].footprint)) top = list[i].topY;
  }
  return top;
}
/** The least clearance (m) of the line from the eye to the landmark's top over the ground and the roofs on the way. */
function clearance(v, m) {
  const eye = ground(v.x, v.z) + 1.6, d = Math.hypot(m.x - v.x, m.z - v.z), n = Math.ceil(d / 3), skip = Math.min(m.half, 300);
  let worst = Infinity;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (d * (1 - t) < skip) break; // (the landmark's own ground)
    const x = v.x + (m.x - v.x) * t, z = v.z + (m.z - v.z) * t, y = eye + (m.top - eye) * t;
    worst = Math.min(worst, y - Math.max(ground(x, z), roofAt(x, z)));
  }
  return worst;
}

test('each viewer sees each of its landmarks: in sight, at least 60 m off, at least 3 degrees apart, by bearing', () => {
  for (const v of VIEWERS) {
    const marks = marksOf(v);
    assert.ok(marks.length >= 7, v.id + ': ' + marks.length + ' landmarks');
    let last = -1;
    const bearings = [];
    for (const m of marks) {
      const d = Math.hypot(m.x - v.x, m.z - v.z), b = bearing(v.x, v.z, m.x, m.z);
      assert.ok(d >= 60, v.id + ' ' + m.id + ' at ' + d.toFixed(0) + ' m');
      const c = clearance(v, m);
      assert.ok(c > 0.3, v.id + ' sees ' + m.id + ': clearance ' + c.toFixed(1) + ' m');
      assert.ok(b > last, v.id + ': ' + m.id + ' in bearing order');
      last = b;
      bearings.push(b);
    }
    for (let i = 0; i < bearings.length; i++) for (let j = i + 1; j < bearings.length; j++) {
      assert.ok(apart(bearings[i], bearings[j]) >= 3, v.id + ': ' + marks[i].id + ' and ' + marks[j].id + ' ' + apart(bearings[i], bearings[j]).toFixed(1) + ' deg apart');
    }
  }
});

const DRIVE = new Set(['residential', 'collector', 'arterial', 'alley', 'other', 'freeway', 'ramp']);
const segs = roads.edges.filter((e) => e.points?.length > 1 && DRIVE.has(e.kind)).flatMap((e) => e.points.slice(1).map((p, i) => [e.points[i], p, e]));
/** The nearest drivable street: { d (m from its centre line), at [x, z], edge }. */
function street(x, z) {
  let best = { d: Infinity, at: null, edge: null };
  for (const [[ax, az], [bx, bz], e] of segs) {
    if (Math.min(Math.abs(ax - x), Math.abs(bx - x)) > 400) continue;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best.d) best = { d, at: [ax + dx * t, az + dz * t], edge: e };
  }
  return best;
}
/** Walk the game's walker (src/sim/foot.ts) from the street toward the spot: the seconds it took, or null. */
function walk(tx, tz, from, seconds = 90) {
  let f = makeFoot(from[0], ground(from[0], from[1]), from[1], Math.atan2(tx - from[0], -(tz - from[1])));
  let stuck = 0, detour = 0, side = 1;
  for (let tick = 0; tick < seconds * 60; tick++) {
    if (Math.hypot(tx - f.x, tz - f.z) < 0.8) return tick / 60;
    let want = Math.atan2(tx - f.x, -(tz - f.z));
    if (detour > 0) { want += side * 1.1; detour--; }
    const diff = Math.atan2(Math.sin(want - f.heading), Math.cos(want - f.heading));
    const before = f;
    f = stepFoot(world, f, { throttle: Math.abs(diff) > 1.2 ? 0.2 : 1, steer: Math.max(-1, Math.min(1, diff * 3)), brake: 0, actions: 0 }, [], []);
    if (Math.hypot(f.x - before.x, f.z - before.z) < 0.01) { if (++stuck > 40) { stuck = 0; detour = 70; side = -side; } } else stuck = 0;
  }
  return null;
}

test('each viewer stands on open, dry ground off the road, and a walker gets there from the street', () => {
  for (const v of VIEWERS) {
    assert.equal(groundWater(world, v.x, v.z), false, v.id + ' is dry');
    assert.equal(circleBlocked(world, v.x, v.z, 0.8), false, v.id + ' is in the open');
    const s = street(v.x, v.z);
    // (Coit Tower's is the plaza's telescope at the parapet, on the far side of the parking loop's kerb)
    if (v.id !== 'coit') assert.ok(s.d > (s.edge?.widthM ?? 8) / 2 + 2.5, v.id + ' is ' + s.d.toFixed(1) + ' m from ' + s.edge?.name);
    const seconds = walk(v.x, v.z, s.at);
    assert.ok(seconds !== null && seconds < 75, v.id + ': walked there in ' + seconds + ' s');
    const slope = Math.hypot(ground(v.x + 1, v.z) - ground(v.x - 1, v.z), ground(v.x, v.z + 1) - ground(v.x, v.z - 1)) / 2;
    assert.ok(slope < 0.45, v.id + ': slope ' + slope.toFixed(2));
  }
  // Coit Tower's viewer is the coin telescope the plaza already draws, facing out the way it does
  const [, west] = telescopes(), coit = viewerById('coit');
  assert.ok(Math.hypot(west.x - coit.x, west.z - coit.z) < 0.05, 'the west telescope');
  assert.ok(apart(((west.look * DEG) + 360) % 360, coit.facing * DEG) < 0.2);
  assert.equal(coit.model, false);
  assert.ok(VIEWERS.filter((v) => v.id !== 'coit').every((v) => v.model));
  // viewers are far apart: one model, moved to the one in reach, draws them all
  for (const a of VIEWERS) for (const b of VIEWERS) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 400, a.id + ' ' + b.id);
});
