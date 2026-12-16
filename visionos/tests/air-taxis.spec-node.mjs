// The electric air taxis over the city. The drive core flies the game's own routes
// (air-taxis/routes.js lanes and flightPose) on the page's clock and picks and details them as the
// game's view does (air-taxis/index.js and model.js's fleet); this file holds every aircraft it
// lists to the game's own view, built in Node as it stands (three.js, never drawn): the same
// model matrix in the same batch, call for call, for the cab wherever it drives. And the scene's
// shapes and pictures to the game's own model code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore, AIR_TAXI_ROW, AIR_TAXIS_VIEW, BOATS_EYE_M } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { exportAirTaxis } from '../tools/export-scene.mjs';
import { gameAirTaxis, AIR_TAXI_BATCHES } from '../tools/game-air-taxis.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { createAirTaxis } from '../../waterfront/air-taxis/index.js';
import { lanes } from '../../waterfront/air-taxis/routes.js';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const W = AIR_TAXI_ROW.length;
const rowsOf = (packed) => {
  const out = [];
  for (let i = 0; i < packed.length; i += W) out.push(Object.fromEntries(AIR_TAXI_ROW.map((k, j) => [k, packed[i + j]])));
  return out;
};

/** The game's view, made as main.js makes it (`createAirTaxis(scene, low)`, the full fleet), and its batches by name. */
function gameView() {
  const scene = new T.Scene(), update = createAirTaxis(scene, false);
  const batches = Object.fromEntries(scene.children[0].children.map((mesh, i) => [AIR_TAXI_BATCHES[i], mesh]));
  return { update, batches };
}

/** A row's model matrix, as three's Object3D composes its place and 'YXZ' turn (updateMatrix). */
function composed(r) {
  const q = new T.Quaternion().setFromEuler(new T.Euler(r.ex, r.ey, r.ez, 'YXZ'));
  return new T.Matrix4().compose(new T.Vector3(r.x, r.y, r.z), q, new T.Vector3(1, 1, 1)).elements;
}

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

test('every air taxi in sight is where the game\'s view draws it, in the batch it draws it in, call for call', () => {
  const core = createDriveCore(sliceText);
  const game = gameView();
  const m = new T.Matrix4();
  let call = 0, checked = 0, seen = 0, near = 0, lit = 0, most = 0;
  const liveries = new Set(), loops = new Set();
  const check = (car) => {
    const t = call * DT, camera = { position: new T.Vector3(car.x, car.y + BOATS_EYE_M, car.z) };
    // (main.js frame: `airTaxis(seconds,camera)`)
    game.update(t, camera);
    const rows = rowsOf(core.airTaxisPacked());
    // (index.js flies every loop's aircraft in order and hands the fleet those within its reach)
    const want = (name) => {
      const [kind, livery] = name.split('-');
      if (kind === 'lamps') return rows.filter((r) => r.lit);
      if (kind === 'props') return rows.filter((r) => r.near);
      return rows.filter((r) => r.near === (kind === 'near' ? 1 : 0) && r.livery === Number(livery));
    };
    for (const name of AIR_TAXI_BATCHES) {
      const batch = game.batches[name], rowsIn = want(name);
      assert.equal(batch.count, rowsIn.length, `call ${call}: ${name} draws ${batch.count}`);
      rowsIn.forEach((r, i) => {
        batch.getMatrixAt(i, m);
        // (the instance matrices are float32)
        assert.deepEqual([...m.elements], [...new Float32Array(composed(r))], `call ${call}: ${name} ${i} (${lanes[r.lane].name} ${r.index})`);
      });
    }
    for (const r of rows) {
      assert.equal(r.livery, r.index % 2);
      assert.equal(r.spin, r.near ? t * 6.8 : 0, `call ${call}: the propeller discs turn with the page's clock`);
      if (r.near) assert.equal(game.batches.props.material.map.rotation, r.spin);
      liveries.add(r.livery);
      loops.add(r.lane);
      near += r.near;
      lit += r.lit;
    }
    seen += rows.length;
    most = Math.max(most, rows.length);
    checked++;
  };
  check(core.car);
  // a minute's guided drive from the start, then a new drive (the page's clock goes on), then the
  // assisted drive to the finish at Marina Boulevard, looked at every 7th call
  for (let i = 0; i < 3600; i++) {
    const car = { ...core.car };
    core.stepAssist({ cruise: 13 });
    call++;
    if (i % 7 === 0) check(car);
  }
  core.reset();
  check(core.car);
  let last;
  for (let i = 0; i < 60 * 600; i++) {
    const car = { ...core.car };
    last = core.stepAssist({ cruise: 13 });
    call++;
    if (i % 7 === 0) check(car);
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(checked > 1000, `${checked} calls checked`);
  console.log(`air taxis: ${checked} calls checked, ${(seen / checked).toFixed(2)} in sight on average, at most ${most}; near on ${near} looks, lamps drawn on ${lit}; loops seen ${[...loops]}`);
  assert.ok(seen > checked, 'mostly one or more in sight');
  assert.ok(near > 0 && lit > near, 'some near enough for the detailed body and its discs, more for the lamps');
  assert.deepEqual([...liveries].sort(), [0, 1], 'both liveries');
});

test('an air taxi\'s row, the first in sight at the start, and the clock a new drive does not set back', () => {
  const core = createDriveCore(sliceText);
  assert.equal(AIR_TAXIS_VIEW.count, 24);
  assert.deepEqual(AIR_TAXIS_VIEW.lanes.map((l) => [l.name, l.count]), [['Bay', 6], ['Pacific', 6], ['Cross-city', 6], ['South', 6]]);
  const first = rowsOf(core.airTaxisPacked());
  // (the game's README: "look just to the left of the clock in the first few seconds"; at zero
  // seconds the lead Bay aircraft is near (-158.67, 111.67, -179.83))
  const lead = first[0];
  assert.deepEqual([lead.lane, lead.index, lead.near, lead.livery, lead.lit, lead.spin], [0, 0, 1, 0, 1, 0]);
  assert.deepEqual([lead.x, lead.y, lead.z].map((v) => Math.round(v * 100) / 100), [-158.67, 111.67, -179.83]);
  const eye = { x: core.car.x, y: core.car.y + BOATS_EYE_M, z: core.car.z };
  assert.ok(Math.hypot(lead.x - eye.x, lead.y - eye.y, lead.z - eye.z) < 440, 'near enough for the detailed body at the start');
  for (const r of first) assert.ok(Math.hypot(r.x - eye.x, r.y - eye.y, r.z - eye.z) < 2300);
  for (let i = 0; i < 120; i++) core.step({ throttle: 0, steer: 0 });
  const later = rowsOf(core.airTaxisPacked());
  core.reset();
  assert.deepEqual(rowsOf(core.airTaxisPacked()), later, 'a new drive finds them where they were');
  core.step({ throttle: 0, steer: 0 });
  assert.notDeepEqual(rowsOf(core.airTaxisPacked()), later, 'and they fly on');
  assert.deepEqual(rowsOf(createDriveCore(sliceText).airTaxisPacked()), first, 'a new core starts the page\'s clock again');
});

test('the scene\'s air taxis are the game\'s own shapes, colours and propeller picture', () => {
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  const made = exportAirTaxis();
  assert.deepEqual(scene.airTaxis, made.view);
  assert.equal(scene.files[made.view.file], createHash('sha256').update(made.file).digest('hex'));
  const file = readFCMesh(made.file), game = gameAirTaxis();
  const palette = decodePNG(file.image(file.header.materials[0].baseTex));
  assert.equal(palette.channels, 3);
  assert.equal(made.view.colours, 15);
  const colour = new T.Color();
  for (const name of ['far-0', 'far-1', 'near-0', 'near-1', 'lamps']) {
    const node = file.header.nodes.find((n) => n.name === name);
    assert.ok(node, name);
    const part = file.part(node.parts[0]);
    const g = game.batches.find((b) => b.name === name).mesh.geometry;
    const pos = g.attributes.position, col = g.attributes.color;
    assert.equal(part.indices.length, pos.count, `${name}: every corner of every triangle`);
    for (let i = 0; i < pos.count; i++) {
      const v = part.indices[i];
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(part.positions[v * 3 + k] - pos.getComponent(i, k)) < 1e-6, `${name} corner ${i}`);
      // (the corner's texel holds the game's vertex colour as the screen shows it)
      const tx = Math.floor(part.uvs[v * 2] * palette.width), ty = Math.floor((1 - part.uvs[v * 2 + 1]) * palette.height);
      const at = (ty * palette.width + tx) * 3;
      colour.setRGB(col.getX(i), col.getY(i), col.getZ(i)).convertLinearToSRGB();
      [colour.r, colour.g, colour.b].forEach((c, k) => assert.ok(Math.abs(palette.pixels[at + k] - c * 255) <= 0.5, `${name} corner ${i} colour`));
    }
    const material = file.header.materials[node.parts[0].material];
    if (name === 'lamps') assert.equal(material.unlit, true, 'the lamps as bright as the game draws them');
    else assert.deepEqual([material.roughness, material.metallic, material.unlit ?? false], [0.32, 0.19, false], name);
    assert.equal(made.view.meshes[name].triangles, pos.count / 3);
  }
  // the propeller disc: the game's six squares, one centred on each motor, all alike
  const props = game.batches.find((b) => b.name === 'props').mesh, ppos = props.geometry.attributes.position, puv = props.geometry.attributes.uv;
  const node = file.header.nodes.find((n) => n.name === 'prop'), part = file.part(node.parts[0]);
  assert.equal(made.view.propCentres.length, 6);
  for (let q = 0; q < 6; q++) {
    const c = made.view.propCentres[q];
    for (let i = q * 6; i < q * 6 + 6; i++) {
      // (each corner of the game's square is the disc's corner of the same picture place, moved to the centre)
      const k = [...Array(4).keys()].find((j) => part.uvs[j * 2] === puv.getX(i) && part.uvs[j * 2 + 1] === puv.getY(i));
      assert.ok(k !== undefined, `square ${q} corner ${i}`);
      assert.ok(Math.abs(part.positions[k * 3] + c[0] - ppos.getX(i)) < 1e-5 && Math.abs(part.positions[k * 3 + 1] + c[1] - ppos.getY(i)) < 1e-5 && Math.abs(c[2] - ppos.getZ(i)) < 1e-5, `square ${q} corner ${i}`);
    }
  }
  const look = file.header.materials[node.parts[0].material];
  assert.deepEqual([look.unlit, look.alpha, look.doubleSided], [true, 'blend', true]);
  // (the picture as three samples it: v = 0 its first row, which a PNG keeps last)
  const picture = decodePNG(file.image(look.baseTex)), map = props.material.map, n = map.image.width;
  assert.deepEqual([picture.width, picture.height, picture.channels], [n, n, 4]);
  for (let y = 0; y < n; y++) {
    assert.deepEqual(picture.pixels.subarray(y * n * 4, (y + 1) * n * 4), map.image.data.subarray((n - 1 - y) * n * 4, (n - y) * n * 4), `row ${y}`);
  }
});

test('the bundle flies the air taxis in a bare JavaScript context exactly as the core module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  for (let t = 0; t < 1200; t++) {
    bridge.tick(3, t < 300 ? 0.5 : 0, 0, 0, 0, 0);
    module.step({ throttle: t < 300 ? 0.5 : 0, steer: 0 });
    if (t % 10 === 0) assert.deepEqual(Array.from(bridge.airTaxiPoses()), module.airTaxisPacked(), `call ${t}`);
  }
});
