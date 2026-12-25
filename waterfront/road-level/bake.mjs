// node waterfront/road-level/bake.mjs
// Finds the streets that are not level (../city-surfaces/road-level.mjs), gives each its own profile
// (solve.mjs) and writes them for the game (stations.mjs). Run it again after a change to the roads, their
// widths or the ground, then renew the list of what is left: node waterfront/city-surfaces/road-level.mjs --write
import fs from 'node:fs';
import { meshGroundHeight, heightOnField } from '../../src/sim/world.ts';
import { findUneven, onGround } from '../city-surfaces/road-level.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { useStations } from './index.mjs';
import { solveStreets } from './solve.mjs';
import { indexStations, levelHeights } from './surface.mjs';
import { packStreets, unpackStreets } from './pack.mjs';

const file = new URL('./stations.mjs', import.meta.url);
const save = text => fs.writeFileSync(file, '// Written by bake.mjs, read by pack.mjs.\nexport const STATIONS = `' + text + '`;\n');
useStations('');
const { world, roads } = await loadRaceCity(), old = (x, z) => meshGroundHeight(world, x, z);
const solved = solveStreets(roads.edges.filter(onGround), old), first = findUneven(roads, old), own = new Set(first.streets.map(f => f.id));
for (const [id, { moved }] of solved) if (moved > .05) own.add(id.split('/')[0]); // (beside a street that was: solve.mjs couple)

let text = '', left = first;
for (let round = 0; round < 3; round++) {
  // A street that keeps its ground is written only where a level one is near it.
  const near = new Set(), key = (x, z) => Math.round(x / 40) + ',' + Math.round(z / 40);
  for (const id of solved.keys()) if (own.has(id.split('/')[0])) for (const [x, z] of solved.get(id).points) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) near.add(key(x + 40 * i, z + 40 * k));
  const streets = [];
  for (const [id, { half, points }] of solved) {
    if (own.has(id.split('/')[0])) { streets.push({ half, own: true, points }); continue; }
    let run = [];
    for (const p of [...points, null]) if (p && near.has(key(p[0], p[1]))) run.push([p[0], p[1], 0, 0]);
      else { if (run.length > 1) streets.push({ half, own: false, points: run }); run = []; }
  }
  text = packStreets(streets);
  const tiles = new Map();
  for (const [id, list] of indexStations(unpackStreets(text))) {
    const [tx, tz] = id.slice(1).split('_').map(Number);
    tiles.set(id, { x0: tx * 500, z0: tz * 500, nx: 201, nz: 201, cellSizeM: 2.5, heights: levelHeights(list, tx, tz, old).heights });
  }
  left = findUneven(roads, (x, z) => { const f = tiles.get('t' + Math.floor(x / 500) + '_' + Math.floor(z / 500)); return f ? heightOnField(f, x, z) : old(x, z); });
  console.log(own.size, 'streets,', tiles.size, 'tiles:', first.faulty, 'faulty places before,', left.faulty, 'after, of', left.places);
  const size = own.size;
  for (const f of left.streets) own.add(f.id);
  if (own.size === size) break;
}
save(text);
