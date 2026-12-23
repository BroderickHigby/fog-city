// The rockets in a race (rockets/index.js) against a stand-in race with the loose-car calls
// (race/loose-cars.mjs: raceCars, release, placeLoose, settle, onTick): a rocket from the player
// blows up the car ahead, which the wreck physics throws, and the race puts it out; a car beside it
// flips and comes back; the player hit by a rival's rocket tumbles.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createRockets } from './index.js';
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

test('a rival fires at the player ahead now and then; the hit lifts his car and starts a roll', () => {
  const race = fakeRace([{ key: 'race:dax', x: 0, z: 40 }]);
  const me = { x: 0, y: 0, z: 0, heading: 0, speed: 0, vy: 0, lateral: 0 };
  const r = createRockets({ race, scene: new T.Scene(), player: () => ({ car: me }), seed: 5 });
  race.setPhase('racing');
  let hit = null;
  race.run(60 * 40, () => { if (hit) return; const out = r.applyToPlayer(me, { roll: 0, pitch: 0, supports: undefined }); if (out.car !== me) hit = out; });
  assert.ok(hit, 'hit within 40 s: ' + JSON.stringify(r.info()));
  assert.ok(hit.car.vy > 3, 'lifted');
});

test('?rockets=0: nothing is made', () => {
  assert.equal(createRockets({ race: fakeRace([]), scene: new T.Scene(), enabled: false }), null);
});
