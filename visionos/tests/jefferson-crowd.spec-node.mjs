// Jefferson Street's sidewalk crowd on the drive (core/jefferson-crowd.mjs) against the web game's own
// waterfront/wharf-west/crowd.js, made in Node with its page drawing nothing (game-crowd.mjs withoutPage):
// the same people in the same places and poses, part by part as figures.js writes them; those far
// posed less often on the headset; the cab driven into a walker throws them as the crowd's tumble
// throws the game's people; and the drive core lists the crowd as one more park group, the bundle alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withoutPage } from '../tools/game-crowd.mjs';
import { createJeffersonCrowd, JEFFERSON_CROWD } from '../core/jefferson-crowd.mjs';
import { PARK_SHAPES, PARK_PART } from '../core/park-life.mjs';
import { createBridge } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { streetPoint, STREET } from '../../waterfront/wharf-west/jefferson-site.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const peopleText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.people.json', import.meta.url), 'utf8');
// (a sloping ground, so heights count too)
const slope = (x, z) => 3 + 0.001 * x - 0.002 * z;
const EYES = [[-1960, -1410], [-2300, -1400], [-1700, -1430], [-2100, -1600], [-1930, -1425]];
const TIMES = [0, 3.7, 61.25, 400.5, 1234.567];

async function gameCrowd(ground) {
  const game = await withoutPage(async () => {
    const T = await import('three');
    const { addCrowd } = await import('../../waterfront/wharf-west/crowd.js');
    return addCrowd(new T.Scene(), ground);
  });
  let parts = [];
  game.figures.put = (key, X, Y, Z, P, color) => parts.push([PARK_SHAPES.indexOf(key), X, Y, Z, P, color]);
  return { game, draw(eye, t) { parts = []; game.draw(eye, t); return parts; } };
}

test('the crowd is crowd.js\'s: the same people, places and poses, part by part as figures.js writes them, at every eye and time', async () => {
  const { game, draw } = await gameCrowd(slope);
  const mine = createJeffersonCrowd({ ground: slope, lazy: false });
  assert.equal(mine.plan.length, game.plan.length);
  assert.equal(mine.plan.length, 84 + 15 + 6, 'the walkers, the queues at the six stands and the sign\'s photographers');
  for (let i = 0; i < mine.plan.length; i++) {
    const a = mine.plan[i], b = game.plan[i];
    assert.deepEqual([a.kind, a.seed, a.m.seed, a.d, a.m.look], [b.kind, b.seed, b.m.seed, b.d, b.m.look], `plan ${i}`);
  }
  let compared = 0, people = 0;
  for (const [x, z] of EYES) for (const t of TIMES) {
    const eye = { x, y: 5, z };
    const want = draw(eye, t);
    mine.step(t, eye);
    const got = mine.parts().filter(Boolean).flat();
    assert.equal(got.length, want.length, `eye ${x},${z} at ${t} s: the parts`);
    for (let i = 0; i < want.length; i++) {
      assert.equal(got[i][0], want[i][0], `part ${i}: its shape`);
      for (let k = 1; k <= 4; k++) assert.deepEqual(got[i][k], want[i][k], `eye ${x},${z} at ${t} s, part ${i}`);
      assert.deepEqual(got[i][5], want[i][5], `part ${i}: its colour`);
      compared++;
    }
    assert.equal(mine.count(), game.count(), 'as many drawn');
    people += mine.count();
  }
  assert.ok(compared > 15000 && people > 500, `${compared} parts of ${people} people compared`);
  // (the app's list: every one of the crowd in the plan's order, each one's shapes and colours as drawn)
  const group = mine.group();
  assert.equal(group.id, JEFFERSON_CROWD.group);
  assert.equal(group.members.length, mine.plan.length);
  const drawn = mine.parts();
  drawn.forEach((p, i) => { if (p) assert.deepEqual(p.map(([shape, , , , , c]) => [shape, ...c]), group.members[i], `member ${i}'s layout`); });
  const packed = mine.packed(new Float64Array(group.members.reduce((n, m) => n + m.length, 0) * PARK_PART));
  assert.ok(packed.some((v) => v !== 0));
});

test('on the headset those beyond 70 m are posed every third frame and beyond 110 m every fifth, standing as last posed between; those nearer every frame', () => {
  const exact = createJeffersonCrowd({ ground: slope, lazy: false }), lazy = createJeffersonCrowd({ ground: slope });
  const history = [];
  let near = 0, held = 0;
  for (let f = 0; f < 40; f++) {
    // (the eye walking east along the street)
    const eye = { x: -2050 + f * 1.5, y: 5, z: -1405 }, t = 100 + f / 60;
    exact.step(t, eye); lazy.step(t, eye);
    history.push(exact.parts());
    const a = exact.parts(), b = lazy.parts();
    for (let i = 0; i < a.length; i++) {
      assert.equal(Boolean(a[i]), Boolean(b[i]), `frame ${f}, ${i}: drawn alike`);
      if (!a[i]) continue;
      const [x, , z] = a[i][0][4], d = Math.hypot(x - eye.x, z - eye.z);
      if (d < JEFFERSON_CROWD.folksM - 2) { assert.deepEqual(b[i], a[i], `frame ${f}, ${i} at ${d.toFixed(1)} m`); near++; continue; }
      const back = history.slice(-5).findIndex((h) => h[i] && JSON.stringify(h[i]) === JSON.stringify(b[i]));
      assert.ok(back >= 0, `frame ${f}, ${i} at ${d.toFixed(1)} m: as posed within the last five frames`);
      if (JSON.stringify(b[i]) !== JSON.stringify(a[i])) held++;
    }
  }
  assert.ok(near > 200 && held > 500, `${near} near poses, ${held} held`);
});

test('the cab driven along the sidewalk into a walker throws them as the crowd\'s tumble throws the game\'s people, and draws them where the fall has them', () => {
  const bridge = createBridge(sliceText);
  bridge.populate(peopleText);
  const core = bridge.core, crowd = core.jeffersonCrowd;
  const p = crowd.plan[2];
  const place = (x, v) => { const [px, pz, h] = streetPoint(x, p.off); core.placeCar({ x: px, y: core.ground(px, pz), z: pz, heading: p.dir > 0 ? h : h + Math.PI, speed: v }); };
  place(-1990, 0);
  bridge.tick(3, 0, 0, 1, 0, 1, 0);
  bridge.events();
  assert.ok(p.entry.wx !== undefined, 'the walker is drawn');
  let best = [Infinity, 0];
  for (let x = STREET.west; x < STREET.east; x += 0.05) { const [a, b] = streetPoint(x, p.off); const d = Math.hypot(a - p.entry.wx, b - p.entry.wz); if (d < best[0]) best = [d, x]; }
  place(best[1] - p.dir * 10, 5);
  bridge.events();
  // (the head's height: the part of the head shape)
  const headOf = (parts) => parts?.find(([shape]) => PARK_SHAPES[shape] === 'head')?.[4][1] ?? NaN;
  const phases = [];
  let low = Infinity, standing = null, thrown = null;
  for (let t = 0; t < 400; t++) {
    bridge.tick(3, 0.25, 0, 0, 0, 0, 0);
    bridge.events();
    const w = p.m.person;
    if (t === 0) {
      assert.ok(w && w.id >= JEFFERSON_CROWD.firstId, 'the walker is a person the car can reach');
      assert.ok(crowd.folks().includes(w), 'among the crowd\'s others');
      standing = headOf(crowd.parts()[2]);
    }
    const phase = w?.fall?.phase ?? null;
    if (phase && phases.at(-1) !== phase) phases.push(phase);
    if (phase && thrown === null) thrown = t;
    const head = headOf(crowd.parts()[2]);
    if (phase === 'lie' || phase === 'land') low = Math.min(low, head);
  }
  assert.ok(thrown !== null && thrown < 120, `thrown at tick ${thrown}`);
  assert.equal(phases[0], 'windup');
  assert.ok(phases.includes('air') && (phases.includes('lie') || phases.includes('land')) && phases.includes('up'), phases.join(' '));
  assert.ok(low < standing - 0.8, `the figure lies on the ground: its head ${low.toFixed(2)} m, standing ${standing.toFixed(2)} m`);
});

test('the drive core lists the crowd as the last park group while any of it is drawn, and the bundle the app runs tells it alike', { timeout: 600_000 }, () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const app = vm.runInContext('FogCityDriveCore.createBridge(sliceText)', context);
  const module = createBridge(sliceText);
  const [x, z, h] = streetPoint(-2020, 3);
  for (const b of [app, module]) {
    assert.equal(b.parkLifeVersion(), 0);
    b.core.placeCar({ x, y: b.core.ground(x, z), z, heading: h, speed: 0 });
  }
  let seen = 0;
  for (let t = 0; t < 120; t++) {
    app.tick(3, 0.2, 0, 0, 0, 0, 0); module.tick(3, 0.2, 0, 0, 0, 0, 0);
    app.events(); module.events();
    assert.equal(app.parkLifeVersion(), module.parkLifeVersion());
    if (t % 20) continue;
    const info = JSON.parse(module.parkLife());
    assert.equal(app.parkLife(), module.parkLife(), `tick ${t}`);
    assert.deepEqual(Array.from(app.parkLifePoses()), Array.from(module.parkLifePoses()), `tick ${t}`);
    const street = info.groups.at(-1);
    assert.equal(street.id, JEFFERSON_CROWD.group, 'the street\'s crowd last');
    assert.equal(street.activity, JEFFERSON_CROWD.activity);
    assert.equal(street.members.length, 105);
    assert.equal(module.parkLifePoses().length, info.groups.reduce((n, g) => n + g.members.reduce((k, m) => k + m.length, 0), 0) * PARK_PART);
    seen++;
  }
  assert.equal(seen, 6);
  assert.ok(module.core.jeffersonCrowd.count() > 60, `${module.core.jeffersonCrowd.count()} of the crowd drawn from the middle of the street`);
});
