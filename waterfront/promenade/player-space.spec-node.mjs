import assert from 'node:assert/strict';
import test from 'node:test';
import { makeCar } from '../../src/sim/car.ts';
import { makeFoot } from '../../src/sim/foot.ts';
import { makePath } from '../../src/sim/roads.ts';
import { DT, stepCrowd } from './crowd.mjs';
import { makeFrame, STRIP_BAND } from './places.mjs';
import { aroundPlayer, BODIES, slidePast } from './walk-around.mjs';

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

/** The path point goes straight past (or through) a player at (across, 0); what comes back is where the walker is drawn. */
function past({ from = -3, v = 1.4, across = 0, speed = 0, y = 0 }) {
  const w = {}, out = [], player = { x: across, y, z: 0, speed };
  for (let at = from; at < 4; at += v * DT) { Object.assign(w, { x: 0, z: at, v }); aroundPlayer(w, player, 0, 1, 0, DT); out.push({ x: w.x, z: w.z, d: Math.hypot(w.x - across, w.z) }); }
  return out;
}
test('whoever is on a crossing goes round a player who stands there', () => {
  for (const across of [-.3, 0, .05, .4]) for (const v of [.9, 1.4, 3]) for (const from of [-3, -1.9]) {
    const way = past({ across, v, from }), nearest = Math.min(...way.map((p) => p.d));
    assert(nearest > .5, `closest ${nearest.toFixed(2)} at ${across} m across, ${v} m/s, from ${from}`);
    for (let i = 1; i < way.length; i++) assert(Math.abs(way[i].x - way[i - 1].x) <= Math.max(1.7, v * 1.1) * DT + 1e-9, 'no jump to the side');
    assert(Math.abs(way.at(-1).x) < .02, 'back on their own line');
  }
});
test('nobody makes room for a player who is beside the way, on another floor or runs (they step aside then)', () => {
  for (const o of [{ across: BODIES + .05 }, { y: 4 }, { speed: 4 }]) assert(past(o).every((p) => p.x === 0));
});

test('the crowd itself: a walker who crosses a street goes round a player who stands on the crosswalk', () => {
  const route = { path: makePath([0,0],[0,-100]), length: 100, street: () => ({ width: 8 }) };
  const track = { id: 0, kind: 'strip', frame: makeFrame(route, 0, 100, 1), band: () => STRIP_BAND, runs: [[0,40],[50,100]], obstacles: [] };
  const w = { id: 0, track: 0, run: 0, mode: 'cross', leader: -1, mate: -1, nextPause: 80, x: 5, z: -40, s: 40, u: 1, uPref: 1, v: 1.4, pref: 1.4, heading: 0, dir: 1,
    crossing: { ax: 5, az: -40, bx: 5, bz: -50, len: 10, t: 0, toRun: 1, toS: 50 } };
  const state = { tick: 0, people: [w], tracks: [track], surface: () => 0, traffic: [], stats: { waits: 0 }, curbs: { contact: () => .16 } };
  const player = { ...makeFoot(5, 0, -45, Math.PI), speed: 0 }, car = makeCar(500, 0, 0, 0);
  let nearest = Infinity;
  for (let i = 0; i < 9 / DT; i++) { stepCrowd(state, car, null, 1, undefined, [], player); nearest = Math.min(nearest, Math.hypot(w.x - 5, w.z + 45)); }
  assert(w.mode === 'walk' && w.s > 50, 'he got across');
  assert(nearest > .5, 'closest ' + nearest);
});

test('somebody who stood a step in front of the player walks on round them, not through them, whichever way they face', () => {
  for (const dir of [1, -1]) for (const across of [-.5, -.2, 0, .1, .4]) for (const gap of [.75, 1.2, 1.9]) {
    const route = { path: makePath([0,0],[0,-100]), length: 100, street: () => ({ width: 8 }) };
    const track = { id: 0, kind: 'strip', frame: makeFrame(route, 0, 100, 1), band: () => STRIP_BAND, runs: [[0,100]], obstacles: [] };
    const w = { id: 0, track: 0, run: 0, mode: 'walk', leader: -1, mate: -1, nextPause: 80, x: 5, z: -40, s: 40, u: 1, uPref: 1, v: 0, pref: 1.4, heading: dir > 0 ? 0 : Math.PI, dir };
    const state = { tick: 0, people: [w], tracks: [track], surface: () => 0, traffic: [], stats: { waits: 0 }, curbs: { contact: () => .16 } };
    const player = { ...makeFoot(5 + across, 0, -40 - dir * gap, 0), speed: 0 }, car = makeCar(500, 0, 0, 0);
    let nearest = Infinity;
    for (let i = 0; i < 12 / DT; i++) { const x = w.x, z = w.z; stepCrowd(state, car, null, 1, undefined, [], player); nearest = Math.min(nearest, Math.hypot(w.x - player.x, w.z - player.z)); assert(Math.hypot(w.x - x, w.z - z) < 2.2 * DT, 'no jump'); }
    assert(nearest > .65, `closest ${nearest.toFixed(2)} (dir ${dir}, ${across} m across, ${gap} m ahead)`);
    assert(Math.abs(w.s - 40) > 4, `stands there for good (dir ${dir}, ${across}, ${gap}): ${w.s}, ${w.mode}`); // (past the player, or back the way they came)
  }
});

test('somebody who walks straight at a goal slides past the player, and waits while the player stands on the goal', () => {
  for (const across of [-.5, 0, .3]) {
    const w = { x: 0, z: 0, v: 1.3 }, goal = { x: 0, z: 8 }, player = { x: across, z: 3, speed: 0 };
    let nearest = 9, t = 0;
    for (; t < 20 && Math.hypot(goal.x - w.x, goal.z - w.z) > .05; t += DT) {
      const x0 = w.x, z0 = w.z, d = Math.hypot(goal.x - x0, goal.z - z0);
      w.x += (goal.x - x0) / d * 1.3 * DT; w.z += (goal.z - z0) / d * 1.3 * DT;
      slidePast(w, player, x0, z0, goal, DT);
      nearest = Math.min(nearest, Math.hypot(w.x - player.x, w.z - player.z));
    }
    assert(t < 12, 'gets there'); assert(nearest > .65, 'closest ' + nearest);
  }
  const w = { x: 0, z: 2.29, v: 1.3 };
  assert.equal(slidePast(w, { x: 0, z: 3, speed: 0 }, 0, 2.27, { x: 0, z: 3.2 }, DT), true);
  assert.deepEqual([w.x, w.z, w.v], [0, 2.27, 0]);
});
