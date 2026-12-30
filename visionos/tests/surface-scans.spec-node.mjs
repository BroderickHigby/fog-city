// The road the app draws carries the web game's asphalt scan as the game's shader lays it: the
// pictures capture-surface-scans.mjs made are the game's scans read by its shader's numbers, and the
// exported city lays them on the road colours the game lays them on, at the game's metres. The pale
// ground takes the game's paving the same way, and the sidewalks the game's poured concrete.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { surfaceScansStale, readSurfaceScans, scanPictures, pavingPictures, groundShares, surfaceScanSpecs, asphaltWeight, sidewalkSampler, SIDEWALKS, COLOUR_SCALE } from '../tools/capture-surface-scans.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');

test("the road's scan pictures are what the game's scans and shader make now", () => {
  assert.equal(surfaceScansStale(), null, 'run node visionos/tools/capture-surface-scans.mjs');
  const { record } = readSurfaceScans();
  const spec = surfaceScanSpecs().asphalt;
  assert.deepEqual([record.scans.asphalt.sizeM, record.scans.asphalt.mean, record.scans.asphalt.strength], [spec.sizeM, spec.mean, spec.strength]);
  assert.equal(record.scans.asphalt.sizeM, 3, "the game's asphalt repeats every 3 m");
  // (the clamp at 2 is reached: the factor's top, 1 + .85, is held in the picture over COLOUR_SCALE)
  assert.equal(record.scans.asphalt.stats.maxFactor, 1.85);
  assert.ok(record.scans.asphalt.stats.meanFactor > 0.8 && record.scans.asphalt.stats.meanFactor < 1.05);
});

test("the pictures hold the shader's numbers: the albedo over its mean, the slope at its strength, the occlusion, roughness and metal held", () => {
  const spec = { sizeM: 3, mean: [0.1, 0.2, 0.4], strength: 0.55 };
  // four texels: the albedo at the mean, white, black and mid grey; the normals flat, tipped to +x, tipped to +y, down
  const albedo = Uint8Array.from([
    0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255,
  ]);
  const toByte = (lin) => Math.round(255 * (lin <= 0.0031308 ? lin * 12.92 : 1.055 * lin ** (1 / 2.4) - 0.055));
  const fromByte = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  // (texel 0: a colour whose linear value is the mean in each channel, as near as a byte comes)
  const atMean = spec.mean.map((m) => toByte(m));
  albedo.set(atMean, 0);
  const normal = Uint8Array.from([128, 128, 255, 255, 255, 128, 128, 255, 128, 255, 128, 255, 128, 128, 0, 255]);
  const orm = Uint8Array.from([255, 128, 0, 255, 0, 0, 255, 255, 255, 255, 13, 255, 102, 200, 6, 255]);
  const got = scanPictures({ albedo, normal, orm, width: 4, height: 1 }, spec);
  const factor = (b, k) => 1 + (Math.min(2, Math.max(0.25, fromByte(b) / spec.mean[k])) - 1) * 0.85;
  for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++)
    assert.equal(got.colour[i * 3 + k], toByte(factor(albedo[i * 4 + k], k) / COLOUR_SCALE), `colour ${i}.${k}`);
  // at the mean the factor is 1 (half, in the picture); white is held at 2 (1.85); black at .25 (.3625)
  assert.deepEqual([...got.colour.slice(0, 3)].map((b) => Math.abs(fromByte(b) * COLOUR_SCALE - 1) < 0.03), [true, true, true]);
  assert.deepEqual([...got.colour.slice(3, 6)], [toByte(0.925), toByte(0.925), toByte(0.925)]);
  assert.deepEqual([...got.colour.slice(6, 9)], [toByte(0.18125), toByte(0.18125), toByte(0.18125)]);
  // the normals: flat stays up; a full tip to +x is .55 of a slope over a height held at .2; +y in
  // the game's frame (world +z) is -y in the app's (its v runs to -z); one pointing down is held up
  const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
  const enc = (v) => v.map((c) => Math.round(255 * (c + 1) / 2));
  const s = (b) => (b / 255) * 2 - 1;
  assert.deepEqual([...got.normal.slice(0, 3)], enc(unit([s(128) * 0.55, -s(128) * 0.55, 1])));
  assert.deepEqual([...got.normal.slice(3, 6)], enc(unit([0.55, -s(128) * 0.55, 0.2])));
  assert.deepEqual([...got.normal.slice(6, 9)], enc(unit([s(128) * 0.55, -0.55, 0.2])));
  assert.deepEqual([...got.normal.slice(9, 12)], enc(unit([s(128) * 0.55, -s(128) * 0.55, 0.2])));
  assert.ok(got.normal[7] < 128, 'the game\'s +y turned to the app\'s -y');
  // occlusion mix(1, r, .4), roughness clamp(g, .54, .98), metal min(b, .05)
  const byte = (v) => Math.round(v * 255);
  assert.deepEqual([...got.orm.slice(0, 3)], [255, byte(0.54), 0]);
  assert.deepEqual([...got.orm.slice(3, 6)], [byte(0.6), byte(0.54), byte(0.05)]);
  assert.deepEqual([...got.orm.slice(6, 9)], [255, byte(0.98), 13]);
  assert.deepEqual([...got.orm.slice(9, 12)], [byte(1 - 0.4 * (1 - 102 / 255)), byte(200 / 255), 6]);
});

const cityFile = new URL('city.fcm', SCENE_DIR('embarcadero'));
const sceneFile = new URL('scene.json', SCENE_DIR('embarcadero'));

test('the city lays the scan on the road colours the game lays it on, in the game\'s metres, with tangents along +x', (t) => {
  if (!existsSync(cityFile) || !existsSync(sceneFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes);
  const { record, files } = readSurfaceScans();
  const sizeM = record.scans.asphalt.sizeM;
  // (with the ribbons' far-darkened ones, road-air.mjs)
  const roads = city.header.materials.map((m, i) => ({ m, i })).filter(({ m }) => /^road-\d+(-air)?$/.test(m.name));
  assert.ok(roads.length >= 5);
  const scanned = new Set();
  for (const { m, i } of roads) {
    if (m.scan === 'asphalt') {
      // the road's own colour is the tint, doubled for the picture's half; the game lays all of the scan on it
      const colour = m.base.slice(0, 3).map((v) => v / COLOUR_SCALE);
      assert.ok(asphaltWeight(colour) >= 0.999, `${m.name}: the game lays the scan in full`);
      assert.equal(sha(city.image(m.baseTex)), sha(files.get('asphalt/colour')), `${m.name} colour picture`);
      assert.equal(sha(city.image(m.normalTex)), sha(files.get('asphalt/normal')), `${m.name} normal picture`);
      assert.equal(sha(city.image(m.mrTex)), sha(files.get('asphalt/orm')), `${m.name} roughness and metal picture`);
      assert.equal(m.occlusionTex, m.mrTex, `${m.name}: the occlusion is the same picture's red`);
      assert.deepEqual([m.roughness, m.metallic], [1, 1], `${m.name}: the pictures' own roughness and metal`);
      scanned.add(i);
    } else {
      assert.ok(asphaltWeight(m.base.slice(0, 3)) <= 0.001, `${m.name}: a colour the game lays the scan on has it`);
      assert.equal(m.normalTex ?? null, null);
    }
  }
  assert.ok(scanned.size >= 5, 'most road colours carry the scan');
  assert.deepEqual([...scanned].map((i) => city.header.materials[i].name).sort(), [...scene.city.asphalt.roads].sort());
  let vertices = 0, level = 0, off = 0;
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (!scanned.has(p.material)) continue;
    const { positions: P, normals: N, uvs: U, tangents: T } = city.part(p);
    assert.ok(U && T, `${node.name}: uvs and tangents`);
    for (let v = 0; v < P.length / 3; v++) {
      vertices++;
      assert.ok(Math.abs(U[v * 2] - P[v * 3] / sizeM) < 1e-4 * Math.max(1, Math.abs(P[v * 3] / sizeM)), `${node.name}: u is x over ${sizeM} m`);
      assert.ok(Math.abs(U[v * 2 + 1] + P[v * 3 + 2] / sizeM) < 1e-4 * Math.max(1, Math.abs(P[v * 3 + 2] / sizeM)), `${node.name}: v is -z over ${sizeM} m`);
      const t3 = [T[v * 3], T[v * 3 + 1], T[v * 3 + 2]], n3 = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
      assert.ok(Math.abs(Math.hypot(...t3) - 1) < 1e-3, 'a unit tangent');
      assert.ok(Math.abs(t3[0] * n3[0] + t3[1] * n3[1] + t3[2] * n3[2]) < 1e-3, 'across the normal');
      // (on level road the tangent is +x, the game's red; a few slivers of millimetres, where the
      // uvs' rounding is the size of the triangle, lean a little)
      if (n3[1] > 0.99) { level++; if (t3[0] <= 0.98) off++; assert.ok(t3[0] > 0.85, `${node.name}: on level road the tangent is +x`); }
    }
  }
  assert.ok(vertices > 10000 && level > vertices * 0.5, `${vertices} vertices, ${level} level`);
  assert.ok(off <= level * 1e-4, `${off} of ${level} level vertices lean off +x`);
});

test("the paving holds the game's running bond: joints between its slabs, each slab its own tone and patch, seamless where it repeats", () => {
  const { record } = readSurfaceScans();
  const concrete = record.scans.concrete;
  assert.deepEqual([concrete.window.slabM, concrete.window.slabs], [[1.5, 2.0], [4, 4]]);
  assert.equal(concrete.sizeM, 1.8);
  for (const level of Object.values(concrete.stats)) assert.ok(level.maxFactor < COLOUR_SCALE, 'the paving factor fits the picture');
  // the ground colours' shares: the slice's pavements and verges are near the two levels
  const paved = groundShares([0.244, 0.2294, 0.1985]), verge = groundShares([0.2898, 0.2977, 0.231]);
  assert.ok(Math.abs(paved.paved - 0.958) < 0.002 && paved.weight === 1, JSON.stringify(paved));
  assert.ok(Math.abs(verge.paved - 0.686) < 0.002 && verge.weight === 1, JSON.stringify(verge));
  assert.deepEqual(groundShares([0.1137, 0.1961, 0.2431]).weight, 0, 'the water takes none');
  // a plain scan (the mean everywhere, level, even) through a small window: what is left is the paving itself
  const n = 16, plain = (rgb) => { const a = new Uint8Array(n * n * 4); for (let i = 0; i < n * n; i++) a.set([...rgb, 255], i * 4); return a; };
  const spec = { sizeM: 1.8, mean: [0.21601, 0.17802, 0.13617], strength: 0.65 };
  const mean = spec.mean.map((m) => Math.round(255 * (1.055 * m ** (1 / 2.4) - 0.055)));
  const window = { slabM: [1.5, 2.0], slabs: [4, 4], width: 384, height: 512, samples: 2 };
  const got = pavingPictures({ albedo: plain(mean), normal: plain([128, 128, 255]), orm: plain([255, 128, 0]), width: n, height: n }, spec, { paved: 1, weight: 1 }, window);
  const fromByte = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const at = (x, z, k = 1) => fromByte(got.colour[(Math.floor(z / 8 * 512) * 384 + Math.floor(x / 6 * 384)) * 3 + k]) * COLOUR_SCALE;
  const nAt = (x, z) => got.normal.slice((Math.floor(z / 8 * 512) * 384 + Math.floor(x / 6 * 384)) * 3, (Math.floor(z / 8 * 512) * 384 + Math.floor(x / 6 * 384)) * 3 + 3);
  // (along a line, so the fine grain evens out: a joint's pixel holds about half of the joint, 12 % darker)
  const line = (f) => { let t = 0; for (let i = 0; i < 40; i++) t += f(i / 40); return t / 40; };
  // the joint between two rows (z = 2 m) is darker than the slabs either side of it
  const rowJoint = line((t) => at(0.1 + t * 1.3, 2.0)), rowSides = line((t) => (at(0.1 + t * 1.3, 1.95) + at(0.1 + t * 1.3, 2.05)) / 2);
  assert.ok(rowJoint < rowSides - 0.03, `row joint ${rowJoint.toFixed(3)} vs ${rowSides.toFixed(3)}`);
  // across an even row's slabs at x = 1.5 m
  const evenJoint = line((t) => at(1.5, 0.2 + t * 1.6)), evenSides = line((t) => (at(1.45, 0.2 + t * 1.6) + at(1.55, 0.2 + t * 1.6)) / 2);
  assert.ok(evenJoint < evenSides - 0.03, `even row joint ${evenJoint.toFixed(3)} vs ${evenSides.toFixed(3)}`);
  // an odd row is laid half a slab on: its joint is at x = 0.75 m, and x = 1.5 m is inside a slab
  const oddJoint = line((t) => at(0.75, 2.2 + t * 1.6)), oddSides = line((t) => (at(0.7, 2.2 + t * 1.6) + at(0.8, 2.2 + t * 1.6)) / 2);
  assert.ok(oddJoint < oddSides - 0.03, `odd row joint ${oddJoint.toFixed(3)} vs ${oddSides.toFixed(3)}`);
  const oddInside = line((t) => at(1.5, 2.2 + t * 1.6)), oddInsideSides = line((t) => (at(1.45, 2.2 + t * 1.6) + at(1.55, 2.2 + t * 1.6)) / 2);
  assert.ok(Math.abs(oddInside - oddInsideSides) < 0.015, `no joint at 1.5 m on an odd row: ${oddInside.toFixed(3)} vs ${oddInsideSides.toFixed(3)}`);
  // inside a slab, its own tone (the game's hash of its id) and a fine grain of a few per cent
  const inside = (x, z) => { let t = 0; for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) t += at(x - 0.3 + i * 0.075, z - 0.3 + j * 0.075); return t / 81; };
  const tones = [[0.75, 1], [2.25, 1], [3.75, 1], [5.25, 1]].map(([x, z]) => inside(x, z));
  assert.ok(Math.max(...tones) - Math.min(...tones) > 0.01, `slabs differ in tone: ${tones.map((t) => t.toFixed(3))}`);
  assert.ok(tones.every((t) => t > 0.93 && t < 1.06), 'each within the tone of a slab');
  // the slab across the window's edge on an odd row is one slab: the same tone on both sides
  assert.ok(Math.abs(inside(0.35, 3) - inside(5.65, 3)) < 0.012, `the edge slab: ${inside(0.35, 3)} and ${inside(5.65, 3)}`);
  // a joint's groove leans the normal (its sides face away from it); the middle of a slab is level
  const z0 = nAt(0.4, 1.99), z1 = nAt(0.4, 2.01), mid = nAt(0.75, 1);
  assert.ok(Math.abs(mid[0] - 128) <= 6 && Math.abs(mid[1] - 128) <= 6 && mid[2] > 245, `level mid-slab ${[...mid]}`);
  assert.ok(Math.abs(z0[1] - z1[1]) > 20, `the row joint's two sides lean apart: ${[...z0]} / ${[...z1]}`);
  // the occlusion, roughness and metal are the scan's (an even 255, 128, 0: 1, held to .54, 0)
  assert.deepEqual([...got.orm.slice(0, 3)], [255, Math.round(0.54 * 255), 0]);
});

test("the city lays the paving on every pale ground colour the game paves, at the window's metres, the water left plain", (t) => {
  if (!existsSync(cityFile) || !existsSync(sceneFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes);
  const { record, files } = readSurfaceScans();
  const [spanX, spanZ] = scene.city.paving.windowM;
  assert.deepEqual([spanX, spanZ], [6, 8]);
  const grounds = city.header.materials.map((m, i) => ({ m, i })).filter(({ m }) => /^ground-\d+$/.test(m.name));
  const scanned = new Set();
  for (const { m, i } of grounds) {
    if (m.water) { assert.equal(m.scan, undefined, `${m.name}: the water is not paved`); continue; }
    assert.equal(m.scan, 'concrete', `${m.name}: a pale ground the game paves`);
    assert.ok(record.scans.concrete.levels.some((l) => l.id === m.paving), m.paving);
    assert.equal(sha(city.image(m.baseTex)), sha(files.get(`concrete/${m.paving}-colour`)), `${m.name} colour picture`);
    assert.equal(sha(city.image(m.normalTex)), sha(files.get('concrete/normal')));
    assert.equal(sha(city.image(m.mrTex)), sha(files.get('concrete/orm')));
    assert.equal(m.occlusionTex, m.mrTex);
    assert.ok(Math.max(...m.base.slice(0, 3)) <= 1);
    scanned.add(i);
  }
  assert.ok(scanned.size >= 5, 'most ground colours are paved');
  assert.deepEqual(Object.keys(scene.city.paving.grounds).sort(), [...scanned].map((i) => city.header.materials[i].name).sort());
  let vertices = 0;
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (!scanned.has(p.material)) continue;
    const { positions: P, uvs: U, tangents: T } = city.part(p);
    assert.ok(U && T, `${node.name}: uvs and tangents`);
    for (let v = 0; v < P.length / 3; v += 7) {
      vertices++;
      assert.ok(Math.abs(U[v * 2] - P[v * 3] / spanX) < 1e-4 * Math.max(1, Math.abs(P[v * 3] / spanX)), `${node.name}: u is x over ${spanX} m`);
      assert.ok(Math.abs(U[v * 2 + 1] + P[v * 3 + 2] / spanZ) < 1e-4 * Math.max(1, Math.abs(P[v * 3 + 2] / spanZ)), `${node.name}: v is -z over ${spanZ} m`);
    }
  }
  assert.ok(vertices > 1000);
});

test("the sidewalks hold concrete.js's pour: saw-cut joints, every fifth wider, the joint by the kerb, and a window that repeats without a seam", () => {
  const { record } = readSurfaceScans();
  const sidewalk = record.scans.sidewalk;
  assert.equal(sidewalk.source, 'waterfront/harbor-grade/concrete.js');
  assert.deepEqual(sidewalk.windows, JSON.parse(JSON.stringify(SIDEWALKS)));
  assert.deepEqual([SIDEWALKS.deck.slabM, SIDEWALKS.marina.slabM, SIDEWALKS.ferry.slabM], [[1.83, 2.44], [3.65, 3.05], [1.83, 2.44]], "concrete.js's slabs, Marina's wide panels, the forecourt's slabs");
  assert.deepEqual([SIDEWALKS.ferry.part, SIDEWALKS.ferry.scanM, SIDEWALKS.ferry.wearM], [-5, 2.85, 7.1], "the forecourt's paving: forecourt.mjs FERRY_PAVING, the scan's 2.85 m and its wear's 7.1 m");
  for (const [id, w] of Object.entries(SIDEWALKS)) {
    // whole slabs (and whole expansion runs of five) in a window, a pixel of 7.5 mm to 1 cm
    assert.equal(w.slabs % 5, 0, id);
    const span = w.slabM[0] * w.slabs;
    assert.ok(span / w.width <= 0.01 + 1e-12 && (w.across[1] - w.across[0]) / w.height <= 0.01 + 1e-12, id);
    assert.ok(sidewalk.stats[id].maxTint < COLOUR_SCALE, `${id}: the pour's tint fits the picture`);
  }
  // the pour itself, sampled as the bake samples it (a plain scan for Marina: the mean everywhere)
  const deck = sidewalkSampler(SIDEWALKS.deck, null), fp = 0.002;
  const lum = (a, y) => { const { tint } = deck(a, y, fp); return (tint[0] + tint[1] + tint[2]) / 3; };
  const line = (f, n = 60) => { let t = 0; for (let i = 0; i < n; i++) t += f(i / n); return t / n; };
  // seamless: a metre the window's length on is the same pour
  for (const [a, y] of [[0.1, 0.3], [5.3, 1.2], [36.5, 2.0], [17.0, 0.5]]) {
    const p = deck(a, y, fp), q = deck(a + 36.6, y, fp);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(p.tint[k] - q.tint[k]) < 1e-6, `${a}, ${y}: ${p.tint[k]} vs ${q.tint[k]}`);
    assert.ok(Math.abs(p.h - q.h) < 1e-9);
  }
  // a joint across the walk near each 1.83 m (jittered up to 11 cm): the darkest line within 15 cm of it
  const darkest = (k) => {
    let best = Infinity, at = 0;
    for (let i = -150; i <= 150; i++) { const a = k * 1.83 + i / 1000, v = line((t) => lum(a, 0.7 + t * 1.5)); if (v < best) { best = v; at = a; } }
    return { best, at, sides: line((t) => (lum(at - 0.06, 0.7 + t * 1.5) + lum(at + 0.06, 0.7 + t * 1.5)) / 2) };
  };
  const widthAt = (k) => { const { at } = darkest(k); let w = 0; for (let i = -40; i <= 40; i++) if (line((t) => lum(at + i / 4000, 0.7 + t * 1.5)) < line((t) => lum(at + 0.06, 0.7 + t * 1.5)) * 0.8) w++; return w / 4; };
  // (a straight line across meets a skewed joint over part of its length: 10 % darker on the whole)
  for (const k of [1, 2, 3, 5, 6]) { const j = darkest(k); assert.ok(j.best < j.sides * 0.9, `joint ${k} at ${j.at.toFixed(3)} m: ${j.best.toFixed(3)} vs ${j.sides.toFixed(3)}`); }
  // every fifth (k = 0, 5, 10, ...) a wider expansion joint
  assert.ok(widthAt(5) > Math.max(widthAt(1), widthAt(2), widthAt(3)), `expansion ${widthAt(5)} mm vs ${widthAt(1)}, ${widthAt(2)}, ${widthAt(3)} mm`);
  // the deck's joint 0.5 m in from the kerb line, along the walk; none at 1.0 m
  const along = (y) => line((t) => lum(0.2 + t * 1.4, y), 80);
  assert.ok(along(0.5) < (along(0.44) + along(0.56)) / 2 * 0.85, `kerb joint ${along(0.5).toFixed(3)}`);
  assert.ok(Math.abs(along(1.0) - (along(0.94) + along(1.06)) / 2) < 0.03, 'no joint at 1.0 m');
  // the joints are grooves: the height dips in them
  const j = darkest(2);
  let groove = Infinity;
  for (let i = -40; i <= 40; i++) groove = Math.min(groove, deck(j.at + i / 1000, 1.2, fp).h);
  assert.ok(groove < deck(j.at + 0.08, 1.2, fp).h - 0.002, `groove ${groove}`);
  // Marina Blvd's walk: the scan's flags every 1.52 m (24 to its 36.5 m), over the wide panels
  const n = 8, plain = new Uint8Array(n * n * 4).fill(128);
  const scan = (u, v, k) => 0.2;
  const marina = sidewalkSampler(SIDEWALKS.marina, scan), FL = 36.5 / 24;
  assert.ok(Math.abs(FL - 1.52) < 0.002, 'a flag of 1.52 m, as near as whole flags in the window come');
  const mLum = (a, y) => { const { tint } = marina(a, y, fp); return (tint[0] + tint[1] + tint[2]) / 3; };
  for (const k of [1, 2, 4, 7]) {
    const at = line((t) => mLum(k * FL, 1 + t * 1.5)), sides = line((t) => (mLum(k * FL - 0.05, 1 + t * 1.5) + mLum(k * FL + 0.05, 1 + t * 1.5)) / 2);
    assert.ok(at < sides * 0.8, `flag ${k}: ${at.toFixed(3)} vs ${sides.toFixed(3)}`);
  }
  // (the flags' scan is the cool cast and the wear: a scan of tone .2 gives wear .868)
  const p = marina(FL / 2, 1.3, fp), q = deck(FL / 2, 1.3, fp);
  assert.ok(p.tint[2] / p.tint[0] > q.tint[2] / q.tint[0], 'the flags take a cool cast');
  void plain;
  // every pour changes at the cut itself, not halfway across a slab (concrete.js `if (part < 0.5)`:
  // the deck's and the Ferry Building forecourt's alike; a millimetre either side of mid-slab, with
  // the fine grain blurred away: fp of 30 cm), and it does change at the cuts
  const ferry = sidewalkSampler(SIDEWALKS.ferry, () => 0.35), blur = 0.3;
  const jump = (f, a) => Math.max(...[0, 1, 2].map((c) => Math.abs(f(a - 0.001, 1.2, blur).tint[c] - f(a + 0.001, 1.2, blur).tint[c])));
  let midJump = 0, cutJumps = 0;
  for (let k = 1; k <= 8; k++) midJump = Math.max(midJump, jump(deck, (k + 0.5) * 1.83), jump(ferry, (k + 0.5) * 1.83));
  for (let a = 1.83 * 0.75; a < 1.83 * 8.75; a += 0.002) if (jump(deck, a) > 0.004) cutJumps++;
  assert.ok(midJump < 0.002 && cutJumps >= 5, `mid-slab the pours jump by at most ${midJump.toFixed(4)}; the deck's changes at ${cutJumps} places over 8 slabs`);
  // (a scan of tone .35 leaves the shade at .98, darker by .13 at the kerb's edge, under the cool cast)
  const fq = ferry(4.0, 1.2, blur), dq = deck(4.0, 1.2, blur);
  [0.92, 0.96, 0.99].forEach((c, k) => assert.ok(Math.abs(fq.tint[k] / dq.tint[k] - c * 0.98) < 0.1, `forecourt cast ${k}`));
  assert.ok(ferry(4.0, 0.0, blur).tint[1] < ferry(4.0, 0.3, blur).tint[1] * 0.92, "the forecourt's paving darker at the kerb's edge");
});

const sideFile = new URL('side-curbs.fcm', SCENE_DIR('embarcadero'));

test("the route's and the side streets' sidewalks are drawn in the pour, along each strip, the tops' normal pictures read the right way round", (t) => {
  if (!existsSync(cityFile) || !existsSync(sceneFile) || !existsSync(sideFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const cityBytes = readFileSync(cityFile), sideBytes = readFileSync(sideFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(cityBytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  if (scene.files?.['side-curbs.fcm'] && scene.files['side-curbs.fcm'] !== sha(sideBytes)) return t.skip('side-curbs.fcm on disk is not the one scene.json records');
  const { record, files } = readSurfaceScans();
  const sidewalk = record.scans.sidewalk;
  // (concrete.js CONCRETE_SRGB.deck, linear, doubled for the pictures' half; the faces at .9 of it)
  const deckLin = [0xb8, 0xac, 0x9a].map((b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  assert.equal(scene.city.sidewalks.deckSrgb, '#b8ac9a');
  // (makeCurbs cuts the route's kerbs where the slice's roads cross them, as the game's whole city does; since Dec 24 the ride
  // after the race goes to Fort Point, not into Golden Gate Park)
  assert.deepEqual(scene.city.sidewalks.finishes, { 0: 3898, '-3': 536 }, "the route's strips: the ordinary walk and Marina Blvd's");
  assert.equal(scene.city.sidewalks.forecourtStrips, 82, "the Ferry Building forecourt's strips (the game's ferry paving)");
  // (the side streets' strips along the course, the Fisherman's Wharf course and the ride to Fort Point, each drawn with a
  // ramp at each open end as today's roadside.js does, withEndRamps: so more pieces than strips; no ride reaches Golden
  // Gate Park, so none is dressed as its park edges)
  const sideFinishes = scene.sideCurbs.sidewalk.finishes;
  assert.deepEqual(sideFinishes, { 0: 28593, '-3': 217, '-1': 87, '-4': 11 }, "the side streets': Marina Blvd's, Market St's brick (the game's paver), Howard St's setts (drawn as the deck here)");
  assert.equal(scene.sideCurbs.parkDressing.segments, 0);
  const pieces = Object.values(sideFinishes).reduce((a, b) => a + b, 0);
  assert.ok(pieces > scene.sideCurbs.strips && pieces < 1.25 * scene.sideCurbs.strips, `${scene.sideCurbs.strips} strips and their end ramps (${pieces} pieces), each in a finish`);
  // (Market St's brick: the game's own paver picture as its record names it, the relief at half its size)
  const brick = sidewalk.brick;
  assert.deepEqual([brick.file, brick.part, brick.sizeM, brick.tint, brick.roughness, brick.kerbBandM, brick.width, brick.normalEvery], ['waterfront/pier39/plaza-pavers.webp', -1, 3.2, [0.62, 0.42, 0.36], 0.93, 0.22, 2048, 2]);
  assert.equal(scene.sideCurbs.sidewalk.brick, brick.file);
  for (const [file, ids, record_] of [[readFCMesh(cityBytes), ['deck', 'face', 'ferry', 'marina'], scene.city.sidewalks], [readFCMesh(sideBytes), ['brick', 'deck', 'face', 'marina'], scene.sideCurbs.sidewalk]]) {
    // (the side streets have Marina Blvd's own finish now that the Fort Point ride runs along it)
    const hasBrick = ids.includes('brick');
    const mats = file.header.materials.map((m, i) => ({ m, i })).filter(({ m }) => m.sidewalk);
    assert.deepEqual(mats.map(({ m }) => m.sidewalk).sort(), ids);
    for (const { m } of mats) {
      if (m.sidewalk === 'brick') {
        assert.equal(sha(file.image(m.baseTex)), sha(files.get('sidewalk/brick-colour')), 'the paver picture');
        assert.equal(sha(file.image(m.normalTex)), sha(files.get('sidewalk/brick-normal')), "the paver's relief");
        assert.deepEqual([...m.base, m.roughness, m.metallic], [...brick.tint, 1, 0.93, 0], 'the brick: the paver times concrete.js\'s dry tint');
        continue;
      }
      const id = m.sidewalk === 'face' ? 'deck' : m.sidewalk, scale = m.sidewalk === 'face' ? 0.9 : 1;
      assert.equal(sha(file.image(m.baseTex)), sha(files.get(`sidewalk/${id}-colour`)), `${m.name} colour picture`);
      if (m.sidewalk === 'face') assert.equal(m.normalTex ?? null, null, 'no relief on the faces');
      else assert.equal(sha(file.image(m.normalTex)), sha(files.get(`sidewalk/${id}-normal`)), `${m.name} normal picture`);
      m.base.slice(0, 3).forEach((c, k) => assert.ok(Math.abs(c - deckLin[k] * COLOUR_SCALE * scale) < 1e-4, `${m.name} tint`));
      assert.deepEqual([m.roughness, m.metallic], [0.9, 0]);
    }
    for (const id of Object.keys(record_.pictures)) assert.equal(record_.pictures[id], sidewalk.files[id].sha256);
    const byIndex = new Map(mats.map(({ m, i }) => [i, m]));
    let tops = 0, faces = 0, band = 0;
    const stretch = [], turned = [], byKind = {};
    for (const node of file.header.nodes) for (const p of node.parts) {
      const m = byIndex.get(p.material);
      if (!m) continue;
      const isBrick = m.sidewalk === 'brick';
      const w = isBrick ? { across: [0, 1], slabM: [brick.sizeM], slabs: 1 } : sidewalk.windows[m.sidewalk === 'face' ? 'deck' : m.sidewalk], [y0, y1] = w.across, span = w.slabM[0] * w.slabs;
      const { positions: P, normals: N, uvs: U, tangents: T, indices: I } = file.part(p);
      if (isBrick) {
        // the brick in world metres, (x, -z) over the paver's 3.2 m, as concrete.js reads it
        for (let v = 0; v < U.length / 2; v++) {
          assert.ok(Math.abs(U[v * 2] - P[v * 3] / brick.sizeM) < 1e-4 && Math.abs(U[v * 2 + 1] + P[v * 3 + 2] / brick.sizeM) < 1e-4, `${node.name}: the brick at (x, -z) / 3.2 m`);
        }
      } else {
        // v: the kerb line or the strip's back edge (a face's held to the deck window's 2.35 m), or
        // where a brick strip's pour gives way to its brick
        const edges = m.sidewalk === 'marina' ? [0, 6.25] : m.sidewalk === 'deck' && hasBrick ? [0, brick.kerbBandM, 2.35] : [0, 2.35];
        for (let v = 0; v < U.length / 2; v++) {
          const y = -U[v * 2 + 1] * (y1 - y0) + y0;
          assert.ok(edges.some((e) => Math.abs(y - e) < 1e-3), `${node.name} ${m.name}: v at ${y} m across`);
          if (m.sidewalk === 'deck' && Math.abs(y - brick.kerbBandM) < 1e-3) band++;
          assert.ok(U[v * 2] >= -1e-6 && U[v * 2] < 1.2, `${node.name}: u within the segment's first repeat`);
        }
      }
      for (let i = 0; i < I.length; i += 3) {
        const [a, b, c] = [I[i], I[i + 1], I[i + 2]];
        const e1 = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
        const du1 = U[b * 2] - U[a * 2], dv1 = U[b * 2 + 1] - U[a * 2 + 1], du2 = U[c * 2] - U[a * 2], dv2 = U[c * 2 + 1] - U[a * 2 + 1];
        const det = du1 * dv2 - du2 * dv1;
        if (m.sidewalk === 'face') { faces++; continue; }
        if (Math.abs(det) < 1e-9) continue;
        tops++;
        byKind[m.sidewalk] = (byKind[m.sidewalk] ?? 0) + 1;
        // a metre along a strip is 1 / span of u: u is the kerb point's `s`, the street's own metres
        // (as the game's `slab.x`: on a bend the strip's edge runs a little longer or shorter)
        const dPdu = [0, 1, 2].map((k) => (e1[k] * dv2 - e2[k] * dv1) / det);
        if (!isBrick) stretch.push(Math.hypot(...dPdu) / span);
        // RealityKit reads green along the normal crossed with the tangent: the uvs are a turn of the
        // strip, not a mirror, so that runs with the uvs' v and the tangent with their u
        const dPdv = [0, 1, 2].map((k) => (e2[k] * du1 - e1[k] * du2) / det);
        for (const v of [a, b, c]) {
          const n = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], tt = [T[v * 3], T[v * 3 + 1], T[v * 3 + 2]];
          const bt = [n[1] * tt[2] - n[2] * tt[1], n[2] * tt[0] - n[0] * tt[2], n[0] * tt[1] - n[1] * tt[0]];
          if (tt[0] * dPdu[0] + tt[1] * dPdu[1] + tt[2] * dPdu[2] <= 0 || bt[0] * dPdv[0] + bt[1] * dPdv[1] + bt[2] * dPdv[2] <= 0) turned.push(node.name);
        }
      }
    }
    assert.ok(tops > 1000 && faces > 1000, `${tops} top triangles, ${faces} face triangles`);
    console.log(`# sidewalk top triangles by window: ${JSON.stringify(byKind)}`);
    assert.equal(byKind.ferry ?? 0, 2 * (record_.forecourtStrips ?? 0), "each forecourt strip's top in the forecourt's paving");
    // (each of Market St's strips: its top past the kerb's 0.22 m in the brick, cut there from the pour)
    assert.equal(byKind.brick ?? 0, hasBrick ? 2 * record_.finishes[-1] : 0, "each of Market St's strips' tops in the brick");
    assert.equal(band, hasBrick ? 2 * record_.finishes[-1] : 0, 'the cut 0.22 m in from the kerb line at both ends of each brick strip');
    // (a strip folded on itself at a sharp bend, as the game's are, may lean its tangent off)
    assert.ok(turned.length <= tops * 3e-4, `${turned.length} of ${tops * 3} top corners read the normal picture turned: ${[...new Set(turned)].slice(0, 5)}`);
    stretch.sort((x, y) => x - y);
    const q = (f) => stretch[Math.floor(f * (stretch.length - 1))];
    console.log(`# sidewalk tops' metres to the street's: ${[0.01, 0.05, 0.5, 0.95, 0.99].map((f) => q(f).toFixed(3)).join(', ')}`);
    assert.ok(Math.abs(q(0.5) - 1) < 0.01 && q(0.05) > 0.9 && q(0.95) < 1.1, 'the strips are laid at the street\'s metres');
  }
});
