import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {makePath, projectOnPath} from '../../src/sim/roads.ts';
import {CURB_HEIGHT, CURB_WIDTH, segmentHeight, stoneTopIn} from '../curbs.mjs';
import {createNeighborhoodCurbs} from '../neighborhood-curbs.mjs';
import {prepareWorld} from '../world.mjs';
import {isHowardMedianPaving} from './median-paving.mjs';

const tile = new URL('../../public/tiles/sf/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, tile));
const json = name => JSON.parse(read(name));
const path = points => makePath(points.map(p=>p[0]), points.map(p=>p[1]));

test('Howard median finish follows existing walk grade on the southbound reservation', () => {
  const {world, roads} = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
  const index = createNeighborhoodCurbs(roads, world, {markings:json('street-markings.json')});
  const streets = json('sidewalks.json'), nodes = new Map(streets.nodes.map(n=>[n.id,[n.x,n.z]]));
  const walk = streets.edges.find(e=>e.id==='c12551102.L');
  const walker = path([nodes.get(walk.a), ...walk.points, nodes.get(walk.b)]);
  const edge = roads.edges.find(e=>e.id===walk.road), roadway = path(edge.points);
  const pieces = [];
  for (let cx=3; cx<=5; cx++) for (let cz=5; cz<=7; cz++) {
    pieces.push(...index.inspectChunk(cx,cz).segments);
  }
  const selected = pieces.filter(isHowardMedianPaving);
  assert.ok(selected.length>=30);
  assert.ok(pieces.some(s=>s.edge==='c12551202'));
  const length = selected.reduce((sum,s)=>sum+s.len,0);
  assert.ok(length>85 && length<92);
  for (const s of selected) {
    assert.equal(s.edge, walk.road);
    assert.equal(s.width, CURB_WIDTH);
    const x=(s.a.x+s.b.x)/2, z=(s.a.z+s.b.z)/2;
    const nx=(s.a.nx+s.b.nx)/2, nz=(s.a.nz+s.b.nz)/2;
    const at = across => [x+nx*across,z+nz*across];
    assert.ok(projectOnPath(walker,...at(s.width/2)).dist<.86);
    assert.ok(projectOnPath(roadway,...at(.2)).dist-edge.widthM/2>.15);
    assert.equal(segmentHeight(s,...at(s.width/2)), CURB_HEIGHT);
    assert.equal(segmentHeight(s,...at(-.2)),0);
    assert.ok(Number.isFinite(stoneTopIn([s],...at(s.width/2))));
    assert.ok(Math.abs((s.b.y-s.a.y)/s.len)<.04);
    assert.ok(isHowardMedianPaving({...s,a:s.b,b:s.a}));
    assert.equal(isHowardMedianPaving({...s,edge:'c12551202'}),false);
    assert.equal(isHowardMedianPaving({...s,a:{...s.a,nx:-s.a.nx}}),false);
  }
});
