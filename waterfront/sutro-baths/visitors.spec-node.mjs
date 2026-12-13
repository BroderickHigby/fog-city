import test from 'node:test';
import assert from 'node:assert/strict';
import { stroll } from './visitors.js';

test('walks coast to a stop, turn while planted, and resume without resetting the stride',()=>{
  const length=17.4, speed=1.16, pause=3, travel=length/speed+1;
  const at=t=>stroll(t,length,speed,pause);
  for(const t of [travel+.01,travel+1,travel+2.99]) {
    assert.equal(at(t).k,0);
    assert.equal(at(t).distance,length);
    assert.equal(at(t).metres,length);
  }
  assert.ok(Math.abs(at(travel+pause/2).turn-Math.PI/2)<1e-8);
  for(let i=1;i<950;i++) {
    const b=at(i/10),a=at((i-1)/10);
    assert.ok(b.distance>=0 && b.distance<=length);
    assert.ok(b.metres>=a.metres && b.metres-a.metres<=speed*.1+1e-8);
    assert.ok(Math.cos(b.turn-a.turn)>.97);
    assert.ok(Math.abs(Math.abs(b.distance-a.distance)-(b.metres-a.metres))<1e-8);
  }
});
