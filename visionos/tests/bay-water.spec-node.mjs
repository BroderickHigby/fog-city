// The bay's water as the app draws it, from the web game's own water shader (tools/bay-water.mjs):
// its waves from the game's slope picture, the water's own body by the game's distance from the
// shore laid in levels round the course, the far mirror's cap folded into the sky it reflects, and
// the export's bay.fcm that carries them; the surf line the game's shore foam draws along the
// seawalls and piers; and the wakes it draws behind each boat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  bayStale, readBay, missingGameLines, gameSlopes, tileSlope, bodyLevels, bayBody, bayLook, bayPack, levelPart,
  mirrorShare, fresnel, baySkyPixels, shoreField, surfFoam, foamLight, surfPart,
  wakeAt, wakeShapes, wakeReach, wakeHalf, wakeBack, wakePart, WAKES, WAKE_PICTURE, WAKE_ANISOTROPY,
  SURF, SURF_PICTURE, WAVES, WAVE_LIGHT_MAX, BODY_LEVELS, BAY_CELL_M, BAY_REGION, BAY_Y, BAY_PACK_FILE, BAY_SPECULAR, BAY_FORMAT, BAY_FORMAT_VERSION, BAY_SKY_PICTURE, BAY_SKY_SCALE,
} from '../tools/bay-water.mjs';
import { acesFilmic, acesFilmicInverse } from '../../waterfront/art/tonemap.js';
import { readPNG } from '../tools/road-air.mjs';

const root = new URL('../../', import.meta.url);
const sceneDir = new URL('visionos/FogCityVision/Resources/Scene/embarcadero/', root);
const srgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

test("the bay's pictures are the game's water as it stands now, drifting with the look's wind", async () => {
  assert.deepEqual(missingGameLines(), [], "the game's water has changed: read it again");
  assert.equal(bayStale(), null, 'run node visionos/tools/bay-water.mjs');
  const { record, normal, light } = readBay();
  assert.equal(record.format, BAY_FORMAT);
  assert.equal(record.formatVersion, BAY_FORMAT_VERSION);
  assert.equal(record.weather, 'clear');
  assert.equal(record.sky.file, BAY_SKY_PICTURE);
  for (const [bytes, channels] of [[normal, 3], [light, 1]]) {
    const pic = readPNG(bytes);
    assert.deepEqual([pic.width, pic.height, pic.channels], [WAVES.px, WAVES.px, channels]);
  }
  // (atmosphere.js: the swell's phase steps against the low wind's direction times 0.9 k a metre a second, k = min(1.4, 0.35 + 0.12 |wind|))
  const { PRESETS } = await import('../../waterfront/art/presets.js');
  const wind = PRESETS.clear.clouds.wind.low, wl = Math.hypot(...wind), k = Math.min(1.4, 0.35 + wl * 0.12);
  assert.deepEqual(record.wind, wind);
  record.waves.driftMps.forEach((v, i) => assert.ok(Math.abs(v - wind[i] / wl * 0.9 * k) < 1e-4, `drift ${record.waves.driftMps}`));
  // (the look's water after the day: the clear preset's deep colour, near roughness and the far mirror's cap)
  const look = await bayLook();
  assert.equal(record.water.deep, look.water.deep);
  assert.equal(record.water.roughNear, 0.06);
  assert.equal(record.air.fresnelFar, 0.32);
});

test("the waves are the game's own slopes, a tile that repeats without a seam, with the wave faces' light", async () => {
  const { record, normal, light } = readBay();
  const slopes = await gameSlopes(), waves = record.water.waves, { tileM, px } = WAVES;
  // (every layer is a whole fraction of the tile: the slope at one edge is the slope at the other)
  for (const t of [0, 31.7, 120.25, 250]) {
    const a = tileSlope(slopes, 0, t, waves), b = tileSlope(slopes, tileM, t, waves);
    const c = tileSlope(slopes, t, 0, waves), d = tileSlope(slopes, t, tileM, waves);
    a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6 && Math.abs(c[i] - d[i]) < 1e-6, `seam at ${t}`));
  }
  const n = readPNG(normal), l = readPNG(light), wind = [0.71 / Math.hypot(0.71, -0.42), -0.42 / Math.hypot(0.71, -0.42)];
  let checked = 0;
  for (let j = 3; j < px; j += 173) for (let i = 5; i < px; i += 151) {
    const x = (i + 0.5) / px * tileM, z = (j + 0.5) / px * tileM, s = tileSlope(slopes, x, z, waves);
    // (water.js: N = normalize(-slope.x, 1, -slope.y); in the picture's frame, u along +x and v north, -z)
    const want = [-s[0], s[1], 1], len = Math.hypot(...want);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(n.px[(j * px + i) * 3 + k] / 255 - (want[k] / len * 0.5 + 0.5)) <= 0.6 / 255, `normal at ${i},${j}`);
    const dw = Math.min(0.26, Math.max(-0.26, (s[0] * wind[0] + s[1] * wind[1]) * 4));
    assert.ok(Math.abs(l.px[j * px + i] / 255 - srgb((1.12 + dw) / 1.12 / WAVE_LIGHT_MAX)) <= 0.6 / 255, `light at ${i},${j}`);
    checked++;
  }
  assert.ok(checked >= 30);
  // (the waves lean as the game's do: a few degrees on the whole, never past twenty)
  assert.ok(record.waves.meanTiltDeg > 1 && record.waves.meanTiltDeg < 5, `mean tilt ${record.waves.meanTiltDeg}`);
  assert.ok(record.waves.mostTiltDeg < 20);
});

test("the body is the game's body by its distance from the shore, laid in levels from the shore out that cover the field once", async () => {
  const look = await bayLook(), { record } = readBay();
  const levels = await bodyLevels({ deep: look.deep, body: look.air.body });
  assert.equal(levels.colour.length, BODY_LEVELS);
  levels.colour.forEach((c, j) => c.forEach((v, k) => assert.ok(Math.abs(v - record.body.colours[j][k]) < 1e-5, `level ${j}`)));
  // every square of the field in exactly one rectangle of its own level
  const [x0, z0, x1, z1] = BAY_REGION, C = BAY_CELL_M;
  let area = 0;
  const seen = new Uint8Array(levels.nx * levels.nz);
  levels.rects.forEach((rects, L) => rects.forEach(([a, b, c, d]) => {
    area += (c - a) * (d - b);
    for (let z = b; z < d; z += C) for (let x = a; x < c; x += C) {
      const cell = ((z - z0) / C) * levels.nx + (x - x0) / C;
      assert.equal(seen[cell], 0, 'a square in two rectangles'); seen[cell] = 1;
      assert.equal(levels.level[cell], L);
    }
  }));
  assert.equal(area, (x1 - x0) * (z1 - z0));
  // (green-grey by the shore, blue-grey offshore: the first level greener than blue, the far body bluer)
  const first = levels.colour[0], far = levels.far;
  assert.ok(first[1] > first[2], `near shore ${first}`);
  assert.ok(far[2] > far[1], `far ${far}`);
  // a level's colour is near each of its squares' own (in sRGB levels of 255, as the eye sees a step)
  assert.ok(levels.stats.meanMiss < 1, `mean miss ${levels.stats.meanMiss}`);
  assert.ok(levels.stats.mostMiss < 8, `most miss ${levels.stats.mostMiss}`);
  // (the field's distance off the Ferry Building is about a hundred metres; mid-bay toward Alcatraz, past the field's reach)
  const { at } = await shoreField();
  assert.ok(at(200, 0) > 60 && at(200, 0) < 200, `off the Ferry Building: ${at(200, 0)}`);
  assert.equal(at(-2000, -2500), 1e4);
  const body = bayBody({ shore: 1e4, x: 0, z: -3000, deep: look.deep });
  body.forEach((v, k) => assert.ok(Math.abs(v - far[k]) < 1e-9));
});

test("the bay's sky is the sky in the game's scene light, lowered where the game caps its far mirror, mirrored below the horizon", () => {
  // (the water that reflects the sky 1.2 degrees up lies 240 m off: the game's whole mirror)
  assert.equal(mirrorShare(Math.atan(5 / 240), 0.32), 1);
  assert.equal(mirrorShare(0.8, 0.32), 1);
  // (at 4.5 km and past it, the game caps its mirror at 0.32 of the light)
  const el = Math.atan(5 / 5000), F = fresnel(Math.sin(el));
  assert.ok(Math.abs(mirrorShare(el, 0.32) - 0.32 / F) < 1e-9);
  // the picture: the scene's light under the tone curve, less the body, times that share above the
  // horizon and BAY_SKY_SCALE; below it, the row as far above mirrored
  const W = 2, H = 8, px = new Uint8Array(W * H * 4), body = [0.03, 0.05, 0.06];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set([150 + y * 10, 170 + y * 6, 200 + y * 4, 255], (y * W + x) * 4);
  const out = baySkyPixels(px, W, H, { body, fresnelFar: 0.32 });
  const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  for (let y = 0; y < H / 2; y++) {
    const e = (0.5 - (y + 0.5) / H) * Math.PI, i = y * W * 4, j = (H - 1 - y) * W * 4;
    const scene = acesFilmicInverse([0, 1, 2].map((k) => lin(px[i + k])));
    // (through the game's tone curve, the scene's light is the picture's again)
    acesFilmic(scene).forEach((v, k) => assert.ok(Math.abs(v - lin(px[i + k])) < 2e-3, `row ${y} round trip`));
    for (let k = 0; k < 3; k++) {
      const want = Math.max(0, scene[k] - body[k]) * mirrorShare(e, 0.32) * BAY_SKY_SCALE;
      assert.equal(out[i + k], Math.round(srgb(Math.min(1, want)) * 255), `row ${y}`);
      assert.equal(out[j + k], out[i + k], `row ${H - 1 - y} mirrors row ${y}`);
    }
  }
  const { record } = readBay();
  assert.equal(record.sky.scale, BAY_SKY_SCALE);
});

test("the export carries the bay's squares in bay.fcm, each level's material black and glowing with its body times the wave light", async () => {
  const scene = JSON.parse(readFileSync(new URL('scene.json', sceneDir), 'utf8'));
  assert.ok(scene.bay, 'scene.json has no bay: run node visionos/tools/export-scene.mjs');
  const { view } = await bayPack();
  assert.deepEqual(scene.bay, view, 'the scene is not the bay as it stands: run node visionos/tools/export-scene.mjs');
  assert.equal(view.file, BAY_PACK_FILE);
  assert.equal(view.y, BAY_Y);
  assert.ok(view.farY < view.y);
  const file = new URL(view.file, sceneDir);
  if (!existsSync(file)) return; // (bay.fcm is not committed: the export makes it)
  const bytes = readFileSync(file), len = bytes.readUInt32LE(4), head = JSON.parse(bytes.subarray(8, 8 + len).toString('utf8'));
  const { record } = readBay();
  assert.deepEqual(head.materials.map((m) => m.name), view.materials);
  head.materials.filter((m) => !m.surf && !m.wake).forEach((m, j) => {
    const colour = j < BODY_LEVELS ? record.body.colours[j] : record.body.far;
    assert.deepEqual(m.base, [0, 0, 0, 1]);
    m.emissive.forEach((v, k) => assert.ok(Math.abs(v - colour[k] * WAVE_LIGHT_MAX) < 1e-5, m.name));
    assert.equal(m.specular, BAY_SPECULAR);
    assert.equal(m.roughness, record.water.roughNear);
    assert.equal(head.images[m.normalTex].name, record.waves.normal);
    assert.equal(head.images[m.emissiveTex].name, record.waves.light);
  });
  const node = head.nodes.find((n) => n.name === view.node);
  assert.equal(node.parts.length, BODY_LEVELS);
  assert.equal(node.parts.reduce((a, p) => a + p.indexCount / 3, 0), view.triangles);
  // (each square faces up: wound counterclockwise seen from above, its uv the world's over the tile)
  const part = levelPart([[100, 200, 120, 260]], 0);
  const p = (i) => [part.positions[i * 3], part.positions[i * 3 + 2]];
  const [a, b, c] = [0, 1, 2].map((k) => p(part.indices[k]));
  assert.ok((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0, 'facing up');
  assert.deepEqual([...part.uvs.slice(0, 2)], [Math.fround(100 / WAVES.tileM), Math.fround(-200 / WAVES.tileM)]);
});

test("the surf line is the game's shore foam at its first frame, on the water side within reach of the shore, near the course", async () => {
  const { record, surf } = readBay();
  const line = record.surf;
  for (const k of Object.keys(SURF)) assert.equal(line[k], SURF[k], k);
  assert.deepEqual(line.foamLight, await foamLight());
  // (water.js: foamLight = vec3(0.7, 0.73, 0.74) * clamp(length(uSunLight) * 0.3, 0.05, 1.0); the clear day's sun is bright enough for the whole of it)
  assert.deepEqual(line.foamLight, [0.7, 0.73, 0.74]);
  assert.equal(surf.length, SURF.levels);
  assert.deepEqual(line.pictures, [0, 1, 2, 3, 4].map((k) => `${SURF_PICTURE}${k ? `-${k}` : ''}.png`));
  const pics = surf.map((b) => readPNG(b));
  pics.forEach((pic, k) => {
    assert.deepEqual([pic.width, pic.height, pic.channels], [(line.cols * SURF.cellPx) >> k, (line.rows * SURF.cellPx) >> k, 1], `level ${k}`);
  });
  assert.equal(line.squares.length > 1000 && line.squares.length <= line.cols * line.rows, true, `${line.squares.length} squares`);
  // (the port against the game's lines as written, at its clock and drifts 0 and near the eye: far 0; the
  // port reads the noise through its own float mip pyramid, a few parts in 10^8 off the bytes)
  const slopes = await gameSlopes(), { at } = await shoreField();
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mixf = (a, b, t) => a + (b - a) * t;
  const glsl = (x, z) => {
    const bayShore = at(x, z);
    const expo = mixf(0.3, 1.0, smooth(-2600.0, -6200.0, x));
    const fn = slopes.g(x / 7.3, z / 7.3);
    const fn2 = slopes.r((0.6 * x + -0.8 * z) / 23.0, (0.8 * x + 0.6 * z) / 23.0);
    const broken = smooth(0.38, 0.62, fn * 0.55 + fn2 * 0.55);
    const wobble = (fn - 0.5) * 6.0 + (fn2 - 0.5) * 4.0;
    const edge = 1.0 - smooth(1.5, 4.0 + 7.0 * expo, bayShore + wobble);
    const surge = 0.5 + 0.5 * Math.sin(0 * 0.5 + bayShore * 0.09 + fn2 * 4.0);
    const outer = (3.0 + 9.0 * expo) * surge + 3.0;
    const ln = Math.exp(-Math.pow((bayShore + wobble * 0.5 - outer) / (1.4 + 1.6 * expo), 2.0)) * expo;
    return Math.min(1, Math.max(0, edge * (0.35 + 0.65 * broken) + ln * broken * 0.8)) * (1.0 - 0 * 0.7);
  };
  let foamy = 0;
  for (const [x, z] of [[-206, -300], [242, 300], [-264, -600], [472, 600], [-150, -320], [100, 50], [-3000, -1500]]) {
    const f = surfFoam(slopes, at, x, z);
    assert.ok(Math.abs(f - glsl(x, z)) < 1e-6, `foam at ${x}, ${z}: ${f} vs ${glsl(x, z)}`);
    if (f > 0.1) foamy++;
  }
  assert.ok(foamy >= 3, 'the seawalls by the Ferry Building have foam');
  // (each square's cell holds the foam the game mixes in, times 0.8, read over a texel: a few texels checked)
  const P = SURF.cellPx, G = SURF.gutterPx, T = SURF.texelM, W = pics[0].width;
  for (const n of [0, 17, Math.floor(line.squares.length / 2), line.squares.length - 1]) {
    const [x, z] = line.squares[n], ox = (n % line.cols) * P, oy = Math.floor(n / line.cols) * P;
    assert.ok(x % BAY_CELL_M === 0 && z % BAY_CELL_M === 0, `square ${n} on the grid`);
    let most = 0;
    for (const [i, j] of [[G, G], [P / 2, P / 2], [P - G - 1, P - G - 1], [G + 7, P - G - 5]]) {
      const want = Math.round(Math.min(1, Math.max(0, surfFoam(slopes, at, x + (i - G + 0.5) * T, z + (j - G + 0.5) * T, T) * 0.8)) * 255);
      assert.ok(Math.abs(pics[0].px[(oy + j) * W + ox + i] - want) <= 1, `square ${n} texel ${i}, ${j}`);
    }
    for (let j = G; j < P - G; j++) for (let i = G; i < P - G; i++) most = Math.max(most, pics[0].px[(oy + j) * W + ox + i]);
    assert.ok(most >= 1, `square ${n} has foam in it`);
    // (within reach of the shore somewhere in it)
    let near = Infinity;
    for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) near = Math.min(near, at(x + i * 5, z + j * 5));
    assert.ok(near < SURF.reachM, `square ${n} is ${near} m from the shore`);
  }
  // (a mip level is the one before halved within its cells: never mixing in the next cell)
  const L1 = pics[1], p1 = P >> 1;
  for (const n of [0, 5]) {
    const ox = (n % line.cols) * p1, oy = Math.floor(n / line.cols) * p1, ox0 = (n % line.cols) * P, oy0 = Math.floor(n / line.cols) * P;
    for (const [i, j] of [[0, 0], [p1 - 1, p1 - 1], [3, 11]]) {
      const four = [[0, 0], [1, 0], [0, 1], [1, 1]].reduce((a, [di, dj]) => a + pics[0].px[(oy0 + 2 * j + dj) * W + ox0 + 2 * i + di], 0) / 4;
      assert.ok(Math.abs(L1.px[(oy + j) * L1.width + ox + i] - four) <= 1, `level 1 of square ${n} at ${i}, ${j}`);
    }
  }
});

test("the export lays the surf in bay.fcm: a quad a square on its own cell, just over the body, see-through and glowing in the foam light", async () => {
  const { view } = await bayPack();
  const { record } = readBay();
  assert.deepEqual(view.surf, { node: 'bay-surf', material: 'bay-surf', squares: record.surf.squares.length, triangles: record.surf.squares.length * 2, y: SURF.y, texelM: SURF.texelM, levels: SURF.levels });
  assert.ok(view.surf.y > view.y && view.surf.y - view.y < 0.05, 'just over the body');
  const part = surfPart(record.surf, 13);
  // (square 1's corners: its own 20 m, uv inside its cell within the gutter, the picture's top row north)
  const [x, z] = record.surf.squares[1], P = SURF.cellPx, G = SURF.gutterPx, W = record.surf.width, H = record.surf.height;
  const corner = (k) => [part.positions[k * 3], part.positions[k * 3 + 1], part.positions[k * 3 + 2]];
  assert.deepEqual(corner(4), [x, Math.fround(SURF.y), z]);
  assert.deepEqual(corner(6), [x + BAY_CELL_M, Math.fround(SURF.y), z + BAY_CELL_M]);
  const uv = (k) => [part.uvs[k * 2], part.uvs[k * 2 + 1]];
  const col = 1 % record.surf.cols, row = Math.floor(1 / record.surf.cols);
  assert.deepEqual(uv(4), [Math.fround((col * P + G) / W), Math.fround(1 - (row * P + G) / H)]);
  assert.deepEqual(uv(6), [Math.fround((col * P + P - G) / W), Math.fround(1 - (row * P + P - G) / H)]);
  const p = (i) => [part.positions[i * 3], part.positions[i * 3 + 2]];
  const [a, b, c] = [0, 1, 2].map((k) => p(part.indices[k]));
  assert.ok((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0, 'facing up');
  const file = new URL(view.file, sceneDir);
  if (!existsSync(file)) return; // (bay.fcm is not committed: the export makes it)
  const bytes = readFileSync(file), len = bytes.readUInt32LE(4), head = JSON.parse(bytes.subarray(8, 8 + len).toString('utf8'));
  const m = head.materials.find((q) => q.name === 'bay-surf');
  assert.equal(m.alpha, 'blend');
  assert.equal(m.depthWrite, false);
  assert.equal(m.wrap, 'clamp');
  assert.equal(m.specular, 0);
  assert.deepEqual(m.base, [0, 0, 0, 1]);
  assert.deepEqual(m.emissive, record.surf.foamLight);
  assert.equal(head.images[m.opacityTex].name, record.surf.pictures[0]);
  assert.deepEqual(m.opacityMips.map((i) => head.images[i].name), record.surf.pictures.slice(1));
  const node = head.nodes.find((n) => n.name === 'bay-surf');
  assert.equal(node.parts.length, 1);
  assert.equal(node.parts[0].indexCount / 3, view.surf.triangles);
  assert.equal(head.materials[node.parts[0].material].name, 'bay-surf');
});

test("the wakes are the game's: each kind's at each speed its lanes sail it, in the boat's own frame, foamed as the game foams them", async () => {
  const { record, wakes } = readBay();
  const w = record.wakes;
  for (const k of Object.keys(WAKES)) assert.equal(w[k], WAKES[k], k);
  assert.deepEqual(w.foamLight, record.surf.foamLight, 'the same foam light as the surf');
  const shapes = wakeShapes();
  assert.deepEqual(w.shapes, shapes.map((x) => ({ ...x, reach: +x.reach.toFixed(6) })));
  // (lanes.mjs: every lane's boat at its lane's speed, a pingpong lane's slower as it turns at an end)
  const { LANES, SIZE } = await import('../../waterfront/bay-water/lanes.mjs');
  for (const lane of LANES) {
    const has = (v) => shapes.some((x) => x.name === lane.kind && Math.abs(x.speed - v) < 1e-12);
    assert.ok(has(lane.speed), `${lane.id} at ${lane.speed} m/s`);
    if (lane.mode === 'pingpong') assert.ok(has(lane.speed * 0.15), `${lane.id} turning`);
  }
  assert.equal(shapes.length, 19);
  shapes.forEach((x) => {
    assert.deepEqual([x.length, x.beam, x.strength], [SIZE[x.name].length, SIZE[x.name].beam, SIZE[x.name].wake]);
    assert.equal(x.reach, wakeReach(x));
  });
  // (the port against BAY_WAVES's loop as written, a boat anywhere at any heading: the shader's
  // world-frame reads of uBoatA (x, z, sin h, -cos h) and uBoatB (length, speed, beam, wake))
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const step = (edge, x) => (x < edge ? 0 : 1);
  const glsl = (p, ba, bb) => {
    const d = [p[0] - ba[0], p[1] - ba[1]];
    const ahead = d[0] * ba[2] + d[1] * ba[3];
    const sideDir = [-ba[3], ba[2]];
    const side = d[0] * sideDir[0] + d[1] * sideDir[1], as = Math.abs(side);
    const L = bb[0], beam = bb[2], v = bb[1];
    const back = L * 0.5 - ahead;
    const reach = L * (3.0 + 1.6 * v) + 40.0;
    if (back < -2.0 || back > reach || as > back * 0.42 + beam * 1.5) return 0;
    let fade = 1.0 - back / reach; fade *= fade;
    const sp = Math.min(1.2, Math.max(0.15, v / 6.0));
    const stern = back - L;
    const halfW = beam * 0.5 * (1.0 + Math.max(stern, 0.0) * 0.012);
    const wash = step(-0.15 * L, stern) * (1.0 - smooth(halfW * 0.55, halfW * 1.15, as)) * Math.exp(-Math.max(stern, 0.0) / (L * (3.0 + 1.0 * v)));
    const armW = 2.0 + back * 0.06;
    const ridge = (as - back * 0.34 - beam * 0.35) / armW;
    const arm = Math.exp(-ridge * ridge) * step(0.0, back);
    const bow = Math.exp(-Math.pow((as - beam * 0.5) / (beam * 0.3), 2.0)) * Math.exp(-Math.pow((back - L * 0.1) / (L * 0.12 + 1.0), 2.0));
    const armFoam = arm * Math.exp(-back / 420.0) / (1.0 + back * 0.006);
    const washFoam = wash * Math.exp(-Math.max(stern, 0.0) / 900.0);
    return bb[3] * fade * (washFoam * 1.2 * sp + armFoam * 0.8 * sp + bow * 0.85 * sp);
  };
  let lit = 0, compared = 0;
  shapes.forEach((x, n) => {
    const h = 0.7 + n * 1.3, bx = -2000 + n * 37, bz = -1500 - n * 11;
    const ba = [bx, bz, Math.sin(h), -Math.cos(h)], bb = [x.length, x.speed, x.beam, x.strength];
    for (let k = 0; k < 400; k++) {
      // (points from 3 m ahead of the bow to past the reach, across the wedge and beyond it)
      const back = -3 + ((k * 7919) % 1000) / 1000 * (x.reach + 20), side = (((k * 104729) % 2001) / 1000 - 1) * (wakeHalf(x, Math.max(back, 0)) + 5);
      const ahead = x.length / 2 - back;
      const p = [bx + ba[2] * ahead + -ba[3] * side, bz + ba[3] * ahead + ba[2] * side];
      const want = glsl(p, ba, bb), got = wakeAt(x, side, back);
      assert.ok(Math.abs(got - want) < 1e-9, `${x.name} at ${x.speed}: ${side.toFixed(2)} off, ${back.toFixed(2)} back: ${got} vs ${want}`);
      compared++;
      if (want > 0.05) lit++;
    }
  });
  assert.ok(compared === 19 * 400 && lit > 1000, `${lit} of ${compared} points foamed`);
  // (BAY_FOAM's noise read from the course, 500 m and more off: its picture's mean green, the last mip)
  const { waterSlopeTexture } = await import('../../waterfront/art/noise.js');
  const { data } = waterSlopeTexture(1).image;
  let green = 0;
  for (let i = 1; i < data.length; i += 4) green += data[i] / 255;
  green /= data.length / 4;
  assert.ok(Math.abs(w.fnFar - green) < 1e-5, `noise ${w.fnFar} vs ${green}`);
  assert.ok(Math.abs(w.noise - (0.45 + 0.75 * smooth(0.3, 0.6, w.fnFar))) < 1e-6);
  // (the pictures: a cell a shape, its texels the foam times 0.8 over the wedge, supersampled)
  assert.equal(wakes.length, WAKES.levels);
  assert.deepEqual(w.pictures, [0, 1, 2, 3, 4].map((k) => `${WAKE_PICTURE}${k ? `-${k}` : ''}.png`));
  const pics = wakes.map((b) => readPNG(b));
  pics.forEach((pic, k) => assert.deepEqual([pic.width, pic.height, pic.channels], [(w.cols * WAKES.cellW) >> k, (w.rows * WAKES.cellH) >> k, 1], `level ${k}`));
  assert.ok(w.cols * w.rows >= shapes.length && (w.cols - 1) * w.rows < shapes.length);
  const { cellW: PW, cellH: PH, gutterPx: G, supersample: S } = WAKES, W = pics[0].width;
  const texel = (n, i, j) => {
    const x = shapes[n];
    let sum = 0;
    for (let b = 0; b < S; b++) for (let a = 0; a < S; a++) {
      const u = ((i - G + (a + 0.5) / S) / (PW - 2 * G)) * 2 - 1, back = wakeBack(x.reach, (j - G + (b + 0.5) / S) / (PH - 2 * G));
      sum += Math.min(1, Math.max(0, wakeAt(x, u * wakeHalf(x, back), back) * w.noise)) * 0.8;
    }
    return Math.round((sum / (S * S)) * 255);
  };
  const ferry = shapes.findIndex((x) => x.name === 'ferry' && x.speed === 7.5);
  const at = (n, i, j) => pics[0].px[(Math.floor(n / w.cols) * PH + j) * W + (n % w.cols) * PW + i];
  for (const n of [0, ferry, 6, shapes.length - 1]) for (const [i, j] of [[PW / 2, PH / 2], [PW / 2, 60], [20, 100], [G, G], [PW - G - 1, PH - G - 1], [90, 30]]) {
    assert.ok(Math.abs(at(n, i, j) - texel(n, i, j)) <= 1, `shape ${n} texel ${i}, ${j}: ${at(n, i, j)} vs ${texel(n, i, j)}`);
  }
  // (a ferry at speed: its stern wash bright down the middle behind the hull, nothing past the wedge or ahead of the bow)
  const washRow = Math.round(G + Math.sqrt((2 * 41 + 2) / (shapes[ferry].reach + 2)) * (PH - 2 * G));
  assert.ok(at(ferry, PW / 2, washRow) > 100, `the ferry's wash: ${at(ferry, PW / 2, washRow)}`);
  assert.equal(at(ferry, 1, PH / 2), 0, 'nothing past the wedge');
  assert.equal(at(ferry, PW / 2, 1), 0, 'nothing ahead of the bow');
  // (a mip level is the one before halved within its cells)
  const L1 = pics[1], pw1 = PW >> 1;
  for (const n of [ferry, 7]) for (const [i, j] of [[0, 0], [pw1 - 1, 20], [31, 77]]) {
    const ox0 = (n % w.cols) * PW, oy0 = Math.floor(n / w.cols) * PH;
    const four = [[0, 0], [1, 0], [0, 1], [1, 1]].reduce((a, [di, dj]) => a + pics[0].px[(oy0 + 2 * j + dj) * W + ox0 + 2 * i + di], 0) / 4;
    assert.ok(Math.abs(L1.px[(Math.floor(n / w.cols) * (PH >> 1) + j) * L1.width + (n % w.cols) * pw1 + i] - four) <= 1, `level 1 of shape ${n} at ${i}, ${j}`);
  }
});

test("the export lays each wake shape in bay.fcm in its boat's frame over its wedge, on its own cell, see-through and glowing in the foam light", async () => {
  const { view } = await bayPack();
  const { record } = readBay();
  const w = record.wakes;
  assert.equal(view.wakes.material, 'bay-wake');
  assert.equal(view.wakes.y, WAKES.y);
  assert.ok(view.wakes.y > view.y && view.wakes.y > view.surf.y, 'over the body and the surf');
  assert.equal(view.wakes.levels, WAKES.levels);
  assert.equal(view.wakes.triangles, WAKES.bands * 8);
  assert.deepEqual(view.wakes.cells, w.shapes.map((x, n) => ({ node: `bay-wake-${n}`, kind: x.kind, speed: x.speed, length: x.length, reach: x.reach })));
  const n = w.shapes.findIndex((x) => x.name === 'ferry' && x.speed === 7.5), x = w.shapes[n];
  const part = wakePart(w, n, 9);
  const R = WAKES.bands, C = 5;
  assert.equal(part.positions.length, (R + 1) * C * 3);
  assert.equal(part.indices.length, R * 4 * 6);
  const corner = (k) => [part.positions[k * 3], part.positions[k * 3 + 1], part.positions[k * 3 + 2]];
  const f = Math.fround;
  // (the first row 2 m ahead of the bow, across the wedge's cut-off; the last at the reach; z = back - length / 2)
  assert.deepEqual(corner(0), [f(-wakeHalf(x, -2)), f(WAKES.y), f(-2 - x.length / 2)]);
  assert.deepEqual(corner(C - 1), [f(wakeHalf(x, -2)), f(WAKES.y), f(-2 - x.length / 2)]);
  assert.deepEqual(corner(R * C + 2), [f(0), f(WAKES.y), f(x.reach - x.length / 2)]);
  assert.ok(Math.abs(wakeBack(x.reach, 1) - x.reach) < 1e-9 && wakeBack(x.reach, 0) === -2);
  // (uv: the cell's own, within its gutter; the picture's top row the bow's end)
  const col = n % w.cols, row = Math.floor(n / w.cols), { cellW: PW, cellH: PH, gutterPx: G } = WAKES;
  const uv = (k) => [part.uvs[k * 2], part.uvs[k * 2 + 1]];
  assert.deepEqual(uv(0), [f((col * PW + G) / w.width), f(1 - (row * PH + G) / w.height)]);
  assert.deepEqual(uv(R * C + C - 1), [f((col * PW + PW - G) / w.width), f(1 - (row * PH + PH - G) / w.height)]);
  // (each quad faces up: counterclockwise seen from above, as the surf's)
  const p = (i) => [part.positions[i * 3], part.positions[i * 3 + 2]];
  for (const t of [0, 77, R * 4 * 2 - 1]) {
    const [a, b, c] = [0, 1, 2].map((k) => p(part.indices[t * 3 + k]));
    assert.ok((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0, `triangle ${t} facing up`);
  }
  const file = new URL(view.file, sceneDir);
  if (!existsSync(file)) return; // (bay.fcm is not committed: the export makes it)
  const bytes = readFileSync(file), len = bytes.readUInt32LE(4), head = JSON.parse(bytes.subarray(8, 8 + len).toString('utf8'));
  const m = head.materials.find((q) => q.name === 'bay-wake');
  assert.equal(m.anisotropy, WAKE_ANISOTROPY, 'read along the trail, edge-on far off');
  assert.equal(m.alpha, 'blend');
  assert.equal(m.depthWrite, false);
  assert.equal(m.wrap, 'clamp');
  assert.equal(m.specular, 0);
  assert.deepEqual(m.base, [0, 0, 0, 1]);
  assert.deepEqual(m.emissive, w.foamLight);
  assert.equal(head.images[m.opacityTex].name, w.pictures[0]);
  assert.deepEqual(m.opacityMips.map((i) => head.images[i].name), w.pictures.slice(1));
  for (const cell of view.wakes.cells) {
    const node = head.nodes.find((q) => q.name === cell.node);
    assert.equal(node.parts.length, 1, cell.node);
    assert.equal(node.parts[0].indexCount / 3, view.wakes.triangles);
    assert.equal(head.materials[node.parts[0].material].name, 'bay-wake');
  }
});
