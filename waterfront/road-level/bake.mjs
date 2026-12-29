// node waterfront/road-level/bake.mjs
// Finds the streets that are not level (../city-surfaces/road-level.mjs), gives each its own profile
// (solve.mjs) and writes them for the game (stations.mjs). Run it again after a change to the roads, their
// widths or the ground, then renew the list of what is left: node waterfront/city-surfaces/road-level.mjs --write
import fs from 'node:fs';
import { meshGroundHeight, heightOnField } from '../../src/sim/world.ts';
import { findUneven, onGround } from '../city-surfaces/road-level.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { useStations } from './index.mjs';
import { ungradeCourse } from '../city-surfaces/course-grade.mjs';
import { GAPS, inLevel, keeps, racedStreets, trackBed } from './keeps.mjs';
import { CREST_KEPT, GROUND, solveStreets } from './solve.mjs';
import { indexStations, levelHeights } from './surface.mjs';
import { packStreets, unpackStations } from './pack.mjs';

const file = new URL('./stations.mjs', import.meta.url);
const save = text => fs.writeFileSync(file, '// Written by bake.mjs, read by pack.mjs.\nexport const STATIONS = `' + text + '`;\n');
useStations('');
const { world, roads } = await loadRaceCity(), driven = (await loadRaceCity()).world;
// (a tile with level streets has no race course grade of its own any more: course-grade.mjs)
for (const grade of [world.californiaCrest, world.hydeCrest, ...[...world.courseGrades].reverse(), world.courseGrade]) ungradeCourse(grade);
const old = (x, z) => meshGroundHeight(world, x, z), graded = (x, z) => meshGroundHeight(driven, x, z);
const raced = racedStreets(roads), streets = roads.edges.filter(onGround).map(e => ({ ...e, raced: raced.has(e.id) }));
// So far only the streets in the west, the south, the islands and upper Market Street (keeps.mjs inLevel) are laid level: a tile with level streets takes longer to build while the player
// drives, and the rest of the city follows when its tiles are stored ready made (issue 509). `--all` lays them all.
const west = new Set(streets.filter(e => process.argv.includes('--all') || inLevel(e)).map(e => e.id)), keep = keeps(world, roads);
// (every other street stays on the ground of the survey, and the level ones run into it)
const solved = solveStreets(streets, old, (id, ...at) => west.has(id) ? keep(id, ...at) : GROUND, graded), first = findUneven(roads, old), own = new Set(first.streets.map(f => f.id)), lifted = [];
for (const [id, { moved, kept }] of solved) if (moved > .05 || kept.some(k => k >= CREST_KEPT)) own.add(id.split('/')[0]); // (beside a street that was: solve.mjs settle)
// (a street whose corner is lifted or cut by a street that crosses it would keep an edge there)
const LIFT = .08;
for (const [id, { points }] of solved) if ([points[0], points.at(-1)].some(p => Math.abs(p[2] - old(p[0], p[1])) > LIFT)
  // (and a street that a race course had smoothed: that grade is gone where streets are level)
  || points.some(p => Math.abs(graded(p[0], p[1]) - old(p[0], p[1])) > .03)) lifted.push(id.split('/')[0]);
console.log(lifted.filter(id => !own.has(id)).length, 'streets with a corner that moved'); for (const id of lifted) own.add(id);

const onlyWest = () => { for (const id of own) if (!west.has(id)) own.delete(id); };
onlyWest();

const muni = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/muni.json', import.meta.url)));
const beside = [...GAPS, trackBed(roads, muni, old)];
let text = '', left = first;
for (let round = 0; round < 3; round++) {
  // A street that keeps its ground is written only where a level one is near it.
  const near = new Set(), key = (x, z) => Math.round(x / 40) + ',' + Math.round(z / 40);
  for (const id of solved.keys()) if (own.has(id.split('/')[0])) for (const [x, z] of solved.get(id).points) for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) near.add(key(x + 40 * i, z + 40 * k));
  const streets = beside.map(({ half, own, points }) => ({ half, own, points: points.map(p => [...p, 0, 0]) }));
  for (const [id, { half, points, kept, mid }] of solved) {
    if (own.has(id.split('/')[0])) {
      // (in runs: where the ground is kept, where a crest is, and the rest)
      const kind = i => kept[i] === GROUND && kept[i - 1] === GROUND ? 0 : mid[i - 1] ? 2 : 1;
      for (let a = 0, i = 1; i < points.length; i++) {
        if (i + 1 < points.length && kind(i) === kind(i + 1)) continue;
        const run = points.slice(a, i + 1), k = kind(i);
        streets.push({ half, own: k > 0, sharp: k === 2, points: k === 0 ? run.map(p => [p[0], p[1], 0, 0]) : k === 2 ? run.flatMap((p, j) => j ? [mid[a + j - 1], p] : [p]) : run });
        a = i;
      }
      continue;
    }
    let run = [];
    for (const p of [...points, null]) if (p && near.has(key(p[0], p[1]))) run.push([p[0], p[1], 0, 0]);
      else { if (run.length > 1) streets.push({ half, own: false, points: run }); run = []; }
  }
  text = packStreets(streets);
  const tiles = new Map(), stations = indexStations(unpackStations(text));
  for (const id of stations.ids()) {
    const [tx, tz] = id.slice(1).split('_').map(Number);
    tiles.set(id, { x0: tx * 500, z0: tz * 500, nx: 201, nz: 201, cellSizeM: 2.5, heights: levelHeights(stations.of(id), tx, tz, old).heights });
  }
  left = findUneven(roads, (x, z) => { const f = tiles.get('t' + Math.floor(x / 500) + '_' + Math.floor(z / 500)); return f ? heightOnField(f, x, z) : old(x, z); });
  console.log(own.size, 'streets,', tiles.size, 'tiles:', first.faulty, 'faulty places before,', left.faulty, 'after, of', left.places);
  const size = own.size;
  for (const f of left.streets) own.add(f.id);
  onlyWest();
  if (own.size === size) break;
}
save(text);
