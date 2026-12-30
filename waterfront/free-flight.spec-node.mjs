import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { circleBlockedBand, meshGroundHeight } from '../src/sim/world.ts';
import { prepareWorld } from './world.mjs';

globalThis.window ??= { addEventListener() {} };
globalThis.document ??= { addEventListener() {} };
const { createFreeFlight, FLIGHT_CLEAR_M, FLIGHT_FLOOR_M } = await import('./free-flight.js');
const read = (name) => readFileSync(new URL('../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const canvas = { addEventListener() {}, setPointerCapture() {}, clientWidth: 1000, parentElement: { focus() {} } };
const make = () => createFreeFlight({ camera: new T.PerspectiveCamera(), canvas, world, districts: [], roads,
  panel: { hidden: false, querySelector: () => ({ add() {}, value: '' }), querySelectorAll: () => [] } });
/** The camera point is in a wall or a roof (a hair inside the clear air it keeps). */
const inWall = (p) => circleBlockedBand(world, p.x, p.z, FLIGHT_CLEAR_M - .5, p.y - FLIGHT_FLOOR_M + .1, p.y + FLIGHT_FLOOR_M - .1);
const DT = 1 / 30;
/** Flies with keys held; the longest time (s) with less than 1 m of movement, and the frames spent in a wall. */
function hold(flight, keys, seconds) {
  for (const k of keys) flight.key(k, true);
  let still = 0, longest = 0, walls = 0, top = -Infinity;
  for (let i = 0; i < seconds / DT; i++) {
    const { x, y, z } = flight.pose;
    flight.update(DT);
    still = Math.hypot(flight.pose.x - x, flight.pose.y - y, flight.pose.z - z) < .03 ? still + DT : 0;
    longest = Math.max(longest, still); top = Math.max(top, flight.pose.y);
    if (inWall(flight.pose)) walls++;
  }
  for (const k of keys) flight.key(k, false);
  return { longest, walls, top };
}

test('a low flight from the Ferry Building through downtown never enters a building and never gets stuck', () => {
  let climbed = 0;
  for (const keys of [['w'], ['w', 'shift']]) for (let turn = 0; turn < 12; turn++) {
    const flight = make();
    flight.moveTo(-60, 40, -Math.PI / 2 + (turn - 6) * .16);
    flight.pose.y = meshGroundHeight(world, -60, 40) + 12;
    const r = hold(flight, keys, keys.length > 1 ? 8 : 25);
    assert.equal(r.walls, 0, `${keys} heading ${turn}: frames in a wall`);
    assert.ok(r.longest < .2, `${keys} heading ${turn}: stood still for ${r.longest.toFixed(1)} s`);
    if (r.top > 60) climbed++;
  }
  assert.ok(climbed > 4, 'the flights met towers and went over them: ' + climbed);
});

test('the same round trip twice: past the towers, down to land on a street or a roof, up and back', () => {
  const flight = make();
  flight.moveTo(-60, 40, -Math.PI / 2);
  for (let lap = 0; lap < 2; lap++) {
    let walls = hold(flight, ['w'], 20).walls;
    walls += hold(flight, ['q'], 20).walls;
    const down = flight.pose.y;
    walls += hold(flight, ['q'], 1).walls;
    assert.ok(Math.abs(flight.pose.y - down) < .01, 'it has landed');
    assert.ok(hold(flight, ['e'], 1).top > down + 30, 'it takes off again');
    walls += hold(flight, ['s'], 20).walls;
    assert.equal(walls, 0, 'lap ' + lap);
  }
});

test('an aircraft that starts inside a building can leave it', () => {
  const b = world.tiles.flatMap((t) => t.buildings ?? []).find((b) => b.topY - b.baseY > 60);
  const x = b.footprint.reduce((s, p) => s + p[0], 0) / b.footprint.length, z = b.footprint.reduce((s, p) => s + p[1], 0) / b.footprint.length;
  const flight = make();
  flight.moveTo(x, z, 0);
  flight.pose.y = b.baseY + 10;
  hold(flight, ['w'], 10);
  assert.ok(!inWall(flight.pose));
});
