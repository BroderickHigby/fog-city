import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, ShaderLib } from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { windowRows } from './cliff-windows.js';

// Node has no Canvas2D. Exercise the public row builder, checking the mesh,
// texture sizes and live light binding without simulating rasterization.
test('turned bays and street sashes share a batch and retain their rooms on low',t=>{
  const previous=globalThis.document;
  t.after(()=>{
    if(previous===undefined) delete globalThis.document;
    else globalThis.document=previous;
  });
  const gradient=()=>({addColorStop(){}});
  const context=new Proxy({createLinearGradient:gradient,createRadialGradient:gradient},{
    get:(obj,key)=>obj[key]??(()=>{}),
  });
  globalThis.document={createElement:()=>({getContext:()=>context})};

  function facade(low) {
    const house=new Group(),panes=windowRows(house,low);
    panes.row(12,0,0,Math.PI/2,42,4,21);
    panes.row(0,0,21,0,22,4,11);
    panes.row(10,0,20,Math.PI/4,2,3.6,1);
    panes.finish();
    assert.equal(house.children.length,1);
    const {geometry,material}=house.children[0];
    assert.equal(material.transparent,false);
    assert.equal(material.emissiveMap.image.width,low?512:1024);
    assert.equal(material.map.image.height,low?512:1024);
    const shader={...ShaderLib.standard,uniforms:{}};
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.fcNight,fcUniforms.fcNight);
    const {position,room,normal}=geometry.attributes;
    assert.equal(position.count,room.count);
    assert.ok(position.array.every(Number.isFinite));
    assert.ok(Math.abs(normal.getX(0)-1)<1e-5);
    const seen=[];
    for(let i=0;i<room.count;i+=4){
      const u=room.getX(i),v=room.getY(i);
      assert.ok(0<=u&&u<=.75&&0<=v&&v<=.75);
      if(normal.getX(i)>.999&&position.getX(i)===12) seen.push([u,v,room.getZ(i)]);
    }
    assert.equal(seen.length,21);
    assert.ok(new Set(seen.map(([u,v])=>u+4*v)).size>=8);
    geometry.computeBoundingBox();
    assert.ok(Math.abs(geometry.boundingBox.max.z-(low?21:21.142))<1e-4);
    return seen;
  }
  assert.deepEqual(facade(false),facade(true));
});
