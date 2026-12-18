// LC_ALL=C node --test waterfront/race/swap.spec-node.mjs
// The car swap (drive notes 2026-11-29, second pass): the player takes Dax's car; Dax runs to the
// player's taxi, gets in, races on in it and can win in it; the money settles at the line as the
// stake card says.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { COURSE, finishMetre, crossed } from './course.mjs';
import { SWAP, createSwap, stepSwap, taxiDoor, resultLine } from './swap.mjs';
import { createDax, stepDax } from './rival-driver.mjs';
import { RACE_TUNES } from './tune.mjs';
import { BOOST } from './boost.mjs';
import { createRaceState, stepRace, startNow, HZ, STAKE_CENTS } from './state.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { makeCar } from '../../src/sim/car.ts';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const { world, route } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const finish = finishMetre(route);
const ground = (x, z) => roadGround(world, x, z);
const targetOffset = (s) => route.lane(s) - (route.street(s).oneway ? COURSE.slot : 2.4);
const dt = 1 / HZ;

/** A race reducer state in the race (a button start, the grid, the count, Go). */
function racingState() {
  let s = startNow(createRaceState(), null).state;
  for (let i = 0; i < 60 * 30 && s.phase !== 'racing'; i++) s = stepRace(s, { gridReady: true, driving: true }).state;
  assert.equal(s.phase, 'racing');
  return s;
}

test('he runs to the taxi\'s driver door, gets in and is in it by the time the run takes', () => {
  const p = route.at(5500, targetOffset(5500)), taxi = { ...makeCar(p.x, p.z, p.heading, 0) };
  const door = taxiDoor(taxi);
  // (the door is on the taxi's left, beside the front seat)
  const fx = Math.sin(taxi.heading), fz = -Math.cos(taxi.heading), rx = -fz, rz = fx;
  assert.ok((door.x - taxi.x) * rx + (door.z - taxi.z) * rz < -1.5, 'on its left');
  const from = { x: p.x + fx * 14, z: p.z + fz * 14 };
  let sw = createSwap(from, taxi), t = 0, boarded = false;
  const eta = sw.eta;
  assert.ok(Math.abs(eta - (SWAP.getUp + (Math.hypot(door.x - from.x, door.z - from.z) - SWAP.near) / SWAP.run + SWAP.board)) < 1e-9);
  for (; t < 30 && !boarded; t += dt) ({ swap: sw, boarded } = stepSwap(sw, { dt }));
  assert.ok(boarded && Math.abs(t - eta) < 3 * dt, 'in at ' + t.toFixed(2) + ' s, eta ' + eta.toFixed(2));
  assert.equal(sw.phase, 'in');
  // a drawn runner that never gets there: he is in by SWAP.most all the same (no waiting for ever)
  sw = createSwap(from, taxi); boarded = false; t = 0;
  for (; t < 30 && !boarded; t += dt) ({ swap: sw, boarded } = stepSwap(sw, { dt, runner: from }));
  assert.ok(boarded && t <= SWAP.most + 2 * dt, 'in by ' + t.toFixed(2));
  // no taxi parked: he is out of the race
  sw = createSwap(from, null);
  for (let i = 0; i < 60 * 20; i++) assert.equal(stepSwap(sw, { dt }).boarded, false);
});

test('in the taxi he races on to the line and can win in it; the money settles there as the card says', () => {
  // (taken from him at metre 5,500, every gate passed; the taxi parked in the lane 10 m back)
  const s0 = 5490, p = route.at(s0, targetOffset(s0)), taxi = { ...makeCar(p.x, p.z, p.heading, ground(p.x, p.z)) };
  const tune = { ...RACE_TUNES.taxi, boostCeiling: RACE_TUNES.taxi.boostCeiling ?? BOOST.ceiling.taxi };
  let d = createDax(route, { car: taxi, tune, progress: { s: 5500, best: 5500, gate: COURSE.gates.length, back: 0, dist: 0 }, seed: 9, ground });
  assert.equal(d.tune, tune);
  let t = 0;
  for (; t < 60 && !crossed(d.progress, finish); t += dt) {
    d = stepDax(d, { route, world, dt, racing: true, pace: 1, finish, leadS: -5, player: null, people: [], targetOffset, cells: [], obstacles: [], ground }).dax;
  }
  assert.ok(crossed(d.progress, finish), 'he crossed the line in the taxi: ' + d.progress.best.toFixed(0));
  assert.ok(t < 30, (finish - 5490).toFixed(0) + ' m in ' + t.toFixed(1) + ' s');
  assert.equal(d.resets, 0);
  // the race reducer: whoever crosses first wins the stake, in whichever car
  const lost = stepRace(racingState(), { player: 5400, dax: finish + 1, finished: 'dax' });
  const e = lost.events.find((x) => x.type === 'finish');
  assert.deepEqual([e.winner, e.deltaCents], ['dax', -STAKE_CENTS]);
  assert.equal(resultLine({ won: false, how: e.how, playerInDaxCar: true, daxInTaxi: true }), 'Dax won in your taxi. You lose $1,000.');
  const won = stepRace(racingState(), { player: finish + 1, dax: 5800, finished: 'player' }).events.find((x) => x.type === 'finish');
  assert.deepEqual([won.winner, won.deltaCents], ['player', STAKE_CENTS]);
  assert.equal(resultLine({ won: true, how: won.how, playerInDaxCar: true, daxInTaxi: true }), 'You won in Dax\'s car. Dax pays $1,000.');
  // (and the plain lines are as before)
  assert.equal(resultLine({ won: true }), 'You won. Dax pays $1,000.');
  assert.equal(resultLine({ won: false }), 'Dax won. You lose $1,000.');
  assert.equal(resultLine({ won: false, how: 'forfeit' }), 'You left the race. You lose $1,000.');
});
