// The game's photographed open ground by the Marina (Crissy Field's east end, Marina Green, the Great
// Meadow, Upper Fort Mason): capture-coastal-ground.mjs draws each site's own mesh with its own coastal
// material from straight above and keeps the mesh, and the scene lays each site's part over the ground in
// the city's chunks with its pictures, as ground.js lays it 4.5 cm over the drawn ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR, coastalOutline, coastalStack, COASTAL_STACK_M } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readPNG } from '../tools/road-air.mjs';
import { PATCH_CELL, PATCH_PARTS } from '../../waterfront/landscape/patch.mjs';
import {
  readCoastalGround, coastalStale, coastalSites, sliceSquares, COASTAL_FORMAT, COASTAL_FORMAT_VERSION, COASTAL_EDITS, THATCH_EDITS, SITE_LIFT,
} from '../tools/capture-coastal-ground.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
const shot = readCoastalGround();

/** A JPEG's size, from its frame header. */
function jpegSize(bytes) {
  for (let o = 2; o < bytes.length;) {
    const marker = bytes[o + 1], length = bytes.readUInt16BE(o + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return [bytes.readUInt16BE(o + 7), bytes.readUInt16BE(o + 5)];
    o += 2 + length;
  }
  throw new Error('no JPEG frame header');
}

/** The site's outline (its alpha picture) at a ground point, 0 to 255. */
function outlineOf(rec, alpha) {
  const { lo, hi, width, height } = rec.picture;
  return (x, z) => {
    const i = Math.min(width - 1, Math.max(0, Math.floor((x - lo[0]) / (hi[0] - lo[0]) * width)));
    const j = Math.min(height - 1, Math.max(0, Math.floor((z - lo[1]) / (hi[1] - lo[1]) * height)));
    return alpha.px[(j * alpha.width + i) * alpha.channels];
  };
}

test('the coastal pictures are each site\'s own mesh drawn with the game\'s coastal material, and still current', () => {
  assert.ok(shot, 'run node visionos/tools/capture-coastal-ground.mjs');
  const { record } = shot;
  assert.equal(record.format, COASTAL_FORMAT);
  assert.equal(record.formatVersion, COASTAL_FORMAT_VERSION);
  assert.deepEqual(coastalStale(), []);
  assert.deepEqual(record.errors, []);
  // (each edit reads out of the game's own shader text, found there once; the material is the game's own)
  const shader = read('waterfront/landscape/coastal-shader.mjs'), ground = read('waterfront/landscape/ground.js');
  for (const [name, [from]] of Object.entries(COASTAL_EDITS)) assert.equal(shader.split(from).length - 1, 1, `coastal-shader.mjs: ${name}`);
  // (the turf drawing: the same edits, its colour the shader's `turf` itself, read where the colour is written)
  for (const name of Object.keys(COASTAL_EDITS)) if (name !== 'out') assert.deepEqual(THATCH_EDITS[name], COASTAL_EDITS[name], name);
  assert.equal(THATCH_EDITS.out[0], COASTAL_EDITS.out[0]);
  assert.ok(THATCH_EDITS.out[1].startsWith(COASTAL_EDITS.out[0]) && THATCH_EDITS.out[1].endsWith('gl_FragColor = vec4( vec3( turf ), diffuseColor.a ); return;'));
  assert.ok(shader.indexOf('float turf = texture2D( turfMap, vec2( vMapUv.x, 1.0 - vMapUv.y ) ).r * ( 1.0 - shore );') < shader.indexOf(COASTAL_EDITS.out[0]), 'turf is the shader\'s before the colour is written');
  // the sites over the course's tiles, each cut to them on whole texels of its photograph
  const sites = coastalSites(slice);
  assert.deepEqual(record.sites.map((s) => s.id), sites.map((s) => s.id));
  assert.deepEqual(sites.map((s) => s.id), ['west', 'marina', 'upper-fort-mason', 'great-meadow']);
  for (const [k, rec] of record.sites.entries()) {
    const site = sites[k], p = rec.picture;
    assert.ok(ground.includes(`mat.customProgramCacheKey = () => '${rec.key}';`), `${rec.id}: drawn with the game's ${rec.key}`);
    assert.deepEqual(rec.bounds, site.bounds);
    for (const a of [0, 1]) {
      // (the photograph's texel, the picture's size in it, and its bounds within a texel of the cut)
      assert.ok(Math.abs(p.texel[a] - (site.bounds[a + 2] - site.bounds[a]) / rec.photo[a]) < 1e-6, `${rec.id}: texel`);
      assert.ok(Math.abs((p.hi[a] - p.lo[a]) / p.texel[a] - [p.width, p.height][a]) < 1e-6, `${rec.id}: size`);
      assert.ok(p.lo[a] <= site.lo[a] + 1e-6 && p.lo[a] > site.lo[a] - p.texel[a], `${rec.id}: low bound`);
      assert.ok(p.hi[a] >= site.hi[a] - 1e-6 && p.hi[a] < site.hi[a] + p.texel[a], `${rec.id}: high bound`);
    }
    assert.deepEqual(jpegSize(shot.files.get(rec.colour.file)), [p.width, p.height], `${rec.id}: colour`);
    const alpha = readPNG(shot.files.get(rec.alpha.file));
    assert.deepEqual([alpha.width, alpha.height, alpha.channels], [p.width, p.height, 1], `${rec.id}: alpha`);
    // (each site's outline covers some of its picture, and none of it is drawn where the outline is not)
    let covered = 0;
    for (let i = 0; i < alpha.px.length; i++) covered += alpha.px[i] > 127;
    assert.ok(covered > 0.05 * alpha.px.length, `${rec.id}: ${covered} texels inside the outline`);
    // the second drawing: the shader's own turf (the weight of its thatch shade among the blades), none
    // outside the outline; its share of the picture the record's, and the mean turf colour a lawn green
    const turf = readPNG(shot.files.get(rec.turf.file));
    assert.deepEqual([turf.width, turf.height, turf.channels], [p.width, p.height, 1], `${rec.id}: turf`);
    let weight = 0;
    for (let o = 0; o < turf.px.length; o++) {
      if (alpha.px[o] === 0) { assert.equal(turf.px[o], 0, `${rec.id}: turf outside the outline at ${o}`); continue; }
      weight += (turf.px[o] / 255) * (alpha.px[o] / 255);
    }
    assert.ok(Math.abs(weight / alpha.px.length - rec.turfShare) < 1e-3, `${rec.id}: turf share`);
    assert.ok(rec.turfMean[1] > rec.turfMean[0] && rec.turfMean[0] > rec.turfMean[2] && rec.turfMean[1] < 0.4, `${rec.id}: mean turf colour ${rec.turfMean}`);
  }
});

test('each site\'s mesh is the game\'s 10 m lattice (in 2.5 m parts where the ground is not flat) over the course\'s tiles, 4.5 cm over the ground, off it only outside its outline', () => {
  const squares = sliceSquares(slice);
  const tiles = new Map(slice.tiles.map((t) => [`${t.ix},${t.iz}`, t.ground]));
  // (the course's drawn ground on the same 10 m lattice: export-slice's tiles)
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
    const site = shot.geometry.find((g) => g.id === rec.id), P = site.positions, I = site.indices;
    assert.ok(I.length > 0, rec.id);
    const outline = outlineOf(rec, readPNG(shot.files.get(rec.alpha.file)));
    const off = new Float64Array(P.length / 3);
    // (since Dec 30 landscape/patch.mjs lays a cell whose ground is not flat in 2.5 m parts, beside a street cut into the
    // terrain: those points are the ground's own height there, which the course's 10 m tiles do not hold, so only the
    // lattice's own points are measured against the tiles)
    const part = PATCH_CELL / PATCH_PARTS;
    let parts = 0;
    for (let v = 0; v < P.length / 3; v++) {
      const x = P[v * 3], z = P[v * 3 + 2];
      const onGrid = (step) => Math.abs(x / step - Math.round(x / step)) < 1e-4 && Math.abs(z / step - Math.round(z / step)) < 1e-4;
      assert.ok(onGrid(part), `${rec.id}: vertex off the lattice at ${x}, ${z}`);
      if (!onGrid(PATCH_CELL)) { parts++; continue; }
      const g = groundAt(x, z);
      if (g === null) continue;
      measured++;
      off[v] = P[v * 3 + 1] - SITE_LIFT - g;
      if (Math.abs(off[v]) < 0.01) on++;
    }
    assert.ok(parts < P.length / 3, `${rec.id}: ${parts} of ${P.length / 3} points in parts`);
    for (let t = 0; t < I.length; t += 3) {
      const c = [I[t], I[t + 1], I[t + 2]], q = c.map((v) => [P[v * 3], P[v * 3 + 2]]);
      const cx = (q[0][0] + q[1][0] + q[2][0]) / 3, cz = (q[0][1] + q[1][1] + q[2][1]) / 3;
      assert.ok(squares.some((s) => cx >= s[0] && cx < s[2] && cz >= s[1] && cz < s[3]), `${rec.id}: a triangle off the course's tiles`);
      // (the harbour's lowered ground, ground.js's own ground function, under the marina's edge: never inside the outline)
      if (!c.some((v) => Math.abs(off[v]) > 0.02)) continue;
      for (let a = 0; a <= 10; a++) for (let b = 0; b <= 10 - a; b++) {
        const w = [a / 10, b / 10, 1 - a / 10 - b / 10];
        const x = w[0] * q[0][0] + w[1] * q[1][0] + w[2] * q[2][0], z = w[0] * q[0][1] + w[1] * q[1][1] + w[2] * q[2][1];
        assert.equal(outline(x, z), 0, `${rec.id}: outline over a triangle off the ground at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
  }
  assert.ok(measured > 8000 && on > 0.98 * measured, `${on} of ${measured} vertices 4.5 cm over the course's ground`);
});

test('the scene lays each site\'s outlined triangles over the ground in the city\'s chunks, with its pictures, blended by its outline', () => {
  const c = scene.city.coastalGround;
  assert.equal(c.lift, SITE_LIFT);
  assert.deepEqual(c.pictures, Object.fromEntries(shot.record.sites.flatMap((r) => [[r.colour.file, r.colour.sha256], [r.alpha.file, r.alpha.sha256]])));
  assert.equal(c.geometry, shot.record.geometry.sha256);
  const file = readFCMesh(readFileSync(new URL(scene.city.file, SCENE_DIR('embarcadero'))));
  // (the Great Meadow over Upper Fort Mason and Marina Green over Crissy Field's edge, as the game draws
  // the later site over the earlier, raised a centimetre so the depth the app writes keeps that order)
  const raise = coastalStack(shot.record.sites);
  assert.deepEqual(raise, [0, COASTAL_STACK_M, 0, COASTAL_STACK_M]);
  for (const [k, rec] of shot.record.sites.entries()) {
    const s = c.sites.find((x) => x.id === rec.id);
    assert.equal(s.raiseM, raise[k]);
    const lattice = new Map(), geo = shot.geometry.find((g) => g.id === rec.id);
    for (let v = 0; v < geo.positions.length / 3; v++) lattice.set(`${geo.positions[v * 3]},${geo.positions[v * 3 + 2]}`, geo.positions[v * 3 + 1]);
    assert.deepEqual(s.picture, [rec.picture.width, rec.picture.height]);
    const m = file.header.materials.findIndex((x) => x.name === `coastal-${rec.id}`);
    assert.ok(m >= 0, rec.id);
    const mat = file.header.materials[m];
    // (ground.js: roughness 1, metalness 0, the photograph's outline as its opacity, over the ground)
    assert.equal(mat.alpha, 'blend'); assert.equal(mat.wrap, 'clamp'); assert.equal(mat.roughness, 1); assert.equal(mat.metallic, 0);
    assert.equal(file.header.images[mat.baseTex].mime, 'image/jpeg');
    assert.deepEqual(file.image(mat.baseTex), shot.files.get(rec.colour.file));
    assert.deepEqual(file.image(mat.opacityTex), shot.files.get(rec.alpha.file));
    const { lo, hi } = rec.picture;
    let triangles = 0;
    const kept = [];
    for (const node of file.header.nodes) for (const p of node.parts) {
      if (p.material !== m) continue;
      assert.match(node.name, /^chunk_-?\d+_-?\d+$/);
      const part = file.part(p);
      triangles += part.indices.length / 3;
      for (let t = 0; t < part.indices.length; t += 3) kept.push([0, 1, 2].map((k) => [part.positions[part.indices[t + k] * 3], part.positions[part.indices[t + k] * 3 + 2]]));
      // (each vertex's uv is its place in the picture's bounds)
      for (let v = 0; v < part.positions.length / 3; v++) {
        const x = part.positions[v * 3], z = part.positions[v * 3 + 2];
        assert.ok(Math.abs(part.uvs[v * 2] - (x - lo[0]) / (hi[0] - lo[0])) < 1e-4, `${rec.id}: u at ${x}, ${z}`);
        assert.ok(Math.abs(part.uvs[v * 2 + 1] - (1 - (z - lo[1]) / (hi[1] - lo[1]))) < 1e-4, `${rec.id}: v at ${x}, ${z}`);
        const y = lattice.get(`${x},${z}`);
        if (y !== undefined) assert.ok(Math.abs(part.positions[v * 3 + 1] - y - raise[k]) < 2e-4, `${rec.id}: height at ${x}, ${z}`);
      }
    }
    // (every triangle carries some of the outline, and every texel of the outline lies on one: the
    // triangles at its edge halved, the rest left out, as they would only hide the cover under them)
    assert.equal(s.triangles, triangles);
    // (a site drawn over this one, raised over it: where its outline is whole, this one shows nothing)
    const over = shot.record.sites.map((o, j) => ({ picture: o.picture, alpha: readPNG(shot.files.get(o.alpha.file)) })).filter((_, j) => j > k && raise[j] > raise[k]);
    const alpha = readPNG(shot.files.get(rec.alpha.file)), shows = coastalOutline(rec.picture, alpha, over);
    const whole = (x, z) => over.some((o) => {
      const i = Math.floor((x - o.picture.lo[0]) / (o.picture.hi[0] - o.picture.lo[0]) * o.picture.width), j = Math.floor((z - o.picture.lo[1]) / (o.picture.hi[1] - o.picture.lo[1]) * o.picture.height);
      return i >= 0 && j >= 0 && i < o.picture.width && j < o.picture.height && o.alpha.px[(j * o.alpha.width + i) * o.alpha.channels] === 255;
    });
    const cells = new Map(), key = (x, z) => `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
    for (const t of kept) {
      assert.ok(shows(t) > 0, `${rec.id}: a triangle without the outline at ${t[0]}`);
      const xs = t.map((q) => q[0]), zs = t.map((q) => q[1]);
      for (let i = Math.floor(Math.min(...xs) / 10); i <= Math.floor(Math.max(...xs) / 10); i++)
        for (let j = Math.floor(Math.min(...zs) / 10); j <= Math.floor(Math.max(...zs) / 10); j++) {
          if (!cells.has(`${i},${j}`)) cells.set(`${i},${j}`, []);
          cells.get(`${i},${j}`).push(t);
        }
    }
    const inside = (x, z, [a, b, c]) => {
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / d, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / d;
      return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6;
    };
    const squares = sliceSquares(slice);
    let outlined = 0, missed = 0;
    for (let j = 0; j < rec.picture.height; j += 2) for (let i = 0; i < rec.picture.width; i += 2) {
      if (!alpha.px[(j * alpha.width + i) * alpha.channels]) continue;
      const x = lo[0] + (i + 0.5) * rec.picture.texel[0], z = lo[1] + (j + 0.5) * rec.picture.texel[1];
      if (!squares.some((q) => x >= q[0] && x < q[2] && z >= q[1] && z < q[3]) || whole(x, z)) continue;
      outlined++;
      if (!(cells.get(key(x, z)) ?? []).some((t) => inside(x, z, t))) missed++;
    }
    // (the outline's texels on the mesh's own triangles cut away at the tiles' edge are not the scene's to hold)
    assert.ok(outlined > 1000 && missed < 0.01 * outlined, `${rec.id}: ${missed} of ${outlined} outline texels on no triangle`);
  }
});
