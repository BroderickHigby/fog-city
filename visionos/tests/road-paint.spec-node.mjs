// The paint the app draws on the road is the game's worn paint (waterfront/city-surfaces/road-paint.js
// wearPaint): the route's lane stripes as markings.js wears them (and the rest of the game's lane paint
// round the course, worn alike: the side streets', the street fixes', Marina Blvd's), the street repairs'
// lines as index.js paintMesh wears them, and the junctions' crosswalk and stop bars as city.js wears them, each reading the film's colour, relief, roughness and occlusion in world
// metres and keeping its paint where the film's durability passes the threshold the game's noise sets
// there, taken in capture-road-paint.mjs's levels over the half-metre or metre pieces export-scene.mjs
// cuts the paint into.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readRoadPaint, roadPaintStale, PAINT, PAINT_WEAR, PAINT_FAR, farOfLevel, farCover, paintWorn, paintNoise, levelOf, levelUv, levelWorn, paintOpacityMips } from '../tools/capture-road-paint.mjs';
import { restoreWorld } from '../core/slice-world.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { buildMarkingMeshes, decodeJunction } from '../../src/render/street-markings.ts';
import { createDriveCore } from '../core/drive-core.mjs';
import { addStreetRepairs } from '../../waterfront/street-repairs/index.js';
import { REPAIR_LINES, REPAIR_PAINT } from '../tools/green-lane.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));

/** A PNG's pixels (8-bit grey or RGB, any row filter). */
function readPNG(bytes) {
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), channels = { 0: 1, 2: 3 }[bytes[25]];
  const chunks = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at), type = bytes.toString('ascii', at + 4, at + 8);
    if (type === 'IDAT') chunks.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks)), stride = width * channels, px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i], a = i >= channels ? px[y * stride + i - channels] : 0, b = y > 0 ? px[(y - 1) * stride + i] : 0;
      const c = i >= channels && y > 0 ? px[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predict = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][type];
      px[y * stride + i] = (x + predict) & 255;
    }
  }
  return { width, height, channels, px };
}
/** Level k's tile of an atlas picture (its rows from the top of the tile). */
function tileOf(pic, k) {
  const T = pic.width / PAINT.grid, col = k % PAINT.grid, rowFromTop = PAINT.grid - 1 - Math.floor(k / PAINT.grid), out = new Uint8Array(T * T * pic.channels);
  for (let y = 0; y < T; y++) out.set(pic.px.subarray(((rowFromTop * T + y) * pic.width + col * T) * pic.channels, ((rowFromTop * T + y) * pic.width + (col + 1) * T) * pic.channels), y * T * pic.channels);
  return out;
}
const mean = (values, step = 1, from = 0) => { let t = 0, n = 0; for (let i = from; i < values.length; i += step) { t += values[i]; n++; } return t / n; };

test("the pictures are the game's paint film, kept at each level of wear as the shader keeps it, and up to date", () => {
  assert.equal(roadPaintStale(), null, 'run node visionos/tools/capture-road-paint.mjs');
  const { record, files } = readRoadPaint();
  assert.deepEqual(record.paint, PAINT);
  assert.deepEqual(record.wear, PAINT_WEAR);
  const pics = Object.fromEntries([...files].map(([ch, bytes]) => [ch, readPNG(bytes)]));
  for (const ch of ['colour', 'opacity', 'normal', 'orm']) assert.deepEqual([pics[ch].width, pics[ch].height], [PAINT.grid * PAINT.tilePx, PAINT.grid * PAINT.tilePx]);
  assert.deepEqual([pics.colour.channels, pics.opacity.channels, pics.normal.channels, pics.orm.channels], [3, 1, 3, 3]);
  // the film's colour, relief and finish: the same tile in every place
  for (const ch of ['colour', 'normal', 'orm']) {
    const first = tileOf(pics[ch], 0);
    for (let k = 1; k < PAINT.grid * PAINT.grid; k++) assert.ok(Buffer.from(tileOf(pics[ch], k)).equals(Buffer.from(first)), `${ch}: tile ${k} is tile 0`);
  }
  const colour = tileOf(pics.colour, 0), normal = tileOf(pics.normal, 0), orm = tileOf(pics.orm, 0);
  // (an off-white film, a little warm; its relief gentle about straight up; occlusion near none, roughness about .65, no metal)
  const rgb = [0, 1, 2].map((k) => mean(colour, 3, k));
  assert.ok(rgb[0] > 220 && rgb[2] > 210 && rgb[0] > rgb[2], `film colour ${rgb.map((v) => v.toFixed(1))}`);
  const n = [0, 1, 2].map((k) => mean(normal, 3, k));
  assert.ok(Math.abs(n[0] - 127.5) < 3 && Math.abs(n[1] - 127.5) < 3 && n[2] > 240, `film relief ${n.map((v) => v.toFixed(1))}`);
  const o = [0, 1, 2].map((k) => mean(orm, 3, k));
  assert.ok(o[0] > 240 && Math.abs(o[1] / 255 - 0.65) < 0.03 && o[2] === 0, `film finish ${o.map((v) => v.toFixed(1))}`);
  // the cover: less at every level up, about the share of the film's durability above the level (rank-equalised)
  const cover = Array.from({ length: PAINT.levels }, (_, k) => mean(tileOf(pics.opacity, k)) / 255);
  for (let k = 0; k < PAINT.levels; k++) {
    assert.ok(Math.abs(cover[k] - record.stats.cover[k]) < 0.002, `level ${k}: the picture's cover is the record's`);
    if (k) assert.ok(cover[k] < cover[k - 1], `level ${k} keeps less than level ${k - 1}`);
    assert.ok(Math.abs(cover[k] - (1 - levelWorn(k))) < 0.06, `level ${k} (${levelWorn(k).toFixed(3)}): ${cover[k].toFixed(3)} kept`);
  }
});

test("the opacity's own mip levels carry the game's far fade: the film thresholded where a pixel spans it, then moved to its far cover", () => {
  const { record, files } = readRoadPaint();
  assert.deepEqual(record.far, PAINT_FAR);
  const T = PAINT.tilePx, G = PAINT.grid;
  // (road-paint.js: paintFar = smoothstep(.004, .03, length(fwidth(paintUv))), paintKeep = mix(paintKeep, 1.05 - paintWorn, paintFar))
  const levels = Object.values(record.pictures).filter((p) => p.level).map((p) => p.level);
  assert.deepEqual(levels, [1, 2, 3, 4, 5, 6, 7, 8], 'down to a pixel a tile, no level mixing two tiles');
  // (a level is what the GPU reads where a pixel spans 2^L texels of 1 m / 256: the fade starts past level 0 and is whole by level 3)
  assert.equal(farOfLevel(0), 0);
  assert.ok(farOfLevel(1) > 0.03 && farOfLevel(1) < 0.1 && farOfLevel(2) > 0.3 && farOfLevel(2) < 0.5 && farOfLevel(3) === 1, [1, 2, 3].map((L) => farOfLevel(L)).join(' '));
  for (let k = 0; k < PAINT.levels; k++) assert.ok(Math.abs(farCover(k) - Math.min(1, 1.05 - levelWorn(k))) < 1e-12);
  for (const L of levels) {
    const pic = readPNG(files.get(`opacity-${L}`)), t = T >> L, far = farOfLevel(L);
    assert.deepEqual([pic.width, pic.height, pic.channels], [t * G, t * G, 1], `level ${L}`);
    assert.equal(record.pictures[`opacity-${L}`].far, Number(far.toFixed(4)));
    for (let k = 0; k < G * G; k++) {
      const col = k % G, row = G - 1 - Math.floor(k / G), m = farCover(k);
      // (each texel the near cover, 0 to 1, moved by far to m; whole far off: the tile one cover, the game's 1.05 - paintWorn)
      const lo = m * far, hi = (1 - far) + m * far;
      for (let y = 0; y < t; y++) for (let x = 0; x < t; x++) {
        const got = pic.px[(row * t + y) * pic.width + col * t + x] / 255;
        assert.ok(got >= lo - 0.5 / 255 - 1e-9 && got <= hi + 0.5 / 255 + 1e-9, `level ${L} tile ${k}: ${got} outside ${lo}..${hi}`);
      }
    }
  }
  // (the order the shader takes: the durability averaged over the pixel FIRST, then the threshold. A
  // made-up film: its left half big chips (32 film texels, 8 of level 0's), its right half a
  // checkerboard of single texels; durability 1 or 0, so the average is .5 where a pixel spans the board)
  const F = PAINT.filmPx, film = new Float32Array(F * F);
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) film[y * F + x] = x < F / 2 ? ((x >> 5) + (y >> 5)) & 1 : (x + y) & 1;
  const mips = paintOpacityMips(film);
  assert.deepEqual(mips.map((m) => m.level), levels);
  const one = mips[0], t1 = T >> 1, at = (k, x, y) => one.grey[((G - 1 - Math.floor(k / G)) * t1 + y) * one.width + (k % G) * t1 + x] / 255;
  for (const k of [2, 5, 15]) {
    const worn = levelWorn(k), m = farCover(k), far = one.far;
    // (a big chip, wider than level 1's texel, stays a sharp hole or a whole coat inside it)
    const chip = at(k, 2, 2), coat = at(k, 5, 2);
    assert.ok(Math.abs(chip - m * far) <= 1 / 255 && Math.abs(coat - ((1 - far) + m * far)) <= 1 / 255, `tile ${k}: chip ${chip}, coat ${coat}`);
    // (the board, finer than the texel: the threshold of its .5, whole paint below a worn of .47, none above .53, never the old grey .5)
    const board = at(k, t1 - 3, 3), want = (worn < 0.47 ? 1 : worn > 0.53 ? 0 : null);
    if (want !== null) assert.ok(Math.abs(board - (want * (1 - far) + m * far)) <= 1 / 255, `tile ${k} (worn ${worn}): the board reads ${board}`);
  }
});

test("the wear moves over the city as the game's noise moves it: each paint's reach, and the level each takes", () => {
  const reach = { stripes: [1, 0], junctions: [1, 0], repairs: [1, 0] };
  for (let x = -2200; x <= 900; x += 7.31) for (let z = -1600; z <= 700; z += 6.97) {
    const v = paintNoise(x / 2.3, z / 2.3);
    assert.ok(v >= 0 && v <= 1);
    for (const kind of ['stripes', 'junctions', 'repairs']) {
      const w = paintWorn(x, z, PAINT_WEAR[kind]);
      reach[kind] = [Math.min(reach[kind][0], w), Math.max(reach[kind][1], w)];
      const k = levelOf(w);
      assert.ok(Math.abs(levelWorn(k) - w) <= PAINT.step / 2 + 1e-9, `${w} takes level ${k}`);
    }
  }
  // (wear ± spread, held at .02: the stripes .02 to .42, the bars .02 to .50, the street repairs' lines .02 to .40; the levels run .02 to .50)
  assert.ok(reach.stripes[0] < 0.06 && reach.stripes[1] > 0.36 && reach.stripes[1] <= 0.42 + 1e-6, `stripes ${reach.stripes}`);
  assert.ok(reach.junctions[0] < 0.08 && reach.junctions[1] > 0.42 && reach.junctions[1] <= 0.5 + 1e-6, `bars ${reach.junctions}`);
  assert.ok(reach.repairs[0] < 0.04 && reach.repairs[1] > 0.34 && reach.repairs[1] <= 0.4 + 1e-6, `repairs ${reach.repairs}`);
  assert.ok(Math.abs(levelWorn(PAINT.levels - 1) - 0.5) < 1e-9);
  assert.deepEqual(levelUv(0, 0, 0), [0, 0]);
  assert.deepEqual(levelUv(5, 0.5, 1), [(1 + 0.5) / 4, (1 + 1) / 4]);
});

test("the city's stripes, bars and bike lines wear the film: each piece within one square of its paint's grid, reading its level's tile at its place in the metre", (t) => {
  const cityFile = new URL('city.fcm', SCENE_DIR('embarcadero')), sceneFile = new URL('scene.json', SCENE_DIR('embarcadero'));
  if (!existsSync(cityFile) || !existsSync(sceneFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const city = readFCMesh(bytes), record = scene.city.roadPaint, { record: pictures } = readRoadPaint();
  assert.deepEqual(record.materials, ['road-paint', 'lane-white', 'lane-gold', 'lane-green', 'repair-paint-white', 'repair-paint-red']);
  // (the rest of the game's lane paint, made by its own modules round the course: export-scene.mjs gameLanePaint)
  assert.deepEqual(Object.keys(record.lanePaint).sort(), ['Marina Boulevard lane paint', 'Neighborhood lane markings', 'Pier 39 crossing and lane lines', 'The Embarcadero bike lane at 1800 Montgomery']);
  assert.deepEqual(record.wear, PAINT_WEAR);
  const kindOf = { 'road-paint': 'junctions', 'lane-white': 'stripes', 'lane-gold': 'stripes', 'lane-green': 'stripes', 'repair-paint-white': 'repairs', 'repair-paint-red': 'repairs' };
  const paints = city.header.materials.map((m, i) => ({ m, i })).filter(({ m }) => m.name in kindOf);
  assert.equal(paints.length, 6);
  for (const { m } of paints) {
    const look = PAINT_WEAR[kindOf[m.name]];
    assert.deepEqual([m.alpha, m.base[3], m.roughness, m.metallic], ['blend', look.opacity, 1, 0], m.name);
    for (const [key, ch] of [['baseTex', 'colour'], ['opacityTex', 'opacity'], ['normalTex', 'normal'], ['mrTex', 'orm'], ['occlusionTex', 'orm']])
      assert.equal(sha(city.image(m[key])), pictures.pictures[ch].sha256, `${m.name} ${key}`);
    // (the opacity's own mip levels, 1 to 8: the far fade)
    assert.deepEqual(m.opacityMips.map((i) => sha(city.image(i))), [1, 2, 3, 4, 5, 6, 7, 8].map((L) => pictures.pictures[`opacity-${L}`].sha256), `${m.name} opacityMips`);
  }
  // (main.js's two paints, linear: '#eceada' and '#e9b649', and street-fixes' bike lane green '#4f9a63'; the street repairs' white and
  // red kerbs, index.js COLORS '#eceada' and '#b0302a'; the bars the game's own colour, a shade off by crosswalk, as their mean)
  const lin = (hex) => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const named = Object.fromEntries(paints.map(({ m }) => [m.name, m]));
  for (const [name, hex] of [['lane-white', '#eceada'], ['lane-gold', '#e9b649'], ['lane-green', '#4f9a63'], ['repair-paint-white', '#eceada'], ['repair-paint-red', '#b0302a']]) named[name].base.slice(0, 3).forEach((v, k) => assert.ok(Math.abs(v - lin(hex)[k]) < 2e-3, `${name} colour`));
  const area = { stripes: 0, junctions: 0, repairs: 0 }, byName = {}, byLevel = Object.fromEntries(Object.keys(area).map((kind) => [kind, new Array(PAINT.levels).fill(0)]));
  const kinds = new Map(paints.map(({ m, i }) => [i, kindOf[m.name]]));
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (!kinds.has(p.material)) continue;
    const kind = kinds.get(p.material), look = PAINT_WEAR[kind], cell = look.cellM;
    assert.match(node.name, { stripes: /^lanes_/, junctions: /^junctions_/, repairs: /^bike_/ }[kind]);
    const { positions: P, normals: N, uvs: U, tangents, indices: I } = city.part(p);
    assert.ok(tangents, `${node.name}: tangents for the relief`);
    for (let i = 0; i < I.length; i += 3) {
      const v = [I[i], I[i + 1], I[i + 2]];
      // (the square the piece lies in, by its middle: a sliver along a grid line, its corners rounded to
      // a tenth of a millimetre, may sit either side of it, so both are tried)
      const mid = [0, 2].map((a) => (P[v[0] * 3 + a] + P[v[1] * 3 + a] + P[v[2] * 3 + a]) / 3);
      const near = (c) => [...new Set([Math.floor((c - 1e-3) / cell), Math.floor((c + 1e-3) / cell)])];
      const fits = (cx, cz) => {
        const k = levelOf(paintWorn((cx + 0.5) * cell, (cz + 0.5) * cell, look)), mx = Math.floor(cx * cell), mz = Math.floor(cz * cell);
        return v.every((j) => {
          const x = P[j * 3], z = P[j * 3 + 2], [u, w] = levelUv(k, (x - mx), 1 - (z - mz));
          return x >= cx * cell - 2e-4 && x <= (cx + 1) * cell + 2e-4 && z >= cz * cell - 2e-4 && z <= (cz + 1) * cell + 2e-4
            && Math.abs(U[j * 2] - u) < 1e-4 && Math.abs(U[j * 2 + 1] - w) < 1e-4;
        }) ? k : -1;
      };
      const k = near(mid[0]).flatMap((cx) => near(mid[1]).map((cz) => fits(cx, cz))).find((got) => got >= 0) ?? -1;
      assert.ok(k >= 0, `${node.name}: the piece at (${mid.map((c) => c.toFixed(4))}) lies in one square and reads its level's tile where it lies (uv ${[...U.subarray(v[0] * 2, v[0] * 2 + 2)]})`);
      // (the stripes and the street repairs' lines straight up, as the game's own are; the bars on the ground's own normals, as
      // street-markings.ts gives them: up to 50 degrees off where a bar's corner sits on today's levelled street's step, by the
      // Fort Point ride at -5853, -672)
      for (const j of v) assert.ok(kind !== 'junctions' ? N[j * 3 + 1] === 1 : N[j * 3 + 1] > 0.6, `${node.name}: faces up (${N[j * 3 + 1]})`);
      const a = Math.abs((P[v[1] * 3] - P[v[0] * 3]) * (P[v[2] * 3 + 2] - P[v[0] * 3 + 2]) - (P[v[1] * 3 + 2] - P[v[0] * 3 + 2]) * (P[v[2] * 3] - P[v[0] * 3])) / 2;
      area[kind] += a; byLevel[kind][k] += a; byName[city.header.materials[p.material].name] = (byName[city.header.materials[p.material].name] ?? 0) + a;
    }
  }
  for (const kind of ['stripes', 'junctions', 'repairs']) byLevel[kind].forEach((a, k) => assert.ok(Math.abs(a - record.areaByLevel[kind][k]) < 0.1 + a * 1e-3, `${kind} level ${k}: ${a} m² as the scene records`));
  // the bars cover what the game's own bars cover (src/render/street-markings.ts over the slice's corrected junctions)
  const world = restoreWorld(slice);
  const marks = buildMarkingMeshes((slice.markings?.junctions ?? []).map(decodeJunction).filter(Boolean), (x, z) => meshGroundHeight(world, x, z) ?? 0);
  let game = 0;
  const gp = marks.paint.positions, gi = marks.paint.indices;
  for (let i = 0; i < gi.length; i += 3) {
    const [a, b, c] = [gi[i] * 3, gi[i + 1] * 3, gi[i + 2] * 3];
    game += Math.abs((gp[b] - gp[a]) * (gp[c + 2] - gp[a + 2]) - (gp[b + 2] - gp[a + 2]) * (gp[c] - gp[a])) / 2;
  }
  assert.ok(Math.abs(area.junctions - game) < game * 1e-4, `bars ${area.junctions.toFixed(1)} m², the game's ${game.toFixed(1)} m²`);
  assert.ok(area.stripes > 1500, `stripes ${area.stripes.toFixed(1)} m²`);
  // (the 1800 Montgomery bike lane's green, and the gold the side streets' centre lines add to the route's)
  assert.ok(byName['lane-green'] > 300 && byName['lane-green'] < 450, `the bike lane's green ${byName['lane-green']?.toFixed(1)} m²`);
  assert.ok(byName['lane-gold'] > 600, `gold ${byName['lane-gold']?.toFixed(1)} m²`);
  // the street repairs' lines cover what the game's own mesh covers in the slice's squares (index.js paintMesh, as main.js makes it)
  const core = createDriveCore(slice);
  const repairs = addStreetRepairs({ add() {} }, { world: core.world, roads: slice.roads, routeCurbs: core.curbs, camera: null });
  const lines = repairs.group.children.find((m) => REPAIR_LINES.test(m.name) && m.material?.name === REPAIR_PAINT).geometry;
  const lp = lines.getAttribute('position'), li = lines.getIndex(), squares = new Set(slice.tiles.map((q) => `${q.ix},${q.iz}`));
  let theirs = 0;
  for (let i = 0; i < li.count; i += 3) {
    const [a, b, c] = [li.getX(i), li.getX(i + 1), li.getX(i + 2)];
    if (![a, b, c].every((k) => squares.has(`${Math.floor(lp.getX(k) / 500)},${Math.floor(lp.getZ(k) / 500)}`))) continue;
    theirs += Math.abs((lp.getX(b) - lp.getX(a)) * (lp.getZ(c) - lp.getZ(a)) - (lp.getZ(b) - lp.getZ(a)) * (lp.getX(c) - lp.getX(a))) / 2;
  }
  assert.ok(theirs > 800 && Math.abs(area.repairs - theirs) < theirs * 1e-3, `the street repairs' lines ${area.repairs.toFixed(1)} m², the game's ${theirs.toFixed(1)} m²`);
});
