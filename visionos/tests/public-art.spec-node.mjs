// The public art beside the course: the Promenade Ribbon, Coralee at Pier ½, Got Framed at Pier 7
// and the works of the city's art loop within the drive's sight (waterfront/public-art). The drive
// core gives the cab and the race's cars what the game's art gives them to meet, and picks which
// model of each piece shows as the game's art does; this file holds both to the game's own art,
// made on the whole city as main.js makes it (tools/game-public-art.mjs), and the scene's shapes
// to the game's own model code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import * as T from 'three';
import { createDriveCore, ART_LEVELS, ART_REACH_M } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { gamePublicArt } from '../tools/game-public-art.mjs';
import { exportPublicArt } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { loadWorld } from '../../waterfront/world.mjs';
import { anchorOf, byId } from '../../waterfront/public-art/catalog.mjs';
import { solidCircles } from '../../waterfront/public-art/geometry.mjs';

const root = new URL('../../', import.meta.url);
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);
const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
const loaded = loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
/** The game's art on the whole city, as main.js makes it (the gallery's works on its sculpture ground). */
const game = loaded.then((city) => gamePublicArt(city));

/** The game's art's level for each piece the core names: index.js info's installations, then its loop's. */
function gameLevels(art, ids) {
  const info = art.info(), lods = new Map([...info.installations, ...info.loop.installations].map((i) => [i.id, i.lod]));
  return ids.map((id) => ART_LEVELS.indexOf(lods.get(id)));
}

test('what the cab and the race\'s cars meet of the public art is what the game\'s art gives them', async () => {
  const { art } = await game;
  const core = createDriveCore(sliceText);
  // (the course's eight, and six by the park ride's way: Golden Gate Park's and the Western Addition's)
  assert.deepEqual(core.publicArt.ids, ['promenade-ribbon', 'coralee', 'got-framed', 'tires-to-totems', 'the-jax', 'smile', 'kind', 'naga', 'seed-of-self',
    'launch-intention', 'desert-shark', 'pulse-portal', 'echoes', 'corpus']);
  assert.equal(ART_REACH_M, 12);
  // (the sculptures' circles where index.js puts them: catalog.mjs anchorOf, geometry.mjs solidCircles)
  const solids = [...solidCircles('coralee', anchorOf(byId('coralee'))), ...solidCircles('frame', anchorOf(byId('got-framed')))];
  assert.deepEqual(slice.publicArt.solids.map(([x, z, r]) => ({ x, z, r })), solids);
  let checked = 0, met = 0, gallery = 0;
  const same = (p) => {
    const want = art.nearby(p), got = core.publicArt.nearby(p);
    assert.deepEqual(got, want, `at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
    checked++;
    if (want.length) met++;
    if (want.some((c) => !['coralee', 'got-framed'].includes(c.art))) gallery++;
  };
  // round every piece, at every reach a car asks with
  for (const p of [...slice.publicArt.anchors, ...slice.publicArt.loop]) {
    for (let dx = -30; dx <= 30; dx += 1.5) for (let dz = -30; dz <= 30; dz += 1.5) same({ x: p.x + dx, z: p.z + dz });
  }
  // along the course, the cab's every 20th call of the assisted drive to the finish
  for (let i = 0, last; i < 60 * 600; i++) {
    last = core.stepAssist({ cruise: 13 });
    if (i % 20 === 0) same({ x: core.car.x, z: core.car.z });
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  console.log(`public art: ${checked} places asked, ${met} near a piece, ${gallery} near a work of the loop`);
  assert.ok(met > 1000 && gallery > 500);
});

test('the cab stops at Coralee where the game\'s art stands, and drives through where nothing stands', () => {
  const coralee = slice.publicArt.anchors.find((a) => a.id === 'coralee');
  const heading = anchorOf(byId('coralee')).heading;
  // (9 m in front of her, facing her: index.js views() puts its eye there)
  const start = { x: coralee.x + 9 * Math.sin(heading), z: coralee.z - 9 * Math.cos(heading), heading: heading + Math.PI };
  const run = (text) => {
    const core = createDriveCore(text);
    core.placeCar({ ...start, speed: 0 });
    let closest = Infinity;
    for (let i = 0; i < 240; i++) {
      core.step({ throttle: 0.6, steer: 0 });
      closest = Math.min(closest, Math.hypot(core.car.x - coralee.x, core.car.z - coralee.z));
    }
    return { closest, past: (core.car.x - coralee.x) * Math.sin(heading) - (core.car.z - coralee.z) * Math.cos(heading) };
  };
  const met = run(sliceText);
  const bare = JSON.parse(sliceText);
  delete bare.publicArt;
  const through = run(JSON.stringify(bare));
  assert.ok(met.past > 1.5, `the cab is held in front of her (${met.past.toFixed(2)} m in front)`);
  assert.ok(met.closest > 1.5, `and never reaches her middle (${met.closest.toFixed(2)} m)`);
  assert.ok(through.past < -10, `without her it drives on through (${through.past.toFixed(2)} m)`);
});

test('which model of each piece shows is the game\'s art\'s choice, call for call', async () => {
  const { art } = await game;
  const core = createDriveCore(sliceText);
  const ids = core.publicArt.ids;
  let calls = 0;
  const changes = new Map(ids.map((id) => [id, new Set()]));
  // (the core picks them, with the boats and the air taxis, from where the cab is as a call begins)
  const check = (car) => {
    // (main.js frame: `publicArt.update(camera.position,seconds)`, the cab for the camera)
    art.update({ x: car.x, y: car.y, z: car.z }, calls / 60);
    const want = gameLevels(art, ids), got = [...core.publicArtPacked()];
    assert.deepEqual(got, want, `call ${calls}`);
    want.forEach((level, i) => changes.get(ids[i]).add(level));
    calls++;
  };
  check(core.car);
  for (let i = 0; i < 3600; i++) { const car = { ...core.car }; core.stepAssist({ cruise: 13 }); check(car); }
  core.reset();
  check(core.car);
  for (let i = 0, last; i < 60 * 600; i++) {
    const car = { ...core.car };
    last = core.stepAssist({ cruise: 13 });
    check(car);
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  // and along the park ride's way, the cab put down every 4 m on its line (a call a tick)
  const park = core.ways.find((way) => way.id === 'park');
  for (let s = park.from; s <= park.to; s += 4) {
    const p = park.route.at(s, park.route.lane(s));
    core.placeCar({ x: p.x, z: p.z, heading: p.heading, speed: 0 });
    const car = { ...core.car };
    core.step({});
    check(car);
  }
  console.log(`public art: ${calls} calls; levels seen ${[...changes].map(([id, s]) => `${id} ${[...s].sort().join('')}`).join(', ')}`);
  // (along the course and the park ride every piece comes near and leaves again, but those that stand
  // well off both: Desert Shark at Pier 45's plaza, 188 m off the course, and off the park ride's way
  // Naga 105 m, The Jax 301 m and Tires to Totems 389 m, which show their far models, and Seed of
  // Self 556 m, never shown from the ride; the ribbon has one model)
  const offTheWay = { 'desert-shark': [0, 1], naga: [0, 1], 'the-jax': [0, 1], 'tires-to-totems': [0, 1], 'seed-of-self': [0] };
  for (const id of ids) if (!offTheWay[id]) assert.ok(changes.get(id).has(2), `${id} near at some call`);
  for (const [id, levels] of Object.entries(offTheWay)) assert.deepEqual([...changes.get(id)].sort(), levels, id);
  assert.deepEqual([...changes.get('promenade-ribbon')].sort(), [0, 2]);
  assert.deepEqual([...changes.get('coralee')].sort(), [0, 1, 2]);
});

test('the bundle picks the art\'s models in a bare JavaScript context exactly as the core module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  for (let t = 0; t < 1800; t++) {
    bridge.tick(3, 0.8, 0, 0, 0, 0);
    module.step({ throttle: 0.8, steer: 0 });
    if (t % 10 === 0) assert.deepEqual(Array.from(bridge.publicArtLevels()), [...module.publicArtPacked()], `call ${t}`);
  }
});

/** A PNG's pixels, as fcmesh.mjs encodePNG writes them (8 bits, every row unfiltered). */
function decodePNG(bytes) {
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), channels = { 0: 1, 4: 2, 2: 3, 6: 4 }[bytes[25]];
  const chunks = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at), name = bytes.toString('ascii', at + 4, at + 8);
    if (name === 'IDAT') chunks.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks)), stride = width * channels, pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (stride + 1)], 0, 'an unfiltered row');
    pixels.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), y * stride);
  }
  return { width, height, channels, pixels };
}

test('the scene\'s public art is the game\'s own shapes, colours, finishes and places', async () => {
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  const made = await exportPublicArt(slice);
  assert.deepEqual(scene.publicArt, made.view);
  assert.equal(scene.files[made.view.file], createHash('sha256').update(made.file).digest('hex'));
  // (the pieces in the order the core gives their levels)
  assert.deepEqual(made.view.items.map((i) => i.id), createDriveCore(sliceText).publicArt.ids);
  const file = readFCMesh(made.file);
  const palette = decodePNG(file.image(0));
  assert.equal(palette.channels, 3);
  // the game's own art, a fresh one (its update makes a gallery work's mesh once in reach)
  const { art } = await gamePublicArt(await loaded);
  const group = art.group, loopRoot = group.children.find((o) => o.name === 'city public art');
  const colour = new T.Color(), placed = new T.Matrix4(), turn = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1);
  let corners = 0;
  const same = (name, mesh) => {
    const node = file.header.nodes.find((n) => n.name === name);
    assert.ok(node, name);
    assert.equal(node.parts.length, 1);
    const part = file.part(node.parts[0]), g = mesh.geometry, pos = g.attributes.position, col = g.attributes.color;
    const m = mesh.material, look = file.header.materials[node.parts[0].material];
    assert.deepEqual([look.roughness, look.metallic, look.doubleSided], [m.roughness, m.metalness, m.side === T.DoubleSide], `${name}'s finish`);
    const order = g.index ? [...g.index.array] : [...Array(pos.count).keys()];
    assert.equal(part.indices.length, order.length, `${name}: every corner of every triangle`);
    order.forEach((i, k) => {
      const v = part.indices[k];
      for (let c = 0; c < 3; c++) assert.ok(Math.abs(part.positions[v * 3 + c] - pos.getComponent(i, c)) < 1e-5, `${name} corner ${k}`);
      if (m.vertexColors) {
        // (the corner's texel holds the game's vertex colour as the screen shows it)
        const tx = Math.floor(part.uvs[v * 2] * palette.width), ty = Math.floor((1 - part.uvs[v * 2 + 1]) * palette.height), at = (ty * palette.width + tx) * 3;
        colour.setRGB(col.getX(i), col.getY(i), col.getZ(i)).convertLinearToSRGB();
        [colour.r, colour.g, colour.b].forEach((c, j) => assert.ok(Math.abs(palette.pixels[at + j] - Math.min(1, Math.max(0, c)) * 255) <= 0.5, `${name} corner ${k} colour`));
      } else {
        assert.deepEqual(look.base.slice(0, 3), [m.color.r, m.color.g, m.color.b].map((c) => Math.round(c * 1e5) / 1e5), `${name}'s colour`);
      }
      corners++;
    });
    assert.deepEqual(made.view.meshes[name], { vertices: part.positions.length / 3, triangles: order.length / 3 });
  };
  const at = (item, object) => {
    // (the app places a piece by its place and its turn about +y, as three composes them)
    placed.compose(new T.Vector3(...item.position), turn.setFromAxisAngle(up, item.yaw), one);
    object.updateWorldMatrix(true, false);
    placed.elements.forEach((v, k) => assert.ok(Math.abs(v - object.matrixWorld.elements[k]) < 1e-6, `${item.id} placed as the game places it`));
  };
  for (const item of made.view.items) {
    const root = group.children.find((o) => o.name === 'public-art:' + item.id);
    if (root) {
      at(item, root);
      const [near, far] = root.children[0].isMesh ? [root, null] : root.children;
      assert.deepEqual(item.near, near.children.map((mesh) => mesh.name));
      near.children.forEach((mesh) => same(mesh.name, mesh));
      assert.deepEqual(item.far, far ? far.children.map((mesh) => mesh.name) : []);
      far?.children.forEach((mesh) => same(mesh.name, mesh));
      continue;
    }
    const work = slice.publicArt.loop.find((w) => w.id === item.id);
    for (const [level, dx] of [['near', 0], ['far', 200]]) {
      art.update({ x: work.x + dx, z: work.z }, 0);
      const mesh = loopRoot.children.find((o) => o.name === 'public-art:' + item.id);
      at(item, mesh);
      same(item[level][0], mesh);
    }
  }
  assert.ok(corners > 200000, `${corners} corners`);
  assert.ok(made.view.colours > 50 && made.view.colours <= 256);
});
