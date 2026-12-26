import test from 'node:test';
import assert from 'node:assert/strict';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { Builder } from './models.js';
import { addPierThreePair } from './pier-three-pair.js';

const shell=new Builder(),plaster=new Builder(),glass=new Builder(),lamp={p:[],c:[]};
const bounds={from:68.30084,to:79.33};
addPierThreePair({p:(x,y,d)=>[x,y,d],builder:shell,stucco:plaster,glass,lighting:lamp,...bounds});
const material=new MeshBasicMaterial({side:DoubleSide});
const tint=glass.c; // (geometry() lets a builder's own lists go: ../spent-lists.mjs)
const [solid,near,clear]=[shell,plaster,glass].map(b=>new Mesh(b.geometry(),material));
const inward=new Vector3(0,0,-1);
const distance=(x,y,mesh)=>new Raycaster(new Vector3(x,y,1),inward,0,10).intersectObject(mesh)[0]?.distance;

test('the two tall square lights have transoms, dark muntins and recessed glass with closed rooms behind',()=>{
  for(const [x,lo,hi] of [[72.49,.66,4.64],[76.22,.66,4.64],[71.83,6.23,8.59],[73.69,6.23,8.59],[75.58,6.23,8.59],[77.48,6.23,8.59]]){
    const upper=lo>5, y=lo+(hi-lo)*.39;
    assert.ok(Math.abs(distance(x,y,clear)-(upper?1.345:1.391))<.002,'recessed full glass');
    assert.ok(distance(x,y,solid)>1.5&&distance(x,y,solid)<5.3,'room backs it');
    assert.equal(distance(x,y,near),undefined,'opening cut through the new lime plaster');
    const transom=upper?(lo+hi)*.5:hi-(hi-lo)*.305;
    assert.ok(distance(x,transom,solid)<1.32,'actual meeting rail in front of the glazing');
  }
  assert.equal(glass.pierAlpha.length,glass.p.length/3);
});

test('solid footing and the distance shell flank the windows without covering their glass',()=>{
  for(const x of [68.34,71.63,74.62,78.80,79.30]){
    assert.ok(distance(x,-1.17,near)<1.01,'footing extends below the sidewalk');
    assert.ok(distance(x,-1.17,solid)<1.12,'far shell retains its grounded toe');
  }
  for(const [x,y] of [[69.83,3.41],[74.61,2.7],[78.30,4.12],[74.69,7.21]]){
    assert.ok(distance(x,y,near)<1.01);
    assert.ok(distance(x,y,solid)<1.12);
  }
  assert.ok(lamp.p.length>0&&lamp.c.length===lamp.p.length);
  assert.ok(Math.min(...lamp.p.filter((_,i)=>i%3===2))>=-4.25,'lit surfaces are inside the room');
  assert.ok(Math.max(...lamp.p.filter((_,i)=>i%3===2))<-.64,'no luminous plaster');
});

test('continuous capped plinth connects both sills and the two grounded light sources stay bounded',()=>{
  for(const x of [69.2,72.63,74.60,76.52,78.91]){
    assert.ok(Math.abs(distance(x,.46,near)-.896)<.001);
    assert.ok(Math.abs(distance(x,.62,near)-.815)<.001);
  }
  const desk=[],shelves=[],upper=[];
  for(let i=0;i<lamp.p.length;i+=3){
    const [x,y,d]=lamp.p.slice(i,i+3);
    if(y>6){upper.push(x);continue;}
    if(x<74.1){desk.push(x);continue;}
    assert.ok(x>=75.24&&x<=77.31&&y>=1.30&&y<=2.46&&d<=-3.0&&d>=-3.51,'light reflects inside cabinet');
    shelves.push(x);
  }
  assert.ok(desk.length&&shelves.length&&Math.min(...desk)>71.23);
  assert.ok(upper.every(x=>x>73.15&&x<76.43),'outer two offices remain unlit');
  assert.ok(tint.every(channel=>channel<.08),'clear sash uses dark linear tint in the shared environment-lit material');
});
