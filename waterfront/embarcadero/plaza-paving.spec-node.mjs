import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createDrivingSurface} from '../landscape/driving-surface.mjs';
import {plazaBounds} from './terminal-plaza.mjs';
import {plazaTexture} from './plaza-paving.js';

test('Pier 27 keeps the artwork, access paths and street paved around the surveyed lawn',()=>{
  const texture=plazaTexture(),{width,height,data}=texture.image,[x0,z0,x1,z1]=plazaBounds;
  const tyre=createDrivingSurface({edges:[]},null);
  for(const [x,z,expected] of [[-687,-975,'meadow'],[-663,-948,'meadow'],[-659.43,-905.46,'pavement'],[-655,-953,'pavement'],[-666,-898,'pavement'],[-723,-949,'pavement']]){
    const u=Math.floor((x-x0)/(x1-x0)*width),v=Math.floor((z-z0)/(z1-z0)*height);
    assert.equal(data[(v*width+u)*4+1]>80,expected==='meadow',`rendered mask at ${x},${z}`);
    assert.equal(tyre.kind(x,z),expected,`physics at ${x},${z}`);
  }
  texture.dispose();
});
