// The Marina trail's riders (the web game's waterfront/marina-trail: motion.mjs rides 26 cyclists
// round the shared path, view.js createTrailLife hands the nearest of them its pooled bikes, bikes.js
// builds the bikes and pedals the riders). The drive core rides them with core/trail-life.mjs, whose
// update mirrors view.js's (drift-guard.spec-node.mjs pins its lines); here the drive's riders are held
// to the game's own createTrailLife, built for Node and run beside it (tools/game-trail-life.mjs):
// every bike drawn, its place in the pool, where it stands, its turn, its pedals and wheels, tick for
// tick, as the cab passes and walkers step onto the path. The scene's bikes, bodies and pedalling
// are the game's own (the bodies skinned and posed as the game's mixer poses them), the drive core
// rides them as the cab nears the Marina, and the bundle the app runs tells them as the module does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore } from '../core/drive-core.mjs';
import { createTrailLife, trailOf, TRAIL_ROW, TRAIL_POOL, TRAIL_KITES, TRAIL_KITE_KINDS, TRAIL_KITE_PART, TRAIL_KITE_POINTS } from '../core/trail-life.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { gameCity, gameTrail, gameTrailLife, gameTrailModule, gameCyclists, gameTrailKites, trailRecord } from '../tools/game-trail-life.mjs';
import { exportTrailLife, SCENE_DIR, TRAIL_LIFE_CORE, TRAIL_KITES as TRAIL_KITES_FILE } from '../tools/export-scene.mjs';
import { pedalLocals, jointPlaces, bikeParts, multiply, apply } from '../tools/cyclist-pose.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { readSkin } from '../tools/fcskin.mjs';
import { DT } from '../../src/sim/contract.ts';
import { makeBikeLane } from '../../waterfront/marina-trail/lane.mjs';
import { routeCurbsOf } from '../../waterfront/world.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);

let city = null;
const theCity = async () => (city ??= await gameCity());
/** The northbound Embarcadero's bike lane as main.js gives the trail life it (`makeBikeLane(routeCurbs.segments)`, on the game's own city). */
const theLane = async () => { const { route, roads, world } = await theCity(); return makeBikeLane(routeCurbsOf(route, roads, world).segments); };

/**
 * The core's riders and bikes beside the game's own createTrailLife (game-trail-life.mjs
 * gameTrailLife) on `trail` from `points`, the paving's heights the game's makeSections over a
 * tilted ground and a kerb (read back into the record's rows), for `ticks` ticks with the cab where
 * `carAt(tick)` puts it and walkers where `walkerAt(tick, i)` does: every bike drawn the game's, in
 * its place in the pool, where it stands, its turn, its pedals and wheels. Returns what was seen.
 */
async function rideBeside({ trail, points, width }, ticks, carAt, walkerAt, { lane = null } = {}) {
  const ground = (x, z) => 4 + 0.002 * x - 0.0015 * z;
  // (the bike lane's sidewalk: a kerb's stone top everywhere, so a rider making way rides up onto it)
  const laneTop = (x, z) => ground(x, z) + 0.15;
  const curbTop = (x, z) => (Math.abs(x + 3700) < 30 ? ground(x, z) + 0.15 : null);
  const harborGrade = { drawnGround: () => -Infinity };
  const { gameMakeSections } = await gameTrailModule();
  const sections = gameMakeSections(trail, ground, curbTop, harborGrade);
  const half = width / 2;
  const rows = Array.from({ length: sections.count + 1 }, (_, i) => [sections.height(i * sections.step, -half), sections.height(i * sections.step, half)]);
  const core = lane ? createTrailLife(trailRecord({ trail, points, width }, rows), { ground, lane, laneTop }) : createTrailLife(trailRecord({ trail, points, width }, rows));
  const game = await gameTrailLife({ trail, ground, curbTop, harborGrade, lane, laneTop });
  assert.equal(core.trail.length, trail.length, 'the core\'s path is the game\'s to the bit');
  const walkers = [0, 1, 2].map((i) => ({ id: 900 + i, x: 0, z: 0, speed: 1.2, heading: 0, onFare: false }));
  let drawnMost = 0, slowed = 0, handedOn = 0, laneDrawn = 0, laneSlowed = 0, madeWay = 0;
  const riderOf = new Map();
  for (let tick = 0; tick < ticks; tick++) {
    const car = carAt(tick);
    walkers.forEach((w, i) => Object.assign(w, walkerAt(tick, i)));
    const eye = { x: car.x, z: car.z };
    core.step(DT, car, eye, walkers);
    await game.update(DT, car, eye, walkers);
    const bikes = game.bikes(), shown = bikes.map((b, place) => ({ ...b, place })).filter((b) => b.visible);
    const packed = core.packed();
    assert.equal(packed.length / TRAIL_ROW, shown.length, `tick ${tick}: as many bikes drawn`);
    const rowsOf = new Map();
    for (let i = 0; i < packed.length; i += TRAIL_ROW) rowsOf.set(packed[i], packed.slice(i, i + TRAIL_ROW));
    for (const b of shown) {
      const row = rowsOf.get(b.place);
      assert.ok(row, `tick ${tick}: the game's bike ${b.place} is the core's too`);
      const [, rider, x, y, z, heading, phase, roll] = row;
      assert.deepEqual([x, z, -heading], [b.position[0], b.position[2], b.rotationY], `tick ${tick} bike ${b.place}`);
      assert.ok(Math.abs(y - b.position[1]) < 1e-9, `tick ${tick} bike ${b.place}: at the paving's height`);
      // (the machine, which tips over with a thrown rider, holds the frame, the wheels and the cranks)
      const [frame, front, back, cranks] = b.group.children[0].children;
      assert.ok(frame.isMesh);
      assert.deepEqual([phase, roll, roll], [cranks.rotation.x, front.rotation.x, back.rotation.x], `tick ${tick} bike ${b.place}: pedals and wheels`);
      if (riderOf.has(b.place) && riderOf.get(b.place) !== rider) handedOn++;
      riderOf.set(b.place, rider);
      // (lane.mjs: the bike lane's riders are numbered from 100)
      if (rider >= 100) laneDrawn++;
    }
    drawnMost = Math.max(drawnMost, shown.length);
    if (core.riders.some((r) => r.speed < r.cruise - 0.5)) slowed++;
    if (core.laneRiders.some((r) => r.speed < r.cruise - 0.5)) laneSlowed++;
    if (core.laneRiders.some((r) => r.up > 0.9)) madeWay++;
  }
  assert.equal(game.info().cyclists, core.riders.length);
  assert.equal(game.info().laneCyclists, core.laneRiders.length);
  return { drawnMost, slowed, handedOn, laneDrawn, laneSlowed, madeWay };
}

test('the drive\'s trail riders ride round the path and onto their bikes as the game\'s own, tick for tick', { timeout: 600_000 }, async () => {
  const made = await gameTrail(await theCity());
  const { trail } = made;
  // (the cab drives the path's side, then onto the path, walkers stepping along it ahead of riders)
  const whole = await rideBeside(made, 60 * 40, (tick) => {
    const at = trail.at(300 + tick * DT * 11, tick < 60 * 20 ? 6 : 0.3);
    return { x: at.x, z: at.z, heading: at.heading, speed: 11 };
  }, (tick, i) => {
    const s = 300 + tick * DT * 11, p = trail.at(s + 40 + i * 25 - tick * DT * 0.5, -0.5 + i * 0.6);
    return { x: p.x, z: p.z, heading: p.heading };
  });
  assert.ok(whole.drawnMost >= 2, `bikes drawn by the cab (${whole.drawnMost} at most)`);
  assert.ok(whole.slowed > 60, `riders slowed for the cab and the walkers (${whole.slowed} ticks)`);
  // (and on 240 m of the same path, all 26 riders near the cab: more of them near than the pool
  // has bikes, the nearest eight on them and bikes handed on as they lap)
  const points = made.points.slice(40, 40 + Math.ceil(240 / Math.hypot(made.points[41][0] - made.points[40][0], made.points[41][1] - made.points[40][1])));
  const short = { trail: trailOf(points), points, width: made.width };
  assert.ok(short.trail.length > 150 && short.trail.length < 400, `${short.trail.length} m of path`);
  const crowded = await rideBeside(short, 60 * 30, (tick) => {
    const at = short.trail.at(short.trail.length / 2 + 20 * Math.sin(tick * DT * 0.3), 3);
    return { x: at.x, z: at.z, heading: at.heading, speed: 6 * Math.cos(tick * DT * 0.3) };
  }, (tick, i) => {
    const p = short.trail.at((30 + i * 70 + tick * DT * 1.2) % short.trail.length, 0.4 - i * 0.4);
    return { x: p.x, z: p.z, heading: p.heading };
  });
  assert.equal(crowded.drawnMost, TRAIL_POOL, 'the pool full');
  assert.ok(crowded.handedOn > 10, `bikes handed on to nearer riders (${crowded.handedOn} times)`);
});

test('the bike lane\'s riders ride the northbound Embarcadero and make way for the cab as the game\'s own, tick for tick', { timeout: 600_000 }, async () => {
  const made = await gameTrail(await theCity());
  const lane = await theLane();
  assert.ok(lane && lane.length > 1000, `the green lane's line (${lane?.length} m)`);
  // (the cab drives the traffic lane beside the bike lane, then into it and on up it, then back out; walkers on the lane ahead)
  const ride = await rideBeside(made, 60 * 60, (tick) => {
    const s = 80 + tick * DT * 9, into = tick < 60 * 15 ? -3.2 : tick < 60 * 40 ? 0 : -3.2;
    const at = lane.at(s, into);
    return { x: at.x, z: at.z, heading: at.heading, speed: 9, lateral: 0 };
  }, (tick, i) => {
    const p = lane.at(200 + i * 90 + tick * DT * 1.1, -0.3 + i * 0.3);
    return { x: p.x, z: p.z, heading: p.heading };
  }, { lane });
  assert.ok(ride.laneDrawn > 100, `the lane's riders on the pool's bikes (${ride.laneDrawn} bike-ticks)`);
  assert.ok(ride.laneSlowed > 60, `lane riders slowed for the cab, the walkers and one another (${ride.laneSlowed} ticks)`);
  assert.ok(ride.madeWay > 30, `lane riders rode up onto the sidewalk as the cab came into the lane (${ride.madeWay} ticks)`);
});

test('the trail\'s kite fliers stand where view.js createKites stands them, and their kites swing and show as its own, tick for tick', { timeout: 600_000 }, async () => {
  const ground = (x, z) => 4 + 0.002 * x - 0.0015 * z;
  const { kites: game, drawn } = await gameTrailKites(ground);
  const made = await gameTrail(await theCity());
  const rows = Array.from({ length: Math.ceil(made.trail.length / 2.5) + 1 }, () => [0, 0]);
  const core = createTrailLife(trailRecord(made, rows), { ground });
  assert.deepEqual(core.fliers, game.map((k) => k.person), 'the fliers are the game\'s, on its ground');
  assert.deepEqual(createTrailLife(trailRecord(made, rows)).fliers, [], 'none without the ground');
  assert.equal(TRAIL_KITES.spots.length, 2);
  // (the eye sweeps from east of the first flier to west of the second and back, through and past
  // the 160 m within which the view draws each kite; the view's clock and the core's both add the tick)
  let clock = 0, worst = 0;
  const shown = [0, 0], hidden = [0, 0], line = TRAIL_KITE_KINDS.indexOf('line');
  for (let tick = 0; tick < 60 * 60; tick++) {
    const eye = { x: -3700 - 650 * Math.sin(Math.PI * tick / (60 * 60)), z: -1225 + 40 * Math.cos(tick * DT) };
    core.step(DT, { ...eye, heading: 0, speed: 0 }, eye, []);
    clock += DT;
    for (const k of game) k.update(clock, eye);
    const frame = core.kitesFrame(), packed = core.kitesPacked();
    let at = 0;
    drawn.forEach(({ kite, line: drawnLine }, i) => {
      assert.equal(frame[i].visible, kite.visible, `tick ${tick} kite ${i}: shown as the game's`);
      assert.equal(drawnLine.visible, kite.visible);
      if (!kite.visible) { hidden[i]++; return; }
      shown[i]++;
      assert.deepEqual(frame[i].kite, kite.position.toArray(), `tick ${tick} kite ${i}: where the game's is`);
      kite.updateMatrixWorld(true);
      const m = kite.matrixWorld.elements, piece = packed.slice(at, at + TRAIL_KITE_PART);
      at += TRAIL_KITE_PART;
      assert.equal(piece[0], TRAIL_KITE_KINDS.indexOf(`kite-${i}`));
      for (const [k, e] of [[2, 0], [3, 1], [4, 2], [5, 4], [6, 5], [7, 6], [8, 8], [9, 9], [10, 10]]) worst = Math.max(worst, Math.abs(piece[k] - m[e]));
      assert.deepEqual(Array.from(piece.slice(11, 14)), kite.position.toArray());
      // (the line's three points as the game's attribute holds them, and a piece from each to the next)
      const pos = drawnLine.geometry.getAttribute('position');
      assert.equal(pos.count, TRAIL_KITE_POINTS);
      frame[i].line.forEach((p, j) => assert.deepEqual(p.map(Math.fround), [pos.getX(j), pos.getY(j), pos.getZ(j)], `tick ${tick} kite ${i} line point ${j}`));
      for (let j = 0; j + 1 < TRAIL_KITE_POINTS; j++) {
        const cord = packed.slice(at, at + TRAIL_KITE_PART), a = frame[i].line[j], b = frame[i].line[j + 1];
        at += TRAIL_KITE_PART;
        assert.equal(cord[0], line);
        assert.deepEqual(Array.from(cord.slice(5, 8)), [b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        assert.deepEqual(Array.from(cord.slice(11, 14)), a);
      }
    });
    assert.equal(at, packed.length, `tick ${tick}: nothing else packed`);
  }
  assert.ok(worst < 1e-12, `each kite turned within ${worst} of the game's`);
  assert.ok(shown.every((n) => n > 300) && hidden.every((n) => n > 300), `each kite shown and hidden in turn (${shown} / ${hidden} ticks)`);
});

test('the scene\'s bikes, bodies and pedalling are the game\'s own, and the scene holds them fresh', { timeout: 600_000 }, async () => {
  const { files, view } = await exportTrailLife(slice);
  const dir = SCENE_DIR('embarcadero');
  for (const [name, bytes] of files) {
    const file = new URL(name, dir);
    assert.ok(existsSync(file), `${name} is in the scene: run node visionos/tools/export-scene.mjs`);
    assert.ok(readFileSync(file).equals(bytes), `${name} is stale: run node visionos/tools/export-scene.mjs`);
  }
  const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
  assert.deepEqual(scene.trailLife, JSON.parse(JSON.stringify(view)), 'scene.json\'s trailLife is the export\'s');
  const { prototypes, bikes } = await gameCyclists(6);
  // (each part is the game's geometry: its triangles' corners in the game's order, welded over the palette)
  const mesh = readFCMesh(files.get(view.bikes));
  const sameCorners = (name, geometry) => {
    const node = mesh.header.nodes.find((n) => n.name === name);
    assert.ok(node, name);
    const part = mesh.part(node.parts[0]);
    const p = geometry.attributes.position, idx = geometry.index ? geometry.index.array : Array.from({ length: p.count }, (_, i) => i);
    assert.equal(part.indices.length, idx.length, `${name}: the game's triangles`);
    let worst = 0;
    for (let c = 0; c < idx.length; c++)
      for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(part.positions[part.indices[c] * 3 + k] - p.getComponent(idx[c], k)));
    assert.ok(worst < 2e-6, `${name}: corners within ${worst} m of the game's`);
  };
  // (today's bikes.js: the machine its own group, which tips over with a thrown rider: frame, two wheels,
  // cranks and two pedals; then the contact shadow, the body and the helmet)
  const machine = (n) => bikes[n].group.children[0].children;
  for (let n = 0; n < 3; n++) sameCorners(`frame-${n}`, machine(n)[0].geometry);
  sameCorners('wheel', machine(0)[1].geometry);
  sameCorners('cranks', machine(0)[3].geometry);
  sameCorners('pedal', machine(0)[4].geometry);
  for (let n = 0; n < 2; n++) sameCorners(`helmet-${n}`, bikes[n].group.children[3].geometry);
  // (the kite fliers' kites: each wing the game's triangles in its colours and finish, the line's)
  const kites = readFCMesh(files.get(TRAIL_KITES_FILE)), { drawn } = await gameTrailKites(() => 0);
  assert.equal(view.kites.file, TRAIL_KITES_FILE);
  assert.deepEqual(view.kites.pieces.kinds, TRAIL_KITE_KINDS);
  drawn.forEach(({ kite }, i) => {
    const wing = kite.children[0].geometry, p = wing.getAttribute('position'), c = wing.getAttribute('color');
    const part = kites.part(kites.header.nodes.find((n) => n.name === `trail-kite-piece:kite-${i}`).parts[0]);
    assert.equal(part.indices.length, p.count, `kite ${i}: the game's triangles`);
    for (let v = 0; v < p.count; v++)
      for (let k = 0; k < 3; k++) {
        assert.ok(Math.abs(part.positions[part.indices[v] * 3 + k] - p.getComponent(v, k)) < 1e-6, `kite ${i} corner ${v}`);
        assert.ok(Math.abs(part.colors[part.indices[v] * 3 + k] - c.getComponent(v, k)) < 1e-6, `kite ${i} corner ${v}'s colour`);
      }
  });
  const [cloth, string] = kites.header.materials;
  assert.deepEqual([cloth.name, cloth.roughness, cloth.metallic, cloth.doubleSided], ['trail-kite-cloth', 0.8, 0, true]);
  assert.deepEqual([string.name, string.unlit, string.alpha, string.base[3]], ['trail-kite-line', true, 'blend', 0.7]);
  const [finish, shadow] = mesh.header.materials;
  assert.deepEqual([finish.name, finish.roughness, finish.metallic, finish.filter], ['bike', 0.67, 0.13, 'nearest']);
  assert.deepEqual([shadow.name, shadow.unlit, shadow.alpha, shadow.depthWrite], ['bike-shadow', true, 'blend', false]);
  // (the shadow: the game's plane 12 mm over the paving, darkest under the tyres)
  const plane = mesh.part(mesh.header.nodes.find((n) => n.name === 'shadow').parts[0]);
  for (let v = 0; v < 4; v++) assert.ok(Math.abs(plane.positions[v * 3 + 1] - 0.012) < 1e-6);
  assert.deepEqual([Math.max(...[0, 3].map((v) => Math.abs(plane.positions[v * 3]))), Math.max(...[0, 3].map((v) => Math.abs(plane.positions[v * 3 + 2])))].map((v) => Math.round(v * 1e5) / 1e5), [0.31, 0.84]);
  // (each body skinned and posed by the pedalling keys is the game's at its pedals' phase)
  const pedal = JSON.parse(files.get(view.pedal));
  for (const [n, body] of view.bodies.entries()) {
    const skin = readSkin(files.get(body.skin));
    const bike = bikes[n], meshes = [];
    bike.group.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
    assert.equal(skin.parts.length, meshes.length);
    let worst = 0, helmetWorst = 0;
    for (let k = 0; k < 24; k++) {
      const phase = k * 1.37 - 9, roll = k * 0.61;
      bike.pose(phase, roll);
      bike.group.updateMatrixWorld(true);
      const places = jointPlaces(skin.header.joints, pedalLocals(pedal.bodies[n], skin.header.joints, phase));
      const skinning = places.map((p, j) => multiply(p, skin.header.joints[j].inverseBind));
      meshes.forEach((m, i) => {
        const part = skin.parts[i];
        for (let v = 0; v < part.vertexCount; v += 7) {
          const want = m.getVertexPosition(v, m.position.clone()).applyMatrix4(m.matrixWorld).toArray();
          const at = [0, 0, 0], p = [part.positions[v * 3], part.positions[v * 3 + 1], part.positions[v * 3 + 2]];
          for (let q = 0; q < 4; q++) {
            const w = part.weights[v * 4 + q];
            if (!w) continue;
            apply(skinning[part.joints[v * 4 + q]], p).forEach((c, a) => { at[a] += w * c; });
          }
          worst = Math.max(worst, ...at.map((c, a) => Math.abs(c - want[a])));
        }
      });
      const parts = bikeParts(view.parts, phase, roll, places[pedal.bodies[n].head.joint], pedal.bodies[n].head.point);
      // (today's bikes.js: the helmet the group's fourth child, the pedals the machine's fifth and sixth, the machine upright)
      helmetWorst = Math.max(helmetWorst, ...bike.group.children[3].position.toArray().map((c, a) => Math.abs(c - parts.helmet[a])));
      assert.ok(bike.group.children[0].position.lengthSq() === 0 && bike.group.children[0].rotation.z === 0, 'the machine stands upright');
      bike.group.children[0].children.slice(4, 6).forEach((p, i) => p.position.toArray().forEach((c, a) => assert.ok(Math.abs(c - parts.pedals[i][a]) < 1e-12)));
    }
    assert.ok(worst < 2e-6, `${body.file}: skinned within ${worst} m of the game's`);
    assert.ok(helmetWorst < 1e-6, `${body.file}: the helmet within ${helmetWorst} m`);
    assert.equal(prototypes[n].clip.name, 'Pedal');
  }
});

test('the drive core rides the trail\'s riders from the scene\'s record, and the bundle tells them as the module does', { timeout: 900_000 }, async () => {
  const record = readFileSync(new URL(TRAIL_LIFE_CORE, SCENE_DIR('embarcadero')), 'utf8');
  const module = createDriveCore(sliceText);
  assert.equal(module.trailPacked().length, 0, 'none without the record');
  assert.equal(module.trailRiders(record), 26);
  assert.equal(module.trailRiders(record), 26, 'a second record is not taken');
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  assert.equal(bridge.trailLife(record), 26);
  assert.equal(createBridge(sliceText).trailLife(''), 0);
  const trail = trailOf(JSON.parse(record).points);
  // (the drive's bike lane is the game's: on the slice's route kerbs, as main.js's on its own)
  const lane = await theLane(), info = module.trailInfo();
  assert.equal(info.laneCyclists, Math.floor(lane.length / 62), 'lane.mjs: a rider for every 62 m of lane');
  assert.ok(Math.abs(info.laneMetres - lane.length) < 1e-6, `the core's lane is the game's (${info.laneMetres} m against ${lane.length} m)`);
  let last, compared = 0, drawn = 0, onLane = 0;
  for (let t = 0; t < 60 * 600; t++) {
    bridge.tick(MODES.assist, 13, 0, 0, 0, 0);
    last = module.stepAssist({ cruise: 13 });
    if (t % 30) continue;
    const packed = Array.from(module.trailPacked());
    assert.deepEqual(Array.from(bridge.trailBikes()), packed, `tick ${t}`);
    assert.deepEqual(Array.from(bridge.trailKites()), Array.from(module.trailKitesPacked()), `tick ${t}: the kites`);
    compared++;
    for (let i = 0; i < packed.length; i += TRAIL_ROW) {
      // (each bike on the path, within its lane and turn of the centreline; a bike lane rider within the lane's
      // line and the 2.5 m it moves aside to let the cab by)
      const [x, z] = [packed[i + 2], packed[i + 4]], laneRider = packed[i + 1] >= 100;
      let best = Infinity;
      if (laneRider) for (let s = 0; s <= lane.length; s += 0.5) { const p = lane.at(s); best = Math.min(best, Math.hypot(p.x - x, p.z - z)); }
      else for (let s = 0; s <= trail.length; s += 0.5) { const p = trail.at(s); best = Math.min(best, Math.hypot(p.x - x, p.z - z)); }
      // (motion.mjs: each lane 0.84 m off the middle; the nearest point looked at within 0.25 m along)
      assert.ok(best < (laneRider ? 2.8 : 1), `tick ${t}: a bike ${best} m off its ${laneRider ? 'lane' : 'path'}`);
      if (laneRider) onLane++;
      // (view.js: near within 155 m before the rider's step of a tick moves it on)
      assert.ok(Math.hypot(x - module.car.x, z - module.car.z) < 156, 'within the view\'s reach of the cab');
      drawn++;
    }
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(compared > 20);
  assert.ok(drawn > 20, `${drawn} bikes seen by the line`);
  assert.ok(onLane > 5, `${onLane} of them the bike lane's riders, up the Embarcadero`);
});
