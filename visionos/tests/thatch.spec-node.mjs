// The coastal lawns' darker thatch among the grass blades near the cab (waterfront/landscape/coastal-shader.mjs
// amongBlades): the game darkens each site's turf near the cab to (0.7, 0.76, 0.66) of its colour by the
// turf, whole within 14 m and gone at 40 m. The app lays a see-through layer over the lawn there (core/
// thatch-shade.mjs; the kit's ThatchShade makes the same): its colour makes the game's darkening exactly
// over the site's mean turf colour, it lies on the lawn the city draws, its weight is the turf the eye
// sees there (the coastal capture's turf picture x the outline x what a site drawn over it leaves).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readPNG } from '../tools/road-air.mjs';
import { readCoastalGround } from '../tools/capture-coastal-ground.mjs';
import { decodeThatch, pictureAt, THATCH_FILE, THATCH_BIN } from '../tools/thatch-scene.mjs';
import { exportThatchReference, THATCH_REFERENCE_FILE } from '../tools/export-reference.mjs';
import { thatchMesh, thatchTint, amongBlades, rampU, thatchCuts, THATCH_SHADE, THATCH_NEAR, THATCH_OPACITY, THATCH_LIFT, RAMP } from '../core/thatch-shade.mjs';

const dir = SCENE_DIR('embarcadero');
const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
const shot = readCoastalGround();
const view = scene.thatch;
const sites = view ? decodeThatch(view, readFileSync(new URL(view.data.file, dir))) : [];
const reference = JSON.parse(readFileSync(THATCH_REFERENCE_FILE, 'utf8'));

test('the layer\'s colour and opacity make the game\'s darkening over a lawn of the site\'s mean turf colour', () => {
  assert.deepEqual(THATCH_SHADE, [0.7, 0.76, 0.66]);
  assert.equal(THATCH_NEAR, 0.35);
  assert.ok(Math.abs(THATCH_OPACITY - 0.34) < 1e-12);
  // (amongBlades: whole within 14 m, half at 27 m, gone at 40 m, for the field's 40 m)
  assert.equal(amongBlades(0, 40), 1); assert.equal(amongBlades(14, 40), 1); assert.equal(amongBlades(27, 40), 0.5); assert.equal(amongBlades(40, 40), 0);
  for (const mean of [[0.1, 0.22, 0.06], [0.5, 0.5, 0.5], [0.083, 0.17, 0.051]]) {
    const b = thatchTint(mean);
    assert.ok(b.every((v) => v >= 0), 'no channel below 0');
    for (const w of [0, 0.1, 0.5, 1]) for (let k = 0; k < 3; k++) {
      const a = THATCH_OPACITY * w;
      assert.ok(Math.abs(mean[k] * (1 - a) + a * b[k] - mean[k] * (1 + (THATCH_SHADE[k] - 1) * w)) < 1e-12, `channel ${k} at ${w}`);
    }
  }
  // (the ramp: texel i holds i, read at its middle; a site's grid about a texel, no finer than half a metre)
  assert.equal(rampU(0), 0.5 / RAMP); assert.equal(rampU(1), (RAMP - 0.5) / RAMP);
  // (cuts of the lawn's 2.5 m lattice since Dec 30, landscape/patch.mjs's parts: 10 m before)
  assert.equal(thatchCuts(0.75), 4); assert.equal(thatchCuts(0.625), 4); assert.equal(thatchCuts(0.3), 5); assert.equal(thatchCuts(10), 1);
});

test('the scene\'s layer materials are each site\'s tint, see-through by the ramp, writing no depth', () => {
  assert.ok(view, 'run node visionos/tools/export-scene.mjs');
  assert.equal(view.file, THATCH_FILE); assert.equal(view.data.file, THATCH_BIN);
  assert.equal(view.radius, scene.grass.spec.radius, 'the blade field\'s radius');
  assert.equal(view.lift, THATCH_LIFT); assert.equal(view.ramp, RAMP);
  // (since Dec 24 the ride after the race passes Crissy Field to Fort Point: its west site's meadow comes near the streets too)
  assert.deepEqual(view.sites.map((s) => s.id), ['west', 'marina', 'upper-fort-mason', 'great-meadow'], 'the sites with turf near the streets');
  const file = readFCMesh(readFileSync(new URL(view.file, dir)));
  assert.equal(file.header.nodes.length, 0);
  const ramp = readPNG(Buffer.from(file.image(0)));
  assert.deepEqual([ramp.width, ramp.height, ramp.channels], [RAMP, 1, 1]);
  assert.deepEqual([...ramp.px], Array.from({ length: RAMP }, (_, i) => i));
  for (const s of view.sites) {
    const rec = shot.record.sites.find((r) => r.id === s.id), m = file.header.materials[s.material];
    assert.deepEqual(s.turfMean, rec.turfMean);
    assert.equal(m.name, `thatch-${s.id}`);
    assert.equal(m.alpha, 'blend'); assert.equal(m.depthWrite, false); assert.equal(m.opacityTex, 0); assert.equal(m.filter, 'linear'); assert.equal(m.wrap, 'clamp');
    assert.equal(m.roughness, 1); assert.equal(m.metallic, 0); assert.equal(m.specular, undefined, 'the lawn\'s own finish (coastal material: roughness 1, no metal)');
    const tint = thatchTint(rec.turfMean);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(m.base[k] - tint[k]) < 1e-6, `${s.id} channel ${k}`);
    assert.ok(Math.abs(m.base[3] - THATCH_OPACITY) < 1e-6);
  }
});

test('each site\'s grid is the turf the eye sees there, and the layer lies on the lawn the city draws', () => {
  const city = readFCMesh(readFileSync(new URL(scene.city.file, dir)));
  for (const site of sites) {
    const k = shot.record.sites.findIndex((r) => r.id === site.id), rec = shot.record.sites[k];
    const turf = readPNG(shot.files.get(rec.turf.file)), alpha = readPNG(shot.files.get(rec.alpha.file));
    const sv = view.sites.find((s) => s.id === site.id), G = site.grid, step = view.latticeM / G.n;
    assert.equal(G.n, thatchCuts(rec.picture.texel[0]));
    // (the weights: turf x outline, less what a site raised over this one covers; none outside the outline)
    const over = view.sites.length && scene.city.coastalGround.sites.filter((o) => o.raiseM > scene.city.coastalGround.sites.find((x) => x.id === site.id).raiseM)
      .map((o) => shot.record.sites.find((r) => r.id === o.id)).filter((o) => shot.record.sites.indexOf(o) > k);
    const overAlpha = over.map((o) => ({ rec: o, alpha: readPNG(shot.files.get(o.alpha.file)) }));
    let checked = 0, seen = 0;
    for (let gj = 0; gj < G.h; gj += 3) for (let gi = 0; gi < G.w; gi += 3) {
      const w = G.weights[gj * G.w + gi];
      if (!w) continue;
      const x = (G.i0 + gi) * step, z = (G.j0 + gj) * step;
      const want = pictureAt(rec.picture, turf, x, z) * pictureAt(rec.picture, alpha, x, z) * overAlpha.reduce((p, o) => p * (1 - pictureAt(o.rec.picture, o.alpha, x, z)), 1);
      assert.ok(Math.abs(w - 255 * want) <= 0.5 + 1e-9, `${site.id} weight at ${x}, ${z}: ${w} for ${255 * want}`);
      checked++; seen += w / 255;
    }
    assert.ok(checked > 100, `${site.id}: ${checked} weights checked`);
    assert.ok(Math.abs(sv.grid.turf - seen * 9) < sv.grid.turf * 0.2 + 50, `${site.id}: the turf seen adds up`);
    // the lawn the city draws for this site (its triangles by 10 m cell), heights and normals blended at a point
    const m = city.header.materials.findIndex((x) => x.name === `coastal-${site.id}`), cells = new Map(), inParts = new Set();
    for (const node of city.header.nodes) for (const p of node.parts) {
      if (p.material !== m) continue;
      const part = city.part(p);
      for (let t = 0; t < part.indices.length; t += 3) {
        const c = [0, 1, 2].map((q) => part.indices[t + q]), xs = c.map((v) => part.positions[v * 3]), zs = c.map((v) => part.positions[v * 3 + 2]);
        const key = Math.floor(Math.min(...xs) / 10 + 1e-6) + ',' + Math.floor(Math.min(...zs) / 10 + 1e-6);
        (cells.get(key) ?? cells.set(key, []).get(key)).push({ c, P: part.positions, N: part.normals });
      }
    }
    // (which of the site's cells the game lays in parts and which whole: its own mesh says, not the city's triangles, as the city
    // halves a whole cell's triangles at the outline's edge, export-scene.mjs coastalPart, down to a part's size)
    const geo = shot.geometry.find((g) => g.id === site.id), whole = new Set();
    for (let t = 0; t < geo.indices.length; t += 3) {
      const c = [0, 1, 2].map((q) => geo.indices[t + q]), xs = c.map((v) => geo.positions[v * 3]), zs = c.map((v) => geo.positions[v * 3 + 2]);
      const key = Math.floor(Math.min(...xs) / 10 + 1e-6) + ',' + Math.floor(Math.min(...zs) / 10 + 1e-6);
      if (Math.max(...xs) - Math.min(...xs) < 5) inParts.add(key); else whole.add(key);
    }
    const lawnAt = (x, z) => {
      for (const { c, P, N } of cells.get(Math.floor(x / 10) + ',' + Math.floor(z / 10)) ?? []) {
        const [a, b, d] = c.map((v) => [P[v * 3], P[v * 3 + 2]]);
        const det = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
        const u = ((x - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (z - a[1])) / det, v = ((b[0] - a[0]) * (z - a[1]) - (x - a[0]) * (b[1] - a[1])) / det;
        if (u < -1e-4 || v < -1e-4 || u + v > 1 + 1e-4) continue;
        const wts = [1 - u - v, u, v];
        const y = c.reduce((s, q, i) => s + wts[i] * P[q * 3 + 1], 0), n = [0, 1, 2].map((e) => c.reduce((s, q, i) => s + wts[i] * N[q * 3 + e], 0));
        const l = Math.hypot(...n);
        return { y, normal: n.map((e) => e / l), span: Math.max(a[0], b[0], d[0]) - Math.min(a[0], b[0], d[0]) };
      }
      return null;
    };
    // at each reference place the layer's corners on its lawn, a lift over it, its normal the lawn's;
    // each triangle over a drawn lawn triangle; its u the weight there x amongBlades
    let corners = 0, beside = 0, leanest = 1;
    for (const point of reference.points) {
      const mesh = thatchMesh(site, point.x, point.z, { radius: view.radius });
      const used = new Set(mesh.indices);
      for (const c of used) {
        const x = mesh.positions[c * 3], y = mesh.positions[c * 3 + 1], z = mesh.positions[c * 3 + 2];
        const lawn = lawnAt(x, z);
        assert.ok(lawn, `${site.id}: a corner at ${x.toFixed(2)}, ${z.toFixed(2)} lies on no lawn triangle`);
        assert.ok(Math.abs(y - view.lift - lawn.y) < 1e-3, `${site.id}: corner at ${x}, ${z} is ${(y - view.lift - lawn.y).toFixed(5)} m off the lawn`);
        const dot = mesh.normals[c * 3] * lawn.normal[0] + mesh.normals[c * 3 + 1] * lawn.normal[1] + mesh.normals[c * 3 + 2] * lawn.normal[2];
        // (where a flat cell meets a cell laid in parts, landscape/patch.mjs, the game's triangles on either side shade the
        // shared side's points from two normals, the flat one's blended between its corners and the parts' own: the lawn
        // itself shades with a seam there. The layer has one normal a point and keeps the parts' own (thatch-scene.mjs), so
        // within a part of that side, in the flat cell, it leans from the lawn under it as the parts beside it do: by Crissy
        // Field's banks along Mason Street up to 13° on Dec 30, which at the layer's 0.34 opacity at most moves the darkening
        // by a few hundredths of the lawn's light)
        const cx = Math.floor(x / 10 + 1e-9), cz = Math.floor(z / 10 + 1e-9), part = view.latticeM;
        const besideParts = whole.has(`${cx},${cz}`) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => inParts.has(`${cx + a},${cz + b}`)
          && (a ? Math.abs(x - (a > 0 ? cx + 1 : cx) * 10) : Math.abs(z - (b > 0 ? cz + 1 : cz) * 10)) <= part + 1e-6);
        if (besideParts) { beside++; leanest = Math.min(leanest, dot); }
        assert.ok(dot > (besideParts ? 0.97 : 0.9999), `${site.id}: normal at ${x}, ${z} (dot ${dot}${besideParts ? ', beside a cell in parts' : ''})`);
        const gi = Math.round(x / step) - G.i0, gj = Math.round(z / step) - G.j0, w = G.weights[gj * G.w + gi] / 255;
        assert.ok(Math.abs(mesh.uvs[c * 2] - rampU(w * amongBlades(Math.hypot(x - point.x, z - point.z), view.radius))) < 1e-9, `${site.id}: u at ${x}, ${z}`);
        corners++;
      }
      for (let t = 0; t < mesh.indices.length; t += 3) {
        const q = [0, 1, 2].map((e) => mesh.indices[t + e]);
        const cx = q.reduce((s, v) => s + mesh.positions[v * 3], 0) / 3, cz = q.reduce((s, v) => s + mesh.positions[v * 3 + 2], 0) / 3;
        assert.ok(lawnAt(cx, cz), `${site.id}: a triangle at ${cx.toFixed(2)}, ${cz.toFixed(2)} lies over no lawn`);
        // (wound up, as the lattice is)
        const [a, b, d] = q.map((v) => [mesh.positions[v * 3], mesh.positions[v * 3 + 2]]);
        assert.ok((b[1] - a[1]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[1] - a[1]) > 0, `${site.id}: triangle at ${cx}, ${cz} faces up`);
      }
    }
    if (site.id !== 'upper-fort-mason') assert.ok(corners > 500, `${site.id}: ${corners} corners checked`);
    assert.ok(beside <= corners * 0.25, `${site.id}: ${beside} of ${corners} corners beside a cell in parts`);
    console.log(`${site.id}: ${corners} corners on the lawn, ${beside} beside a cell in parts (leaning at most ${(Math.acos(Math.min(1, leanest)) * 180 / Math.PI).toFixed(2)}°)`);
  }
});

test('the layer is darkest round the cab and gone past the field\'s radius', () => {
  const best = reference.points[0];
  assert.ok(best.layers.length > 0 && reference.places > 20, `${reference.places} places along the ways have the layer near them`);
  for (const site of sites) {
    const mesh = thatchMesh(site, best.x, best.z, { radius: view.radius }), step = view.latticeM / site.grid.n;
    let dark = 0;
    for (let c = 0; c < mesh.positions.length / 3; c++) {
      const d = Math.hypot(mesh.positions[c * 3] - best.x, mesh.positions[c * 3 + 2] - best.z);
      // (a triangle reaches a step past the radius at most, its corners out there clear; the layer whole within 14 m)
      assert.ok(d <= view.radius + step * Math.SQRT2 + 1e-9, `${site.id}: a corner ${d} m off`);
      if (d >= view.radius) assert.equal(mesh.uvs[c * 2], rampU(0), `${site.id}: a corner ${d} m off is clear`);
      if (d <= view.radius * THATCH_NEAR && mesh.uvs[c * 2] > rampU(0.9)) dark++;
    }
    if (site.id === 'great-meadow') assert.ok(dark > 100, `${dark} corners of the Great Meadow's thatch near the cab at nine tenths or more`);
  }
  // (none of it at the Ferry Building)
  assert.ok(sites.every((site) => thatchMesh(site, 0, 0, { radius: view.radius }).indices.length === 0));
});

test('the Swift reference for the thatch layer is fresh', async () => {
  assert.equal(JSON.stringify(await exportThatchReference()) + '\n', readFileSync(THATCH_REFERENCE_FILE, 'utf8'), 'run node visionos/tools/export-reference.mjs');
});
