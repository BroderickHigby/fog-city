import test from 'node:test';
import assert from 'node:assert/strict';
import {entryResult,qualityResult} from './cloud-drive-verdict.mjs';
const origin='http://127.0.0.1:4100', plain=origin+'/', low={level:'low',source:'auto',step:0,pixelRatio:1};
test('normal root accepts an automatically emitted low flag while recording it, never a preselected tier or test view',()=>{
  assert.ok(entryResult(origin,plain,plain,plain,low).passed);
  const auto=entryResult(origin,plain,plain,plain+'?quality=low',low);
  assert.ok(auto.passed && auto.qualityFlagAddedByPage);
  for(const x of [
    [plain+'?quality=low',plain+'?quality=low',plain+'?quality=low',low],
    [plain,plain,plain+'?quality=low&view=wharf',low],
    [plain,plain,plain+'?quality=low',{...low,source:'flag'}],
    [plain,plain+'?quality=low',plain+'?quality=low',low],
  ])assert.equal(entryResult(origin,...x).passed,false);
});
test('a functional low-tier sample does not establish full-quality coverage; later graphics reductions stand separately',()=>{
  assert.equal(qualityResult(low,low).highQualityCoverage,'not demonstrated on low tier');
  assert.equal(qualityResult(low,low).runtimeReduction,'none observed');
  assert.equal(qualityResult(low,{...low,step:1}).runtimeReduction,'observed');
  assert.equal(qualityResult(low,null).runtimeReduction,'unknown');
});
