import test from 'node:test';
import assert from 'node:assert/strict';
import {curveRadius,samplePath,roadFlags} from './road-audit-core.mjs';
const path=(xs,zs)=>({xs,zs});
test('curve radius measures a known arc and ignores collinear points',()=>{
 assert.equal(curveRadius({x:1,z:0},{x:0,z:1},{x:-1,z:0}),1.0000000000000002);
 assert.equal(curveRadius({x:0,z:0},{x:1,z:0},{x:2,z:0}),Infinity);
});
test('distance samples stay uniform through short segments and include the endpoint',()=>{
 assert.deepEqual([...samplePath(path([0,1,1,5],[0,0,0,0]),2)].map(p=>p.x),[0,2,4,5]);
});
test('finds an obstructed lane without incorrectly flagging the street center',()=>{
 const edge={center:path([0,10],[0,0]),lanePaths:[[path([0,10],[2,2])],[]]};
 const scan=roadFlags(edge,({x,z})=>x>=4&&x<=8&&z>1?['facade']:[]);
 assert.deepEqual(scan.overlaps,[{id:'facade',point:{x:4,z:2},center:false,lanes:['lane-0-0']}]);
 assert.deepEqual(roadFlags(edge,()=>[]).overlaps,[]);
});
test('two directions on the same edge keep one shared center witness',()=>{
 const edge={center:path([0,10],[0,0]),lanePaths:[[path([0,10],[2,2])],[path([10,0],[-2,-2])]]};
 const scan=roadFlags(edge,({x})=>x>=4&&x<=8?['corner']:[]);
 assert.equal(scan.overlaps.length,1);
 assert.equal(scan.overlaps[0].center,true);
 assert.deepEqual(scan.overlaps[0].lanes,['lane-0-0','lane-1-0']);
});
