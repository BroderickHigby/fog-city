import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeJunction,buildMarkingMeshes} from '../../src/render/street-markings.ts';
import {surveyedThirdCrossing,crossingBlend,crossingRibbonDrop} from './crossing.mjs';
import {streetXZ} from './grade.mjs';

test('the surveyed Third approach fits its ten bars and stop line over lowered ground-level asphalt',()=>{
  const raw=JSON.parse(readFileSync(new URL('../../public/tiles/sf/street-markings.json',import.meta.url)));
  const updated=surveyedThirdCrossing(raw),i=updated.junctions.findIndex(j=>j.id==='n24583000');
  assert.ok(i>=0);
  assert.equal(updated.junctions[i],surveyedThirdCrossing(updated).junctions[i]);
  assert.ok(updated.junctions.every((j,k)=>k===i||j===raw.junctions[k]));
  const junction=decodeJunction(updated.junctions[i]),leg=junction.legs.find(l=>l.edge==='c170000');
  assert.deepEqual([leg.from,leg.to,leg.stopAt,leg.barCentres.length],[8.65,13.32,14.9,10]);
  const mesh=buildMarkingMeshes([junction],()=>8);
  for(const [name,expected] of [['paint',8.047],['patch',8.029]]) {
    const ys=mesh[name].positions.filter((_,i)=>i%3===1);
    assert.ok(ys.length && ys.every(y=>Math.abs(y-expected)<.0001));
  }
  const [x,z]=streetXZ(0,0);
  assert.equal(crossingBlend(x,z),1);assert.equal(crossingBlend(x+40,z),0);
  assert.ok(Math.abs(crossingRibbonDrop(x,z,8.15,()=>8)+.136)<1e-8);
  assert.equal(crossingRibbonDrop(x,z,13,()=>8),0);
});
