// Golden Gate Park's own ground along the park ride (Park Presidio Bypass Dr, Crossover Dr, MLK Dr):
// capture-park-ground.mjs draws each of the game's park patches (golden-gate-park/index.js) with its own
// park ground material (ggp-ground/ground-material.js) from straight above, in 50 m blocks at a texel
// by how near the ride comes, both looks (the drawn lawn and the graded aerial) mixed as the game mixes
// them by distance, and keeps the patch's own lattice; the scene lays each patch's triangles over the
// ground in the city's chunks with its atlas, cut out by the aerial's outline as the game's alphaTest.
// The park's edges, the game's dressing of its strips (walks and verges) and its drives' shoulders, are
// made by the game's own kerbs.js (park-edges.mjs) and drawn the same way in 10 m blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readPNG } from '../tools/road-air.mjs';
import {
  readParkGround, parkStale, patchLinesMoved, parkBlocks, packAtlas, bleed, PARK_FORMAT, PARK_FORMAT_VERSION, PARK_EDITS,
  PARK_CUTOFF, BORDER, ATLAS_W, BLOCK_TEXELS, edgeBlocks, EDGE_FAMILIES, FACE_SWATCH, BAND_SWATCH, recordJson,
} from '../tools/capture-park-ground.mjs';
import { parkEdges, edgeHash, gridPieces, bandSplit, KERB_BAND_M } from '../tools/park-edges.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
const shot = readParkGround();
// (since 2026-12-24 the game's ride after the opening race goes to Fort Point, marina-fare.mjs, and the drive reaches no
// part of the park: the record says so, and the tests of what would be drawn there have nothing to look at)
const NONE = shot?.record.none ? `nothing to draw: ${shot.record.none}` : false;

/** A JPEG's size, from its frame header. */
function jpegSize(bytes) {
  for (let o = 2; o < bytes.length;) {
    const marker = bytes[o + 1], length = bytes.readUInt16BE(o + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return [bytes.readUInt16BE(o + 7), bytes.readUInt16BE(o + 5)];
    o += 2 + length;
  }
  throw new Error('no JPEG frame header');
}

test('a drive that reaches no part of the park draws none of it, and the record and the scene say so', { skip: NONE ? false : 'the drive reaches the park' }, async () => {
  assert.deepEqual(patchLinesMoved(), []);
  assert.deepEqual(parkStale(), []);
  assert.deepEqual(parkBlocks(slice), []);
  const made = await parkEdges(slice);
  assert.deepEqual([made.dressed, made.chunks.size, made.tiles], [0, 0, 0]);
  assert.equal(edgeHash(made), shot.record.edges.hash);
  assert.deepEqual([shot.record.sites, shot.record.geometry, shot.geometry], [[], null, []]);
  assert.deepEqual(scene.city.parkGround, { source: shot.record.source, none: shot.record.none });
  assert.equal(scene.sideCurbs.parkDressing.chunks, 0);
});

test('the park pictures are the game\'s own patches drawn with its park ground material, and still current', { skip: NONE }, () => {
  assert.ok(shot, 'run node visionos/tools/capture-park-ground.mjs');
  const { record } = shot;
  assert.equal(record.format, PARK_FORMAT);
  assert.equal(record.formatVersion, PARK_FORMAT_VERSION);
  assert.deepEqual(patchLinesMoved(), []);
  assert.deepEqual(parkStale(), []);
  // (each edit reads out of the game's own shader text, found there once)
  const shader = read('waterfront/ggp-ground/ground-material.js');
  for (const [name, [from]] of Object.entries(PARK_EDITS)) assert.equal(shader.split(from).length - 1, 1, `ground-material.js: ${name}`);
  // the patches over the slice's tiles, each block of them kept where its outline covers some of it
  const planned = parkBlocks(slice);
  assert.deepEqual(record.sites.map((s) => s.id), planned.map((p) => p.id).filter((id) => record.sites.some((s) => s.id === id)));
  assert.ok(['park2', 'park3', 'park4'].every((id) => record.sites.some((s) => s.id === id)), 'the patches the ride crosses');
  for (const rec of record.sites) {
    const plan = planned.find((p) => p.id === rec.id);
    assert.deepEqual(rec.bounds, plan.bounds);
    assert.ok(rec.blocks.length > 0 && rec.blocks.length <= plan.blocks.length, rec.id);
    for (const b of rec.blocks) {
      const p = plan.blocks.find((q) => q.bounds.join() === b.bounds.join());
      assert.ok(p, `${rec.id}: block ${b.bounds}`);
      assert.equal(b.texel, p.texel);
      assert.equal(b.texel, BLOCK_TEXELS.find(([m]) => p.dMin < m)[1]);
    }
    // (the blocks packed as packAtlas packs them, each with its border, none over another)
    const atlas = packAtlas(rec.blocks);
    assert.deepEqual([rec.atlas.width, rec.atlas.height], [ATLAS_W, atlas.height]);
    rec.blocks.forEach((b, n) => assert.deepEqual(b.at, [atlas.places[n].x + BORDER, atlas.places[n].y + BORDER]));
    const used = new Uint8Array(ATLAS_W * atlas.height);
    for (const p of atlas.places) for (let j = p.y; j < p.y + p.h; j++) for (let i = p.x; i < p.x + p.w; i++) {
      assert.equal(used[j * ATLAS_W + i], 0, `${rec.id}: blocks overlap at ${i}, ${j}`);
      used[j * ATLAS_W + i] = 1;
    }
    // (the drawn lawn is not the photograph: the park's mask reached the GPU when the lawn was drawn)
    if (rec.looksApart !== null) assert.ok(rec.looksApart > 8, `${rec.id}: the lawn and the aerial ${rec.looksApart} levels apart`);
    assert.deepEqual(jpegSize(shot.files.get(rec.colour.file)), [rec.atlas.width, rec.atlas.height], `${rec.id}: colour`);
    const alpha = readPNG(shot.files.get(rec.alpha.file));
    assert.deepEqual([alpha.width, alpha.height, alpha.channels], [rec.atlas.width, rec.atlas.height, 1], `${rec.id}: alpha`);
  }
});

test('near the ride the park is the game\'s drawn lawn: green, with its paths, cut out where its roads run', { skip: NONE }, () => {
  let lawn = 0, covered = 0, cut = 0, all = 0;
  for (const rec of shot.record.sites) {
    const alpha = readPNG(shot.files.get(rec.alpha.file));
    for (const b of rec.blocks.filter((q) => q.texel === BLOCK_TEXELS[0][1])) {
      const n = Math.round((b.bounds[2] - b.bounds[0]) / b.texel), m = Math.round((b.bounds[3] - b.bounds[1]) / b.texel);
      for (let j = 0; j < m; j += 4) for (let i = 0; i < n; i += 4) {
        all++;
        if (alpha.px[(b.at[1] + j) * alpha.width + b.at[0] + i] >= PARK_CUTOFF * 255) covered++; else cut++;
      }
    }
    lawn += rec.blocks.filter((q) => q.dMin < 40).length;
  }
  // (the ride's own roads are cut out of the outline: the game draws them over the park)
  assert.ok(lawn > 50, `${lawn} blocks within 40 m of the ride`);
  assert.ok(cut > 0.05 * all && covered > 0.5 * all, `${covered} covered, ${cut} cut of ${all} texels by the ride`);
});

test('bleed fills the colour under the cut-out from the lawn round it, so filtering never shows the aerial\'s hidden blocks', () => {
  const rgb = Buffer.from([10, 10, 10, 200, 0, 0, 20, 20, 20, 0, 0, 0]), alpha = Buffer.from([255, 0, 255, 0]);
  bleed(rgb, alpha, 2, 2);
  assert.deepEqual([...rgb], [10, 10, 10, 15, 15, 15, 20, 20, 20, 15, 15, 15]);
});

test('each patch\'s mesh is the game\'s 10 m lattice, lifted over the ground as index.js lifts it', { skip: NONE }, () => {
  const tiles = new Map(slice.tiles.map((t) => [`${t.ix},${t.iz}`, t.ground]));
  const groundAt = (x, z) => {
    for (const [di, dj] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const g = tiles.get(`${Math.floor(x / 500) + di},${Math.floor(z / 500) + dj}`);
      if (!g) continue;
      const i = Math.round((x - g.x0) / g.cellSizeM), j = Math.round((z - g.z0) / g.cellSizeM);
      if (i >= 0 && j >= 0 && i < g.nx && j < g.nz) return g.heights[j * g.nx + i];
    }
    return null;
  };
  let on = 0, measured = 0;
  for (const rec of shot.record.sites) {
    const geo = shot.geometry.find((g) => g.id === rec.id), P = geo.positions;
    assert.ok(geo.indices.length > 0, rec.id);
    for (let v = 0; v < P.length / 3; v++) {
      const x = P[v * 3], z = P[v * 3 + 2];
      assert.ok(Math.abs(x / 10 - Math.round(x / 10)) < 1e-3 && Math.abs(z / 10 - Math.round(z / 10)) < 1e-3, `${rec.id}: vertex off the lattice at ${x}, ${z}`);
      const g = groundAt(x, z);
      if (g === null) continue;
      measured++;
      if (Math.abs(P[v * 3 + 1] - rec.lift - g) < 0.02) on++;
    }
  }
  assert.ok(measured > 10000 && on > 0.95 * measured, `${on} of ${measured} vertices at their lift over the slice's ground`);
});

test('the scene lays each patch\'s outlined triangles in the city\'s chunks with its atlas, cut out at the game\'s alpha test', { skip: NONE }, () => {
  const c = scene.city.parkGround;
  assert.equal(c.cutoff, PARK_CUTOFF);
  assert.deepEqual(c.pictures, Object.fromEntries(shot.record.sites.flatMap((r) => [[r.colour.file, r.colour.sha256], [r.alpha.file, r.alpha.sha256]])));
  assert.equal(c.geometry, shot.record.geometry.sha256);
  const file = readFCMesh(readFileSync(new URL(scene.city.file, SCENE_DIR('embarcadero'))));
  let total = 0;
  for (const rec of shot.record.sites) {
    const s = c.sites.find((x) => x.id === rec.id);
    const m = file.header.materials.findIndex((x) => x.name === `park-${rec.id}`);
    if (!s.triangles) { assert.equal(m, -1, rec.id); continue; }
    assert.ok(m >= 0, rec.id);
    const mat = file.header.materials[m];
    // (ground-material.js: a MeshStandardMaterial, roughness 1, the aerial's outline tested at 0.18)
    assert.equal(mat.alpha, 'mask'); assert.equal(mat.cutoff, PARK_CUTOFF); assert.equal(mat.wrap, 'clamp');
    assert.equal(mat.roughness, 1); assert.equal(mat.metallic, 0);
    assert.equal(file.header.images[mat.baseTex].mime, 'image/jpeg');
    assert.deepEqual(file.image(mat.baseTex), shot.files.get(rec.colour.file));
    assert.deepEqual(file.image(mat.opacityTex), shot.files.get(rec.alpha.file));
    const alpha = readPNG(shot.files.get(rec.alpha.file)), { width: W, height: H } = rec.atlas;
    let triangles = 0;
    for (const node of file.header.nodes) for (const p of node.parts) {
      if (p.material !== m) continue;
      assert.match(node.name, /^chunk_-?\d+_-?\d+$/);
      const part = file.part(p);
      triangles += part.indices.length / 3;
      for (let t = 0; t < part.indices.length; t += 3) {
        const v = [0, 1, 2].map((k) => part.indices[t + k]);
        const x = v.reduce((a, q) => a + part.positions[q * 3], 0) / 3, z = v.reduce((a, q) => a + part.positions[q * 3 + 2], 0) / 3;
        const b = rec.blocks.find((q) => x >= q.bounds[0] && x < q.bounds[2] && z >= q.bounds[1] && z < q.bounds[3]);
        assert.ok(b, `${rec.id}: a triangle in no kept block at ${x}, ${z}`);
        // (each corner's uv its place in the block's texels in the atlas, rows from the north)
        for (const q of v) {
          const px = part.positions[q * 3], pz = part.positions[q * 3 + 2];
          assert.ok(Math.abs(part.uvs[q * 2] * W - (b.at[0] + (px - b.bounds[0]) / b.texel)) < 0.01, `${rec.id}: u at ${px}, ${pz}`);
          assert.ok(Math.abs((1 - part.uvs[q * 2 + 1]) * H - (b.at[1] + (pz - b.bounds[1]) / b.texel)) < 0.01, `${rec.id}: v at ${px}, ${pz}`);
        }
        // (and some of the outline under it: the middle's texel or one round it at the test or over)
        const ci = Math.floor(b.at[0] + (x - b.bounds[0]) / b.texel), cj = Math.floor(b.at[1] + (z - b.bounds[1]) / b.texel);
        const span = Math.ceil(10 / b.texel) + 1;
        let any = false;
        for (let j = Math.max(0, cj - span); j <= Math.min(H - 1, cj + span) && !any; j++)
          for (let i = Math.max(0, ci - span); i <= Math.min(W - 1, ci + span); i++) if (alpha.px[j * alpha.width + i] >= PARK_CUTOFF * 255) { any = true; break; }
        assert.ok(any, `${rec.id}: a triangle with none of the outline at ${x}, ${z}`);
      }
    }
    assert.equal(s.triangles, triangles, rec.id);
    total += triangles;
  }
  assert.ok(total > 20000, `${total} park ground triangles`);
});

test('the park\'s edges are the game\'s own dressing of its strips and its drives\' shoulders (park-edges.mjs runs its kerbs.js), pictured in its shaders', { skip: NONE }, async () => {
  const edges = shot.record.edges;
  assert.ok(edges, 'run node visionos/tools/capture-park-ground.mjs');
  const made = await parkEdges(slice);
  // (the shapes the pictures were drawn on are the ones the game makes now)
  assert.equal(edgeHash(made), edges.hash);
  assert.equal(made.dressed, edges.dressed);
  assert.ok(made.dressed > 2000 && made.chunks.size > 50 && made.tiles > 10, `${made.dressed} segments, ${made.chunks.size} chunks, ${made.tiles} tiles`);
  const plan = edgeBlocks(slice, made);
  // (each block's pieces' area from above, m²: a block the drawing covers nowhere holds only slivers the
  // cut at its lines leaves, under a fifth of a texel across: 5, 48 and 39 such of 1,138, 2,278 and 2,223)
  const lists = { shoulders: [[made.shoulders, null]], verges: [...made.chunks.values()].map((c) => [c.verges, null]), walks: [...made.chunks.values()].map((c) => [bandSplit(c.walks).rest, null]) };
  const slivers = (family) => {
    const area = new Map();
    for (const [g, only] of lists[family]) for (const { i, j, corners: c } of gridPieces(g, edges.blockM, only)) {
      let a = 0;
      for (let n = 1; n + 1 < c.length; n++) a += ((c[n][0] - c[0][0]) * (c[n + 1][2] - c[0][2]) - (c[n][2] - c[0][2]) * (c[n + 1][0] - c[0][0])) / 2;
      area.set(i + ',' + j, (area.get(i + ',' + j) ?? 0) + Math.abs(a));
    }
    return [...area.values()].filter((a) => a < 0.2).length;
  };
  for (const [family, material] of Object.entries(EDGE_FAMILIES)) {
    const rec = edges.families[family];
    assert.equal(rec.material, material);
    assert.deepEqual(rec.blocks.map((b) => b.key), plan[family].map((b) => b.key), family);
    rec.blocks.forEach((b, n) => { assert.deepEqual(b.bounds, plan[family][n].bounds); assert.equal(b.texel, plan[family][n].texel); });
    // (packed as packAtlas packs them, the face's and the band's swatches last among the walks')
    const all = [...rec.blocks, ...(rec.face ? [rec.face, rec.band] : [])], atlas = packAtlas(all);
    assert.deepEqual([rec.atlas.width, rec.atlas.height], [ATLAS_W, atlas.height], family);
    all.forEach((b, n) => assert.deepEqual(b.at, [atlas.places[n].x + BORDER, atlas.places[n].y + BORDER], `${family} ${b.key}`));
    assert.deepEqual(jpegSize(shot.files.get(rec.colour.file)), [rec.atlas.width, rec.atlas.height], family);
    // (none with more to draw than a hand's breadth is missed)
    const thin = slivers(family);
    assert.ok(rec.empty <= thin && rec.empty < 0.03 * rec.blocks.length, `${family}: ${rec.empty} blocks covered nowhere, ${thin} under 0.2 m² from above`);
  }
  // the shoulders and verges are the park's lawn (green), the walks lawn verges and concrete
  for (const family of ['shoulders', 'verges']) {
    const [r, g, b] = edges.families[family].mean;
    assert.ok(g > r && g > b * 1.3, `${family}: ${edges.families[family].mean}`);
  }
  // the face darker at its foot, as the walk shader's mix(face * 0.62, face, smoothstep(0, 0.16, width))
  const lin = (c) => ((c / 255 + 0.055) / 1.055) ** 2.4, { foot, top } = edges.families.walks.face;
  const ratio = lin(foot[1]) / lin(top[1]);
  assert.ok(ratio > 0.55 && ratio < 0.72, `the face's foot ${foot}, its top ${top}`);
  assert.deepEqual(edges.faceSwatch, FACE_SWATCH);
  // the kerb band's stone, grey, brighter than the face (the shader's 0.27 to the face's 0.19), its nose lit (x 1.12)
  const { nose, middle } = edges.families.walks.band;
  assert.ok(Math.max(...middle) - Math.min(...middle) < 12, `the band ${middle}`);
  const band = lin(middle[1]) / lin(top[1]);
  assert.ok(band > 1.2 && band < 1.7, `the band ${middle}, the face's top ${top}`);
  assert.ok(lin(nose[1]) / lin(middle[1]) > 1.05, `the band's nose ${nose}, its middle ${middle}`);
  assert.deepEqual(edges.bandSwatch, BAND_SWATCH);
  assert.equal(BAND_SWATCH.across, KERB_BAND_M);
  // (the record in its compact layout reads back as written)
  assert.deepEqual(JSON.parse(recordJson(shot.record)), shot.record);
});

test('the scene draws the park\'s walks and verges with the side kerbs\' chunks, in place of the strips under them, and its shoulders in the city', { skip: NONE }, async () => {
  const view = scene.sideCurbs, dressing = view.parkDressing;
  assert.ok(dressing, 'run node visionos/tools/export-scene.mjs');
  assert.equal(dressing.segments, shot.record.edges.dressed);
  assert.equal(dressing.chunks, shot.record.edges.chunks);
  assert.ok(dressing.walkTriangles > 10000 && dressing.vergeTriangles > 10000, JSON.stringify(dressing));
  const file = readFCMesh(readFileSync(new URL(view.file, SCENE_DIR('embarcadero'))));
  const names = file.header.materials.map((m) => m.name);
  const walk = names.indexOf('park-edge-walks'), verge = names.indexOf('park-edge-verges');
  assert.ok(walk >= 0 && verge >= 0, names.join());
  let walks = 0, verges = 0;
  for (const node of file.header.nodes) for (const p of node.parts) {
    if (p.material !== walk && p.material !== verge) continue;
    const part = file.part(p);
    if (p.material === walk) walks += part.indices.length / 3; else verges += part.indices.length / 3;
    for (const v of part.uvs) assert.ok(v >= 0 && v <= 1, `${node.name}: a uv ${v}`);
  }
  assert.deepEqual(file.image(file.header.materials[walk].baseTex), shot.files.get(shot.record.edges.families.walks.colour.file));
  assert.deepEqual(file.image(file.header.materials[verge].baseTex), shot.files.get(shot.record.edges.families.verges.colour.file));
  assert.equal(walks, dressing.walkTriangles);
  assert.equal(verges, dressing.vergeTriangles);
  const shoulders = scene.city.parkGround.shoulders;
  assert.ok(shoulders.triangles > 20000, JSON.stringify(shoulders));
  assert.equal(shoulders.piecesOffTheSlice, 0);
  assert.equal(shoulders.edges, shot.record.edges.hash);
});
