// The game's own edits to its ground along the course: capture-ground-edits.mjs draws the game's
// fc:ground material (with every waterfront edit) over each edited place and reads out where it cuts the
// ground away and what it paints over it; the scene cuts its lattice there (ground-edits.mjs cutGround)
// and lays the paints over it, cut out by how much the game paints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readPNG } from '../tools/road-air.mjs';
import { readGroundEdits, groundEditsStale, areaSize, EDITS, EDIT_AREAS, GROUND_EDITS_FORMAT, GROUND_EDITS_FORMAT_VERSION } from '../tools/capture-ground-edits.mjs';
import { groundCuts, cutGround, groundPaints, blendShore, isWaterColour, CUT_SPLITS, PAINT_LIFT_M, PAINT_CUTOFF } from '../tools/ground-edits.mjs';

const root = new URL('../../', import.meta.url);
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
const shot = readGroundEdits();
const source = (f) => readFileSync(new URL(f, root), 'utf8');
const linear = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

test('the edit pictures are the game\'s ground material drawn over its edited places, and still current', () => {
  assert.ok(shot, 'run node visionos/tools/capture-ground-edits.mjs');
  const { record } = shot;
  assert.equal(record.format, GROUND_EDITS_FORMAT);
  assert.equal(record.formatVersion, GROUND_EDITS_FORMAT_VERSION);
  assert.deepEqual(groundEditsStale(), []);
  assert.deepEqual(record.errors, []);
  // (the material with every edit surface.js makes to it, in the order it makes them)
  assert.match(record.material, /^fc:ground:v2\|wf:pier-half-paving\|fort-point-naip-1\|rincon-path-false\|pier27-survey-paving\|fishermans-wharf\|torpedo-wharf-water\|/);
  const surface = source('waterfront/city/surface.js');
  const order = ['installPierHalfPaving(shared.ground)', 'installFortPointCover(shared.ground)', 'installRinconPaving(shared.ground)', 'installPlazaPaving(shared.ground)', 'trimWharfTerrain(shared.ground)', 'openWharfWater(shared.ground)'];
  const at = order.map((s) => surface.indexOf(s));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `surface.js installs ${order.join(', ')} in that order`);
  // (the capture's colour is set just before the first paint, Pier ½'s, found in its own text once)
  assert.equal(source('waterfront/city/pier-half-paving.js').split(EDITS.base[0]).length - 1, 1);
  assert.deepEqual(record.areas.map((a) => a.id), EDIT_AREAS.map((a) => a.id));
  for (const a of record.areas) {
    const { width, height } = areaSize(a);
    assert.deepEqual([a.width, a.height], [width, height], a.id);
    for (const f of Object.values(a.pictures)) assert.ok(shot.files.get(f.file), f.file);
  }
});

test('the cuts are the game\'s surveyed shorelines: its own mask, read as its shader reads it', () => {
  // shore.js: three boxes share the mask at 2 px a metre, each its own channel, sampled with the GPU's
  // filter at (uv.x, 1 - uv.y) of a picture uploaded with its rows flipped (row 0 at the box's north edge)
  const shore = source('waterfront/fishermans-wharf/shore.js');
  const boxes = [
    { id: 'north-piers', channel: 1, box: [-352, -563, 122, -95], text: 'wharfXZ.x > -352. && wharfXZ.x < 122. && wharfXZ.y > -563. && wharfXZ.y < -95.' },
    { id: 'fishermans-wharf', channel: 0, box: [-2580, -1840, -1645, -1300], text: 'wharfXZ.x > -2580. && wharfXZ.x < -1645. && wharfXZ.y > -1840. && wharfXZ.y < -1300.' },
    { id: 'fishermans-wharf', channel: 2, box: [-1645, -1840, -1177, -1340], text: 'wharfXZ.x >= -1645. && wharfXZ.x < -1177. && wharfXZ.y > -1840. && wharfXZ.y < -1340.' },
  ];
  const mask = readPNG(readFileSync(new URL('waterfront/fishermans-wharf/shore-mask.png', root)));
  assert.deepEqual([mask.width, mask.height, mask.channels], [1870, 1080, 3]);
  const maskAt = (channel, u, v) => {
    const fx = Math.min(Math.max(u - 0.5, 0), mask.width - 1), fy = Math.min(Math.max(v - 0.5, 0), mask.height - 1);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(x0 + 1, mask.width - 1), y1 = Math.min(y0 + 1, mask.height - 1), tx = fx - x0, ty = fy - y0;
    const p = (x, y) => mask.px[(y * mask.width + x) * 3 + channel];
    return ((p(x0, y0) * (1 - tx) + p(x1, y0) * tx) * (1 - ty) + (p(x0, y1) * (1 - tx) + p(x1, y1) * tx) * ty) / 255;
  };
  const cuts = groundCuts(shot.record, shot.files);
  for (const b of boxes) {
    assert.ok(shore.includes(b.text), `shore.js: ${b.text}`);
    const [x0, z0, x1, z1] = b.box;
    let agree = 0, n = 0, wet = 0;
    // (texel centres of the capture, inset half a metre from the box's edge, where the bilinear filter blends the box's outside in)
    for (let z = z0 + 0.75; z < z1 - 0.5; z += 1.5) for (let x = x0 + 0.75; x < x1 - 0.5; x += 1.5) {
      const game = maskAt(b.channel, 2 * (x - x0), 2 * (z - z0)) >= 0.5, drawn = cuts.drawn(x, z) >= 0.5;
      n++; if (game === drawn) agree++; if (!game) wet++;
    }
    assert.ok(wet > 0.2 * n, `${b.id} ${b.channel}: ${wet} of ${n} wet`);
    assert.ok(agree > 0.995 * n, `${b.id} ${b.channel}: the capture agrees with the mask at ${agree} of ${n}`);
  }
  // the basin north of the Ferry Building, past the seawall, is cut; the seawall's paving is not
  assert.ok(cuts.drawn(-66.4, -99.7) < 0.5);
  assert.ok(cuts.drawn(-78, -100) > 0.5);
  // outside every box the game draws its ground
  assert.equal(cuts.drawn(0, 0), 1);
});

test('the paints are the game\'s: Pier ½\'s concrete panels, Pier 27\'s plaza, Rincon\'s pavers', () => {
  const paints = groundPaints(shot.record, shot.files);
  assert.deepEqual(paints.map((p) => p.area.id), ['rincon', 'pier-half', 'pier-27']);
  const half = shot.record.areas.find((a) => a.id === 'pier-half');
  // (pier-half-paving.js: roughness 0.94; its colour vec3(0.427, 0.297, 0.177) times a tone about 1)
  assert.ok(Math.abs(half.roughness - 0.94) < 0.005, `${half.roughness}`);
  const colour = Buffer.from(shot.files.get(half.pictures.colour.file));
  assert.deepEqual([colour[0], colour[1]], [0xff, 0xd8]);
  const alpha = readPNG(shot.files.get(half.pictures.alpha.file));
  // the panels' middle: along the seawall from (-85.71, -103.46), 7 m along and 1 m out, fully painted
  const s = [34.4 / Math.hypot(34.4, 47.2), 47.2 / Math.hypot(34.4, 47.2)], b = [s[1], -s[0]];
  const mid = [-85.71 + 7 * s[0] + 1 * b[0], -103.46 + 7 * s[1] + 1 * b[1]];
  const p = paints.find((q) => q.area.id === 'pier-half');
  assert.ok(p.at(...mid) > 0.99);
  // and a 3 m out from its far end: not painted
  assert.ok(p.at(-85.71 + 40 * s[0], -103.46 + 40 * s[1]) < 0.01);
  assert.ok(source('waterfront/city/pier-half-paving.js').includes('diffuseColor.rgb = vec3(0.427, 0.297, 0.177) * tone * (1.0 - 0.61 * joint);'));
  assert.ok(alpha.px.some((v) => v === 255));
  const plaza = shot.record.areas.find((a) => a.id === 'pier-27');
  assert.ok(plaza.paintedShare > 0.2, `${plaza.paintedShare} of Pier 27's window painted`);
});

test('the scene cuts the ground where the game does, and lays the paints over it, cut out', () => {
  const g = scene.city.groundEdits;
  assert.ok(g, 'run node visionos/tools/export-scene.mjs');
  assert.equal(g.splits, CUT_SPLITS);
  assert.equal(g.paintLiftM, PAINT_LIFT_M);
  assert.equal(g.paintCutoff, PAINT_CUTOFF);
  assert.ok(g.dropped > 100 && g.split > 50 && g.pieces > g.split, JSON.stringify(g));
  assert.deepEqual(g.pictures, Object.fromEntries(shot.record.areas.flatMap((a) => Object.values(a.pictures).map((f) => [f.file, f.sha256]))));
  const file = readFCMesh(readFileSync(new URL(scene.city.file, SCENE_DIR('embarcadero'))));
  const mats = file.header.materials;
  // the ground's triangles over the basin north of the Ferry Building: none where the game shows water
  const ground = new Set(mats.map((m, i) => (/^ground-\d+$/.test(m.name) ? i : -1)).filter((i) => i >= 0));
  const covers = (part, x, z) => {
    for (let f = 0; f < part.indices.length; f += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [part.positions[part.indices[f + k] * 3], part.positions[part.indices[f + k] * 3 + 2]]);
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / d, l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / d;
      if (l1 >= 0 && l2 >= 0 && l1 + l2 <= 1) return true;
    }
    return false;
  };
  const chunk = file.header.nodes.find((n) => n.name === 'chunk_-1_-1');
  assert.ok(chunk);
  const groundParts = chunk.parts.filter((p) => ground.has(p.material)).map((p) => file.part(p));
  assert.equal(groundParts.some((part) => covers(part, -66.4, -99.7)), false, 'ground over the basin');
  assert.equal(groundParts.some((part) => covers(part, -78, -100)), true, 'ground on the seawall');
  // the paints: cut-outs of the game's pictures, a little over the ground
  for (const a of shot.record.areas.filter((x) => x.carry.includes('paint'))) {
    const i = mats.findIndex((m) => m.name === `ground-paint-${a.id}`);
    assert.ok(i >= 0, a.id);
    const m = mats[i];
    assert.equal(m.alpha, 'mask'); assert.equal(m.cutoff, PAINT_CUTOFF); assert.equal(m.wrap, 'clamp');
    assert.equal(m.roughness, a.roughness);
    assert.deepEqual(file.image(m.baseTex), shot.files.get(a.pictures.colour.file));
    assert.deepEqual(file.image(m.opacityTex), shot.files.get(a.pictures.alpha.file));
    let triangles = 0;
    for (const node of file.header.nodes) for (const p of node.parts) if (p.material === i) triangles += file.part(p).indices.length / 3;
    assert.equal(triangles, g.areas.find((x) => x.id === a.id).triangles);
    assert.ok(triangles > 10, `${a.id}: ${triangles} triangles`);
  }
  // Pier ½'s paint lies over the seawall's ground at the panels' middle
  const half = mats.findIndex((m) => m.name === 'ground-paint-pier-half');
  const halfParts = chunk.parts.filter((p) => p.material === half).map((p) => file.part(p));
  assert.ok(halfParts.some((part) => covers(part, -78, -100)));
});

test('a cut keeps the ground\'s colours and its grass\'s flags on the pieces it makes', () => {
  // one 10 m lattice square across the basin's seawall, cut by the game's own mask
  const cuts = groundCuts(shot.record, shot.files);
  const pos = new Float32Array([-80, 2, -110, -70, 2, -110, -70, 2, -100, -80, 2, -100]);
  const nrm = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const col = new Float32Array([0.5, 0.5, 0.5, 1, 0.4, 0.4, 0.4, 1, 0.3, 0.3, 0.3, 1, 0.2, 0.2, 0.2, 1]);
  const got = cutGround({ pos, nrm, col, indices: [0, 1, 2, 0, 2, 3] }, [1, 0, 0, 0], cuts);
  assert.ok(got.ground, 'the cut reaches the square');
  const { ground, green } = got;
  assert.equal(green.length, ground.pos.length / 3);
  assert.ok(got.stats.split >= 1);
  // every new corner wears its parent's first corner's colour and the parent's grass, at the ground's height
  for (let v = 4; v < ground.pos.length / 3; v++) {
    assert.equal(ground.pos[v * 3 + 1], 2);
    assert.ok([0.5, 0.3].some((c) => Math.abs(ground.col[v * 4] - c) < 1e-6));
    assert.equal(green[v], 1);
  }
  // and no kept piece's middle is where the game cuts
  for (let f = 0; f < ground.indices.length; f += 3) {
    const [x, z] = [0, 2].map((k) => (ground.pos[ground.indices[f] * 3 + k] + ground.pos[ground.indices[f + 1] * 3 + k] + ground.pos[ground.indices[f + 2] * 3 + k]) / 3);
    assert.ok(cuts.drawn(x, z) >= 0.5, `${x}, ${z}`);
  }
});

test('the shore\'s colours blend across a triangle as the game\'s vertex colours do', () => {
  // sand at two corners, the water's blue at the third: the triangle cut where the game's fade is
  // half-way, sand on one side and blue on the other (each piece the corner colour nearest the blend)
  const sand = [0.5, 0.46, 0.37], wetSand = [0.42, 0.4, 0.33], blue = [0.11, 0.2, 0.24];
  assert.ok(isWaterColour(blue) && !isWaterColour(sand) && !isWaterColour(wetSand));
  const pos = new Float32Array([0, 0.3, 0, 10, 0.3, 0, 0, 0, 10]);
  const nrm = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const pieceOf = (ground, f) => {
    const v = ground.indices.slice(f, f + 3), p = (i, k) => ground.pos[v[i] * 3 + k];
    const area = Math.abs((p(1, 0) - p(0, 0)) * (p(2, 2) - p(0, 2)) - (p(2, 0) - p(0, 0)) * (p(1, 2) - p(0, 2))) / 2;
    return { v, area, x: (p(0, 0) + p(1, 0) + p(2, 0)) / 3, z: (p(0, 2) + p(1, 2) + p(2, 2)) / 3, c: [0, 1, 2].map((k) => ground.col[v[0] * 4 + k]) };
  };
  const nearest = (blend, colours) => colours.reduce((a, b) => (a.reduce((s, e, k) => s + (e - blend[k]) ** 2, 0) <= b.reduce((s, e, k) => s + (e - blend[k]) ** 2, 0) ? a : b));
  for (const corners of [[sand, sand, blue], [sand, wetSand, blue]]) {
    const col = new Float32Array(corners.flatMap((c) => [...c, 1]));
    const got = blendShore({ pos, nrm, col, indices: [0, 1, 2] }, [0, 1, 0], isWaterColour);
    assert.equal(got.blended, 1);
    const { ground, green } = got, count = ground.indices.length / 3;
    assert.equal(count, got.pieces);
    assert.ok(count >= 3 && count <= 7, `${count} pieces`);
    assert.equal(green.length, ground.pos.length / 3);
    let area = 0, blueArea = 0;
    for (let f = 0; f < ground.indices.length; f += 3) {
      const piece = pieceOf(ground, f);
      // (a piece's corners share its colour, one of the parent's corners'; at its middle, that is the
      // corner colour nearest the game's blend there: weights 1 - x/10 - z/10, x/10, z/10)
      for (const k of [0, 1, 2]) assert.equal(ground.col[piece.v[0] * 4 + k], ground.col[piece.v[1] * 4 + k]);
      const w = [1 - piece.x / 10 - piece.z / 10, piece.x / 10, piece.z / 10];
      const blend = [0, 1, 2].map((k) => corners[0][k] * w[0] + corners[1][k] * w[1] + corners[2][k] * w[2]);
      const want = nearest(blend, corners);
      for (const k of [0, 1, 2]) assert.ok(Math.abs(piece.c[k] - want[k]) < 1e-6, `piece at ${piece.x.toFixed(2)},${piece.z.toFixed(2)}: ${piece.c} not ${want}`);
      assert.equal(green[piece.v[0]], 1);
      area += piece.area; if (isWaterColour(piece.c)) blueArea += piece.area;
    }
    assert.ok(Math.abs(area - 50) < 1e-3, `area ${area}`);
    // (between sand and blue alone, the half-way line: blue past z 5, a quarter of the triangle)
    if (corners[1] === sand) { assert.equal(count, 3); assert.ok(Math.abs(blueArea - 12.5) < 1e-3, `blue ${blueArea}`); }
  }
  // all out of the water's colours: left as it is
  assert.equal(blendShore({ pos, nrm, col: new Float32Array([...sand, 1, ...sand, 1, ...wetSand, 1]), indices: [0, 1, 2] }, null, isWaterColour).ground, null);
  const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
  const { tiles, triangles, pieces } = scene.city.shoreBlend;
  assert.ok(tiles > 5 && triangles > 100 && pieces >= triangles * 2 && pieces <= triangles * 7, JSON.stringify(scene.city.shoreBlend));
});
