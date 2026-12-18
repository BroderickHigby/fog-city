import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { prepareWorld } from '../world.mjs';
import { meshGroundHeight as groundHeight } from '../../src/sim/world.ts';
import { propsFromStreetDetail } from '../../src/sim/props.ts';
import { FoliageLayer, createFoliagePrototype } from '../../src/render/foliage.ts';
import { foliagePlacements } from '../../src/render/street-trees.ts';
import { registerStreetCrowns } from './inventory.mjs';
import {
  trunkWallDistance,
  crownMatrix,
  profileFor,
  makeRoadClearance,
  tracedCrownFits,
} from './bake.mjs';
import catalog from './crowns.json' with { type: 'json' };
import { magnoliaPrototype } from '../soma-streets/magnolia.js';
import { treeProfile } from '../../pipeline/lib/tree-profile.ts';
import magnolias from '../soma-streets/magnolias.json' with { type: 'json' };
import survey from './castro-crowns.json' with { type: 'json' };

const root = new URL('../../public/tiles/sf/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, root)));
const source = read('street-trees.json'),
  corrected = registerStreetCrowns(source);
const records = new Map(corrected.trees.map((t) => [t[0], t]));
const changed = new Map(catalog.rows.map((row) => [row[0], row]));

test('the registered Castro rows sit on both traced rows and keep one matching physical trunk per ID', () => {
  const props = new Map(propsFromStreetDetail({ trees: corrected }).map((p) => [p.id, p]));
  for (const [id, x, z, diameter] of survey.rows) {
    const tree = records.get(id);
    assert.ok(tree, 'aerial crown ' + id);
    assert.deepEqual(tree.slice(1, 3), [x, z]);
    assert.equal(tree[7], diameter);
    const p = props.get('tree:' + id);
    assert.deepEqual([p.x, p.z, p.height], [x, z, tree[4]]);
  }
  for (const [id, form] of catalog.rows)
    if (!form) {
      assert.ok(!records.has(id) && !props.has('tree:' + id));
    }
  assert.deepEqual(registerStreetCrowns(corrected), corrected);
});

test('each fitted tree clears actual building footprints and the protected road envelope in both LODs', () => {
  const { world, roads: gameRoads } = prepareWorld(
    fs.readFileSync(new URL('world.colliders.bin', root)),
    read('roads.json'),
    read('boundary.json'),
  );
  const ground = (x, z) => groundHeight(world, x, z),
    roads = makeRoadClearance(world, gameRoads);
  const profiles = [null, profileFor(1), profileFor(2)];
  let checked = 0;
  for (const [id, form] of catalog.rows) {
    if (!form) continue;
    const tree = records.get(id),
      [, x, z, , height, width, , depth, heading] = tree;
    const profile = profiles[form];
    if (depth)
      assert.ok(
        tracedCrownFits(world, roads, profile, id, x, z, height, width, depth, heading),
        'traced tree ' + id,
      );
    else {
      const matrix = crownMatrix([id, x, z, form, height, width], ground);
      assert.ok(roads.allows(profile, matrix), 'road at ' + id);
      const e = matrix.elements,
        radius = profile.radius * Math.max(Math.hypot(e[0], e[2]), Math.hypot(e[8], e[10]));
      assert.ok(
        trunkWallDistance(world, x, ground(x, z), z, height, radius + 0.3) >= radius + 0.25,
        'wall at ' + id,
      );
    }
    checked++;
  }
  assert.ok(checked > 300);
});

test('both distance tiers preserve dimensions and render the actual registered shape in the normal instanced pools', () => {
  const layer = new FoliageLayer(false, (far) => createFoliagePrototype(0, far));
  for (const form of [1, 2]) {
    const tree = records.get(catalog.rows.find((row) => row[1] === form)[0]);
    const [placement] = foliagePlacements([tree], corrected.classes, () => 0);
    assert.equal(placement.species, form + 2);
    layer.setPlacements('sample', [placement]);
    for (const far of [0, 1]) {
      layer.update(placement.x + (far ? 150 : 0), placement.z);
      const mesh = layer.group.getObjectByName(
        'sf:foliage:' + placement.species + ':' + far + ':leaves',
      );
      assert.equal(mesh.count, 1);
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(0, matrix);
      assert.ok(Math.abs(matrix.elements[12] - placement.x) < 0.001);
      const model = createFoliagePrototype(0, !!far, placement.species);
      let triangles = 0;
      for (const part of [model.leaves, model.bark]) {
        triangles += part.getIndex().count / 3;
        part.dispose();
      }
      if (far) assert.ok(triangles <= 64);
    }
  }
  layer.dispose();
});

test('the nine Third Street magnolias have one trunk per surveyed planting and clear the restaurant and traffic', () => {
  const {world,roads} = prepareWorld(fs.readFileSync(new URL('world.colliders.bin',root)),read('roads.json'),read('boundary.json'));
  const traffic = makeRoadClearance(world,roads,[[-470,1280,-350,1405]]);
  const geometries=[false,true].flatMap(far=>Object.values(magnoliaPrototype(far)));
  const profile=treeProfile(geometries);
  for(const geometry of geometries)geometry.dispose();
  const props = new Set(propsFromStreetDetail({trees:corrected}).map(prop=>prop.id));
  for(const [id,,height,width,x,z,depth,heading] of magnolias.rows) {
    const found = corrected.trees.filter(record=>record[0]===id);
    assert.equal(found.length,1);
    assert.equal(corrected.classes[found[0][3]],'southern-magnolia');
    assert.ok(props.has('tree:'+id));
    assert.ok(tracedCrownFits(world,traffic,profile,id,x,z,height,width,depth,heading),'clearance at '+id);
  }
});


test('Third Street keeps its surveyed trunks and photographed leaves through the foliage distance switch', () => {
  const map = new THREE.Texture();
  let releases = 0;
  map.addEventListener('dispose', () => releases++);
  const layer = new FoliageLayer(true, undefined, undefined, {prototype: magnoliaPrototype, map});
  const placements = foliagePlacements(magnolias.rows.map(([id]) => records.get(id)), corrected.classes, () => 0);
  const centre = placements[Math.floor(placements.length / 2)];
  layer.setPlacements('third-street', placements);
  for (const [tier, distance] of [[0, 0], [1, 250]]) {
    layer.update(centre.x + distance, centre.z);
    const leaves = layer.group.getObjectByName('sf:foliage:5:' + tier + ':leaves');
    const trunks = layer.group.getObjectByName('sf:foliage:5:' + tier + ':bark');
    assert.equal(leaves.count, 9);
    assert.equal(trunks.count, 9);
    assert.equal(leaves.material.map, map);
    assert.equal(leaves.customDepthMaterial.map, map);
    assert.equal(layer.group.getObjectByName('sf:foliage:5:' + (1 - tier) + ':leaves').count, 0);
    assert.ok(Math.abs(leaves.geometry.boundingBox.max.y - 6.6) < 0.001);
    const matrix = new THREE.Matrix4();
    const roots = new Set();
    for (let i = 0; i < trunks.count; i++) {
      trunks.getMatrixAt(i, matrix);
      const planted = placements.find(p => Math.hypot(p.x - matrix.elements[12], p.z - matrix.elements[14]) < 0.001);
      assert.ok(planted);
      roots.add(planted);
    }
    assert.equal(roots.size, 9);
    if (tier === 1) assert.ok((leaves.geometry.index.count + trunks.geometry.index.count) / 3 < 300);
  }
  layer.dispose();
  layer.dispose();
  assert.equal(releases, 1);
});
