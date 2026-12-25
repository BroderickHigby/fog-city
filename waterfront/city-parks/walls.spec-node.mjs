// The walls of the city parks in the real world: a car that drives at one stops, and the gate at a stair is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeCar, stepCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { roadGround } from '../crossings/streets.mjs';
import { prepareWorld } from '../world.mjs';
import data from './plans.json' with { type: 'json' };
import { parkDrawLift } from './site.mjs';
import { solidAt } from '../promenade/places.mjs';

const tile = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world } = prepareWorld(tile('world.colliders.bin'), JSON.parse(tile('roads.json')), JSON.parse(tile('boundary.json')));

const GAS = { throttle: 1, steer: 0, brake: 0, actions: 0 };

/** How far the car gets past the middle of a wall piece, driven straight at it from 7 m outside with full gas. */
function past([ax, az], [bx, bz], middle) {
  const l = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
  let n = [-(bz - az) / l, (bx - ax) / l];
  if ((middle[0] - mx) * n[0] + (middle[1] - mz) * n[1] < 0) n = n.map((v) => -v);
  let car = makeCar(mx - n[0] * 7, mz - n[1] * 7, Math.atan2(n[0], -n[1]), roadGround(world, mx - n[0] * 7, mz - n[1] * 7));
  let far = -7;
  for (let t = 0; t < 4; t += DT) {
    car = stepCar(world, car, GAS);
    far = Math.max(far, (car.x - mx) * n[0] + (car.z - mz) * n[1]);
  }
  return far;
}

test('a car driven at a park wall from the street stops at it', () => {
  let tried = 0;
  for (const id of ['alta-plaza', 'buena-vista', 'george-sterling']) {
    const plan = data.plans.find((p) => p.id === id), middle = [(plan.x0 + plan.x1) / 2, (plan.z0 + plan.z1) / 2];
    for (const wall of plan.walls.filter((w) => w.edge && w.line.length > 12)) {
      const k = wall.line.length >> 1, d = past(wall.line[k], wall.line[k + 1], middle);
      assert.ok(d > -6.9, `${id}: the car moved`);
      assert.ok(d < 0, `${id}: the car is ${d.toFixed(1)} m past the wall at ${wall.line[k]}`);
      tried++;
    }
  }
  assert.ok(tried >= 6, `${tried} walls`);
});

test('the column and the kiosks of Union Square are solid, and the square between them is open', () => {
  const plan = data.plans.find((p) => p.id === 'union-square'), middle = (r) => r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]);
  for (const hut of plan.huts.filter((h) => h.kind !== 'gone')) assert.ok(solidAt(world, ...middle(hut.ring), 0.3), hut.kind);
  const [cx, cz] = middle(plan.huts.find((h) => h.kind === 'column').ring);
  for (let a = 0; a < 6.28; a += 0.4) for (const r of [9, 14, 19]) assert.ok(!solidAt(world, cx + Math.cos(a) * r, cz + Math.sin(a) * r, 0.5), `${a} ${r}`);
});

test('a car stands on the stone of a square, not a hand above it, and on the street at its edge', () => {
  assert.ok(parkDrawLift(-1181, 842) < 0.03);
  assert.equal(parkDrawLift(-1175, 900), undefined);
  const plan = data.plans.find((p) => p.id === 'union-square'), [[ax, az], [bx, bz]] = plan.map, m = [(ax + bx) / 2, (az + bz) / 2];
  assert.ok(parkDrawLift(m[0] - 0.05, m[1] + 0.2) > 0.12);
});
