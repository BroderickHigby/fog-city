// The race's own effects as the web game makes them (waterfront/race/fx.js): the tyre smoke, the
// drift's rubber, the sparks off a hit and the boost's flames. The drive core steps the game's own
// tyre-smoke.mjs and skid-marks.mjs with fx.js's glue mirrored (core/race-fx.mjs); here an untouched
// copy of the game's createRaceFx is handed the same input each tick, and what its views draw is held,
// to the bit, to what the core reports: the marks it lays, the smoke the game's own smoke view writes
// from the core's particles, each spark's streak and the flames.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { RACE_PHASES } from '../core/race-session.mjs';
import { FX_HEAD, SMOKE_ROW, SKID_ROW, SPARK_ROW, FLAME_ROW } from '../core/race-fx.mjs';
import { createRaceFx } from '../../waterfront/race/fx.js';
import { look } from '../../waterfront/race/tyre-smoke.mjs';
import { createSmokeView } from '../../waterfront/race/tyre-smoke-view.js';
import { createSkidMarksView } from '../../waterfront/drift-visuals/skid-marks-view.js';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { RACE_FX_SCRIPT, RACE_FX_EYE, unpackRaceFx } from '../tools/export-reference.mjs';

const slice = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

/** The script as one step a tick: [method, input]. */
const steps = RACE_FX_SCRIPT.flatMap(([seconds, method, input]) => Array.from({ length: Math.round(seconds * 60) }, () => [method, input]));

/** A scene that only keeps what is added (the game's views add their meshes to it; nothing is drawn). */
const stage = () => { const added = []; return { added, scene: { add: (...o) => added.push(...o), isScene: false } }; };

/** The drawn part of a smoke mesh: its quads' numbers, as the game's view wrote them. */
function drawnSmoke(mesh) {
  const quads = mesh.geometry.drawRange.count / 6, a = mesh.geometry.attributes;
  return { quads, position: a.position.array.slice(0, quads * 12), normal: a.normal.array.slice(0, quads * 12), uv: a.uv.array.slice(0, quads * 8), color: a.color.array.slice(0, quads * 16) };
}
function sameArrays(a, b, label) {
  assert.equal(a.length, b.length, `${label}: length`);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !(Number.isNaN(a[i]) && Number.isNaN(b[i]))) assert.fail(`${label}[${i}]: ${a[i]}, the game's ${b[i]}`);
}

test('the race\'s smoke, rubber, sparks and flames are the game\'s own fx.js, tick for tick, through a drift, a crash and the race', () => {
  const { scene, added } = stage();
  const camera = new T.PerspectiveCamera(60, 1.6, 0.1, 5000);
  let game = null, handed = 0;
  const raceFxTap = (dt, s, view) => {
    // (the game's camera where the core's view stands, at the eye)
    camera.position.set(view.position.x, (s.car?.y ?? 0) + RACE_FX_EYE, view.position.z);
    camera.updateMatrixWorld();
    game.update(dt, s);
    handed++;
  };
  const core = createDriveCore(slice, { raceFxTap });
  let f = core.startRace({ rivals: 3, seed: 5 });
  game = createRaceFx(scene, camera, core.ground, { surface: (x, z) => core.surface.kind(x, z) });
  // (the same views again, fed what the core reports: the marks it read out, the smoke its particles make)
  const mine = stage();
  const skids = createSkidMarksView(mine.scene), smoke = createSmokeView(mine.scene, camera);
  const sparkMesh = added.find((o) => o.name === 'race:sparks');
  const m = new T.Matrix4(), p = new T.Vector3(), sc = new T.Vector3(), dir = new T.Vector3(), face = new T.Vector3(), wide = new T.Vector3(), c = new T.Color();
  const seen = { ticks: 0, marks: 0, own: 0, rest: 0, sparks: 0, sparkTicks: 0, flame: 0, daxFlame: 0, cleared: 0, bursts: 0 };
  let tick = 0;
  while (tick < steps.length) {
    const [method, input] = steps[tick];
    f = core[method](input);
    tick++;
    const packed = core.raceFxPacked(), fx = unpackRaceFx(packed);
    if (fx.cleared) seen.cleared++;
    // The particles: what is packed is each one's place and look() now.
    const list = core.raceFx().sim.list;
    assert.equal(fx.puffs.length, list.length, `tick ${tick}: puffs`);
    fx.puffs.forEach((r, i) => {
      const pt = list[i], L = look(pt);
      assert.deepEqual([r.own, r.kind, r.x, r.y, r.z, r.size, r.width, r.alpha, r.shape, r.flip], [pt.owner === 'player' ? 1 : 0, pt.kind === 'spray' ? 1 : 0, pt.x, pt.floor + L.mid, pt.z, L.size, L.width, L.alpha, pt.shape, pt.flip ? 1 : 0]);
    });
    // The smoke the game drew this tick is the game's view of the core's particles.
    smoke.update(core.raceFx().sim, core.car);
    for (const [name, a, b] of [['own', smoke.own, game.ownSmoke], ['rest', smoke.rest, game.smoke]]) {
      const x = drawnSmoke(a), y = drawnSmoke(b);
      assert.equal(x.quads, y.quads, `tick ${tick}: ${name} quads`);
      for (const k of ['position', 'normal', 'uv', 'color']) sameArrays(x[k], y[k], `tick ${tick}: ${name} ${k}`);
      seen[name] = Math.max(seen[name], y.quads);
    }
    // The rubber: the marks read out, into the same ring, are the game's marks.
    skids.add(fx.marks);
    seen.marks += fx.marks.length;
    if (fx.marks.length) {
      sameArrays(skids.mesh.instanceMatrix.array, game.marks.instanceMatrix.array, `tick ${tick}: marks`);
      sameArrays(skids.mesh.instanceColor.array, game.marks.instanceColor.array, `tick ${tick}: marks' births and strengths`);
    }
    // Each spark's streak (fx.js: along its motion, its face to the camera, thinner and redder as it dies).
    fx.sparks.forEach((k, n) => {
      const sp = Math.hypot(k.vx, k.vy, k.vz), len = Math.min(.55, .05 + sp * .035), life = 1 - k.age / k.life;
      p.set(k.x, k.y, k.z);
      dir.set(k.vx, k.vy, k.vz).normalize();
      face.copy(camera.position).sub(p); wide.crossVectors(dir, face).normalize(); face.crossVectors(wide, dir);
      m.makeBasis(wide, dir, face).scale(sc.set((.008 * life + .006) * k.wide, len, 1)).setPosition(p);
      const got = new T.Matrix4();
      sparkMesh.getMatrixAt(n, got);
      sameArrays(new Float32Array(m.elements), new Float32Array(got.elements), `tick ${tick}: spark ${n}`);
      sparkMesh.getColorAt(n, c);
      sameArrays(Float32Array.of(1, .55 + .4 * life, .2 + .5 * life), Float32Array.of(c.r, c.g, c.b), `tick ${tick}: spark ${n}'s colour`);
    });
    seen.sparks = Math.max(seen.sparks, fx.sparks.length);
    // (the burst's first push: its sparks made as the game's, so the effects' generator runs on as the game's)
    assert.equal(core.raceFx().bursts.length, game.info().sparksLive, `tick ${tick}: the burst's sparks`);
    seen.bursts = Math.max(seen.bursts, game.info().sparksLive);
    if (fx.sparks.length) seen.sparkTicks++;
    // The flames: shown, at the car, turned with it, each part's flicker.
    for (const [name, row] of [['player', fx.flames.player], ['dax', fx.flames.dax]]) {
      const g = game.flames[name];
      assert.equal(Boolean(row), g.visible, `tick ${tick}: ${name}'s flames shown`);
      if (!row) continue;
      seen[name === 'player' ? 'flame' : 'daxFlame']++;
      assert.deepEqual([g.position.x, g.position.y, g.position.z, g.rotation.y], [row.x, row.y, row.z, -row.heading], `tick ${tick}: ${name}'s flames placed`);
      for (const part of g.children) {
        if (part.userData.spill) assert.equal(part.material.opacity, (row.on > 1 ? .6 : .36) * (.8 + .25 * row.flicker));
        else if (!part.isSprite) assert.deepEqual([part.scale.x, part.scale.y, part.scale.z], [row.on > 1 ? 1.45 : 1.1, row.on > 1 ? 1.45 : 1.1, (row.on > 1 ? 1.9 : 1.2) * (.9 + .15 * row.flicker)]);
        else assert.equal(part.scale.x, (row.on > 1 ? 1.8 : 1.05) * (.85 + .3 * row.flicker));
      }
    }
    seen.ticks = tick;
    if (f.racePhase === RACE_PHASES.over) break;
  }
  assert.equal(handed, seen.ticks, 'the effects step once a tick in a race');
  assert.equal(seen.cleared, 1, 'the first reading of a race empties the marks');
  assert.ok(seen.marks > 600 && seen.own > 50 && seen.rest > 50 && seen.sparkTicks > 20 && seen.flame > 600 && seen.daxFlame > 300 && seen.bursts > 0, JSON.stringify(seen));
  process.stdout.write(`race effects: ${JSON.stringify(seen)}\n`);
});

test('the bundle makes the same effects as the module', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = slice;
  const bundled = vm.runInContext('FogCityDriveCore.createDriveCore(sliceText)', context);
  const module = createDriveCore(slice, {});
  bundled.startRace({ rivals: 3, seed: 5 });
  module.startRace({ rivals: 3, seed: 5 });
  const info = module.raceFxInfo();
  assert.deepEqual(JSON.parse(JSON.stringify(bundled.raceFxInfo())), info);
  assert.deepEqual([info.on, info.source, info.head, info.smokeRow, info.skidRow, info.sparkRow, info.flameRow], [true, 'waterfront/race/fx.js', FX_HEAD, SMOKE_ROW, SKID_ROW, SPARK_ROW, FLAME_ROW]);
  let puffs = 0;
  for (let tick = 0; tick < 1800; tick++) {
    const [method, input] = steps[tick];
    bundled[method](input); module[method](input);
    const a = Array.from(bundled.raceFxPacked()), b = Array.from(module.raceFxPacked());
    assert.deepEqual(a, b, `tick ${tick}`);
    puffs = Math.max(puffs, b[0]);
  }
  assert.ok(puffs > 20, `puffs ${puffs}`);
});

test('a free drive has no race effects; a new race starts with a clear road', () => {
  const core = createDriveCore(slice, {});
  assert.equal(core.raceFxInfo().on, false);
  const empty = Array.from(core.raceFxPacked());
  assert.equal(empty.length, FX_HEAD.length + 2 * FLAME_ROW.length);
  assert.ok(empty.every((v) => v === 0));
  core.startRace({ rivals: 3, seed: 5 });
  let drifted = 0;
  for (let tick = 0; tick < 900; tick++) { const [method, input] = steps[tick]; core[method](input); drifted += core.raceFxPacked()[1]; }
  assert.ok(drifted > 0, 'rubber laid in the drift');
  core.startRace({ rivals: 3, seed: 5 });
  const again = unpackRaceFx(core.raceFxPacked());
  assert.equal(again.cleared, true);
  assert.equal(again.puffs.length + again.marks.length + again.sparks.length, 0);
  assert.equal(unpackRaceFx(core.raceFxPacked()).cleared, false, 'emptied once');
  core.reset();
  assert.equal(core.raceFxInfo().on, false);
  const off = createDriveCore(slice, { raceFx: false });
  off.startRace({ rivals: 1 });
  assert.equal(off.raceFxInfo().on, false);
});
