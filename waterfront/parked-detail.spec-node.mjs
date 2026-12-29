import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { footprint, parkedFinish, parkingShade } from './parked-detail.mjs';
import { createLeftOut } from './air-perf/look-around.js';
import { phase } from './air-perf/ready.js';
import { createRealCars, mergeFleetModel } from './street-life/real-cars.js';

test('the merged kerb and parked views keep the same mapped paint without changing the source', () => {
  const texture = new T.Texture();
  const source = new T.MeshPhysicalMaterial({
    name: 'paint', roughness: .36, clearcoat: 1, clearcoatRoughness: .12,
    roughnessMap: texture, metalnessMap: texture, aoMap: texture, clearcoatMap: texture,
  });
  const car = new T.Mesh(new T.BoxGeometry(2, 1, 4), source);
  const merged = mergeFleetModel(car).parts.find(p => p.key === 'paint').material;
  assert.equal(merged.vertexColors, true);
  for (const material of [merged, parkedFinish(source)]) {
    assert.notEqual(material, source);
    for (const key of ['roughnessMap', 'metalnessMap', 'aoMap', 'clearcoatMap']) assert.equal(material[key], texture);
    assert.equal(material.roughness, .28);
    assert.equal(material.clearcoatRoughness, .08);
  }
  assert.equal(source.vertexColors, false);
  assert.equal(source.roughness, .36);
  assert.equal(source.clearcoatRoughness, .12);
});

test('parked cabins stay visible without retinting the driven family', () => {
  const glass = new T.MeshPhysicalMaterial({name:'fleet_glass', opacity:.66, transparent:true});
  const pane = parkedFinish(glass);
  assert.ok(pane.opacity < glass.opacity && pane.opacity > .3);
  assert.equal(pane.depthWrite, false);
  assert.equal(glass.opacity, .66);
  const source = new T.MeshStandardMaterial({name:'interior', metalness:1, color:0x434343, map:new T.Texture()});
  const cabin = parkedFinish(source);
  assert.equal(cabin.map, source.map);
  assert.ok(cabin.color.r > source.color.r);
  assert.equal(cabin.metalness, 0);
  assert.equal(source.metalness, 1);
});

test('each tyre has a dark footprint, with soft shade under the chassis and clear borders', () => {
  for (const x of [-.85,.85]) for (const z of [-.61,.61]) {
    assert.ok(footprint(x,z) > footprint(0,0));
    assert.equal(footprint(x,1.16), 0);
    assert.equal(footprint(1.36,z), 0);
  }
  const scene = new T.Group(), shade = parkingShade(scene, 5);
  shade.place(0, new T.Matrix4().makeRotationX(.25), 2, 4);
  shade.finish(1);
  const matrix = new T.Matrix4();
  shade.mesh.getMatrixAt(0, matrix);
  assert.ok(Math.abs(matrix.elements[9]) > 1);
  shade.dispose();
  assert.equal(scene.children.length, 0);
});

test('a kerb car carries its shade when shoved and removes it when taken', async () => {
  const scene = new T.Group();
  const root = new T.Mesh(new T.BoxGeometry(2,1.5,4),new T.MeshStandardMaterial({name:'paint'}));
  const layer = createRealCars(scene, {load: () => root});
  const car = {x:2,y:0,z:3,half:2,angle:0,type:'sedan',color:[1,1,1]};
  layer.show([car]);
  await Promise.resolve();
  layer.show([car]);
  const shade = scene.getObjectByName('parked:contact');
  assert.equal(shade.count, 1);
  car.x = 5;
  layer.place(car);
  const matrix = new T.Matrix4();
  shade.getMatrixAt(0,matrix);
  assert.equal(matrix.elements[12], 5);
  layer.show([]);
  layer.place(car);
  assert.equal(shade.count, 0);
  assert.equal(shade.visible, false);
  layer.dispose();
});

test('curbside cars use detailed lenses and windows without duplicate surfaces or extra batches', () => {
  function family(subdivisions) {
    const root = new T.Group();
    for (const name of ['paint','fleet_glass','light_headlight','light_taillight']) {
      root.add(new T.Mesh(new T.BoxGeometry(2,1,4,subdivisions,1,1), new T.MeshStandardMaterial({name})));
    }
    return root;
  }
  const mid = family(1), close = family(4);
  const counts = model => Object.fromEntries(model.parts.map(p => [p.key,p.geometry.attributes.position.count]));
  const original = counts(mergeFleetModel(mid)), finer = counts(mergeFleetModel(close));
  const mixed = counts(mergeFleetModel(mid, close));
  assert.deepEqual(mixed, {paint:original.paint, lamps:finer.lamps, glass:finer.glass});
  assert.ok(mixed.lamps > original.lamps && mixed.glass > original.glass);
});

test('wheels share the lamps\' batch as metal, darker deep inside the wheel', () => {
  const root = new T.Group();
  root.add(new T.Mesh(new T.BoxGeometry(2, 1, 4), new T.MeshStandardMaterial({ name: 'paint' })));
  root.add(new T.Mesh(new T.BoxGeometry(.2, .1, .1), new T.MeshStandardMaterial({ name: 'light_headlight', color: 0xffffff })));
  const wheel = new T.Mesh(new T.BoxGeometry(.2, .6, .6), new T.MeshStandardMaterial({ name: 'alloy' }));
  wheel.position.x = .9;
  root.add(wheel);
  const { geometry, material } = mergeFleetModel(root).parts.find(p => p.key === 'lamps');
  const { color, position, normal } = geometry.attributes;
  assert.equal(color.itemSize, 4);
  const faces = [];
  for (let i = 0; i < color.count; i++) if (!color.getW(i) && Math.abs(normal.getX(i)) > .9) faces.push([Math.abs(position.getX(i)), color.getX(i)]);
  faces.sort((a, b) => a[0] - b[0]);
  assert.ok(faces.length && faces[0][1] < faces.at(-1)[1]);
  assert.ok(Array.from({ length: color.count }, (_, i) => color.getW(i)).includes(1), 'the lamps stay lamps');
  const shader = { uniforms: {}, fragmentShader: T.ShaderLib.physical.fragmentShader };
  material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /metalnessFactor = mix\(0\.7, metalnessFactor, vColor\.a\)/);
});

test('only the cars right beside the viewer wear the near body, and they keep it a little longer', async () => {
  const body = (n) => { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(2, 1.5, 4, n), new T.MeshStandardMaterial({ name: 'paint' }))); return g; };
  const tiers = { near: body(5), mid: body(1) };
  const scene = new T.Group();
  const layer = createRealCars(scene, { load: () => tiers, closeUp: true, whenIdle: () => Promise.resolve() });
  const cars = [5, 6, 7, 8, 9, 30].map((d, i) => ({ x: d, y: 0, z: 0, half: 2, angle: 0, type: 'sedan', color: [1, 1, 1], d, i }));
  const settle = () => new Promise(r => setImmediate(r));
  const show = () => { layer.show(cars, 12, c => c.d); return cars.map(c => c.realClose); };
  show(); await settle(); // the middle body
  show(); await settle(); // the near one
  assert.deepEqual(show(), [true, true, true, true, false, false]);
  const batches = [];
  layer.group.traverse(o => { if (o.isInstancedMesh && /real-car:/.test(o.name) && o.visible) batches.push(o.count); });
  assert.deepEqual(batches.sort(), [2, 4]);
  cars[0].d = 15; assert.equal(show()[0], true);
  cars[0].d = 17; assert.equal(show()[0], false);
  const plain = createRealCars(new T.Group(), { load: () => tiers, closeUp: false });
  plain.show(cars, 12, c => c.d); await settle(); plain.show(cars, 12, c => c.d);
  assert.ok(cars.every(c => !c.realClose));
  layer.dispose(); plain.dispose();
});

test('a parked car keeps the body it has until all of its better one was on the screen', async (t) => {
  const before = phase.leftOut; phase.leftOut = createLeftOut(); t.after(() => { phase.leftOut = before; });
  const body = (n) => { const g = new T.Group(); g.add(new T.Mesh(new T.BoxGeometry(2, 1.5, 4, n), new T.MeshStandardMaterial({ name: 'paint' }))); return g; };
  const tiers = { near: body(5), mid: body(1) }, scene = new T.Scene(), told = [];
  const layer = createRealCars(scene, { load: () => tiers, closeUp: true, whenIdle: () => Promise.resolve(), onReady: () => told.push('look again') });
  t.after(() => layer.dispose());
  const car = { x: 5, y: 0, z: 0, half: 2, angle: 0, type: 'sedan', color: [1, 1, 1] };
  const settle = () => new Promise(r => setImmediate(r));
  const count = (name) => { const mesh = scene.getObjectByName(name)?.children.find(o => o.isInstancedMesh); return mesh?.visible ? mesh.count : 0; };
  /** One picture: which bodies does the car have? `late`: what the picture could not draw yet. */
  const picture = (late = () => false) => {
    const alone = layer.show([car], 12, () => 5).has(car);
    scene.traverseVisible((o) => { if (!o.isInstancedMesh) return; phase.leftOut.asked(o); if (late(o.parent.name)) phase.leftOut.add(o); });
    const has = [!alone && 'kit', count('street-life:real-car:sedan') && 'middle', count('street-life:real-car:sedan:close') && 'near'].filter(Boolean);
    phase.leftOut.picture();
    return has.join(' ');
  };
  assert.equal(picture(), 'kit');
  await settle(); // (the middle body is in, and at 5 m the near one is asked for)
  assert.equal(picture(() => true), 'kit middle'); // (its program is not ready: the kit car is what one sees)
  await settle(); // (the near one is in too)
  told.length = 0;
  assert.deepEqual([picture(() => true), picture(n => n.endsWith(':close')), picture(n => n.endsWith(':close'))], ['kit middle near', 'kit middle near', 'middle near']);
  assert.deepEqual(told, ['look again']); // (the street draws its list again when a body was seen: nothing else would)
  // a car that is struck meanwhile takes all of its bodies along
  layer.show([car], 12, () => 5); car.x = 6; layer.place(car);
  const at = new T.Matrix4(), xs = [];
  for (const name of ['street-life:real-car:sedan', 'street-life:real-car:sedan:close']) { scene.getObjectByName(name).children[0].getMatrixAt(0, at); xs.push(at.elements[12]); }
  assert.deepEqual(xs, [6, 6]);
  assert.deepEqual([picture(), picture(), picture()], ['middle near', 'near', 'near']);
  // the next car of this kind has it at once
  const other = { ...car, x: 7 };
  assert.ok(layer.show([car, other], 12, () => 5).has(other));
  assert.equal(count('street-life:real-car:sedan'), 0);
});
