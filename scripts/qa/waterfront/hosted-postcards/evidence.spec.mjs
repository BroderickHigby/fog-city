import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { selectIds, inspect } from './evidence.mjs';
const defs = ['a','b','c','d','e'].map(id=>({id}));
test('shards cover each selected camera once in canonical order',()=>{
  assert.deepEqual([0,1,2,3].flatMap(i=>selectIds(defs,'',i,4)),defs.map(v=>v.id));
  assert.deepEqual([0,1,2,3].flatMap(i=>selectIds(defs,'e,b',i,4)),['b','e']);
  assert.throws(()=>selectIds(defs,'typo',0,4));assert.throws(()=>selectIds(defs,'b,b',0,4));
});
test('outcome distinguishes complete evidence from a false-green comparison',()=>{
  const dir=mkdtempSync(join(tmpdir(),'fog-postcard-unit-'));
  try {
    const png=Buffer.from('fixture for integrity check');
    const row={pngSha256:createHash('sha256').update(png).digest('hex'),settled:true,draws:4,triangles:8,errors:[]};
    const save=r=>writeFileSync(join(dir,'capture.json'),JSON.stringify({views:{a:r},hold:true}));
    assert.equal(inspect(dir,['a']).faults.length,1);
    save(row);assert.equal(inspect(dir,['a']).faults.length,1);
    writeFileSync(join(dir,'a.png'),png);assert.deepEqual(inspect(dir,['a']).faults,[]);
    save({...row,unsettled:true});assert.match(inspect(dir,['a']).faults[0],/settle/);
    save({...row,errors:['camera moved']});assert.match(inspect(dir,['a']).faults[0],/camera moved/);
    save(row);writeFileSync(join(dir,'a.png'),'bad');assert.match(inspect(dir,['a']).faults[0],/checksum/);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
