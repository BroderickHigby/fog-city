// Aquatic Park's people on the drive (core/aquatic-life.mjs) against the web game's own
// waterfront/aquatic-park/life.js, made in Node as its page makes it (tools/game-aquatic-life.mjs): the
// same people in the same places and poses, part by part as figures.js writes them, at every time; drawn
// from the start as they stand, live within 230 m of the cove and left as they stand when the eye goes,
// shown while the site's detail shows; those far posed less often on the headset; the cab driven into
// one throws them as the crowd's tumble throws the game's people; and the drive core lists them as one
// more park group, the bundle the app runs alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { gameAquaticLife } from '../tools/game-aquatic-life.mjs';
import { createAquaticLife, AQUATIC_LIFE } from '../core/aquatic-life.mjs';
import { NEAR_CROWD } from '../core/near-crowd.mjs';
import { PARK_SHAPES, PARK_PART } from '../core/park-life.mjs';
import { createBridge } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.people.json', import.meta.url), 'utf8');
const TIMES = [0, 3.7, 61.25, 400.5, 1234.567, 3600.01];
const COVE = { x: AQUATIC_LIFE.centre[0], y: 5, z: AQUATIC_LIFE.centre[1] };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test('the cove\'s people are life.js\'s: the same people, places and poses, part by part as figures.js writes them, at every time', async () => {
  const game = await gameAquaticLife(PARK_SHAPES);
  const mine = createAquaticLife({ lazy: false });
  assert.equal(mine.cast.length, game.life.people);
  assert.equal(mine.cast.length, 39, 'ten on the bleachers, eleven walking, four on the steps, seven on towels, three at the water and four rowing');
  // (the start, as livingCrowd draws them: people(0), no camera)
  assert.deepEqual(mine.parts(), game.parts(0), 'as made');
  let compared = 0;
  for (const t of TIMES) {
    const want = game.parts(t);
    mine.step(t, COVE);
    const got = mine.parts();
    assert.equal(got.length, want.length);
    for (let i = 0; i < want.length; i++) {
      assert.equal(got[i].length, want[i].length, `${t} s, person ${i}: the parts`);
      for (let k = 0; k < want[i].length; k++) { assert.deepEqual(got[i][k], want[i][k], `${t} s, person ${i}, part ${k}`); compared++; }
    }
  }
  assert.ok(compared > 5000, `${compared} parts compared`);
  // (some walk: their places change over time; the rest sit, lie, stand or row where they are)
  const moved = mine.cast.filter((e) => e.pace >= 3).length;
  assert.ok(moved >= 8, `${moved} walk there and back`);
  // (the app's list: every one of them in the cast's order, each one's shapes and colours as drawn)
  const group = mine.group();
  assert.equal(group.id, AQUATIC_LIFE.group);
  assert.equal(group.members.length, 39);
  mine.parts().forEach((p, i) => assert.deepEqual(p.map(([shape, , , , , c]) => [shape, ...c]), group.members[i], `member ${i}'s layout`));
});

test('drawn as they stand from the start, live within 230 m of the cove, left as they stand when the eye goes, and shown only while the site\'s detail shows', () => {
  const mine = createAquaticLife({ lazy: false });
  const start = mine.parts();
  const at = (d) => ({ x: COVE.x + d, y: 5, z: COVE.z });
  // (the site's detail: within 215 m of its 235 m round the site's centre, 10 m south of the cove's)
  mine.step(50, at(500));
  assert.equal(mine.group(), null, 'beyond the site\'s detail: not drawn');
  mine.step(60, at(400));
  assert.ok(mine.group() && !mine.live(), 'the detail shows; the eye still beyond 230 m');
  assert.ok(same(mine.parts(), start), 'standing as made');
  mine.step(70, at(200));
  assert.ok(mine.live());
  const live = mine.parts();
  assert.ok(!same(live, start), 'live: walking, breathing');
  mine.step(80, at(260));
  assert.ok(!mine.live());
  const left = mine.parts();
  assert.ok(!same(left, live), 'drawn once more as the eye leaves');
  mine.step(500, at(300));
  assert.ok(same(mine.parts(), left), 'then left as they stand');
  assert.deepEqual(mine.folks(), [], 'and nobody the car can knock over');
});

test('on the headset those beyond 70 m are posed every third frame and beyond 110 m every fifth, standing as last posed between; those nearer every frame', () => {
  const exact = createAquaticLife({ lazy: false }), lazy = createAquaticLife();
  const history = [];
  let near = 0, held = 0;
  for (let f = 0; f < 40; f++) {
    // (the eye along Beach Street's side of the cove, westward)
    const eye = { x: -2560 - f * 2, y: 5, z: -1222 }, t = 100 + f / 60;
    exact.step(t, eye); lazy.step(t, eye);
    history.push(exact.parts().map((p) => JSON.stringify(p)));
    const a = exact.parts(), b = lazy.parts();
    for (let i = 0; i < a.length; i++) {
      const [x, , z] = a[i][0][4], d = Math.hypot(x - eye.x, z - eye.z);
      if (d < NEAR_CROWD.folksM - 2) { assert.deepEqual(b[i], a[i], `frame ${f}, ${i} at ${d.toFixed(1)} m`); near++; continue; }
      const back = history.slice(-5).findIndex((h) => h[i] === JSON.stringify(b[i]));
      assert.ok(back >= 0, `frame ${f}, ${i} at ${d.toFixed(1)} m: as posed within the last five frames`);
      if (!same(b[i], a[i])) held++;
    }
  }
  assert.ok(near > 100 && held > 300, `${near} near poses, ${held} held`);
});

test('the cab driven along the upper promenade into a walker throws them as the crowd\'s tumble throws the game\'s people, and draws them where the fall has them', () => {
  const bridge = createBridge(sliceText);
  bridge.populate(peopleText);
  const core = bridge.core, life = core.aquaticLife;
  assert.ok(life, 'the drive has the cove\'s people');
  // (one of the six walking the upper promenade, after the ten on the bleachers: the cab comes at them along it
  // from the east; the beach's barrier keeps cars above the steps, so the sand's people are out of reach)
  const i = 14, who = life.cast[i];
  assert.ok(who.p.walk && who.pace >= 3, 'a walker');
  const place = (x, z, heading, v) => core.placeCar({ x, y: core.ground(x, z), z, heading, speed: v });
  place(who.wx + 14, who.wz, -Math.PI / 2, 0);
  bridge.tick(3, 0, 0, 1, 0, 1, 0);
  bridge.events();
  assert.ok(life.live(), 'live with the cab on the promenade');
  const headOf = (parts) => parts?.find(([shape]) => PARK_SHAPES[shape] === 'head')?.[4][1] ?? NaN;
  const standing = headOf(life.parts()[i]);
  place(who.wx + 10, who.wz, -Math.PI / 2, 5);
  bridge.events();
  const phases = [];
  let low = Infinity, thrown = null;
  for (let t = 0; t < 400; t++) {
    bridge.tick(3, 0.25, 0, 0, 0, 0, 0);
    bridge.events();
    const w = who.m.person;
    if (t === 0) {
      assert.ok(w && w.id >= NEAR_CROWD.firstId, 'a person the car can reach');
      assert.ok(life.folks().includes(w), 'among the crowd\'s others');
    }
    const phase = w?.fall?.phase ?? null;
    if (phase && phases.at(-1) !== phase) phases.push(phase);
    if (phase && thrown === null) thrown = t;
    const head = headOf(life.parts()[i]);
    if (phase === 'lie' || phase === 'land') low = Math.min(low, head);
  }
  assert.ok(thrown !== null && thrown < 120, `thrown at tick ${thrown}`);
  assert.equal(phases[0], 'windup');
  assert.ok(phases.includes('air') && (phases.includes('lie') || phases.includes('land')) && phases.includes('up'), phases.join(' '));
  assert.ok(low < standing - 0.8, `the figure lies on the promenade: its head ${low.toFixed(2)} m, standing ${standing.toFixed(2)} m`);
});

test('the drive core lists the cove\'s people as a park group after the park\'s own while the site\'s detail shows, and the bundle the app runs tells them alike', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const app = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createBridge(sliceText);
  // (on Beach Street by the bleachers, heading west)
  const x = -2560, z = -1215;
  for (const b of [app, module]) b.core.placeCar({ x, y: b.core.ground(x, z), z, heading: -Math.PI / 2, speed: 0 });
  let seen = 0;
  for (let t = 0; t < 120; t++) {
    app.tick(3, 0.15, 0, 0, 0, 0, 0); module.tick(3, 0.15, 0, 0, 0, 0, 0);
    app.events(); module.events();
    assert.equal(app.parkLifeVersion(), module.parkLifeVersion());
    if (t % 20) continue;
    const info = JSON.parse(module.parkLife());
    assert.equal(app.parkLife(), module.parkLife(), `tick ${t}`);
    assert.deepEqual(Array.from(app.parkLifePoses()), Array.from(module.parkLifePoses()), `tick ${t}`);
    const cove = info.groups.find((g) => g.id === AQUATIC_LIFE.group);
    assert.ok(cove, 'the cove\'s people listed');
    assert.equal(cove.activity, AQUATIC_LIFE.activity);
    assert.equal(cove.members.length, 39);
    assert.ok(info.groups.indexOf(cove) >= info.groups.length - 2, 'after the park\'s own groups');
    assert.equal(module.parkLifePoses().length, info.groups.reduce((n, g) => n + g.members.reduce((k, m) => k + m.length, 0), 0) * PARK_PART);
    seen++;
  }
  assert.equal(seen, 6);
  assert.ok(module.core.aquaticLife.live(), 'live from Beach Street');
});
