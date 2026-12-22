// The colours the web game's own shaders give its models' materials (tools/capture-shader-looks.mjs),
// which the street scenery's bake lays over those materials (capture-scenery.mjs bake `looks`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { FIT_GAIN, LOOKS_FILE, LOOKS_FORMAT, LOOKS_FORMAT_VERSION, colourFit, lookFits, lookTints, looksStale, readLooks } from '../tools/capture-shader-looks.mjs';
import { SCENERY_DIR } from '../tools/capture-scenery.mjs';

const ID = 'embarcadero';
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const chroma = (c) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);

test('the committed shader looks are read from the current game files along the drive', () => {
  const record = readLooks(ID);
  assert.ok(record, 'shader-looks.json is committed');
  assert.equal(record.format, LOOKS_FORMAT);
  assert.equal(record.formatVersion, LOOKS_FORMAT_VERSION);
  assert.deepEqual(looksStale(ID), []);
  assert.ok(record.looks.length >= 100, `${record.looks.length} materials with shader edits read`);
  for (const l of record.looks) {
    assert.ok(l.pixels > 0 && l.models > 0, `${l.name} was drawn`);
    assert.ok(l.tint.every((t) => Number.isFinite(t) && t >= 0), `${l.name}'s tint`);
    if (l.fit) assert.ok(l.fit.matrix.every((g) => Math.abs(g) <= FIT_GAIN + 1e-3), `${l.name}'s fit gains within ${FIT_GAIN}`);
  }
});

test('Pier 19\'s stone reads in the game\'s pale mineral coat, not the yellow-brown of the stone scan under it', () => {
  // (waterfront/embarcadero/pier-nine-south.js applyPierNineStoneCoating: the scan keeps a seventh of its
  // colour and lightens the stone, `diffuse *= mix(vec3(.85), 1.23 * ivory, .55)`)
  const stone = readLooks(ID).looks.filter((l) => l.name === 'Pier 19 mineral-coated rusticated masonry');
  assert.ok(stone.length, 'the coated stone was drawn');
  for (const l of stone) {
    assert.ok(chroma(l.game) < 0.6 * chroma(l.plain), `greyer than the scan: ${chroma(l.game).toFixed(3)} vs ${chroma(l.plain).toFixed(3)}`);
    assert.ok(luma(l.game) > luma(l.plain), `paler than the scan: ${luma(l.game).toFixed(3)} vs ${luma(l.plain).toFixed(3)}`);
    assert.ok(lookTints(readLooks(ID)).has(l.key), 'and the bake lays it');
    // (and over the picture's own texels the colour fit explains the coat far better than one tint could,
    // and turns the scan's mean colour grey and pale as the game does)
    const fit = lookFits(readLooks(ID)).get(l.key);
    assert.ok(fit, 'the stone\'s picture is put through its colour fit');
    assert.ok(fit.residual < 0.5 * fit.tintResidual, `fit ${fit.residual} vs tint ${fit.tintResidual}`);
    const out = [0, 1, 2].map((c) => fit.matrix[c * 3] * l.plain[0] + fit.matrix[c * 3 + 1] * l.plain[1] + fit.matrix[c * 3 + 2] * l.plain[2] + fit.offset[c]);
    assert.ok(chroma(out) < 0.6 * chroma(l.plain) && luma(out) > luma(l.plain), `the scan's mean ${l.plain} comes out ${out.map((c) => c.toFixed(3))}`);
  }
});

test('the colour fit finds a recolour that turns hue, and holds a starved channel\'s gain', () => {
  // (sums over [plain, 1] x and game as capture-shader-looks.mjs pageLooks gathers them)
  const sums = (pixels, f) => {
    const xx = new Array(16).fill(0), xy = new Array(12).fill(0), gg = [0, 0, 0];
    for (const p of pixels) {
      const g = f(p), x = [...p, 1];
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) xx[a * 4 + b] += x[a] * x[b];
        for (let c = 0; c < 3; c++) xy[a * 3 + c] += x[a] * g[c];
      }
      for (let c = 0; c < 3; c++) gg[c] += g[c] * g[c];
    }
    return { xx, xy, gg };
  };
  // (a khaki scan greyed and lightened: out = .14 x + .86 luma, x 1.3, + .05)
  const scan = [];
  for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) for (let c = 0; c < 8; c++) scan.push([0.3 + 0.04 * a, 0.25 + 0.04 * b, 0.15 + 0.03 * c]);
  const coat = (x) => { const l = 0.24 * x[0] + 0.63 * x[1] + 0.13 * x[2]; return x.map((c) => 1.3 * (0.14 * c + 0.86 * l) + 0.05); };
  const fit = colourFit(sums(scan, coat), [1.4, 1.4, 1.8]);
  assert.ok(fit.residual < 0.01 && fit.tintResidual > 0.05, `fit ${fit.residual}, tint ${fit.tintResidual}`);
  assert.ok(Math.abs(fit.matrix[1] - 1.3 * 0.86 * 0.63) < 0.05, `red from green ${fit.matrix[1]}`);
  // (a picture with almost nothing in blue, whose blue the shader paints white: no blue gain past FIT_GAIN)
  const starved = scan.map(([r, g, b]) => [r, g, 0.002 + 0.01 * b]);
  const white = colourFit(sums(starved, (x) => [x[0], x[1], 30 * x[2]]), [1, 1, 3]);
  assert.ok(white.matrix.every((g) => Math.abs(g) <= FIT_GAIN + 1e-9), `gains ${white.matrix.map((g) => g.toFixed(2))}`);
});

test('the scenery was baked with the committed looks', () => {
  const scenery = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR(ID)), 'utf8'));
  const hash = createHash('sha256').update(readFileSync(LOOKS_FILE(ID))).digest('hex').slice(0, 16);
  assert.equal(scenery.looks?.record, hash);
  assert.ok(scenery.looks.tinted.includes('Pier 19 mineral-coated rusticated masonry'));
  assert.ok(scenery.looks.pictures > 0 && scenery.looks.pictures <= 2 * lookFits(readLooks(ID)).size, `${scenery.looks.pictures} pictures put through their fits`);
});
