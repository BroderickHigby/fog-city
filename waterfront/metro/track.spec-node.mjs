import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {trackGeometry} from './index.js';
import {metroRoute} from './route.mjs';

const muni=JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/muni.json',import.meta.url)));

test('the bed, the slots and the rails look up and lie over the paint of a crossing',()=>{
  const g=trackGeometry(metroRoute(muni),()=>0),p=g.attributes.position,n=g.attributes.normal;
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3();
  let flat=0;
  for(let i=0;i<p.count;i+=3){
    a.fromBufferAttribute(p,i);b.fromBufferAttribute(p,i+1);c.fromBufferAttribute(p,i+2);
    if(Math.max(a.y,b.y,c.y)>.3||a.y===b.y&&Math.abs(a.y-.2)<1e-6) continue; // platforms, wires, poles and their feet
    const up=b.sub(a).cross(c.sub(a)).normalize().y;
    // (seen from its back, a face turns its normal over, and the bed would be black)
    if(up<.99||n.getY(i)<.99||a.y<.22) {assert.fail(`triangle ${i/3}: looks ${up.toFixed(2)}, height ${a.y.toFixed(3)}`);}
    flat++;
  }
  assert.ok(flat>8000,`${flat} triangles`);
});
