import assert from 'node:assert/strict';
import test from 'node:test';
import {DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3} from 'three';
import {Builder} from './models.js';
import {addPierThreeNorth, NORTH_WING} from './pier-three-north.js';

const solid=new Builder(), plinth=new Builder(), panes=new Builder(),lights={p:[],c:[]};
addPierThreeNorth({p:(x,y,d)=>[x,y+2.849,d],builder:solid,stucco:plinth,glass:panes,lighting:lights});
const [shell,stucco,glass]=[solid,plinth,panes].map(b=>new Mesh(b.geometry(),new MeshBasicMaterial({side:DoubleSide})));
const direction=new Vector3(0,0,-1);
const hit=(mesh,x,y)=>new Raycaster(new Vector3(x,y,2),direction,0,12).intersectObject(mesh)[0]?.point.z;

test('the two workroom windows, glazed door transom and six upper sashes have measured openings and a true backing',()=>{
  const apertures=[...NORTH_WING.windows.map(w=>[...w,4.46,.135]),[...NORTH_WING.door,5.84,.135],
    ...NORTH_WING.upper.map(w=>[...w,10.23,.185])];
  for(const [a,b,y,depth] of apertures){
    const x=a+(b-a)*.345;
    assert.ok(Math.abs(hit(glass,x,y)-depth)<.001,'recessed glass sheet');
    assert.equal(hit(stucco,x,y),undefined);
    assert.ok(hit(shell,x,y)<-.43 && hit(shell,x,y)>-4.33,'closed, physically separate inner space');
  }
  assert.equal(panes.pierAlpha.length,panes.p.length/3);
  assert.ok(Math.abs(hit(shell,34.9775,4.63)-.270)<.001,'separate door leaves meet at the closed center stile');
  assert.ok(hit(shell,34.46,6.75)>.20,'the tall two-tier transom has a structural horizontal rail');
});

test('both raised-panel door leaves stop the light while both tiers of the transom admit it',()=>{
  for(const x of [34.40,35.57]){
    for(const y of [3.23,3.56,4.75,5.22]){
      assert.equal(hit(glass,x,y),undefined);
      const panel=hit(shell,x,y);
      assert.ok(panel>=.196 && panel<=.247,'complete opaque leaf including kick and field');
    }
    for(const y of [5.84,7.39]){
      assert.ok(Math.abs(hit(glass,x,y)-.135)<.001);
      assert.ok(hit(shell,x,y)<-3.7,'real glazed transom onto existing closed vestibule');
    }
  }
  assert.ok(Math.abs(hit(shell,34.98,4.75)-.27)<.001);
  assert.ok(Math.abs(hit(shell,35.1025,4.21)-.353)<.001);
});

test('sills and scored piers meet the pavement; night lighting belongs to actual room fittings',()=>{
  assert.ok(Math.abs(hit(stucco,25.15,3.81)-.702)<.001,'true plinth');
  assert.ok(Math.abs(hit(stucco,28.79,4.11)-.77)<.001,'projecting cap');
  assert.ok(Math.abs(hit(stucco,31.75,5.03)-.79)<.001,'raised structural pier');
  assert.ok(Math.abs(hit(stucco,31.75,5.33)-.60)<.001,'incised joint');
  assert.ok(hit(stucco,36.91,2.08)>.69 && hit(shell,32.35,2.10)>.46);
  assert.ok(lights.p.length>0 && lights.c.length===lights.p.length);
  assert.ok(lights.p.filter((_,i)=>i%3===2).every(d=>d<-.48),'all luminous surfaces are indoors');
  const mezzanine=lights.p.filter((_,i)=>i%3===0&&lights.p[i+1]>9.5);
  assert.ok(mezzanine.every(x=>(x>25.2&&x<26.9)||(x>33.2&&x<34.8)||(x>28.7&&x<30.25)));
  const total=solid.triangles+plinth.triangles+panes.triangles+lights.p.length/9;
  assert.ok(total<1500,'replaces two heavier generic sections');
});

test('the true cornice stays level to the north and the surveyed solid pavilion shoulder closes the south join',()=>{
  for(const x of [.04,5.36,14.72,20.369,21.44,28.90,37.37]){
    assert.ok(Math.abs(hit(stucco,x,14.15)-.96)<.001);
    assert.ok(Math.abs(hit(stucco,x,12.33)-.60)<.001);
  }
  for(const x of [.11,4.65,14.20]){
    assert.equal(hit(stucco,x,11.77),undefined,'existing northern bay has no new work below its cornice');
    assert.equal(hit(glass,x,10.80),undefined);
  }
  for(const x of [37.431,38.42,39.75]){
    assert.ok(Math.abs(hit(stucco,x,3.30)-.875)<.001);
    assert.ok(Math.abs(hit(stucco,x,10.6)-.875)<.001,'blank masonry at former orphan sash');
    assert.ok(Math.abs(hit(stucco,x,15.5)-.963)<.001,'separate, higher shoulder cap');
    assert.equal(hit(glass,x,10.50),undefined);
  }
});
