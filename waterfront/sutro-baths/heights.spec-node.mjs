import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { passCullFor } from '../../src/render/pass-cull.ts';
import { createConifers } from '../alamo-square/conifers.js';
import { CURB_WIDTH } from '../curbs.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { loadRaceCity } from '../race/field-table.mjs';
import { addHeights, heightsPlants } from './heights.js';
import { X, Y, Z, SUTRO_VIEW, sutroFloor } from './site.mjs';

const {world,roads}=await loadRaceCity();
const ground=(x,z)=>meshGroundHeight(world,x,z);
const street=roads.edges.find(edge=>edge.id===SUTRO_VIEW.streetEdge);
const width=street.widthM/2+CURB_WIDTH;

// Independent clearance against the entire road polyline, including the bend.
function clearance(x,z) {
  let best=Infinity;
  for(let i=1;i<street.points.length;i++) {
    const [a,b]=street.points[i-1], [u,v]=street.points[i];
    const dx=u-a, dz=v-b;
    const t=Math.min(1, Math.max(0, ((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)));
    const rx=x-a-t*dx, rz=z-b-t*dz;
    best=Math.min(best,rx*rx+rz*rz);
  }
  return Math.sqrt(best)-width;
}

test('Sutro Heights planting is grounded inside the bend and clear of the stairs and sidewalk',()=>{
  const {trees,shrubs}=heightsPlants(ground);
  assert.ok(trees.some(t=>t.x< -10520 && t.z<1890 && t.height>10));
  assert.ok(shrubs.some(t=>t.x< -10530 && t.z<1870));
  for(const {x,y,z,size} of [...trees,...shrubs]) {
    const base=ground(x,z);
    assert.ok(y<=base && y>base-.4);
    assert.equal(sutroFloor(x,z),null);
    // An envelope around all three evergreen shrub model levels, and the trunk base.
    assert.ok(clearance(x,z)>(size?1.25*size:1)+.3);
  }
});

test('the ledges and grass clear Point Lobos on both settings and the cypresses keep their roots as detail changes',()=>{
  for(const low of [true,false]) {
    const root=new Group();
    root.position.set(X,Y,Z);
    const update=addHeights(root,ground,low);
    root.updateMatrixWorld(true);
    const p=new Vector3();
    const cut=root.getObjectByName('Sutro Heights · rock cut');
    const grass=root.getObjectByName('Sutro Heights · roadside grass');
    assert.equal(Boolean(grass),!low);
    for (const m of low?[cut]:[cut,grass]) {
      const position=m.geometry.attributes.position;
      let nearTaxi=0;
      for(let k=0;k<position.count;k++){
        p.fromBufferAttribute(position,k).applyMatrix4(m.matrixWorld);
        assert.ok(clearance(p.x,p.z)>.3);
        if(p.x< -10530 && p.z<1870) nearTaxi++;
      }
      assert.ok(nearTaxi>100,'slope in the taxi sightline');
    }
    const roots=[];
    for(const eye of [new Vector3(-10558,29.85,1845),new Vector3(X,Y,Z)]) {
      update({position:eye});
      const places=[];
      root.traverse(m=>{
        if(!m.isInstancedMesh || !m.name.endsWith(':wood')) return;
        for(let i=0;i<m.count;i++) {
          p.fromArray(m.instanceMatrix.array,i*16+12).applyMatrix4(m.matrixWorld);
          assert.ok(Math.abs(ground(p.x,p.z)-p.y-.19)<.002);
          places.push([p.x,p.z]);
        }
      });
      assert.ok(places.length>0);
      roots.push(places.sort((a,b)=>a[0]-b[0]));
    }
    assert.deepEqual(roots[0],roots[1]);
  }
});

test('only the new skyline extends cypress detail, and the pool view culls the grove',()=>{
  const trees=[{form:'cypress',height:12,crown:14,turn:1,x:0,y:0,z:0}];
  const plain=createConifers(trees);
  plain.update(new Vector3(64,6,0));
  assert.ok(plain.info().nearTriangles>0);
  plain.update(new Vector3(70,6,0));
  assert.equal(plain.info().nearTriangles,0);

  const scene=new Scene(), root=new Group();
  root.position.set(X,Y,Z);
  scene.add(root);
  const update=addHeights(root,ground,false,scene);
  const camera=new PerspectiveCamera(56,1.7,.1,2000);
  function visible(x,y,z,tx,ty,tz) {
    camera.position.set(x,y,z);
    camera.lookAt(tx,ty,tz);
    update(camera);
    scene.updateMatrixWorld(true);
    passCullFor(scene).run(null,scene,camera);
    let count=0;
    root.traverse(m=>{
      if(!m.isInstancedMesh || !m.name.endsWith('near:wood')) return;
      m.onBeforeRender();
      count+=m.count;
      m.onAfterRender();
    });
    return count;
  }
  assert.ok(visible(-10558,29.85,1845,-10539,30,1864)>10);
  assert.equal(visible(X-11.5,Y+1.7,Z+51,X-11.5,Y+1.7,Z),0);
});
