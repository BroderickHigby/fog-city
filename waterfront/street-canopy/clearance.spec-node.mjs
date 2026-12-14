import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { propIndex } from '../../src/sim/props.ts';
import { nodeDegrees } from '../../src/render/roads.ts';
import { loadWorld } from '../world.mjs';
import { districtLookup, planKerb } from '../street-life/plan.mjs';
import { airTrees } from '../city-air/trees.mjs';
import { plantPark } from '../ggp-ground/tree-plan.mjs';
import { plantTrees } from '../alamo-square/park.js';
import { createTreeClearance } from './clearance.mjs';

test('trunks clear both sides of a bend, cross streets, and junction fans in adjacent cells', () => {
  const roads = { edges: [
    { widthM: 10, points: [[-60, 0], [0, 0], [0, 80]] },
    { widthM: 20, points: [[-32, -30], [-32, 30]] },
    { widthM: 6, points: [[-60, 6], [-40, 6]], pedestrian: true },
  ] };
  const clear = createTreeClearance(roads, { junctions: [
    { x: 36, z: 49, ring: [-4, -5, 3.9, -5, 3.9, 5, -4, 5] },
  ] });
  assert.equal(clear(-4, 5.85, 8), false, 'inside the turn');
  assert.equal(clear(-32, 5.85, 8), false, 'on the crossing street');
  assert.equal(clear(36, 49, 8), false, 'centre of a translated patch');
  assert.equal(clear(40.1, 49, 8), false, 'trunk overlaps a patch across a cell boundary');
  assert.equal(clear(41, 49, 8), true);
  assert.equal(clear(-50, 5.85, 8), true, 'sidewalk with a pedestrian path');
  assert.equal(clear(-50, 5.55, 8, 1.2), false, 'measured trunk protrudes');
});

test('only a tree that fits below the raised Bay Bridge deck can stand beneath it', () => {
  const deck = { id: 'c19385000', widthM: 13.8, gradeSeparated: true, points: [[-600, 1800], [-400, 1800]] };
  const clear = createTreeClearance({ edges: [deck] }, null, () => 4);
  assert.ok(clear(-500, 1800, 6));
  assert.ok(!clear(-500, 1800, 18));
  const crossing = { widthM: 10, points: [[-500, 1760], [-500, 1840]] };
  assert.ok(!createTreeClearance({ edges: [deck, crossing] }, null, () => 4)(-500, 1800, 6));
});

test('the corrected city excludes known road trees from drawing, collisions, street rows and parks', async () => {
  const tiles = new URL('../../public/tiles/sf/', import.meta.url);
  const { world, roads, streetJson, clearTreeSite, districts } = await loadWorld(async url =>
    new Response(readFileSync(new URL(url.split('/').at(-1), tiles))));
  const { trees } = await streetJson('street-trees.json');
  const props = propIndex(world);
  assert.equal(props.list.filter(p => p.kind === 'tree').length, trees.length);
  for (const id of [832000013, 6610810]) {
    assert.ok(!trees.some(t => t[0] === id), 'McDowell Ave and Jefferson St');
    assert.ok(!props.byId.has('tree:' + id));
  }
  for (const id of [832000012, 194322, 194323, 194324]) {
    assert.ok(trees.some(t => t[0] === id) && props.byId.has('tree:' + id), 'safe neighbour or median palm');
  }
  const { trees: rows } = planKerb([-5000, 1400, -3000, 1900], {
    roads, degree: nodeDegrees(roads), ground: () => 0, occupied: () => true, district: districtLookup(districts), clearTreeSite,
  });
  const ids = new Set(rows.map(t => t[0]));
  assert.ok(!ids.has('tree:c5071000:1:0') && ids.has('tree:c5071000:1:1'), 'Eddy St junction');
  assert.ok(!ids.has('tree:c5358000:-1:8') && ids.has('tree:c5358000:-1:6'), 'Ewing Terrace bend');
  const air = airTrees(roads, trees, clearTreeSite);
  assert.ok(air.length > 600 && !air.some(t => t[0] === 'wsq-edge-1-3' || t[0] === 'nb-c4297000-36-1'));
  const park = plantPark([[1, -6751, 3289, 0, 8]], null, [[-6947, 3302, 1, 8, 12]], clearTreeSite);
  assert.equal(park.length, 0, 'Lincoln Way sample and companion');
  const square = plantTrees(clearTreeSite);
  assert.ok(square.length > 220 && !square.some(t => t.x === -3741 && t.z === 2208), 'Scott St');
});
