// The highway from the Golden Gate Bridge (issue 584): real grades, room at every crossing, nothing in a
// lane, and a car that drives each line from end to end.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { runSteps } from '../air-perf/steps.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { CAR, makeCar, stepCar } from '../../src/sim/car.ts';
import { NEUTRAL_INPUT } from '../../src/sim/contract.ts';
import { blocksBand, circleBlocked, meshGroundHeight, nearbyBuildings, pointInPolygon, surfaceHeight } from '../../src/sim/world.ts';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { LIMIT } from '../city-surfaces/road-level.mjs';
import { DECK, TUNNEL, highwayLevel, highwayLines, highwayWalls, onLevel } from './index.mjs';
import { lineCrossings, openEdges, shape, streetCrossings } from './check.mjs';
import { LINES } from './lines.mjs';
import { PLAZA_HOUSES } from './plaza-houses.mjs';
import { highwaySteps } from './view.js';
import { CLEAR_M, DECK_M, DIPS, PLAN } from './plan.mjs';

const { world, roads } = await loadRaceCity(), lines = highwayLines(), ground = (x, z) => meshGroundHeight(world, x, z);
const plan = new Map(PLAN.map(l => [l.id, l]));

test('grades are those of a real highway, with no kink', () => {
  for (const line of lines) {
    const s = shape(line), most = plan.get(line.id).ground ? .125 : plan.get(line.id).main ? .055 : .07;
    assert.ok(s.steep <= most, `${line.id}: ${(s.steep * 100).toFixed(1)}% at ${s.at} m`);
    assert.ok(s.bend <= (plan.get(line.id).ground ? .03 : .016), `${line.id}: the grade changes ${(s.bend * 100).toFixed(1)}% in 10 m at ${s.atBend} m`);
  }
});

test('where two lines cross, one passes over the other or they are one road', () => {
  const found = lineCrossings(lines), over = found.filter(c => Math.abs(c.over) > 1);
  assert.ok(over.length >= 6, 'the interchange has its levels');
  for (const c of found) assert.ok(Math.abs(c.over) < .3 || Math.abs(c.over) >= CLEAR_M + DECK_M - .3, `${c.a} and ${c.b} at ${Math.round(c.x)}, ${Math.round(c.z)}: ${c.over.toFixed(1)} m apart`);
});

test('every street that crosses has room under the deck or ground over the tunnel', () => {
  const streets = roads.edges.filter(e => !['freeway', 'ramp', 'stairs'].includes(e.kind) && !/Tunnel/.test(e.name ?? ''));
  const found = streetCrossings(lines, streets, ground).filter(c => { const at = lines.find(l => l.id === c.line).at; return c.i > 1 && c.i < at.length - 1; });
  assert.ok(found.length > 30);
  for (const c of found) assert.ok(c.kind === TUNNEL ? c.over < -4.9 : c.kind === DECK && c.over >= CLEAR_M + DECK_M - .3, `${c.name} under ${c.line}: ${c.over.toFixed(1)} m, kind ${c.kind}`);
});

const across = (at, i, off) => { const a = at[Math.max(0, i - 1)], b = at[Math.min(at.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [at[i][0] - (b[1] - a[1]) / l * off, at[i][1] + (b[0] - a[0]) / l * off]; };

test('no wall, house or fold in a lane, and the ground stays off the road', () => {
  const bad = [];
  for (const { id, at } of lines) at.forEach((p, i) => {
    if (id === 'south' && i < 2 || id === 'north' && i > at.length - 3) return; // (the bridge begins there)
    for (let off = -p[3] + .8; off <= p[4] - .8; off += 1.4) {
      const [x, z] = across(at, i, off), y = p[2], stand = surfaceHeight(world, x, z, y);
      if (Math.abs(stand - y) > .25) bad.push(`${id} ${i * 5} m: stands at ${stand.toFixed(2)}, not ${y}`);
      const g = ground(x, z);
      if (p[8] !== TUNNEL && g > y + .14 /* the asphalt is drawn .15 over the driven height */) bad.push(`${id} ${i * 5} m, ${off.toFixed(1)}: ground ${(g - y).toFixed(2)} m over the road`);
      for (const b of nearbyBuildings(world, x, z, 1)) if (!b.id.startsWith('game-gate') && blocksBand(b, y + .5, y + CAR.bodyHeight) && pointInPolygon(x, z, b.footprint)) bad.push(`${id} ${i * 5} m, ${off.toFixed(1)}: ${b.id}`);
    }
  });
  assert.deepEqual(bad.slice(0, 20), [], bad.length + ' faults');
});

test('the road is level from edge to edge, as every street is (../city-surfaces/road-level.mjs)', () => {
  const seams = [];
  for (const { id, at } of lines) for (let i = 1; i < at.length - 1; i++) {
    const [, , y, left, right] = at[i], [ax, az] = across(at, i, 0), [bx, bz] = across(at, i, 1), dx = bz - az, dz = ax - bx;
    const level = off => { const [x, z] = across(at, i, off); return [0, -1, 1].map(s => surfaceHeight(world, x + dx * s, z + dz * s, y + .1)); };
    const a = -left + .3, wide = left + right - .6, h = Array.from({ length: 13 }, (_, k) => level(a + wide * k / 12));
    const tilt = Math.abs(h[12][0] - h[0][0]) / wide, ridge = Math.max(...h.map(([q], k) => Math.abs(q - h[0][0] - (h[12][0] - h[0][0]) * k / 12)));
    const bump = Math.max(...h.slice(2, 11).map(([q, back, on]) => Math.abs(q - (back + on) / 2)));
    if (tilt > LIMIT.tilt || ridge > LIMIT.ridge || bump > LIMIT.bump) seams.push(`${id} ${i * 5} m: ${tilt.toFixed(3)} tilt, ${ridge.toFixed(2)} m ridge, ${bump.toFixed(3)} m bump`);
    assert.ok(ridge < .3 && bump < .15, seams.at(-1));
  }
  // (what is left lies at the point where a ramp joins or leaves, under the painted island)
  assert.ok(seams.length <= 12, seams.length + ' of them:\n' + seams.join('\n'));
});

test('a car takes each line end to end, at speed, without a jolt or a touch', () => {
  for (const { id, at } of lines) {
    if (/-entry$/.test(id) && id !== 'marina-entry') continue; // (the bridge is closed: the game's gate stands 14 m into these two)
    const goal = plan.get(id).main || /^one-(south|north)$/.test(id) ? 24 : 15.6; // 54 and 35 mph
    // (the game's gate at the bridge closes the highway to the north of it)
    const from = id === 'south' ? 22 : 0, first = at[from], next = at[from + 1], last = at.length - 1 - (id === 'north' ? 32 : 0);
    let car = makeCar(first[0], first[1], Math.atan2(next[0] - first[0], first[1] - next[1]), first[2]), i = from, worst = 0, where = '', before = null, ticks = 0;
    while (i < last - 2 && ticks++ < 60 * 400) {
      while (i < last && Math.hypot(at[i][0] - car.x, at[i][1] - car.z) < 9 + Math.abs(car.speed) * .35) i++;
      const want = Math.atan2(at[i][0] - car.x, car.z - at[i][1]), off = Math.atan2(Math.sin(want - car.heading), Math.cos(want - car.heading));
      const hits = [];
      car = stepCar(world, car, { ...NEUTRAL_INPUT, steer: Math.max(-1, Math.min(1, off * 3)), throttle: car.speed < goal ? .8 : 0 }, [], 1, hits);
      // how far from this line's own height, and how fast the climb rate changes
      const y = highwayLevel(car.x, car.z, car.y, -99);
      assert.ok(Math.abs(y - car.y) < .4, `${id}: left the road at ${Math.round(car.x)}, ${Math.round(car.z)} (${car.y.toFixed(1)}, road ${y.toFixed(1)})`);
      const jolt = before ? Math.abs((car.y - before.y) - before.rate) * 60 : 0;
      if (jolt > worst) { worst = jolt; where = `${Math.round(car.x)}, ${Math.round(car.z)}`; }
      before = { y: car.y, rate: before ? car.y - before.y : 0 };
    }
    assert.ok(i >= last - 2, `${id}: arrives (stopped at ${Math.round(car.x)}, ${Math.round(car.z)}, ${car.speed.toFixed(1)} m/s)`);
    assert.ok(Math.abs(car.speed) > goal * .7, `${id}: keeps its speed`);
    assert.ok(worst < 1.5 /* 2.5 cm in one step */, `${id}: a jolt of ${worst.toFixed(2)} m/s at ${where}`);
  }
});

test('streets under and over the highway stay where they were', () => {
  // On the hill over a tunnel, and on the street under the viaduct, a car stands on the ground.
  for (const { id, at } of lines) for (let i = 4; i < at.length - 4; i += 6) {
    const p = at[i], g = ground(p[0], p[1]);
    if (p[8] === TUNNEL && [-2, 2].every(k => at[i + k][8] === TUNNEL)) { assert.ok(g > p[2] + 5, `${id} ${i * 5} m: hill over the tunnel`); assert.equal(surfaceHeight(world, p[0], p[1], g), g); }
    if (p[8] === DECK && p[2] - g > 4.5) assert.ok(surfaceHeight(world, p[0], p[1], g) < p[2] - 3, `${id} ${i * 5} m: ground under the deck`);
  }
  // Nothing of a tunnel stands in the way up on the hill: a race starts on Lincoln Boulevard over one.
  const mine = new Set(highwayWalls().map(b => b.id));
  for (const { id, at } of lines) at.forEach((p, i) => {
    if (p[8] !== TUNNEL || i % 2) return;
    for (const off of [-p[3] - .2, 0, p[4] + .2]) {
      const [x, z] = across(at, i, off);
      if (ground(x, z) > p[2] + 5 && !nearbyBuildings(world, x, z, 3).some(b => !mine.has(b.id))) assert.equal(circleBlocked(world, x, z, 1), false, `${id} ${i * 5} m: a wall up on the hill`);
    }
  });
  assert.ok(DIPS.length);
});

test('what stands on Lincoln Boulevard does not stop a car on the ramp above it, nor the other way', () => {
  const p = lines.find(l => l.id === 'to-one').at[22], street = { x: p[0], z: p[1] }, up = onLevel({ x: p[0], y: p[2], z: p[1] }, ground);
  assert.ok(p[2] - ground(p[0], p[1]) > 4, 'the ramp is a bridge here');
  assert.equal(up(street), false);
  assert.equal(up({ ...street, y: p[2] }), true, 'a car on the bridge does');
  assert.equal(onLevel({ ...street, y: ground(p[0], p[1]) }, ground), null, 'the street has all of its things');
  assert.equal(onLevel({ x: 0, y: 3, z: 0 }, ground), null);
});

test('from Marina Boulevard the whole highway is a dozen draws, and near it nothing is missing', () => {
  const view = runSteps(highwaySteps(new THREE.Scene(), world, { asphalt: new THREE.MeshStandardMaterial() })), camera = new THREE.PerspectiveCamera(60, 1.6, .1, 6000);
  const shown = (x, z, heading) => {
    view.update({ x, z }); view.root.updateMatrixWorld(true);
    camera.position.set(x, 6, z); camera.lookAt(x + Math.sin(heading) * 100, 6, z - Math.cos(heading) * 100); camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), meshes = [];
    view.root.traverseVisible(o => { if (o.isMesh && frustum.intersectsObject(o)) meshes.push(o.name); });
    return meshes;
  };
  assert.ok(shown(-3900, -1190, 4.6).length <= 14, shown(-3900, -1190, 4.6).join(', '));
  const [x, z] = LINES[0].at[20];
  assert.deepEqual([...new Set(shown(x, z, 0).concat(shown(x, z, Math.PI)))].filter(n => /lane-paint|concrete/.test(n)).length, 2);
});

test('no edge is left open: a barrier stands on it, or another road goes on beside it', () => {
  assert.deepEqual(openEdges(lines, plan).map(o => `${o.line} ${o.i} ${o.side < 0 ? 'left' : 'right'}`), []);
});

test('a house of the survey that stands across a lane is taken out of the picture too, near and far', () => {
  const pack = decodeColliderPack(new Uint8Array(readFileSync(new URL('../../public/tiles/sf/world.colliders.bin', import.meta.url))));
  const found = new Map();
  for (const tile of pack.tiles.values()) for (const b of tile.buildings) {
    if (!b.footprint.some(([x, z]) => x > -7600 && x < -4600 && z > -1900 && z < 1100)) continue;
    for (const { at } of lines) for (let i = 1; i < at.length; i++) {
      const [ax, az] = at[i - 1], [x, z, y, left, right] = at[i], l = Math.hypot(x - ax, z - az), dx = (x - ax) / l, dz = (z - az) / l;
      if (y > b.topY || y + CLEAR_M < b.baseY) continue; // (a deck over a roof, a tunnel under a house)
      for (let off = -left; off <= right; off += .5) if (pointInPolygon(x - dz * off, z + dx * off, b.footprint)) found.set(b.id, b);
    }
  }
  assert.ok(found.size, 'the survey has the block at the toll plaza');
  for (const [id, b] of found) assert.deepEqual(PLAZA_HOUSES.find(h => h.id === id), b);
  // The city draws none of `replacedBuildings`, from the first frame on: the driving copy of the world has lost them by then.
  assert.match(readFileSync(new URL('../main.js', import.meta.url), 'utf8'), /replacedBuildings: replacedBuildings\.concat\(PLAZA_HOUSES,/);
});
