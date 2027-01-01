import assert from 'node:assert/strict';
import test from 'node:test';
import { solveStreets } from './solve.mjs';

const street = (id, a, b, points) => ({ id, a, b, points, widthM: 10, kind: 'residential', name: id });

test('an alley that is drawn a little short of the street meets it at one height', () => {
  // (Reed Street at Clay Street: the map has no corner there, and the hill begins behind the street)
  const hill = (x, z) => .3 * Math.max(0, z - 2);
  const at = z => solveStreets([street('street', 'w', 'e', [[-80, 0], [80, 0]]), street('alley', 's', 'n', [[0, z], [0, 90]])], hill);
  const heights = (solved, id) => [...solved].filter(([k]) => k.split('/')[0] === id).flatMap(([, s]) => s.points);
  const middle = solved => heights(solved, 'street').reduce((best, p) => Math.abs(p[0]) < Math.abs(best[0]) ? p : best)[2];
  const joined = at(3), apart = at(9);
  assert.ok(Math.abs(heights(joined, 'alley')[0][2] - middle(joined)) < .1, `${heights(joined, 'alley')[0][2]} m, street ${middle(joined)} m`);
  assert.equal([...joined.keys()].filter(k => k.startsWith('street')).length, 2);
  assert.equal([...apart.keys()].filter(k => k.startsWith('street')).length, 1, 'an alley that ends beside the street stays alone');
});
