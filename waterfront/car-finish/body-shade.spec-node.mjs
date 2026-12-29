import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { bodyShade, shadeCar } from './body-shade.js';

const material = (name) => Object.assign(new T.MeshPhysicalMaterial({ clearcoat: 1, side: T.DoubleSide }), { name });
const plate = (name, w, d, turn = [-Math.PI / 2, 0, 0], at = [0, 1.2, 0]) => { const m = new T.Mesh(new T.PlaneGeometry(w, d, 8, 8), material(name)); m.rotation.set(...turn); m.position.set(...at); return m; };
const middle = (m) => m.geometry.attributes.fcShade.array[40]; // (of 9 x 9 vertices)

test('a flat roof under the open sky has no shade, a panel under a cover and a deep slot do', async () => {
  const car = new T.Group(), roof = plate('paint', 1.6, 1.6), floor = plate('carbon', 1, 1, undefined, [4, 1, 0]), cover = plate('underbody', 1, 1, undefined, [4, 1.2, 0]);
  car.add(roof, floor, cover);
  assert.equal(await shadeCar(car), 243);
  assert.equal(middle(roof), 0);
  assert.ok(middle(floor) > 120, String(middle(floor)));
  assert.ok(floor.geometry.attributes.fcShade.array[0] < middle(floor)); // (its corner sees out)
});

test('low on a flank is darker than high, wherever the car stands and turns', async () => {
  const at = [];
  for (const [x, turn] of [[0, 0], [900, 2.1]]) {
    const car = new T.Group(), side = plate('paint', 2, 1, [0, 0, 0], [0, .6, 0]);
    car.add(side); car.position.set(x, 30, -x); car.rotation.y = turn;
    await shadeCar(car);
    const a = side.geometry.attributes.fcShade.array;
    assert.ok(a[76] > a[4] + 25, `${a[76]} ${a[4]}`);
    at.push([...a]);
  }
  assert.ok(at[0].every((v, i) => Math.abs(v - at[1][i]) <= 3));
});

test('glass and lamps are neither shaded nor walls', async () => {
  const car = new T.Group(), dash = plate('interior', 1, 1, undefined, [0, 1, 0]), glass = plate('glass', 1, 1, undefined, [0, 1.15, 0]);
  car.add(dash, glass); await shadeCar(car);
  assert.equal(middle(dash), 0);
  assert.equal(glass.geometry.attributes.fcShade, undefined);
});

test('the patch finds its places in this three.js and keeps a patch made before it', async () => {
  const m = material('paint'); let earlier = 0; m.onBeforeCompile = () => { earlier++; }; m.customProgramCacheKey = () => 'mine';
  bodyShade(bodyShade(m));
  const s = { uniforms: {}, vertexShader: T.ShaderLib.physical.vertexShader, fragmentShader: T.ShaderLib.physical.fragmentShader };
  m.onBeforeCompile(s, null);
  assert.equal(earlier, 1);
  assert.ok(s.vertexShader.includes('vFcShade = fcShade;') && s.fragmentShader.includes('float fcOpen = 1.0 - vFcShade'));
  assert.equal(m.customProgramCacheKey(), 'mine|body-shade-1');
});

test('a second car of the same model takes the same shade, without the work', async () => {
  const make = () => { const g = new T.Group(); g.add(plate('carbon', 1, 1, undefined, [0, 1, 0]), plate('underbody', 1, 1, undefined, [0, 1.2, 0])); return g; };
  const a = make(), b = make(), other = new T.Group(); other.add(plate('paint', 1, 1), new T.Mesh(new T.BoxGeometry(), material('paint')));
  await shadeCar(a, 'a.glb'); await shadeCar(b, 'a.glb');
  assert.equal(b.children[0].geometry.attributes.fcShade.array, a.children[0].geometry.attributes.fcShade.array);
  await shadeCar(other, 'a.glb'); // (a file that changed under the same name: no list of the wrong length)
  assert.equal(other.children[1].geometry.attributes.fcShade, undefined);
});
