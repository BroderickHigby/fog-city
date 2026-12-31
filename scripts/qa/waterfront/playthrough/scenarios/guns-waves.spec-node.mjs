import assert from 'node:assert/strict';
import test from 'node:test';
import { WANT, scenario, wavesOf } from './guns-waves.mjs';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/** One look of robots.page.js: [t, wave, phase, stare, health, down, broken, near, rush, announced, packs, shows]. */
const look = (t, o = {}) => [t, o.wave ?? 1, o.phase ?? 'fight', o.stare ?? 0, o.health ?? 100, o.down ?? 0, o.broken ?? 0, o.near ?? 0, o.rush ?? 0, o.says ?? 0, o.packs ?? 3, o.shows ?? 0];

test('two waves: the robots, the warning, the first hit, the pause, the number on the screen and the packs', () => {
  const looks = [
    look(0, { says: 1, packs: 0 }), look(1, { stare: .1, says: 1, packs: 1 }), look(1.8, { stare: .3, says: 1, packs: 2 }), look(4.4, { rush: 7, packs: 3 }),
    look(6, { health: 91, broken: 4, rush: 7, packs: 4 }), look(9, { broken: 7, phase: 'rest', packs: 3 }), look(14.9, { broken: 7, phase: 'rest' }),
    look(15, { wave: 2, phase: 'change', broken: 7, stare: .03, says: 1, packs: 3 }), look(16.8, { wave: 2, phase: 'change', broken: 8, stare: .03, says: 1 }), // (the number, while people near him change)
    look(19, { wave: 2, broken: 8, stare: .1 }), look(22.5, { wave: 2, broken: 8, rush: 8 }), look(34, { wave: 2, broken: 18, phase: 'rest' }),
  ];
  const seen = [[12, 0, 1, 9, 0], [9200000, 2, 1, 19.6, 1], [9200001, 3, 1, 25, 1], [9200002, 16, 2, 30, 1]];
  assert.deepEqual(wavesOf({ looks, seen }), [
    { wave: 1, robots: 7, warning: 3.4, hit: 5, pause: 6, announced: 1.8, packs: 3, feet: 64 }, // (a person nearby who turns did not come together there)
    { wave: 2, robots: 11, warning: 3.5, hit: null, pause: null, announced: 1.8, packs: 3, feet: 98 },
  ]);
});

test('a hit while people still change comes before every warning', () => {
  const [w] = wavesOf({ looks: [look(0, { phase: 'change', says: 1 }), look(1, { phase: 'change', health: 90 }), look(2, { stare: .1, health: 90 }), look(5.5, { rush: 7, health: 90 })], seen: [] });
  assert.deepEqual([w.hit, w.warning, w.announced], [0, 3.5, 0]);
});

test('a wave that he lost has no number of robots, one without a warning says 0, and one in which no robot ran says nothing', () => {
  const [w] = wavesOf({ looks: [look(0), look(1, { rush: 6 }), look(2, { health: 50 }), look(9, { broken: 4, packs: 3 }), look(10, { phase: 'off', broken: 4, packs: 0 })], seen: [] });
  assert.deepEqual([w.robots, w.warning, w.hit, w.pause, w.feet, w.packs], [null, 0, 0, null, null, 3]); // (the packs go away with the fight)
  const [still] = wavesOf({ looks: [look(0), look(1, { stare: .1 }), look(3, { stare: .6, broken: 6 }), look(3.5, { broken: 11, phase: 'rest' })], seen: [] });
  assert.deepEqual([still.robots, still.warning, still.hit], [11, null, null]);
});

test('people on the street who meet a shot are beaten robots too, but not of the wave', () => {
  const waves = wavesOf({ looks: [
    look(0), look(5, { broken: 11, shows: 4, phase: 'rest' }), look(11, { wave: 2, phase: 'change', broken: 12, shows: 5 }), look(30, { wave: 2, broken: 32, shows: 14, phase: 'rest' }),
    look(36, { wave: 3, phase: 'change', broken: 32, shows: 14 }), look(60, { wave: 3, broken: 49, shows: 16, phase: 'rest' }),
  ], seen: [] });
  assert.deepEqual(waves.map((w) => w.robots), [7, 11, 15]);
});

test('the robot asks for what the tasks ask for', () => {
  assert.deepEqual({ ...WANT }, { waves: 5, warning: 3, pause: [5, 10], feet: 60, announced: 2, packs: 3, fill: .5, hands: 1, words: 8 });
  assert.equal(scenario.task, '#461');
});

test('help in a wave moves only those who hunt him: one who turns back into a person is of no wave any more, and stays one', () => {
  const at = (id, phase, x) => ({ id, phase, x, z: 0 }), moved = [], hurt = [];
  const robots = [at(1, 'hunt', 2), at(2, 'aim', -3), at(3, 'back', 4), at(4, 'home', 5), at(5, 'down', 6), at(6, 'hunt', 40)];
  const pt = {}, window = { __waterfront: { info: () => ({ onFoot: { x: 0, z: 0 } }), guns: { info: () => ({ health: 30 }), robots: () => robots, hurt: (n) => hurt.push(n), move: (id, x) => moved.push([id, x]) } } };
  vm.runInNewContext(readFileSync(new URL('../robots.page.js', import.meta.url), 'utf8'), { pt, window });
  assert.equal(pt.robots.rescue(12), 2);
  assert.deepEqual(moved, [[1, 30], [2, -30]]);
  assert.deepEqual(hurt, [-70]);
});
