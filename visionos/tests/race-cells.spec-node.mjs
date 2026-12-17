// The race's NOS bottles as the web game draws them (waterfront/race/pickups-view.js): the far cue
// scene.json carries is the one the game's own view builds for the course's cells, and the reference
// the Swift kit replays (reference-race-cells.json, the game's own view driven through a script)
// shows the bottles floating over their cells, flying up when taken and popping back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { gameRaceCells, GLOW } from '../tools/game-race-cells.mjs';
import { RACE_CELLS_REFERENCE_FILE } from '../tools/export-reference.mjs';

const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));

test("the bottles' far cue in scene.json is the one the game's own view builds for the course", () => {
  const look = scene.race.cell, glow = look.glow;
  const core = createDriveCore(slice);
  const g = gameRaceCells(slice.race.cells, core.ground);
  // The picture, hashed as scene.json records the file (the files are made again by export-scene.mjs).
  assert.equal(createHash('sha256').update(Buffer.from(g.picture.alpha)).digest('hex'), scene.files[glow.picture.file], 'the picture is the game\'s');
  assert.equal(glow.picture.width, 256);
  assert.equal(glow.picture.height, 128);
  // The beam (1.1 by 6 m from the road up), its core (.35 m wide) and the ring (3.6 m, lifted .12 m), as glowGeometry builds them.
  const box = (geo) => { geo.computeBoundingBox(); const b = geo.boundingBox; return [b.max.x - b.min.x, b.min.y, b.max.y, b.max.z - b.min.z].map((v) => +v.toFixed(4)); };
  assert.deepEqual(box(g.parts.beam), [GLOW.beam.w, 0, GLOW.beam.h, 0]);
  assert.deepEqual(box(g.parts.core), [GLOW.core.w, 0, GLOW.beam.h, 0]);
  assert.deepEqual(box(g.parts.ring), [GLOW.ring, GLOW.ringLift, GLOW.ringLift, GLOW.ring]);
  // Each type's light, and a ring for every cell where the game stands it.
  assert.deepEqual(glow.colour, { boost: [.45, 1, 2.1], gold: [2.1, 1.55, .45] });
  assert.deepEqual(glow.rings.map((r) => r.id), slice.race.cells.map((c) => c.id));
  for (const [i, r] of glow.rings.entries()) {
    const c = slice.race.cells[i], want = g.rings[i];
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(r.position[k] - want.position[k]) < 1e-4, `cell ${c.id}'s ring`);
    assert.ok(Math.abs(r.position[1] - (core.ground(c.x, c.z) + .02)) < 1e-4, `cell ${c.id}'s ring lies on the road`);
    assert.ok(Math.abs(r.scale - (c.type === 'gold' ? GLOW.goldScale : 1)) < 1e-6, `cell ${c.id}'s size`);
    // (tilted to the road's slope only: a turn about a level axis, a few degrees at most)
    const [x, y, z, w] = r.turn;
    assert.ok(Math.abs(y) < 1e-6 && Math.abs(Math.hypot(x, y, z, w) - 1) < 1e-5 && w > Math.cos(.1 / 2), `cell ${c.id}'s ring lies level with the road`);
  }
  assert.equal(glow.near, GLOW.near);
  assert.equal(glow.far, GLOW.far);
  assert.equal(glow.coreAlpha, GLOW.core.alpha);
});

test('the reference shows the bottles floating, flying up when taken and popping back, as the game moves them', () => {
  const ref = JSON.parse(readFileSync(RACE_CELLS_REFERENCE_FILE, 'utf8'));
  const L = ref.look, byId = new Map(ref.cells.map((c) => [c.id, c]));
  let floating = 0, flying = 0, popping = 0, hidden = 0;
  for (const f of ref.frames) for (const b of f.bottles) {
    if (b.hidden) { hidden++; assert.ok(f.unlit.includes(b.id), `frame ${f.frame}: a hidden bottle's cue is gone too`); continue; }
    const c = byId.get(b.id), rise = b.position[1] - (c.y + L.hover);
    assert.ok(Math.abs(b.position[0] - c.x) < 1e-3 && Math.abs(b.position[2] - c.z) < 1e-3, `frame ${f.frame}: cell ${b.id}'s bottle stands over it`);
    if (b.scale === 1) { floating++; assert.ok(Math.abs(rise) <= L.bob + 1e-4, `frame ${f.frame}: cell ${b.id} floats within its bob`); }
    else if (rise > L.bob + 1e-3) flying++;
    else if (b.scale > 1 || b.scale < 1) popping++;
  }
  assert.ok(floating > 500 && flying > 10 && popping > 10 && hidden > 10, JSON.stringify({ floating, flying, popping, hidden }));
});
