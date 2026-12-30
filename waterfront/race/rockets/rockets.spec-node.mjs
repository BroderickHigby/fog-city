// The rockets in a race (rockets/index.js) against a stand-in race with the loose-car calls
// (race/loose-cars.mjs: raceCars, release, placeLoose, settle, onTick): a rocket from the player
// blows up the car ahead, which the wreck physics throws, and the race puts it out; a car beside it
// flips and comes back; the player hit by a rival's rocket tumbles.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { clearOf, createRockets } from './index.js';
import { loadEngine } from '../../physics/engine.mjs';

await loadEngine();

function fakeRace(rivals) {
  const fns = [], log = [];
  const cars = new Map(rivals.map((r) => [r.key, { key: r.key, name: r.key, car: { x: r.x, y: 0, z: r.z, heading: 0, speed: r.speed ?? 0, lateral: 0 }, state: 'driving', half: { x: .95, y: .75, z: 2.3 }, mass: 1500, root: new T.Group() }]));
  let phase = 'grid', tick = 0;
  return {
    log, cars,
    onTick: (fn) => fns.push(fn),
    raceCars: () => [...cars.values()],
    release(key, how) { const c = cars.get(key); if (!c || c.state !== 'driving') return null; c.state = 'loose'; log.push(['release', key, how.how]); return c; },
    placeLoose(key, p) { const c = cars.get(key); c.car = { ...c.car, x: p.x, y: p.y, z: p.z, heading: p.heading }; c.placed = (c.placed ?? 0) + 1; c.lastUp = p.up; },
    bump(key, x, z) { const c = cars.get(key); c.bumped = Math.hypot(x, z) + (c.bumped ?? 0); },
    settle(key, how) { const c = cars.get(key); c.state = how === 'out' ? 'out' : 'driving'; log.push(['settle', key, how]); },
    racing: () => phase === 'racing',
    setPhase(p) { phase = p; },
    run(n, each = () => {}) { for (let i = 0; i < n; i++) { tick++; for (const c of cars.values()) if (c.state === 'driving') c.car = { ...c.car, z: c.car.z - c.car.speed / 60 }; for (const f of fns) f({ tick, dt: 1 / 60, phase }); each(i); } },
  };
}

test('the player fires at the car ahead: it explodes, flies, burns and is out; the car beside it flips and comes back', async () => {
  const race = fakeRace([{ key: 'race:dax', x: 0, z: -40 }, { key: 'race:moss', x: 4.2, z: -40 }]);
  let me = { x: 0, y: 0, z: 0, heading: 0, speed: 0 };
  const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: me }), seed: 3 });
  race.run(5); // (grid: the engine loads)
  race.setPhase('racing');
  r.trigger();
  let top = 0;
  race.run(60 * 16, () => { const c = race.cars.get('race:dax'); top = Math.max(top, c.car.y); });
  const info = r.info();
  assert.ok(info.launches >= 1 && info.bursts >= 1, JSON.stringify(info));
  assert.ok(info.exploded >= 1, 'it exploded');
  assert.ok(top > 2, 'thrown up: ' + top.toFixed(2));
  assert.deepEqual(race.log.find((l) => l[1] === 'race:dax' && l[0] === 'settle'), ['settle', 'race:dax', 'out']);
  const moss = race.log.filter((l) => l[1] === 'race:moss');
  assert.ok(moss.some((l) => l[0] === 'release'), 'the car beside it is thrown too');
  assert.deepEqual(moss.find((l) => l[0] === 'settle'), ['settle', 'race:moss', 'back']);
  assert.equal(info.loose.length, 0);
  r.dispose();
});

test('a rival whom a rocket flips has his car back within 6 seconds, however long it slides on its roof (issue 474)', () => {
  const away = [];
  for (const speed of [0, 20, 35]) for (let seed = 1; seed <= 12; seed++) {
    const at = new Map(), race = fakeRace([[0, -40], [4.2, -40], [-3.6, -47], [1, -52]].map(([x, z], i) => ({ key: `race:${i}`, x, z, speed }))), me = { x: 0, y: 0, z: 0, heading: 0, speed };
    const { release, settle } = race; let tick = 0;
    race.release = (key, how) => { const c = release.call(race, key, how); if (c) at.set(key, tick); return c; };
    race.settle = (key, how) => { if (how === 'back') away.push((tick - at.get(key)) / 60); settle.call(race, key, how); };
    const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: me }), seed }); race.run(5); race.setPhase('racing'); r.trigger();
    race.run(60 * 9, () => { tick++; me.z -= speed / 60; }); r.dispose();
  }
  assert.ok(away.length >= 20, `${away.length} flipped`); assert.ok(Math.max(...away) <= 6, `one was away for ${Math.max(...away).toFixed(2)} s; ${away.filter((x) => x > 6).length} of ${away.length} were away for more than 6`);
});

test('a rival fires at the player ahead now and then; the hit lifts his car and starts a roll', () => {
  const race = fakeRace([{ key: 'race:dax', x: 0, z: 40 }]);
  const me = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0, lateral: 0 };
  const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: me }), seed: 5 });
  race.setPhase('racing');
  let hit = null;
  race.run(60 * 240, () => { if (hit) return; const out = r.applyToPlayer(me, { roll: 0, pitch: 0, supports: undefined }); if (out.car !== me) hit = out; });
  assert.ok(hit, 'hit within 4 minutes: ' + JSON.stringify(r.info()));
  assert.ok(hit.car.vy > 3, 'lifted');
});

test('?rockets=0: nothing is made', () => {
  assert.equal(createRockets({ race: fakeRace([]), scene: new T.Scene(), enabled: false }), null);
});

test('a car thrown toward a person on the sidewalk stops short of them', () => {
  const race = fakeRace([{ key: 'race:dax', x: 0, z: -30 }]);
  const me = { x: 0, y: 0, z: 0, heading: 0, speed: 0 };
  const person = { x: 9, z: -30 };
  const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: me }), people: () => [person], seed: 2 });
  race.setPhase('racing');
  // (throw it by hand, sideways at 14 m/s toward the person, as a blast beside it would)
  race.run(1);
  const c = race.raceCars()[0];
  r.info();
  let closest = Infinity;
  // (a burst at the car's left side: the blast throws it right, toward the person, but the person is 9 m off: no confetti rule there)
  const w = r._blast({ key: 'race:dax', outcome: 'flip', kick: { x: 14, y: 4, z: 0 }, spin: { x: 0, y: 0, z: -2 }, by: 'player' });
  assert.ok(w, 'thrown');
  race.run(60 * 6, () => { const p = race.cars.get('race:dax').car; closest = Math.min(closest, Math.hypot(p.x - person.x, p.z - person.z) - .95); });
  assert.ok(closest > 2, 'kept clear of the person: ' + closest.toFixed(2) + ' m');
  assert.ok(c);
});

test('after the race the drawing is given back: no rocket objects stay in the scene', () => {
  const race = fakeRace([{ key: 'race:dax', x: 0, z: -40 }]);
  const me = { x: 0, y: 0, z: 0, heading: 0, speed: 0 };
  const scene = new T.Scene();
  const r = createRockets({ race, scene, player: () => ({ car: me }), seed: 4 });
  race.setPhase('racing');
  r.trigger();
  race.run(30);
  r.frame(1 / 60, 1, new T.Group());
  const during = scene.children.length;
  assert.ok(during > 0, 'drawn in the race');
  race.setPhase('idle');
  race.run(60 * 32);
  r.frame(1 / 60, 1, null);
  assert.ok(scene.children.length < during, 'pools removed: ' + scene.children.length + ' of ' + during);
  assert.equal(scene.children.length, 0);
});

test('the opening race has no rockets (the first loop teaches driving); ?rockets=all arms them there', () => {
  for (const everywhere of [false, true]) {
    const race = fakeRace([{ key: 'race:dax', x: 0, z: -40 }]);
    race.clock = () => ({ courseId: 'opening' });
    const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: { x: 0, y: 0, z: 0, heading: 0, speed: 0 } }), seed: 3, everywhere });
    race.run(5);
    race.setPhase('racing');
    r.trigger();
    race.run(60 * 3);
    assert.equal(r.armed(), everywhere);
    assert.equal(r.info().launches > 0, everywhere, JSON.stringify(r.info()));
    assert.equal(race.log.length > 0, everywhere);
    r.dispose();
  }
});

test('a race without rockets makes nothing to draw them with, frame after frame', () => {
  const race = fakeRace([{ key: 'race:dax', x: 0, z: -40 }]), scene = new T.Scene();
  race.clock = () => ({ courseId: 'opening', raceId: 1 });
  const r = createRockets({ race, scene, player: () => ({ car: { x: 0, y: 0, z: 0, heading: 0, speed: 0 } }), seed: 3 });
  race.setPhase('racing');
  race.run(60, () => { r.frame(1 / 60, 1, null); assert.equal(r.info().view, null); });
  assert.equal(scene.children.length, 0);
  r.dispose();
});

test('the next race starts clean: a wreck of the last one never stands in for a car of the new field', () => {
  let raceId = 1;
  const race = fakeRace([{ key: 'race:dax', x: 0, z: -40 }]);
  race.clock = () => ({ courseId: 'marina', raceId });
  const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: { x: 0, y: 0, z: 0, heading: 0, speed: 0 } }), seed: 3 });
  race.setPhase('racing');
  race.run(5);
  assert.ok(r._blast({ key: 'race:dax', outcome: 'flip', kick: { x: 0, y: 6, z: -4 }, spin: { x: 3, y: 0, z: 0 } }));
  race.run(5);
  assert.deepEqual(r.info().loose, ['race:dax']);
  // (a rematch: straight from the result to a new grid, the same names in new cars)
  raceId = 2; race.setPhase('grid');
  const fresh = race.cars.get('race:dax');
  fresh.state = 'driving'; fresh.placed = 0;
  const settled = race.log.filter(([what]) => what === 'settle').length;
  race.run(5);
  assert.deepEqual(r.info().loose, []);
  assert.equal(fresh.placed, 0, 'the new car is left alone');
  assert.equal(race.log.filter(([what]) => what === 'settle').length, settled);
  r.dispose();
});

test('a thrown car among people on several sides stops; it is never steered at one of them', () => {
  const p = { x: 0, z: 0, vx: 0, vz: -15 };
  const stop = clearOf(p, [{ x: 0, z: -5 }, { x: .5, z: 6 }, { x: -.5, z: 6 }]);
  assert.deepEqual(stop, { steer: true, x: 0, z: 0 });
  const away = clearOf(p, [{ x: 0, z: -5 }]);
  assert.ok(away.steer && away.z > .99, 'one person ahead: it goes back');
  assert.equal(clearOf(p, [{ x: 0, z: 5 }]).steer, false, 'already leaving them');
});

test('a blast on his car is not kept for the next car when he boards a streetcar', () => {
  const race = fakeRace([]);
  let car = { x: 0, y: 0, z: 0, heading: 0, speed: 5, lateral: 0 }, aboard = false;
  const r = createRockets({ race, scene: new T.Scene(), player: () => (aboard ? null : { car }), seed: 3 });
  race.setPhase('racing');
  race.run(2);
  r._blast({ key: 'player', by: 'race:dax', outcome: 'flip', kick: { x: 0, y: 6, z: 0 }, spin: { x: 0, y: 0, z: 3 } });
  assert.ok(r.info().playerHits > 0);
  aboard = true; race.run(2); aboard = false;
  assert.deepEqual(r.applyToPlayer(car, { roll: 0 }).car, car);
  r.dispose();
});

test('a burnt-out wreck stays solid: the player who runs into it loses speed and shoves it', () => {
  const race = fakeRace([{ key: 'race:dax', x: 0, z: -40 }]);
  let me = { x: 60, y: 0, z: 0, heading: 0, speed: 0, lateral: 0 };
  const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: me }), seed: 3 });
  race.setPhase('racing');
  race.run(1);
  r._blast({ key: 'race:dax', by: 'player', outcome: 'explode', kick: { x: 0, y: 5, z: 0 }, spin: { x: 0, y: 0, z: 0 } });
  race.run(60 * 14);
  assert.equal(race.cars.get('race:dax').state, 'out');
  const wreck = { ...race.cars.get('race:dax').car };
  me = { x: wreck.x, y: 0, z: wreck.z + 14, heading: 0, speed: 20, lateral: 0 };
  let contact = null;
  for (let i = 0; i < 60 * 2; i++) {
    me = { ...me, x: me.x + Math.sin(me.heading) * me.speed / 60, z: me.z - Math.cos(me.heading) * me.speed / 60 };
    race.run(1);
    const contacts = [];
    me = r.applyToPlayer(me, { roll: 0 }, contacts).car;
    contact ??= contacts[0] ?? null;
  }
  assert.ok(contact && contact.nz > .8 && contact.speed > 5, 'the springs hear of it: ' + JSON.stringify(contact));
  assert.ok(me.speed < 13, 'he keeps ' + me.speed.toFixed(1));
  assert.ok(race.cars.get('race:dax').car.z < wreck.z - 2, 'the wreck was shoved');
  r.dispose();
});

test('a car thrown on its roof is never drawn under the road: the box is as tall as the drawn car (issue 713)', async () => {
  const { fitBox } = await import('./index.js');
  // (a drawn car 1.9 m tall from its tyres, taller than the race's 1.5 m box: a body and a narrower cabin, as the wreck world's two boxes)
  const root = new T.Group(), body = new T.Mesh(new T.BoxGeometry(1.9, 1.04, 4.4)), cabin = new T.Mesh(new T.BoxGeometry(1.5, .84, 2.3));
  body.position.y = .52; cabin.position.set(0, 1.47, -.1); root.add(body, cabin);
  const half = fitBox(root, { x: .95, y: .75, z: 2.2 }).half;
  assert.ok(Math.abs(half.y - .945) < 1e-3, 'half height ' + half.y);
  assert.deepEqual(fitBox(new T.Group(), { x: 1, y: .75, z: 2 }).half, { x: 1, y: .75, z: 2 }, 'nothing drawn: the race box');
  // (in the wreck world: thrown, it comes to rest on its roof or wheels; the drawn car's lowest point stays at the road)
  const race = fakeRace([{ key: 'race:dax', x: 0, z: -40 }]);
  race.cars.get('race:dax').root = root;
  const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: { x: 0, y: 0, z: 0, heading: 0, speed: 0 } }), seed: 3 });
  race.run(5); race.setPhase('racing');
  assert.ok(r._blast({ key: 'race:dax', outcome: 'flip', kick: { x: 0, y: 6, z: 0 }, spin: { x: 0, y: 0, z: 9 }, struck: false }));
  let lowest = Infinity;
  race.run(60 * 3, (i) => {
    r.frame(1 / 60, 1, null);
    if (i < 60 * 2.5) return;
    root.updateMatrixWorld(true);
    lowest = Math.min(lowest, new T.Box3().setFromObject(root).min.y);
  });
  assert.ok(lowest > -.06, 'lowest point ' + lowest.toFixed(3));
});
