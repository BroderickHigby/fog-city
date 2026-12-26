import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Raycaster, Vector3 } from 'three';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { heightOnField, meshGroundHeight, surfaceHeight } from '../../src/sim/world.ts';
import { coitPoint, STATUE } from '../coit-park/stair.mjs';
import { TOWER } from '../coit-park/plaza.js';
import { arcLengths, pointAt } from '../marine-drive/corridor.mjs';
import { levelTile } from '../road-level/index.mjs';
import { prepareWorld } from '../world.mjs';
import { gradeTelegraphTile } from './telegraph.mjs';
import { prepareTelegraphMesh } from './telegraph-render.js';

const read = name => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const raw = JSON.parse(read('t-3_-2.collider.json'));
const graded = gradeTelegraphTile(raw);
// (the ground of the game: the streets around the hill are laid level on it, and its own two banks stay as graded)
const tile = levelTile(graded, raw.ground);
const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const ground = (x, z) => meshGroundHeight(world, x, z);
const survey = (x, z) => heightOnField(raw.ground, x, z);

function street(id) {
  const { points } = roads.edges.find(e => e.id === id);
  const distances = arcLengths(points);
  return (s, offset = 0) => {
    const { x, z, dx, dz } = pointAt(points, distances, s);
    return [x + dz * offset, z - dx * offset];
  };
}
const east = street('c12479001'), west = street('c12479002');

test('Telegraph Hill keeps a continuous downhill grade with level parking on both sides of the hill', () => {
  assert.ok(survey(...east(35, -5.5)) - survey(...east(35, 5.5)) > 3.8);
  for (const [at, start, end] of [[east, 12.6, 96], [west, 38, 114]]) {
    for (let s = start; s <= end; s += .25) {
      const [x, z] = at(s), y = ground(x, z);
      const drop = y - ground(...at(s + .25));
      assert.ok(drop > 0 && drop < .025, 'grade at ' + s);
      assert.ok(Math.abs(ground(...at(s, 5.5)) - ground(...at(s, -5.5))) < .25, 'crossfall at ' + s);
      assert.ok(Math.abs(heightOnField(tile.ground, x, z) - y) < .001, 'streamed field at ' + s);
      assert.equal(surfaceHeight(world, x, z, y), y, 'walker support at ' + s);
    }
  }
});

test('the tower, stairs, statue, adjoining streets and tile boundary keep their original heights', () => {
  assert.equal(gradeTelegraphTile(graded), graded);
  const untouched = { ...raw, tileId: 't-2_-2' };
  assert.equal(gradeTelegraphTile(untouched), untouched);
  const anchors = [TOWER, coitPoint(.8, 26.4), coitPoint(.8, 10.75), [STATUE.x, STATUE.z], east(0), west(131)];
  for (const id of ['c6488001', 'c5494001', 'c5494002']) {
    const at = street(id);
    for (let s = 0; s < 95; s += 2) if (at(s)[0] < -1000) anchors.push(at(s));
  }
  const own = (x, z) => heightOnField(graded.ground, x, z), [streets, places] = [anchors.slice(4), anchors.slice(0, 4)];
  for (const [x, z] of anchors) assert.ok(Math.abs(own(x, z) - survey(x, z)) < .001, x + ', ' + z);
  for (const [x, z] of places) assert.ok(Math.abs(ground(x, z) - survey(x, z)) < .001, x + ', ' + z);
  // (the adjoining streets are laid level from curb to curb and stay on their hill)
  // (Filbert St past z -697 fell 6 m in 12 m in the survey, which no street does: it is cut there)
  for (const [x, z] of streets) if (z < -698) assert.ok(Math.abs(ground(x, z) - survey(x, z)) < 1, x + ', ' + z);
  for (let d = 0; d <= 500; d += graded.ground.cellSizeM) {
    for (const [x, z] of [[-1500 + d, -1000], [-1500 + d, -500], [-1500, -1000 + d], [-1000, -1000 + d]]) {
      assert.equal(heightOnField(graded.ground, x, z), survey(x, z));
    }
  }
});

test('the shipped road ribbon and yellow centre lines follow the straight between the first two bends', async () => {
  const { scene } = await createTileLoader().parseAsync(Uint8Array.from(read('t-3_-2.glb')).buffer, '');
  prepareTelegraphMesh(scene, tile.ground);
  const road = scene.getObjectByName('roads'), hillside = scene.getObjectByName('ground');
  const draped = drapePavement(road.geometry, road.matrixWorld, [tile.ground]);
  assert.ok(draped);
  road.geometry = draped;
  const ray = new Raycaster(), down = new Vector3(0, -1, 0);
  for (let s = 14; s < 63; s += 3) {
    const [x, z] = east(s), y = ground(x, z);
    ray.set(new Vector3(x, 110, z), down);
    const asphalt = ray.intersectObject(road, false)[0];
    const terrain = ray.intersectObject(hillside, false)[0];
    assert.ok(Math.abs(terrain.point.y - y) < .001);
    assert.ok(Math.abs(asphalt.point.y - y - .15) < .02);
    // The shader puts its yellow pair either side of u = 0.5 on this 11 m ribbon.
    assert.ok(Math.abs(asphalt.uv.x - .5) * 11 < .025);
  }
});
