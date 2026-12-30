// The groups of people doing things together on Marina Green and in Golden Gate Park (the web
// game's waterfront/park-life/index.js). The drive core steps them with core/park-life.mjs, whose
// update mirrors index.js's (drift-guard.spec-node.mjs pins its lines) and whose figures are drawn
// by the game's own figures.js; here the drive's parts are held to the game's own index.js, built
// for Node and run beside it (tools/game-park-life.mjs), part for part: the same shapes in the same
// drawing order, the same matrices and colours, along the opening course and the whole park ride,
// and in the drive core as the cab drives the course. And the Swift kit's reference, the game's
// figures drawn where the drive lists them (export-reference.mjs exportParkLifeReference), is fresh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, BOATS_EYE_M } from '../core/drive-core.mjs';
import { createParkLife, PARK_SHAPES, PARK_PART, PARK_HAIR, PARK_LIFE, PARK_PROPS, PARK_PROP, parkPropTints } from '../core/park-life.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { gameParkLife, coreFigureParts } from '../tools/game-park-life.mjs';
import { exportParkLifeReference, PARK_LIFE_REFERENCE_FILE } from '../tools/export-reference.mjs';
import { exportParkLife } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { knockOver } from '../../waterfront/promenade/tumble.mjs';
import { meshGroundHeight, cellKey } from '../../src/sim/world.ts';
import { TILE_SIZE_M } from '../../src/geo/project.ts';
import { DT } from '../../src/sim/contract.ts';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');

/** Every part the game draws, shape by shape, is the drive's: returns the parts compared and the worst difference. */
function sameParts(game, core) {
  const want = game.figures(), got = coreFigureParts(core, PARK_SHAPES, PARK_PART);
  let parts = 0, worst = 0;
  for (const k of PARK_SHAPES) {
    assert.equal(got[k].length, want[k].count, `the game draws ${want[k].count} of ${k}, the drive ${got[k].length}`);
    got[k].forEach((part, i) => {
      const m = want[k].matrices.subarray(i * 16, i * 16 + 16), c = want[k].colours.subarray(i * 3, i * 3 + 3);
      const ref = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10], m[12], m[13], m[14], c[0], c[1], c[2]];
      for (let j = 0; j < 15; j++) worst = Math.max(worst, Math.abs(ref[j] - part[j]));
      parts++;
    });
  }
  // (the game's instance matrices and colours are float32: a place 5 km out is good to half a millimetre)
  assert.ok(worst < 1e-3, `the drive's parts are the game's to ${worst}`);
  return { parts, worst };
}

/**
 * Every prop the game places, kind by kind, is the drive's: the same count in the same order, each
 * instance matrix within float32 of the game's and its tint the game's; each kite string's ends the
 * game's line buffer's. Returns the props compared and the worst difference.
 */
function sameProps(game, core) {
  const want = game.props(), { list, strings } = core.frameProps;
  const byType = {};
  for (const item of list) (byType[item.type] ??= []).push(item);
  let props = 0, worst = 0;
  for (const type of PARK_PROPS) {
    if (type === 'string') continue;
    const got = byType[type] ?? [], w = want[type];
    assert.ok(w, `the game places ${type}`);
    assert.equal(got.length, w.count, `the game places ${w.count} ${type}, the drive ${got.length}`);
    got.forEach((item, i) => {
      for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14]) worst = Math.max(worst, Math.abs(w.matrices[i * 16 + k] - item.e[k]));
      for (let c = 0; c < 3; c++) assert.ok(Math.abs((w.colours ? w.colours[i * 3 + c] : 1) - item.colour[c]) < 1e-6, `${type} ${i}: the game's tint`);
      props++;
    });
  }
  assert.equal(strings.length, want.string.count, 'the kite strings');
  strings.forEach(([a, b], k) => {
    assert.deepEqual([...a, ...b], Array.from(want.string.positions.subarray(k * 6, k * 6 + 6)), `string ${k}`);
    props++;
  });
  assert.ok(worst < 1e-3, `the drive's props are the game's to ${worst}`);
  return { props, worst };
}

test('the drive\'s park life is the game\'s own index.js, part for part, along the opening course, the ride to Fort Point and the Wharf course', { timeout: 900_000 }, async () => {
  const drive = createDriveCore(sliceText);
  const world = drive.world;
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const grounded = (x, z) => world.tileGround.has(cellKey(Math.floor(x / TILE_SIZE_M), Math.floor(z / TILE_SIZE_M)));
  const sidewalk = drive.sidewalkTop;
  const core = createParkLife({ ground, sidewalk }), game = await gameParkLife(ground);
  const step = 13 * DT;
  let ticks = 0, compared = 0, most = { live: 0, parts: 0, props: 0 }, parts = 0, worst = 0, props = 0, worstProp = 0;
  const kinds = new Set();
  const venues = new Set(), activities = new Set();
  for (const way of drive.ways) {
    const line = way.route;
    for (let s = way.from; s <= way.to; s += step) {
      const p = line.at(s, line.lane(s)), car = { x: p.x, z: p.z, speed: 13 };
      const eye = { x: p.x, y: ground(p.x, p.z) + BOATS_EYE_M, z: p.z };
      core.step(DT, eye, car);
      game.update(DT, eye, car, sidewalk);
      ticks++;
      if (!core.awake || ticks % 10) continue;
      // (the slice holds the ground of every group the drive comes near)
      for (const g of core.groups) if (g.live) { assert.ok(grounded(g.x, g.z), `group ${g.id} (${g.activity}) stands on ground the slice holds`); venues.add(g.venue); activities.add(g.activity); }
      const same = sameParts(game, core), placed = sameProps(game, core);
      compared++;
      parts += same.parts;
      worst = Math.max(worst, same.worst);
      props += placed.props;
      worstProp = Math.max(worstProp, placed.worst);
      for (const item of core.frameProps.list) kinds.add(item.type);
      if (core.frameProps.strings.length) kinds.add('string');
      most = { live: Math.max(most.live, core.stats.live), parts: Math.max(most.parts, core.stats.parts), props: Math.max(most.props, core.frameProps.list.length + core.frameProps.strings.length) };
    }
  }
  console.log(`park life: ${compared} frames of ${ticks} compared, ${parts} parts, worst ${worst.toExponential(2)}; at most ${most.live} groups and ${most.parts} parts; venues ${[...venues].join(', ')}; ${activities.size} activities`);
  console.log(`park props: ${props} compared, worst ${worstProp.toExponential(2)}; at most ${most.props} at once; ${kinds.size} kinds: ${[...kinds].join(', ')}`);
  assert.ok(compared > 500, 'awake for a good part of the drive');
  // (since Dec 22 the game's groups line the whole drive: the plaza at the start, the acts of the sidewalks, the lawns of
  // the Marina and Crissy Field, the yard at Fort Point; the ride after the race goes to Fort Point, not through Golden Gate Park)
  assert.ok(['plaza', 'street', 'marina', 'marina-east', 'east-beach', 'airfield', 'fort'].every((v) => venues.has(v)), `the drive's venues: ${[...venues].join(', ')}`);
  assert.ok(most.live >= 15 && most.parts > 2000, 'busy at its busiest');
  assert.ok(kinds.size >= 30 && ['blanket', 'guitar', 'guide-flag', 'cart', 'kite', 'string', 'board', 'skate'].every((k) => kinds.has(k)) && most.props > 50, 'the picnics, the acts and the games have their props');
});

test('the park\'s grown-ups the cab knocks over fall as the game\'s do: handed to the crowd\'s tumble, drawn from its body points', { timeout: 600_000 }, async () => {
  const drive = createDriveCore(sliceText);
  const ground = (x, z) => meshGroundHeight(drive.world, x, z), sidewalk = drive.sidewalkTop;
  const core = createParkLife({ ground, sidewalk }), game = await gameParkLife(ground);
  // (beside the plaza across The Embarcadero from the Ferry Building: its juggler, stand-up, photographers and pacer)
  const car = { x: -104, z: 10, heading: -Math.PI / 2, speed: 9 };
  const eye = { x: car.x, y: ground(car.x, car.z) + BOATS_EYE_M, z: car.z };
  for (let i = 0; i < 4; i++) { core.step(DT, eye, car); game.update(DT, eye, car, sidewalk); }
  // (index.js folks: the grown-ups within 70 m of the car, for promenade.state.others)
  const mine = core.folks(), theirs = game.life.folks();
  assert.deepEqual(mine.map((w) => w.id), theirs.map((w) => w.id), 'the same grown-ups handed to the crowd');
  assert.ok(mine.length >= 6 && mine.every((w) => w.knockable && w.type === 'walker' && w.id >= 6e6), `${mine.length} grown-ups near the cab`);
  sameParts(game, core);
  // (the crowd's tumble: each knocked over as the cab would knock them, the same push on both)
  const near = [...mine].sort((a, b) => Math.hypot(a.x - car.x, a.z - car.z) - Math.hypot(b.x - car.x, b.z - car.z)).slice(0, 4);
  for (const w of near) {
    const other = theirs.find((o) => o.id === w.id);
    for (const [who, speed] of [[w, 9], [other, 9]]) knockOver(who, { ...car, speed }, who.y);
    assert.ok(w.fall && w.fall.points, `${w.id} falls with a body`);
  }
  let compared = 0;
  for (let i = 0; i < 6; i++) {
    core.step(DT, eye, car); game.update(DT, eye, car, sidewalk);
    sameParts(game, core); sameProps(game, core);
    compared++;
  }
  // (drawn where the tumble's body is, not where their activity would stand them)
  for (const w of near) {
    const g = core.groups.find((q) => q.members?.some((m) => m.person === w)), m = g.members.find((q) => q.person === w);
    assert.ok(m.drawn && Math.abs(m.drawn.at.x - w.x) < 1e-9 && Math.abs(m.drawn.at.z - w.z) < 1e-9, 'drawn at the fall');
  }
  assert.equal(compared, 6);
});

test('the drive core steps the park as the cab goes: the Ferry Building plaza\'s groups at the start, the sidewalk acts on the way, the game\'s own groups by Marina Green at the finish', { timeout: 600_000 }, async () => {
  const core = createDriveCore(sliceText);
  const ground = (x, z) => meshGroundHeight(core.world, x, z);
  const game = await gameParkLife(ground);
  // (before the first tick: nothing stepped yet)
  const start = core.parkLifeInfo();
  assert.deepEqual([start.shapes, start.hair, start.part, start.groups.length], [PARK_SHAPES, PARK_HAIR, PARK_PART, 0]);
  assert.equal(core.parkLifePacked().length, 0);
  const bridge = createBridge(sliceText);
  assert.equal(bridge.parkLifeVersion(), 0, 'the bridge says how many times the groups changed');
  assert.deepEqual(JSON.parse(bridge.parkLife()).groups, []);
  let last, woke = -1, ticks = 0, compared = 0;
  const acts = new Set();
  for (let i = 0; i < 60 * 600; i++) {
    last = core.stepAssist({ cruise: 13 });
    ticks++;
    // (main.js frame, after the step: the car as drawn, the camera the cab's, the sidewalk main.js's)
    const car = core.car;
    game.update(DT, { x: car.x, y: car.y + BOATS_EYE_M, z: car.z }, { x: car.x, z: car.z, speed: car.speed }, core.sidewalkTop);
    if (core.parkLife.awake && woke < 0) woke = ticks;
    if (ticks === 1) {
      // (at the start: the plaza across The Embarcadero from the Ferry Building, places.mjs's route groups)
      const plaza = core.parkLifeInfo().groups.filter((g) => g.venue === 'plaza').map((g) => g.activity).sort();
      assert.deepEqual(plaza, ['juggler', 'phone-pacer', 'standup', 'tourist-photo'], 'the plaza\'s four groups are live at the start');
    }
    for (const g of core.parkLife.groups) if (g.live && g.act) acts.add(g.activity);
    if (core.parkLife.awake && ticks % 20 === 0) { sameParts(game, core.parkLife); compared++; }
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.equal(woke, 1, 'awake from the first tick: the plaza\'s groups are within reach of the start');
  assert.ok(compared > 20, `${compared} frames compared`);
  assert.ok(['busker', 'tour-group', 'cart-line', 'street-dancers'].every((a) => acts.has(a)) && acts.size > 8, `the sidewalk acts on the way: ${[...acts].join(', ')}`);
  sameParts(game, core.parkLife);
  // (by the line the groups on Marina Green are live, as the app reads them)
  const info = core.parkLifeInfo(), packed = core.parkLifePacked();
  const marina = info.groups.filter((g) => g.venue === 'marina');
  assert.ok(marina.length >= 5, `${marina.length} groups on Marina Green`);
  assert.equal(packed.length, info.groups.reduce((n, g) => n + g.members.reduce((k, m) => k + m.length, 0), 0) * PARK_PART);
  for (const g of info.groups) {
    assert.ok(Math.hypot(g.origin[0] - core.car.x, g.origin[2] - core.car.z) < PARK_LIFE.liveM + 60, 'a live group is within reach');
    for (const m of g.members) for (const [shape, r, gg, b] of m) assert.ok(shape >= 0 && shape < PARK_SHAPES.length && [r, gg, b].every((c) => c >= 0 && c <= 1.5));
  }
});

test('the bundle the app runs, in a bare JavaScript context, tells the park\'s groups and poses as the core module does', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createDriveCore(sliceText);
  let last, compared = 0, version = -1, read = 0;
  for (let t = 0; t < 60 * 600; t++) {
    bridge.tick(MODES.assist, 13, 0, 0, 0, 0);
    last = module.stepAssist({ cruise: 13 });
    if (t % 30) continue;
    // (the park's changes and the places' crowds' (the turnaround's queue, Jefferson Street's, the cable car line's waiting lines, Aquatic Park's), which go to the app as more groups)
    assert.equal(bridge.parkLifeVersion(), module.parkLife.version + module.turnaroundCrowd.version + module.jeffersonCrowd.version + module.cableLineCrowds.reduce((a, c) => a + c.version, 0) + module.aquaticLife.version, `tick ${t}`);
    assert.equal(bridge.parkLifeVersion(), module.parkLifeVersion(), `tick ${t}`);
    // (as DriveLoop reads it: the groups only when they changed, the poses while there are groups)
    if (bridge.parkLifeVersion() !== version) {
      version = bridge.parkLifeVersion(); read++;
      assert.equal(bridge.parkLife(), JSON.stringify(module.parkLifeInfo()), `tick ${t}`);
    }
    if (module.parkLife.awake) { assert.deepEqual(Array.from(bridge.parkLifePoses()), Array.from(module.parkLifePacked()), `tick ${t}`); compared++; }
    if (last.finished && Math.abs(last.speed) < 0.05) break;
  }
  assert.equal(last.finished, 1, 'the assisted drive reached the line');
  assert.ok(compared > 20 && read > 2, `${compared} poses and ${read} group lists compared`);
});

test('the park\'s figures are the game\'s own shapes, and the Swift kit\'s reference is fresh', async () => {
  const { file, view } = exportParkLife();
  const mesh = readFCMesh(file);
  assert.deepEqual(view.shapes, PARK_SHAPES);
  assert.deepEqual(view.hair, PARK_HAIR);
  assert.equal(view.part, PARK_PART);
  assert.deepEqual(mesh.header.materials.slice(0, 2).map((m) => [m.name, m.roughness, m.metallic]), [['park-figure', 0.82, 0], ['park-hair', 0.6, 0]]);
  for (const k of PARK_SHAPES) {
    const node = mesh.header.nodes.find((n) => n.name === view.nodes[k].node);
    assert.ok(node && node.parts.length === 1, `${k} is one part`);
    const part = mesh.part(node.parts[0]);
    assert.equal(node.parts[0].material, PARK_HAIR.includes(k) ? 1 : 0);
    assert.equal(part.colors.length, part.positions.length, `${k} keeps its vertex colours`);
    assert.equal(part.positions.length / 3, view.nodes[k].vertices);
  }
  // (the props: each kind one part in its finish, the props' and the glow's keeping their colours)
  const props = view.props;
  assert.deepEqual(props.kinds, PARK_PROPS);
  assert.equal(props.part, PARK_PROP);
  assert.equal(props.firstMaterial, 2);
  assert.deepEqual(props.tints, parkPropTints());
  assert.deepEqual(mesh.header.materials.slice(2).map((m) => m.name), ['park-prop', 'park-prop-glow', 'park-bubble', 'park-board', 'park-string']);
  const finishes = mesh.header.materials;
  assert.equal(finishes[2].doubleSided, true, 'the props are drawn from both sides, as the game draws them');
  assert.equal(finishes[4].alpha, 'blend');
  assert.equal(finishes[4].depthWrite, false);
  assert.ok(Math.abs(finishes[4].base[3] - 0.1223) < 1e-3, 'the bubbles\' film as seen on the mean across a bubble');
  for (const kind of PARK_PROPS) {
    const node = mesh.header.nodes.find((n) => n.name === props.nodes[kind].node);
    assert.ok(node && node.parts.length === 1, `${kind} is one part`);
    const finish = node.parts[0].material - props.firstMaterial;
    assert.equal(finish, props.nodes[kind].material);
    assert.equal(finish, kind === 'headphones' ? 1 : kind === 'bubble' ? 2 : kind === 'board' ? 3 : kind === 'string' ? 4 : 0, kind);
    const part = mesh.part(node.parts[0]);
    if (finish <= 1) assert.equal(part.colors.length, part.positions.length, `${kind} keeps its vertex colours`);
    if (kind === 'board') assert.equal(part.uvs.length / 2, part.positions.length / 3, 'the board keeps its picture\'s uvs');
    assert.equal(part.positions.length / 3, props.nodes[kind].vertices);
  }
  const chart = mesh.header.images?.find((i) => i.name === 'park-chart');
  assert.ok(chart, 'the chart board\'s picture is in the file');
  const fresh = await exportParkLifeReference();
  assert.equal(readFileSync(PARK_LIFE_REFERENCE_FILE, 'utf8'), JSON.stringify(fresh) + '\n', 'stale: run node visionos/tools/export-reference.mjs');
  assert.ok(fresh.corners.length > 100 && fresh.info.groups.length === 3);
  assert.ok(fresh.props.corners.length > 100 && fresh.props.poses.length > 10 * PARK_PROP, 'the props\' reference has props to draw');
});
