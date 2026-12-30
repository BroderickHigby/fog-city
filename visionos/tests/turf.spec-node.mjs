// The grass blades near the cab (the web game's waterfront/landscape/blades.js createBladeField: the
// tufts turf.mjs grows on the photographed lawns and planted beds, kept near the car and drawn as
// six-blade clumps by its vertex shader). capture-turf-tufts.mjs records, in the game's own page, every
// tuft the field ever keeps with the cab on the drive's streets; here the game's field, built for Node
// and run on those tufts (tools/game-blades.mjs), keeps what the page's own field kept at every point
// along the ways; the scene's grass (tools/grass-scene.mjs) is those tufts with the game's colours; the
// blades stand and fade as the vertex shader's sums (core/grass-blades.mjs) make them; and the Swift
// kit's reference (export-reference.mjs exportTurfReference) is fresh. The shader's lines and the
// field's are held to the mirrors by drift-guard.spec-node.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { readTurf, turfStale, wayStreets, streetDistance, TUFT_STRIDE, TUFT_BYTES, TUFT_UNITS } from '../tools/capture-turf-tufts.mjs';
import { gameBladeField, gameBladesModule } from '../tools/game-blades.mjs';
import { exportGrass, LEAVES, VARIATIONS, ROWS, GRASS_FINISH } from '../tools/grass-scene.mjs';
import { exportTurfReference, TURF_REFERENCE_FILE } from '../tools/export-reference.mjs';
import { clumpBlades, tuftBlades, leafColour, bladeColour } from '../core/grass-blades.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';

const turf = readTurf();

test('the turf capture is fresh: the game\'s tufts near the drive\'s streets, from the lawns and beds its ground grows them on', () => {
  assert.deepEqual(turfStale(), [], 'stale: run node visionos/tools/capture-turf-tufts.mjs');
  const { record, rasters } = turf;
  assert.deepEqual(record.errors, [], 'the page threw while the tufts were captured');
  assert.equal(record.lookLevel, 'high');
  assert.equal(record.stride, TUFT_STRIDE);
  assert.deepEqual(record.spec, { radius: 40, near: 4.5, power: 1.9, capacity: 14000, budgetMs: 2.5 });
  // (Marina Green, the Great Meadow and Pier 39's west park are beside the course, and Crissy Field's lawn beside
  // the Fort Point ride: over a hundred thousand tufts)
  const by = Object.fromEntries(record.rasters.map((r) => [r.id, r.tufts]));
  for (const id of ['marina', 'great-meadow', 'west-park-0', 'west']) assert.ok(by[id] > 1000, `${id}: ${by[id]} tufts`);
  const count = rasters.reduce((n, r) => n + r.chunks.reduce((m, c) => m + c.tufts.length / TUFT_STRIDE, 0), 0);
  assert.equal(count, record.tufts.count);
  assert.ok(count > 30000 && count < 200000, `${count} tufts`);
  // (every tuft is one the field can keep from some street: within its radius and a metre, ranks in order in each chunk)
  const drive = createDriveCore(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const toStreet = streetDistance(wayStreets(drive.ways), record.spec.radius + record.rebuildM + 1);
  let far = 0, unordered = 0;
  for (const r of rasters) for (const c of r.chunks) {
    for (let i = 0; i < c.tufts.length; i += TUFT_STRIDE) {
      if (toStreet(c.tufts[i], c.tufts[i + 2]) > record.spec.radius + record.rebuildM + 1e-3) far++;
      if (i && c.tufts[i + 6] < c.tufts[i - TUFT_STRIDE + 6]) unordered++;
    }
  }
  assert.equal(far, 0, 'tufts no street sees');
  assert.equal(unordered, 0, 'chunks out of rank order');
});

test('the game\'s own blade field, run on the captured tufts, keeps what it kept in its page at every point along the ways', { timeout: 300_000 }, async () => {
  const { record, rasters } = turf;
  const game = await gameBladeField(rasters, record.lookLevel);
  let differ = 0, worst = 0, most = 0;
  for (const p of record.reference.points) {
    let generated = -1;
    for (let k = 0; k < 1000; k++) {
      game.update({ x: p.x, z: p.z, heading: p.heading }, 0, record.reference.eye);
      const g = game.field.info().generated;
      if (g === generated) break;
      generated = g;
    }
    const f = game.frame(), n = f.length / TUFT_STRIDE, ranks = new Float32Array(n);
    let sx = 0, sz = 0;
    for (let i = 0; i < n; i++) { ranks[i] = f[i * TUFT_STRIDE + 6]; sx += f[i * TUFT_STRIDE]; sz += f[i * TUFT_STRIDE + 2]; }
    const digest = createHash('sha256').update(Buffer.from(ranks.buffer)).digest('hex');
    if (digest !== p.digest || n !== p.tufts) differ++;
    worst = Math.max(worst, Math.abs(sx - p.sumX), Math.abs(sz - p.sumZ));
    most = Math.max(most, n);
  }
  assert.ok(record.reference.points.length > 150, `${record.reference.points.length} points`);
  assert.equal(differ, 0, 'points where the field keeps other tufts than the page\'s');
  assert.equal(worst, 0);
  assert.ok(most > 1000 && most < record.spec.capacity, `at most ${most} tufts`);
  // (the clump the game draws each tuft with is the one the capture recorded)
  const { gameTuftGeometry } = await gameBladesModule();
  const g = gameTuftGeometry();
  assert.deepEqual(Array.from(g.getAttribute('position').array), record.geometry.position);
  assert.deepEqual(Array.from(g.getAttribute('blade').array), record.geometry.blade);
  assert.deepEqual(Array.from(g.getAttribute('bladeLean').array), record.geometry.lean);
  assert.deepEqual(Array.from(g.getIndex().array), record.geometry.index);
});

test('the scene\'s grass is the captured tufts, in the game\'s colours and finish', () => {
  const { record, rasters } = turf;
  const grass = exportGrass(), view = grass.view, files = new Map(grass.files);
  assert.equal(view.tufts.count, record.tufts.count);
  assert.deepEqual(view.spec, record.spec);
  assert.equal(view.wet, record.wet);
  // (each tuft as the game holds it: float32 place and rank whole; turn, height, width and lean to their units)
  const bin = files.get(view.tufts.file);
  assert.equal(bin.length, view.tufts.count * TUFT_BYTES);
  let i = 0, worst = { yaw: 0, height: 0, width: 0, lean: 0 }, colour = 0;
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  for (const [r, raster] of rasters.entries()) {
    assert.equal(view.rasters[r].id, raster.id);
    for (const [k, c] of raster.chunks.entries()) {
      assert.deepEqual(view.rasters[r].chunks[k], [c.cx, c.cz, i, c.tufts.length / TUFT_STRIDE]);
      for (let o = 0; o < c.tufts.length; o += TUFT_STRIDE, i++) {
        const b = i * TUFT_BYTES;
        for (const [a, at] of [[0, 0], [1, 4], [2, 8], [6, 12]]) assert.equal(bin.readFloatLE(b + at), c.tufts[o + a]);
        const yaw = ((c.tufts[o + 3] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const back = { yaw: bin.readUInt16LE(b + 16) * TUFT_UNITS.yaw, height: bin.readUInt16LE(b + 18) * TUFT_UNITS.height, width: bin.readUInt16LE(b + 20) * TUFT_UNITS.width, lean: bin.readInt16LE(b + 22) * TUFT_UNITS.lean };
        const dyaw = Math.abs(back.yaw - yaw);
        worst.yaw = Math.max(worst.yaw, Math.min(dyaw, 2 * Math.PI - dyaw));
        worst.height = Math.max(worst.height, Math.abs(back.height - c.tufts[o + 4]));
        worst.width = Math.max(worst.width, Math.abs(back.width - c.tufts[o + 5]));
        worst.lean = Math.max(worst.lean, Math.abs(back.lean - c.tufts[o + 7]));
        for (let a = 0; a < 3; a++) colour = Math.max(colour, Math.abs(lin(bin[b + 24 + a] / 255) - c.tufts[o + 8 + a]));
        assert.ok(bin[b + 27] < LEAVES);
      }
    }
  }
  assert.ok(worst.yaw <= TUFT_UNITS.yaw / 2 + 1e-6 && worst.height <= TUFT_UNITS.height / 2 + 1e-7 && worst.width <= TUFT_UNITS.width / 2 + 1e-8 && worst.lean <= TUFT_UNITS.lean / 2 + 1e-7, JSON.stringify(worst));
  assert.ok(colour < 1e-6, `the photograph's colour to ${colour}`);
  // (the leaf colours: every tuft's own within a few sRGB steps of its palette leaf)
  assert.equal(view.picture.leaves, LEAVES);
  assert.equal(view.picture.width, LEAVES * VARIATIONS);
  assert.equal(view.picture.height, ROWS);
  // (the worst 12.9 steps since Dec 24, a tuft of the lawns the wharf course brought; the mean 0.63)
  assert.ok(view.picture.leafError.worst < 14 && view.picture.leafError.mean < 1.5, JSON.stringify(view.picture.leafError));
  // (the blade colours the picture holds: the fragment shader's, by leaf, blade and height)
  const leaf = leafColour([lin(bin[24] / 255), lin(bin[25] / 255), lin(bin[26] / 255)]);
  const root = bladeColour(leaf, 0, 0.5, record.wet), tip = bladeColour(leaf, 1, 0.5, record.wet);
  assert.ok(root[1] < tip[1], 'the root is darker than the tip');
  // (one material: the game's roughness, no metal, no specular light, colours from the picture by linear filter)
  const mesh = readFCMesh(files.get(view.file)).header;
  assert.equal(mesh.materials.length, 1);
  const m = mesh.materials[0];
  assert.equal(m.roughness, GRASS_FINISH.roughness);
  assert.equal(m.metallic, 0);
  assert.equal(m.specular, 0);
  assert.equal(m.filter, 'linear');
  assert.equal(m.baseTex, 0);
  assert.equal(mesh.images.length, 1);
  assert.equal(mesh.nodes.length, 0);
  // (the clump's six blades of seven corners and five triangles)
  assert.equal(view.blades.length, 6);
  for (const b of view.blades) { assert.equal(b.corners.length, 7); assert.equal(b.triangles.length, 15); }
});

test('the blades stand, lie down under the cab and fade as the game\'s vertex shader makes them', () => {
  const { record } = turf;
  const blades = clumpBlades(record.geometry), keep = [record.spec.near, record.spec.power, record.spec.radius];
  // tuft: x y z yaw | height width rank lean | r g b
  const tuft = (x, z, rank = 0.05) => Float32Array.of(x, 0, z, 0.4, 0.12, 0.022, rank, 0.1, 0.1, 0.3, 0.05);
  const focus = { x: 0, z: 0, heading: 0 }, eye = [0.37, 1.2, -0.21];
  const at = (t, f = focus, e = eye) => tuftBlades(t, blades, { focus: f, seconds: 0, eye: e, keep });
  const top = (bs) => Math.max(...bs.flatMap((b) => b.positions.filter((_, k) => k % 3 === 1)));
  // (beside the cab: standing; right under its body: a quarter as tall, leaning over)
  const beside = at(tuft(3, 6)), under = at(tuft(0, 0));
  assert.ok(top(beside) > 0.08, `beside ${top(beside)}`);
  assert.ok(top(under) < top(beside) * 0.4, `under ${top(under)}`);
  beside.forEach((b, k) => assert.ok(Math.abs(under[k].height - b.height * 0.25) < 0.02 * b.height));
  // (past the field's radius: gone; a tuft whose rank the distance no longer keeps: gone)
  assert.ok(at(tuft(0, 41)).every((b) => b.height === 0));
  assert.ok(at(tuft(0, 30, 0.9)).every((b) => b.height < 0.002));
  assert.ok(at(tuft(0, 6, 0.05)).some((b) => b.height > 0.05));
  // (each blade a pixel's width or more: wider the farther the eye)
  const w = (bs) => Math.hypot(bs[0].positions[3] - bs[0].positions[0], bs[0].positions[5] - bs[0].positions[2]);
  assert.ok(w(at(tuft(30, 0, 0.001))) > 2 * w(at(tuft(3, 0, 0.001))));
  // (the eye sees each blade's front from where it leans; from the far side, its back)
  const a = at(tuft(3, 6), focus, [3 + 5 * Math.sin(0.4 + blades[0].blade[2]), 1.2, 6 + 5 * Math.cos(0.4 + blades[0].blade[2])]);
  const b = at(tuft(3, 6), focus, [3 - 5 * Math.sin(0.4 + blades[0].blade[2]), 1.2, 6 - 5 * Math.cos(0.4 + blades[0].blade[2])]);
  assert.equal(a[0].front, true);
  assert.equal(b[0].front, false);
});

test('the Swift kit\'s grass reference is the game\'s field and blades now', { timeout: 300_000 }, async () => {
  const fresh = await exportTurfReference();
  assert.equal(readFileSync(TURF_REFERENCE_FILE, 'utf8'), JSON.stringify(fresh) + '\n', 'stale: run node visionos/tools/export-reference.mjs');
  assert.equal(fresh.points.length, turf.record.reference.points.length);
  assert.ok(fresh.frame.tufts > 1000 && fresh.frame.blades > 6000 && fresh.frame.front > 1000 && fresh.frame.front < fresh.frame.blades);
  assert.equal(fresh.frame.triangles.length, 60);
});
