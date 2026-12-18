// Lively fares on the real crowd (promenade/crowd.mjs with { lively: true }): the rider runs to the
// stopped cab, jumps in faster than the plain rider and hops out faster; the plain crowd is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareWorld } from '../world.mjs';
import { makeCurbs } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { spawnCab, startFare, DT } from '../journey.mjs';
import { propsFromStreetDetail } from '../../src/sim/props.ts';
import { makeCar } from '../../src/sim/car.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { createCrowd, stepCrowd } from '../promenade/crowd.mjs';
import { BOARD, ALIGHT } from '../boarding/script.mjs';
import { LIVELY } from './pace.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url));
const json = (f) => JSON.parse(read(f));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
world.props = propsFromStreetDetail({ furniture: json('street-furniture.json'), trees: json('street-trees.json'), signs: json('street-signs.json') });
const curbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });

function ride(lively) {
  const state = createCrowd(route, world, curbs, { density: .0001, lively });
  let fare = startFare(route, 24);
  stepCrowd(state, { ...spawnCab(world, route, 24), speed: 0 }, fare);
  const p = state.passenger, at = fare.pickup;
  let car = { ...makeCar(at.x, at.z, at.heading, meshGroundHeight(world, at.x, at.z)), speed: 0 };
  let top = 0, approach = 0, boarding = 0, exiting = 0, waitedToGo = 0;
  for (let t = 0; t < 60 * 16; t++) {
    if (p.state === 'approaching') { approach += DT; top = Math.max(top, p.v); }
    if (p.state === 'boarding') boarding += DT;
    if ((p.state === 'waiting' || p.state === 'hailing') && approach === 0) waitedToGo += DT;
    if (p.state === 'boarded') fare = { ...fare, phase: 'drop' };
    stepCrowd(state, car, fare);
  }
  assert.equal(p.state, 'boarded');
  const drop = fare.drop;
  car = { ...makeCar(drop.x, drop.z, drop.heading, meshGroundHeight(world, drop.x, drop.z)), speed: 0 };
  fare = { ...fare, phase: 'complete' };
  for (let t = 0; t < 60 * 16; t++) { if (p.state === 'exiting') exiting += DT; stepCrowd(state, car, fare); }
  assert.ok(p.state === 'walking-off' || p.state === 'gone', p.state);
  return { top, approach, boarding, exiting, waitedToGo };
}

test('the lively rider runs, jumps in and hops out; the plain rider walks as before', () => {
  const plain = ride(false), lively = ride(true);
  if (process.env.SHOW) console.log(plain, lively);
  assert.ok(plain.top <= 1.25 + 1e-9, 'plain walk ' + plain.top);
  assert.ok(Math.abs(plain.boarding - BOARD.duration / BOARD.playbackRate) < DT * 2, 'plain boarding unchanged');
  assert.ok(Math.abs(plain.exiting - ALIGHT.duration / ALIGHT.playbackRate) < DT * 2, 'plain exit unchanged');
  assert.ok(Math.abs(lively.boarding - BOARD.duration / BOARD.playbackRate / LIVELY.board) < DT * 2, 'jumps in ' + lively.boarding.toFixed(2) + ' s');
  assert.ok(Math.abs(lively.exiting - ALIGHT.duration / ALIGHT.playbackRate / LIVELY.exit) < DT * 2, 'hops out ' + lively.exiting.toFixed(2) + ' s');
  assert.ok(lively.waitedToGo < plain.waitedToGo, 'sets off sooner');
  // (a short pick-up walk may not reach the full run; it must still be quicker than the walk)
  assert.ok(lively.top > 1.6, 'runs: top speed ' + lively.top.toFixed(2) + ' m/s');
  assert.ok(lively.approach < plain.approach, 'reaches the door sooner: ' + lively.approach.toFixed(2) + ' s against ' + plain.approach.toFixed(2));
});
