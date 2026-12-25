import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { meshGroundHeight } from '../../../src/sim/world.ts';
import { FILES, readPhoneRace } from '../data/read.mjs';
import { FLOW, createFlow } from './traffic-flow.mjs';

const read = (name) => fs.readFileSync(new URL('../data/' + name, import.meta.url)), json = (name) => JSON.parse(read(name));
const data = readPhoneRace({ pack: new Uint8Array(read(FILES[0])), boundary: json(FILES[1]), street: json(FILES[2]), race: json(FILES[3]) });
/** The nearest place of the race's middle line: { s, lat }, lat: metres right of it. */
function near(x, z) {
  const { points, step } = data.race; let best = { d: Infinity };
  for (let i = 0; i < 420; i++) {
    const [ax, az] = points[i], dx = points[i + 1][0] - ax, dz = points[i + 1][1] - az, l = Math.hypot(dx, dz), t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l / l)), ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.hypot(ex, ez);
    if (d < best.d) best = { d, s: (i + t) * step, lat: (ez * dx - ex * dz) / l };
  }
  return best;
}
const line = json('../looks/traffic.json'), ground = (x, z) => meshGroundHeight(data.world, x, z);
const flow = createFlow(line, ground, ['sedan', 'compact-hatch', 'utility-suv']), spot = (car, t) => flow.axles(car, t, new Float32Array(6));

test('the traffic stays on its own roadway, left of the race, and drives the other way', () => {
  assert.ok(flow.cars.length > 40 && flow.cars.length < 140, `${flow.cars.length} cars`);
  let beside = 0;
  for (const car of flow.cars) for (const t of [0, 31, 77]) {
    const [ax, ay, az, bx, by, bz] = spot(car, t), at = near((ax + bx) / 2, (az + bz) / 2);
    assert.ok(Math.abs(ay - ground(ax, az)) < .3 && Math.abs(by - ground(bx, bz)) < .3, 'its wheels are on the road');
    if (at.s < 90 || at.s > 1980) continue;
    beside++;
    assert.ok(at.lat < -11 && at.lat > -58, `${at.lat.toFixed(1)} m beside the race at metre ${at.s.toFixed(0)}`); // (the race's rail is 7.35 m from the middle)
    const u = flow.along(car, t), next = flow.along(car, t + 1); if (next > u && u > 10) { const [cx, , cz] = spot(car, t + 1); assert.ok(near(cx, cz).s < near(ax, az).s, 'south'); }
  }
  assert.ok(beside > 100);
});

test('no tree, lamp or signal stands in a lane', () => {
  const stands = data.world.props.filter((q) => q.kind !== 'sign');
  for (const { way } of new Set(flow.cars.map((car) => car.lane))) for (const q of stands) {
    let least = Infinity; for (let i = 0; i < way.length; i += 3) least = Math.min(least, Math.hypot(way[i] - q.x, way[i + 2] - q.z));
    assert.ok(least > 1.4, `${q.kind} ${q.id} at ${q.x}, ${q.z} stands ${least.toFixed(1)} m from the middle of a lane`);
  }
});

test('in a lane nobody ever meets the car before him', () => {
  for (const lane of new Set(flow.cars.map((car) => car.lane))) {
    const own = flow.cars.filter((car) => car.lane === lane);
    for (const t of [0, 60, 500]) {
      const all = own.map((car) => flow.along(car, t)).sort((a, b) => a - b);
      all.slice(1).forEach((u, i) => assert.ok(u - all[i] > FLOW.apart[0] - .01, `${(u - all[i]).toFixed(1)} m apart`));
    }
  }
});
