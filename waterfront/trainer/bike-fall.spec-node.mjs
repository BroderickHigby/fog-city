// LC_ALL=C node --test waterfront/trainer/bike-fall.spec-node.mjs
// A fall from the bike (issue 965): the bike stays a bike. It lies on the road beside its rider, whatever the car's body under it does, and stands again when the rider is back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import * as T from 'three';

test('a bike without its rider lies on the road, also while the car that moves it lies on its roof, and stands again', async (t) => {
  registerHooks({ load: (url, context, next) => (/\.glb(\?|$)/.test(url) ? { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(url)}` } : next(url, context)) });
  t.mock.method(console, 'warn', () => {}); // (the rider's figure and the pictures on the frame need a page)
  const { createBikeView } = await import('./bike-view.js'), view = await createBikeView(new T.Scene()), chassis = new T.Group(), car = { x: 12, y: 3, z: -7, heading: .8, pitch: 0 };
  const box = (state) => { view.update({ chassis, car, roll: 1, crank: .4, lean: 0, steer: 0, screen: { watts: 200 }, ...state }); view.root.updateMatrixWorld(true); const b = new T.Box3().setFromObject(view.root, true); return { low: b.min.y - car.y, high: b.max.y - car.y }; };
  chassis.position.set(12, 3, -7);
  const stands = box({});
  assert.ok(Math.abs(stands.low) < .05 && stands.high > .9, `stands from ${stands.low.toFixed(2)} to ${stands.high.toFixed(2)} m`);
  chassis.position.y = 4.4; chassis.rotation.set(.9, -.8, Math.PI);
  let last = Infinity;
  for (const down of [.25, .5, .75, 1]) { const { low, high } = box({ down }); assert.ok(low > -.2 && high < last, `${down}: ${low.toFixed(2)} to ${high.toFixed(2)} m`); last = high; }
  assert.ok(last < .6, `lies ${last.toFixed(2)} m high`);
  assert.equal(view.root.getObjectByName('bike-shadow').visible, false);
  chassis.position.y = 3; chassis.rotation.set(0, -.8, 0);
  assert.deepEqual(box({ down: 0 }), stands);
  assert.equal(view.root.getObjectByName('bike-shadow').visible, true);
});

test('the game keeps the bike while its rider lies in the street, and puts the rider back on it', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /const bike = trainer\.onBike\(\);\s+if \(comeOut\(bail\.thrown\([^\n]+\) && empty\) \{ empty\.thrown = true; empty\.bike = bike; \}/, 'a fall from the bike is one');
  assert.match(main, /if \(putBack\(empty\)\) \{\s+empty\.t \+= DT;[^\n]*\s+if \([^\n]+\) return false;\s+recover\(\);/, 'a rider thrown off is put back');
  assert.match(main, /if \(trainer\.onBike\(\) && \(walking\.player && !empty\?\.bike \|\| riding\)\) trainer\.setBike\(false\);/, 'only a rider who got off puts the bike away');
  assert.match(main, /trainer\.frame\([^\n]+down: Boolean\(empty\?\.bike\)/, 'the bike lies there');
  assert.match(main, /wrecks\.step\(\{[^\n]+bike: trainer\.onBike\(\)/, 'no part of a car comes off it');
});
