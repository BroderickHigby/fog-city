// node --test waterfront/golden-gate-set/golden-gate-set.spec-node.mjs
// The Golden Gate set: far tiers in the bridge and Sutro Tower GLBs, the LOD that uses them, the
// bridge concrete, the planting and ground of Sutro Tower's hill, and the riprap and surf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { addFarTier, finishBridgeConcrete, createSutroForest, finishGoldenGateSet, hillForest } from './index.js';
import { createHillForest } from './hill-forest.mjs';
import { TIERS, CELL_M, growPlantings, plantingsStand } from './planting.js';
import { SUTRO_GROUND_GLSL } from './ground.js';
import { createRiprap, fortPointArmour } from './riprap.js';
import { FOREST_OUTLINE, TWIN_PEAKS_OUTLINE, HILLSIDE_OUTLINE, FLANK_GROVE, PLANT_CENTRE, PLANT_RADIUS, TOWER, REGION, MASK_M, inside, scrubDrift } from './make-sutro-forest.mjs';
import forest from './sutro-forest.json' with { type: 'json' };
import landmarks from '../../content/landmarks.json' with { type: 'json' };
import { FORT_POINT_SOURCE_RECORDS } from '../fort-point/site.mjs';

const root = new URL('../../', import.meta.url);
async function glb(file) {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  return io.readBinary(new Uint8Array(readFileSync(new URL('public/models/' + file, root))));
}
function triangles(node) {
  let n = 0;
  const walk = (x) => {
    for (const p of x.getMesh()?.listPrimitives() ?? []) n += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3;
    x.listChildren().forEach(walk);
  };
  walk(node);
  return n;
}

for (const [id, far, near, farMax] of [['sutro-tower', 'far_tower', 'tower', 1500], ['golden-gate-bridge', 'far_bridge', 'towers', 3000]]) {
  test(`${id}: the GLB has a far tier under ${farMax} triangles and names its switch distance`, async () => {
    const entry = landmarks.landmarks.find((e) => e.id === id);
    const doc = await glb(entry.model.replace('models/', ''));
    const nodes = doc.getRoot().listNodes();
    const holder = nodes.find((n) => n.getExtras().farTierM);
    assert.ok(holder, 'a node with extras.farTierM');
    const f = holder.listChildren().find((n) => n.getName() === far);
    assert.ok(f, far);
    assert.ok(holder.listChildren().some((n) => n.getName() === near), near);
    assert.ok(triangles(f) > 100 && triangles(f) <= farMax, `${far}: ${triangles(f)} triangles`);
  });
}

test('Sutro Tower stands 297.8 m with the hourglass legs: wide foot, narrow waist, wider crown', async () => {
  const doc = await glb('sutro-tower-v2.glb');
  const tower = doc.getRoot().listNodes().find((n) => n.getName() === 'tower');
  const pos = [];
  for (const p of tower.getMesh().listPrimitives()) {
    const a = p.getAttribute('POSITION');
    for (let i = 0; i < a.getCount(); i++) pos.push(a.getElement(i, []));
  }
  const top = Math.max(...pos.map((p) => p[1]));
  assert.ok(Math.abs(top - 297.8) < 0.5, `top ${top}`);
  const spread = (y) => Math.max(...pos.filter((p) => Math.abs(p[1] - y) < 1.5).map((p) => Math.hypot(p[0], p[2])));
  assert.ok(spread(26) > spread(163) + 8, 'waist narrower than the foot');
  assert.ok(spread(231) > spread(163) + 12, 'the crown trusses reach far past the waist');
  // three platforms and the ring: wide plated or lattice members at the published level heights
  for (const y of [56.7, 116.4, 169.8, 200.3]) assert.ok(pos.filter((p) => Math.abs(p[1] - y) < 3).length > 40, `level at ${y} m`);
  assert.ok(triangles(tower) < 8000, `near tier ${triangles(tower)} triangles`);
});

test('Sutro Tower legs are lattice panels (alpha MASK, drawn by the model script) that read solid from afar', async () => {
  const doc = await glb('sutro-tower-v2.glb');
  const mats = doc.getRoot().listMaterials();
  for (const name of ['lattice_aviation_red', 'lattice_aviation_white', 'lattice_galvanised']) {
    const m = mats.find((x) => x.getName() === name);
    assert.ok(m, name);
    assert.equal(m.getAlphaMode(), 'MASK');
    assert.ok(m.getAlphaCutoff() <= 0.2, 'a low cutoff: the minified lattice stays opaque');
    assert.ok(m.getDoubleSided());
    const [w, h] = m.getBaseColorTexture().getSize();
    assert.ok(w <= 256 && h <= 256, `${name} ${w} x ${h}`);
  }
  assert.equal(doc.getRoot().listTextures().length, 3);
});

test('far tier: the near nodes swap to far_* past the named distance; beacons stay', () => {
  const model = new THREE.Group(); model.name = 'landmark:sutro-tower';
  const holder = new THREE.Group(); holder.userData.farTierM = 1600; model.add(holder);
  for (const name of ['tower', 'far_tower', 'beacons', 'base']) { const o = new THREE.Group(); o.name = name; holder.add(o); }
  const out = addFarTier(model, ['tower']);
  assert.deepEqual(out, { distance: 1600, near: 1, far: 1 });
  const lod = holder.children.find((c) => c.isLOD);
  assert.equal(lod.levels[1].distance, 1600);
  assert.ok(holder.getObjectByName('beacons').parent === holder && holder.getObjectByName('base').parent === holder);
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 0, 3000); cam.updateMatrixWorld(); model.updateMatrixWorld(true); lod.update(cam);
  assert.equal(lod.getObjectByName('far tier').visible, true);
  assert.equal(lod.getObjectByName('near tier').visible, false);
});

test('bridge concrete: warm board-formed shading is added once and keeps earlier shader edits', () => {
  const m = new THREE.MeshStandardMaterial({ name: 'concrete' });
  let earlier = 0;
  m.onBeforeCompile = () => { earlier++; };
  assert.equal(finishBridgeConcrete(m), true);
  assert.equal(finishBridgeConcrete(m), false);
  const shader = { vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>', uniforms: {} };
  m.onBeforeCompile(shader);
  assert.equal(earlier, 1);
  assert.match(shader.fragmentShader, /1\.22/);
  assert.ok(m.color.r > m.color.b, 'warm');
});

test('planting: gum inside the forest or the planted circle, clear of the tower, mixed heights; scrub on open ground', () => {
  const planted = (x, z) => Math.hypot(x - PLANT_CENTRE[0], z - PLANT_CENTRE[1]) < PLANT_RADIUS + 40; // a yard tree stands behind its house
  assert.ok(forest.gum.length > 2000 && forest.conifer.length > 800 && forest.garden.length > 800 && forest.scrub.length > 1500);
  for (const [x, y, z, h] of forest.gum) {
    assert.ok(inside(FOREST_OUTLINE, x, z) || planted(x, z));
    assert.ok(Math.hypot(x - TOWER[0], z - TOWER[1]) >= 36 && y > 3 && h >= 11 && h <= 52, `gum ${x} ${z} ${h}`);
  }
  const heights = forest.gum.map((t) => t[3]).sort((a, b) => a - b);
  assert.ok(heights[Math.floor(heights.length * 0.9)] - heights[Math.floor(heights.length * 0.1)] > 14, 'a ragged canopy needs a wide spread of heights');
  for (const [x, , z, h] of [...forest.conifer, ...forest.garden]) assert.ok(planted(x, z) && h >= 3 && h <= 25 && !(inside(TWIN_PEAKS_OUTLINE, x, z) && !inside(FLANK_GROVE, x, z)), `tree ${x} ${z} ${h}`);
  for (const [x, , z] of forest.scrub) assert.ok(inside(TWIN_PEAKS_OUTLINE, x, z) || inside(HILLSIDE_OUTLINE, x, z));
  assert.ok(forest.scrub.filter(([x, , z]) => inside(TWIN_PEAKS_OUTLINE, x, z)).every(([x, , z]) => scrubDrift(x, z) > 0.08), 'scrub stands on the drifts the ground shader paints');
  for (const list of [forest.gum, forest.conifer, forest.garden, forest.scrub]) for (const [x, , z] of list) assert.ok(x > REGION[0] && x < REGION[2] && z > REGION[1] && z < REGION[3]);
});

test('planting: every tree is its own irregular shape, in cells of three tiers, with faces wound outward', () => {
  const group = createSutroForest({ gum: forest.gum.slice(0, 40), conifer: forest.conifer.slice(0, 20), garden: forest.garden.slice(0, 20), scrub: forest.scrub.slice(0, 20) });
  for (const tier of [0, 1, 2, 'scrub']) group.userData.buildAll(tier);
  const count = (name) => { let n = 0; group.traverse((o) => { if (o.name === name) n += o.geometry.index.count / 3; }); return n; };
  assert.ok(count('sutro forest far') < count('sutro forest mid') && count('sutro forest mid') < count('sutro forest'));
  assert.ok(count('sutro forest') / 80 > 100 && count('sutro forest') / 80 < 260, 'a full tree is a few hundred triangles at most');
  assert.ok(count('sutro forest far') / 80 <= 40);
  assert.ok(count('twin peaks scrub') > 0);
  // irregular: the first lump of the first near mesh is no sphere, and faces agree with their normals
  let near = null; group.traverse((o) => { if (!near && o.name === 'sutro forest') near = o; });
  const g = near.geometry, pos = g.attributes.position, nrm = g.attributes.normal, leaf = g.attributes.leaf, idx = g.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3(), t = new THREE.Vector3();
  let wrong = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(pos, idx.getX(i)); b.fromBufferAttribute(pos, idx.getX(i + 1)); c.fromBufferAttribute(pos, idx.getX(i + 2));
    n.crossVectors(b.sub(a), c.sub(a)); m.set(0, 0, 0);
    for (let k = 0; k < 3; k++) m.add(t.fromBufferAttribute(nrm, idx.getX(i + k)));
    if (n.dot(m) < 0) wrong++;
  }
  assert.ok(wrong / (idx.count / 3) < 0.01, `${wrong} faces wound inward`);
  let first = -1; for (let i = 0; i < leaf.count && first < 0; i++) if (leaf.getX(i) > 0.5) first = i;
  const centre = new THREE.Vector3(), d = [];
  for (let i = 0; i < 12; i++) centre.add(a.fromBufferAttribute(pos, first + i).multiplyScalar(1 / 12));
  for (let i = 0; i < 12; i++) d.push(a.fromBufferAttribute(pos, first + i).distanceTo(centre));
  assert.ok(Math.max(...d) / Math.min(...d) > 1.2, 'a lump is irregular, not a ball');
  assert.ok(TIERS.near > 600 && TIERS.mid > TIERS.near && CELL_M === 250);
});

test('planting: a cell builds the tier the camera needs, swaps with distance and frees its full trees far away', (t) => {
  // A cell builds at most 5 ms of meshes per 14 ms frame slice, read from performance.now(). Give each
  // update its own frame on a fake clock: on the real one a slow first build (a busy CI runner) used
  // up the slice, the next tier was not built in the following calls and the test failed at random.
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 20));
  const group = createSutroForest({ gum: forest.gum.slice(0, 30), conifer: [], garden: [], scrub: [] });
  group.updateMatrixWorld(true);
  const cell = group.children[0], cam = new THREE.PerspectiveCamera();
  const at = (d) => { cam.position.copy(cell.position).add(new THREE.Vector3(d, 0, 0)); cam.updateMatrixWorld(); for (let i = 0; i < 4; i++) cell.update(cam); return cell.tier; };
  assert.equal(at(100), 2);
  assert.equal(cell.children.filter((c) => c.visible).map((c) => c.name).join(), 'sutro forest');
  assert.equal(at(TIERS.near + 200), 1);
  assert.equal(at(TIERS.mid + 200), 0);
  assert.equal(cell.children.filter((c) => c.visible).map((c) => c.name).join(), 'sutro forest far');
  at(TIERS.free + 300);
  assert.equal(cell.tiers[2], null, 'full trees freed');
  assert.equal(at(100), 2);
});

test('ground mask: a PNG of the region at 2 m a pixel; the shader reads it before the city cover', () => {
  const bytes = readFileSync(new URL('./sutro-ground.png', import.meta.url));
  assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG');
  assert.equal(bytes.readUInt32BE(16), (REGION[2] - REGION[0]) / MASK_M);
  assert.equal(bytes.readUInt32BE(20), (REGION[3] - REGION[1]) / MASK_M);
  assert.ok(bytes.length < 900 * 1024);
  assert.match(SUTRO_GROUND_GLSL, /vec3 fcSutroGround\( vec3 albedo, vec2 p, vec3 wn, float far \)/);
  const cover = readFileSync(new URL('../city/ground-cover.js', import.meta.url), 'utf8');
  assert.equal(cover.match(/fcGroundCover\( fcSutroGround\(/g).length, 2, 'near and far ground both pass through the hill ground');
});

test('finishGoldenGateSet leaves other landmarks alone, and the forest stands once in the world, whoever asks for it first', async () => {
  const world = new THREE.Group(), hill = hillForest(world);
  const other = new THREE.Group(); other.name = 'landmark:coit-tower';
  assert.equal(finishGoldenGateSet(other, hill), null);
  const sutro = new THREE.Group(); sutro.name = 'landmark:sutro-tower'; sutro.position.set(-5210.21, 255.22, 4468.51);
  // (the planting's data loads with the landmark, or before it: load-time T2, hill-forest.mjs)
  hill.look({ x: -4497, z: 4070 });
  const once = finishGoldenGateSet(sutro, hill), twice = finishGoldenGateSet(sutro, hill);
  await Promise.all([once.ready, twice.ready]);
  assert.equal(once.forest, true);
  assert.equal(world.children.filter((c) => c.name === 'Mount Sutro forest').length, 1);
  world.updateMatrixWorld(true);
  const cell = world.getObjectByName('Mount Sutro forest').children[0], p = new THREE.Vector3().setFromMatrixPosition(cell.matrixWorld);
  assert.ok(Math.abs(p.x / CELL_M - Math.floor(p.x / CELL_M) - 0.5) < 1e-6 && Math.abs(p.z / CELL_M - Math.floor(p.z / CELL_M) - 0.5) < 1e-6, 'cells stand on the world grid');
  const mesh = cell.build(2), q = new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, 0).applyMatrix4(mesh.matrixWorld);
  const first = cell.items.gum[0] ?? cell.items.conifer[0] ?? cell.items.garden[0];
  assert.ok(Math.hypot(q.x - first[0], q.z - first[2]) < 3, 'world position kept');
  hill.dispose();
  assert.equal(world.children.length, 0);
});

/** The camera behind the car on the grid of Market Street: 134 m from the nearest trees, and 15 cells of them are in its view. */
function marketStreet() {
  const camera = new THREE.PerspectiveCamera(56, 1.6, 0.15, 60000);
  camera.position.set(-4497.6, 107.5, 4070.3); camera.lookAt(-4497.6 - 47.5, 107.5 - 3, 4070.3 - 87.8); camera.updateMatrixWorld();
  return camera;
}
const inScene = () => { const scene = new THREE.Scene(), root = new THREE.Group(); scene.add(root); return root; };

test('a start among the trees asks for them at once and waits for what its camera sees; anywhere else nobody waits', async () => {
  let asked = 0, give;
  const data = new Promise((resolve) => { give = resolve; });
  const root = inScene(), hill = createHillForest({ parent: root, plant: createSutroForest, load: () => { asked++; return data; } });
  const camera = marketStreet(), ferry = new THREE.PerspectiveCamera(56, 1.6, 0.15, 60000);
  ferry.position.set(106, 5, 192); ferry.updateMatrixWorld();
  assert.equal(hill.stands(null), true);
  hill.look(ferry.position); hill.look(null);
  assert.equal(asked, 0, 'the forest of a far hill comes with its tower');
  assert.equal(hill.stands(ferry), true);
  assert.equal(hill.stands(camera), false, 'the photo waits before the data is here, too');
  hill.look({ x: camera.position.x, z: camera.position.z }); hill.look(camera.position);
  assert.equal(asked, 1);
  give(forest); await hill.bring();
  assert.equal(hill.stands(camera), false, 'the data is here, but no tree has grown');
  for (let i = 0; i < 1000 && !hill.stands(camera); i++) growPlantings(camera, () => 40);
  assert.equal(hill.stands(camera), true);
  assert.equal(hill.stands(ferry), true);
  hill.dispose();
  const broken = createHillForest({ parent: root, plant: createSutroForest, load: () => Promise.reject(new Error('no such file')) });
  const warn = console.warn; console.warn = () => {};
  try { broken.look(camera.position); assert.equal(broken.stands(camera), false); await broken.bring(); } finally { console.warn = warn; }
  assert.equal(broken.stands(camera), true, 'nobody waits for a file that cannot be had');
});

test('the trees that the camera sees grow first, the nearest first, and no frame gives them more than its time', (t) => {
  // (a clock of its own: each look at it takes 0.05 ms, so a tree does)
  let clock = 0;
  t.mock.method(performance, 'now', () => (clock += 0.05));
  const root = inScene(), group = createSutroForest(forest), camera = marketStreet();
  root.add(group);
  const cells = group.children.filter((c) => c.name === 'planting cell'), seen = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const away = (cell) => cell.position.distanceTo(camera.position), inView = (cell) => seen.intersectsSphere(new THREE.Sphere(cell.position, CELL_M * Math.SQRT1_2 + 50));
  const order = []; // (the cells in the order in which something of them stands there)
  for (const cell of cells) t.mock.method(cell, 'grow', function (...how) {
    const done = Object.getPrototypeOf(cell).grow.apply(this, how);
    if (done && !order.includes(cell)) order.push(cell);
    return done;
  });
  assert.equal(growPlantings(camera, () => 0), 0, 'no time, no tree');
  assert.equal(group.userData.stats.built, 0);
  let frames = 0, stood = -1;
  for (; frames < 5000; frames++) {
    let asked = 0;
    const took = growPlantings(camera, () => { asked++; return 2; });
    if (!asked) break; // (nothing is left to grow: nobody asks for time)
    assert.ok(took <= 2.5, `frame ${frames} took ${took} ms`);
    if (stood < 0 && plantingsStand(camera)) stood = order.length;
  }
  const near = order.filter(inView), rest = order.filter((cell) => !inView(cell)), sorted = (list) => list.every((cell, i) => i === 0 || away(list[i - 1]) <= away(cell));
  assert.ok(near.length > 10 && rest.length > 10, `${near.length} in the view, ${rest.length} not`);
  assert.ok(near.every((cell, i) => cell === order[i]), 'first what the camera sees');
  assert.ok(sorted(near) && sorted(rest), 'and of that the nearest first');
  assert.ok(stood > 0 && stood <= near.length, `the photo may go after ${stood} cells`);
  assert.ok(cells.filter((c) => inView(c) && away(c) < TIERS.mid).every((c) => c.lacks(away(c)) === null));
  // a cell that the city grows is not built inside the drawing of a picture as well
  const far = marketStreet(); far.position.x += TIERS.near + 400; far.updateMatrixWorld();
  const built = group.userData.stats.built;
  for (const cell of cells) cell.update(far);
  assert.equal(group.userData.stats.built, built);
  group.userData.dispose();
  assert.equal(growPlantings(far, () => 100), 0, 'a forest that is gone does not grow');
});

test('the planting data loads through a script module: a dynamic import of a JSON file fails on the dev server', async () => {
  // Vite's dev server answers a JSON import with a script. With `with { type: 'json' }` (which Node
  // needs) the browser then refuses it as a JSON module, and the forest never appears with `pnpm dev`.
  for (const file of ['./index.js', './hill-forest.mjs']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.equal(/\bimport\(\s*['"`][^'"`]*\.json['"`]/.test(source), false, `${file} imports a JSON file dynamically`);
  }
  const data = (await import('./sutro-forest-data.mjs')).default;
  assert.equal(data, forest, 'the same data as the JSON file');
});

test('riprap: angular stones (not balls) and a surf ribbon from the foot of the stones seaward', () => {
  const r = createRiprap();
  r.add(0, 0, 0, 1, 1.5); r.add(3, 0, 0, 1, 2.5);
  r.shore(0, 0, 0, -1); r.shore(5, 0, 0, -1);
  const { rocks, foam, stones } = r.build();
  assert.equal(stones, 2);
  const pos = rocks.geometry.attributes.position, c = new THREE.Vector3(), d = [];
  for (let i = 0; i < pos.count / 2; i++) d.push(c.fromBufferAttribute(pos, i).length());
  assert.ok(Math.max(...d) / Math.min(...d) > 1.25, 'irregular, not a sphere');
  assert.equal(foam.material.transparent, true);
  assert.equal(foam.geometry.index.count, 6);
  const fort = fortPointArmour(FORT_POINT_SOURCE_RECORDS[0].footprint);
  assert.ok(fort.stones > 100);
});
