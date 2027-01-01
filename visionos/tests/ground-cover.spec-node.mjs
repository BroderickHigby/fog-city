// The game's grass and scrub on the course's ground: ground-cover.mjs runs the game's own water drop
// and ground cover tint (city/ground-cover.js tintNear) on the slice's tiles and lays out an atlas,
// capture-ground-cover.mjs draws it from straight above with the game's own fc:ground material, and the
// scene lays the cover over the paving, its amount as the game's `cover`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR, coverPart, readTile } from '../tools/export-scene.mjs';
import { readGroundEdits } from '../tools/capture-ground-edits.mjs';
import { groundCuts, cutGround, groundPaints, clipUnderPaint, blendShore, isWaterColour } from '../tools/ground-edits.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readPNG } from '../tools/road-air.mjs';
import { coverLayout, coverUv, COVER, gameRegrade } from '../tools/ground-cover.mjs';
import { readGroundCover, groundCoverStale, GROUND_COVER_FORMAT, GROUND_COVER_FORMAT_VERSION, AMOUNT_SCALE, COVER_EDITS } from '../tools/capture-ground-cover.mjs';

const root = new URL('../../', import.meta.url);
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
const layout = await coverLayout(slice);
const shot = readGroundCover();

test('the cover pictures are the game\'s ground material drawn over this layout, and still current', async () => {
  assert.ok(shot, 'run node visionos/tools/capture-ground-cover.mjs');
  const { record } = shot;
  assert.equal(record.format, GROUND_COVER_FORMAT);
  assert.equal(record.formatVersion, GROUND_COVER_FORMAT_VERSION);
  assert.deepEqual(await groundCoverStale(layout), []);
  assert.match(record.material, /^fc:ground:v3\|.*wf:ground-cover:v4/);
  assert.equal(record.layout.hash, layout.hash);
  assert.deepEqual(record.layout.atlas, layout.atlas);
  assert.equal(record.bareTexels < 0.02 * layout.atlas.width * layout.atlas.height, true, `${record.bareTexels} texels without ground`);
  assert.deepEqual(record.errors, []);
  // (each edit reads out of the game's own text, found there once)
  const source = readFileSync(new URL('waterfront/city/ground-cover.js', root), 'utf8');
  for (const [name, [from]] of Object.entries(COVER_EDITS)) assert.equal(source.split(from).length - 1, 1, `ground-cover.js: ${name}`);
});

test('the layout is the game\'s own tint on the course\'s tiles, every covered cell placed once in the atlas at its texel', async () => {
  // (the other half of city.js tintGround: the Presidio's park tint reaches the Marina's west tiles)
  assert.ok(layout.stats.parked > 1000, `${layout.stats.parked} vertices in the parks' green`);
  assert.equal(layout.tiles.length, slice.render.tiles.length);
  assert.ok(layout.stats.green > 10000, `${layout.stats.green} green vertices`);
  // (on the tiles whose streets the game levels, the ground city.js loadTile redraws on the graded lattice, near the drive
  // as the game draws it: gameRegrade, on the cells regradeCells picks)
  const { regraded } = layout.stats;
  assert.ok(regraded.tiles >= 60 && regraded.tiles === layout.regradedCells.size, `${regraded.tiles} tiles regraded`);
  assert.ok(regraded.added > 8 * regraded.removed && regraded.near > 100000, JSON.stringify(regraded));
  // the places: inside the atlas, none overlapping, each the size its texel gives, even (for the half-size amount)
  const { width, height } = layout.atlas, used = new Uint8Array(width * height);
  for (const s of layout.slots) {
    const side = s.px + 2 * COVER.border;
    assert.equal(s.px, Math.round(s.sizeM / s.texel));
    assert.equal(s.ax % AMOUNT_SCALE, 0); assert.equal(s.ay % AMOUNT_SCALE, 0); assert.equal(side % AMOUNT_SCALE, 0);
    assert.ok(s.ax + side <= width && s.ay + side <= height, s.key);
    for (let j = s.ay; j < s.ay + side; j++) for (let i = s.ax; i < s.ax + side; i++) { assert.equal(used[j * width + i], 0, `${s.key} overlaps`); used[j * width + i] = 1; }
    const rules = s.kind === 'cell' ? COVER.near : COVER.far;
    // (near is rounded to the metre: either side of it)
    assert.ok([s.near - 0.5, s.near + 0.49].map((d) => rules.find(([reach]) => d < reach)?.[1]).includes(s.texel), s.key);
    assert.equal(s.sizeM, s.kind === 'cell' ? COVER.cellM : COVER.blockM);
  }
  // every triangle with a green corner has a place, and its corners' uvs fall inside that place
  let triangles = 0;
  for (const t of layout.tiles) for (let f = 0; f < t.indices.length; f += 3) {
    const c = [t.indices[f], t.indices[f + 1], t.indices[f + 2]];
    if (!c.some((v) => t.green[v])) continue;
    triangles++;
    const x = c.reduce((a, v) => a + t.positions[v * 3], 0) / 3, z = c.reduce((a, v) => a + t.positions[v * 3 + 2], 0) / 3;
    const place = layout.placeOf(x, z);
    assert.ok(place, `${t.name}: ${x}, ${z}`);
    for (const v of c) {
      const [u, w] = coverUv(place, layout.atlas, t.positions[v * 3], t.positions[v * 3 + 2]);
      const px = u * width, py = (1 - w) * height;
      assert.ok(px >= place.ax && px <= place.ax + place.px + 2 * COVER.border && py >= place.ay && py <= place.ay + place.px + 2 * COVER.border, `${t.name} ${v} in ${place.key}`);
    }
  }
  // (the scene's: the same after the shore's blend and the game's cuts into its ground, and without what its paints
  // cover: ground-edits.mjs)
  const edits = readGroundEdits(), cuts = groundCuts(edits.record, edits.files), paints = groundPaints(edits.record, edits.files);
  let drawn = 0, gone = 0, blendedGreen = 0, cutGreen = 0;
  const greenCornered = (g, flags) => { let n = 0; for (let f = 0; f < g.indices.length; f += 3) if (flags[g.indices[f]] || flags[g.indices[f + 1]] || flags[g.indices[f + 2]]) n++; return n; };
  for (const t of layout.tiles) {
    // (the ground as the export reads it: its colours before the game's tint, which the blend reads, and its
    // positions to the export's own precision, which a piece's cut reads)
    // (and on a tile whose streets the game levels, the ground city.js loadTile redraws there, as the export redraws it)
    const { ground: shipped } = await readTile(t.name);
    const cells = layout.regradedCells.get(t.name), graded = cells ? gameRegrade(shipped, layout.fields.get(t.name), cells) : null;
    const ground = graded ? { ...shipped, pos: Float64Array.from(graded.pos), nrm: Float64Array.from(graded.nrm), col: Float64Array.from(graded.col) } : shipped;
    const plain = { pos: ground.pos, nrm: ground.nrm, col: ground.col, indices: t.indices };
    const blend = blendShore(plain, t.green, isWaterColour);
    const blended = blend.ground ?? plain, flags = blend.green ?? t.green;
    const got = cutGround(blended, flags, cuts);
    blendedGreen += greenCornered(blended, flags); cutGreen += greenCornered(got.ground ?? blended, got.green ?? flags);
    const clipped = clipUnderPaint(coverPart(got.ground ?? blended, { ...t, green: got.green ?? flags }, layout), paints);
    drawn += clipped.part.indices.length / 3; gone += clipped.dropped;
  }
  console.log(`ground cover: ${triangles} green-cornered triangles in the layout, ${blendedGreen} after the shore's blend, ${cutGreen} after the cuts, ${drawn} drawn and ${gone} under paint`);
  assert.equal(drawn, scene.city.groundCover.triangles);
  assert.equal(gone, scene.city.groundCover.underPaint);
  // (the shore's blend and the game's cuts add a little to the layout's green; the paints' clip then halves the triangles at
  // their edges, more since today's game paints more of its ground)
  assert.ok(Math.abs(cutGreen - triangles) < 0.2 * triangles, `${cutGreen} after the cuts of ${triangles} green`);
  assert.ok(drawn + gone >= cutGreen && drawn < 1.3 * cutGreen, `${drawn} drawn of ${cutGreen} green after the cuts`);
  // the game's tint itself, on one tile, again: the same green
  const t = layout.tiles.find((x) => x.green.some((g) => g));
  assert.ok(t.green.filter(Boolean).length > 100);
});

test('the amount is the game\'s cover: full on the green, nil on the paving, and the colour picture is the atlas', () => {
  const { record, files } = shot;
  const amount = readPNG(files.get('amount'));
  assert.equal(amount.channels, 1);
  assert.deepEqual([amount.width, amount.height], [layout.atlas.width / AMOUNT_SCALE, layout.atlas.height / AMOUNT_SCALE]);
  const jpeg = files.get('colour');
  assert.deepEqual([jpeg[0], jpeg[1]], [0xff, 0xd8]);
  assert.equal(record.pictures.colour.width, layout.atlas.width);
  const at = (place, x, z) => {
    const [u, w] = coverUv(place, layout.atlas, x, z);
    return amount.px[Math.min(amount.height - 1, Math.floor((1 - w) * amount.height)) * amount.width + Math.min(amount.width - 1, Math.floor(u * amount.width))];
  };
  let full = 0, inner = 0;
  for (const t of layout.tiles) for (let f = 0; f < t.indices.length; f += 3) {
    const c = [t.indices[f], t.indices[f + 1], t.indices[f + 2]];
    if (!c.every((v) => t.green[v])) continue;
    const x = c.reduce((a, v) => a + t.positions[v * 3], 0) / 3, z = c.reduce((a, v) => a + t.positions[v * 3 + 2], 0) / 3;
    inner++; if (at(layout.placeOf(x, z), x, z) > 230) full++;
  }
  assert.ok(full > 0.95 * inner, `${full} of ${inner} green triangles fully covered`);
  // Each place against the cover its ground's colours give (fcGroundCover's chroma and green, on the
  // colours as the triangles blend them), at the amount's texels: a picture drawn from the wrong ground,
  // turned or shifted, is far off; the few places off are where the game's own pictures of the wharf,
  // Pier 39 and the Ferry Building's plaza paint over the ground. (Since Dec 24 the game ends the grass at
  // a frayed line where the cover ramps between grass and bare ground: `cover = mix( cover, edge, min( 1.0,
  // mixed * 3.0 ) )`, `mixed` = 4 cover (1 - cover) and `edge` the line, 0 or 1 but for a pixel's softness.
  // So on the ramp the amount may be anything from cover (1 - w) to cover (1 - w) + w, w = min(1, 3 mixed):
  // a texel is off by how far it falls outside that.)
  const chroma = (r, g, b) => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b); return (hi - lo) / Math.max(hi, 1e-3); };
  const step = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const near = new Map();
  for (const t of layout.tiles) for (let f = 0; f < t.indices.length; f += 3) {
    const corners = [t.indices[f], t.indices[f + 1], t.indices[f + 2]].map((v) => [t.positions[v * 3], t.positions[v * 3 + 2], ...t.colours.subarray(v * 4, v * 4 + 3)]);
    const key = `${Math.floor(corners.reduce((a, q) => a + q[0], 0) / 30)},${Math.floor(corners.reduce((a, q) => a + q[1], 0) / 30)}`;
    (near.get(key) ?? near.set(key, []).get(key)).push(corners);
  }
  const coverAt = (x, z) => {
    const i = Math.floor(x / 10), j = Math.floor(z / 10);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const [[x0, z0, ...c0], [x1, z1, ...c1], [x2, z2, ...c2]] of near.get(`${i + di},${j + dj}`) ?? []) {
      const d = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2);
      const a = ((z1 - z2) * (x - x2) + (x2 - x1) * (z - z2)) / d, b = ((z2 - z0) * (x - x2) + (x0 - x2) * (z - z2)) / d, e = 1 - a - b;
      if (a < -1e-6 || b < -1e-6 || e < -1e-6) continue;
      const [r, g, bl] = [0, 1, 2].map((k) => a * c0[k] + b * c1[k] + e * c2[k]);
      return step(0.22, 0.42, chroma(r, g, bl)) * step(0, 0.02, g - Math.max(r, bl));
    }
    return 0;
  };
  const offBy = (a, cover) => {
    const w = Math.min(1, 12 * cover * (1 - cover)), lo = cover * (1 - w);
    return Math.max(0, lo - a, a - (lo + w));
  };
  let off = 0, sum = 0, n = 0;
  for (const s of layout.slots) {
    const side = s.px / AMOUNT_SCALE, ax = (s.ax + COVER.border) / AMOUNT_SCALE, ay = (s.ay + COVER.border) / AMOUNT_SCALE, span = s.texel * AMOUNT_SCALE;
    let e = 0;
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) e += offBy(amount.px[(ay + j) * amount.width + ax + i] / 255, coverAt(s.x0 + (i + 0.5) * span, s.z0 + (j + 0.5) * span));
    sum += e; n += side * side;
    if (e / (side * side) > 20 / 255) off++;
  }
  assert.ok(off < 0.01 * layout.slots.length, `${off} of ${layout.slots.length} places off`);
  assert.ok(sum / n < 6 / 255, `${(sum / n * 255).toFixed(1)} off on average`);
});

test('the scene lays the cover over the city\'s ground in its chunks, blended by the amount, lifted off the paving', () => {
  const g = scene.city.groundCover;
  assert.equal(g.layout, layout.hash);
  assert.equal(g.liftM, COVER.liftM);
  assert.deepEqual(g.atlas, [layout.atlas.width, layout.atlas.height]);
  assert.deepEqual(g.pictures, Object.fromEntries(Object.entries(shot.record.pictures).map(([k, f]) => [k, f.sha256])));
  const file = readFCMesh(readFileSync(new URL(scene.city.file, SCENE_DIR('embarcadero'))));
  const m = file.header.materials.findIndex((x) => x.name === 'ground-cover');
  assert.ok(m >= 0);
  const mat = file.header.materials[m];
  assert.equal(mat.alpha, 'blend'); assert.equal(mat.wrap, 'clamp'); assert.equal(mat.metallic, 0);
  assert.equal(file.header.images[mat.baseTex].mime, 'image/jpeg');
  assert.deepEqual(file.image(mat.baseTex), shot.files.get('colour'));
  assert.deepEqual(file.image(mat.opacityTex), shot.files.get('amount'));
  let triangles = 0;
  for (const node of file.header.nodes) for (const p of node.parts) {
    if (p.material !== m) continue;
    assert.match(node.name, /^chunk_-?\d+_-?\d+$/);
    const part = file.part(p);
    triangles += part.indices.length / 3;
    for (const u of part.uvs) assert.ok(u >= 0 && u <= 1);
  }
  assert.equal(triangles, g.triangles);
});
