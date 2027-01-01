// The Marina Run Club on the drive (core/run-club.mjs), held to the game's own module
// (waterfront/marina-trail/run-club.js createRunClub, made in Node with its page drawing nothing):
// its people where the game stands them, its circles for a car (the runners, the truck's and the
// boards' footprints) at every half metre round its bench, standing and after a car has knocked
// them about through the game's own knocks; and its runners drawn in their runner bodies doing the
// jumping jacks the club bakes, at the club's times and pace, while the club is drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRunClub, RUN_CLUB } from '../core/run-club.mjs';
import { createDriveCore, NEAR_ROW, NEAR_PLAY } from '../core/drive-core.mjs';
import { GREEN } from '../core/green-visitors.mjs';
import { createKnocks } from '../../waterfront/knockables/knocks.mjs';
import { RUNNERS } from '../../waterfront/promenade/runners/index.js';
import { withoutPage } from '../tools/game-crowd.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { NEAR_CORE_FILE } from '../tools/game-near-bodies.mjs';

const DT = 1 / 60;
const [bx, bz] = RUN_CLUB.bench;
// (a ground of its own, tilted, the same for both: the club stands its people and things on whatever ground it is given)
const ground = (x, z) => 3.2 + 0.004 * (x - bx) - 0.002 * (z - bz);
const near = JSON.parse(readFileSync(new URL(`../FogCityVision/Resources/Scene/embarcadero/${NEAR_CORE_FILE}`, import.meta.url), 'utf8'));
/** The game's run club and the core's, each with knocks of its own. */
async function both() {
  const game = await withoutPage(async () => {
    const T = await import('three');
    const { createRunClub: gameRunClub } = await import('../../waterfront/marina-trail/run-club.js');
    const knocks = createKnocks();
    return { club: gameRunClub(new T.Scene(), ground, 7, knocks), knocks };
  });
  const knocks = createKnocks();
  return { game, mine: { club: createRunClub(ground, { knocks }), knocks } };
}
const fields = (w) => ({ id: w.id, x: w.x, y: w.y, z: w.z, heading: w.heading, v: w.v, type: w.type, knockable: w.knockable });
/** Every half metre round the bench out to `m`. */
function* around(cx, cz, m, step = 0.5) { for (let x = cx - m; x <= cx + m; x += step) for (let z = cz - m; z <= cz + m; z += step) yield { x, z }; }

test('the club\'s people stand where the game stands them, and a car meets the circles the game\'s club gives, at every half metre round its bench', async () => {
  const { game, mine } = await both();
  // (the people, the leader on the bench first: their ids, places, heights and the way each faces)
  // (the page lists no one until it has loaded their bodies; then only while drawn: the headset has them from the first)
  assert.deepEqual(game.club.people(), []);
  mine.club.step({ x: bx + 300, z: bz }, DT);
  assert.deepEqual(mine.club.people(), [], 'none listed while the club is not drawn');
  mine.club.step({ x: bx, z: bz }, DT);
  const people = mine.club.people();
  assert.equal(people.length, 17);
  // (the game's people are those its nearby lists: compare them there)
  const listed = game.club.nearby({ x: bx, z: bz }).filter((o) => o.person);
  assert.deepEqual(people.filter((w) => Math.hypot(w.x - bx, w.z - bz) < 8).map((w) => ({ x: w.x, z: w.z, r: 0.33, person: true })), listed);
  assert.deepEqual(people.map((w) => w.id), Array.from({ length: 17 }, (_, i) => 761000 + i));
  assert.deepEqual(people.map((w) => w.y), RUN_CLUB.positions.map((p) => ground(p.x, p.z) + 0.05));
  assert.equal(people[0].heading, Math.PI / 2, 'the leader faces east, to the rings');
  let asked = 0, met = 0;
  for (const p of around(bx, bz, 40)) {
    const want = JSON.stringify(game.club.nearby(p));
    assert.equal(JSON.stringify(mine.club.nearby(p)), want, `at ${p.x}, ${p.z}`);
    asked++;
    if (want !== '[]') met++;
  }
  console.log(`run club: ${asked} points asked, ${met} by its circles`);
  assert.ok(met > 2000, `${met} of ${asked}`);
  // (the truck's and the boards' circles carry their knock keys: the car's own list leaves them to the knocks)
  const things = mine.club.nearby({ x: bx, z: bz }).filter((o) => !o.person);
  assert.deepEqual([...new Set(things.map((o) => o.knock))], ['run-club:truck', 'run-club:truck-board', 'run-club:board']);
});

test('a car driven into the club\'s board and truck knocks them as the game\'s knocks do, and the circles follow them', async () => {
  const { game, mine } = await both();
  const B = RUN_CLUB.loose;
  // (a car from the south at 7 m/s into the club's board, then from the east at 9 m/s into the truck)
  for (const [it, from, heading, speed] of [[B.clubBoard, [0, 9], 0, 7], [B.truck, [9, 0.4], 1.5 * Math.PI, 9]]) {
    let carA = { x: it.x + from[0], z: it.z + from[1], heading, speed, lateral: 0 }, carB = { ...carA };
    for (let t = 0; t < 120; t++) {
      for (const c of [carA, carB]) { c.x += Math.sin(c.heading) * c.speed * DT; c.z -= Math.cos(c.heading) * c.speed * DT; }
      carA = game.knocks.step(carA, DT);
      carB = mine.knocks.step(carB, DT);
      assert.deepEqual(carB, carA, `${it.key} tick ${t}: the car after the knocks`);
      if (t % 10) continue;
      for (const p of around(it.x, it.z, 6, 1)) assert.equal(JSON.stringify(mine.club.nearby(p)), JSON.stringify(game.club.nearby(p)), `${it.key} tick ${t} at ${p.x}, ${p.z}`);
    }
    assert.ok(mine.knocks.pose(it.key), `${it.key} was struck`);
  }
  // (the board struck is no longer in anyone's way; the truck is, where it now stands)
  const keys = new Set(mine.club.nearby({ x: bx, z: bz }).map((o) => o.knock).filter(Boolean));
  assert.ok(!keys.has('run-club:board') && keys.has('run-club:truck'), [...keys].join());
});

test('the drive core draws the runners in their runner bodies doing the club\'s jumping jacks, at its times and pace, while it is drawn', () => {
  const core = createDriveCore(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  core.nearPeople(near);
  const club = core.runClub;
  assert.ok(club, 'the drive has the club');
  // (the record: each runner body the club wears has its jumping jack after its own clips, the leader's outfit the standing one too)
  for (const p of RUN_CLUB.positions) {
    const r = near.runners.find((b) => b.id === p.outfit), jack = r.runClub[p.leading ? 'standing' : 'jack'];
    assert.equal(jack.name, p.leading ? RUN_CLUB.clips.standing : RUN_CLUB.clips.jack);
    assert.ok(jack.clip >= r.clips.length && jack.lift.length === 33, p.outfit);
  }
  club.step({ x: bx + 300, z: bz }, DT);
  assert.equal(core.nearPacked().length, 0, 'none drawn 300 m off');
  // (the cab 120 m off: drawn, as the club is within 265 m of its camera)
  const view = { x: bx + 100, z: bz + 66 };
  const ticks = 600, clock = RUN_CLUB.positions.map((p, i) => i * 0.137);
  for (let t = 0; t < ticks; t++) { club.step(view, DT); clock.forEach((c, i) => { clock[i] = c + DT * (0.87 + (i % 5) * 0.029); }); }
  const rows = [], packed = core.nearPacked();
  for (let i = 0; i < packed.length;) { const n = packed[i + NEAR_ROW.length - 1]; rows.push(Array.from(packed.slice(i, i + NEAR_ROW.length + n * NEAR_PLAY.length))); i += NEAR_ROW.length + n * NEAR_PLAY.length; }
  // (the club's seventeen, then Marina Green's visitors, whom the club updates with it 66 m off: green-visitors.spec holds those to the game)
  const greens = core.greenVisitors.packed();
  assert.ok(greens.length > 0, 'the green\'s visitors drawn too');
  assert.deepEqual(Array.from(packed.slice(packed.length - greens.length)), Array.from(greens));
  assert.equal(rows.filter((r) => r[0] < GREEN.personId).length, 17);
  assert.equal(rows.length, 17 + core.greenVisitors.people().length);
  RUN_CLUB.positions.forEach((p, i) => {
    const [id, body, x, y, z, yaw, floor, glance, plays, clip, time, weight] = rows[i];
    const r = RUNNERS.findIndex((b) => b.id === p.outfit), jack = near.runners[r].runClub[p.leading ? 'standing' : 'jack'];
    assert.deepEqual([id, body, x, z, glance, plays, clip, weight], [761000 + i, near.bodies.length + r, p.x, p.z, 0, 1, jack.clip, 1], `runner ${i}`);
    assert.ok(Math.abs(time - (clock[i] % 1)) < 1e-9, `runner ${i}: ${time} into the clip`);
    // (on the club's ground, the leader on the bench, lifted by the clip's root track between its keys)
    const t = clock[i] % 1, k = Math.min(31, Math.floor(t * 32)), lift = jack.lift[k] + (jack.lift[k + 1] - jack.lift[k]) * (t * 32 - k);
    assert.ok(Math.abs(y - (club.people()[i].y + (p.leading ? 0.461 : 0) + lift)) < 1e-9, `runner ${i} at their height`);
    assert.equal(yaw, i ? -Math.atan2(p.x - bx, p.z - bz) : Math.PI / 2);
    assert.ok(floor < y - 100, 'no feet lifted: the club stands its bodies on its own ground');
  });
  // (the club's runners are among those the crowd's tumble knocks over, as main.js has them: `promenade.state.others = runClub.people().concat(...)`)
  const src = readFileSync(new URL('../core/drive-core.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes('crowd.others = (runClub ? runClub.people() : NO_ONE).concat(trailLife ? trailLife.cyclists() : NO_ONE, parkLife?.folks() ?? NO_ONE, ...placeCrowds.map((c) => c.folks()));'));
});

test('the scene draws the club\'s truck, boards, towel and bottles in the game\'s own shapes, each about its base and standing where the drive core stands it', async () => {
  const { createHash } = await import('node:crypto');
  const { readFCMesh } = await import('../tools/fcmesh.mjs');
  const { readRunClubArt } = await import('../tools/capture-run-club-art.mjs');
  const dir = new URL('../FogCityVision/Resources/Scene/embarcadero/', import.meta.url);
  const scene = JSON.parse(readFileSync(new URL('scene.json', dir), 'utf8'));
  const view = scene.runClub;
  assert.ok(view, 'the scene has the run club\'s things');
  const bytes = readFileSync(new URL(view.file, dir));
  assert.equal(scene.files[view.file], createHash('sha256').update(bytes).digest('hex'), 'stale run club: run node visionos/tools/export-scene.mjs');
  // (where each stands: the drive core's club, on its ground and lift)
  const core = createDriveCore(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  assert.deepEqual(view.things.map((t) => [t.key, t.x, t.y, t.z]), core.runClub.items.map((it) => [it.key, +it.x.toFixed(4), +it.y.toFixed(4), +it.z.toFixed(4)]));
  assert.deepEqual([view.towel.x, view.towel.z, view.towel.hiddenBy], [...RUN_CLUB.bench, RUN_CLUB.benchKey]);
  // (the lettering is the one captured from the game's canvas)
  assert.equal(view.lettering.sha256, readRunClubArt().record.images['run-club-board.png'].sha256);
  const file = readFCMesh(bytes);
  const box = (name) => {
    const node = file.header.nodes.find((n) => n.name === name);
    assert.ok(node, name);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let triangles = 0;
    for (const p of node.parts) {
      const { positions, indices } = file.part(p);
      triangles += indices.length / 3;
      for (let i = 0; i < positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], positions[i]); hi[i % 3] = Math.max(hi[i % 3], positions[i]); }
    }
    assert.equal(triangles, view.triangles[name], name);
    return { lo, hi, mid: [0, 2].map((k) => (lo[k] + hi[k]) / 2) };
  };
  // (the truck: a step van some 6 m long, its front turned to +x as the club turns it, on its wheels; its board and
  // the club's beside it, each a metre or less, about its own base; the towel and bottles at the bench's end, +z of it)
  const truck = box('run-club:truck');
  // (its service window and awning on the footway's side, +z)
  assert.ok(truck.hi[0] - truck.lo[0] > 4.5 && truck.hi[2] - truck.lo[2] < 4 && truck.hi[2] > -truck.lo[2], `the truck lies along x, its window to +z: ${truck.lo} ${truck.hi}`);
  assert.ok(Math.abs(truck.lo[1]) < 0.1, `the truck stands on its base: ${truck.lo[1]}`);
  for (const name of ['run-club:truck-board', 'run-club:board']) {
    const b = box(name);
    assert.ok(Math.hypot(...b.mid) < 0.15 && b.hi[1] < 1.1 && Math.abs(b.lo[1]) < 0.05, `${name} about its base: ${b.lo} ${b.hi}`);
  }
  const towel = box('run-club:towel');
  assert.ok(towel.lo[2] > 0.5 && towel.hi[2] < 1.2 && towel.hi[1] < 0.6, `the towel and bottles at the bench's end: ${towel.lo} ${towel.hi}`);
});
