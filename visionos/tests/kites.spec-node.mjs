// Marina Green's kites (the web game's waterfront/marina-boulevard/index.js createKites, flown by
// the boulevard's update within 1,700 m of the Green). The drive core steps them with
// core/kites.mjs, whose update mirrors createKites' and the boulevard's (drift-guard.spec-node.mjs
// pins their lines); here the drive's kites are held to the game's own createKites, built for Node
// and run beside it (tools/game-kites.mjs): each kite's place and turn, each line's points, each
// tail's corners and colours, over minutes of the page's clock; the drive core flies them as the cab
// nears the Green, the bundle the app runs tells them as the module does, and the scene's shapes and
// the Swift kit's reference (export-reference.mjs exportKitesReference) are the game's and fresh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Color } from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { createKites, kiteTails, kiteTints, KITE_KINDS, KITE_PART, KITE_SEGMENTS, KITE_TAIL_NODES, KITES_VIEW, STAKES_ORIGIN, TAIL_NORMAL } from '../core/kites.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { gameKites } from '../tools/game-kites.mjs';
import { exportKites, KITE_LINE_RADIUS } from '../tools/export-scene.mjs';
import { exportKitesReference, KITES_REFERENCE_FILE } from '../tools/export-reference.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { KITES } from '../../waterfront/marina-boulevard/kites.mjs';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

/** The drive's last update is the game's: kites, lines and tails (the game's buffers are float32). Returns the worst difference. */
function sameFrame(game, core) {
  const g = game.frame(), c = core.frame();
  let worst = 0;
  const near = (a, b) => { worst = Math.max(worst, Math.abs(a - b)); };
  assert.equal(c.kites.length, g.kites.length);
  c.kites.forEach((k, i) => {
    for (let a = 0; a < 3; a++) near(k.position[a], g.kites[i].position[a]);
    for (const a of [0, 1, 2, 4, 5, 6, 8, 9, 10]) near(k.basis[a], g.kites[i].matrix[a]);
  });
  c.lines.forEach((points, i) => {
    for (let j = 0; j < KITE_SEGMENTS; j++) for (let a = 0; a < 3; a++) {
      near(points[j][a], g.lines[(i * KITE_SEGMENTS + j) * 6 + a]);
      near(points[j + 1][a], g.lines[(i * KITE_SEGMENTS + j) * 6 + 3 + a]);
    }
  });
  // (each tail node: the game's strip holds it up and down the tail's half width)
  c.tails.forEach((r, t) => {
    for (let j = 0; j < KITE_TAIL_NODES; j++) {
      const o = (t * KITE_TAIL_NODES + j) * 6;
      near(r.nodes[j * 3], g.tails[o]); near(r.nodes[j * 3 + 1] + r.width, g.tails[o + 1]); near(r.nodes[j * 3 + 2], g.tails[o + 2]);
      near(r.nodes[j * 3], g.tails[o + 3]); near(r.nodes[j * 3 + 1] - r.width, g.tails[o + 4]); near(r.nodes[j * 3 + 2], g.tails[o + 5]);
    }
  });
  // (float32 at 4 km from the clock tower: good to half a millimetre)
  assert.ok(worst < 1e-3, `the drive's kites are the game's to ${worst}`);
  return worst;
}

test('the drive\'s kites are the game\'s own createKites, kite, line and tail, over ten minutes of the page\'s clock', { timeout: 600_000 }, async () => {
  const drive = createDriveCore(sliceText);
  const ground = (x, z) => roadGround(drive.world, x, z);
  const game = await gameKites(ground), core = createKites({ ground });
  assert.equal(game.meshes.length, KITES.length, 'a mesh a kite');
  // (the game's tails: a delta's two, another kite's one if it has a tail; each node's colour as the drive tints its pieces)
  const tails = kiteTails(), colours = game.frame().tailColours, tints = kiteTints();
  assert.equal(colours.length, tails.length * KITE_TAIL_NODES * 2 * 3, 'the drive lays the game\'s tails');
  tails.forEach((tail, t) => tail.colours.forEach((hex, j) => {
    const o = (t * KITE_TAIL_NODES + j) * 6, c = new Color(hex);
    for (const [a, v] of [c.r, c.g, c.b].entries()) {
      assert.ok(Math.abs(colours[o + a] - v) < 1e-6 && Math.abs(colours[o + 3 + a] - v) < 1e-6, `tail ${t} node ${j}'s colour`);
      assert.ok(Math.abs(tints.linear[tints.hex.indexOf(hex)][a] - v) < 1e-9);
    }
  }));
  // (the boulevard's update: at most every 1/40 s of the page's clock, here a frame each 1/60 s)
  let gameLast = -1, compared = 0, worst = 0;
  const viewer = { x: -3600, z: -1100 };
  for (let tick = 1; tick <= 60 * 600; tick++) {
    const t = tick * DT;
    core.step(t, viewer);
    if (t - gameLast >= KITES_VIEW.every) { gameLast = t; game.update(t); }
    if (tick % 97 === 0) { worst = Math.max(worst, sameFrame(game, core)); compared++; }
  }
  assert.ok(compared > 300, `${compared} frames compared, worst ${worst}`);
  if (process.env.KITES_WORST) console.log(`kites: ${compared} frames compared, worst ${worst}`);
  // (the pieces: the kites, the tails' pieces, eight cords a kite, the stakes)
  const packed = core.packed(), n = packed.length / KITE_PART;
  const kinds = Array.from({ length: n }, (_, i) => KITE_KINDS[packed[i * KITE_PART]]);
  const splits = tails.reduce((k, t) => k + t.colours.slice(1).filter((c, j) => c !== t.colours[j]).length, 0);
  assert.deepEqual(kinds.slice(0, KITES.length), KITES.map((_, i) => `kite-${i}`));
  assert.equal(kinds.filter((k) => k === 'tail').length, tails.length * (KITE_TAIL_NODES - 1) + splits);
  assert.equal(kinds.filter((k) => k === 'line').length, KITES.length * KITE_SEGMENTS);
  assert.deepEqual(kinds.slice(-1), ['stakes']);
  assert.deepEqual(Array.from(packed.subarray(packed.length - KITE_PART + 11)), [...STAKES_ORIGIN]);
  // (a tail piece faces as the game's tail normals do; a cord runs from its point to the next)
  const g = game.frame();
  for (let i = 0; i < n; i++) {
    const p = packed.subarray(i * KITE_PART, (i + 1) * KITE_PART);
    if (kinds[i] === 'tail') assert.deepEqual(Array.from(p.subarray(8, 11)), [...TAIL_NORMAL]);
    if (kinds[i] === 'line') {
      const s = i - (n - 1 - KITES.length * KITE_SEGMENTS);
      for (let a = 0; a < 3; a++) {
        assert.ok(Math.abs(p[11 + a] - g.lines[s * 6 + a]) < 1e-3 && Math.abs(p[11 + a] + p[5 + a] - g.lines[s * 6 + 3 + a]) < 1e-3, `cord ${s}`);
      }
    }
  }
  // (out of the Green's reach, or on low quality, none fly)
  core.step(60 * 601 * DT, { x: 0, z: 0 });
  assert.equal(core.flying, false);
  assert.equal(core.packed().length, 0);
  const low = createKites({ ground, low: true });
  low.step(1, viewer);
  assert.equal(low.packed().length, 0);
});

test('the drive core flies the kites as the cab nears the Green: none at the Ferry Building, the game\'s own by the finish', { timeout: 600_000 }, () => {
  const core = createDriveCore(sliceText);
  const ground = (x, z) => roadGround(core.world, x, z);
  const info = core.kitesInfo();
  assert.deepEqual([info.kinds, info.part, info.kites, info.segments], [KITE_KINDS, KITE_PART, KITES.length, KITE_SEGMENTS]);
  assert.deepEqual(info.tints.tail, kiteTints().linear);
  assert.equal(core.kitesPacked().length, 0, 'none flying at the start');
  // (the drive's clock: one a call, the car before its tick, as main.js's frame hands the boulevard its camera)
  const mirror = createKites({ ground });
  let last, calls = 0, flew = -1, compared = 0;
  for (let i = 0; i < 60 * 600; i++) {
    const before = { x: core.car.x, z: core.car.z };
    last = core.stepAssist({ cruise: 13 });
    mirror.step(++calls * DT, before);
    if (core.kitesPacked().length && flew < 0) flew = calls;
    if (calls % 30 === 0) { assert.deepEqual(Array.from(core.kitesPacked()), Array.from(mirror.packed()), `call ${calls}`); compared++; }
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(flew > 0, 'the kites flew before the line');
  assert.ok(Math.hypot(core.car.x - KITES_VIEW.centre[0], core.car.z - KITES_VIEW.centre[1]) < KITES_VIEW.reachM);
  assert.ok(compared > 50);
  assert.ok(core.kitesPacked().length > 200 * KITE_PART, 'the kites, their tails and lines by the finish');
});

test('the bundle the app runs, in a bare JavaScript context, tells the kites as the core module does', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  assert.equal(bridge.kitesInfo(), JSON.stringify(module.kitesInfo()));
  assert.equal(createBridge(sliceText).kitesInfo(), JSON.stringify(module.kitesInfo()));
  let last, compared = 0;
  for (let t = 0; t < 60 * 600; t++) {
    bridge.tick(MODES.assist, 13, 0, 0, 0, 0);
    last = module.stepAssist({ cruise: 13 });
    if (t % 30) continue;
    const poses = Array.from(bridge.kitePoses());
    assert.deepEqual(poses, Array.from(module.kitesPacked()), `tick ${t}`);
    if (poses.length) compared++;
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(compared > 20, `${compared} frames of kites compared`);
});

test('the kites\' shapes are the game\'s own in its finishes, and the Swift kit\'s reference is fresh', { timeout: 600_000 }, async () => {
  const slice = JSON.parse(sliceText);
  const { file, view } = await exportKites(slice);
  const mesh = readFCMesh(file);
  assert.equal(view.file, 'kites.fcm');
  assert.deepEqual(view.pieces.kinds, KITE_KINDS);
  assert.equal(view.pieces.part, KITE_PART);
  assert.equal(view.pieces.firstMaterial, 0);
  // (the cloth: both sides, roughness .78, no metal, a third of its colour glowing in clear weather; the stakes' finish; the lines' colour and opacity)
  const [cloth, stakes, line] = mesh.header.materials;
  assert.deepEqual([cloth.name, cloth.roughness, cloth.metallic, cloth.doubleSided], ['kite-cloth', 0.78, 0, true]);
  assert.deepEqual(cloth.emissive, [0.3, 0.3, 0.3]);
  assert.deepEqual([stakes.name, stakes.roughness, stakes.metallic], ['kite-stakes', 0.8, 0]);
  assert.deepEqual([line.name, line.unlit, line.alpha, line.base[3]], ['kite-line', true, 'blend', 0.72]);
  const c = new Color('#efece2');
  [c.r, c.g, c.b].forEach((v, i) => assert.ok(Math.abs(line.base[i] - v) < 1e-6));
  // (each kite's shape is its mesh's geometry, welded; the tail a unit quad; the line a cord along y)
  const drive = createDriveCore(sliceText);
  const game = await gameKites((x, z) => roadGround(drive.world, x, z));
  for (const kind of KITE_KINDS) {
    const node = mesh.header.nodes.find((n) => n.name === view.pieces.nodes[kind].node);
    assert.ok(node && node.parts.length === 1, `${kind} is one part`);
    const part = mesh.part(node.parts[0]);
    assert.equal(node.parts[0].material, kind === 'line' ? 2 : kind === 'stakes' ? 1 : 0, kind);
    assert.equal(part.positions.length / 3, view.pieces.nodes[kind].vertices);
    if (kind === 'line') { assert.equal(part.colors, null, 'the cord takes its material\'s colour'); continue; }
    assert.equal(part.colors.length, part.positions.length, `${kind} keeps its vertex colours`);
    if (kind.startsWith('kite-')) {
      const geo = game.meshes[KITE_KINDS.indexOf(kind)].geometry, made = geo.index ? geo.index.count : geo.attributes.position.count;
      assert.equal(part.indices.length, made, `${kind}: the game's triangles`);
    }
  }
  const cord = mesh.part(mesh.header.nodes.find((n) => n.name === 'kite-piece:line').parts[0]);
  const ys = new Set(), radii = [];
  for (let v = 0; v < cord.positions.length / 3; v++) { ys.add(cord.positions[v * 3 + 1]); radii.push(Math.hypot(cord.positions[v * 3], cord.positions[v * 3 + 2])); }
  assert.deepEqual([...ys].sort(), [0, 1]);
  assert.ok(radii.every((r) => Math.abs(r - KITE_LINE_RADIUS) < 1e-6));
  assert.deepEqual(view.pieces.tints.tail, kiteTints().linear.map((t) => t.map((v) => Math.round(v * 1e6) / 1e6)));
  const fresh = await exportKitesReference();
  assert.equal(readFileSync(KITES_REFERENCE_FILE, 'utf8'), JSON.stringify(fresh) + '\n', 'stale: run node visionos/tools/export-reference.mjs');
  assert.ok(fresh.kites.length >= 4 * KITES.length && fresh.tails.length > 100 && fresh.lines.length === 2 * KITES.length * KITE_SEGMENTS && fresh.stakes.length === 4);
});
