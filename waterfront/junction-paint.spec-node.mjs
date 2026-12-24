import test from 'node:test';
import assert from 'node:assert/strict';
import { approachLanes, createJunctionPaint, laneArrows } from './junction-paint.mjs';

// An avenue of three one-way lanes runs east through a wide junction; a two-way street crosses it.
const edge = (id, a, b, points, more) => ({ id, name: 'Avenue', kind: 'arterial', a, b, points, oneway: true, lanes: 3, widthM: 12, ...more });
const west = edge('w', 'n1', 'n2', [[-200, 0], [0, 0]]), east = edge('e', 'n2', 'n3', [[0, 0], [200, 0]]);
const cross = edge('c', 'n2', 'n4', [[0, 0], [0, 150]], { name: 'Cross', oneway: false, lanes: 2, widthM: 10 });
// Leg: edge, unit direction, offset, half width, mouth, crosswalk kind, from, to, stop line, spare fields.
const leg = (id, ux, uz, stopAt = 0) => [id, ux, uz, 0, 0, 6, 16, 'c', 13, 16, stopAt, 0, 0];
const junction = (stopAt = 0) => ({ id: 'n2', x: 0, z: 0, ring: [], legs: [leg('w', -1, 0, stopAt), leg('e', 1, 0), leg('c', 0, 1)] });
const paintOf = (stopAt) => createJunctionPaint({ edges: [west, east, cross] }, { junctions: [junction(stopAt)] });
const isGuide = (q) => q.half[0] === 0.075 && q.half[1] === 0.5;

test('lanes of an approach and their arrows', () => {
  assert.deepEqual(approachLanes(west), { count: 3, width: 12 });
  assert.deepEqual(approachLanes(cross), { count: 1, width: 5 });
  assert.deepEqual(laneArrows(3, { left: true, straight: true, right: true }), ['sr', 's', 'l']);
  assert.deepEqual(laneArrows(1, { left: true, straight: true, right: true }), []);
  assert.deepEqual(laneArrows(3, { left: false, straight: true, right: false }), []);
});

test('the one-way approach gets a limit line, arrows and guides; the way out gets none', () => {
  const paint = paintOf(), quads = paint(west);
  const lines = quads.filter((q) => Math.abs(q.half[1] - 0.225) < 1e-6);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].corners.every(([x]) => x < -17 && x > -18), 'the line lies behind the crosswalk');
  const guides = quads.filter(isGuide);
  assert.ok(guides.length >= 16 && guides.length % 2 === 0, `${guides.length} guides in two rows`);
  for (const q of guides) for (const [x, z] of q.corners) {
    assert.ok(Math.abs(x) < 13 && Math.abs(Math.abs(z) - 2) < 0.1, `guide corner ${x},${z}`);
  }
  assert.equal(paint(east).length, 0);
});

test('a surveyed stop line is not painted twice', () => {
  assert.equal(paintOf(18)(west).filter((q) => Math.abs(q.half[1] - 0.225) < 1e-6).length, 0);
});

test('every quad is finite and stripes start behind the stop line', () => {
  const paint = paintOf();
  for (const e of [west, east, cross]) for (const q of paint(e)) assert.ok(q.corners.flat().every(Number.isFinite));
  assert.ok(Math.abs(paint.mouth(west, 0, 0) - 17.65) < 1e-6);
  assert.equal(paint.mouth(west, -200, 0), 0);
});
