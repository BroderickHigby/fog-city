// Run: node --test waterfront/landscape/tree-cards.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { FOLIAGE_FAR_M, FoliageLayer } from '../../src/render/foliage.ts';
import { passCullFor } from '../../src/render/pass-cull.ts';
import { DetailRings } from '../../src/render/tree-fade.ts';
import { createTreeCard, photographTree, treeCardCamera, treeCardFromFiles, usesCard } from './tree-cards.js';

const tree = () => [{ geometry: new T.CylinderGeometry(1, 1, 10, 6).translate(0, 5, 0), material: new T.MeshStandardMaterial() }];

test('the card keeps the size of its tree and takes both patches', () => {
  const card = createTreeCard(tree(), { name: 'test' });
  assert.ok(card.box.half >= 1 && card.box.half < 1.1 && card.box.low === 0 && card.box.high >= 10);
  assert.equal(card.ready(), false);
  const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
  card.material.onBeforeCompile(shader, null);
  assert.ok(shader.uniforms.tcColor && shader.uniforms.tcNormal && shader.uniforms.tcBox);
  // Without the include, the leaf look never writes its tone and the trees come out black.
  assert.match(shader.vertexShader, /vFcLeafTone = /);
  assert.match(shader.fragmentShader, /vFcLeafTone, /);
  assert.equal(shader.vertexShader.match(/vec3 transformed\b/g), null);
  assert.match(shader.fragmentShader, /tcNormal, tcA/);
});

test('a card stands in only for an eye that does not look steeply down', () => {
  assert.equal(usesCard(2, 0, 20, 100), true);
  assert.equal(usesCard(300, 0, 20, 100), false);
  assert.equal(usesCard(300, 0, 20, 900), true);
});

test('street trees: far ones become cards when the picture is ready, near ones never', () => {
  const layer = new FoliageLayer('near'), box = () => ({ bark: new T.BoxGeometry(), leaves: new T.BoxGeometry() });
  layer.setCrowns(0, { variants: [{ near: box(), far: box(), hero: box() }] });
  let ready = false;
  const card = createTreeCard(tree());
  layer.setCards(0, [{ geometry: card.geometry, material: card.material, height: card.box.high, ready: () => ready, uses: usesCard }]);
  const at = (x) => ({ x, y: 0, z: 0, heading: 0, scale: 1, species: 0, tint: new T.Color(1, 1, 1) });
  layer.setPlacements('t', [at(60), at(300), at(FOLIAGE_FAR_M + 100)]);
  const count = (part) => layer.group.children.find((m) => m.name === 'sf:foliage:' + part).count;
  layer.update(0, 0, 2);
  assert.deepEqual([count('0:0:leaves'), count('0:1:leaves'), count('0.0:card')], [1, 1, 0]);
  ready = true; layer.repick(); layer.update(0, 0, 2);
  assert.deepEqual([count('0:0:leaves'), count('0:1:leaves'), count('0.0:card')], [1, 0, 2]);
  layer.update(0, 0, 400); // steeply above the tree at 300 m, not above the one at 800 m
  assert.deepEqual([count('0:0:leaves'), count('0:1:leaves'), count('0.0:card')], [1, 1, 1]);
  layer.dispose();
});

test('a leaf picture that the texture gate still holds is waited for', () => {
  const held = new T.Texture({ width: 64, height: 64, complete: true }); // decoded, but version 0: three draws it empty
  const card = createTreeCard([{ geometry: new T.BoxGeometry(2, 6, 2), material: new T.MeshStandardMaterial({ map: held, alphaTest: 0.4 }) }]);
  let taken = 0;
  const probe = treeCardCamera(() => { taken++; }), warn = console.warn;
  console.warn = () => {};
  const until = () => { for (let i = 0; i < 50; i++) probe.onBeforeRender({}); }; // (takes every job that does not wait)
  try {
    until(); const before = taken;
    until(); assert.equal(taken, before, 'nothing is photographed while the picture is held');
    held.needsUpdate = true; until();
    assert.equal(taken, before + 1, 'and it is photographed once released');
  } finally { console.warn = warn; }
  assert.equal(card.ready(), false, 'a renderer that fails leaves the near model in place');
});

test('soft street trees: pictures stand from the first frame, then the models fade in outward from the eye', () => {
  const layer = new FoliageLayer('near'), box = () => ({ bark: new T.BoxGeometry(6, 6, 6), leaves: new T.BoxGeometry(6, 6, 6) });
  const registry = passCullFor(new T.Scene()), eye = new T.PerspectiveCamera(60, 1, 0.1, 3000);
  layer.usePassCull(registry);
  const color = new T.Texture(), normal = new T.Texture();
  const card = treeCardFromFiles({ half: 3, low: 0, high: 7 }, color, normal);
  layer.setCrowns(0, { variants: [{ near: box(), far: box() }], waiting: true });
  layer.setCards(0, [{ geometry: card.geometry, material: card.material, height: 7, ready: card.ready, uses: usesCard }], { soft: true });
  layer.setPlacements('t', [20, 37, 60, 105, 300].map((x) => ({ x, y: 0, z: 0, heading: 0, scale: 1, species: 0, tint: new T.Color(1, 1, 1) })));
  eye.position.set(0, 2, 0); eye.lookAt(100, 2, 0); eye.updateMatrixWorld();
  const drawn = () => { layer.update(0, 0, 2); layer.update(0, 0, 2); registry.run(null, layer.group, eye); return Object.fromEntries(['0:0:leaves', '0:1:leaves', '0:2:leaves', '0.0:card'].map((part) => [part.slice(2), layer.group.children.find((m) => m.name === 'sf:foliage:' + part)?.count ?? 0])); };
  assert.deepEqual(drawn(), { '0:leaves': 4, '1:leaves': 2, '2:leaves': 0, '0:card': 0 }, 'before the pictures: the generated crowns');
  for (const t of [color, normal]) { t.image = { width: 8, height: 8, data: new Uint8Array(256) }; t.needsUpdate = true; }
  layer.repick();
  assert.deepEqual(drawn(), { '0:leaves': 0, '1:leaves': 0, '2:leaves': 0, '0:card': 5 }, 'then a picture for every tree');
  const leafMap = new T.Texture({ width: 8, height: 8 });
  layer.setCrowns(0, { variants: [{ near: box(), far: box(), hero: box() }], leafMap });
  const settle = () => { const from = performance.now; let now = from.call(performance); performance.now = () => (now += 100); try { for (let i = 0; i < 40; i++) layer.update(0, 0, 2); } finally { performance.now = from; } };
  settle();
  assert.equal(drawn()['0:card'], 5, 'a model whose leaf picture is not there yet stays hidden');
  leafMap.needsUpdate = true; settle();
  assert.deepEqual(drawn(), { '0:leaves': 3, '1:leaves': 0, '2:leaves': 2, '0:card': 2 }, 'the trees at 37 m and 105 m stand in two levels while they fade');
  layer.dispose();
});

test('the full models join later: the nearest trees change to them, with the shade, and nothing else changes', () => {
  for (const soft of [true, false]) {
    const layer = new FoliageLayer('near'), box = () => ({ bark: new T.BoxGeometry(6, 6, 6), leaves: new T.BoxGeometry(6, 6, 6) });
    const registry = passCullFor(new T.Scene()), eye = new T.PerspectiveCamera(60, 1, 0.1, 3000);
    layer.usePassCull(registry);
    const picture = () => new T.DataTexture(new Uint8Array(256), 8, 8);
    const color = picture(), normal = picture(), leafMap = picture();
    if (soft) {
      for (const t of [color, normal, leafMap]) t.needsUpdate = true;
      layer.setCrowns(0, { variants: [{ near: box(), far: box() }], waiting: true });
      const card = treeCardFromFiles({ half: 3, low: 0, high: 7 }, color, normal);
      layer.setCards(0, [{ geometry: card.geometry, material: card.material, height: 7, ready: card.ready, uses: usesCard }], { soft: true });
    }
    layer.setPlacements('t', [20, 37, 60, 105, 300].map((x) => ({ x, y: 0, z: 0, heading: 0, scale: 1, species: 0, tint: new T.Color(1, 1, 1) })));
    eye.position.set(0, 2, 0); eye.lookAt(100, 2, 0); eye.updateMatrixWorld();
    const settle = () => { const from = performance.now; let now = from.call(performance); performance.now = () => (now += 100); try { for (let i = 0; i < 40; i++) layer.update(0, 0, 2); } finally { performance.now = from; } };
    const mesh = (part) => layer.group.children.find((m) => m.name === 'sf:foliage:' + part);
    const drawn = () => { settle(); registry.run(null, layer.group, eye); return ['0:0:leaves', '0:1:leaves', '0:2:leaves', '0.0:card'].map((part) => mesh(part)?.count ?? 0); };
    const shades = () => ['0:0:leaves', '0:2:leaves'].map((part) => mesh(part)?.castShadow);
    layer.setCrowns(0, { variants: [{ near: box(), far: box() }], leafMap, castShadow: true, heroesLater: true });
    assert.deepEqual(drawn(), soft ? [4, 0, 0, 2] : [4, 1, 0, 0]);
    assert.deepEqual(shades(), [false, undefined]);
    assert.equal(layer.addHeroes(0, [box(), box()]), false, 'one model for each variant');
    assert.equal(layer.addHeroes(0, [box()]), true);
    const later = drawn();
    assert.deepEqual(later, soft ? [3, 0, 2, 2] : [2, 1, 2, 0]);
    assert.deepEqual(shades(), [false, true]);
    assert.equal(layer.addHeroes(0, [box()]), false, 'once');
    layer.setCrowns(0, { variants: [{ near: box(), far: box(), hero: box() }], leafMap, castShadow: true });
    assert.deepEqual(drawn(), later, 'the same trees as with the full models from the start');
    assert.deepEqual(shades(), [false, true]);
    layer.dispose();
    assert.equal(layer.addHeroes(0, [box()]), false);
  }
});

test('two levels share every pixel of a tree between them', () => {
  const rings = new DetailRings(); rings.hero.value = 40; rings.near.value = 110;
  for (const d of [0, 33, 36, 39.9, 60, 95, 109, 111, 900]) {
    const [a, b] = rings.inner.share(d), [c, e] = rings.middle.share(d), [f, g] = rings.outer.share(d);
    assert.deepEqual([a, b, e, g], [0, c, f, 1], 'at ' + d);
    assert.ok(c >= a && e >= c);
  }
});

test('the shares stay in order while the radii move toward a small, close pair', () => {
  const rings = new DetailRings(); rings.pictures = true;
  rings.restart([]); rings.aim(40, 50); for (let i = 0; i < 30; i++) rings.ease(.1);
  rings.aim(20, 25);
  for (let i = 0; i < 12; i++) {
    rings.ease(.1);
    for (let d = 0; d < 70; d += .5) { const [c, e] = rings.middle.share(d); assert.ok(e >= c - 1e-9, `step ${i} at ${d}: ${c} ${e}`); }
  }
});

test("one graphics program takes the pictures of every tree: the first tree's paint stays, the others go when they are done", () => {
  const met = new Set(), gone = new Set();
  const renderer = {
    shadowMap: { autoUpdate: true }, autoClear: true, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c) => c, setClearColor() {}, getClearAlpha: () => 1, clear() {},
    render(scene) { scene.traverse((o) => { if (o.isMesh && !met.has(o.material)) { met.add(o.material); o.material.addEventListener('dispose', () => gone.add(o.material)); } }); },
  };
  for (let i = 0; i < 3; i++) photographTree(renderer, tree(), 16);
  assert.equal(met.size, 3);
  assert.deepEqual([...met].map((m) => gone.has(m)), [false, true, true]);
});

test('the program for these pictures is asked for early, with the same numbers in its shape as the shapes of a tree', async () => {
  const fresh = await import('./tree-cards.js?fresh'), seen = { early: [], late: [] };
  const names = (scene, list) => scene.traverse((o) => { if (o.isMesh) list.push(Object.keys(o.geometry.attributes).sort().join()); });
  const renderer = {
    shadowMap: { autoUpdate: true }, autoClear: true, getRenderTarget: () => null, setRenderTarget() {}, getClearColor: (c) => c, setClearColor() {}, getClearAlpha: () => 1, clear() {},
    compile: (scene) => names(scene, seen.early), render: (scene) => names(scene, seen.late),
  };
  fresh.warmTreePictures(renderer); fresh.warmTreePictures(renderer);
  fresh.photographTree(renderer, tree(), 16);
  assert.deepEqual(seen.early, ['normal,position,tint,uv'], 'asked for once');
  assert.deepEqual([...new Set(seen.late)], seen.early);
});
