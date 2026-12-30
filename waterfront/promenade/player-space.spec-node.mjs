import assert from 'node:assert/strict';
import test from 'node:test';
import { makeCar } from '../../src/sim/car.ts';
import { makeFoot } from '../../src/sim/foot.ts';
import { makePath } from '../../src/sim/roads.ts';
import { DT, stepCrowd } from './crowd.mjs';
import { makeFrame, STRIP_BAND } from './places.mjs';

// Straight sidewalk facing north. The player left the cab several blocks back.
function walk({ speed = 0, y = 0, width = STRIP_BAND, cabX = 500 } = {}) {
  const route = { path: makePath([0,0],[0,-100]), length: 100, street: () => ({ width: 8 }) };
  const frame = makeFrame(route, 0, 100, 1);
  const track = { id: 0, kind: 'strip', frame, band: () => width, runs: [[0,100]], obstacles: [] };
  const w = { id: 0, track: 0, run: 0, mode: 'walk', leader: -1, mate: -1, nextPause: 80,
    x: 5, z: -10, s: 10, u: 1, uPref: 1, v: 1.4, pref: 1.4, heading: 0, dir: 1 };
  const state = { tick: 0, people: [w], tracks: [track], surface: () => 0, curbs: { contact: () => .16 } };
  const player = { ...makeFoot(5,y,-15,Math.PI), speed };
  const car = makeCar(cabX,0,0,0);
  let nearest = Infinity, farthestStep = 0, deviation = 0;
  for (let i = 0; i < 8 / DT; i++) {
    const prev = w.u;
    stepCrowd(state, car, null, 1, undefined, [], player);
    player.z += speed * DT;
    nearest = Math.min(nearest, Math.hypot(player.x - w.x, player.z - w.z));
    deviation = Math.max(deviation, Math.abs(w.u - 1));
    farthestStep = Math.max(farthestStep, Math.abs(w.u - prev));
    assert(w.u >= width[0] && w.u <= width[1]);
  }
  return { nearest, farthestStep, deviation, w };
}

test('walkers pass a stationary or approaching player, then return to their line far from the cab', () => {
  for (const speed of [0, 1.5]) {
    const { nearest, farthestStep, w } = walk({ speed });
    assert(w.s > 19 && Math.abs(w.u - 1) < .1);
    assert(nearest > .65, 'closest approach ' + nearest);
    assert(farthestStep < .8 * DT, 'bounded lateral steps');
  }
});

test('a walker waits or turns on a narrow path instead of crowding the player', () => {
  const { nearest, w } = walk({ width: [.8, 1.2], cabX: 0 });
  assert(nearest > .65 && w.dir === -1);
});

test('a player on a different floor does not block the sidewalk', () => {
  const { deviation, w } = walk({ y: 6, cabX: 0 });
  assert(w.s > 20 && deviation < .05);
});
