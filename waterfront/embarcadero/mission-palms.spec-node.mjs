import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {filterStreetTrees} from '../../pipeline/lib/clear-street-trees.ts';
import {decodeJunction} from '../../src/render/street-markings.ts';
import {propsFromStreetDetail, realTreeProp} from '../../src/sim/props.ts';
import {meshGroundHeight} from '../../src/sim/world.ts';
import {projectOnPath, makePath} from '../../src/sim/roads.ts';
import {prepareWorld} from '../world.mjs';
import {buildAlignment, pathAt} from '../streetcar/alignment.mjs';
import {SPEC} from '../streetcar/layout.mjs';
import {registerMissionPalms} from './mission-palms.mjs';

const root = new URL('../../public/tiles/sf/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root));
const json = name => JSON.parse(read(name));

test('the three median palms share collision and render placements and clear roads, walkers and Muni', () => {
  const inventory = json('street-trees.json');
  const fitted = registerMissionPalms(inventory);
  const palms = fitted.trees.filter(([id]) => id >= 194322 && id <= 194324);
  assert.equal(palms.length, 3);
  assert.deepEqual(registerMissionPalms(fitted).trees.slice(-3), palms);
  assert.equal(registerMissionPalms(fitted).trees.length, fitted.trees.length);

  const {world, roads} = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const junctions = json('street-markings.json').junctions.map(decodeJunction).filter(Boolean);
  assert.deepEqual(filterStreetTrees(palms, fitted.classes, roads, ground, junctions), palms);
  const walk = json('sidewalks.json');
  const nodes = new Map(walk.nodes.map(n => [n.id, [n.x, n.z]]));
  const pathPoints = e => [nodes.get(e.a), ...(e.points ?? []), nodes.get(e.b)];
  const walks = walk.edges.map(pathPoints)
    .filter(points => points.some(([x, z]) => x >= 0 && x <= 160 && z >= 60 && z <= 240))
    .map(points => makePath(points.map(p => p[0]), points.map(p => p[1])));
  const {tracks} = buildAlignment(roads, json('muni.json'), ground);
  for (const placement of propsFromStreetDetail({trees: {trees: palms}})) {
    const {id, x, z, height} = placement;
    const prop = realTreeProp(id, x, z, height);
    const walkGap = Math.min(...walks.map(p => projectOnPath(p, x, z).dist)) - prop.r;
    assert.ok(walkGap > .6, `${id} leaves ${walkGap} m beside the pedestrian centerline`);
    for (const {path} of tracks) {
      for (let s = 0; s <= path.length; s += .5) {
        const tram = pathAt(path, s);
        assert.ok(Math.hypot(tram.x-x, tram.z-z) > SPEC.car.width/2 + prop.r + 1);
      }
    }
  }
});
