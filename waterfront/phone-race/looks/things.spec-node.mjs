import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { finder } from './road-shape.mjs';
import { SHAPES, thing, thingPlaces, thingReplaced } from './things-shape.mjs';

const rows = JSON.parse(readFileSync(new URL('./things.json', import.meta.url)));
test('every thing is finite numbers, stands on the ground and is light', () => {
  for (const kind of Object.keys(SHAPES)) {
    const s = thing(kind), corners = s.position.length / 3;
    assert.ok([...s.position, ...s.normal, ...s.color, ...s.skin].every(Number.isFinite), kind); assert.ok(s.index.every((i) => i < corners), kind);
    assert.equal(s.normal.length, corners * 3); assert.equal(s.color.length, corners * 3); assert.equal(s.skin.length, corners * 3);
    assert.ok(s.index.length / 3 < 420, `${kind}: ${s.index.length / 3} triangles`);
  }
});
test('faces look outward: a turned shape and a box', () => {
  for (const kind of ['stake', 'head', 'hydrant', 'bollard']) {
    const { position: p, normal: n, index } = thing(kind), at = (a, i) => a.slice(i * 3, i * 3 + 3);
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [at(p, index[i]), at(p, index[i + 1]), at(p, index[i + 2])], e = b.map((v, d) => v - a[d]), f = c.map((v, d) => v - a[d]);
      const cross = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      if (Math.hypot(...cross) > 1e-6) assert.ok(cross.reduce((v, x, d) => v + x * at(n, index[i])[d], 0) > 0, `${kind} ${i / 3}`);
    }
  }
});
test('the places cover the street, and signals have a head', () => {
  const places = thingPlaces(rows);
  assert.ok(places.bin.length > 100 && places.bench.length > 80 && places.lamp.length > 40 && places.streetlamp.length > 40);
  assert.equal(places.arm.length, places.mast.length); assert.ok(places.head.length >= places.mast.length * 2 + places.post.length * .9);
  assert.ok(places.arm.every((a) => a.long > 4 && a.long < 10));
});
test('hydrants stand beside the road, and their large nozzle looks at it', () => {
  const race = JSON.parse(readFileSync(new URL('../data/route.json', import.meta.url))), near = finder(race), { hydrant } = thingPlaces(rows); assert.ok(hydrant.length > 30 && hydrant.length < 60, `${hydrant.length} hydrants`);
  const away = (x, z) => Math.min(...race.points.map(([a, b]) => Math.hypot(a - x, b - z)));
  for (const p of hydrant) {
    const at = near(p.x, p.z), [, , , , left, right] = race.points[Math.round((at?.s ?? 0) / race.step)];
    if (at) assert.ok(at.lat < 0 ? -at.lat > left + .4 : at.lat > right + .4, `a hydrant on the road at metre ${at.s}`);
    assert.ok(away(p.x + Math.cos(p.turn), p.z - Math.sin(p.turn)) < away(p.x, p.z) - .5, `the hydrant at ${p.x}, ${p.z} looks away from the road`);
  }
});
test('only the old things are left out', () => {
  const gone = thingReplaced(rows), [, x, y, z] = rows.find((r) => r[0] === 'bin');
  assert.ok(gone(x + .3, y + .5, z, 'solid')); assert.ok(!gone(x + .3, y + .5, z, 'building')); assert.ok(!gone(x + .3, y + 9, z, 'solid')); assert.ok(!gone(x + 900, y, z + 900, 'solid'));
});
