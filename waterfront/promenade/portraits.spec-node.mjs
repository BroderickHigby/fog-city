import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Mesh, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { saveCrowdMemory } from '../../src/render/crowd-avatar-compact.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { createPortraits, sculptFace } from './portraits.mjs';

const io = new NodeIO();
async function head(file) {
  const doc = await io.readBinary(await readFile(new URL('../../public/'+file, import.meta.url)));
  const parts = doc.getRoot().listMeshes()[0].listPrimitives();
  assert.equal(parts[1].getMaterial().getName(), 'crowd_face');
  const geometry = parts.map((part, index) => {
    const g = new BufferGeometry();
    for (const key of ['POSITION','NORMAL']) {
      g.setAttribute(key.toLowerCase(), new BufferAttribute(part.getAttribute(key).getArray(), 3));
    }
    const uv2 = new BufferAttribute(new Float32Array(g.attributes.position.count*2), 2);
    for (let i=0;i<uv2.count;i++) uv2.setXY(i, (index+.5)/parts.length, .5);
    return g.setAttribute('uv2', uv2);
  });
  const start = geometry[0].attributes.position.count;
  const end = start + geometry[1].attributes.position.count;
  return { source: mergeGeometries(geometry), sourcePrimitives: parts.length, start, end };
}

test('all rider faces accept small smooth changes without changing body or hair vertices', async () => {
  for (const file of RIDER_FILES) {
    const {source, sourcePrimitives, start, end} = await head(file);
    const p = source.attributes.position, rest = p.array.slice(), a = new Vector3(), b = new Vector3();
    for (let profile=0;profile<4;profile++) {
      const result = sculptFace(source, profile, sourcePrimitives);
      assert.ok(result, file);
      const {position,normal} = result.attributes;
      assert.equal(position.count,p.count);
      let moved=0;
      for (let i=0;i<p.count;i++) {
        const shift = a.fromBufferAttribute(position,i).distanceTo(b.fromBufferAttribute(p,i));
        assert.ok(shift < .008, file);
        if (i<start || i>=end) assert.equal(shift,0,file);
        if (shift>.001) {
          assert.ok(Math.abs(a.fromBufferAttribute(normal,i).length()-1)<.0001);
          moved++;
        }
      }
      assert.ok(moved>75, file);
      assert.deepEqual(p.array,rest);
    }
  }
});

test('the two-part rider reuses the same face for a profile and releases it once',async()=>{
  const slot=RIDER_FILES.findIndex(file=>file.endsWith('/Male_Adult_12.glb'));
  const {source,sourcePrimitives}=await head(RIDER_FILES[slot]), portraits=createPortraits();
  assert.equal(sourcePrimitives,2);
  function fit(id){
    const mesh=new Mesh(source);
    mesh.material.side=DoubleSide;
    mesh.userData.crowdCompact=true;
    mesh.userData.sourcePrimitives=sourcePrimitives;
    portraits.fit(mesh,id);
    assert.equal(mesh.material.side,FrontSide);
    return mesh;
  }
  const cast=RIDER_FILES.length;
  const repeat=pass=>Array.from({length:cast},(_,i)=>i+pass*cast).find(id=>characterFor(id,cast)===slot);
  const a=fit(repeat(0)), b=fit(repeat(1));
  assert.notEqual(a.geometry,b.geometry);
  assert.equal(fit(repeat(2)).geometry,a.geometry);
  let released=0;
  a.geometry.addEventListener('dispose',()=>released++);
  b.geometry.addEventListener('dispose',()=>released++);
  portraits.fit(a,0);
  assert.equal(released,0);
  portraits.dispose();
  assert.equal(released,2);
});

test('the faces go with the body they were made from, and a phone keeps one for each character',async t=>{
  t.after(()=>saveCrowdMemory());
  const slot=RIDER_FILES.findIndex(file=>file.endsWith('/Male_Adult_12.glb'));
  const {source,sourcePrimitives}=await head(RIDER_FILES[slot]), portraits=createPortraits();
  function fit(){
    const mesh=new Mesh(source);
    mesh.material.side=DoubleSide;
    Object.assign(mesh.userData,{crowdCompact:true,sourcePrimitives});
    portraits.fit(mesh,slot);
    assert.equal(mesh.material.side,FrontSide);
    return mesh.geometry;
  }
  const face=fit();
  assert.notEqual(face,source);
  let released=0;
  face.addEventListener('dispose',()=>released++);
  source.dispose();
  assert.equal(released,1);
  assert.notEqual(fit(),face,'a body that comes back gets a new face');
  portraits.dispose();
  assert.equal(released,1);
  saveCrowdMemory({plain:true});
  assert.equal(fit(),source);
});
