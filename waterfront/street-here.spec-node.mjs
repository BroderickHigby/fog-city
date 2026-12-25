import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { streetAhead, streetHere } from './street-here.mjs';

const road = (name, points, width = 12) => ({ kind: 'road', name, width, points });
// A street north (Fillmore) that crosses two streets east to west, and one that ends at it.
const roads = [road('Fillmore St', [[0, 300], [0, -300]]), road('Jackson St', [[-200, -100], [200, -100]]), road('Clay St', [[-200, -200], [200, -200]]),
  road('Alley', [[5, -40], [90, -40]], 6), { kind: 'path', name: 'Path', width: 3, points: [[-9, -20], [9, -20]] }, road(null, [[-50, -30], [50, -30]])];
const north = (z, x = 2) => ({ x, y: 0, z, heading: 0 });

test('the street the car points along, also on a corner', () => {
  assert.equal(streetHere(roads, north(0)), 'Fillmore St');
  assert.equal(streetHere(roads, north(-100)), 'Fillmore St');
  assert.equal(streetHere(roads, { ...north(-100), heading: Math.PI / 2 }), 'Jackson St');
  assert.equal(streetHere(roads, { ...north(50), x: 80 }), null);
});
test('the next crossing street, then the one after it', () => {
  assert.deepEqual(streetAhead(roads, north(-50), 'Fillmore St'), { name: 'Jackson St', metres: 50 });
  assert.equal(streetAhead(roads, north(-110), 'Fillmore St').name, 'Clay St');
  assert.equal(streetAhead(roads, north(-10), 'Fillmore St').name, 'Alley', 'a street that ends here counts');
  assert.equal(streetAhead(roads, north(-210), 'Fillmore St'), null);
  assert.equal(streetAhead(roads, { ...north(-210), heading: Math.PI }, 'Fillmore St').name, 'Clay St', 'the other way');
});
test('real streets: down Fillmore from Broadway, the names come in their order', () => {
  const net = JSON.parse(readFileSync(new URL('../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
  const all = net.edges.map((e) => ({ kind: 'road', name: e.name, width: e.widthM, points: e.points.map((p) => [p[0], p.at(-1)]) }));
  const at = (a, b) => { const A = all.filter((r) => r.name === a).flatMap((r) => r.points.map(String)), B = new Set(all.filter((r) => r.name === b).flatMap((r) => r.points.map(String))); return A.find((p) => B.has(p)).split(',').map(Number); };
  const [x0, z0] = at('Fillmore St', 'Broadway'), [x1, z1] = at('Fillmore St', 'Pacific Ave'), [x2, z2] = at('Fillmore St', 'Jackson St');
  const car = { x: (x0 + x1) / 2, y: 60, z: (z0 + z1) / 2, heading: Math.atan2(x1 - x0, -(z1 - z0)) };
  const near = all.filter((r) => r.points.some(([x, z]) => Math.hypot(x - car.x, z - car.z) < 400));
  assert.equal(streetHere(near, car), 'Fillmore St');
  assert.equal(streetAhead(near, car, 'Fillmore St').name, 'Pacific Ave');
  assert.equal(streetAhead(near, { ...car, x: (x1 + x2) / 2, z: (z1 + z2) / 2 }, 'Fillmore St').name, 'Jackson St');
});

test('a freeway ramp is not the next cross street', () => {
  const road = (name, points) => ({ kind: 'road', name, width: 10, points });
  const roads = [road('Harrison St', [[0, 200], [0, -200]]), road('I-80 W Off Ramp', [[-40, -40], [40, -40]]), road('2nd St', [[-40, -90], [40, -90]])];
  assert.equal(streetAhead(roads, { x: 0, y: 0, z: 0, heading: 0 }, 'Harrison St').name, '2nd St');
});

test('a lane without a name is never shown as "Unnamed 64"', () => {
  const road = (name, points) => ({ kind: 'road', name, width: 10, points });
  const roads = [road('Mason St', [[0, 200], [0, -200]]), road('Unnamed 64', [[-40, -40], [40, -40]]), road('Crook St', [[-40, -90], [40, -90]])];
  assert.equal(streetAhead(roads, { x: 0, y: 0, z: 0, heading: 0 }, 'Mason St').name, 'Crook St');
  assert.equal(streetHere(roads.slice(1), { x: 0, y: 0, z: -40, heading: Math.PI / 2 }), null);
});
