// node --test waterfront/public-art/public-art.spec-node.mjs
// Public art beside the waterfront drive (Ferry Building to Broadway): the catalogue's sources and
// status, the photo frame of the ribbon trace, every placement on the shipped SF world (beside the
// route, on drawn ground, clear of water, buildings, curbs and street props), the Pier 7
// calibration, model sizes against the published dimensions, budgets, level of detail, weather,
// cab contacts, determinism and dispose.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import canopy from '../landscape/canopy.json' with { type: 'json' };
import { prepareWorld, prepareStreetDetail } from '../world.mjs';
import { meshGroundHeight, groundWater, nearbyBuildings, pointInPolygon } from '../../src/sim/world.ts';
import { propsFromStreetDetail, propIndex, propsNear } from '../../src/sim/props.ts';
import { toLatLon, toLocal } from '../../src/geo/project.ts';
import { makeCurbs } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { INSTALLATIONS, EXCLUDED, IDS, STRETCH, VERIFIED, anchorOf, pinDistance, byId } from './catalog.mjs';
import { RIBBON_LINE, RIBBON_PHOTO, RIBBON_STATIONS } from './ribbon-trace.mjs';
import { ribbonArrays, lineDistance, lineLength, lodLevel, solidCircles, stations, toWorld, hash01, STRIP_LIFT, GLASS_LIFT } from './geometry.mjs';
import { coraleeGeometries, frameGeometries, triangles } from './models.js';
import { createPublicArt, BUDGET, GLOW } from './index.js';

const tiles = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, tiles));
const json = (f) => JSON.parse(read(f));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const detail = prepareStreetDetail({ markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') });
const streetTrees = json('street-trees.json');
world.props = propsFromStreetDetail({ furniture: detail.furniture, trees: { ...streetTrees, trees: [...streetTrees.trees, ...canopy] }, signs: detail.signs });
propIndex(world);
const curbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
const ground = (x, z) => meshGroundHeight(world, x, z);
const landmarks = JSON.parse(fs.readFileSync(new URL('../../content/landmarks.json', import.meta.url))).landmarks;
const inBuilding = (x, z) => nearbyBuildings(world, x, z, 2).some((b) => pointInPolygon(x, z, b.footprint));
/** Metres right of the route's travel direction (the bay side on The Embarcadero). */
const rightOf = (x, z) => { const n = route.nearest(x, z), a = route.at(n.s); return { s: n.s, off: (x - a.x) * Math.cos(a.heading) + (z - a.z) * Math.sin(a.heading) }; };
const sculptures = INSTALLATIONS.filter((i) => i.kind !== 'line');
const KIND = { coralee: 'coralee', 'got-framed': 'frame' };

test('the catalogue names each work once with its artists, status, sources and placement method', () => {
  assert.match(VERIFIED, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual(IDS, ['promenade-ribbon', 'coralee', 'got-framed']);
  assert.equal(new Set(IDS).size, IDS.length);
  for (const item of INSTALLATIONS) {
    assert.ok(item.title && item.artists.length && item.form && item.location, item.id);
    assert.ok(['permanent', 'temporary'].includes(item.status), item.id);
    assert.ok(item.onView.length > 20, item.id);
    assert.ok(item.sources.length >= 2, item.id);
    for (const s of item.sources) assert.match(s.url, /^https:\/\//, `${item.id} ${s.url}`);
    assert.ok(item.placement.method && item.placement.accuracyM > 0, item.id);
    for (const key of item.estimated) assert.ok(key in item.dims, `${item.id} estimates ${key}`);
    if (item.status === 'temporary') assert.ok(item.pins?.length >= 1, `${item.id} has an organizer pin`);
  }
  // The Port lists the ribbon as permanent; the two sculptures are Big Art Loop loans.
  assert.equal(byId('promenade-ribbon').status, 'permanent');
  assert.equal(byId('coralee').status, 'temporary');
  assert.equal(byId('got-framed').status, 'temporary');
  assert.equal(byId('nope'), null);
  // Checked and not placed, each with a reason; the shipped landmark is among them.
  assert.ok(EXCLUDED.length >= 5 && EXCLUDED.every((e) => e.reason.length > 8));
  assert.ok(EXCLUDED.some((e) => /landmark/.test(e.reason) && e.title === 'R-Evolution'));
});

test('the ribbon photo box is the project frame projected to Web Mercator', () => {
  const R = 6378137, rad = Math.PI / 180;
  const merc = (x, z) => { const { lat, lon } = toLatLon(x, z); return [R * lon * rad, R * Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2))]; };
  const [x0, z0, x1, z1] = RIBBON_PHOTO.bounds, got = [...merc(x0, z1), ...merc(x1, z0)];
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(got[i] - RIBBON_PHOTO.mercator[i]) < 0.01, `mercator ${i}`);
  assert.ok(Math.abs((x1 - x0) / RIBBON_PHOTO.pixels[0] - 0.5) < 1e-9 && Math.abs((z1 - z0) / RIBBON_PHOTO.pixels[1] - 0.5) < 1e-9);
  assert.match(RIBBON_PHOTO.sha256, /^[0-9a-f]{64}$/);
  for (const [x, z] of RIBBON_LINE) assert.ok(x > x0 && x < x1 && z > z0 && z < z1, `${x},${z} inside the photo`);
});

test('each sculpture stands on the bay side beside the drive, between the Ferry Building and Broadway', () => {
  for (const item of sculptures) {
    const a = anchorOf(item), { s, off } = rightOf(a.x, a.z);
    assert.ok(s >= STRETCH.routeMetres[0] && s <= STRETCH.routeMetres[1], `${item.id} at route metre ${s.toFixed(1)}`);
    // Past the carriageway (7.35 m) and the raised curb strip (2.35 m), and in plain view.
    assert.ok(off > 12 && off < 35, `${item.id} ${off.toFixed(1)} m right of the route`);
  }
});

test('each sculpture stands on level drawn ground, clear of water, buildings, curbs and street props', () => {
  for (const item of sculptures) {
    const a = anchorOf(item), circles = solidCircles(KIND[item.id], a);
    assert.ok(circles.length >= 2, item.id);
    const heights = [];
    for (const c of [...circles, { ...a, r: 0.3 }]) {
      for (let k = 0; k < 8; k++) {
        const x = c.x + Math.cos((k * Math.PI) / 4) * c.r, z = c.z + Math.sin((k * Math.PI) / 4) * c.r;
        assert.equal(groundWater(world, x, z), false, `${item.id} over water at ${x.toFixed(1)},${z.toFixed(1)}`);
        assert.equal(inBuilding(x, z), false, `${item.id} inside a building at ${x.toFixed(1)},${z.toFixed(1)}`);
        assert.equal(curbs.contact(x, z), 0, `${item.id} on the route curb`);
        heights.push(ground(x, z));
      }
      assert.deepEqual(propsNear(world, c.x, c.z, c.r + 0.8), [], `${item.id} meets a street prop`);
    }
    assert.ok(Math.max(...heights) - Math.min(...heights) < 0.3, `${item.id} ground varies ${(Math.max(...heights) - Math.min(...heights)).toFixed(2)} m`);
  }
});

test('placements agree with the organizer pins', () => {
  for (const item of sculptures) {
    const d = item.pins.map((p) => pinDistance(item, p));
    assert.ok(Math.min(...d) <= item.placement.accuracyM, `${item.id} nearest pin ${Math.min(...d).toFixed(2)} m`);
    assert.ok(Math.max(...d) <= 8, `${item.id} farthest pin ${Math.max(...d).toFixed(2)} m`);
  }
  // Coralee uses its pin as published.
  assert.ok(pinDistance(byId('coralee'), byId('coralee').pins[0]) < 1e-6);
});

test('Got Framed stands on the Pier 7 centreline, 5 m landward of the pier, facing along it', () => {
  const pier = nearbyBuildings(world, -264.7, -366.4, 2).find((b) => b.id === '201006.0000855');
  assert.ok(pier, 'the DataSF Pier 7 footprint');
  assert.equal(pier.topY, 3.06, 'the footprint supports the timber deck at promenade height');
  const stem = pier.footprint.filter(([x, z]) => route.nearest(x, z).dist > 45);
  const mx = stem.reduce((s, p) => s + p[0], 0) / stem.length, mz = stem.reduce((s, p) => s + p[1], 0) / stem.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const [x, z] of stem) { sxx += (x - mx) ** 2; szz += (z - mz) ** 2; sxz += (x - mx) * (z - mz); }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  let ux = Math.cos(ang), uz = Math.sin(ang);
  if (ux < 0) { ux = -ux; uz = -uz; }
  let tEnd = null;
  for (let t = -200; t < 0 && tEnd === null; t += 0.01) if (pointInPolygon(mx + ux * t, mz + uz * t, pier.footprint)) tEnd = t;
  const a = anchorOf(byId('got-framed')), along = (a.x - mx) * ux + (a.z - mz) * uz, across = (a.x - mx) * -uz + (a.z - mz) * ux;
  assert.ok(Math.abs(across) < 0.2, `across the axis ${across.toFixed(2)} m`);
  assert.ok(Math.abs(tEnd - along - 5) < 0.1, `landward of the pier end ${(tEnd - along).toFixed(2)} m`);
  const axisDeg = (Math.atan2(ux, -uz) * 180) / Math.PI, facing = byId('got-framed').placement.headingDeg;
  const diff = Math.abs((((facing - axisDeg) % 180) + 180) % 180);
  assert.ok(Math.min(diff, 180 - diff) < 0.5, `facing ${facing} vs pier axis ${axisDeg.toFixed(2)}`);
});

test('the ribbon runs down the bay-side promenade the whole stretch, off water, buildings and curbs', () => {
  const L = lineLength(RIBBON_LINE);
  assert.ok(L > 640 && L < 655, `length ${L.toFixed(1)} m`);
  const first = rightOf(...RIBBON_LINE[0]), last = rightOf(...RIBBON_LINE.at(-1));
  assert.ok(first.s >= STRETCH.routeMetres[0] && last.s <= STRETCH.routeMetres[1], `${first.s.toFixed(0)}..${last.s.toFixed(0)}`);
  const half = byId('promenade-ribbon').dims.widthM / 2;
  let prevS = -Infinity;
  for (const st of stations(RIBBON_LINE, 2)) {
    const { s, off } = rightOf(st.x, st.z);
    assert.ok(s > prevS - 0.5, 'runs north without doubling back');
    prevS = s;
    assert.ok(off > 12.2 && off < 16.6, `${off.toFixed(2)} m out at route metre ${s.toFixed(0)}`);
    for (const u of [-half, half]) {
      const x = st.x + st.nx * u, z = st.z + st.nz * u;
      assert.equal(groundWater(world, x, z), false, `water at ${s.toFixed(0)}`);
      assert.equal(inBuilding(x, z), false, `building at ${s.toFixed(0)}`);
      assert.equal(curbs.contact(x, z), 0, `curb at ${s.toFixed(0)}`);
    }
  }
  // The informative stations describe the same line.
  for (const [s, o] of RIBBON_STATIONS) {
    const p = route.at(s, o);
    assert.ok(lineDistance(RIBBON_LINE, p.x, p.z) < 0.35, `station ${s}`);
  }
});

test('the ribbon strip is 5 ft wide with an 8 in glass centre, draped just above the drawn ground', () => {
  const dims = byId('promenade-ribbon').dims, a = ribbonArrays(RIBBON_LINE, ground, { width: dims.widthM, glass: dims.glassM });
  const P = a.strip.positions, G = a.glass.positions;
  for (let k = 0; k < a.stations; k += 7) {
    const v = (i) => [P[(k * 6 + i) * 3], P[(k * 6 + i) * 3 + 1], P[(k * 6 + i) * 3 + 2]];
    const L = v(1), R = v(4);
    assert.ok(Math.abs(Math.hypot(R[0] - L[0], R[2] - L[2]) - 1.524) < 0.005, 'strip width');
    for (const p of [L, v(2), v(3), R]) assert.ok(Math.abs(p[1] - ground(p[0], p[2]) - STRIP_LIFT) < 1e-4, 'strip lift');
    assert.ok(v(0)[1] < L[1] - STRIP_LIFT, 'skirt reaches below the ground');
    const gl = [G[k * 6], G[k * 6 + 1], G[k * 6 + 2]], gr = [G[k * 6 + 3], G[k * 6 + 4], G[k * 6 + 5]];
    assert.ok(Math.abs(Math.hypot(gr[0] - gl[0], gr[2] - gl[2]) - 0.2032) < 0.002, 'glass width');
    assert.ok(Math.abs(gl[1] - ground(gl[0], gl[2]) - GLASS_LIFT) < 1e-4, 'glass lift');
  }
  // Top faces point up (counter-clockwise from above).
  const I = a.strip.indices, f = (j) => [P[I[j] * 3], P[I[j] * 3 + 1], P[I[j] * 3 + 2]];
  const [p0, p1, p2] = [f(6), f(7), f(8)], e1 = p1.map((v, i) => v - p0[i]), e2 = p2.map((v, i) => v - p0[i]);
  assert.ok(e1[2] * e2[0] - e1[0] * e2[2] > 0, 'strip top faces up');
});

test('the models match the published and photo-estimated sizes', () => {
  const box = (g) => { g.computeBoundingBox(); return g.boundingBox; };
  const c = byId('coralee').dims;
  for (const detail of [1, 0]) {
    const g = coraleeGeometries(detail), b = new T.Box3();
    for (const part of Object.values(g)) b.union(box(part));
    assert.ok(Math.abs(b.max.x - b.min.x - c.lengthM) < 0.15, `Coralee length ${(b.max.x - b.min.x).toFixed(2)}`);
    assert.ok(Math.abs(b.max.y - c.heightM) < 0.15, `Coralee height ${b.max.y.toFixed(2)}`);
    assert.ok(b.min.y > -0.1, 'Coralee sits on its plate');
    for (const part of Object.values(g)) part.dispose();
  }
  const f = byId('got-framed').dims;
  for (const detail of [1, 0]) {
    const g = frameGeometries(f, detail), b = box(g.gold);
    assert.ok(Math.abs(b.max.y - f.heightM) < 0.02 && Math.abs(b.max.x - b.min.x - f.widthM) < 0.02, 'frame outer size');
    assert.ok(b.max.z - b.min.z >= f.depthM - 1e-6, 'frame depth');
    assert.equal(g.dims.ow, f.openingWidthM);
    assert.equal(g.dims.oh, f.openingHeightM);
    g.gold.dispose(); g.glow.dispose();
  }
  // The posts leave the opening clear for a cab (1.8 m wide, under 1.6 m tall).
  const a = { x: 0, z: 0, heading: 0 }, posts = solidCircles('frame', a);
  const gap = Math.abs(posts[1].x - posts[0].x) - posts[0].r - posts[1].r;
  assert.ok(gap >= 2.4 && gap <= f.openingWidthM, `free width ${gap.toFixed(2)}`);
  assert.ok((f.heightM - f.openingHeightM) / 2 + f.openingHeightM > 2.2);
});

test('the scene stays inside its triangle and draw budgets with no textures or lights', () => {
  const scene = new T.Scene(), art = createPublicArt(scene, { world });
  const info = art.info();
  assert.ok(info.triangles.near <= BUDGET.trianglesNear, `near ${info.triangles.near}`);
  assert.ok(info.triangles.far * 2 < info.triangles.near, `far ${info.triangles.far}`);
  let meshes = 0;
  art.group.traverse((o) => {
    assert.ok(!o.isLight, 'no lights');
    if (!o.isMesh) return;
    meshes++;
    for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap', 'envMap']) assert.equal(o.material[key] ?? null, null, `${o.name} ${key}`);
  });
  assert.equal(meshes, 2 + 3 + 4, 'ribbon 2, Coralee near 2 + far 1, frame near 2 + far 2');
  // Standing between the two sculptures, everything is drawn at most BUDGET.draws times.
  art.update(route.at(500));
  assert.ok(art.info().draws <= BUDGET.draws, `draws ${art.info().draws}`);
  art.dispose();
});

test('level of detail switches with hysteresis and culls far from the stretch', () => {
  const r = BUDGET.high;
  assert.equal(lodLevel(50, 'off', r), 'near');
  assert.equal(lodLevel(r.near + 5, 'near', r), 'near');
  assert.equal(lodLevel(r.nearLeave + 1, 'near', r), 'far');
  assert.equal(lodLevel(r.near + 1, 'far', r), 'far');
  assert.equal(lodLevel(r.far + 10, 'far', r), 'far');
  assert.equal(lodLevel(r.farLeave + 1, 'far', r), 'off');
  assert.equal(lodLevel(r.far + 10, 'off', r), 'off');
  const scene = new T.Scene(), art = createPublicArt(scene, { world });
  const lods = () => Object.fromEntries(art.info().installations.map((i) => [i.id, i.lod]));
  art.update(route.at(24));
  assert.deepEqual(lods(), { 'promenade-ribbon': 'near', coralee: 'far', 'got-framed': 'far' });
  const c = anchorOf(byId('coralee'));
  art.update({ x: c.x - 20, z: c.z });
  assert.equal(lods().coralee, 'near');
  art.update(route.at(3000));
  assert.deepEqual(lods(), { 'promenade-ribbon': 'off', coralee: 'off', 'got-framed': 'off' });
  assert.equal(art.info().draws, 0);
  const low = createPublicArt(new T.Scene(), { world, quality: 'low' });
  low.update({ x: c.x - 90, z: c.z });
  assert.equal(Object.fromEntries(low.info().installations.map((i) => [i.id, i.lod])).coralee, 'far');
  art.dispose(); low.dispose();
});

test('the frame is lit at dusk and in fog, dark by day; the ribbon glass stays unlit unless asked', () => {
  const find = (art, name) => { let m = null; art.group.traverse((o) => { if (o.material?.name === name) m = o.material; }); return m; };
  const art = createPublicArt(new T.Scene(), { world });
  for (const [w, v] of Object.entries(GLOW)) {
    art.setWeather(w);
    assert.equal(find(art, 'public-art-frame-light').emissiveIntensity, v);
    assert.equal(find(art, 'public-art-ribbon-glass').emissiveIntensity, 0);
  }
  assert.equal(GLOW.clear, 0);
  assert.ok(GLOW.dusk > 0 && GLOW.fog > 0);
  const lit = createPublicArt(new T.Scene(), { world, ribbonLight: true });
  lit.setWeather('dusk');
  assert.ok(find(lit, 'public-art-ribbon-glass').emissiveIntensity > 0);
  lit.setWeather('clear');
  assert.equal(find(lit, 'public-art-ribbon-glass').emissiveIntensity, 0);
  art.dispose(); lit.dispose();
});

test('nearby() gives the cab solid circles near a sculpture and nothing elsewhere', () => {
  const art = createPublicArt(new T.Scene(), { world });
  const f = anchorOf(byId('got-framed'));
  const posts = art.nearby({ x: f.x, z: f.z });
  assert.equal(posts.length, 2);
  for (const p of posts) assert.ok(p.person === false && p.r > 0 && p.art === 'got-framed');
  // A cab-sized circle (r 1.0) through the middle of the frame touches neither post.
  for (const p of posts) assert.ok(Math.hypot(p.x - f.x, p.z - f.z) > p.r + 1.0);
  assert.equal(art.nearby(route.at(24)).length, 0);
  assert.equal(art.nearby(anchorOf(byId('coralee'))).length, 5);
  assert.equal(art.obstacles().length, 7);
  // The cab's own lane never meets them.
  for (let s = STRETCH.routeMetres[0]; s <= STRETCH.routeMetres[1]; s += 2) assert.equal(art.nearby(route.at(s, route.lane(s)), 3).length, 0);
  art.dispose();
});

test('anchors and views put each sculpture at its catalogue position on the drawn ground', () => {
  const art = createPublicArt(new T.Scene(), { world });
  for (const a of art.anchors()) {
    const c = anchorOf(byId(a.id));
    assert.ok(Math.hypot(a.x - c.x, a.z - c.z) < 1e-9);
    assert.ok(Math.abs(a.y - ground(a.x, a.z)) < 0.1, `${a.id} base ${a.y.toFixed(2)}`);
    const v = art.views().find((w) => w.id === a.id), front = toWorld(c, 0, -1);
    // The view looks at the front of the work.
    assert.ok((v.eye[0] - c.x) * (front.x - c.x) + (v.eye[2] - c.z) * (front.z - c.z) > 0);
  }
  assert.throws(() => createPublicArt(new T.Scene(), { world, include: ['mystery'] }), TypeError);
  assert.throws(() => createPublicArt(new T.Scene(), {}), TypeError);
  const one = createPublicArt(new T.Scene(), { world, include: ['got-framed'] });
  assert.deepEqual(one.info().installations.map((i) => i.id), ['got-framed']);
  one.dispose(); art.dispose();
});

test('no placed work repeats a shipped landmark', () => {
  for (const item of sculptures) {
    const a = anchorOf(item);
    assert.ok(!landmarks.some((l) => l.id === item.id), item.id);
    for (const l of landmarks) {
      const p = toLocal(l.lat, l.lon);
      assert.ok(Math.hypot(p.x - a.x, p.z - a.z) > 60, `${item.id} is ${Math.hypot(p.x - a.x, p.z - a.z).toFixed(0)} m from ${l.id}`);
    }
  }
});

test('the module is deterministic and offline: no clock, randomness, network or loaders', () => {
  const dir = new URL('./', import.meta.url);
  for (const f of ['index.js', 'models.js', 'geometry.mjs', 'catalog.mjs', 'ribbon-trace.mjs']) {
    // Code only: comments may name what the module does not use.
    const src = fs.readFileSync(new URL(f, dir), 'utf8').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    for (const bad of [/Math\.random/, /Date\.now|new Date/, /performance\.now/, /\bfetch\(/, /XMLHttpRequest/, /Loader\b/, /document\./, /window\./]) {
      assert.ok(!bad.test(src), `${f} uses ${bad}`);
    }
  }
  const a = createPublicArt(new T.Scene(), { world }), b = createPublicArt(new T.Scene(), { world });
  const digest = (art) => { let h = 0; art.group.traverse((o) => { if (o.isMesh) for (const v of o.geometry.attributes.position.array) h = (h * 31 + Math.round(v * 1000)) | 0; }); return h; };
  assert.equal(digest(a), digest(b));
  assert.ok(hash01(3, 4, 5) >= 0 && hash01(3, 4, 5) < 1 && hash01(3, 4, 5) === hash01(3, 4, 5));
  a.dispose(); b.dispose();
});

test('dispose() removes the group and frees every geometry and material', () => {
  const scene = new T.Scene(), art = createPublicArt(scene, { world });
  let geometries = 0, materials = 0;
  const seen = new Set();
  art.group.traverse((o) => {
    if (!o.isMesh) return;
    if (!seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.addEventListener('dispose', () => geometries++); }
    if (!seen.has(o.material)) { seen.add(o.material); o.material.addEventListener('dispose', () => materials++); }
  });
  const expected = [...seen].filter((x) => x.isBufferGeometry).length, expectedM = [...seen].filter((x) => x.isMaterial).length;
  art.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(geometries, expected);
  assert.equal(materials, expectedM);
  art.dispose();
});
