import { forestProps } from '../presidio/forest.mjs';
import { landsEndProps } from '../lands-end/forest.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { propIndex } from '../../src/sim/props.ts';
import { nodeDegrees } from '../../src/render/roads.ts';
import { loadWorld } from '../world.mjs';
import { districtLookup, planKerb } from '../street-life/plan.mjs';
import { airTrees } from '../city-air/trees.mjs';
import { groveSpread, groveTrunkRadius, plantPark } from '../ggp-ground/tree-plan.mjs';
import { plantTrees } from '../alamo-square/park.js';
import { referenceConifer, squareTrunkRadius } from '../alamo-square/conifers.js';
import { eucalyptus } from '../panhandle/eucalyptus.mjs';
import { treeProfile } from '../../pipeline/lib/tree-profile.ts';
import { readTreeGlb } from './tree-crowns.js';
import { clearStreetTree, TRUNK } from './trunks.mjs';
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

test('rendered flares account for species, both surveyed axes and palm girth', () => {
  const clear = createTreeClearance({ edges: [{ widthM: 10, points: [[-10, 0], [10, 0]] }] });
  const tree = [1, 0, 5.7, 0, 8, 4, undefined, 10];
  assert.equal(clearStreetTree(clear, tree, ['spreading-broadleaf']), false, 'wide on the depth axis');
  assert.equal(clearStreetTree(clear, tree, ['upright-broadleaf']), false);
  assert.equal(clearStreetTree(clear, tree, ['broadleaf']), true, 'unfitted street prototype');
  assert.equal(clearStreetTree(clear, [1, 0, 5.7, 0, 18], ['palm']), false);
  assert.equal(clearStreetTree(clear, [1, 0, 5.7, 0, 18], ['fan-palm']), true);
});

test('grove bounds include the shipped lower bark across detail levels', () => {
  for (const [species, file] of Object.entries({
    spreading: 'broadleaf-spreading', round: 'broadleaf-round', upright: 'broadleaf-upright',
    pine: 'conifer-pine', cypress: 'conifer-cypress',
  })) {
    const models = ['', '_lod1', '_lod2'].map(suffix => {
      const bytes = readFileSync(new URL('../../public/models/vegetation/' + file + suffix + '.glb', import.meta.url));
      return readTreeGlb(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    });
    const radius = treeProfile(models.map(m => m.bark)).radiusBetween(-Infinity, 1.5);
    assert.ok(radius > 0 && radius <= TRUNK[species], file);
    if (species === 'upright') continue; // street trees only
    const { bark, leaves } = models[0];
    const height = Math.max(bark.boundingBox.max.y, leaves.boundingBox.max.y);
    const tree = { species, height: 14, seed: 5568 };
    assert.ok(groveTrunkRadius(tree) >= radius * groveSpread(tree) * tree.height / height, file);
  }

  for (const seed of [0, 1, 2]) {
    const levels = ['hero', 'near', 'far'].map(level => eucalyptus(seed, level, 36));
    let height = 0, radius = 0;
    for (const part of [levels[0].bark, levels[0].leaves]) {
      for (let i = 1; i < part.position.length; i += 3) height = Math.max(height, part.position[i]);
    }
    for (const { bark: { position: p } } of levels) {
      for (let i = 0; i < p.length; i += 3) {
        if (p[i + 1] <= 3) radius = Math.max(radius, Math.hypot(p[i], p[i + 2]));
      }
    }
    const tree = { species: 'eucalyptus', height, seed };
    assert.ok(groveTrunkRadius(tree) >= radius * groveSpread(tree), 'blue gum ' + seed);
  }
});

test('Alamo Square bounds include the wood of each procedural variant', () => {
  for (const [form, count] of Object.entries({ cypress: 3, pine: 2, ficus: 1, broad: 2, willow: 1 })) {
    for (let v = 0; v < count; v++) {
      const profile = treeProfile([0, 1].map(lod => referenceConifer(form, v, lod).wood));
      assert.ok(squareTrunkRadius({ form, crown: 21 }) >= profile.radiusBetween(-Infinity, 1.5), form);
    }
  }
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
  assert.equal(props.list.filter(p => p.kind === 'tree').length, trees.length + forestProps().length + landsEndProps().length, 'street trees, the Presidio forest and the Lands End wood');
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
  // This companion passes the collision test by ~10 cm, but its planted
  // spreading trunk extends onto Lincoln Way. The same tree 2 m north fits.
  const lincoln = [-7141, 3311, 4, 14, 5568];
  assert.ok(clearTreeSite(lincoln[0], lincoln[1], lincoln[3]));
  const kept = plantPark([], null, [lincoln, [-7141, 3309, 4, 14, 5568]], clearTreeSite);
  assert.deepEqual(kept.map(t => t.z), [3309]);
  const square = plantTrees(clearTreeSite);
  assert.ok(square.length > 220 && !square.some(t => t.x === -3741 && t.z === 2208), 'Scott St');
});
