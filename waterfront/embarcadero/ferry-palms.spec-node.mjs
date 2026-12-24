import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { filterStreetTrees } from '../../pipeline/lib/clear-street-trees.ts';
import { decodeJunction } from '../../src/render/street-markings.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { propsFromStreetDetail } from '../../src/sim/props.ts';
import { prepareWorld } from '../world.mjs';
import { registerFerryPalms } from './ferry-palms.mjs';

const root = new URL('../../public/tiles/sf/', import.meta.url);
const read = (name) => fs.readFileSync(new URL(name, root)), json = (name) => JSON.parse(read(name));

test('the filled palm row clears the road, its neighbors and the signals, and has no gap', () => {
  const inventory = json('street-trees.json'), all = registerFerryPalms(inventory);
  assert.equal(all.trees.length, inventory.trees.length + 9);
  assert.equal(registerFerryPalms(all).trees.length, all.trees.length);
  const palm = all.classes.indexOf('palm'), added = all.trees.filter(([id]) => id >= 9900001);
  const { world, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
  const junctions = json('street-markings.json').junctions.map(decodeJunction).filter(Boolean);
  assert.deepEqual(filterStreetTrees(added, all.classes, roads, (x, z) => meshGroundHeight(world, x, z), junctions), added);
  const props = propsFromStreetDetail({ trees: inventory, furniture: json('street-furniture.json') });
  for (const [id, x, z] of added) assert.ok(props.every((p) => Math.hypot(p.x - x, p.z - z) > 2.5), 'room round ' + id);
  const row = all.trees.filter((t) => t[3] === palm && t[1] > -120 && t[1] < 10 && t[2] > -40 && t[2] < 130).sort((a, b) => a[2] - b[2]);
  assert.equal(row.length, 24);
  for (let i = 1; i < row.length; i++) assert.ok(Math.hypot(row[i][1] - row[i - 1][1], row[i][2] - row[i - 1][2]) < 11, `gap at ${row[i][0]}`);
});
