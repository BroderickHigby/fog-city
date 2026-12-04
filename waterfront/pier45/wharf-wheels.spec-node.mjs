import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {addWharfWheels,SIGN,WHEEL} from './wharf-wheels.js';
import {addWharfBakery} from './bakery.js';

function triangles(group){
  let n=0;group.traverse(o=>{if(o.isMesh)n+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;});return n;
}
test('Both wharf wheels retain their silhouette and use fewer triangles at distance',()=>{
  const wheels=addWharfWheels(new T.Scene(),()=>3.4);
  for(const [group,site] of [[wheels.sign,SIGN],[wheels.wheel,WHEEL]]){
    wheels.update(new T.Vector3(site.x,5,site.z));
    const [close,far]=group.children;assert.ok(close.visible&&!far.visible);
    wheels.update(new T.Vector3(site.x,3,site.z+700));assert.ok(!close.visible&&far.visible);
    assert.ok(triangles(far)<triangles(close)*.8);
    const a=new T.Box3().setFromObject(close),b=new T.Box3().setFromObject(far);
    assert.ok(a.min.distanceTo(b.min)<.25&&a.max.distanceTo(b.max)<.25);
  }
  assert.ok(wheels.nearby(SIGN).some(p=>p.x===SIGN.x));
  assert.deepEqual(wheels.nearby({x:0,z:0}),[]);
});
test('The SkyTide wheel keeps 36 level, enclosed gondolas on the same suspension pins at either detail level',()=>{
  const {wheel}=addWharfWheels(new T.Scene(),()=>3.4);
  const [close,far]=wheel.children;
  const cabins=[close.getObjectByName('Painted cabin shells, roof vents and benches'),far.getObjectByName('Distant glazed cabins')];
  const glass=close.getObjectByName('Bowed tinted cabin glazing');
  assert.equal(glass.count,36);assert.equal(glass.material.transparent,true);
  assert.deepEqual(glass.instanceMatrix.array,cabins[0].instanceMatrix.array);
  for(const body of cabins){
    assert.equal(body.count,36);
    const matrix=new T.Matrix4(),unique=new Set();
    for(let i=0;i<body.count;i++){
      body.getMatrixAt(i,matrix);
      const [x,y,z]=new T.Vector3().setFromMatrixPosition(matrix).toArray();
      assert.ok(Math.abs(Math.hypot(x,y-24.40)-20.70)<.00001);
      assert.equal(z,0);unique.add(x+','+y);
      assert.deepEqual(new T.Vector3().setFromMatrixColumn(matrix,1).toArray(),[0,1,0]);
    }
    assert.equal(unique.size,36);
  }
  assert.deepEqual(cabins[0].instanceMatrix.array,cabins[1].instanceMatrix.array);
});
test('The SkyTide wheel rim, truss and cabin LEDs follow the scene light factor at both distances',()=>{
  const ride=addWharfWheels(new T.Scene(),()=>3.4);
  const eye=new T.Vector3(WHEEL.x,4,WHEEL.z);
  for(const [distance,amount] of [[0,0],[10,.45],[600,1],[610,0]]){
    ride.update(eye.clone().add(new T.Vector3(distance,0,0)),amount);
    const active=ride.wheel.children.find(g=>g.visible);
    for(const name of ['Rim, spindle and truss LEDs','Cabin marker lights']){
      const mesh=active.getObjectByName(name);
      assert.equal(mesh.visible,amount>0);assert.equal(mesh.material.opacity,amount);
    }
  }
});
test('The bakery replaces only its original survey mesh',()=>{
  const source={id:'201006.0001962',baseY:3.63},scene=new T.Scene();
  assert.deepEqual(addWharfBakery(scene,{tiles:[]}).replacedBuildings,[]);
  assert.deepEqual(addWharfBakery(scene,{tiles:[{buildings:[source]}]}).replacedBuildings,[source]);
  assert.ok(new T.Box3().setFromObject(scene).max.y>15);
});
