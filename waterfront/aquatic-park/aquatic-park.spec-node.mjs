import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { conformField } from '../city/terrain.js';
import { BUILDING_A_FLOOR, LOWER_MEADOW } from '../landscape/fort-mason/lower-grade.mjs';
import { gradeNorthWaterfrontTiles, northWaterfrontGrade } from '../landscape/north-grades.mjs';
import { BUILDING_A } from '../marina-landmarks/sites.mjs';
import { roadDistance } from '../wet-pavement/road-distance.js';
import { AQUATIC_IDS, SHORE, STEPS, WEST_SAND_START, shoreAt, shoreSurface } from './site.mjs';

const bytes = readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url));
const original = decodeColliderPack(bytes).tiles;
const tiles = gradeNorthWaterfrontTiles(original);
const world = buildWorld(tiles, null, null);
const ground = (x,z) => meshGroundHeight(world,x,z);

test('Building A floor is above its entrance and four corners, with a preserved high meadow and a descendent slope', () => {
  for (const p of [BUILDING_A.sw,BUILDING_A.se,BUILDING_A.ne,BUILDING_A.nw]) assert.ok(ground(...p)<BUILDING_A_FLOOR);
  assert.ok(ground(-3376,-1158)>BUILDING_A_FLOOR-.7);
  assert.ok(ground(-3230,-1150)-ground(-3312,-1180)>10);
  for (const [x,z] of [[-3379,-1051],[-3220,-1050]]) assert.equal(northWaterfrontGrade(x,z,19),19);
});

test('The lower meadow leaves the full paved road and its sidewalk exposed', () => {
  const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url),'utf8'));
  const distance = roadDistance(roads,6);
  for(let i=0;i<LOWER_MEADOW.length;i++){
    const a=LOWER_MEADOW[i], b=LOWER_MEADOW[(i+1)%LOWER_MEADOW.length];
    for(let j=0;j<=30;j++) assert.ok(distance(a[0]+(b[0]-a[0])*j/30,a[1]+(b[1]-a[1])*j/30)>2.35);
  }
});

test('Aquatic Park preserves the footprint records used to mask generic rendering and lowers its beach under the built steps', () => {
  const ids = new Set(tiles.find(tile=>tile.tileId==='t-6_-3').buildings.map(b=>b.id));
  for(const id of AQUATIC_IDS) assert.ok(ids.has(id),id);

  for(let x=-2730;x<-2540;x+=4){
    const station=shoreAt(x);
    const { y,kind }=shoreSurface(x,station.z+2);
    assert.equal(kind,'pavement');
    assert.ok(ground(x,station.z+2) < y+.035);
    for(let i=1;i<=STEPS.count;i++) assert.equal(shoreSurface(x,station.z-(i-.5)*STEPS.run).y, y-i*STEPS.rise);
    const sand=shoreSurface(x,station.z-STEPS.count*STEPS.run-station.sand*.6);
    assert.equal(sand.kind,'sand');
    assert.ok(sand.y>0 && sand.y<y-STEPS.count*STEPS.rise);
  }
  assert.equal(shoreSurface(SHORE[0][0]-1,-1328),null);
});

test('City terrain delta and the physics world author the same lattice samples in both work areas', () => {
  for(const id of ['t-5_-3','t-6_-3','t-7_-3']){
    const src=original.find(tile=>tile.tileId===id).ground;
    const dst=tiles.find(tile=>tile.tileId===id).ground;
    const delta=conformField(src,null,northWaterfrontGrade);
    assert.ok(delta && delta.heights.some(d=>Math.abs(d)>.04));
    for(let k=0;k<src.heights.length;k++) assert.ok(Math.abs(src.heights[k]+delta.heights[k]-dst.heights[k])<1e-6);
  }
});

test('Western sand stays above the 10 m terrain triangles without a dip in the Van Ness road corridor', () => {
  for(let x=WEST_SAND_START;x<-2760;x+=.5){
    const s=shoreAt(x), top=-STEPS.count*STEPS.run;
    for(let d=top-s.sand+.01;d<top;d+=.25){
      const layer=shoreSurface(x,s.z+d);
      assert.ok(layer.kind==='sand' && ground(x,s.z+d)<layer.y+.05,`${x}, ${s.z+d}`);
    }
  }
  const oldWorld=buildWorld(original,null,null);
  const road=JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url),'utf8'));
  const points=road.edges.find(({id})=>id==='c15101000').points;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],samples=Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1]));
    for(let j=0;j<=samples;j++){
      const x=a[0]+(b[0]-a[0])*j/samples,z=a[1]+(b[1]-a[1])*j/samples;
      assert.ok(Math.abs(ground(x,z)-meshGroundHeight(oldWorld,x,z))<.18,`${x}, ${z}`);
    }
  }
});
