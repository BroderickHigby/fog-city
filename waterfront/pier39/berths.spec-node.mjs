import assert from 'node:assert/strict';
import {test} from 'node:test';
import boats from './berths.json' with {type:'json'};
import {dryWharfDecks,wharfHeight} from '../fishermans-wharf/sites.mjs';

test('moored hulls sit in open water between the marina floats',()=>{
  assert.equal(boats.length,84);
  for(const boat of boats)assert.equal(wharfHeight(boat.x,boat.z),null);
  assert.equal(wharfHeight(-1439,-1500),3.35);
});

test('the Pier 35 apron meets Pier 39 but the harbor remains wet on three sides',()=>{
  for(const [x,z,y] of [[-1142,-1590,1.55],[-1190,-1380,1.55],[-1170,-1600,null],[-1130,-1630,null],[-1080,-1590,null]]){
    const input={ground:{x0:x,z0:z,nx:1,nz:1,cellSizeM:10,water:[1]}};
    const [output]=dryWharfDecks([input]);
    assert.equal(wharfHeight(x,z),y);
    assert.equal(output.ground.water[0],y===null?1:0);
    assert.equal(input.ground.water[0],1);
  }
});
