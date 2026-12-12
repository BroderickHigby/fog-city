import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Mesh, Vector3 } from 'three';
import { characterFor } from '../../src/render/crowd-humans.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { createPortraits, sculptFace } from './portraits.mjs';

const io = new NodeIO();
async function head(file) {
  const doc = await io.readBinary(await readFile(new URL('../../public/'+file, import.meta.url)));
  const face = doc.getRoot().listMeshes()[0].listPrimitives()[1];
  assert.equal(face.getMaterial().getName(), 'crowd_face');
  const source = new BufferGeometry();
  for (const key of ['POSITION','NORMAL']) {
    source.setAttribute(key.toLowerCase(), new BufferAttribute(face.getAttribute(key).getArray(), 3));
  }
  source.setAttribute('uv2', new BufferAttribute(new Float32Array(source.attributes.position.count*2).fill(.5), 2));
  return source;
}

test('all rider faces accept small smooth changes without changing body or hair vertices', async () => {
  for (const file of RIDER_FILES) {
    const source = await head(file);
    source.attributes.uv2.setX(0, 1/6);
    source.attributes.uv2.setX(1, 5/6);
    const p = source.attributes.position, rest = p.array.slice(), a = new Vector3(), b = new Vector3();
    for (let profile=0;profile<4;profile++) {
      const result = sculptFace(source, profile);
      const {position,normal} = result.attributes;
      assert.equal(position.count,p.count);
      let moved=0;
      for (let i=0;i<p.count;i++) {
        const shift = a.fromBufferAttribute(position,i).distanceTo(b.fromBufferAttribute(p,i));
        assert.ok(shift < .008, file);
        if (i<2) assert.equal(shift,0);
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

test('pedestrians reuse the same face for a profile and release it once',async()=>{
  const source=await head(RIDER_FILES[0]), portraits=createPortraits();
  function fit(id){
    const mesh=new Mesh(source);
    mesh.material.side=DoubleSide;
    mesh.userData.crowdCompact=true;
    portraits.fit(mesh,id);
    assert.equal(mesh.material.side,FrontSide);
    return mesh;
  }
  const cast=RIDER_FILES.length;
  const repeat=pass=>Array.from({length:cast},(_,i)=>i+pass*cast).find(id=>characterFor(id,cast)===0);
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
