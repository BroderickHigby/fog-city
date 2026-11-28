import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pointInPolygon } from '../../../src/sim/world.ts';
import { makeCar } from '../../../src/sim/car.ts';
import { restingSuspension } from '../../suspension.mjs';
import { prepareWorld } from '../../world.mjs';
import { FORT_MASON_VIEWS, fortMasonStart } from './spawns.mjs';
import sites from './surfaces.json' with { type: 'json' };
import paved from './paths.json' with { type: 'json' };
import clearance from './turf.json' with { type: 'json' };

const tiles = (name) => fs.readFileSync(new URL('../../../public/tiles/sf/' + name, import.meta.url));
const json = (name) => JSON.parse(tiles(name + '.json'));
const { world, route, roads } = prepareWorld(tiles('world.colliders.bin'), json('roads'), json('boundary'));
const site = sites[0];
const meadow = (x, z) => site.areas.some((a) => pointInPolygon(x, z, a.ring));

/**
 * The shared driving surface with the Fort Mason sites added, as API.md describes. Once the
 * shared module imports fort-mason/surfaces.json itself, the module is used unchanged.
 */
async function integratedDrivingSurface() {
  const file = new URL('../driving-surface.mjs', import.meta.url);
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes('fort-mason/surfaces.json')) return import(file.href);
  const loop = 'for (const site of coastal)';
  assert.ok(source.includes(loop), 'driving-surface.mjs no longer loops over `coastal`; update this check and API.md');
  const absolute = source.replace(/(from\s+)'(\.\.?\/[^']+)'/g, (_, from, rel) => `${from}'${new URL(rel, file).href}'`);
  const wired = `import fortMason from '${new URL('./surfaces.json', import.meta.url).href}' with { type: 'json' };\n`
    + absolute.replace(loop, 'for (const site of [...coastal, ...fortMason])');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fort-mason-'));
  const copy = path.join(dir, 'driving-surface.mjs');
  fs.writeFileSync(copy, wired);
  try {
    return await import(new URL('file://' + copy).href);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const { createDrivingSurface } = await integratedDrivingSurface();
const surface = createDrivingSurface(roads, json('street-grass'));

function along(points, step) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

test('the Great Meadow entry has the coastal surfaces.json shape', () => {
  assert.equal(sites.length, 1);
  assert.equal(site.id, 'great-meadow');
  assert.equal(site.bounds.length, 4);
  const [x0, z0, x1, z1] = site.bounds;
  assert.ok(x0 < x1 && z0 < z1);
  assert.ok(site.areas.length >= 5);
  for (const area of site.areas) {
    assert.equal(area.kind, 'meadow');
    assert.ok(area.ring.length >= 3);
    for (const [x, z] of area.ring) assert.ok(x >= x0 - 1 && x <= x1 + 1 && z >= z0 - 1 && z <= z1 + 1);
  }
  assert.deepEqual(Object.keys(clearance.sites), ['great-meadow']);
  assert.ok(clearance.sites['great-meadow'].every((s) => s.length === 5));
});

test('the photograph covers the bounds at their own aspect, about 0.3 m per pixel', () => {
  const webp = fs.readFileSync(new URL('./great-meadow.webp', import.meta.url));
  assert.equal(webp.toString('ascii', 0, 4), 'RIFF');
  assert.equal(webp.toString('ascii', 8, 16), 'WEBPVP8X');
  assert.ok(webp[20] & 0x10, 'the outline is in the alpha channel');
  const width = webp.readUIntLE(24, 3) + 1, height = webp.readUIntLE(27, 3) + 1;
  const [x0, z0, x1, z1] = site.bounds;
  assert.ok(Math.abs((x1 - x0) / width - 0.3008) < 0.002);
  assert.ok(Math.abs((z1 - z0) / height - 0.2993) < 0.002);
});

test('the NPS paths, the statue plaza and the restroom stay paved inside the meadow', () => {
  let samples = 0;
  for (const p of paved.paths) {
    for (const [x, z] of along(p.points, 1)) {
      const [x0, z0, x1, z1] = site.bounds;
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      assert.equal(surface.kind(x, z), 'pavement', `${p.name} ${p.objectid ?? ''} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      samples++;
    }
  }
  assert.ok(samples > 1500);
  assert.equal(surface.kind(...paved.statuePlaza.centre), 'pavement');
  assert.equal(surface.kind(-3184.9, -975.2), 'pavement'); // restroom, DataSF 201006.0157931
  assert.ok(paved.registration.medianOffsetM < 1.5);
});

test('the lawn beside the screenshot is meadow and the drive along Bay St and Laguna St stays paved', () => {
  assert.equal(surface.kind(-3338, -1022), 'meadow');
  assert.equal(surface.kind(-3300, -1100), 'meadow'); // west slope below the loop
  assert.equal(surface.kind(-3230, -1040), 'meadow'); // the Great Meadow lawn
  for (let s = 4140; s < 4700; s += 2.5) for (const lateral of [-0.82, 0.82]) {
    const at = route.at(s, route.lane(s) + lateral);
    assert.equal(surface.kind(at.x, at.z), 'pavement', 'wheel at ' + s + ' m');
  }
  // On the drawn sidewalk (1.2 m past the kerb) of Laguna St and Bay St: never turf.
  for (const id of ['c7986000', 'c7987000', 'c2788000', 'c2787000']) {
    const edge = roads.edges.find((e) => e.id === id);
    for (const [x, z] of along(edge.points, 2)) {
      const [ax, az] = edge.points[0], [bx, bz] = edge.points.at(-1);
      const l = Math.hypot(bx - ax, bz - az);
      for (const side of [-1, 1]) {
        const o = side * (edge.widthM / 2 + 1.2);
        assert.ok(!meadow(x - ((bz - az) / l) * o, z + ((bx - ax) / l) * o), `${id} sidewalk`);
      }
    }
  }
});

test('the tyres on the meadow lose grip and roll slower than on the path', () => {
  const lawn = surface.sample({ ...makeCar(-3338, -1022, 1.75), speed: 8 }, restingSuspension(), () => 0);
  assert.deepEqual(lawn.wheels, ['meadow', 'meadow', 'meadow', 'meadow']);
  assert.ok(lawn.grip < 0.75 && lawn.soft === 1 && lawn.drag > 0);
});

test('the named views start in the kerb lane of the drive or on the lawn', () => {
  for (const name of ['meadow-road', 'meadow-bay']) {
    const road = fortMasonStart(name, world, route);
    const near = route.nearest(road.x, road.z);
    const lane = route.at(near.s, route.lane(near.s));
    assert.ok(Math.hypot(lane.x - road.x, lane.z - road.z) < 0.5, name + ' is in the lane');
    assert.ok(Math.abs(Math.atan2(Math.sin(lane.heading - road.heading), Math.cos(lane.heading - road.heading))) < 0.05);
    assert.equal(surface.kind(road.x, road.z), 'pavement');
  }
  assert.equal(Object.keys(FORT_MASON_VIEWS).length, 3);
  const lawn = fortMasonStart('meadow-lawn', world, route);
  assert.equal(surface.kind(lawn.x, lawn.z), 'meadow');
  assert.ok(lawn.y > 5 && lawn.y < 20);
  assert.equal(fortMasonStart('ferry', world, route), null);
  assert.equal(fortMasonStart(null, world, route), null);
});
