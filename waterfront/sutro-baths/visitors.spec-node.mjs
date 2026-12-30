import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { bathers } from './life.js';
import { buildWorld, circleBlocked } from '../../src/sim/world.ts';
import { X, Z, sutroWorld, cliffPoint } from './site.mjs';
import { roomAhead, stroll, visitorPaths } from './visitors.js';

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

test('veranda visitors keep moving past the water cutoff and leave no frozen bodies or shadows',()=>{
  const root=new Group();
  // Supply just the canvas used to paint the contact shadow.
  const previous=globalThis.document;
  globalThis.document={createElement:()=>({getContext:()=>({
    createRadialGradient:()=>({addColorStop(){}}),fillRect(){},
  })})};
  let update;
  try { update=bathers(root,false,()=>27); }
  finally {
    if(previous===undefined) delete globalThis.document;
    else globalThis.document=previous;
  }
  const moving=root.getObjectByName('Sutro visitors and swimmers');
  const heads=moving.getObjectByName('park-life heads');
  const shadows=moving.children.find(child=>child.isInstancedMesh);
  assert.ok(moving.getObjectByName('park-life near bodies'));
  const [x,z]=cliffPoint(-10,23.6);
  function sample(t,radius) {
    const k=radius/Math.hypot(x-X,z-Z);
    return update(t,{x:X+k*(x-X),y:30,z:Z+k*(z-Z)},radius);
  }
  assert.equal(sample(5,349.9).length,18);
  const start=shadows.instanceMatrix.array[12];
  sample(5.5,350.5);
  assert.ok(moving.visible && shadows.count>0);
  assert.notEqual(shadows.instanceMatrix.array[12],start);
  const version=heads.instanceMatrix.version;
  for(const radius of [352,1000,1200]){
    sample(8,radius);
    assert.equal(moving.visible,false);
    assert.equal(heads.instanceMatrix.version,version);
  }
  // The walker has moved on by the time the camera returns.
  sample(13,350.5);
  assert.ok(moving.visible && heads.instanceMatrix.version>version);
  assert.equal(shadows.count,0);
  assert.equal(heads.count,30);
});

test('a visitor stops in front of a player who stands in their way, and goes on when the way is free', () => {
  for (const speed of [.91, 1.34]) for (const across of [0, .3, -.6]) {
    const length = 16, dt = 1 / 60; let late = 0, player = { x: across, z: -8 }, nearest = 9, before = 0, farthest = 0;
    for (let i = 0; i < 60 * 40; i++) {
      if (i === 60 * 25) player = null;
      const { distance, k, turn } = stroll(i * dt - late, length, speed, 3), go = roomAhead(player, 0, -distance, turn);
      if (go < 1 && k > 0) late += dt * (1 - go);
      assert.ok(distance >= before - 1e-9 || !player, 'nobody slides backwards'); before = distance;
      if (player) nearest = Math.min(nearest, Math.hypot(across, distance - 8)); farthest = Math.max(farthest, distance);
    }
    assert.ok(nearest > .7, 'closest ' + nearest); assert.ok(farthest > 12, 'went on: ' + farthest);
  }
  assert.equal(roomAhead({ x: 1, z: -2 }, 0, 0, 0), 1, 'somebody beside the way stops nobody');
  assert.equal(roomAhead({ x: 0, z: 2 }, 0, 0, 0), 1, 'nor somebody behind');
  assert.equal(roomAhead(null, 0, 0, 0), 1);
});
