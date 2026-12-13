import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorld, circleBlocked } from '../../src/sim/world.ts';
import { X, Z, sutroWorld } from './site.mjs';
import { stroll, visitorPaths } from './visitors.js';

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

test('visitor lanes and stops keep a full stride clear of the risers, rails and tanks',()=>{
  const world=sutroWorld(buildWorld([]));
  for(const [[x,z],target] of visitorPaths) {
    const [endX,endZ]=Array.isArray(target)?target:[x,z];
    const steps=Math.max(1,Math.ceil(Math.hypot(endX-x,endZ-z)*10));
    const floor=world.walkableGround(X+x,Z+z);
    for(let i=0;i<=steps;i++) {
      const u=X+x+(endX-x)*i/steps, v=Z+z+(endZ-z)*i/steps;
      assert.ok(!circleBlocked(world,u,v,.36),'obstacle near '+[u,v]);
      // A 34 cm half-stride plus the shoe, in any direction during turns.
      // Street paths stay clear of both structures and use terrain instead.
      for(let k=0;k<8;k++) {
        const a=k*Math.PI/4;
        assert.equal(world.walkableGround(u+.6*Math.cos(a),v+.6*Math.sin(a)),floor,
          'change in foot support near '+[u,v]);
      }
    }
  }
});
