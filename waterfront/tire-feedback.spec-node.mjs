import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCar} from '../src/sim/car.ts';
import {restingSuspension, wheelOffsets} from './suspension.mjs';
import {tireFeedback, wheelSteer, wheelRollSpeed} from './tire-feedback.mjs';

const cab={...makeCar(10,20,0,0),speed:15};
const suspension=restingSuspension();
test('a rolling wheel displaces water at speed and leaves no straight rubber stripe',()=>{
  const dry=tireFeedback(cab,suspension,0,0),wet=tireFeedback(cab,suspension,0,1);
  assert(dry.every(t=>t.rubber===0&&t.spray===0&&t.sound===0));
  assert(wet.every(t=>t.spray>.5&&t.rubber===0));
  assert(tireFeedback({...cab,speed:0},suspension,1,1).every(t=>t.spray===0&&t.rubber===0));
});
test('axle velocity, wheel angle and actual ground load decide which tyres scrub',()=>{
  const turning={...cab,steer:.35,yawRate:.4};
  const wheels=tireFeedback(turning,suspension,0,0);
  assert(wheels[0].rubber>.1&&wheels[2].rubber===0);
  const brake=tireFeedback({...cab,grip:.1},{...suspension,normalLoad:[1,1,.55,0]},1,.75);
  assert(brake[2].rubber>0&&brake[2].sound>0);
  assert.equal(brake[3].rubber+brake[3].spray+brake[3].sound,0);
  assert.equal(brake[0].rubber,0);
  const free=tireFeedback({...turning,grounded:false,lateral:5},suspension,1,1);
  assert(free.every(t=>t.rubber+t.spray+t.sound===0));
});
test('soft soil takes an impression in proportion to contact load while the wheel is rolling', () => {
  const surfaces = ['pavement', 'meadow', 'sand', 'wetland'];
  const loads = {...suspension, normalLoad: [1, 0.8, 0.35, 0]};
  const patches = tireFeedback({...cab, lateral: 2}, loads, 1, 0.9, surfaces);
  assert.deepEqual(patches.map(p => p.compression), [0, 0.8, 0.35, 0]);
  assert(patches.slice(1).every(p => p.rubber === 0 && p.spray === 0));
  for (const state of [{...cab, speed: 0}, {...cab, grounded: false}]) {
    assert(tireFeedback(state, loads, 0, 0.9, surfaces).every(p => p.compression === 0));
  }
});

test('only a loaded, paved wheel in standing water throws drops', () => {
  const surfaces = ['pavement', 'pavement', 'meadow', 'pavement'];
  const springs = { ...suspension, normalLoad: [1, 1, 1, 0] };
  const sample = (x) => x > cab.x ? 1 : 0;
  const patches = tireFeedback(cab, springs, 0, 1, surfaces, { puddleAt: sample });
  assert.deepEqual(patches.map(p => p.spray > 0), [false, true, false, false]);
  const dry = tireFeedback({ ...cab, lateral: 6 }, springs, 0, 1, surfaces, { puddleAt: () => 0 });
  assert(dry.every(p => p.spray === 0));
  assert(dry.some(p => p.rubber > 0), 'a slip on unpooled asphalt still lays rubber');
});

test('tight rolling turns share a pivot with no false tyre squeal, in either gear', () => {
  const length = wheelOffsets[2][1] - wheelOffsets[0][1];
  for (const steer of [-.6, .6]) {
    const inner = steer > 0 ? 1 : 0, outer = 1 - inner;
    const angle = i => wheelSteer(steer, i);
    assert(Math.abs(angle(inner)) > Math.abs(steer));
    assert(Math.abs(angle(outer)) < Math.abs(steer));
    assert.equal(angle(2), 0);
    for (const speed of [-9, 9]) {
      const yawRate = speed * Math.tan(steer) / length;
      const car = {...cab, speed, steer, yawRate, lateral: yawRate * wheelOffsets[2][1]};
      const roll = i => wheelRollSpeed(car, i, angle(i));
      assert(Math.abs(roll(inner)) < Math.abs(roll(outer)));
      assert(Math.abs(roll(inner + 2)) < Math.abs(roll(outer + 2)));
      assert.equal(Math.sign(roll(outer)), Math.sign(speed));
      assert(tireFeedback(car, suspension, 0, 0).every(w => !w.sound && !w.rubber));
    }
  }
});
