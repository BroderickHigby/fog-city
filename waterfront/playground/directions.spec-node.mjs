// Issue 716: directions to the famous places. Tests 1 to 5 of the issue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNavigator, progressOn } from './waypoint.mjs';
import { PLACES, placeById, placesFrom, stepsOf, nextStep, stepLines, compassWord } from './directions.mjs';
import { toLocal } from '../../src/geo/project.ts';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url), 'utf8'));
const nav = createNavigator(roads);
const FERRY = toLocal(37.7954, -122.3937);

test('1. every famous place is beside a drivable street and has a way to it from the Ferry Building', () => {
  for (const id of ['golden-gate-park', 'fishermans-wharf', 'golden-gate-bridge', 'pier-39', 'lombard-street']) assert.ok(placeById(id), id + ' is on the list');
  assert.equal(new Set(PLACES.map((p) => p.id)).size, PLACES.length, 'ids are unique');
  for (const p of PLACES) {
    const at = nav.snap(p.x, p.z, 400);
    assert.ok(at && at.d < 60, `${p.name}: nearest street ${at ? at.d.toFixed(0) + ' m' : 'none'} away`);
    const r = nav.route(FERRY, p);
    assert.ok(r, `${p.name}: a way from the Ferry Building`);
    assert.ok(Math.hypot(r.end.x - p.x, r.end.z - p.z) < 60, `${p.name}: the way ends beside it`);
  }
});

test('the list is nearest first from the car', () => {
  const rows = placesFrom(FERRY);
  assert.equal(rows[0].id, 'ferry-building');
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].metres >= rows[i - 1].metres);
  assert.equal(placesFrom(null)[0].id, PLACES[0].id);
});

/** A grid of 100 m blocks: x east, z south (north is −z). */
function grid(names) {
  const nodes = [], edges = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) nodes.push({ id: `n${i}${j}`, x: i * 100, z: j * 100 });
  const node = (id) => nodes.find((n) => n.id === id);
  const edge = (a, b, name) => edges.push({ id: a + b, a, b, kind: 'residential', name, points: [[node(a).x, node(a).z], [node(b).x, node(b).z]] });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    if (i < 3) edge(`n${i}${j}`, `n${i + 1}${j}`, names.row(j, i));
    if (j < 3) edge(`n${i}${j}`, `n${i}${j + 1}`, names.col(i, j));
  }
  return { nodes, edges };
}

test('2. left and right turns are said the right way round, in order', () => {
  // north up column 0 (First Ave) from z 300 to z 0, east along row 0 (North St) to x 200, then south down column 2 (Third Ave)
  const g = grid({ row: (j) => (j === 0 ? 'North St' : `Row ${j}`), col: (i) => ['First Ave', 'Second Ave', 'Third Ave', 'Fourth Ave'][i] });
  // (only the streets of the way: every other block is taken out, so the shortest way is that one)
  g.edges = g.edges.filter((e) => ['n02n03', 'n01n02', 'n00n01', 'n00n10', 'n10n20', 'n20n21', 'n21n22'].includes(e.id));
  const n = createNavigator(g);
  const r = n.route({ x: 0, z: 290 }, { x: 200, z: 180 });
  assert.ok(r, 'a way');
  const steps = stepsOf(r, 'the park');
  assert.deepEqual(steps.map((s) => s.text), ['Head north on First Ave', 'Turn right onto North St', 'Turn right onto Third Ave', 'Arrive at the park']);
  // and the mirror: west then south is a left turn
  const g2 = grid({ row: (j) => (j === 0 ? 'North St' : `Row ${j}`), col: (i) => ['First Ave', 'Second Ave', 'Third Ave', 'Fourth Ave'][i] });
  g2.edges = g2.edges.filter((e) => ['n22n23', 'n21n22', 'n20n21', 'n10n20', 'n00n10', 'n00n01', 'n01n02'].includes(e.id));
  const r2 = createNavigator(g2).route({ x: 200, z: 290 }, { x: 0, z: 180 });
  assert.deepEqual(stepsOf(r2, 'the park').map((s) => s.turn), ['straight', 'left', 'left', 'arrive']);
  // one left turn
  const g3 = grid({ row: (j) => (j === 0 ? 'North St' : `Row ${j}`), col: (i) => ['First Ave', 'Second Ave', 'Third Ave', 'Fourth Ave'][i] });
  g3.edges = g3.edges.filter((e) => ['n22n23', 'n21n22', 'n20n21', 'n10n20'].includes(e.id));
  const r3 = createNavigator(g3).route({ x: 200, z: 290 }, { x: 120, z: 0 });
  const s3 = stepsOf(r3, 'the corner');
  assert.deepEqual(s3.map((s) => s.text), ['Head north on Third Ave', 'Turn left onto North St', 'Arrive at the corner']);
  assert.equal(compassWord(0), 'north'); assert.equal(compassWord(Math.PI / 2), 'east'); assert.equal(compassWord(-Math.PI / 2), 'west');
});

test('3. a few metres of another name between two stretches of one street make no step', () => {
  const route = { points: [[0, 0], [0, -500]], cum: [0, 500], length: 500, legs: [{ name: 'Bay St', s: 0 }, { name: 'Bay Street Plaza', s: 200 }, { name: 'Bay St', s: 212 }], street: 'Bay St' };
  assert.deepEqual(stepsOf(route, 'X').map((s) => s.text), ['Head north on Bay St', 'Arrive at X']);
});

test('3b. straight on through a stretch of another name and back to the first street is no step either', () => {
  const route = { points: [[0, 0], [0, -900]], cum: [0, 900], length: 900, legs: [{ name: 'Mason St', s: 0 }, { name: 'Old Mason St', s: 300 }, { name: 'Mason St', s: 560 }], street: 'Mason St' };
  assert.deepEqual(stepsOf(route, 'X').map((s) => s.text), ['Head north on Mason St', 'Arrive at X']);
});

test('4. the next step follows the car along the way', () => {
  const route = { points: [[0, 0], [0, -400], [300, -400]], cum: [0, 400, 700], length: 700, legs: [{ name: 'Columbus Ave', s: 0 }, { name: 'Bay St', s: 400 }], street: 'Bay St' };
  const steps = stepsOf(route, "Fisherman's Wharf");
  assert.deepEqual(steps.map((s) => s.text), ['Head north on Columbus Ave', 'Turn right onto Bay St', "Arrive at Fisherman's Wharf"]);
  assert.equal(nextStep(steps, 217).text, 'In 600 ft, turn right onto Bay St');
  assert.equal(nextStep(steps, 360).text, 'Turn right onto Bay St');
  assert.equal(nextStep(steps, 410).text, "In 950 ft, arrive at Fisherman's Wharf");
  assert.equal(nextStep(steps, 690).text, "Arrive at Fisherman's Wharf");
  assert.equal(stepLines(steps)[1].after, '0.2 mi');
});

test('5. Ferry Building to Fisherman\'s Wharf on the real roads is a short list along The Embarcadero', () => {
  const wharf = placeById('fishermans-wharf');
  const r = nav.route(FERRY, wharf);
  const steps = stepsOf(r, wharf.name);
  const texts = steps.map((s) => s.text);
  assert.ok(steps.length < 12, texts.join(' | '));
  assert.ok(texts.some((t) => /Embarcadero/.test(t)), texts.join(' | '));
  assert.equal(steps.at(-1).text, "Arrive at Fisherman's Wharf");
  // the steps follow the way in order, and the car's progress finds each one in turn
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i].s >= steps[i - 1].s);
  const mid = r.points[Math.floor(r.points.length / 2)], p = progressOn(r, mid[0], mid[1]);
  assert.ok(nextStep(steps, p.s).step.s >= p.s - 4);
});
