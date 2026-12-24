import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { heightOnField } from '../../src/sim/world.ts';
import { CURB_WIDTH } from '../curbs.mjs';
import { arcLengths, pointAt } from '../marine-drive/corridor.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { CLIFF, PORCH, STEPS, X, Z, cliffPoint } from '../sutro-baths/site.mjs';
import { gradeBenchTile } from './road-bench.mjs';
import { prepareTelegraphMesh } from './telegraph-render.js';
import { findFolds } from './road-folds.mjs';
import known from './road-folds.json' with { type: 'json' };

const read = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads, ground } = await loadRaceCity();
const lobos = roads.edges.find(e => e.id === 'c10544000'), cum = arcLengths(lobos.points);
const at = (s, d) => { const p = pointAt(lobos.points, cum, s); return [p.x + p.dz * d, p.z - p.dx * d]; };
const survey = new Map();
const tile = id => {
  if (!survey.has(id)) { const raw = JSON.parse(read(id + '.collider.json')); survey.set(id, { raw, bench: gradeBenchTile(raw) }); }
  return survey.get(id);
};
const idAt = (x, z) => 't' + Math.floor(x / 500) + '_' + Math.floor(z / 500);

test('no street in the city folds more than the list of streets still to repair', () => {
  const worse = findFolds(roads, ground).filter(f => f.metres > (known[f.id] ?? 0) + 4);
  assert.deepEqual(worse, []);
  // The way past the Cliff House to the beach is repaired: never on the list again.
  for (const id of ['c10543000', 'c10544000', 'c6431101', 'c6431201']) assert.ok(!(id in known), id);
});

test('Point Lobos Avenue runs downhill past the Cliff House with level lanes and sidewalks', () => {
  for (let s = 0; s < cum.at(-1); s += 1) {
    const mid = ground(...at(s, 0));
    // (at the beach the walk opens into the Great Highway)
    const edge = lobos.widthM / 2 + (s < cum.at(-1) - 25 ? CURB_WIDTH : 0);
    for (let d = -edge; d < edge; d += .5) {
      const step = Math.abs(ground(...at(s, d + .5)) - ground(...at(s, d))) / .5;
      assert.ok(step < .2, `crossfall ${step.toFixed(2)} at ${s} m, ${d} m from the middle`);
    }
    if (s + 5 < cum.at(-1)) {
      const fall = (mid - ground(...at(s + 5, 0))) / 5;
      assert.ok(fall > -.02 && fall < .19, `grade ${fall.toFixed(2)} at ${s} m`);
    }
  }
  // The survey carried the bluff over the inner lane.
  const [x, z] = at(330, 8.5), { raw } = tile(idAt(x, z));
  assert.ok(heightOnField(raw.ground, x, z) - ground(x, z) > 2);
});

test('the stairs to the Baths and the front steps of the Cliff House still meet the ground', () => {
  const was = (x, z) => heightOnField(tile(idAt(x, z)).raw.ground, x, z);
  const [a, b] = STEPS.at(-1), toe = CLIFF.halfWidth + PORCH.count * PORCH.tread;
  for (const [x, z] of [[X + 20, Z + b], [X + 20, Z + a], cliffPoint(toe, 0), cliffPoint(toe, 2.5), cliffPoint(toe, -2.5)]) {
    assert.ok(Math.abs(ground(x, z) - was(x, z)) < .175, // one riser of the stairs
      `${(ground(x, z) - was(x, z)).toFixed(2)} m at ${x}, ${z}`);
  }
});

test('the drawn road lies on the driven ground, over tile borders too', async () => {
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0)), meshes = { road: [], ground: [] };
  for (const id of ['t-22_3', 't-21_3', 't-21_4']) {
    const bytes = read(id + '.glb');
    const { scene } = await createTileLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    prepareTelegraphMesh(scene, tile(id).bench.ground, (x, z) => tile(idAt(x, z)).bench.ground);
    scene.updateMatrixWorld(true);
    scene.traverse(m => {
      if (!m.isMesh || !(m.material.name in meshes)) return;
      if (m.material.name === 'road') m.geometry = drapePavement(m.geometry, m.matrixWorld, ['t-22_3', 't-21_3', 't-21_4', 't-22_4'].map(id => tile(id).bench.ground)) ?? m.geometry;
      m.material.side = 2;
      meshes[m.material.name].push(m);
    });
  }
  const top = (kind, x, z) => { down.ray.origin.set(x, 200, z); return down.intersectObjects(meshes[kind], false)[0]?.point.y; };
  for (let s = 1; s < cum.at(-1) - 8; s += 3) for (const d of [-8, -4, 0, 4, 8]) {
    const [x, z] = at(s, d), road = top('road', x, z), land = top('ground', x, z);
    assert.ok(Math.abs(land - heightOnField(tile(idAt(x, z)).bench.ground, x, z)) < .03, `drawn ground at ${s} m, ${d} m`);
    assert.ok(road > land + .01 && road < land + .25, `road ${(road - land).toFixed(2)} m over the ground at ${s} m, ${d} m`);
  }
});
