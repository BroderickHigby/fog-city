// The city's walls wear the game's own facades: capture-facades.mjs renders the web game's building
// material (materials.ts with the facade kit and the window atlas) over a repeating piece of wall
// for each look the slice's buildings fall into (facade-styles.mjs), and export-scene.mjs lays each
// look on its buildings at their own column width and storey height, tinted by their finish.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { characterizeSlice, facadeStyles, facadeKey, kitLayerFor, rowsOf, glassStock, FACADE_LAYERS, airWall, airWallClass, AIR_ROOFS, airRoofClass, airRoofShade } from '../tools/facade-styles.mjs';
import { readFacades, facadesStale, FACADES_FILE, FACADE_PPM, EYE, GROUND_EYE, AIR_TOLERANCE, AIR_ROOF_TOLERANCE } from '../tools/capture-facades.mjs';
import { facadeGrid } from '../../src/render/tile-geometry.ts';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
let made;
const looks = async () => {
  if (!made) { const characterized = await characterizeSlice(slice.render.tiles); made = { characterized, ...facadeStyles(characterized) }; }
  return made;
};
/** RGB rows of an 8-bit RGB PNG (as encodePNG writes it: filter 0 on every row). */
function rgbRows(png) {
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  assert.deepEqual([png[24], png[25]], [8, 2], 'an 8-bit RGB picture with no alpha');
  const chunks = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at), type = png.toString('ascii', at + 4, at + 8);
    if (type === 'IDAT') chunks.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks)), px = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (width * 3 + 1)], 0);
    px.set(raw.subarray(y * (width * 3 + 1) + 1, (y + 1) * (width * 3 + 1)), y * width * 3);
  }
  return { width, height, px };
}

test('every building of the slice wears one of the game facade looks the capture drew, its representative one of its own', async () => {
  const { characterized, styles, folds } = await looks();
  const got = readFacades();
  assert.ok(got, 'no facade pictures: run node visionos/tools/capture-facades.mjs');
  assert.equal(facadesStale(), null);
  const record = got.record;
  assert.deepEqual(styles.map((s) => s.id), record.styles.map((s) => s.id));
  assert.deepEqual(folds, record.folds);
  const all = [...characterized.values()].flat().flatMap((m) => m.buildings);
  // (the slice's buildings: since the ride after the race goes to Fort Point, none of Golden Gate Park's side of town)
  assert.equal(all.length, 14810);
  const byId = new Map(record.styles.map((s) => [s.id, s]));
  let wall = 0;
  for (const b of all) {
    const look = byId.get(record.folds[facadeKey(b)]);
    assert.ok(look, `${b.id} (${facadeKey(b)}) has no look`);
    wall += b.area;
    // (a look holds one facade kit layer; a modern tower's glass stock is its own look's unless folded)
    assert.equal(FACADE_LAYERS[kitLayerFor(b.family, b.seed, rowsOf(b))], look.layer);
    for (const k of [0, 1, 2]) assert.ok(b.finish[k] <= look.finish[k] + 1e-9, 'every finish at or under the look\'s painted finish');
  }
  assert.equal(Math.round(wall), record.wallM2);
  for (const s of record.styles) {
    const rep = all.find((b) => b.id === s.rep.id);
    assert.equal(facadeKey(rep), s.id, `${s.id}: the representative wears its own look`);
    if (s.layer === 'curtain') assert.match(s.id, new RegExp(['bronze', 'green', 'blue', 'grey'][glassStock(rep.seed)]));
  }
});

// The game's city-air module (waterfront/city-air/shaders.js, wrapped round the shared building
// material by city.js createCityAir) repaints homes' and old masonry flats' walls toward North
// Beach's whites, creams and greys by their seed, and gives every characterized roof one of six
// finishes: the app carries both in each building's colour, checked against the game's own shader.
test("the walls and roofs take city-air's repaint, which the capture checked against the game's own city-air shader", async () => {
  const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  // (the game still wraps it round the city's shared building material)
  assert.match(read('waterfront/city.js'), /const air = createCityAir\(shared\);/);
  assert.match(read('waterfront/city-air/index.js'), /const shaders = installCityAir\(shared\);/);
  const { characterized } = await looks();
  const all = [...characterized.values()].flat().flatMap((m) => m.buildings);
  let repainted = 0, kept = 0;
  for (const b of all) {
    assert.deepEqual(b.finish, airWall(b.parcelFinish, b.seed, b.family));
    if (b.family === 0 || b.family === 3) repainted += b.finish.some((v, k) => Math.abs(v - b.parcelFinish[k]) > 1e-6);
    else { assert.deepEqual(b.finish, b.parcelFinish, `${b.id}: family ${b.family} keeps its finish`); kept++; }
  }
  assert.ok(repainted > 0.95 * all.filter((b) => b.family === 0 || b.family === 3).length && kept > 0, `${repainted} repainted, ${kept} kept`);
  // the capture: every repaint of both families it touches, and a family it leaves, through the
  // game's shader and with the carried finish; every roof finish as a mean over a 64 m square
  const air = readFacades().record.air;
  assert.ok(air.worst <= AIR_TOLERANCE && air.tolerance === AIR_TOLERANCE, `walls ${air.worst} off`);
  for (const family of [0, 3]) assert.deepEqual(air.cases.filter((c) => c.family === family).map((c) => c.repaint), [0, 1, 2, 3]);
  assert.ok(air.cases.some((c) => c.family !== 0 && c.family !== 3), 'a family city-air leaves');
  for (const c of air.cases) {
    assert.equal(c.repaint, airWallClass(c.seed));
    const b = all.find((x) => x.id === c.id);
    assert.ok(airWall(b.parcelFinish, b.seed, b.family).every((v, k) => Math.abs(v - c.carried[k]) < 1e-4));
  }
  assert.ok(air.roofs.worst <= AIR_ROOF_TOLERANCE && air.roofs.tolerance === AIR_ROOF_TOLERANCE, `roofs ${air.roofs.worst} off`);
  assert.deepEqual(air.roofs.cases.map((c) => c.finish), [0, 1, 2, 3, 4, 5]);
  for (const c of air.roofs.cases) {
    assert.equal(airRoofClass(c.seed), c.finish);
    assert.ok(AIR_ROOFS[c.finish].every((v, k) => Math.abs(v * airRoofShade(c.seed) - c.app[k]) < 1e-4));
  }
});

test("each look's pictures are a whole number of the game's window cells, read back as the shader hands them to the light", () => {
  const { record, files } = readFacades();
  assert.equal(record.ppm, FACADE_PPM);
  assert.deepEqual(record.eye, EYE.map((v) => +v.toFixed(6)));
  // (a shop floor's piece is drawn for the viewer the drive's own views average below a shop band,
  // looking up less than over a whole wall, from as far off the wall's normal)
  assert.deepEqual(record.groundEye, GROUND_EYE.map((v) => +v.toFixed(6)));
  assert.ok(-GROUND_EYE[1] < -EYE[1] && Math.abs(Math.atan2(GROUND_EYE[0], GROUND_EYE[2]) - Math.atan2(EYE[0], EYE[2])) < 1e-12);
  for (const s of record.styles) {
    const grid = facadeGrid(s.rep.storeyM, s.rep.glazing), tile = s.tile;
    assert.ok(Math.abs(tile.upper.w - tile.columns * grid.colW) < 1e-9 && Math.abs(tile.upper.h - tile.floors * grid.floorH) < 1e-9, `${s.id}: whole cells`);
    assert.equal(tile.upper.y0, Math.max(tile.shopFloors, 1) * grid.floorH);
    assert.equal(Boolean(s.pieces.ground), grid.shopH > 0);
    if (s.pieces.ground) assert.ok(tile.shopFloors * grid.floorH >= grid.shopH - 1e-9, `${s.id}: the ground piece holds the shop band`);
    for (const [part, piece] of Object.entries(s.pieces)) {
      // (the kit stretched by no more than 14 % to repeat with the piece)
      for (const k of piece.kitStretch) assert.ok(Math.abs(Math.log(k)) < Math.log(1.14), `${s.id} ${part}: kit stretch ${k}`);
      const colour = rgbRows(files.get(piece.files.colour.file)), normal = rgbRows(files.get(piece.files.normal.file));
      const glow = rgbRows(files.get(piece.files.glow.file)), mr = rgbRows(files.get(piece.files.mr.file));
      assert.deepEqual([colour.width, colour.height, normal.width, normal.height], [piece.width, piece.height, piece.width, piece.height]);
      assert.deepEqual([glow.width, glow.height, mr.width, mr.height], [piece.width / 2, piece.height / 2, piece.width / 2, piece.height / 2]);
      assert.ok(Math.abs(piece.width / piece.w - FACADE_PPM) < 0.2 && Math.abs(piece.height / piece.h - FACADE_PPM) < 0.25);
      // normals face out of the wall; the glass is smoother than the wall; no metal outside modern frames
      let out = 0, into = 0, smooth = 0, rough = 0, metal = 0;
      for (let i = 0; i < normal.px.length; i += 3) { if (normal.px[i + 2] > 200) out++; if (normal.px[i + 2] < 120) into++; }
      for (let i = 0; i < mr.px.length; i += 3) { if (mr.px[i + 1] < 80) smooth++; if (mr.px[i + 1] > 120) rough++; metal = Math.max(metal, mr.px[i + 2]); }
      // (today's kit sets its windows into the wall: a reveal's sides and a frame's fins face sideways, up to an eighth of a
      // tower's glass wall; nothing faces into the wall)
      assert.ok(out / (normal.px.length / 3) > 0.85, `${s.id} ${part}: normals out of the wall (${(out / (normal.px.length / 3)).toFixed(3)})`);
      assert.equal(into, 0, `${s.id} ${part}: no normal into the wall`);
      // (the glass is 0.13 to 0.25 rough; the walls are the kit's, rough but for deco's glazed terracotta)
      const share = smooth / (mr.px.length / 3);
      assert.ok(share >= piece.stats.glassShare - 0.08, `${s.id} ${part}: smooth share ${share} vs glass ${piece.stats.glassShare}`);
      if (s.layer !== 'deco') assert.ok(rough > 0 && share < piece.stats.glassShare + 0.12, `${s.id} ${part}: smooth share ${share} vs glass ${piece.stats.glassShare}`);
      if (s.layer === 'curtain') assert.ok(metal > 100); else assert.equal(metal, 0);
      // the glow is the glass's sky: brightest where the panes are, under the look's peak
      assert.ok(piece.files.glow.peak > 0.02 && piece.files.glow.peak < 0.5);
      // (the towers' glass reflects blue sky to a viewer looking up at it; their lobby glass, drawn for
      // the lower viewer of a shop floor, reflects more of the street: less sky, less blue)
      if (s.layer === 'curtain' && part === 'upper') assert.ok(piece.stats.glowMean[2] > piece.stats.glowMean[0], `${s.id}: blue sky in the glass`);
      if (s.layer === 'curtain' && part === 'ground') {
        const up = s.pieces.upper.stats.glowMean, g = piece.stats.glowMean;
        assert.ok(g.every((v, k) => v < up[k]) && g[2] / g[0] < up[2] / up[0], `${s.id}: the lobby's glass reflects less sky than the floors above`);
      }
    }
  }
  // the towers' glass reads lighter than the homes' walls are dark: glass over most of a high tower's curtain wall and about half
  // of a mid-rise's (today's kit sets the panes in frames and reveals), under a third of a home's wall
  const curtain = record.styles.filter((s) => s.layer === 'curtain'), homes = record.styles.filter((s) => s.layer === 'stucco' || s.layer === 'lap');
  for (const s of curtain) assert.ok(s.pieces.upper.stats.glassShare > (/-high-/.test(s.id) ? 0.6 : 0.45), `${s.id}: glass ${s.pieces.upper.stats.glassShare}`);
  for (const s of homes) assert.ok(s.pieces.upper.stats.glassShare < 0.35, `${s.id}: glass ${s.pieces.upper.stats.glassShare}`);
});

test("the city's walls wear the looks at each building's own window cells, tinted at or under one, with the pictures the record names", async (t) => {
  const cityFile = new URL('city.fcm', SCENE_DIR('embarcadero')), sceneFile = new URL('scene.json', SCENE_DIR('embarcadero'));
  if (!existsSync(cityFile) || !existsSync(sceneFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  const { record, files } = readFacades();
  const city = readFCMesh(bytes), rec = scene.city.facades;
  assert.equal(rec.record, sha(readFileSync(FACADES_FILE)));
  assert.equal(rec.looks, record.styles.length);
  assert.equal(rec.plain, 0, 'every wall is characterized');
  assert.ok(!city.header.materials.some((m) => m.name.startsWith('wall-')));
  // (the tints are clustered with hue weighted over lightness, export-scene TINT_SPACE: few walls take a
  // tint of another hue, as a green-grey Marina block drawn taupe did when they were clustered in linear light)
  assert.ok(rec.hueTurned < 0.05, `${(rec.hueTurned * 100).toFixed(1)}% of the tinted wall area turned in hue`);
  const byId = new Map(record.styles.map((s) => [s.id, s]));
  const facadeMats = city.header.materials.map((m, i) => ({ m, i })).filter(({ m }) => m.facade);
  assert.equal(facadeMats.length, rec.materials);
  const seenLooks = new Set();
  for (const { m } of facadeMats) {
    const look = byId.get(m.facade), piece = look.pieces[m.piece];
    seenLooks.add(m.facade);
    assert.match(m.name, new RegExp(`^facade-${m.facade}-\\d+${m.piece === 'ground' ? '-ground' : ''}$`));
    for (const k of [0, 1, 2]) assert.ok(m.base[k] > 0 && m.base[k] <= 1);
    assert.deepEqual([m.roughness, m.metallic, m.emissive], [1, 1, [piece.files.glow.peak, piece.files.glow.peak, piece.files.glow.peak]]);
    for (const [field, kind] of [['baseTex', 'colour'], ['mrTex', 'mr'], ['normalTex', 'normal'], ['emissiveTex', 'glow']]) {
      assert.equal(sha(city.image(m[field])), piece.files[kind].sha256, `${m.name} ${field}`);
    }
  }
  assert.equal(seenLooks.size, record.styles.length);
  // Each wall triangle's uvs run one picture across N of its building's columns and up M of its
  // storeys: across, a column width the look's buildings have; up, a storey within the game's 2.6..8 m.
  const colWidths = new Map(record.styles.map((s) => [s.id, new Set()]));
  const all = [...(await looks()).characterized.values()].flat().flatMap((mm) => mm.buildings);
  for (const b of all) colWidths.get(record.folds[facadeKey(b)])?.add(facadeGrid(b.storeyM, b.glazing).colW);
  const matOf = new Map(facadeMats.map(({ m, i }) => [i, m]));
  let triangles = 0, checked = 0;
  for (const node of city.header.nodes) for (const p of node.parts) {
    const m = matOf.get(p.material);
    if (!m) continue;
    const look = byId.get(m.facade), part = city.part(p);
    assert.ok(part.tangents, `${m.name}: tangents for its normal picture`);
    triangles += p.indexCount / 3;
    const { positions: P, uvs: U, indices: I } = part;
    for (let f = 0; f < I.length; f += 3 * 37) {
      const [a, b, c] = [I[f], I[f + 1], I[f + 2]];
      // the triangle's horizontal and vertical scales of u and v (walls are upright)
      const e1 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], e2 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
      // (s along the wall's horizontal, y up: u = a s + b y + c, v = d s + e y + f)
      const h = Math.hypot(e1[0], e1[2]) > Math.hypot(e2[0], e2[2]) ? [e1[0], e1[2]] : [e2[0], e2[2]], hl = Math.hypot(...h);
      const s1 = (e1[0] * h[0] + e1[2] * h[1]) / hl, s2 = (e2[0] * h[0] + e2[2] * h[1]) / hl, y1 = e1[1], y2 = e2[1];
      const det = s1 * y2 - s2 * y1;
      // (the tiles' positions are quantized to about 1.6 cm, their uvs are not: only walls 4 m wide and more)
      if (Math.abs(det) < 0.5 || Math.max(Math.abs(s1), Math.abs(s2)) < 4) continue;
      const du1 = U[b * 2] - U[a * 2], du2 = U[c * 2] - U[a * 2], dv1 = U[b * 2 + 1] - U[a * 2 + 1], dv2 = U[c * 2 + 1] - U[a * 2 + 1];
      const duds = (du1 * y2 - du2 * y1) / det, dvdy = (s1 * dv2 - s2 * dv1) / det;
      if (!Number.isFinite(duds) || Math.abs(duds) < 1e-6) continue;
      const across = 1 / Math.abs(duds) / look.tile.columns, storey = 1 / Math.abs(dvdy) / (m.piece === 'ground' ? look.tile.shopFloors : look.tile.floors);
      assert.ok([...colWidths.get(m.facade)].some((w) => Math.abs(w - across) < 0.01 * w), `${m.name}: a column of ${across.toFixed(3)} m`);
      assert.ok(storey > 2.6 - 0.05 && storey < 8.05, `${m.name}: a storey of ${storey.toFixed(3)} m`);
      checked++;
    }
  }
  assert.equal(triangles, rec.triangles);
  assert.ok(checked > 2000, `${checked} triangles checked`);
  // the characterized buildings' roofs in city-air's six finishes, at two shades each
  const roofs = city.header.materials.filter((m) => m.name.startsWith('roof-air-'));
  assert.ok(roofs.length >= 10 && Object.keys(rec.airRoofs).length === roofs.length, `${roofs.length} roof finishes`);
  for (const m of roofs) {
    const [, cls, half] = /^roof-air-(\d)-(\d)$/.exec(m.name).map(Number);
    const shade = m.base[0] / AIR_ROOFS[cls][0];
    assert.ok(AIR_ROOFS[cls].every((v, k) => Math.abs(v * shade - m.base[k]) < 1e-3), `${m.name} in its finish`);
    assert.ok(half === 0 ? shade > 0.88 && shade < 0.97 : shade > 0.98 && shade < 1.08, `${m.name}: shade ${shade}`);
  }
});

// The DataSF buildings the game hides because it draws a model of its own on the site (src/render/
// tile-streamer.ts hideBuildings: Hillstone at 1800 Montgomery, the Rincon restaurants, the Marina's
// houses by the finish, ...), as the scenery capture read them from the running game: the city
// leaves out each one within the capture's reach of a station, where the pack holds the game's model.
test("the city leaves out the buildings the game draws its own models on, where the scenery pack draws those models", async (t) => {
  const sceneFile = new URL('scene.json', SCENE_DIR('embarcadero'));
  const scenery = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR('embarcadero')), 'utf8'));
  const scene = JSON.parse(readFileSync(sceneFile, 'utf8')), rec = scene.city.gameModels;
  const hidden = new Set(scenery.hiddenBuildings), replaced = new Set(slice.landmarks.flatMap((l) => l.replaces ?? []));
  const HILLSTONE = '201006.0004314';
  assert.ok(hidden.has(HILLSTONE), 'the game hides the DataSF building at 1800 Montgomery (waterfront/city.js hillstoneParcel)');
  assert.equal(rec.reachM, scenery.capture.reachM);
  const ids = rec.left.map((b) => b.id);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  for (const id of ids) assert.ok(hidden.has(id) && !replaced.has(id), `${id}: hidden by the game, and no landmark of the slice's own replaces it`);
  assert.ok(ids.includes(HILLSTONE));
  assert.ok(ids.length > 20 && ids.length < 200, `${ids.length} within reach (the course's and the park ride's)`);
  assert.ok(rec.beyondReach > 100, `${rec.beyondReach} farther off stay the city's stand-ins`);
  const cityFile = new URL('city.fcm', SCENE_DIR('embarcadero'));
  if (!existsSync(cityFile)) return t.skip('no exported scene: run node visionos/tools/export-scene.mjs');
  const bytes = readFileSync(cityFile);
  if (scene.files?.['city.fcm'] && scene.files['city.fcm'] !== sha(bytes)) return t.skip('city.fcm on disk is not the one scene.json records');
  // (no wall or roof of the city stands wholly inside Hillstone's site, half a metre in from its edges)
  const city = readFCMesh(bytes), [x0, z0, x1, z1] = rec.left.find((b) => b.id === HILLSTONE).box;
  const inside = (x, z) => x > x0 + 0.5 && x < x1 - 0.5 && z > z0 + 0.5 && z < z1 - 0.5;
  let walls = 0;
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (!/^(facade-|roof-)/.test(city.header.materials[p.material].name)) continue;
    const { positions: P, indices: I } = city.part(p);
    for (let i = 0; i < I.length; i += 3) if ([0, 1, 2].every((k) => inside(P[I[i + k] * 3], P[I[i + k] * 3 + 2]))) walls++;
  }
  assert.equal(walls, 0, "Hillstone's site holds the game's own restaurant, not a city wall");
  const packFile = new URL('scenery.fcm', SCENERY_DIR('embarcadero'));
  if (!existsSync(packFile)) return t.skip('scenery.fcm not captured here');
  const pack = readFCMesh(readFileSync(packFile)), over = new Map(rec.left.map((b) => [b.id, 0]));
  for (const node of pack.header.nodes) for (const p of node.parts) {
    const { positions: P } = pack.part(p);
    for (let v = 0; v < P.length; v += 3) for (const b of rec.left) if (P[v] >= b.box[0] && P[v] <= b.box[2] && P[v + 2] >= b.box[1] && P[v + 2] <= b.box[3]) over.set(b.id, over.get(b.id) + 1);
  }
  for (const [id, n] of over) assert.ok(n > 0, `${id}: the pack draws the game's own model on its site`);
});
