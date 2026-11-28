import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { heightOnField } from '../../src/sim/world.ts';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { arcLengths, pointAt } from '../marine-drive/corridor.mjs';
import { wheelSupports } from '../suspension.mjs';
import { bryantSections, bryantWall, correctBryantCollider, delanceySections } from './bryant-grade.mjs';
import { correctBryantTile } from './bryant-render.js';

const tiles = new URL('../../public/tiles/sf/',import.meta.url);
const original=JSON.parse(fs.readFileSync(new URL('t0_2.collider.json',tiles)));
const tile=correctBryantCollider(original);
const contact=(x,z)=>heightOnField(tile.ground,x,z);

test('the cab’s four tires stay on each surveyed street across both traffic lanes',()=>{
  for (const [line,offsets] of [[bryantSections,[-4,0,3.5]],[delanceySections,[-2.2,0,2.2]]]) {
    const stations=arcLengths(line);
    for(let s=4;s<stations.at(-1)-4;s+=.75) {
      const p=pointAt(line,stations,s);
      const j=stations.findIndex(v=>v>=s);
      const ratio=(s-stations[j-1])/(stations[j]-stations[j-1]);
      const profile=line[j-1][2]+(line[j][2]-line[j-1][2])*ratio;
      for(const offset of offsets) {
        const x=p.x+p.dz*offset,z=p.z-p.dx*offset;
        const wheel=wheelSupports({x,z,heading:Math.atan2(p.dx,-p.dz)},contact);
        assert.ok(Math.abs(profile-contact(x,z))<.055,'lane centre deviates from street grade');
        for(const [left,right] of [[0,1],[2,3]]) assert.ok(Math.abs(wheel[left]-wheel[right])<.055,'axle crossed the other terrace');
        for(const [front,rear] of [[0,2],[1,3]])assert.ok(Math.abs(wheel[front]-wheel[rear])<.31,'longitudinal step under a tire');
      }
    }
  }
  assert.equal(correctBryantCollider(tile),tile,'streaming a corrected tile twice leaves it intact');
});

test('the retaining wall, asphalt and ground meet on the shipped tile',async t=>{
  // Only the photo sampler needs a DOM. The shipped glTF, its road drape and its geometry are real.
  t.mock.method(T.TextureLoader.prototype,'load',()=>new T.Texture());
  const buffer=fs.readFileSync(new URL('t0_2.glb',tiles));
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const {scene}=await loader.parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'');
  correctBryantTile('t0_2',scene,tile.ground);
  scene.updateMatrixWorld(true);
  const asphalt=scene.getObjectByName('roads');
  assert.ok(asphalt?.isMesh);
  const repaired=drapePavement(asphalt.geometry,asphalt.matrixWorld,[tile.ground]);
  if(repaired)asphalt.geometry=repaired;
  // On the two parallel carriageways a vertical ray must find road paint immediately above
  // the exact heightfield sampled by the suspension. An upper-lane hit on Delancey fails.
  const down=new T.Vector3(0,-1,0), ray=new T.Raycaster();
  for(const [x,z] of [[211,1177],[224,1184],[225.92,1160.45],[252.63,1143.61],[266.83,1113.4],[223.3,1191]]) {
    ray.set(new T.Vector3(x,55,z),down);
    const hit=ray.intersectObject(asphalt,false)[0];
    assert.ok(hit, 'carriageway rendered at '+x+','+z);
    const clearance=hit.point.y-contact(x,z);
    assert.ok(clearance>=-.008 && clearance<.28,'pavement clearance '+clearance+' at '+x+','+z);
  }
  for(const p of bryantWall) {
    assert.ok(Math.abs(contact(...p.edge)-contact(...p.toe))<.14,'a terrain triangle can show through the lower street wall');
  }
});
