// The trash a struck litter bin spills (waterfront/knockables/knocks.mjs SPILL: a tied bag, paper
// cups, crumpled paper and a takeout box, each piece a loose body of the game's knocks), drawn by
// the game as knockables/spill-view.js draws it. The core runs the game's own knocks; this file
// holds what the app is told of each piece ("spill" events) to the game's own view of the same
// knocks, made as main.js makes them, and stepped with the car the core's body step left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { DT } from '../../src/sim/contract.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { createKnocks, SPILL } from '../../waterfront/knockables/knocks.mjs';
import { createSpillView } from '../../waterfront/knockables/spill-view.js';
import { CURB_BASE_LIFT } from '../../waterfront/curbs.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

/**
 * A core at the grid with litter bins `ds` metres ahead of the car (`side` m to its right), the game's
 * own knocks beside it as main.js makes them (`createKnocks({ floor: streetFloor, blocked, people })`),
 * with the bins as the furniture layer hands them over, and the game's spill view drawing those knocks
 * into a stand-in scene.
 */
function binsAhead(ds, side = 0.4) {
  let tapped = null;
  const core = createDriveCore(sliceText, { knockTap: (car) => { tapped = car; } });
  const fx = Math.sin(core.car.heading), fz = -Math.cos(core.car.heading);
  const at = (d) => ({ x: core.car.x + fx * d - fz * side, z: core.car.z + fz * d + fx * side });
  const bins = ds.map((d, i) => {
    const p = at(d);
    return { id: `litter-bin@${d}`, kind: 'litter-bin', ...p, y: core.ground(p.x, p.z) + 0.16, yaw: 0.3 + 0.5 * i };
  });
  assert.equal(core.furnish({ knockables: bins }).knockables, bins.length);
  const items = bins.map((k) => ({ key: k.id, kind: k.kind, x: k.x, z: k.z, y: k.y, yaw: k.yaw }));
  const game = createKnocks({ floor: (x, z) => core.ground(x, z) + CURB_BASE_LIFT + core.tireHeight(x, z), blocked: (x, z, r) => circleBlocked(core.world, x, z, r), people: () => [] });
  game.add({ near: (point, reach) => items.filter((it) => !(Math.abs(it.x - point.x) > reach + 1 || Math.abs(it.z - point.z) > reach + 1)) });
  // The headset draws what the view means to draw, each piece where its body lies, so the view is told each frame that
  // the knocks changed: it looks again only when they change or while something moves, and keeps the pose of the tick
  // before for a piece that stops. (And it makes its meshes the first time a bin spills, each with room for SPILL.most
  // pieces, so it draws every slot of them at the world's origin, none at its pieces, until it looks again: told once
  // more that frame, it draws the pieces where they are.)
  const meshes = new Map();
  let again = 0;
  const seen = { changes: () => game.changes() + again, moving: () => game.moving(), spilled: (fn) => game.spilled(fn) };
  const drawing = createSpillView({ add: (mesh) => meshes.set(mesh.name, mesh) }, seen);
  const view = {
    update() {
      const had = meshes.size;
      again++;
      drawing.update();
      if (!had && meshes.size) { again++; drawing.update(); }
    },
    count: () => drawing.count(),
  };
  return { core, game, view, meshes, bins, tapped: () => tapped };
}

/** The pieces the app holds after a tick's "spill" events: by number, its kind and drawn matrix. */
function apply(held, events) {
  for (const e of events) {
    if (e.type !== 'spill') continue;
    if (e.hide) { for (const i of e.hide) { assert.ok(held.has(i), `piece ${i} hidden once`); held.delete(i); } continue; }
    held.set(e.index, { kind: e.kind, rest: e.rest, matrix: new T.Matrix4().compose(new T.Vector3(e.x, e.y, e.z), new T.Quaternion().fromArray(e.q), new T.Vector3(1, 1, 1)) });
  }
}

/** The app's pieces against the game's view: kind by kind, in the order its instances are drawn. */
function sameAsView(held, meshes, label) {
  const byKind = new Map();
  for (const i of [...held.keys()].sort((a, b) => a - b)) {
    const p = held.get(i);
    if (!byKind.has(p.kind)) byKind.set(p.kind, []);
    byKind.get(p.kind).push(p.matrix);
  }
  for (const kind of new Set(SPILL.kinds)) {
    const mesh = meshes.get(kind), mine = byKind.get(kind) ?? [];
    assert.equal(mesh ? mesh.count : 0, mine.length, `${label}: ${kind} pieces`);
    const m = new T.Matrix4();
    for (let j = 0; j < mine.length; j++) {
      mesh.getMatrixAt(j, m);
      // (the view's instance matrices are 32-bit floats: the app's pose, rounded to those, is the view's)
      for (let k = 0; k < 16; k++) {
        const want = mine[j].elements[k];
        assert.ok(Math.abs(m.elements[k] - want) <= Math.abs(want) * 2 ** -24 + 1e-12, `${label}: ${kind} ${j}, element ${k}: ${m.elements[k]} for ${want}`);
      }
    }
  }
}

test('a struck litter bin spills its trash, and the app is told each piece as the game\'s spill view draws it', () => {
  const { core, game, view, meshes, bins, tapped } = binsAhead([12]);
  const held = new Map();
  let struck = -1, settled = -1, told = 0, first = null;
  for (let t = 0; t < 900 && settled < 0; t++) {
    core.step({ throttle: 1, steer: 0 });
    const events = core.takeEvents();
    const spills = events.filter((e) => e.type === 'spill');
    game.step(tapped(), DT);
    view.update();
    if (struck < 0) {
      if (!game.knocked(bins[0].id)) { assert.equal(spills.length, 0, `tick ${t}: nothing spilt before the strike`); continue; }
      struck = t;
      first = spills;
      // (the bin's trash comes out of it with the blow: every piece, each told once)
      assert.deepEqual(spills.map((e) => e.index), SPILL.kinds.map((_, i) => i));
      assert.deepEqual(spills.map((e) => e.kind), SPILL.kinds);
    }
    told += spills.length;
    apply(held, events);
    sameAsView(held, meshes, `tick ${t}`);
    // each piece is told on each tick it moves, and once more as it comes to rest
    let moving = 0;
    game.spilled((kind, body) => { if (!body.rest) moving++; });
    assert.ok(spills.length >= moving && spills.every((e) => !e.hide), `tick ${t}: ${spills.length} told, ${moving} moving`);
    if (!moving && !game.moving()) settled = t;
  }
  assert.ok(struck > 60 && struck < 140, `struck on tick ${struck}`);
  assert.ok(settled > struck + 20, `the trash flew and slid for ${settled - struck} ticks`);
  assert.equal(view.count(), SPILL.kinds.length);
  assert.equal(held.size, SPILL.kinds.length);
  assert.ok([...held.values()].every((p) => p.rest), 'and every piece last told at rest');
  // it lies about the street, off the bin's place, at the street's floor
  const spread = [...held.values()].map((p) => Math.hypot(p.matrix.elements[12] - bins[0].x, p.matrix.elements[14] - bins[0].z));
  assert.ok(Math.max(...spread) > 1, `the trash lies up to ${Math.max(...spread).toFixed(1)} m off`);
  // once it lies still the app hears no more of it
  let more = 0;
  for (let t = 0; t < 120; t++) { core.step({ throttle: 0, steer: 0 }); more += core.takeEvents().filter((e) => e.type === 'spill').length; }
  assert.equal(more, 0);
  console.log(`spill: bin struck on tick ${struck}, ${told} piece lines until all ${held.size} lay still on tick ${settled}`);
  // a new drive: the bin stands full again (the app clears the trash with the knocked things), and spills the same way
  core.reset();
  let again = null;
  for (let t = 0; t < 300 && !again; t++) {
    core.step({ throttle: 1, steer: 0 });
    const s = core.takeEvents().filter((e) => e.type === 'spill');
    if (s.length) again = s;
  }
  assert.deepEqual(again, first);
});

test('the knocks keep the game\'s most pieces of trash about at once, and those they clear away are told gone', () => {
  // (nine bins along the car's line: 63 pieces, more than SPILL.most)
  const ds = [12, 17, 22, 27, 32, 37, 42, 47, 52];
  const { core, game, view, meshes, bins, tapped } = binsAhead(ds);
  const held = new Map();
  let hidden = 0, numbered = 0;
  for (let t = 0; t < 1200; t++) {
    core.step({ throttle: 1, steer: 0 });
    const events = core.takeEvents();
    game.step(tapped(), DT);
    view.update();
    for (const e of events) if (e.type === 'spill') { if (e.hide) hidden += e.hide.length; else numbered = Math.max(numbered, e.index + 1); }
    apply(held, events);
    sameAsView(held, meshes, `tick ${t}`);
    assert.ok(held.size <= SPILL.most, `tick ${t}: ${held.size} pieces about`);
  }
  const struck = bins.filter((b) => game.knocked(b.id)).length;
  assert.ok(struck * SPILL.kinds.length > SPILL.most, `${struck} bins struck`);
  assert.equal(numbered, struck * SPILL.kinds.length, 'each piece numbered once');
  assert.equal(numbered - hidden, held.size);
  assert.ok(hidden > 0 && held.size <= SPILL.most && view.count() === held.size, `${hidden} cleared, ${held.size} about`);
  console.log(`spill: ${struck} bins struck, ${numbered} pieces, ${hidden} cleared away, ${held.size} left about`);
});
