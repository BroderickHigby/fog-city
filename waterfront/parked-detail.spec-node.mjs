import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { PANE, fleetGlass, finishPane, fleetShade, followSceneLight, footprint, paneLight, paneMirror, parkedFinish, parkingShade } from './parked-detail.mjs';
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

const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
function familyGlass() {
  const glass = new T.MeshStandardMaterial({ name: 'fleet_glass', color: new T.Color(.01, .014, .017), roughness: .04,
    transparent: true, opacity: .66, depthWrite: false });
  glass.envMap = new T.Texture();
  glass.envMapIntensity = .37;
  return glass;
}

test('car glass mirrors the street as both faces of a pane do, over the darkened cabin, in the same shader', () => {
  const source = familyGlass(), pane = fleetGlass(source);
  assert.notEqual(pane, source);
  assert.equal(source.opacity, .66);
  assert.equal(source.envMapIntensity, .37);
  // Only uniforms change: same material type, blending, maps and program key.
  assert.equal(pane.type, source.type);
  assert.equal(pane.transparent, true);
  assert.equal(pane.depthWrite, false);
  assert.equal(pane.blending, source.blending);
  assert.equal(pane.customProgramCacheKey(), source.customProgramCacheKey());
  assert.deepEqual(pane.defines, source.defines);
  assert.ok(near(1 - pane.opacity, PANE.transmit), 'the cabin shows through the tint');
  // Normal blending multiplies the shader's output by the opacity: what shows is the pane's two faces
  // at the scene's own reflection level, whatever the opacity.
  const scene = new T.Scene();
  scene.environment = source.envMap;
  scene.environmentIntensity = .32;
  paneLight(pane, scene);
  assert.equal(pane.envMap, scene.environment);
  assert.ok(near(pane.opacity * pane.envMapIntensity, PANE.faces * .32));
  assert.ok(pane.opacity * pane.envMapIntensity > 1.5 * source.opacity * source.envMapIntensity, 'a stronger mirror than the family glass gave');
  // At night the scene's level drops and the pane follows it.
  scene.environmentIntensity = .16;
  paneLight(pane, scene);
  assert.ok(near(pane.opacity * pane.envMapIntensity, PANE.faces * .16));
  // A draw of a scene without an environment leaves the pane (and its shader) as it was.
  paneLight(pane, new T.Scene());
  assert.equal(pane.envMap, scene.environment);
  assert.ok(near(pane.opacity * pane.envMapIntensity, PANE.faces * .16));
  // A clear-coated pane (the kerb cars') already mirrors from its coat: the base layer is the other face.
  const coated = finishPane(new T.MeshPhysicalMaterial({ clearcoat: 1 }));
  assert.ok(near(coated.opacity * paneMirror(coated), PANE.faces - 1));
  assert.equal(coated.clearcoatRoughness, PANE.roughness);
  assert.equal(parkedFinish(source).userData.fcPaneMirror, pane.userData.fcPaneMirror, 'parked cars get the same pane');
});

test('the glass hook keeps the mesh hooks it found and leaves other materials alone', () => {
  const pane = fleetGlass(familyGlass()), mesh = new T.Mesh(new T.PlaneGeometry(), pane);
  let earlier = 0;
  mesh.onBeforeRender = () => earlier++;
  followSceneLight(mesh);
  assert.equal(mesh.userData.passCullSafe, true, 'still a detail-culling candidate');
  const scene = new T.Scene();
  scene.environment = new T.Texture();
  scene.environmentIntensity = .5;
  mesh.onBeforeRender(null, scene, null, mesh.geometry, pane, null);
  assert.equal(earlier, 1);
  assert.equal(pane.envMap, scene.environment);
  assert.ok(near(pane.envMapIntensity, .5 * paneMirror(pane)));
  const paint = new T.MeshStandardMaterial({ envMapIntensity: .7 });
  mesh.onBeforeRender(null, scene, null, mesh.geometry, paint, null);
  assert.equal(paint.envMapIntensity, .7);
  assert.equal(paint.envMap, null);
});

test('parked and moving cars share one contact-shade draw, each in its own run', () => {
  const scene = new T.Group();
  const parked = fleetShade(scene, 3), moving = fleetShade(scene, 2);
  const shades = scene.children.filter((o) => o.name === 'parked:contact');
  assert.equal(shades.length, 1, 'one instanced draw for both');
  const mesh = shades[0], m = new T.Matrix4();
  assert.equal(mesh, parked.mesh);
  assert.equal(mesh, moving.mesh);
  assert.equal(mesh.instanceMatrix.count, 5);
  assert.equal(mesh.visible, false);
  const at = (x) => new T.Matrix4().makeTranslation(x, 0, 0);
  moving.place(0, at(9), 2, 4);
  moving.finish(1);
  parked.place(0, at(1), 2, 4);
  parked.place(1, at(2), 2, 4);
  parked.finish(2);
  assert.equal(mesh.count, 3);
  assert.equal(mesh.visible, true);
  assert.deepEqual([0, 1, 2].map((i) => (mesh.getMatrixAt(i, m), m.elements[12])), [1, 2, 9]);
  mesh.getMatrixAt(2, m);
  assert.ok(near(m.elements[0], 2 * 1.36, 1e-6) && near(m.elements[13], .015, 1e-6), 'the parked footprint and lift');
  assert.deepEqual(mesh.instanceMatrix.updateRanges, [{ start: 0, count: 48 }], 'only the used part is uploaded');
  // Traffic moves off: the parked shade stays; both gone: no draw.
  moving.finish(0);
  assert.equal(mesh.count, 2);
  parked.finish(0);
  assert.equal(mesh.count, 0);
  assert.equal(mesh.visible, false);
  // Another scene has its own.
  const other = new T.Group();
  fleetShade(other, 1);
  assert.notEqual(other.children[0], mesh);
});
