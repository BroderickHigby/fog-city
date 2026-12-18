import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene} from 'three';
import {seawalkHeight,pergolas,curbPlanters} from './little-embarcadero-site.mjs';
import {addLittleEmbarcadero} from './little-embarcadero.js';
import {wharfHeight} from '../fishermans-wharf/sites.mjs';

test('seven shelters stand on the continuous waterside walking surface',()=>{
  assert.equal(pergolas.length,7);
  for(const [x,z] of [...pergolas,...curbPlanters]){
    assert.ok(seawalkHeight(x,z)>3.4);
    assert.equal(wharfHeight(x,z),seawalkHeight(x,z));
  }
  for(const [x,z] of [[-1740,-1505],[-1740,-1482],[-1693.44,-1508.85]])assert.equal(seawalkHeight(x,z),null);
  const p=addLittleEmbarcadero(new Scene());
  // A walking line on the water side of every portal clears chairs, legs, benches and railing.
  for(let x=-1792;x<=-1716;x+=.2){
    const z=-1499.0 + .042*(x+1793),y=seawalkHeight(x,z);
    assert.ok(y>3.4 && Math.abs(wharfHeight(x,z)-y)<.01);
    assert.ok(p.nearby({x,z}).every(o=>Math.hypot(x-o.x,z-o.z)>o.r+.22));
  }
  assert.ok(p.nearby({x:0,z:0}).length===0);
});
